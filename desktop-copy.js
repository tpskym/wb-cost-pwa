import {recordCopyTime} from './live-orders.js?v=0.2.587'
import {desktopReader} from './relay.js?v=0.2.587'
import {validateRead} from './relay-policy.js?v=0.2.587'
import {ordersRead} from './prepared-orders.js?v=0.2.587'
import {financeRead} from './prepared-finance.js?v=0.2.587'
import {analyticsRead} from './prepared-analytics.js?v=0.2.587'
import {validDay} from './ozon-analytics.js?v=0.2.392'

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
  value=await financeRead(req,get)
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

// Consent is scoped to one failed read. Never persist it or retry a refusal.
export function makeLimitHandler({credentials,confirm,notify,reader=desktopReader}){
 let queue=Promise.resolve()
 return (req,auth,error,context={})=>{
  const {market,op}=req,keys={...credentials()}
  let dates
  try{
   dates=scope(req,context)
   check(dates.length&&dates.every(d=>validDay(d)&&d<day(Date.now())))
   check((market==='wb'?['wbToken']:['ozonClient','ozonKey']).every(k=>keys[k]&&keys[k]===auth[k]))
  }catch{throw error}
  const name=market==='wb'?'WB':'Ozon'
  const period=dates.length===1?dates[0]:dates[0]+' — '+dates.at(-1)+' ('+dates.length+' дн.)'
  const title=name+' · '+labels[op]+' · '+period
  function verify(){
   context.signal?.throwIfAborted()
   const fresh=credentials()
   if(['wbToken','ozonClient','ozonKey'].some(k=>keys[k]!==fresh[k]))throw Error('Кабинет изменился. Повторите загрузку.')
  }
  async function run(){
   verify()
   const reason=error.message.startsWith('Лимит WB:')?'Повторный запрос к WB доступен через минуту.':'Достигнут лимит запросов.'
   const yes=await confirm(title+'. '+reason+' Проверить Firebase и загрузить данные, если копия полная за все выбранные дни?',{title:'Лимит '+name,accept:'Проверить Firebase'})
   verify()
   if(!yes)throw Error('Лимит '+name+'. Загрузка из Firebase отменена.')
   let result
   try{
    result=await recover(req,dates,await reader(keys),verify)
   }catch{
    verify()
    const message=title+'. Не удалось подтвердить полную копию в Firebase. Повторите прямую загрузку позже.'
    notify(message)
    throw Error(message)
   }
   verify()
   if(op==='wbReportSales')Object.defineProperty(result.value,'liveAt',{value:result.oldest})
   if(req.kind==='order'||op==='accrualDay'){
    const source=({ozonFbo:'ozon-fbo',ozonFbs:'ozon-fbs'})[op]||op
    recordCopyTime(auth,source,result.oldest)
   }
   notify(title+' · Firebase · '+new Date(result.oldest).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК')
   return result.value
  }
  const task=queue.then(run)
  queue=task.catch(()=>{})
  return task
 }
}

import {parseOzonRecentPerformanceRows} from './ozon-promotion.js?v=0.2.542'

// Performance stores a separate account fingerprint and rows per campaign.
// A day is usable only if the entire requested campaign set is covered.
const adCounts=['views','clicks','toCart','orders','modelOrders']
const adAmounts=['expense','sales','modelSales','totalSales']
function usableAdRow(row){
 return row&&(adCounts.some(k=>Number.isSafeInteger(row[k])&&row[k]>=0)||
  adAmounts.some(k=>Number.isFinite(row[k])&&row[k]>=0))
}
export function makePerformanceRecovery({confirm,reader=desktopReader}){
 return async function recoverAds({period,keys,client,listed,today,verify,progress,error}){
  const dates=range(period.from,period.to)
  const reason=error.status===429?'Достигнут лимит Ozon Performance.':'Ozon Performance не успел подготовить отчёт.'
  verify()
  if(!await confirm(reason+' Проверить Firebase за '+period.from+' — '+period.to+' и добавить пропущенные данные за доступные дни? Сохранённые значения останутся.'+
   (dates.includes(today)?' За сегодня данные предварительные.':''),{title:'Оплата за клик по дням',accept:'Проверить Firebase'}))return null
  verify()
  progress('Проверяю кампании и даты в Firebase…')
  const read=await reader(keys)
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('analytics-account:'+client))
  const account=Array.from(new Uint8Array(digest)).join('-')
  verify()
  const {data:index}=await read('analytics-index')
  verify()
  if(!index?.account||!Array.isArray(index.campaigns))throw Error('В Firebase нет списка рекламных кампаний. Сохранённые данные не изменились.')
  if(index.account!==account)throw Error('В Firebase другой кабинет Ozon Performance. Сохранённые данные не изменились.')
  const campaigns=listed??index.campaigns.filter(c=>{
   const payment=String(c.paymentType??'').trim().toUpperCase().replace(/^CAMPAIGN_TYPE_/,'')
   const object=String(c.advObjectType??'').trim().toUpperCase()
   return object==='SKU'&&['','INVALID','CPC'].includes(payment)||!object&&payment==='CPC'
  })
  if(!campaigns.length)throw Error('В Firebase нет кампаний с оплатой за клик.')
  const rows=[],missing=[],docs=new Map()
  let oldest=Date.now(),productRows=0
  for(const date of dates){
   const m=month(date)
   if(!docs.has(m)){
    verify()
    docs.set(m,await read('analytics-ads-'+m))
    verify()
   }
   const {data,at}=docs.get(m),part=data?.[date]
   const needed=campaigns.filter(c=>{
    const created=String(c.createdAt??'').slice(0,10)
    return (!validDay(created)||created<=date)&&
     !(c.state==='CAMPAIGN_STATE_FINISHED'&&validDay(c.toDate)&&c.toDate<date)
   })
   if(!needed.length)continue
   if(!Number.isSafeInteger(at)||(date===today?day(at)!==today:day(at)<=date)||part?.account!==account||
    !needed.every(c=>Array.isArray(part.byCampaign?.[c.id])&&part.byCampaign[c.id].every(usableAdRow))){
    missing.push(date)
    continue
   }
   oldest=Math.min(oldest,at)
   for(const {id} of needed){
    const raw=part.byCampaign[id]
    if(raw.some(r=>r.date!==date||r.campaignId!==id))throw Error('В Firebase не совпали даты или кампании Ozon.')
    const result=parseOzonRecentPerformanceRows(raw,{ids:null,campaignId:id,from:date,to:date})
    if(result.productRows!==raw.length||raw.length&&!result.rows.length)throw Error('В Firebase неполная статистика Ozon.')
    productRows+=result.productRows
    rows.push(...result.rows)
   }
  }
  verify()
  if(!rows.length)throw Error('В Firebase нет подходящей статистики за выбранные дни. Сохранённые данные не изменились.')
  return {...period,client,rows,archived:0,campaigns:campaigns.map(c=>({id:c.id,title:c.title||''})),
   lookup:{listed:index.campaigns.length,clickCampaigns:campaigns.length,requested:campaigns.length,productRows,matchedRows:productRows,unavailable:[]},
   copyNotice:'Firebase · публикация '+new Date(oldest).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК.'+
    (missing.length?' Пропущены даты без полной копии: '+missing.join(', ')+'.':'')+
    (rows.some(r=>r.day===today)?' За сегодня данные предварительные.':'')}
 }
}
