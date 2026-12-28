import test from 'node:test'
import assert from 'node:assert/strict'
import {makeDesktopHandler} from '../desktop-copy.js'
import {setDesktopHandler} from '../relay.js?v=0.2.587'
import {marketRequest} from '../marketplace-api.js'
import {orderRequest,readOzonPostingPages,orderPeriod} from '../marketplace-orders.js'
import {readLiveOzonDay,orderScope} from '../live-orders.js?v=0.2.587'
import {requestWbFinanceReport} from '../wb-analytics.js'

const key={wbToken:'synthetic-wb',ozonClient:'42',ozonKey:'synthetic-ozon'}
const at=Date.now(),day=n=>new Date(at+10800000+n*86400000).toISOString().slice(0,10)
const yesterday=day(-1),today=day(0),month=yesterday.slice(0,7)
function setup(t,docs){
 const reads=[]
 let current=key
 setDesktopHandler(makeDesktopHandler({credentials:()=>current,reader:()=>async name=>{
  reads.push(name)
  return {at,data:docs[name]}
 }}))
 t.after(()=>setDesktopHandler(null))
 return {reads,switchTo:other=>{current=other}}
}

test('Ozon reads a confirmed empty day, never asks Firebase for today',async t=>{
 const {reads}=setup(t,{['orders-accrualDay-'+month]:{days:{[yesterday]:{at,rows:[]}}},'orders-accrualTypes':{accrual_types:[]}})
 const scope=orderScope(key)
 assert.equal((await readLiveOzonDay(scope,yesterday)).total,0)
 reads.length=0
 assert.equal(await readLiveOzonDay(scope,today),null)
 assert.deepEqual(reads,[])
})

test('Ozon continues on the direct day after joining two sources',async t=>{
 setup(t,{'orders-index':{ozonFbs:{[month]:at}},['orders-ozonFbs-'+month]:{from:yesterday,to:yesterday,rows:[{created_at:yesterday+'T12:00:00+03:00',posting_number:'a'}]}})
 const calls=[],rows=[]
 const api=async(url,init)=>{
  const body=JSON.parse(init.body)
  calls.push(body)
  return Response.json({postings:[{posting_number:body.cursor?'c':'b'}],has_next:!body.cursor,cursor:'page2'})
 }
 for await(const page of readOzonPostingPages('ozon-fbs',orderPeriod(yesterday,today,at),(op,b)=>orderRequest(op,key,b,api),{pause:async()=>{}}))rows.push(...page)
 assert.deepEqual(rows.map(r=>r.posting_number),['a','b','c'])
 assert.deepEqual(calls.map(c=>c.filter.since),Array(2).fill(new Date(today+'T00:00:00+03:00').toISOString()))
})

test('WB queries only the gap between completed finance days',async t=>{
 const docs={},calls=[]
 const report=d=>({dateFrom:d,dateTo:d,reportId:d,currency:'RUB'})
 for(const d of [day(-3),yesterday]){
  const doc=docs['finance-wb-'+d.slice(0,7)]??={at,from:day(-3),to:yesterday,rows:[]}
  doc.rows.push(report(d))
 }
 setup(t,docs)
 const result=await requestWbFinanceReport(key.wbToken,{dateFrom:day(-3),dateTo:yesterday,period:'daily',offset:0,limit:1000},undefined,async(url,init)=>{
  calls.push(JSON.parse(init.body))
  return Response.json([report(day(-2))])
 })
 assert.deepEqual(calls.map(c=>[c.dateFrom,c.dateTo]),[[day(-2),day(-2)]])
 assert.equal(result.length,3)
 assert.equal(result.filter(r=>r.desktopAt===at).length,2)
})

test('Catalog rejects changed account and reads missing IDs directly',async t=>{
 const {switchTo}=setup(t,{'catalog-ozon-info':{at,rows:[{offer_id:'A'}]}})
 const view={},next={...key,ozonClient:'43'}
 let calls=0
 const api=()=>{calls++;return Response.json({items:[]})}
 const load=cred=>marketRequest('ozon','info',cred,{offer_id:['A','B']},api,{view})
 await load(key)
 switchTo(next)
 await assert.rejects(load(next),/Кабинет/)
 assert.equal(calls,1)
})

test('WB writes and subsequent verification bypass the prepared snapshot',async t=>{
 setup(t,{'catalog-wb-pricesAll':{at,rows:[{nmID:17}]}})
 let calls=0
 const api=()=>{calls++;return Response.json({data:{listGoods:[]}})}
 const load=()=>marketRequest('wb','pricesAll',key,{offset:0},api,{view:{}})
 await load()
 assert.equal(calls,0)
 await marketRequest('wb','setPrice',key,{data:[]},api)
 await load()
 assert.equal(calls,2)
})

test('WB reads directly if the prepared snapshot predates local orders',async t=>{
 setup(t,{'orders-index':{wbReportOrders:at},['orders-wbReportOrders-'+month]:{from:yesterday,to:yesterday,rows:[{date:yesterday+'T12:00:00',srid:'one'}]}})
 let calls=0
 const load=notBefore=>orderRequest('wbReportOrders',key,{dateFrom:yesterday,flag:1},()=>{calls++;return Response.json([])},{notBefore})
 assert.equal((await load(at+1)).length,0)
 assert.equal((await load(at)).length,1)
 assert.equal(calls,1)
})
