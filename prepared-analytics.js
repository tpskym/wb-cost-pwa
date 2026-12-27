// The Mac prepares independent series. A missing day is not an empty report.
// Readers only filter local copies of encrypted Firebase documents.
import {dateRange,validDay} from './ozon-analytics.js?v=0.2.392'
import {shiftDay,recentQueryPeriod,sellerQueriesPerSku} from './ozon-promotion.js?v=0.2.542'
import {readReport} from './ozon-performance.js?v=0.2.587'
import {makeZip} from './zip-store.js?v=0.2.587'

const wbFields='openCount cartCount addToWishlist orderCount orderSum buyoutCount buyoutSum cancelCount cancelSum'.split(' ')
const basic=['ordered_units','revenue']
const full=[...basic,'hits_view_search','hits_view_pdp','hits_tocart','delivered_units','returns','cancellations']
const monthKey=(tag,date)=>'analytics-'+tag+'-'+date.slice(0,7)
const id=x=>/^\d{1,20}$/.test(String(x??''))?String(x):''
function number(x){
 const text=String(x??'').replace(/[\s₽]/g,'').replace(',','.')
 return text!==''&&Number.isFinite(Number(text))?Number(text):null
}
const page=(rows,b)=>rows.slice(b.offset||0,(b.offset||0)+(b.limit||1000))
const pick=(row,names)=>Object.fromEntries(names.filter(n=>['number','string','boolean'].includes(typeof row?.[n])).map(n=>[n,row[n]]))
const requireData=(ok,message='Сервер Mac ещё не подготовил аналитику за выбранные даты.',status=503)=>{
 if(!ok)throw Object.assign(Error(message),{status})
}
const ratio=(a,b)=>a!=null&&b>0?a/b*100:null
function total(values){
 return values.length&&values.every(v=>number(v)!=null)?values.reduce((sum,n)=>sum+Number(n),0):null
}
const market=(market,op,body)=>({kind:'market',market,op,body})
const ad=(op,body)=>({kind:'performance',market:'ozon',op,body})
function datesBack(today,n){return Array.from({length:n},(_,i)=>shiftDay(today,-i))}
function dueDay(index,today,limit){
 const list=datesBack(today,limit).slice(1)
 // Alternate backfill with refreshes of recent days, where cancellations arrive later.
 return list.slice(0,6).find(d=>!index[d])||
  list.slice(0,6).find(d=>index[d]!==today)||
  list.find(d=>!index[d])||list.sort((a,b)=>index[a].localeCompare(index[b]))[0]
}
async function storeDays(tag,days,{save,load}){
 const months=new Map()
 for(const [date,value] of Object.entries(days)){
  const name=monthKey(tag,date)
  if(!months.has(name))months.set(name,{...await load(name)})
  months.get(name)[date]=value
 }
 for(const [name,partition] of months)await save(name,partition)
}
async function readDays(tag,days,get){
 const months=new Map(),rows=[]
 for(const date of days){
  const key=monthKey(tag,date)
  if(!months.has(key))months.set(key,await get(key))
  const value=months.get(key)?.[date]
  requireData(value)
  rows.push(value)
 }
 return rows
}

