import {recordCopyTime} from './live-orders.js?v=0.2.587'
import {catalogRead} from './prepared-catalog.js?v=0.2.587'
import {desktopReader,lastMarketChange} from './relay.js?v=0.2.587'
import {validateRead} from './relay-policy.js?v=0.2.587'
import {ordersRead} from './prepared-orders.js?v=0.2.587'
import {financeRead} from './prepared-finance.js?v=0.2.587'
import {analyticsRead} from './prepared-analytics.js?v=0.2.587'
import {validDay,parseAccrualTypes,summarizeAccruals} from './ozon-analytics.js?v=0.2.392'

const day=ms=>new Date(ms+10800000).toISOString().slice(0,10)
const month=d=>d.slice(0,7)
const labels={wbOrders:'заказы FBS',wbReportOrders:'заказы',wbReportSales:'выкупы',
 ozonFbs:'заказы FBS',ozonFbo:'заказы FBO',accrualDay:'начисления',
 npdSalesReports:'финансовые отчёты',salesFunnel:'воронка продаж',salesFunnelHistory:'история воронки'}
function check(ok){if(!ok)throw Error('Неполная копия')}
function range(from,to){
 check(validDay(from)&&validDay(to)&&from<=to&&Date.parse(to)-Date.parse(from)<=730*86400000)
 const result=[]
 for(let ms=Date.parse(from);ms<=Date.parse(to);ms+=86400000)result.push(day(ms))
 return result
}
function scope(req,context){
 validateRead(req)
 const {op,body:b}=req
 check(Object.hasOwn(labels,op)&&!b.offset&&!b.cursor&&!Number(b.next||0)&&!b.last_id)
 switch(op){
  case 'wbReportOrders':case 'wbReportSales':
   if(Number(b.flag)===1)return [b.dateFrom]
   if(context.to)return range(b.dateFrom.slice(0,10),context.to)
   check(context.dates?.length&&context.dates[0]===b.dateFrom.slice(0,10))
   return [...new Set(context.dates)].sort()
  case 'wbOrders':return range(day(b.dateFrom*1000),day(b.dateTo*1000))
  case 'ozonFbo':case 'ozonFbs':
   check(Object.keys(b.filter).every(k=>['since','to'].includes(k)))
   return range(day(Date.parse(b.filter.since)),day(Date.parse(b.filter.to)))
  case 'accrualDay':return [b.date]
  case 'npdSalesReports':
   check(b.period==='daily')
   return range(b.dateFrom.slice(0,10),b.dateTo.slice(0,10))
  default:{
   if(req.market==='ozon'){
    check(!b.filters?.length||b.filters.length===1&&b.filters[0].key==='sku'&&b.filters[0].op==='EQ')
    check(['day','sku,day'].includes(b.dimension.join(',')))
    return range(b.date_from,b.date_to)
   }
   const periods=[b.selectedPeriod,b.pastPeriod].filter(Boolean)
   return [...new Set(periods.flatMap(p=>range(p.start,p.end)))].sort()
  }
 }
}
async function recover(req,dates,read,verify){
 const {op,body,market}=req,cache=new Map()
 let oldest=Date.now()
 function closed(at,date){
  check(Number.isSafeInteger(at)&&at<=Date.now()+300000&&day(at)>date)
  oldest=Math.min(oldest,at)
 }
 async function get(name){
  verify()
  if(!cache.has(name))cache.set(name,await read(name))
  verify()
  const {data,at}=cache.get(name)
  check(data)
  if(!name.endsWith('-index')){
   const last=dates.findLast(d=>name.endsWith(month(d)))
   check(last)
   closed(at,last)
  }
  return data
 }
 let value
 if(op==='accrualDay'){
  const d=dates[0],doc=await get('orders-accrualDay-'+month(d))
  closed(doc.days?.[d]?.at,d)
  value=await ordersRead(req,get)
  value.desktopAt=oldest
 }else if(op==='npdSalesReports'){
  for(const m of new Set(dates.map(month))){
   const doc=await get('finance-wb-'+m)
   check(validDay(doc.from)&&validDay(doc.to))
   closed(doc.at,dates.findLast(d=>month(d)===m))
  }
  value=structuredClone(await financeRead(req,get))
  const covered=new Set(value.map(r=>{
   const d=r.dateFrom.slice(0,10)
   check(d===r.dateTo.slice(0,10)&&r.reportId&&['RUB','RUR'].includes(r.currency))
   r.desktopAt=oldest
   return d
  }))
  check(value.length<(body.limit||1000)&&dates.every(d=>covered.has(d)))
 }else if(req.kind==='order'){
  const index=await get('orders-index')
  for(const d of dates)closed(market==='wb'?index[op]:index[op]?.[month(d)],d)
  if(op.startsWith('wbReport')){
   value=[]
   for(const dateFrom of dates)value.push(...await ordersRead({...req,body:{dateFrom,flag:1}},get))
  }else value=await ordersRead(req,get)
  if(op==='wbOrders'){
   const selected=new Set(value.orders.map(r=>String(r.id)))
   value.preparedStates=[]
   for(const m of new Set(dates.map(month))){
    const doc=await get('orders-wbOrders-'+m)
    for(const {order,state} of doc.rows)if(state&&state.id===order.id&&selected.has(String(order.id)))value.preparedStates.push(state)
   }
  }
 }else{
  const index=await get('analytics-index')
  for(const d of dates){
   const stamp=index[market]?.[d]
   check(validDay(stamp)&&stamp>d&&stamp<=day(Date.now()))
   const doc=await get('analytics-'+market+'-'+month(d))
   const rows=doc[d]?.rows
   check(Array.isArray(rows))
   if(market==='wb'){
    const byId=new Map(rows.map(r=>[String(r.product.nmId),r.metrics]))
    const wanted=body.nmIds?.length?body.nmIds.map(String):[...byId.keys()]
    check(wanted.every(id=>byId.get(id)))
   }else{
    const cols=body.metrics.map(metric=>doc[d].metrics.indexOf(metric))
    const sku=body.filters?.[0]?.value
    const selected=sku==null?rows:rows.filter(r=>r.sku===String(sku))
    check((sku==null||selected.length===1)&&cols.every(i=>i>=0)&&
     selected.every(r=>cols.every(i=>Number.isFinite(r.values[i]))))
   }
  }
  value=await analyticsRead(req,get)
  const rows=value?.result?.data??value?.data?.products
  if(market==='wb'&&body.nmIds?.length){
   const returned=new Set((rows??value).map(r=>String(r.product.nmId)))
   check(body.nmIds.every(id=>returned.has(String(id))))
  }else if(rows)check(rows.length<(body.limit||1000))
 }
 check(value!=null)
 return {value,oldest}
}

