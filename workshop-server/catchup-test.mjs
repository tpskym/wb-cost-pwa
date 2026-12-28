import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
global.fetch=()=>{throw Error('Network disabled for fixtures')}
const {recoveryPlan,protectHistory,prepareOrders,prepareFinance,prepareAnalytics,reportStore,prepareReports}=await import('./build/server.mjs')
const today='2028-03-01',yesterday='2028-02-29'
const at=Date.parse(today+'T12:00:00+03:00'),hour=3600000,original=Date.now
const keys={wbToken:'fixture',ozonClient:'demo',ozonKey:'fixture'}
const job={id:'fixture',from:'2027-12-01',to:today}
const db=new Map(),load=k=>structuredClone(db.get(k)),save=(k,v)=>db.set(k,structuredClone(v))
const daily=date=>({dateFrom:date,dateTo:date,reportId:date,currency:'RUB',retailAmountSum:0,forPaySum:0,bankPaymentSum:0})
const calls=[]
async function call({op,body,market}){
 calls.push({op,body,market})
 if(op==='wbOrders')return {orders:[],next:0}
 if(op.startsWith('wbReport'))return []
 if(op==='ozonFbs'||op==='ozonFbo')return {postings:[],has_next:false}
 if(op==='accrualTypes')return {accrual_types:[]}
 if(op==='accrualDay')return {last_id:'',accruals:[]}
 if(op==='npdDocuments')return {data:{documents:[]}}
 if(op==='npdSalesReports'){
  const rows=[]
  for(let t=Date.parse(body.dateFrom);t<=Date.parse(body.dateTo);t+=24*hour)rows.push(daily(new Date(t).toISOString().slice(0,10)))
  return rows
 }
 if(op==='salesFunnel')return market==='wb'?{data:{products:[]}}:{result:{data:[]}}
 if(op==='sellerInfo')return {}
 throw Error('unexpected operation')
}
const planFor=()=>recoveryPlan(today,keys,load,job)
try{
 Date.now=()=>at
 assert.equal(await recoveryPlan(today,keys,load,null),undefined)
 assert.equal(await recoveryPlan(today,keys,load,{...job,to:'2028-02-30'}),undefined)
 let plan=await planFor()
 assert.equal(plan.from,'2028-01-31')
 assert.equal(plan.to,yesterday)
 assert.equal(plan.accrual.size,30)
 assert.equal(plan.days.length,0)
 const ctx={keys,today,call,load,save,statsNext:()=>at+180000}
 const unavailable=async req=>{
  if(req.op==='accrualDay')throw Error('missing date')
  return call(req)
 }
 await prepareOrders({...ctx,plan,call:unavailable})
 const rotated=await planFor()
 assert.equal(rotated.batch.size,4)
 assert([...rotated.batch].every(date=>!plan.batch.has(date)))
 calls.length=0
 await prepareOrders({...ctx,plan:rotated,previous:load('orders-index')})
 const resumed=calls.filter(c=>c.op==='accrualDay').map(c=>c.body.date)
 assert.equal(resumed.length,8)
 assert(resumed.includes(today)&&[...rotated.batch].every(d=>resumed.includes(d)))
 db.clear()
 const finance=()=>prepareFinance({...ctx,keys:{wbToken:keys.wbToken},plan,previous:load('finance-index')})
 for(let i=0;i<4;i++){
  calls.length=0
  const result=await prepareOrders({...ctx,plan,previous:load('orders-index')})
  assert.deepEqual(result.errors,[])
  const reads=calls.filter(c=>c.op==='accrualDay')
  assert.equal(reads.length,8)
  assert.equal(reads.filter(c=>plan.accrual.has(c.body.date)).length,i===3?6:8)
  await finance()
  plan=await planFor()
  assert.equal(plan.days.length,Math.min(30,(i+1)*8))
 }
 assert.equal(plan.finance.length,0)
 assert.equal(plan.orders.size,0)
 assert.equal(plan.accrual.size,0)
 assert.equal((await recoveryPlan(today,keys,()=>null,job)).days.length,0)
 const wb='orders-wbOrders-2028-02',wbMonth=load(wb)
 const row={order:{id:5,createdAt:'2028-01-31T21:30:00Z'},state:{id:5}}
 save(wb,{...wbMonth,rows:[row]})
 assert.deepEqual(plan.days.filter(d=>d!=='2028-02-01'),(await planFor()).days)
 row.state={id:5,wbStatus:'waiting',supplierStatus:'new'}
 save(wb,{...wbMonth,rows:[row]})
 assert.equal((await planFor()).days.length,30)
 assert.throws(()=>protectHistory(plan,'orders-wbOrders-2027-12',{rows:[{order:{id:5,createdAt:'2027-12-15'}}]},{rows:[]}))
 console.log('PASS · confirmed days, two months, leap day, eight calls per pass, no cross-account progress')
 const name='orders-accrualDay-2028-02'
 const originalMonth=load(name)
 const day=originalMonth.days[yesterday]
 day.at=Date.parse('2028-02-29T20:59:59Z')
 save(name,originalMonth)
 assert.equal((await planFor()).days.length,29)
 day.at+=1000
 save(name,originalMonth)
 assert.equal((await planFor()).days.length,30)
 day.rows=[{date:today}]
 save(name,originalMonth)
 assert.equal((await planFor()).days.length,29)
 day.rows=[]
 save(name,originalMonth)
 db.delete('orders-ozonFbo-2028-01')
 assert.equal((await planFor()).days.length,29)
 await prepareOrders({...ctx,plan:await planFor(),previous:load('orders-index')})
 assert.equal((await planFor()).days.length,30)
 const month='finance-wb-2028-02',doc=load(month)
 doc.rows=doc.rows.filter(r=>r.dateFrom!=='2028-02-03')
 save(month,doc)
 plan=await planFor()
 assert.deepEqual(plan.finance,['2028-02-03'])
 calls.length=0
 await finance()
 assert(!calls.some(r=>r.op==='npdSalesReports'&&r.body.dateFrom==='2028-02-01'))
 Date.now=()=>at+hour
 await finance()
 assert.equal((await planFor()).days.length,30)
 console.log('PASS · Moscow midnight, corrupt accrual, missing order month and WB daily hole with hourly cooldown')
 const date='2028-02-12',before={rows:[{order:{id:5,createdAt:date}}]}
 assert.throws(()=>protectHistory(plan,'orders-wbOrders-2028-02',before,{rows:[]}))
 assert.throws(()=>protectHistory(plan,name,{days:{[date]:{rows:[{accrual_id:'1'}]}}},{days:{[date]:{rows:[]}}}))
 const ads=account=>({[date]:{account,byCampaign:{'1':[]}}})
 const prior=ads('a')
 prior[date].byCampaign['1'].push({sku:'demo'})
 assert.throws(()=>protectHistory(plan,'analytics-ads-2028-02',prior,ads('a')))
 protectHistory(plan,'analytics-ads-2028-02',prior,ads('b'))
 const index={wb:{},ozon:{[today]:today},older:true}
 for(const d of plan.days)if(d!==date)for(const tag of ['wb','ozon']){
  index[tag][d]=today
  const key='analytics-'+tag+'-'+d.slice(0,7)
  save(key,{...load(key),[d]:{rows:[]}})
 }
 save('analytics-index',index)
 calls.length=0
 await prepareAnalytics({...ctx,plan:await planFor(),previous:index})
 const funnel=calls.filter(c=>c.op==='salesFunnel')
 assert.equal(funnel.find(c=>c.market==='wb').body.pastPeriod.start,date)
 assert.equal(funnel.find(c=>c.market==='ozon').body.date_to,date)
 console.log('PASS · prevent truncation, independent Performance account and funnel catch-up')
 const cwd=process.cwd(),dir=mkdtempSync(tmpdir()+'/catchup-')
 const transport=global.fetch
 try{
  process.chdir(dir)
  let mismatch=false,receipt
  const cloud=new Map()
  global.fetch=async(url,options)=>{
   if(url.includes('oauth2.'))return Response.json({access_token:'fixture'})
   if(!url.includes('firestore.googleapis.com'))return new Response('',{status:403})
   if(url.endsWith(':commit')){
    const {writes}=JSON.parse(options.body)
    for(const {update} of writes)cloud.set(update.name,update)
    return Response.json({writeResults:writes.map(()=>({}))})
   }
   const doc=cloud.get(url.split('/v1/')[1])
   if(!doc)return new Response('',{status:404})
   return Response.json(mismatch?{}:{...doc,updateTime:'2026-01-01T00:00:00Z'})
  }
  const config={keys:{ozonKey:keys.ozonKey,ozonClient:keys.ozonClient},
   recovery:()=>({...job,from:yesterday,to:yesterday}),progress:value=>{receipt=value},
   service:{project_id:'masterskaya-513511',client_email:'test@example.invalid',
    private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}}
  const store=reportStore(config)
  for(const key of ['orders-index','orders-accrualTypes','orders-ozonFbo-2028-02','orders-ozonFbs-2028-02'])
   await store.save(key,load(key))
  mismatch=true
  await assert.rejects(store.save(name,load(name)),/verification/)
  await prepareReports(config)
  assert.deepEqual(receipt,{id:job.id,days:[]})
  mismatch=false
  await prepareReports(config)
  assert.deepEqual(receipt,{id:job.id,days:[yesterday]})
  await prepareReports({...config,keys:{...config.keys,ozonClient:'other'}})
  assert.deepEqual(receipt,{id:job.id,days:[]})
  console.log('PASS · withheld progress until verified retry from disk, including account change')
 }finally{
  global.fetch=transport
  process.chdir(cwd)
  rmSync(dir,{recursive:true,force:true})
 }
}finally{Date.now=original}

