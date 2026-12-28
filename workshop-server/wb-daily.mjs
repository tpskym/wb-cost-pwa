import {loadWbAccrualDays} from 'pwa/wb-analytics.js'
import {npdMonth} from 'pwa/npd-tax-data.js'

// Check the same daily shape the phone reads. A valid zero is still a report.
export async function hasDaily(rows,date){
 const selected=rows.filter(r=>r?.dateFrom?.slice(0,10)===date)
 if(!selected.length||selected.length>=1000)return false
 try{return (await loadWbAccrualDays([date],async()=>selected)).length===1}
 catch{return false}
}

export async function wbDaily({index,request,load,save,now,today,yesterday,focus,last,month,cursor,synced,plan}){
 if(plan?.emergency&&!plan.finance.length)return
 const latest=await load('finance-wb-'+focus)||{}
 const lastAttempt=index.wbAttempt?.day===yesterday?index.wbAttempt.at:0
 const lastRead=Math.max(lastAttempt,latest.at||0)
 const covered=synced(latest.at)&&latest.from<=yesterday&&latest.to>=yesterday
 let due=(!plan?.emergency||plan.finance.includes(yesterday))&&(!covered||!await hasDaily(latest.rows||[],yesterday))&&
   (!synced(lastRead)||now-lastRead>=3600000)
 // A retry replaces a historical read for this tick. On the first of a
 // month the history cursor can point to the same month as yesterday.
 // One monthly read instead of the usual historical slot. Rotate months
 // even if the source keeps omitting a day, and never retry it every tick.
 const missing=new Set(plan?.finance.filter(d=>d!==yesterday).map(d=>d.slice(0,7)))
 const attempts=index.wbRecovery||{}
 const lastAttemptFor=m=>Math.max(attempts[m]||0,m===focus?lastRead:0)
 const gap=[...missing].filter(m=>now-lastAttemptFor(m)>=3600000)
  .sort((a,b)=>lastAttemptFor(a)-lastAttemptFor(b))[0]
 // Night passes can be exactly an hour apart. Never let a delayed
 // yesterday consume every slot while untried older months are waiting.
 if(plan?.emergency&&due&&gap&&lastAttemptFor(gap)<lastRead)due=false
 if(plan?.emergency&&!due&&!gap)return
 const m=due?focus:gap||month(today,1+cursor%24)
 if(!due&&!gap&&(m===focus||missing.has(m)))return
 const name='finance-wb-'+m
 const wb=due?latest:await load(name)||{}
 const {from,to}=npdMonth(m),through=to<today?to:today
 if(!due&&!gap&&(synced(wb.at)||wb.at&&m!==last&&wb.to===through))return
 if(gap||due&&missing.has(m)){
  index.wbRecovery=Object.fromEntries([...missing].map(k=>[k,k===m?now:attempts[k]||0]))
 }
 if(due)index.wbAttempt={day:yesterday,at:now}
 const probe=due&&covered&&!missing.has(m)
 const rows=await request('wb','npdSalesReports',{dateFrom:probe?yesterday:from,
  dateTo:probe?yesterday:through,period:'daily',limit:1000,offset:0})
 if(!Array.isArray(rows)||rows.length>=1000||rows.some(r=>!r?.reportId&&r?.reportId!==0))throw Error('format')
 if(probe&&!rows.length)return
 if(!rows.length&&wb.rows?.length)throw Error('format')
 if(probe&&rows.some(r=>r.dateFrom?.slice(0,10)!==yesterday))throw Error('format')
 const days=new Set(),ids=new Map((wb.rows||[]).map(r=>[String(r.reportId),r.dateFrom.slice(0,10)]))
 for(const row of rows){
  const date=row.dateFrom.slice(0,10),id=String(row.reportId)
  if(date<from||date>through||ids.has(id)&&ids.get(id)!==date)throw Error('format')
  ids.set(id,date)
  days.add(date)
 }
 // Reject the whole response before replacing any previously verified day.
 if(rows.length)await loadWbAccrualDays([...days].sort(),async()=>rows)
 const reports=new Map(rows.map(r=>[String(r.reportId),r]))
 for(const row of wb.rows||[])if(!reports.has(String(row.reportId)))reports.set(String(row.reportId),row)
 await save(name,{rows:[...reports.values()],from:probe?wb.from:from,to:probe?wb.to:through,at:now})
 if(due)index.current=now
}