// A short shared cache in the reader coalesces repeated month reads. No
// credentials or decrypted reports are kept in browser storage by this layer.
export async function quickReader(keys){
 const read=await desktopReader(keys)
 const deadline=Date.now()+4500
 return name=>{
  if(Date.now()>deadline)throw Error('Истекло время проверки Firebase')
  return read(name)
 }
}

function accountFields(market){return market==='wb'?['wbToken']:['ozonClient','ozonKey']}
function checkAccount(snapshot,current){
 if(['wbToken','ozonClient','ozonKey'].some(k=>snapshot[k]!==current[k]))throw Error('Кабинет изменился. Повторите загрузку.')
}

const auxiliary=new Set(['sellerInfo','productQueries','npdDocuments','npdDocument','npdRealizationList','npdRealizationCreate','npdRealizationInfo'])
function additionalReports(){
 // Resolve follow-up file requests only from a successfully read list.
 const files=new Map()
 return async function lookup(req,keys,read,today){
  const {op,body:b,market}=req
  validateRead(req)
  const remember=(id,value)=>{
   if(files.size>=100)files.delete(files.keys().next().value)
   files.set(id,{value,keys,until:Date.now()+120000})
  }
  const take=id=>{
   const saved=files.get(id)
   check(saved?.until>Date.now())
   checkAccount(saved.keys,keys)
   return structuredClone(saved.value)
  }
  if(op==='npdDocument')return take('wb:'+b.serviceName+':'+b.extension)
  if(op==='npdRealizationCreate'){
   const data=take('ozon:'+b.number)
   remember('file:'+data.code,data.fileBase64)
   return {code:data.code}
  }
  if(op==='npdRealizationInfo'){
   if(!String(b.code).startsWith('prepared-'))return
   return {result:{status:'success',fileBase64:take('file:'+b.code)}}
  }
  if(op==='npdDocuments'){
   check(b.endTime<today&&!b.offset)
   const {data,at}=await read('finance-docs-'+month(b.beginTime))
   check(data?.from===b.beginTime&&data.endTime===b.endTime&&day(at)>b.endTime&&day(data.at)>b.endTime&&!data.pending)
   check(Array.isArray(data.docs)&&data.docs.length<b.limit)
   for(const item of data.docs){
    const file=data.files?.[item.serviceName]
    if(file?.data?.document)remember('wb:'+item.serviceName+':'+(item.extensions.find(x=>x==='zip')||item.extensions[0]),file)
   }
   return {data:{documents:structuredClone(data.docs)}}
  }
  if(op==='npdRealizationList'){
   check(b.to<today&&month(b.from)===month(b.to))
   const {data,at}=await read('finance-ozon-'+month(b.from))
   check(data?.fileBase64&&data.number&&day(data.at)>b.to&&day(at)>b.to&&Array.isArray(data.list?.reports))
   remember('ozon:'+data.number,{code:'prepared-'+crypto.randomUUID(),fileBase64:data.fileBase64})
   return structuredClone(data.list)
  }
  if(op==='productQueries'||op==='sellerInfo'){
   if(op==='productQueries'&&b.date_to&&b.date_to.slice(0,10)>=today)return
   const result=await analyticsRead(req,async name=>{
    const {data,at}=await read(name)
    if(name==='analytics-queries')check(validDay(data?.to)&&data.to<today&&day(at)>data.to)
    else check(data?.infoDate===today)
    return data
   })
   return structuredClone(result)
  }
 }
}

