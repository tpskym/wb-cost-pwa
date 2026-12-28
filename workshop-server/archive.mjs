import {accountArchive,serverGet,scanCloud,inspectSnapshot,ensureCoverage} from './emergency.mjs'
import {fetchPrepared,guardReport} from './restore.mjs'
import {hasDaily} from './wb-daily.mjs'
import {recoveryPlan,protectHistory} from './catchup.mjs'
import {financeReports,closedOzonDay} from 'pwa/daily-finance.js'
import {summarizeAccruals,parseAccrualTypes} from 'pwa/ozon-analytics.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {linkAccruals,returnIndex} from './returns.mjs'
import fs from 'node:fs'
import {createDecipheriv,randomBytes} from 'node:crypto'
import {unzipSync} from 'fflate'
import {digest,seal,credentialSecret,api,prefix,request,authorize} from './live.mjs'

const day=86400000,limit=768*1024*1024,cloudLimit=1073741824
const sha=s=>digest(s).toString('hex')
import {prepareCatalog} from 'pwa/prepared-catalog.js'
import {prepareAnalytics} from 'pwa/prepared-analytics.js'
import {prepareOrders} from 'pwa/prepared-orders.js'
import {prepareFinance} from 'pwa/prepared-finance.js'
import {executeRead} from 'pwa/relay-execute.js'
import {reportSlot} from 'pwa/relay.js'
function read(secret,id,box){
 const raw=Buffer.from(box,'base64')
 const d=createDecipheriv('aes-256-gcm',digest('box:'+secret),raw.subarray(0,12))
 d.setAAD(Buffer.from(id));d.setAuthTag(raw.subarray(-16))
 const plain=Buffer.concat([d.update(raw.subarray(12,-16)),d.final()])
 return JSON.parse(Buffer.from(unzipSync(plain,{filter:f=>f.name==='data'&&f.originalSize<=33554432}).data))
}
function put(path,data,verify=()=>{}){
 const tmp=path+'.'+randomBytes(8).toString('hex')
 try{
  fs.writeFileSync(tmp,data,{mode:0o600,flag:'wx'})
  verify(fs.readFileSync(tmp,'utf8'))
  fs.renameSync(tmp,path)
 }finally{fs.rmSync(tmp,{force:true})}
}
function files(root){
 fs.mkdirSync(root,{mode:0o700,recursive:true})
 return fs.readdirSync(root).filter(x=>/^[0-9a-f]{64}\.(day|cache|size|pending)$/.test(x)).map(name=>{
  const path=root+'/'+name,s=fs.statSync(path)
  return {path,size:s.size,at:s.mtimeMs}
 })
}
function usage(root,rows=files(root)){
 const bytes=rows.reduce((n,r)=>n+r.size,0)
 const cloudBytes=2000000+rows.reduce((n,r)=>n+(r.path.endsWith('.day')?r.size+4096:r.path.endsWith('.size')?Number(fs.readFileSync(r.path,'utf8')):0),0)
 if(!Number.isSafeInteger(cloudBytes))throw Error('usage')
 if(cloudBytes>0.86*cloudLimit)throw Error('cloud capacity')
 put(root+'/../archive-status.json',JSON.stringify({bytes,limit,cloudBytes,cloudLimit}))
 return bytes
}
// Each day's sealed snapshot includes the last seven days, so late changes
// are retained too. The same 731 slots are reused per account.
export const hasArchive=keys=>accountArchive(keys,'archive',read)
export async function cloudLive(keys,service,fetcher=fetch){
 const secret=credentialSecret(keys)
 const result=await inspectSnapshot(secret,sha('read:'+secret),read,fetcher,service)
 if(result.data&&result.data.version!==1)throw Error('snapshot version')
 return result
}
export async function archiveLive(keys,snapshot,service,{root='archive',fetcher=fetch,now=Date.now}={}){
 const secret=credentialSecret(keys),date=Date.parse(snapshot.today+'T00:00:00Z')
 if(!Number.isFinite(date)||!Object.keys(snapshot.parts||{}).length||Object.keys(snapshot.errors||{}).length)return false
 const id=sha('history:'+secret+':'+(date/day%731)),file=root+'/'+id+'.day'
 const rows=files(root)
 if(fs.existsSync(file)){
  const previous=read(secret,id,fs.readFileSync(file,'utf8'))
  if(previous.today>snapshot.today||previous.at>=snapshot.at||previous.at+3600000>now()&&previous.today===snapshot.today)return false
  if(previous.today===snapshot.today&&Object.keys(previous.parts).some(k=>!snapshot.parts[k]))return false
 }
 const remote=await inspectSnapshot(secret,id,read,fetcher,service)
 if(remote.data?.today>snapshot.today)return false
 if(remote.data?.today===snapshot.today){
  if(remote.data.at>=snapshot.at||remote.data.at+3600000>now()){
   put(file,remote.box,s=>read(secret,id,s))
   return false
  }
  ensureCoverage(remote.data,snapshot)
 }
 const box=seal(secret,id,snapshot,12582912,780000)
 const bytes=usage(root,rows)
 if(bytes+box.length>limit)throw Error('archive capacity')
 const token=await authorize(service,fetcher)
 const name=prefix+'/live/'+id
 const fields={box:{stringValue:box},expires:{timestampValue:new Date(now()+731*day).toISOString()}}
 const result=await request(fetcher,api+':commit',{method:'POST',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({writes:[{update:{name,fields},currentDocument:remote.condition}]})})
 if(!result.writeResults?.length)throw Error('archive commit')
 const back=await request(fetcher,api+'/live/'+id)
 if(back?.fields?.box?.stringValue!==box)throw Error('archive verification')
 put(file,box,s=>read(secret,id,s))
 usage(root)
 return true
}

