import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
const cwd=process.cwd(),dir=mkdtempSync(tmpdir()+'/emergency-')
const cloud=new Map()
let deny=false,expired=false,writes=0,reads=0,market=0,down=false
const stamp='2026-12-01T10:00:00.000Z'
global.fetch=async (url,options)=>{
 if(!url.startsWith('https://firestore.googleapis.com/')&&!url.includes('oauth2.googleapis.com')){
  market++
  throw Error('unexpected seller request')
 }
 if(down)return new Response('',{status:503})
 if(url.includes('oauth2.'))return Response.json({access_token:'test'})
 if(url.endsWith(':commit')){
  const batch=JSON.parse(options.body).writes
  for(const row of batch){
   const {update,currentDocument}=row
   if(currentDocument?.exists===false&&cloud.has(update.name))return new Response('',{status:409})
   if(currentDocument?.updateTime&&cloud.get(update.name)?.updateTime!==currentDocument.updateTime)return new Response('',{status:409})
   cloud.set(update.name,{...update,updateTime:stamp});writes++
  }
  return Response.json({writeResults:batch.map(()=>({}))})
 }
 reads++
 if(deny||expired&&!options.headers?.Authorization)return new Response('',{status:403})
 const doc=cloud.get(url.split('/v1/')[1])
 return doc?Response.json(doc):new Response('',{status:404})
}
const {publishLive,cloudLive,ensureCoverage,reportStore,prepareReports,archiveLive}=await import('./build/server.mjs')
const keys={ozonClient:'42',ozonKey:'fixture'}
const service={project_id:'masterskaya-513511',client_email:'test@example.invalid',private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}
const date=n=>new Date(Date.now()+10800000-n*86400000).toISOString().slice(0,10)
const job={from:date(60),to:date(1),emergency:true,id:'demo'}
let receipt
const config={keys,service,recovery:()=>job,progress:p=>receipt=p}
try{
 process.chdir(dir)
 const prior={version:1,at:Date.now()-1,today:date(0),from:date(6),parts:{ozonDays:{rows:[{date:date(1),buyouts:[{}]}]}},errors:{}}
 await publishLive(keys,prior,service,fetch,{exists:false})
 deny=true
 await assert.rejects(cloudLive(keys,service),{status:403})
 deny=false;expired=true
 const restored=await cloudLive(keys,service)
 expired=false
 assert.deepEqual(restored.data,prior)
 assert.deepEqual(restored.condition,{updateTime:stamp})
 await assert.rejects(publishLive(keys,prior,service,fetch,{exists:false}))
 assert.throws(()=>ensureCoverage(prior,{...prior,at:Date.now()+1,parts:{}}))
 assert.throws(()=>ensureCoverage(prior,{...prior,at:Date.now()+1,parts:{ozonDays:{rows:[{date:date(1)}]}}}))
 const rows=[{id:1,createdAt:date(1)+'T12:00:00Z'},{id:2,createdAt:date(1)+'T13:00:00Z'}]
 const previous={...prior,today:date(1),parts:{wbOrders:{rows}}}
 assert.throws(()=>ensureCoverage(previous,{...prior,at:prior.at+1,parts:{wbOrders:{rows:rows.slice(1)}}}))
 const archive={...prior,today:date(2)}
 await archiveLive(keys,archive,service)
 const store=reportStore(config)
 const index={ozonFbo:{},ozonFbs:{}},at=Date.now(),months={}
 for(let n=1;n<=60;n++){
  const m=date(n).slice(0,7)
  months[m]??={}
  months[m][date(n)]={at,rows:[],shipmentVersion:1}
 }
 for(const [m,days] of Object.entries(months)){
  for(const op of ['ozonFbo','ozonFbs']){
   index[op][m]=at
   await store.save('orders-'+op+'-'+m,{from:job.from,to:job.to,rows:[]})
  }
  await store.save('orders-accrualDay-'+m,{days})
 }
 await store.save('orders-accrualTypes',{accrual_types:[]})
 await store.save('orders-index',index)
 const expected=writes
 rmSync('archive',{recursive:true})
 assert.deepEqual(await prepareReports({...config,waiting:()=>true}),{scanning:true})
 down=true
 await assert.rejects(prepareReports(config))
 assert.equal(writes,expected);assert.equal(market,0)
 down=false
 for(let n=0;n<6&&!receipt;n++){
  const before=reads
  await prepareReports(config)
  assert.ok(reads-before<=40)
 }
 assert.equal(receipt.days.length,60)
 assert.equal(readdirSync('archive').filter(n=>n.endsWith('.day')).length,1)
 const before=reads
 await prepareReports(config)
 assert.equal(reads,before)
 assert.equal(writes,expected)
 assert.equal(market,0)
 console.log('PASS empty local archive, offline, resumed bounded scan, 60 verified days, no seller calls or cloud writes, live precondition')
}finally{process.chdir(cwd);rmSync(dir,{recursive:true,force:true})}
