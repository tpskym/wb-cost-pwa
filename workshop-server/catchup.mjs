import {validDay,parseAccrualTypes,summarizeAccruals} from 'pwa/ozon-analytics.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {hasDaily} from './wb-daily.mjs'

const wb=['wbReportSales','wbReportOrders','wbOrders'],ozon=['ozonFbo','ozonFbs']
const closed=(at,date)=>Number.isFinite(at)&&at>=Date.parse(date+'T00:00:00+03:00')+86400000
const spans=(doc,date)=>validDay(doc?.from)&&validDay(doc.to)&&doc.from<=date&&doc.to>=date&&Array.isArray(doc.rows)

// Only read the active account's verified monthly documents. An index timestamp
// alone can survive a missing partition. Never let a pending upload fill a gap.
export async function recoveryPlan(today,keys,verified,recovery){
 if(!recovery?.id||!validDay(recovery.from)||!validDay(recovery.to))return
 const end=[shiftDay(today,-1),recovery.to].sort()[0]
 if(end<recovery.from)return
 const emergency=recovery.emergency===true
 const from=[shiftDay(end,emergency?-59:-29),recovery.from].sort()[1]
 const cache=new Map()
 function get(name){
  if(!cache.has(name))cache.set(name,verified(name))
  return cache.get(name)
 }
 const wbOn=!!keys.wbToken,ozonOn=!!(keys.ozonClient&&keys.ozonKey)
 if(!wbOn&&!ozonOn)return
 const ops=[...wbOn?wb:[],...ozonOn?ozon:[]]
 const index=get('orders-index')||{},analytics=get('analytics-index')||{}
 const plan={from,to:end,emergency,days:[],wbMonths:{},orders:new Set(),accrual:new Set(),finance:[],funnel:{}}
 let types
 if(ozonOn&&get('orders-accrualTypes'))types=parseAccrualTypes(get('orders-accrualTypes'))
 for(let date=end;date>=from;date=shiftDay(date,-1)){
  const month=date.slice(0,7)
  let complete=true
  for(const op of ops){
   const at=wb.includes(op)?index[op]:index[op]?.[month]
   const doc=get('orders-'+op+'-'+month)
   if(!closed(at,date)||!spans(doc,date)||op==='wbOrders'&&doc.rows.some(r=>
    rowDay(r.order?.createdAt)===date&&(!r.state?.wbStatus||!r.state.supplierStatus||String(r.order.id)!==String(r.state.id)))){
    if(wb.includes(op))(plan.wbMonths[op]??=new Set()).add(month)
    plan.orders.add(wb.includes(op)?op:op+'-'+month)
    complete=false
   }
  }
  if(wbOn){
   const doc=get('finance-wb-'+month)
   if(!spans(doc,date)||!await hasDaily(doc.rows,date)){
    plan.finance.push(date)
    complete=false
   }
  }
  if(ozonOn){
   const entry=get('orders-accrualDay-'+month)?.days?.[date]
   let ok=closed(entry?.at,date)&&Array.isArray(entry.rows)
   if(ok)try{summarizeAccruals(date,entry.rows,types||new Map())}catch{ok=false}
   if(!ok)plan.accrual.add(date)
   if(!ok||!types)complete=false
  }
  for(const market of ['wb','ozon']){
   if(plan.funnel[market]||!(market==='wb'?wbOn:ozonOn))continue
   const entry=get('analytics-'+market+'-'+month)?.[date]
   if(!Array.isArray(entry?.rows)||!(analytics[market]?.[date]>date))plan.funnel[market]=date
  }
  if(complete)plan.days.push(date)
 }
 // Persist the last attempted date even on a failed pass so that one
 // permanently unavailable page cannot hold up every older day.
 // Avoid re-polling a missing or malformed response every 15 minutes.
 // The existing per-endpoint 429/5xx rate limiter still takes precedence.
 const dates=[...plan.accrual].filter(date=>!emergency||!cooling(index,date,Date.now()))
 const next=dates.findIndex(d=>d<index.recoveryCursor)
 if(next>0)dates.push(...dates.splice(0,next))
 // If the previous batch still has a hole, reserve half of the usual slots
 // for routine daily refreshes. A prolonged error must not freeze the archive.
 const retry=plan.accrual.has(index.recoveryCursor)
 plan.batch=new Set(dates.slice(0,retry?4:8))
 if(emergency)plan.types=!types
 return plan
}

function cooling(index,key,now){
 const at=index.emergencyAttempts?.[key]
 return Number.isSafeInteger(at)&&at<=now&&now-at<3600000
}

// One Ozon month per scheme and the usual cap of eight accrual dates.
// Failed months rotate behind untried ones so an old gap cannot starve.
export function emergencyOrders(index,plan,now){
 if(!plan?.emergency){
  delete index.emergencyAttempts
  return
 }
 const checks=Object.fromEntries(Object.entries(index.emergencyAttempts||{}).filter(([k])=>cooling(index,k,now)))
 const tried=key=>index.emergencyAttempts?.[key]||0
 const blocked=key=>cooling(index,key,now)
 for(const key of plan.orders)if(tried(key))checks[key]=tried(key)
 const next={}
 for(const op of ozon){
  const key=[...plan.orders].filter(k=>k.startsWith(op+'-')&&!blocked(k)).sort((a,b)=>tried(a)-tried(b))[0]
  if(key)next[op]=key
 }
 return {
  ready:key=>!blocked(key),
  selected:(op,key)=>next[op]===key,
  mark:key=>{checks[key]=now;index.emergencyAttempts=checks}
 }
}

function rowDay(value){
 if(!value)return ''
 if(!/(?:Z|[+-]\d\d:\d\d)$/.test(value))return value.slice(0,10)
 return new Date(Date.parse(value)+10800000).toISOString().slice(0,10)
}

// A truncated but syntactically successful response must not erase known
// positions. Reject the replacement before it touches the upload queue.
export function protectHistory(plan,name,old,data){
 if(!plan||!old)return
 function check(before,after,identify){
  const ids=new Set(after.map(identify))
  if(before.some(r=>!ids.has(identify(r))))throw Error('incomplete history')
 }
 const op=name.split('-')[1]
 if(name.startsWith('orders-')&&(wb.includes(op)||ozon.includes(op))){
  check(old.rows,data.rows,r=>String(r.order?.id??r.posting_number??(op==='wbReportSales'?r.saleID:r.srid)))
  if(op==='wbOrders'&&data.rows.some(r=>!r.state?.wbStatus||!r.state.supplierStatus))throw Error('missing status')
 }else if(name.startsWith('orders-accrualDay-')){
  for(const [date,prior] of Object.entries(old.days))
   check(prior.rows,data.days[date].rows,r=>String(r.accrual_id))
 }else if(/^analytics-(wb|ozon)-/.test(name)){
  for(const [date,prior] of Object.entries(old))if(prior.rows?.length&&!data[date]?.rows?.length)
   throw Error('empty history')
 }else if(name.startsWith('analytics-ads-')){
  for(const [date,prior] of Object.entries(old))if(data[date]?.account===prior.account)
   for(const [id,rows] of Object.entries(prior.byCampaign))if(rows.length&&!data[date].byCampaign[id]?.length)
    throw Error('empty campaign')
 }
}