// Empty installation with a cross-year interval, two marketplace schemes,
// one missing return and a deferred WB statistics slot.
try{
 db.clear()
 const start='2027-01-15',date0=Date.parse(start+'T12:00:00+03:00')
 let tick=date0
 Date.now=()=>tick
 const job60={id:'emergency',emergency:true,from:'2026-10-12',to:'2027-01-14'}
 const inspect=()=>recoveryPlan(start,keys,load,job60)
 let p=await inspect()
 assert.equal(p.from,'2026-11-16')
 let broken=true
 async function pass(plan,stats=180000){
  calls.length=0
  const ctx={keys,today:start,call:async req=>{
   if(req.op==='accrualDay'&&broken&&req.body.date==='2027-01-14'){
    calls.push(req)
    throw Error('missing')
   }
   return call(req)
  },load,save,statsNext:()=>tick+stats,plan}
  await prepareOrders({...ctx,previous:load('orders-index')})
  await prepareFinance({...ctx,previous:load('finance-index')})
  for(const [op,max] of Object.entries({ozonFbo:1,ozonFbs:1,wbReportSales:1,wbReportOrders:1,npdSalesReports:1,accrualDay:8}))
   assert(calls.filter(c=>c.op===op).length<=max,op)
 }
 await pass(p,20000)
 assert(!calls.some(c=>c.op.startsWith('wbReport')))
 p=await inspect()
 for(let n=1;n<9;n++){
  tick+=15*60000
  await pass(p)
  if(n<4)assert(!calls.some(c=>c.op==='accrualDay'&&c.body.date===job60.to))
  if(n>1)assert(!calls.some(c=>c.op.startsWith('wbReport')))
  p=await inspect()
 }
 assert.equal(p.days.length,59)
 assert.deepEqual([...p.accrual],[job60.to])
 broken=false
 tick+=hour
 await pass(p=await inspect())
 assert.deepEqual(calls.map(c=>c.op),['accrualDay'])
 p=await inspect()
 assert.equal(p.days.length,60)
 tick+=8*hour
 await pass(p)
 assert.equal(calls.length,0)
 db.delete('orders-ozonFbs-2026-12')
 await pass(await inspect())
 assert.deepEqual(calls.map(c=>c.op),['ozonFbs'])
 assert.equal((await inspect()).days.length,60)
 console.log('PASS · 60 days across 3 months, hourly retry, verified dates only, no historical re-fetch')
}finally{Date.now=original}
