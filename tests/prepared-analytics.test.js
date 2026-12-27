import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareAnalytics,analyticsRead} from '../prepared-analytics.js'
import {validateRead} from '../relay-policy.js'
import {loadWbFunnelReport,loadWbDailyFunnel,loadOzonFunnel} from '../sales-funnel.js'
import {loadOzonPerformance} from '../ozon-performance.js'
import {loadRecentOzonQueries,shiftDay} from '../ozon-promotion.js'
import {dateRange} from '../ozon-analytics.js'

const today='2026-03-03',yesterday='2026-03-02',last='2026-03-01'
const wb={wbToken:'fixture-wb'},seller={ozonClient:'45',ozonKey:'fixture-ozon'},ads={adsId:'1',adsSecret:'fixture-performance'}
const uuid='00000000-0000-0000-0000-000000000001'
function setup(keys,handle,products=[]){
 const db=new Map(),calls=[]
 const load=async key=>structuredClone(db.get(key)??null)
 const save=async(key,data)=>db.set(key,structuredClone(data))
 const call=async(req)=>{validateRead(req);calls.push(req);return handle(req)}
 const query=(market,kind='market')=>(op,body)=>analyticsRead({kind,market,op,body},load)
 return {db,calls,load,save,query,run:async(day=today)=>prepareAnalytics({keys,today:day,products,call,load,save,previous:await load('analytics-index')})}
}
const daily=(period,n)=>({period,openCount:20,cartCount:n,orderCount:2,orderSum:200,buyoutCount:1,cancelCount:1})
test('WB month, past period, daily cart, incomplete dates fail closed and old rows survive 429',async()=>{
 let fail=false
 const t=setup(wb,({body:b})=>{
  if(fail)throw Object.assign(Error('limited'),{status:429})
  return {data:{currency:'RUB',products:[{product:{nmId:1,vendorCode:'fixture',title:'Test',email:'private'},
   statistic:{selected:daily(b.selectedPeriod,8),past:daily(b.pastPeriod,5)}}]}}
 })
 const from=shiftDay(today,-30)
 for(let n=0;n<31;n++)assert.deepEqual((await t.run()).failures,[])
 assert.equal(t.calls.length,31)
 const call=t.query('wb')
 const filters={from,to:today,firstHistoryDay:shiftDay(today,-6)}
 const summary=await loadWbFunnelReport(filters,call,{pause:async()=>{}})
 assert.equal(summary.rows[0].totals.cart,158)
 assert.equal(summary.rows[0].totals.cartRate,158/620*100)
 const dailyReport=await loadWbDailyFunnel(filters,call,{summary,pause:async()=>{}})
 assert.equal(dailyReport.days.at(-1).totals.cart,8)
 assert.equal(dailyReport.days[0].totals.cart,5)
 const single=await loadWbFunnelReport({from:today,to:today},call,{})
 assert.equal(single.rows[0].comparison.cartCountDynamic,60)
 await assert.rejects(call('salesFunnel',{selectedPeriod:{start:'2025-01-01',end:'2025-01-01'}}),{status:503})
 const saved=await t.load('analytics-wb-2026-03')
 assert.doesNotMatch(JSON.stringify(saved),/private/)
 fail=true
 assert.deepEqual((await t.run()).failures,[{name:'wb',status:429}])
 assert.deepEqual(await t.load('analytics-wb-2026-03'),saved)
 assert.equal(t.calls.length,32)
})
test('Ozon SKU/day and cart aggregation, weekly search, pagination and no direct reads',async()=>{
 const t=setup(seller,({op,body})=>{
  if(op==='sellerInfo')return {subscription:{type:'PREMIUM_PLUS'}}
  if(op==='productQueries')return {queries:[{sku:123,query:'test',gmv:100,order_count:1,position:1,currency:'RUB'}]}
  return {result:{data:dateRange(body.date_from,body.date_to).flatMap(d=>['123','456'].map(sku=>({
   dimensions:[{id:sku},{id:d}],metrics:[1,10,12,8,2,1,0,0]})))}}
 },[{ozonSku:'123'}])
 for(let i=0;i<5;i++)assert.deepEqual((await t.run()).failures,[])
 const count=t.calls.length,call=t.query('ozon')
 const report=await loadOzonFunnel({from:shiftDay(today,-29),to:today},call,{pause:async()=>{}})
 assert.equal(report.totals.cart,120)
 assert.equal(report.totals.orderSum,600)
 const filtered=await call('salesFunnel',{date_from:yesterday,date_to:today,dimension:['sku','day'],metrics:['hits_tocart'],
  filters:[{key:'sku',op:'EQ',value:'123'}],limit:1,offset:1})
 assert.deepEqual(filtered.result.data,[{dimensions:[{id:'123'},{id:today}],metrics:[2]}])
 const search=await loadRecentOzonQueries(['123'],today,call)
 assert.equal(search.rows[0].orders,1)
 await assert.rejects(loadRecentOzonQueries(['789'],today,call),{status:503})
 assert.equal(t.calls.length,count)
 assert.equal(t.calls.filter(c=>c.op==='sellerInfo').length,1)
})
test('Ozon stage never exposes a partial page or changes the offset on failure',async()=>{
 let page=0
 const t=setup(seller,({op,body})=>{
  if(op==='sellerInfo')return {subscription:{type:'BASIC'}}
  if(!page++)return {result:{data:Array.from({length:1000},(_,i)=>({dimensions:[{id:String(i+1)},{id:today}],metrics:[2,50]}))}}
  if(page===2)throw Error('offline')
  return {result:{data:[]}}
 })
 await t.run()
 assert.equal(await t.load('analytics-ozon-2026-03'),null)
 await t.run()
 await t.run()
 assert.deepEqual(t.calls.filter(c=>c.op==='salesFunnel').map(c=>c.body.offset),[0,1000,1000])
 const result=await t.query('ozon')('salesFunnel',{date_from:today,date_to:today,dimension:['day'],metrics:['revenue']})
 assert.equal(result.result.data[0].metrics[0],50000)
 await assert.rejects(t.query('ozon')('salesFunnel',{date_from:today,date_to:today,dimension:['day'],metrics:['hits_tocart']}),{status:403})
})
test('Performance combines recent and historical clicks through the public reader, one archive for all clients',async()=>{
 let state='IN_PROGRESS'
 const t=setup(ads,({op,body})=>{
  if(op==='campaigns')return {list:[{id:'99',title:'Test',paymentType:'CPC',createdAt:'2026-01-01'}]}
  if(op==='recent')return {rows:[{campaignId:'99',sku:'77',date:today,views:10,clicks:6,toCart:3,orders:2,expense:30,sales:80}]}
  if(op==='submit')return {UUID:uuid}
  if(op==='status')return {state}
  if(op==='report')return Buffer.from('SKU;Дата;Показы;Клики;В корзину;Расход;Заказы;Продажи\n77;2026-03-01;50;9;4;25;2;80').toString('base64')
  throw Error('unexpected')
 })
 assert.deepEqual((await t.run()).failures,[])
 const call=t.query('ozon','performance')
 await assert.rejects(call('recent',{dateFrom:last,dateTo:last,campaignIds:['99']}),{status:503})
 state='OK'
 assert.deepEqual((await t.run()).failures,[])
 const count=t.calls.length
 for(let run=0;run<2;run++){
  const result=await loadOzonPerformance(null,{from:'2026-02-01',to:today},{id:'test',secret:'test'},call,{today,wait:async()=>{}})
  assert.equal(result.rows.find(row=>row.day===last).clicks,9)
  assert.equal(result.rows.find(row=>row.day===last).cart,4)
  assert.equal(result.rows.find(row=>row.day===today).clicks,6)
  assert.equal(result.rows.find(row=>row.day===today).orders,2)
  assert.equal(result.rows.find(row=>row.day===last).expense,25)
 }
 assert.equal(t.calls.length,count)
 assert.equal(t.calls.filter(c=>c.op==='submit').length,1)
 assert.doesNotMatch(JSON.stringify([...t.db]),/fixture-performance/)
})
test('unrelated operations stay available to other providers',async()=>{
 assert.equal(await analyticsRead({kind:'market',market:'ozon',op:'info'},()=>assert.fail()),undefined)
 assert.equal(await analyticsRead({kind:'order',market:'wb',op:'wbOrders'},()=>assert.fail()),undefined)
})
test('WB maintains backfill when no past statistics are supplied',async()=>{
 const t=setup(wb,({body:b})=>({data:{currency:'RUB',products:[{product:{nmId:1},statistic:{selected:daily(b.selectedPeriod,3)}}]}}))
 await t.run()
 await t.run()
 assert.equal(t.calls[1].body.selectedPeriod.start,yesterday)
 assert.equal(t.calls[1].body.pastPeriod,undefined)
 const summary=await loadWbFunnelReport({from:yesterday,to:today},t.query('wb'),{})
 assert.equal(summary.rows[0].totals.cart,6)
})
test('unresolved query count is confirmed with a separate sales-ranked source, not a local re-sort',async()=>{
 const t=setup(seller,({op,body})=>{
  if(op==='sellerInfo')return {subscription:{type:'BASIC'}}
  if(op==='productQueries')return {queries:[{sku:123,query:'test',gmv:'12,30',order_count:body.sort_by==='BY_GMV'?2:0,currency:'RUB'}]}
  return {result:{data:[]}}
 },[{ozonSku:'123'}])
 await t.run()
 const query=t.query('ozon')
 assert.equal((await loadRecentOzonQueries(['123'],today,query)).rows[0].orders,null)
 await t.run()
 assert.equal((await loadRecentOzonQueries(['123'],today,query)).rows[0].orders,2)
})
test('switching or disconnecting Performance cannot disclose an earlier local report',async()=>{
 const keys={...ads}
 const t=setup(keys,({op})=>{
  if(op==='campaigns')return {list:[{id:'4',paymentType:'CPC',createdAt:today}]}
  if(op==='recent')return {rows:[{sku:17,campaignId:4,date:today,expense:'13,45'}]}
  throw Error('unexpected')
 })
 await t.run()
 const call=t.query('ozon','performance')
 const params={dateFrom:today,dateTo:today,campaignIds:['4']}
 assert.equal((await call('recent',params)).rows[0].expense,13.45)
 const {UUID}=await call('submit',{dateFrom:last,dateTo:today,campaigns:['4']})
 keys.adsId='99'
 await t.run()
 await assert.rejects(call('report',{uuid:UUID}),{status:503})
 delete keys.adsId
 await t.run()
 await assert.rejects(call('recent',params),{status:403})
})
test('Spark quota interruption propagates and stops subsequent API calls',async()=>{
 const t=setup({...seller,...wb},()=>{throw Object.assign(Error('quota'),{code:'budget'})})
 await assert.rejects(t.run(),{code:'budget'})
 assert.equal(t.calls.length,1)
})
