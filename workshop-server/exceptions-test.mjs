import assert from 'node:assert/strict'
import {cycle,fanout} from './build/server.mjs'
import {exceptionCycle} from './exceptions.mjs'

const date=ms=>new Date(ms+10800000).toISOString().slice(0,10)
const today=date(Date.now())
let now=Date.parse(today+'T12:00:00+03:00')
const created=new Date(now-86400000).toISOString()
const keys={wbToken:'synthetic',ozonClient:'42',ozonKey:'synthetic'}
const product={sku:'demo',name:'Тест',imageUrl:'https://cdn1.ozone.ru/demo.jpg'}
const db={orderSnapshots:[],products:[product],alertsSince:now}
let state=JSON.stringify(db),cancel=false,quantity=0,fail=false,offline=false
const phones=[{token:'a'},{token:'b'}],accepted=[[],[]]
const order={supplierArticle:'demo',date:created,finishedPrice:250}
const read=async op=>{
 if(offline)throw Error('offline')
 switch(op){
 case 'wbOrders':return {orders:[{id:12,article:'demo',createdAt:created,rid:'wb-return',convertedPrice:30000,convertedCurrencyCode:643}],next:0}
 case 'wbStatuses':return {orders:[{id:12,wbStatus:cancel?'canceled':'waiting',supplierStatus:'confirm'}]}
 case 'wbReportSales':return [{...order,saleID:'R0',srid:'old'},...cancel?[{...order,saleID:'R1',srid:'wb-return',warehouseType:'Склад продавца',finishedPrice:-214}]:[]]
 case 'wbReportOrders':return [{...order,srid:'old-c',isCancel:true},{...order,srid:'wb-cancel',isCancel:cancel}]
 case 'ozonFbo':return {postings:[],has_next:false}
 case 'ozonFbs':return {postings:['old','new','paid'].map(posting_number=>({
  posting_number,created_at:created,status:posting_number==='paid'?'delivered':posting_number==='old'||cancel?'cancelled':'awaiting_packaging',
  substatus:posting_number==='new'&&cancel&&quantity>1?'posting_returned_to_warehouse':'',
  products:[{sku:42,offer_id:'demo',quantity:3,price:'249',name:'Тест'}]
 })),has_next:false}
 default:throw Error(op)
 }
}
const api=async(market,op,keys,body)=>{
 if(offline)throw Error('offline')
 if(op==='accrualTypes')return {accrual_types:[]}
 assert.equal(op,'accrualDay')
 const amount=String(-200*quantity)
 const money={currency:'RUB',amount}
 return {accruals:quantity&&body.date===today?[{date:today,accrual_id:'refund',total_amount:money,posting:{
  posting_number:'paid',products:[{sku:42,quantity,commission:{sale_price:money,sale_amount:money}}]
 }}]:[],last_id:''}
}
async function run(delta=600000){
 now+=delta
 const data=JSON.parse(state)
 const save=s=>{state=s;return true}
 const group=fanout(phones,data,save,phone=>async event=>{
  if(fail&&phone===phones[1])throw Error('offline')
  accepted[phones.indexOf(phone)].push(event)
 })
 const result=await cycle(data,keys,save,group.send,read,api,undefined,{now})
 group.prune()
 assert.ok(!JSON.stringify(data.live).includes('exceptionWatch'))
 return result
}
assert.deepEqual(await run(),{sent:0,errors:[]})
cancel=true;quantity=1;fail=true
assert.deepEqual(await run(),{sent:0,errors:['Firebase']})
const expected=['ozon-cancel','ozon-return','wb-cancel','wb-return']
assert.deepEqual(accepted[0].map(e=>e.source).sort(),expected)
assert.equal(accepted[1].length,0)
assert.equal(Object.keys(JSON.parse(state).phonePending).length,4)
fail=false;offline=true
assert.equal((await run()).sent,4)
assert.deepEqual(accepted[0],accepted[1])
assert.equal(accepted[0].length,4)
assert.equal(Object.keys(JSON.parse(state).phonePending).length,0)
for(const event of accepted[0]){
 const line=event.lines[0]
 assert.equal(line.imageUrl,product.imageUrl)
 assert.equal(line.sku,'demo')
 assert.equal(line.quantity,event.source==='ozon-cancel'?3:1)
 assert.equal(line.price,event.source==='wb-return'?300:event.source==='wb-cancel'?250:249)
 assert.equal(event.orderedAt,created)
 assert.ok(event.total.includes(String(line.quantity*line.price)))
}
offline=false
assert.deepEqual(await run(),{sent:0,errors:[]})
quantity=2
assert.deepEqual(await run(),{sent:1,errors:[]})
assert.equal(accepted[0].at(-1).source,'ozon-return')
assert.equal(accepted[0].at(-1).lines[0].quantity,1)
assert.equal(new Set(accepted[0].map(e=>e.id)).size,5)
quantity=1
assert.deepEqual(await run(),{sent:0,errors:[]})
quantity=2
assert.deepEqual(await run(),{sent:0,errors:[]})
quantity=3
assert.deepEqual(await run(3600000),{sent:0,errors:[]})
assert.deepEqual(await run(),{sent:0,errors:[]})
console.log('PASS · baseline, four sources, WB overlap, order amounts, pictures, two phones, outage, retry, partial refund, recovery')