async function wbStep(ctx,index){
 const {today,call,save,load}=ctx
 const history=index.wb??={}
 const stage=index.wbPage?await load('analytics-wb-stage'):null
 const target=dueDay(history,today,365)
 const current=stage?.date||(index.wbSingle&&history[today]?target:today)
 const prior=stage?stage.prior:current===today?target:null
 const offset=stage?.rows.length||0
 const b={selectedPeriod:{start:current,end:current},...(prior?{pastPeriod:{start:prior,end:prior}}:{}),
  nmIds:[],orderBy:{field:'orderCount',mode:'desc'},limit:1000,offset}
 const {data}=await call(market('wb','salesFunnel',b))
 requireData(Array.isArray(data?.products)&&data.products.length<=1000&&(!stage?.currency||data.currency===stage.currency))
 const rows=[...stage?.rows||[]],ids=new Set(rows.map(r=>r.product.nmId))
 for(const {product,statistic} of data.products){
  const nmId=id(product?.nmId??product?.nmID)
  requireData(nmId&&!ids.has(nmId))
  ids.add(nmId)
  const entry={product:{nmId,...pick(product,['vendorCode','title','subjectName'])}}
  for(const [key,date] of [['selected',current],['past',prior]]){
   const item=statistic?.[key]
   if(!date||!item)continue
   if(key==='past'&&!item.period)continue
   requireData(!item.period||item.period.start===date&&item.period.end===date)
   entry[key]={...pick(item,wbFields),conversions:pick(item.conversions,['addToCartPercent','cartToOrderPercent','buyoutPercent'])}
  }
  rows.push(entry)
 }
 if(data.products.length===1000){
  await save('analytics-wb-stage',{date:current,prior,rows,currency:data.currency})
  index.wbPage=true
  return
 }
 const days={}
 for(const [key,date] of [['selected',current],['past',prior]]){
  if(!date||key==='past'&&(!rows.length||!rows.every(r=>r.past)))continue
  if(rows.length&&!rows.some(r=>r[key]))continue
  days[date]={currency:data.currency,rows:rows.map(r=>({product:r.product,metrics:r[key]??null}))}
 }
 requireData(days[current])
 // Accounts that omit pastPeriod get a separate read on the next tick.
 index.wbSingle=!!prior&&!days[prior]
 await storeDays('wb',days,ctx)
 for(const date of Object.keys(days))history[date]=today
 delete index.wbPage
}

async function ozonStep(ctx,index){
 const {today,call,save,load}=ctx
 const history=index.ozon??={}
 const stage=index.ozPage?await load('analytics-ozon-stage'):null
 let from=stage?.from,to=stage?.to
 if(!from){
  const prior=dueDay(history,today,730)
  // Load a week first. Long histories progress in short runs between refreshes.
  to=!history[today]||!index.older||prior>=shiftDay(today,-6)?today:prior
  from=to===today?shiftDay(today,-6):[shiftDay(today,-729),shiftDay(to,-13)].sort().at(-1)
 }
 const metrics=stage?.metrics||(/^PREMIUM_(PLUS|PRO)$/i.test(index.tier)&&index.basicOnly!==today?full:basic)
 const rows=stage?.rows?[...stage.rows]:[],offset=rows.length
 const b={date_from:from,date_to:to,dimension:['sku','day'],metrics,filters:[],sort:[{key:'ordered_units',order:'DESC'}],limit:1000,offset}
 let result
 try{result=(await call(market('ozon','salesFunnel',b))).result}
 catch(e){
  if([400,403].includes(e.status)&&metrics.length>basic.length){index.basicOnly=today;delete index.ozPage}
  throw e
 }
 requireData(Array.isArray(result?.data)&&result.data.length<=1000)
 const seen=new Set(rows.map(r=>r.sku+'/'+r.day))
 for(const item of result.data){
  const sku=id(item.dimensions?.[0]?.id),day=String(item.dimensions?.[1]?.id).slice(0,10)
  requireData(sku&&validDay(day)&&day>=from&&day<=to&&!seen.has(sku+'/'+day)&&Array.isArray(item.metrics)&&item.metrics.length===metrics.length)
  seen.add(sku+'/'+day)
  rows.push({sku,day,values:item.metrics.map(number)})
 }
 if(result.data.length===1000){
  await save('analytics-ozon-stage',{from,to,rows,metrics})
  index.ozPage=true
  return
 }
 const days=Object.fromEntries(dateRange(from,to).map(d=>[d,{metrics,rows:[]}]))
 for(const row of rows)days[row.day].rows.push({sku:row.sku,values:row.values})
 await storeDays('ozon',days,ctx)
 for(const date of Object.keys(days))history[date]=today
 index.older=to===today
 delete index.ozPage
}