// A mixed request has a single direct suffix. In particular we never issue
// one WB statistics request per missing date, which would hit the minute limit.
function splitRequest(req,dates,until){
 const {body,op}=req
 const first=dates[0],last=dates.at(-1),cut=dates.find(d=>d>until)
 const bounds=(from,to)=>{
  if(op.startsWith('wbReport'))return {...body,dateFrom:from+body.dateFrom.slice(10)}
  if(op==='wbOrders')return {...body,dateFrom:from===first?body.dateFrom:Date.parse(from+'T00:00:00+03:00')/1000,
   dateTo:to===last?body.dateTo:Date.parse(to+'T23:59:59+03:00')/1000}
  if(op==='ozonFbo'||op==='ozonFbs')return {...body,filter:{
   since:from===first?body.filter.since:new Date(from+'T00:00:00+03:00').toISOString(),
   to:to===last?body.filter.to:new Date(to+'T23:59:59.999+03:00').toISOString()}}
  if(op==='salesFunnel'&&req.market==='ozon')return {...body,date_from:from,date_to:to}
  return null
 }
 return {past:bounds(first,until),fresh:cut&&bounds(cut,last)}
}
function combine(op,cached,direct,limit){
 if(op==='npdSalesReports'){
  if(!Array.isArray(direct)||cached.length+direct.length>=limit)throw Error('Много отчётов WB. Выберите меньший период.')
  return [...cached,...direct].sort((a,b)=>a.dateFrom.localeCompare(b.dateFrom))
 }
 if(op.startsWith('wbReport')){
  if(!Array.isArray(direct)||direct.length>=80000)throw Error('Неполный ответ WB.')
  const id=op==='wbReportSales'?'saleID':'srid'
  const updated=new Set(direct.map(row=>row[id]).filter(Boolean))
  return [...cached.filter(row=>!updated.has(row[id])),...direct]
 }
 if(op==='wbOrders')return {...direct,orders:[...cached.orders,...direct.orders],preparedStates:cached.preparedStates}
 if(op==='salesFunnel'){
  const rows=[...cached.result.data,...direct.result.data]
  if(rows.length>=limit)throw Error('Много строк Ozon. Выберите меньший период.')
  return {result:{data:rows}}
 }
 return {...direct,postings:[...cached.postings,...direct.postings]}
}