const fresh={orderSnapshots:[]}
const time=Date.parse('2026-03-01T23:55:00+03:00')
const watch=(at,rows,refunds=[],sales)=>{
 const pass=exceptionCycle(fresh,at)
 pass.orders.set('wb-fbs',rows)
 if(sales)pass.reports.set('wb',sales)
 pass.reports.set(date(at),refunds)
 return pass.finish()
}
const cancellation={orderId:'demo-1',quantity:1,source:'wb-fbs',wbRid:'rid',rawStatus:'cancel / declined_by_client'}
const returned={srid:'rid',saleID:'R-test',date:new Date(time).toISOString(),finishedPrice:-128}
const refund={accrualId:'test',sku:'77',paid:6543,quantity:1}
assert.equal(watch(time,[],[],[returned]).length,0)
assert.equal(watch(time+120000,[cancellation]).length,0)
const next=watch(time+600000,[cancellation],[refund])
assert.equal(next.length,1)
assert.equal(next[0].lines[0].price,65.43)
assert.equal(next[0].lookup.item.sku,'77')
fresh.exceptionWatch.queue=[]
assert.equal(watch(time+720000,[],[{...refund,article:'demo',posting:'posting'}]).length,0)
const fbs={...cancellation,orderId:'demo-2',wbRid:'other'}
assert.equal(watch(time+840000,[fbs])[0].source,'wb-cancel')
fresh.exceptionWatch.queue=[]
assert.equal(watch(time+960000,[{...fbs,rawStatus:'cancel / canceled'}]).length,0)
assert.equal(watch(time+5000000,[{...fbs,orderId:'demo-3',wbRid:'new'}],[{...refund,quantity:4}]).length,0)
console.log('PASS · WB FBS across statistics ticks, midnight, article enrichment, report price, status transition, stale feed')

const noRid={...fbs,orderId:'demo-4',wbRid:''}
assert.equal(watch(time+5100000,[noRid])[0].source,'wb-cancel')
fresh.exceptionWatch.queue=[]
assert.equal(watch(time+5200000,[{...noRid,wbRid:'assigned'}]).length,0)
assert.equal(watch(time+5300000,[noRid]).length,0)
for(const rawStatus of ['cancelled / posting_returned_to_warehouse','posting_returned_to_warehouse']){
 const posting='demo-posting'
 const row={source:'ozon-fbo',orderId:posting,ozonSku:'77',sku:'demo',quantity:2,price:200,currency:'RUB',rawStatus}
 const item={...refund,posting}
 for(const order of ['warehouse','finance','together']){
  const data={orderSnapshots:[]}
  let clock=time
  const observe=(rows,items)=>{
   const tick=exceptionCycle(data,clock+=30000)
   data.orderSnapshots=[{source:row.source,rows}]
   tick.orders.set(row.source,rows)
   tick.reports.set(date(clock),items)
   const result=tick.finish()
   data.exceptionWatch.queue=[]
   return result
  }
  assert.deepEqual(observe([],[]),[])
  const events=observe(order==='finance'?[]:[row],order==='warehouse'?[]:[item])
  events.push(...observe([row],[item]),...observe([row],[item,{...item,accrualId:'second'}]))
  assert.ok(events.every(e=>e.source==='ozon-return'))
  assert.equal(events.flatMap(e=>e.lines).reduce((s,r)=>s+r.quantity,0),2)
  assert.deepEqual(observe([{...row,rawStatus:'cancelled'}],[]),[])
 }
}
console.log('PASS · stable WB assembly before/after rid, both Ozon return statuses and partial financial confirmations in either order')

const wbData={orderSnapshots:[],products:[product],alertsSince:now}
let changed=false
const notices=[]
const wbDate=today+'T09:30:00'
const negative={srid:'b',saleID:'R-test',date:wbDate,finishedPrice:-179,supplierArticle:'demo',warehouseType:'Склад WB'}
const wbRead=async op=>{
 if(op==='wbOrders')return {orders:[],next:0}
 if(op==='wbReportSales')return changed?[negative]:[]
 if(op==='wbReportOrders')return [{...order,date:today+'T07:10:00',srid:'a',isCancel:changed,warehouseType:'Склад WB'}]
 throw Error(op)
}
const tick=async()=>cycle(wbData,{wbToken:'synthetic'},()=>true,e=>notices.push(e),wbRead,api,undefined,{now:now+=600000})
assert.deepEqual(await tick(),{sent:0,errors:[]})
changed=true
assert.deepEqual(await tick(),{sent:2,errors:[]})
assert.deepEqual(notices.map(e=>e.source).sort(),['wb-cancel','wb-return'])
const wbReturn=notices.find(e=>e.source==='wb-return')
assert.equal(wbReturn.orderedAt,today+'T06:30:00.000Z')
assert.equal(wbReturn.lines[0].price,179)
assert.equal(notices.find(e=>e.source==='wb-cancel').orderedAt,today+'T04:10:00.000Z')
assert.equal(wbData.live.parts.wbReportSales.rows[0].finishedPrice,-179)
assert.equal(negative.finishedPrice,-179)
assert.deepEqual(await tick(),{sent:0,errors:[]})
console.log('PASS · negative WB FBW orphan and concurrent cancellation, original signed report, Moscow ISO, no replay')