async function queryStep(ctx,index){
 const {products=[],today,call,save,load}=ctx
 const skus=[...new Set(products.map(p=>id(p.ozonSku)).filter(Boolean))]
 if(!skus.length)return
 const {from,to}=recentQueryPeriod(today)
 const saved=await load('analytics-queries')
 const data=saved?.from===from?{...saved,items:{...saved.items}}:{from,to,items:{}}
 const limit=Math.floor(100/sellerQueriesPerSku)
 const missing=skus.filter(s=>!Object.hasOwn(data.items,s))
 const bySales=!missing.length
 const batch=(bySales?skus.filter(s=>!data.sales?.[s]&&data.items[s].some(r=>number(r.gmv)>0&&!number(r.order_count))):missing).slice(0,limit)
 if(!batch.length)return
 const b={skus:batch,page:0,page_size:100,limit_by_sku:sellerQueriesPerSku,date_from:from+'T00:00:00.000+03:00',
  sort_by:bySales?'BY_GMV':'BY_SEARCHES',sort_dir:'DESCENDING'}
 if(!index.autoWeek)b.date_to=to+'T23:59:59.999+03:00'
 let raw
 try{raw=await call(market('ozon','productQueries',b))}
 catch(e){if(e.status===403)index.autoWeek=true;throw e}
 requireData(Array.isArray(raw.queries)&&raw.queries.length<100)
 const interval=raw.analytics_period??raw.analyticsPeriod??{}
 const range={date_from:interval.date_from??interval.dateFrom??from,date_to:interval.date_to??interval.dateTo??to}
 requireData(!data.interval||JSON.stringify(data.interval)===JSON.stringify(range))
 data.interval=range
 const items=bySales?(data.sales??={}):data.items
 for(const sku of batch)items[sku]=[]
 for(const row of raw.queries){
  const sku=id(row.sku)
  requireData(batch.includes(sku))
  items[sku].push(pick(row,['sku','query','unique_search_users','unique_view_users','position','order_count','gmv','currency']))
 }
 await save('analytics-queries',data)
 index.queries=from
}

export async function prepareAnalytics(ctx){
 const {keys,today,previous}=ctx
 const index=structuredClone(previous??{})
 delete index.errors
 const failures=[]
 async function run(name,fn){
  try{await fn()}
  catch(e){if(e.code==='budget')throw e;failures.push({name,status:Number(e.status)||502})}
 }
 if(keys.wbToken)await run('wb',()=>wbStep(ctx,index))
 if(keys.ozonKey&&keys.ozonClient){
  if(index.infoDate!==today)await run('sellerInfo',async()=>{
   const info=await ctx.call(market('ozon','sellerInfo',{}))
   index.tier=info.subscription?.type??info.result?.subscription?.type??''
   index.infoDate=today
  })
  await run('ozon',()=>ozonStep(ctx,index))
  await run('queries',()=>queryStep(ctx,index))
 }
 if(keys.adsId&&keys.adsSecret)await run('performance',()=>adsStep(ctx,index))
 else for(const field of ['account','campaigns','refreshAds','through','pending','campaignDate','adOffset'])delete index[field]
 const oldest=shiftDay(today,-729)
 for(const family of ['wb','ozon'])for(const d of Object.keys(index[family]||{}))if(d<oldest)delete index[family][d]
 index.failures=failures
 await ctx.save('analytics-index',index)
 return {...index,errors:failures}
}

export async function analyticsRead(req,get){
 const {kind,market,op,body}=req
 if(kind==='performance')return adsRead(op,body,get)
 if(kind!=='market')return undefined
 if(market==='wb'&&['salesFunnel','salesFunnelHistory'].includes(op))return wbRead(op,body,get)
 if(market!=='ozon')return undefined
 if(op==='salesFunnel')return ozonRead(body,get)
 if(op==='productQueries')return queryRead(body,get)
 if(op==='sellerInfo'){
  const index=await get('analytics-index')
  requireData(index?.infoDate)
  return {subscription:{type:index.tier}}
 }
}