// Catalog copies are allowed only for a display request. Preflight, write and
// verification share the normal direct API path even for the same operation.
const catalogOps=new Set(['list','info','details','quality','pictures','pricesAll','prices','warehouses','warehouseFbs','warehouseFbo','stocks','warehouseReport','categories','attributes','commission'])
const viewOwners=new WeakMap()
const stockOps=new Set(['prices','pricesAll','stocks','warehouses','warehouseFbs','warehouseFbo','warehouseReport'])
function containsAll(wanted,rows,field){
 if(!wanted?.length)return
 const found=new Set(rows.map(r=>String(r[field])))
 check(wanted.every(x=>found.has(String(x))))
}
async function viewCatalog(req,view,read,verify){
 const {market,op,body:b}=req
 const wb=market==='wb'
 const cursor=b.settings?.cursor?.updatedAt||b.last_id||b.cursor
 const continued=typeof cursor==='string'&&cursor.startsWith('prepared-')
 if(cursor&&!continued)return
 if(b.filter?.visibility&&b.filter.visibility!=='ALL')return
 if(b.filter&&Object.keys(b.filter).some(k=>!['visibility','offer_id','product_id'].includes(k)))return
 if(op==='list'&&wb&&Object.keys(b.settings?.filter||{}).some(k=>!['withPhoto','textSearch'].includes(k)))return
 if(op==='list'&&wb&&b.settings?.filter?.withPhoto!==-1)return
 const snapshots=view.snapshots??=new Map()
 let stamp
 const result=await catalogRead(req,async name=>{
  if(!snapshots.has(name)){
   check(!continued&&!b.offset)
   const {data}=await read(name)
   verify()
   const ttl=stockOps.has(op)?30:120
   const at=data?.at
   check(Number.isSafeInteger(at)&&at<=Date.now()+300000&&Date.now()-at<=ttl*60000)
   check(at>lastMarketChange(market)&&(!stockOps.has(op)||at>=(view.notBefore||0)))
   check(Array.isArray(data.rows)?data.rows.length:data.rows&&Object.keys(data.rows).length)
   snapshots.set(name,data)
  }
  const doc=snapshots.get(name)
  check(doc.at>lastMarketChange(market))
  stamp=doc.at
  return doc
 })
 if(!result)return
 if(op==='info'){
  containsAll(b.offer_id,result.items,'offer_id')
  containsAll(b.sku,result.items,'sku')
  containsAll(b.product_id,result.items,'id')
 }
 if(op==='list'&&wb&&b.settings?.filter?.textSearch&&!continued)check(result.cards.length)
 if(op==='list'&&!wb&&!continued)containsAll(b.filter?.offer_id,result.result.items,'offer_id')
 if(op==='details'&&!continued){
  containsAll(b.filter?.offer_id,result.result,'offer_id')
  containsAll(b.filter?.product_id,result.result.map(r=>({id:r.product_id??r.id})),'id')
 }
 if(op==='quality')containsAll(b.skus,result.products,'sku')
 if(op==='pictures')containsAll(b.product_id,result.items,'product_id')
 if(op==='stocks'&&wb)containsAll(b.chrtIds,result.stocks.map(x=>({id:x.chrtId??x.chrtID})),'id')
 if(op==='warehouseFbo')containsAll(b.skus,result.items,'sku')
 if(op==='warehouseFbs'&&!continued)containsAll(b.offer_id,result.products,'offer_id')
 if(op==='prices'&&wb)containsAll([b.nmID],result.data.listGoods,'nmID')
 if((op==='prices'||op==='stocks')&&!wb&&!continued)containsAll(b.filter?.offer_id,result.items,'offer_id')
 if(stockOps.has(op))view.at=Math.min(view.at??stamp,stamp)
 view.used=true
 return structuredClone(result)
}

