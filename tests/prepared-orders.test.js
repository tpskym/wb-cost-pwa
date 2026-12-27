import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareOrders,ordersRead} from '../prepared-orders.js'
import {validateRead} from '../relay-policy.js'
import {summarizeAccruals,parseAccrualTypes} from '../ozon-analytics.js'

const today='2026-03-02',now=Date.parse(today+'T12:00:00Z')
const privateText='omit-sensitive-fixture'
const money=amount=>({currency:'RUB',amount:String(amount)})
const order=(op,body)=>({kind:'order',market:op.startsWith('wb')?'wb':'ozon',op,body})
const accrual=(op,body)=>({kind:'market',market:'ozon',op,body})
function setup(){
 const saved=new Map(),calls=[]
 const load=async key=>structuredClone(saved.get(key)??null)
 const context={today,now,keys:{wbToken:'example',ozonClient:'example',ozonKey:'example'},
  load,save:async(name,value)=>{saved.set(name,JSON.parse(JSON.stringify(value)))},
  statsNext:()=>Date.now()+240000,
  call:async req=>{
   validateRead(req)
   calls.push(req)
   const {op,body}=req
   if(op==='wbOrders')return {orders:body.dateTo<now/1000?[]:[
    {id:123,article:'first',createdAt:'2026-02-28T20:30:00Z',address:privateText},
    {id:456,article:'second',createdAt:'2026-02-28T21:15:00Z',address:privateText}],next:0}
   if(op==='wbStatuses')return {orders:body.orders.map(id=>({id,supplierStatus:'new',wbStatus:'waiting',phone:privateText}))}
   if(op.startsWith('wbReport'))return [
    {date:'2026-02-27T23:00:00',lastChangeDate:'2026-03-01T04:30:00',saleID:'S77',srid:'77',phone:privateText},
    {date:'2026-03-02T09:00:00',srid:'88',supplierArticle:'second',supplierName:privateText}]
   if(op==='ozonFbo'||op==='ozonFbs'){
    if(body.cursor==='p2')return {postings:[],has_next:false}
    return {cursor:'p2',has_next:true,postings:[{posting_number:body.filter.since,
     status:'delivered',order_number:'order',created_at:body.filter.since,
     customer:{phone:privateText},financial_data:{cluster_to:'Центр',name:privateText},
     products:[{name:'Товар',offer_id:'demo',sku:123,price:money(123),quantity:2,buyer:privateText}]}]}
   }
   if(op==='accrualTypes')return {accrual_types:[{id:7,name:'Доставка',auth:privateText}]}
   if(op==='accrualDay')return {last_id:'',accruals:body.date===today?[{accrual_id:'1',date:today,
    posting:{number:'1',customer:privateText,products:[{sku:123,offer_id:'demo',quantity:1,phone:privateText,
     commission:{sale_price:money(100),seller_price:money(120),commission:money(-20)},
     delivery:{services:[{type_id:7,accrued:money(-10)}]}}]},total_amount:money(70)}]:[]}
   throw Error('unexpected operation')
  }}
 return {context,calls,saved,read:req=>ordersRead(req,load)}
}
test('Помесячная история · граница по Москве, WB и Ozon, без адресов и контактов',async()=>{
 const {context,saved,read}=setup()
 assert.deepEqual((await prepareOrders(context)).errors,[])
 assert.ok(!JSON.stringify([...saved]).includes(privateText))
 const range={dateFrom:Date.parse('2026-02-28T21:00:00Z')/1000,dateTo:Date.parse('2026-03-02T20:59:59Z')/1000,next:0}
 const wb=await read(order('wbOrders',range))
 assert.deepEqual(wb.orders.map(x=>x.id),[456])
 assert.equal((await read(order('wbStatuses',{orders:[123,456]}))).orders.length,2)
 const sales=await read(order('wbReportSales',{dateFrom:'2026-02-27',flag:1}))
 assert.deepEqual(sales.map(x=>x.srid),['77'])
 const byChange=await read(order('wbReportOrders',{dateFrom:'2026-02-28T00:00:00.000',flag:0}))
 assert.equal(byChange.length,2)
 for(const op of ['ozonFbs','ozonFbo']){
  const {postings}=await read(order(op,{filter:{since:'2026-02-01T00:00:00+03:00',to:'2026-03-02T23:59:59+03:00'}}))
  assert.equal(postings.length,2)
  assert.equal(postings[0].financial_data.cluster_to,'Центр')
  assert.equal((await read(order(op+'Get',{posting_number:postings[0].posting_number}))).result.status,'delivered')
 }
 assert.equal(await read({kind:'market',market:'ozon',op:'list'}),undefined)
})
test('Начисления · сохранены суммы, пустой день отличается от недостающего',async()=>{
 const {context,read}=setup()
 await prepareOrders(context)
 const types=parseAccrualTypes(await read(accrual('accrualTypes',{})))
 const {accruals}=await read(accrual('accrualDay',{date:today}))
 const day=summarizeAccruals(today,accruals,types)
 assert.equal(day.total,7000)
 assert.equal(day.buyouts[0].sellerAmount,12000)
 assert.deepEqual((await read(accrual('accrualDay',{date:'2026-03-01'}))).accruals,[])
 await assert.rejects(read(accrual('accrualDay',{date:'2025-03-01'})),/не подготовил/)
 await assert.rejects(read(order('wbReportOrders',{dateFrom:'2025-02-01',flag:1})),/не подготовил/)
})
test('Сервер · не конкурирует с очередной проверкой WB и не заменяет успешный день при ошибке',async()=>{
 const {context,calls,saved}=setup()
 context.statsNext=()=>Date.now()+30000
 await prepareOrders(context)
 assert.ok(!calls.some(r=>r.op.startsWith('wbReport')))
 const before=saved.get('orders-accrualDay-2026-03').days[today]
 context.previous=await context.load('orders-index')
 context.now=now+7*3600000
 const call=context.call
 context.call=req=>req.op==='accrualDay'&&req.body.date===today?{accruals:[],last_id:'repeat'}:call(req)
 const result=await prepareOrders(context)
 assert.ok(result.errors.some(e=>e.name==='accrualDay'))
 assert.deepEqual(saved.get('orders-accrualDay-2026-03').days[today],before)
})
test('Смешанный период · сохранена оперативная неделя, отдельный старый день не затронут',async()=>{
 const {enableRelay}=await import('../relay.js?v=0.2.587')
 const {orderScope}=await import('../live-orders.js?v=0.2.587')
 const {loadOrderSource,orderPeriod}=await import('../marketplace-orders.js')
 const day=n=>new Date(Date.now()+10800000-n*86400000).toISOString().slice(0,10)
 const row={source:'ozon-fbs',orderId:'now',id:'now',orderedAt:day(0)+'T00:00:00+03:00',quantity:1,price:200,status:'Готово'}
 let reads=0
 const credentials=orderScope({},{read:async()=>{reads++;return {version:1,parts:{'ozon-fbs':{from:day(6),to:day(0),at:Date.now(),rows:[row]}}}}})
 const request=async(op,body)=>{
  assert.ok(Date.parse(body.filter.to)<Date.parse(day(6)+'T00:00:00+03:00'))
  return {has_next:false,postings:[{posting_number:'old',created_at:day(10)+'T03:00:00Z',products:[{offer_id:'demo',quantity:1,price:7}]}]}
 }
 enableRelay(()=>({}))
 try{
  const result=await loadOrderSource('ozon-fbs',{...orderPeriod(day(30),day(0)),credentials},request)
  assert.deepEqual(result.map(r=>r.orderId),['old','now'])
  assert.equal(result[1].status,'Готово')
  const old=await loadOrderSource('ozon-fbs',{...orderPeriod(day(10),day(10)),credentials},request)
  assert.deepEqual(old.map(r=>r.orderId),['old'])
  assert.equal(reads,1)
  await assert.rejects(loadOrderSource('ozon-fbs',{...orderPeriod(day(30),day(0)),credentials},async()=>{throw Error('нет архива')}),/нет архива/)
 }finally{enableRelay(null)}
})
test('WB по изменениям · свежие выкупы вместо дублей архива, отдельный день без вмешательства',async()=>{
 const {context}=setup()
 await prepareOrders(context)
 const current={date:'2026-03-02T10:00:00',saleID:'S77',finishedPrice:999}
 const get=context.load
 let count=0
 get.live=async()=>{count++;return {today,parts:{wbReportSales:{from:'2026-03-01',to:today,rows:[current]}}}}
 const read=(op,flag)=>ordersRead(order(op,{dateFrom:'2026-02-27',flag}),get)
 assert.equal((await read('wbReportSales',1))[0].srid,'77')
 assert.equal(count,0)
 assert.deepEqual(await read('wbReportSales',0),[current])
 await assert.rejects(read('wbReportOrders',0),/не подготовил/)
})
test('Начисления Ozon · закрытый день один раз за сутки, догрузка старых пропусков продолжается',async()=>{
 const {context,calls}=setup()
 await prepareOrders(context)
 calls.length=0
 context.previous=await context.load('orders-index')
 context.now=now+7*3600000
 await prepareOrders(context)
 const dates=calls.filter(r=>r.op==='accrualDay').map(r=>r.body.date)
 assert.ok(dates.includes(today))
 assert.ok(!dates.includes('2026-03-01'))
 assert.ok(dates.includes('2026-02-22'))
})