function wbSum(entries,period){
 if(!entries.length||entries.some(r=>!r.metrics))return null
 const result={period}
 for(const field of wbFields)result[field]=total(entries.map(r=>r.metrics[field]))
 const c=entries.length===1?entries[0].metrics.conversions:null
 result.conversions={
  addToCartPercent:c?.addToCartPercent??ratio(result.cartCount,result.openCount),
  cartToOrderPercent:c?.cartToOrderPercent??ratio(result.orderCount,result.cartCount),
  buyoutPercent:c?.buyoutPercent??ratio(result.buyoutCount,total([result.buyoutCount,result.cancelCount]))
 }
 return result
}
function wbGroup(days,period){
 const byId=new Map()
 for(const day of days)for(const row of day.rows){
  const key=row.product.nmId
  if(!byId.has(key))byId.set(key,[])
  byId.get(key).push(row)
 }
 const entries=[...byId.values()].map(rows=>({product:rows.at(-1).product,metrics:wbSum(rows,period)}))
 const sum=total(entries.map(row=>row.metrics?.orderSum))
 for(const row of entries)if(row.metrics)row.metrics.shareOrderPercent=ratio(row.metrics.orderSum,sum)
 return entries
}
function wbDelta(now,old){
 if(!now||!old)return null
 const comparison={conversions:{}}
 for(const key of [...wbFields,'shareOrderPercent']){
  if(now[key]!=null&&old[key]>0)comparison[key+'Dynamic']=(now[key]-old[key])/old[key]*100
 }
 for(const [key,value] of Object.entries(now.conversions)){
  if(value!=null&&old.conversions[key]!=null)comparison.conversions[key]=value-old.conversions[key]
 }
 return comparison
}
async function wbRead(op,b,get){
 const {selectedPeriod:period,pastPeriod}=b
 const dates=dateRange(period.start,period.end)
 const days=await readDays('wb',dates,get)
 const currency=days[0].currency
 requireData(days.every(d=>d.currency===currency))
 const ids=new Set((b.nmIds||[]).map(String))
 const all=wbGroup(days,period).filter(r=>!ids.size||ids.has(r.product.nmId))
 if(op==='salesFunnelHistory'){
  const history=new Map(all.map(r=>[r.product.nmId,{product:r.product,currency,history:[]}]))
  for(const [i,day] of days.entries())for(const row of day.rows){
   const values=row.metrics
   if(!values)continue
   history.get(row.product.nmId)?.history.push({...values,date:dates[i],addToWishlistCount:values.addToWishlist,
    addToCartConversion:values.conversions?.addToCartPercent,cartToOrderConversion:values.conversions?.cartToOrderPercent,
    buyoutPercent:values.conversions?.buyoutPercent})
  }
  return [...history.values()]
 }
 let past=new Map()
 if(pastPeriod){
  const dates=dateRange(pastPeriod.start,pastPeriod.end)
  const index=await get('analytics-index')
  if(dates.every(date=>index?.wb?.[date])){
   const older=await readDays('wb',dates,get)
   requireData(older.every(d=>d.currency===currency))
   past=new Map(wbGroup(older,pastPeriod).map(r=>[r.product.nmId,r.metrics]))
  }
 }
 all.sort((a,b)=>(b.metrics?.orderCount??0)-(a.metrics?.orderCount??0))
 return {data:{currency,products:page(all,b).map(({product,metrics})=>{
  const before=past.get(product.nmId)
  return {product,statistic:{selected:metrics,past:before,comparison:wbDelta(metrics,before)}}
 })}}
}

async function ozonRead(b,get){
 const dates=dateRange(b.date_from,b.date_to),days=await readDays('ozon',dates,get)
 const sku=b.dimension.includes('sku'),selected=b.filters?.find(f=>f.key==='sku')
 const data=[]
 for(const [i,day] of days.entries()){
  const cols=b.metrics.map(m=>day.metrics.indexOf(m))
  requireData(cols.every(n=>n>=0),'Для этих метрик нужна подписка Premium Ozon.',403)
  const items=day.rows.filter(row=>!selected||row.sku===String(selected.value))
  if(sku){
   for(const row of items)data.push({dimensions:[{id:row.sku},{id:dates[i]}],metrics:cols.map(n=>row.values[n])})
  }else if(items.length)data.push({dimensions:[{id:dates[i]}],metrics:cols.map(n=>total(items.map(r=>r.values[n])))})
 }
 const sort=b.metrics.indexOf(b.sort?.[0]?.key)
 if(sort>=0)data.sort((a,b)=>b.metrics[sort]-a.metrics[sort])
 return {result:{data:page(data,b)}}
}
async function queryRead(b,get){
 const data=await get('analytics-queries')
 if(!data||data.from!==b.date_from.slice(0,10)){
  const state=await get('analytics-index')
  if(state?.failures?.some(x=>x.name==='queries'&&x.status===403))requireData(false,'Для запросов нужна подписка Premium.',403)
 }
 requireData(data&&b.date_from.slice(0,10)===data.from&&(!b.date_to||b.date_to.slice(0,10)===data.to))
 const rows=[]
 for(const sku of b.skus){
  const items=b.sort_by==='BY_GMV'?data.sales:data.items
  requireData(items&&Object.hasOwn(items,sku))
  rows.push(...items[sku])
 }
 const sort=b.sort_by==='BY_GMV'?'gmv':'unique_search_users'
 rows.sort((a,b)=>Number(b[sort])-Number(a[sort]))
 const n=b.page_size,start=n*b.page
 return {queries:rows.slice(start,start+n),analytics_period:data.interval,page_count:Math.ceil(rows.length/n)}
}