export function makeDesktopHandler({credentials,notify=()=>{},reader=quickReader}){
 const lookup=additionalReports()
 let notified=0
 return async (req,auth,context={})=>{
  const {market,op,body}=req
  const display=context.view&&catalogOps.has(op)
  if(!Object.hasOwn(labels,op)&&!auxiliary.has(op)&&!display)return
  const keys={...credentials()},today=day(Date.now())
  if(display){
   const owner=viewOwners.get(context.view)
   if(owner)checkAccount(owner,keys)
   else viewOwners.set(context.view,keys)
  }
  if(!accountFields(market).every(k=>keys[k]&&keys[k]===auth?.[k])){
   if(display&&accountFields(market).some(k=>keys[k]!==auth?.[k]))throw Error('Кабинет изменился.')
   return
  }
  const verify=()=>{
   context.signal?.throwIfAborted()
   checkAccount(keys,credentials())
  }
  verify()
  let dates,source,combined,result
  try{
   if(display){
    validateRead(req)
    const result=await viewCatalog(req,context.view,await reader(keys),verify)
    verify()
    return result
   }
   if(auxiliary.has(op)){
    const value=await lookup(req,keys,await reader(keys),today)
    verify()
    return value
   }
   dates=scope(req,context)
   check(dates.length&&dates.every(validDay)&&dates[0]<today)
   const past=dates.filter(d=>d<today)
   source=await reader(keys)
   const cache=new Map()
   const read=name=>{
    if(!cache.has(name))cache.set(name,source(name))
    return cache.get(name)
   }
   if(op==='npdSalesReports'){
    // WB accepts one period for several missing days. Keep only the outer
    // prepared days and use one direct result inside the gap.
    const loaded=new Map(),missing=[]
    for(const date of dates){
     if(date>=today){missing.push(date);continue}
     const single={...body,dateFrom:date+body.dateFrom.slice(10),dateTo:date+body.dateTo.slice(10)}
     try{loaded.set(date,await recover({...req,body:single},[date],read,verify))}
     catch{verify();missing.push(date)}
    }
    const saved=dates.filter(d=>!missing.length||d<missing[0]||d>missing.at(-1))
    check(saved.length)
    result={value:saved.flatMap(d=>loaded.get(d).value),oldest:Math.min(...saved.map(d=>loaded.get(d).oldest))}
    if(missing.length){
     check(context.direct)
     combined={fresh:{...body,dateFrom:missing[0]+body.dateFrom.slice(10),dateTo:missing.at(-1)+body.dateTo.slice(10)}}
    }
    dates=saved
   }else{
    if(past.length!==dates.length){
     combined=splitRequest(req,dates,past.at(-1))
     check(context.direct&&combined.fresh&&combined.past)
    }
    const archived=combined?{...req,body:combined.past}:req
    result=await recover(archived,past,read,verify)
    dates=past
   }
   if(context.notBefore)check(result.oldest>=context.notBefore)
   if(context.summarize){
    const dictionary=(await read('orders-accrualTypes')).data
    const types=parseAccrualTypes(dictionary)
    result.value=summarizeAccruals(body.date,result.value.accruals,types,new Date(result.oldest).toISOString())
    Object.defineProperty(result.value,'liveAt',{value:result.oldest})
   }
  }catch{
   verify()
   return
  }
  verify()
  if(combined){
   const direct=await context.direct(combined.fresh)
   verify()
   result.value=combine(op,result.value,direct,body.limit||1000)
   if(op==='wbOrders')Object.defineProperty(result.value,'directFrom',{value:combined.fresh.dateFrom})
   if(op==='ozonFbo'||op==='ozonFbs')Object.defineProperty(result.value,'directSince',{value:combined.fresh.filter.since})
  }
  if(op==='wbReportSales')Object.defineProperty(result.value,'liveAt',{value:result.oldest})
  if(req.kind==='order'||op==='accrualDay'){
   const name=({ozonFbo:'ozon-fbo',ozonFbs:'ozon-fbs'})[op]||op
   recordCopyTime(auth,name,result.oldest)
  }
  if(Date.now()-notified>2500){
   notified=Date.now()
   const period=dates.length===1?dates[0]:dates[0]+' — '+dates.at(-1)
   notify((market==='wb'?'WB':'Ozon')+' · '+labels[op]+' · '+period+' · Firebase'+(combined?' + API':''))
  }
  return result.value
 }
}

import {parseOzonRecentPerformanceRows} from './ozon-promotion.js?v=0.2.542'

