import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createCipheriv,randomBytes} from 'node:crypto'
import {zipSync} from 'fflate'
import {setLimitHandler,relayEnabled,reportSlot} from '../relay.js?v=0.2.587'
import {marketRequest} from '../marketplace-api.js'
const key={wbToken:'synthetic',ozonClient:'42',ozonKey:'example'}
const sha=s=>createHash('sha256').update(s).digest()
const secret=sha('workshop:live:v1\nsynthetic\n42\nexample').toString('hex')
const idFor=name=>sha('prepared:'+secret+':'+name).toString('hex')
function sealed(id,entry){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',sha('box:'+secret),iv)
 c.setAAD(Buffer.from(id))
 return Buffer.concat([iv,c.update(zipSync({data:Buffer.from(JSON.stringify(entry))})),c.final(),c.getAuthTag()]).toString('base64')
}
import {makeLimitHandler} from '../desktop-copy.js'
import {orderRequest} from '../marketplace-orders.js'
import {requestWbFinanceReport} from '../wb-analytics.js'
const d='2025-01-31',next='2025-02-01',at=Date.parse('2025-02-02')
const limited=()=>new Response('limited',{status:429})
const read=()=>marketRequest('ozon','accrualDay',key,{date:d,last_id:''},limited)
function setup(t,overrides={}){
 const events=[]
 setLimitHandler(makeLimitHandler({credentials:()=>key,confirm:async()=>{events.push('ask');return true},
  notify:s=>events.push(s),...overrides}))
 t.after(()=>setLimitHandler(null))
 return events
}
test('confirmed 429 fetches just one encrypted day document, then resumes direct API',async t=>{
 const events=setup(t)
 const name='orders-accrualDay-2025-01',id=idFor(reportSlot(name))
 const box=sealed(id,{v:1,name,at,data:{days:{[d]:{at,rows:[]}}}})
 const saved=global.fetch
 t.after(()=>{global.fetch=saved})
 global.fetch=async(url,init)=>{
  assert.deepEqual(events,['ask'])
  assert.equal(init.method,'GET')
  assert.equal(init.credentials,'omit')
  assert.ok(url.endsWith('/live/'+id))
  events.push('GET')
  return Response.json({fields:{box:{stringValue:box}}})
 }
 assert.deepEqual(await read(),{accruals:[],last_id:'',desktopAt:at})
 assert.match(events[2],/Firebase/)
 assert.equal(relayEnabled(),false)
 assert.deepEqual(await marketRequest('ozon','accrualDay',key,{date:d},()=>Response.json({direct:true})),{direct:true})
})
test('refusal, price writes, forbidden, today, second page and canceled request never read Firebase',async t=>{
 let count=0,reads=0
 setup(t,{confirm:()=>{count++;return false},reader:()=>{reads++}})
 await assert.rejects(read(),/отменена/)
 await assert.rejects(marketRequest('ozon','setPrice',key,{},limited))
 await assert.rejects(marketRequest('ozon','accrualDay',key,{date:d},()=>Response.json({},{status:403})))
 for(const body of [{date:'2099-12-31'},{date:d,last_id:'page2'},{date:new Date(Date.now()+10800000).toISOString().slice(0,10)}])
  await assert.rejects(marketRequest('ozon','accrualDay',key,body,limited))
 await assert.rejects(orderRequest('wbReportSales',key,{dateFrom:d,flag:1},limited,{signal:AbortSignal.abort()}))
 assert.equal(count,1)
 assert.equal(reads,0)
})
test('incomplete or intraday copy cannot become a zero',async t=>{
 let data
 setup(t,{reader:()=>async()=>({at,data})})
 for(const value of [null,{rows:[]},{at:Date.parse(d),rows:[]},{at,rows:null}]){
  data={days:{[d]:value}}
  await assert.rejects(read(),/полную копию/)
 }
})
test('account changed after consent or while reading',async t=>{
 let current=key,early=true
 setup(t,{credentials:()=>current,confirm:()=>{if(early)current={};return true},reader:()=>async()=>{
  current={}
  return {at,data:{days:{[d]:{at,rows:[]}}}}
 }})
 await assert.rejects(read(),/Кабинет/)
 current=key;early=false
 await assert.rejects(read(),/Кабинет/)
})
test('WB month boundary requires both dated finance reports',async t=>{
 const docs={}
 setup(t,{reader:()=>async name=>({at,data:docs[name]})})
 const load=()=>requestWbFinanceReport(key.wbToken,{dateFrom:d,dateTo:next,period:'daily',limit:1000,offset:0},undefined,limited)
 for(const date of [d,next]){
  docs['finance-wb-'+date.slice(0,7)]={at,from:date,to:date,rows:[{dateFrom:date,dateTo:date,reportId:date,currency:'RUB'}]}
  if(date===d)await assert.rejects(load(),/полную копию/)
 }
 assert.equal((await load()).length,2)
})
test('WB local throttle uses only complete matching days, no second seller call',async t=>{
 const docs={'orders-index':{wbReportOrders:at},'orders-wbReportOrders-2025-01':{from:d,to:d,rows:[{date:d+'T12:00:00',srid:'abc'}]}}
 setup(t,{reader:()=>async name=>({at,data:docs[name]})})
 let count=0
 const load=()=>orderRequest('wbReportOrders',key,{dateFrom:d,flag:1},()=>{count++;return limited()})
 assert.equal((await load())[0].srid,'abc')
 docs['orders-index'].wbReportOrders=Date.parse(d)
 await assert.rejects(load(),/полную копию/)
 assert.equal(count,1)
})
test('Ozon daily metrics require closed day coverage and every requested metric',async t=>{
 const docs={'analytics-index':{ozon:{[d]:next}},'analytics-ozon-2025-01':{[d]:{rows:[{sku:'5',values:[7]}],metrics:['ordered_units']}}}
 setup(t,{reader:()=>async name=>({at,data:docs[name]})})
 const load=metric=>marketRequest('ozon','salesFunnel',key,{date_from:d,date_to:d,dimension:['day'],metrics:[metric],limit:1000},limited)
 assert.deepEqual((await load('ordered_units')).result.data[0].metrics,[7])
 await assert.rejects(load('unknown'),/полную копию/)
 docs['analytics-index'].ozon[d]=d
 await assert.rejects(load('ordered_units'),/полную копию/)
})
test('WB one-card limit is complete only with the requested ID and its statistics',async t=>{
 const row={product:{nmId:'17'},metrics:{orderCount:1}}
 const docs={'analytics-index':{wb:{[d]:next}},'analytics-wb-2025-01':{[d]:{rows:[row],currency:'RUB'}}}
 setup(t,{reader:()=>async name=>({at,data:docs[name]})})
 const load=id=>marketRequest('wb','salesFunnel',key,{selectedPeriod:{start:d,end:d},nmIds:[id],limit:1,offset:0},limited)
 assert.equal((await load(17)).data.products[0].statistic.selected.orderCount,1)
 await assert.rejects(load(18),/полную копию/)
 row.metrics=null
 await assert.rejects(load(17),/полную копию/)
})
import {orderScope,liveEvidence} from '../live-orders.js?v=0.2.587'
test('copy time is confined to this refresh and source, including WB sales',async t=>{
 const docs={'orders-index':{wbReportSales:at},'orders-wbReportSales-2025-01':{from:d,to:d,rows:[]}}
 setup(t,{reader:()=>async name=>({at,data:docs[name]})})
 const auth=orderScope(key)
 const rows=await orderRequest('wbReportSales',auth,{dateFrom:d+'T00:00:00.000',flag:0},limited,{dates:[d]})
 assert.equal(rows.liveAt,at)
 assert.equal(liveEvidence(auth,['wbReportSales']).at,at)
 assert.equal(liveEvidence(auth,['wbOrders']).at,undefined)
 assert.equal(liveEvidence(orderScope(key)).at,undefined)
})
test('Ozon rejects a missing metric or missing selected SKU',async t=>{
 const docs={'analytics-index':{ozon:{[d]:next}},'analytics-ozon-2025-01':{[d]:{rows:[{sku:'5',values:[7,null]}],metrics:['ordered_units','revenue']}}}
 setup(t,{reader:()=>async name=>({at,data:docs[name]})})
 const load=(metrics,filters=[])=>marketRequest('ozon','salesFunnel',key,{date_from:d,date_to:d,dimension:['day'],metrics,filters,limit:1000},limited)
 await assert.rejects(load(['ordered_units','revenue']),/полную копию/)
 await assert.rejects(load(['ordered_units'],[{key:'sku',op:'EQ',value:'6'}]),/полную копию/)
})