const adMetrics=['views','clicks','toCart','expense','orders','sales','modelOrders','modelSales','totalSales']
const csvTitle='SKU;Дата;Показы;Клики;В корзину;Расход;Заказы;Продажи;Заказы модели;Продажи с заказов модели;Общие продажи'
const isCpc=item=>{
 const payment=String(item.paymentType??'').toUpperCase().replace(/^CAMPAIGN_TYPE_/,'')
 const object=String(item.advObjectType??'').toUpperCase()
 return object==='SKU'&&['','INVALID','CPC'].includes(payment)||!object&&payment==='CPC'
}
async function adSave(ctx,account,from,to,campaigns,rows){
 const days={}
 for(const d of dateRange(from,to)){
  const name=monthKey('ads',d)
  if(!Object.hasOwn(days,name))days[name]={...await ctx.load(name)}
  const old=days[name][d]
  const group=old?.account===account?{...old.byCampaign}:{}
  for(const key of campaigns)group[key]=[]
  days[name][d]={account,byCampaign:group}
 }
 for(const row of rows){
  const sku=id(row.sku),day=String(row.date??row.day).slice(0,10),campaign=id(row.campaignId)
  requireData(sku&&validDay(day)&&day>=from&&day<=to&&campaigns.includes(campaign))
  const item={sku,date:day,campaignId:campaign}
  for(const key of adMetrics){
   const value=key==='toCart'?row.toCart??row.cart:row[key]
   if(value!=null)item[key]=number(value)
  }
  days[monthKey('ads',day)][day].byCampaign[campaign].push(item)
 }
 for(const [name,data] of Object.entries(days))await ctx.save(name,data)
}

async function adsStep(ctx,index){
 const {today,call,keys}=ctx
 // A different Performance account must not inherit another campaign's totals.
 const source=new TextEncoder().encode('analytics-account:'+keys.adsId)
 const account=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',source))).join('-')
 if(index.account!==account){
  index.account=account
  delete index.campaigns
  delete index.refreshAds
  delete index.pending
  index.through={}
 }
 if(!index.campaigns||Date.now()-index.refreshAds>=3600000||index.campaignDate!==today){
  const campaigns=[],ids=new Set()
  for(let page=1;page<=100;page++){
   const {list}=await call(ad('campaigns',{page}))
   requireData(Array.isArray(list))
   for(const c of list){
    const value=id(c.id)
    requireData(value&&!ids.has(value))
    ids.add(value)
    campaigns.push({...pick(c,['title','state','paymentType','advObjectType','createdAt','archivedAt','archived_at','toDate']),id:value})
   }
   if(list.length<100)break
   requireData(page<100)
  }
  index.campaigns=campaigns
  for(const key of Object.keys(index.through))if(!ids.has(key))delete index.through[key]
  index.campaignDate=today
  index.refreshAds=Date.now()
 }
 const eligible=index.campaigns.filter(isCpc)
 const groups=[]
 for(let i=0;i<eligible.length;i+=10)groups.push(eligible.slice(i,i+10).map(c=>c.id))
 if(!groups.length){delete index.pending;return}
 const from=shiftDay(today,-1)
 const start=(index.adOffset||0)%groups.length
 for(let j=0;j<Math.min(groups.length,4);j++){
  const group=groups[(start+j)%groups.length]
  const response=await call(ad('recent',{campaignIds:group,dateFrom:from,dateTo:today}))
  requireData(Array.isArray(response.rows))
  await adSave(ctx,account,from,today,group,response.rows)
  index.adOffset=(start+j+1)%groups.length
 }
 await adArchive(ctx,index,eligible)
}
async function adArchive(ctx,index,eligible){
 const {today,call}=ctx
 const cutoff=[shiftDay(today,-729),'2025-02-01'].sort().at(-1)
 const end=shiftDay(today,-2)
 if(!index.pending){
  const jobs=[]
  for(const c of eligible){
   const created=String(c.createdAt??'').slice(0,10)
   const min=validDay(created)&&created>cutoff?created:cutoff
   const done=index.through[c.id]
   const to=done?.to>=end?shiftDay(done.from,-1):end
   if(to<min)continue
   const from=[min,shiftDay(to,-61),done?.to<end?shiftDay(done.to,1):min].sort().at(-1)
   jobs.push({from,to,id:c.id})
  }
  jobs.sort((a,b)=>b.to.localeCompare(a.to))
  if(!jobs.length)return
  const to=jobs[0].to
  const group=jobs.filter(j=>j.to===to).slice(0,10)
  const from=group.map(j=>j.from).sort()[0]
  const campaigns=group.map(j=>j.id)
  const {UUID:uuid}=await call(ad('submit',{campaigns,dateFrom:from,dateTo:to}))
  requireData(typeof uuid==='string'&&/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(uuid))
  index.pending={uuid,campaigns,from,to,started:Date.now()}
 }
 const {uuid,campaigns,from,to,started}=index.pending
 if(Date.now()-started>6*3600000){delete index.pending;throw Error('Срок подготовки отчёта истёк')}
 const {state}=await call(ad('status',{uuid}))
 if(state==='IN_PROGRESS'||state==='NOT_STARTED')return
 if(state!=='OK'){delete index.pending;throw Error('Ошибка подготовки архива')}
 const report=await call(ad('report',{uuid}))
 const {reports,missing}=await readReport(report,campaigns,null,{from,to})
 if(missing.length){delete index.pending;throw Error('Неполный архив Performance')}
 await adSave(ctx,index.account,from,to,campaigns,reports.flatMap(r=>r.rows))
 for(const key of campaigns){
  const old=index.through[key]
  index.through[key]={from:old&&shiftDay(old.to,1)>=from?[old.from,from].sort()[0]:from,
   to:old&&old.to>to?old.to:to}
 }
 delete index.pending
}