// Performance stores a separate account fingerprint and rows per campaign.
// A day is usable only if the entire requested campaign set is covered.
const adCounts=['views','clicks','toCart','orders','modelOrders']
const adAmounts=['expense','sales','modelSales','totalSales']
function usableAdRow(row){
 if(!row)return false
 const counts=adCounts.filter(k=>row[k]!=null),amounts=adAmounts.filter(k=>row[k]!=null)
 return counts.length+amounts.length>0&&counts.every(k=>Number.isSafeInteger(row[k])&&row[k]>=0)&&
  amounts.every(k=>Number.isFinite(row[k])&&row[k]>=0)
}
function relevantAdCampaign(c,date){
 const created=String(c.createdAt??'').slice(0,10)
 return (!validDay(created)||created<=date)&&
  !(c.state==='CAMPAIGN_STATE_FINISHED'&&validDay(c.toDate)&&c.toDate<date)
}
function readAdDay(part,account,needed,date){
 if(part?.account!==account)return null
 const rows=[]
 for(const {id} of needed){
  const raw=part.byCampaign?.[id]
  if(!Array.isArray(raw)||!raw.every(r=>usableAdRow(r)&&r.date===date&&r.campaignId===id))return null
  const result=parseOzonRecentPerformanceRows(raw,{ids:null,campaignId:id,from:date,to:date})
  if(result.productRows!==raw.length||raw.length&&!result.rows.length)return null
  rows.push(...result.rows)
 }
 return rows
}
export function makePerformanceRecovery({reader=quickReader}={}){
 return async function readAds({period,keys,client,today,verify,progress}){
  const dates=range(period.from,period.to).filter(d=>d<today)
  if(!dates.length)return null
  verify()
  progress('Проверяю завершённые дни в Firebase…')
  const read=await reader(keys)
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('analytics-account:'+client))
  const account=Array.from(new Uint8Array(digest)).join('-')
  verify()
  const {data:index,at:indexAt}=await read('analytics-index')
  verify()
  if(index?.account!==account)throw Error('В Firebase другой кабинет Ozon Performance.')
  if(!Array.isArray(index.campaigns)||!index.campaigns.every(c=>typeof c?.id==='string'&&/^\d{1,20}$/.test(c.id))||
   new Set(index.campaigns.map(c=>c.id)).size!==index.campaigns.length)return null
  const campaigns=index.campaigns.filter(c=>{
   const payment=String(c.paymentType??'').trim().toUpperCase().replace(/^CAMPAIGN_TYPE_/,'')
   const object=String(c.advObjectType??'').trim().toUpperCase()
   return object==='SKU'&&['','INVALID','CPC'].includes(payment)||!object&&payment==='CPC'
  }).map(c=>({id:c.id,title:typeof c.title==='string'?c.title:'',state:c.state,
   createdAt:c.createdAt,toDate:c.toDate,archivedAt:c.archivedAt??c.archived_at}))
  if(!campaigns.length)return null
  const yesterday=day(Date.parse(today)-86400000)
  // The Mac refreshes at most four batches of ten campaigns per cycle.
  // A monthly timestamp alone cannot prove that yesterday's batch ran.
  const refreshed=index.campaignDate===today&&Number.isSafeInteger(index.refreshAds)&&day(index.refreshAds)===today&&
   Number.isSafeInteger(indexAt)&&indexAt>=index.refreshAds&&Array.isArray(index.failures)&&
   !index.failures.some(f=>f?.name==='performance')&&campaigns.length<=40
  const rows=[],covered=new Set(),docs=new Map()
  let oldest=Infinity
  for(const date of dates){
   if(date===yesterday&&!refreshed)continue
   if(index.campaignDate&&(!validDay(index.campaignDate)||index.campaignDate<=date))continue
   const m=month(date)
   if(!docs.has(m)){
    verify()
    try{docs.set(m,await read('analytics-ads-'+m))}
    catch(error){
     verify()
     if(error?.status!==404&&error?.code!=='REPORT_MISSING')break
     docs.set(m,null)
    }
    verify()
   }
   const {data,at}=docs.get(m)??{}
   if(!Number.isSafeInteger(at)||at>Date.now()+300000||day(at)<=date||date===yesterday&&at<index.refreshAds)continue
   const needed=campaigns.filter(c=>relevantAdCampaign(c,date))
   let daily
   try{daily=readAdDay(data?.[date],account,needed,date)}catch{continue}
   if(!daily)continue
   oldest=Math.min(oldest,at)
   covered.add(date)
   rows.push(...daily)
  }
  verify()
  if(!covered.size)return null
  return {...period,client,rows,covered,archived:0,campaigns,campaignDate:index.campaignDate,
   lookup:{listed:index.campaigns.length,clickCampaigns:campaigns.length,requested:campaigns.length,productRows:rows.length,matchedRows:rows.length,unavailable:[]},
   copyNotice:'Firebase · '+covered.size+' дн. · публикация '+new Date(oldest).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК.'}
 }
}
