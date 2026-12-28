// The fast worker owns the account state. The report worker only writes
// confirmed dates to a separate, atomically replaced receipt.
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
const day=86400000
const msk=at=>new Date(at+10800000).toISOString().slice(0,10)
const stamp=value=>Number.isSafeInteger(value)&&value>0?value:0
function dates(job,values){
 return [...new Set((Array.isArray(values)?values:[]).filter(d=>
  typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>=job.from&&d<=job.to&&
  Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d))].sort()
}
function total(job){return 1+(Date.parse(job.to)-Date.parse(job.from))/day}
function read(file){
 try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}
}
export function recoveryChannel(file){
 const receipt=file+'.progress'
 const recovery=()=>{
  const job=read(file)?.recovery
  if(job&&!job.finished)return {id:job.id,from:job.from,to:job.to}
  return null
 }
 return {recovery,receipt:()=>read(receipt),progress:result=>{
  const job=recovery()
  if(!job||result?.id!==job.id)return
  const prior=read(receipt)
  const days=dates(job,[...(prior?.id===job.id?dates(job,prior.days):[]),...dates(job,result.days)])
  const tmp=receipt+'.'+randomUUID()
  try{
   fs.writeFileSync(tmp,JSON.stringify({id:job.id,days}),{mode:0o600,flag:'wx'})
   fs.renameSync(tmp,receipt)
  }finally{fs.rmSync(tmp,{force:true})}
 }}
}
export function beginRecovery(db,now,receipt){
 const previous=db.serverClock??db.live?.server??{}
 const last=stamp(previous.at)||stamp(db.live?.at)||stamp(db.verifiedAt)
 const clock=db.serverClock={at:now,wb:stamp(previous.wb),ozon:stamp(previous.ozon)}
 let job=db.recovery
 if(job&&!job.finished&&receipt?.id===job.id){
  job.days=dates(job,[...job.days,...dates(job,receipt.days)])
  if(job.days.length===total(job))job.finished=now
 }
 if(last&&now-last>=3600000){
  // The first successful buyout observation per source is a baseline.
  // Never replay the intervening order history as individual notifications.
  db.alertsSince=now
  db.orderOutbox=[]
  delete db.buyoutWatch
  extend(db,last,now)
 }
 if(db.recovery?.finished&&now-db.recovery.finished>day)delete db.recovery
 return clock
}
// The process can keep ticking through a network outage. Recover the gap
// when each marketplace returns, even if the other one never went offline.
export function markSuccess(db,market,now){
 const last=db.serverClock[market]
 if(last&&now-last>=3600000)extend(db,last,now)
 db.serverClock[market]=now
}
function extend(db,last,now){
 const to=msk(now-day),job=db.recovery
 if(msk(last)>to)return
 if(job&&job.from<=msk(last)&&job.to>=to)return
 const active=job&&!job.finished?job:null
 const first=active&&job.from<msk(last)?job.from:msk(last)
 const bound=msk(now-30*day)
 const from=first<bound?bound:first
 if(active&&active.from===from&&active.to===to)return
 const next=db.recovery={id:randomUUID(),from,to,truncated:first<bound||!!active?.truncated,days:[]}
 if(active)next.days=dates(next,active.days)
}
export function serverStatus(db){
 const {at,wb,ozon}=db.serverClock
 const status={at,wb,ozon},job=db.recovery
 if(job)status.recovery={from:job.from,to:job.to,total:total(job),done:job.days.length,
  complete:!!job.finished,truncated:job.truncated}
 return status
}

// A Statistics outage should not mute fresh FBS orders or the other seller.
export function observeFeed(db,source,now){
 const timers=db.feedClocks??={}
 const market=source.split('-')[0]
 const last=timers[source]??db.serverClock[market]
 timers[source]=now
 if(!last||now-last<3600000)return
 extend(db,last,now)
 if(source.endsWith('-buyout')){
  const watch=db.buyoutWatch
  if(!watch)return
  for(const key of Object.keys(watch.days))if(key.startsWith(market+':'))delete watch.days[key]
  if(watch.last)delete watch.last[market]
  watch.queue=watch.queue.filter(item=>item.market!==market)
 }else{
  const since=db.feedSince??={}
  since[source]=now-1200000
 }
}
export function eligibleOrder(db,source,row){
 const since=db.feedSince?.[source]
 if(!since)return true
 const t=row.orderedAt||row.eventAt||''
 return Date.parse(/Z$|[+-]\d\d:\d\d$/.test(t)?t:t+'+03:00')>=since
}