export function reportStore({keys,service},budget=()=>{},{root='archive',fetcher=fetch,now=Date.now}={}){
 const secret=credentialSecret(keys)
 let token,renew=0
 const names=name=>{
  const label='prepared:'+secret+':'+reportSlot(name)
  const id=sha(label)
  return {label,id,file:root+'/'+id+'.cache',size:root+'/'+id+'.size'}
 }
 function local(id,file){
  return fs.existsSync(file)?read(secret,id,fs.readFileSync(file,'utf8')):null
 }
 function load(name){
  const {id,file}=names(name),old=local(id,root+'/'+id+'.pending')||local(id,file)
  return old?.name===name?old.data:null
 }
 async function get(id){
  budget('reads',1)
  const doc=await serverGet(service,fetcher,id)
  const box=doc?.fields?.box?.stringValue
  if(typeof box!=='string'||!box.length||box.length>900000)throw Error('report verification')
  budget('bytes',box.length)
  return {box,updateTime:doc.updateTime}
 }
 const remote=name=>fetchPrepared({...names(name),get,now,sha,names,read:(id,box)=>read(secret,id,box)})
 function install({entry,box}){
  const {id,file,size}=names(entry.name)
  const rows=files(root)
  if(usage(root,rows)+box.length>limit)throw Error('archive capacity')
  const cap=box.length>900000?box.length*2+960000:box.length+4096
  put(size,String(Math.max(cap,fs.existsSync(size)?Number(fs.readFileSync(size,'utf8')):0)))
  put(file,box,s=>read(secret,id,s))
  usage(root)
 }
 async function restore(name){
  const {id,file}=names(name)
  let cached
  try{cached=local(id,file)}
  catch(e){
   if(e.code&&e.code.startsWith('E')&&!e.code.startsWith('ERR_'))throw e
   fs.renameSync(file,file+'.damaged-'+now())
  }
  if(cached?.name===name)return 'local'
  const result=await remote(name)
  if(!result.entry)return result.status
  if(result.entry.name!==name)return 'absent'
  guardReport(cached,result.entry)
  install(result)
  return 'restored'
 }
 async function publish(entries,ttl,condition){
  budget('writes',entries.length)
  budget('reads',entries.length)
  budget('bytes',entries.reduce((n,item)=>n+item.box.length,0))
  if(renew<=now()){
   token=await authorize(service,fetcher)
   renew=now()+3000000
  }
  const writes=entries.map(({id,box})=>({update:{name:prefix+'/live/'+id,
   fields:{box:{stringValue:box},expires:{timestampValue:new Date(now()+ttl).toISOString()}}}}))
  // One transaction keeps even an unknown active bank intact on conflict.
  writes[writes.length-1].currentDocument=condition
  const result=await request(fetcher,api+':commit',{method:'POST',
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({writes})})
  if(result?.writeResults?.length!==entries.length)throw Error('report commit')
  for(const entry of entries){
   const check=await request(fetcher,api+'/live/'+entry.id)
   if(check?.fields?.box?.stringValue!==entry.box)throw Error('report verification')
  }
 }
 async function save(name,data){
  if(data===undefined||data===null)throw Error('missing report')
  const rows=files(root)
  const {label,id,file,size}=names(name),old=local(id,file),at=now()
  guardReport(old,{name,data,at})
  if(fs.existsSync(root+'/'+id+'.pending'))throw Error('retry previous upload first')
  const bank=old?.bank===1?0:1
  const box=seal(secret,id,{v:1,at,name,bank,data},33554432,7200000)
  const bytes=usage(root,rows)
  const current=JSON.parse(fs.readFileSync(root+'/../archive-status.json','utf8'))
  const prev=fs.existsSync(size)?Number(fs.readFileSync(size,'utf8')):0
  const cap=Math.max(prev,box.length>900000?box.length*2+960000:box.length+4096)
  if(bytes+box.length>limit||current.cloudBytes+cap-prev>cloudLimit*0.85)throw Error('archive capacity')
  // Charge the maximum footprint before an interrupted upload can strand parts.
  put(size,String(cap))
  const pending=root+'/'+id+'.pending'
  put(pending,box,s=>read(secret,id,s))
  await send(name,id,label,file,bank,box,at)
 }
 async function send(name,id,label,file,bank,box,at){
  const ttl=731*day
  const pending=root+'/'+id+'.pending'
  const current=await remote(name)
  if(current.box!==box){
   const next=read(secret,id,box)
   try{guardReport(current.entry,next)}
   catch(error){
    // Another verified publisher already advanced this head, or this
    // machine lost the old partition. Keep both pieces for diagnosis.
    guardReport(local(id,file),current.entry)
    install(current)
    fs.renameSync(pending,pending+'.conflict')
    throw error
   }
   const chunks=[]
   let final=box
   if(box.length>900000){
    if(bank===current.entry?.bank){
     bank=1-bank
     box=seal(secret,id,{...next,bank},33554432,7200000)
     put(pending,box,s=>read(secret,id,s))
    }
    for(let n=0;n<box.length;n+=900000)
     chunks.push({id:sha(label+':'+bank+':'+chunks.length),box:box.slice(n,n+900000)})
    final=seal(secret,id,{v:1,at,name,bank,chunks:chunks.length})
   }
   await publish([...chunks,{id,box:final}],ttl,current.condition)
  }
  fs.renameSync(pending,file)
  usage(root)
 }
 async function retry(){
  const failed=[]
  const pending=files(root).filter(r=>r.path.endsWith('.pending')).sort((a,b)=>a.at-b.at)
  for(const {path} of pending){
   const id=path.slice(-72,-8),box=fs.readFileSync(path,'utf8')
   let entry
   try{entry=read(secret,id,box)}catch{continue}
   const {name,bank,at}=entry
   const dest=names(name)
   if(id!==dest.id)continue
   try{await send(name,id,dest.label,dest.file,bank,box,at)}
   catch(e){if(e.code==='budget')throw e;failed.push(name);if(failed.length>=2)break}
  }
  return failed
 }
 function verified(name){
  const {id,file}=names(name),old=local(id,file)
  return old?.name===name?old.data:null
 }
 return {load,save,retry,verified,restore}
}
export async function readPrepared(req,keys,returns,request){
 const value=await executeRead(req,keys,request)
 if(req.market==='ozon'&&req.op==='accrualDay')linkAccruals(value,returns)
 return value
}
// Local health counters only. A successful scheduled pass does not imply
// yesterday's document exists. Never count an upload pending verification.
export async function reportCoverage(today,keys,verified,week){
 const result={}
 if(keys.wbToken){
  const yesterday=shiftDay(today,-1)
  const data=verified('finance-wb-'+yesterday.slice(0,7))
  result.wbYesterday=!!data&&data.from<=yesterday&&data.to>=yesterday&&await hasDaily(data.rows,yesterday)
 }
 if(keys.ozonClient){
  const types=parseAccrualTypes(verified('orders-accrualTypes')||{accrual_types:[]})
  const days=[],months=new Map(),live=new Map((week?.()||[]).map(d=>[d.date,d]))
  for(let i=0;i<90;i++){
   const date=shiftDay(today,-i),month=date.slice(0,7)
   let row=live.get(date)
   if(!row||i&&!closedOzonDay(row,date)){
    if(!months.has(month))months.set(month,verified('orders-accrualDay-'+month)?.days||{})
    const older=months.get(month)[date]
    if(!older)continue
    row=summarizeAccruals(date,older.rows,types,new Date(older.at).toISOString())
   }
   if(!i||closedOzonDay(row,date))days.push(row)
  }
  const account={clientId:keys.ozonClient,days}
  const {ozon}=financeReports({ozonAnalytics:{accounts:[account]}},{ozonClient:keys.ozonClient},today)
  result.ozonDays=ozon.size
  result.reviewDays=[...ozon.values()].filter(r=>r.needsRefunds||r.unmatchedRefunds).length
 }
 return result
}
export async function prepareReports(config,budget=()=>{}){
 if(config.waiting?.())return {scanning:true}
 const {keys,statsNext}=config
 const returns=returnIndex(config.returns?.())
 const storage=reportStore(config,budget)
 const {load,save:store,retry,verified}=storage
 const today=new Date(Date.now()+10800000).toISOString().slice(0,10)
 const recovery=config.recovery?.()
 if(recovery?.emergency){
  const done=await scanCloud({keys,service:config.service,today,job:recovery,store:storage,decode:read,put,budget})
  if(!done||config.recovery()?.id!==recovery.id)return {scanning:true}
 }
 const errors=await retry(),cool=new Map(),progress={}
 const plan=await recoveryPlan(today,keys,verified,recovery)
 async function save(name,data){
  if(plan&&/^(orders|analytics)-.*-\d{4}-\d{2}$/.test(name))protectHistory(plan,name,load(name),data)
  await store(name,data)
 }
 let coverage
 function record(key,code){
  progress[key]=code
  put('report-status.json',JSON.stringify({at:Date.now(),progress,coverage}))
 }
 const call=async req=>{
  const key=req.market+':'+req.op
  if(cool.has(key))throw cool.get(key)
  try{
   const value=await readPrepared(req,keys,returns)
   record(key,200)
   return value
  }
  catch(e){record(key,Number(e.status)||503);if([401,403,429].includes(e.status))cool.set(key,e);throw e}
 }
 async function run(prefix,prepare,products){
  try{
   const previous=load(prefix+'-index')||{}
   const result=await prepare({keys,today,call,save,load,previous,statsNext,products,plan,onError:()=>errors.push(prefix)})
   if(result?.errors?.length||result?.failures?.length)errors.push(prefix)
   record(prefix,errors.includes(prefix)?206:200)
   return result
  }catch(e){
   record(prefix,Number(e.status)||503)
   if(e?.code==='budget')throw e
   errors.push(prefix)
  }
 }
 if(plan?.emergency){
  config.progress?.({id:recovery.id,days:plan.days})
  if(plan.days.length===(Date.parse(plan.to)-Date.parse(plan.from))/day+1)return {errors}
 }
 // A missing daily statement may take days to appear. Leave room for
 // independent catalogue and analytics updates without polling them per gap.
 let background=!plan?.emergency
 if(plan?.emergency){
  const file='archive/'+sha('background:'+credentialSecret(keys))+'.clock'
  const previous=fs.existsSync(file)?Number(fs.readFileSync(file,'utf8')):0
  background=previous>0&&Date.now()-previous>=3600000
  if(!previous||background||previous>Date.now())put(file,String(Date.now()))
 }
 const tasks=[['orders',prepareOrders],['finance',prepareFinance]]
 if(background)tasks.push(['catalog',prepareCatalog])
 // A slow catalogue update must not hold up the order history.
 const results=await Promise.allSettled(tasks.map(args=>run(...args)))
 if(plan){
  const {days}=await recoveryPlan(today,keys,verified,recovery)
  config.progress?.({id:recovery.id,days})
 }
 for(const result of results)if(result.status==='rejected')throw result.reason
 try{coverage=await reportCoverage(today,keys,verified,config.week)}
 catch{coverage={unavailable:true}}
 if(background){
  await run('analytics',prepareAnalytics,load('catalog-index')?.products||[])
  const index=verified('analytics-index')
  const rows=verified('analytics-ozon-'+today.slice(0,7))
  const ready=Object.keys(rows||{}).filter(d=>d.startsWith(today.slice(0,7)+'-')&&d<=today&&Array.isArray(rows[d]?.rows))
  coverage={...coverage,ozonFunnel:{today:ready.includes(today),days:ready.length,page:!!index?.ozPage}}
  put('report-status.json',JSON.stringify({at:Date.now(),progress,coverage}))
 }
 return {errors}
}