// The existing reader expects submit / status / base64 ZIP. Materialize that
// file on this device only, from the exact daily rows selected by the user.
const localJobs=new Map()
async function adZip(rows,campaigns){
 const entries=campaigns.map(key=>{
  const lines=rows.filter(row=>row.campaignId===key).map(r=>[r.sku,r.date,...adMetrics.map(k=>r[k]??'')].join(';'))
  return {name:key+'.csv',blob:new Blob([[csvTitle,...lines].join('\n')])}
 })
 const body=new Uint8Array(await (await makeZip(entries)).arrayBuffer())
 let binary=''
 for(let i=0;i<body.length;i+=8192)binary+=String.fromCharCode(...body.subarray(i,i+8192))
 return btoa(binary)
}
async function adsRead(op,b,get){
 if(op==='ping')return {version:2}
 const index=await get('analytics-index')
 requireData(index?.campaigns&&index.account,'Нет статистики Ozon Performance. Проверьте доступы на Mac.',403)
 if(op==='token')return {access_token:'native-session'}
 if(op==='campaigns')return {list:index.campaigns.slice((b.page-1)*100,b.page*100)}
 for(const [key,job] of localJobs)if(job.expires<Date.now())localJobs.delete(key)
 if(op==='status'||op==='report'){
  const job=localJobs.get(b.uuid)
  requireData(job&&job.account===index.account)
  if(op==='status')return {state:'OK'}
  localJobs.delete(b.uuid)
  return adZip(job.rows,job.campaigns)
 }
 if(op!=='recent'&&op!=='submit')return undefined
 const campaigns=b.campaignIds??b.campaigns
 const created=new Map(index.campaigns.map(c=>[c.id,String(c.createdAt??'').slice(0,10)]))
 const needed=(date,key)=>!validDay(created.get(key))||date>=created.get(key)
 const dates=dateRange(b.dateFrom,b.dateTo).filter(date=>campaigns.some(key=>needed(date,key)))
 const rows=[]
 for(const [i,day] of (await readDays('ads',dates,get)).entries()){
  requireData(day.account===index.account)
  for(const key of campaigns){
   if(!needed(dates[i],key))continue
   requireData(Array.isArray(day.byCampaign[key]))
   rows.push(...day.byCampaign[key])
  }
 }
 if(op==='recent')return {rows}
 const UUID=crypto.randomUUID()
 if(localJobs.size>=32)localJobs.delete(localJobs.keys().next().value)
 localJobs.set(UUID,{rows,campaigns,account:index.account,expires:Date.now()+120000})
 return {UUID}
}
