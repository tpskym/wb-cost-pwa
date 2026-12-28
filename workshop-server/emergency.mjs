import fs from 'node:fs'
import {api,authorize,credentialSecret,digest,request} from './live.mjs'

const day=86400000
const sha=s=>digest(s).toString('hex')
const iso=ms=>new Date(ms).toISOString().slice(0,10)
export const historyId=(secret,date)=>sha('history:'+secret+':'+(Date.parse(date)/day%731))

// A public 403 does not distinguish an expired snapshot from a missing one.
// Only the Mac may read individual expired heads with its IAM credential.
const credentials=new WeakMap()
export async function serverGet(service,fetcher,id){
 if(!/^[a-f0-9]{64}$/.test(id))throw Error('invalid id')
 let auth=credentials.get(service)
 if(!auth||auth.until<=Date.now()){
  auth={until:Date.now()+3300000,token:authorize(service,fetcher)}
  credentials.set(service,auth)
 }
 try{
  return await request(fetcher,api+'/live/'+id,{cache:'no-store',headers:{Authorization:'Bearer '+await auth.token}})
 }catch(e){
  if(e.status!==404)credentials.delete(service)
  throw e
 }
}
export async function inspectSnapshot(secret,id,decode,fetcher,service){
 let doc
 try{doc=await serverGet(service,fetcher,id)}
 catch(e){
  if(e.status===404)return {condition:{exists:false}}
  throw e
 }
 const box=doc?.fields?.box?.stringValue
 if(!box||!Number.isFinite(Date.parse(doc.updateTime)))throw Error('unverified snapshot')
 const data=decode(secret,id,box)
 if(!data?.parts||!Number.isSafeInteger(data.at)||!/^\d{4}-\d\d-\d\d$/.test(data.today))throw Error('invalid snapshot')
 return {data,box,condition:{updateTime:doc.updateTime}}
}

export function accountArchive(keys,root='archive',decode){
 const id=sha('prepared:'+credentialSecret(keys)+':orders-index')
 const file=root+'/'+id+'.cache'
 if(!fs.existsSync(file))return false
 if(!decode)return true
 try{return decode(credentialSecret(keys),id,fs.readFileSync(file,'utf8')).name==='orders-index'}
 catch{return false}
}
function preserveRows(before,after,from,key){
 const counts=new Map()
 for(const row of after){
  const id=key(row)
  counts.set(id,(counts.get(id)||0)+1)
 }
 for(const row of before){
  const value=row.orderedAt||row.createdAt||row.date||row.eventAt
  if(value){
   const t=Date.parse(/Z$|[+-]\d\d:\d\d$/.test(value)?value:value+'+03:00')
   if(Number.isFinite(t)&&iso(t+10800000)<from)continue
  }
  const id=key(row)
  if(!counts.get(id))throw Error('missing position')
  counts.set(id,counts.get(id)-1)
 }
}
export function ensureCoverage(old,next){
 if(!old)return
 if(old.at>=next.at||old.today>next.today)throw Error('obsolete snapshot')
 for(const [key,prior] of Object.entries(old.parts)){
  if(prior.to&&prior.to<next.from)continue
  const part=next.parts[key]
  if(!Array.isArray(part?.rows)||part.at<prior.at||part.to<prior.to||
     (prior.rows.length&&!part.rows.length&&old.today===next.today))throw Error('incomplete snapshot')
  if(key!=='ozonDays'){
   const liveIds=key==='wbStatuses'?new Set(next.parts.wbOrders?.rows.map(r=>String(r.id))):null
   const rows=liveIds?prior.rows.filter(r=>liveIds.has(String(r.id))):prior.rows
   preserveRows(rows,part.rows,next.from,r=>JSON.stringify([r.saleID||r.srid||r.orderId||r.id,r.sku]))
  }else{
   const dates=new Map(part.rows.map(r=>[r.date,r]))
   for(const row of prior.rows)if(row.date>=next.from){
    const fresh=dates.get(row.date)
    if(!fresh||fresh.updatedAt<row.updatedAt||row.buyouts?.length&&!fresh.buyouts?.length||
       row.refunds?.length&&!fresh.refunds?.length)throw Error('missing accrual')
    for(const k of ['buyouts','refunds'])preserveRows(row[k]??[],fresh[k]??[],next.from,r=>JSON.stringify([r.posting,r.sku]))
   }
  }
 }
}

export function reportNames(keys,today,from){
 const list=['orders-index','finance-index','analytics-index','catalog-index']
 if(keys.ozonClient)list.push('orders-accrualTypes')
 const oldest=Date.parse(from),start=Date.parse(today)
 const months=new Set()
 for(let n=start;n>=Math.min(oldest,start-89*day);n-=day){
  const month=iso(n).slice(0,7)
  if(months.has(month))continue
  months.add(month)
  const add=tags=>list.push(...tags.map(tag=>tag+'-'+month))
  if(keys.wbToken)add(['orders-wbReportOrders','orders-wbReportSales','orders-wbOrders'])
  if(month<from.slice(0,7))continue
  if(keys.ozonClient)add(['orders-ozonFbo','orders-ozonFbs','orders-accrualDay','finance-ozon','analytics-ozon','analytics-ads'])
  if(keys.wbToken)add(['finance-wb','finance-docs','analytics-wb'])
 }
 return list.concat('analytics-queries','analytics-wb-stage','analytics-ozon-stage')
}

// Bounded, resumable cloud-only passes. No seller calls until the scan finishes.
// Do not persist a decrypted report, token or identifier in the checkpoint.
export async function scanCloud({keys,service,today,job,store,decode,put,budget,root='archive',fetcher=fetch,now=Date.now}){
 const secret=credentialSecret(keys)
 fs.mkdirSync(root,{recursive:true,mode:0o700})
 const file=root+'/'+sha('restore:'+secret)+'.scan'
 let state={}
 try{state=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
 if(state.id!==job.id)state={id:job.id,done:[]}
 if(state.complete)return true
 const seen=new Set(state.done)
 function mark(key){
  seen.add(key)
  put(file,JSON.stringify({id:job.id,done:[...seen]}))
 }
 let count=0
 const start=now()
 const exhausted=()=>count++>=40||now()-start>=45000
 const names=reportNames(keys,today,job.from)
 for(const name of names){
  if(seen.has(name))continue
  if(exhausted())return false
  await store.restore(name)
  mark(name)
 }
 const catalog=Object.keys(store.verified('catalog-index')?.atByReport??{})
 for(const name of catalog){
  if(seen.has(name)||!/^catalog-(wb|ozon)-[a-zA-Z]+$/.test(name))continue
  if(exhausted())return false
  await store.restore(name)
  mark(name)
 }
 for(let at=Date.parse(job.to);at>=Date.parse(job.from);at-=day){
  const date=iso(at)
  if(seen.has(date))continue
  if(exhausted())return false
  const id=historyId(secret,date),dest=root+'/'+id+'.day'
  if(fs.existsSync(dest)){
   try{if(decode(secret,id,fs.readFileSync(dest,'utf8')).today>=date){mark(date);continue}}
   catch{fs.renameSync(dest,dest+'.damaged-'+now())}
  }
  budget('reads',1)
  const {data,box}=await inspectSnapshot(secret,id,decode,fetcher,service)
  if(data?.today===date){
   budget('bytes',box.length)
   put(dest,box,b=>decode(secret,id,b))
  }
  mark(date)
 }
 put(file,JSON.stringify({id:job.id,complete:true}))
 return true
}
