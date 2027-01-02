import {funnelCards} from './funnel.js'
import {mountDailyOrders} from 'pwa/daily-orders.js'
import {buyoutCycle} from './buyout-alerts.js'
import {organizeReport} from "./report-controls.js"
import {profitPage} from './profit.js'
import {orderPages} from './inbox.js'
import {mainPhoto} from 'pwa/marketplace-metrics.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {syncCart,campaignCarts} from './cart.js'
import {orderAlerts} from './alerts.js'
import {mountHistory} from './history.js'
import {analyticsAt} from 'pwa/relay.js'
import {repairReturns,historyLoader} from './backfill.js'
import {mountAnalyticsWorkspace} from 'pwa/ozon-analytics-ui.js'
import {financePage,financePlan} from './finance-history.js'
import {buyoutHistory,buyoutSources} from 'pwa/buyout-history.js'
import {financeDay,monthRange,wbBuyouts,readCosts} from './finance.js'
import {orderRequest,mountMarketplaceOrders} from 'pwa/marketplace-orders.js'
import {marketRequest,readAllWBCards} from 'pwa/marketplace-api.js'
import {installSkuCopy} from 'pwa/sku-copy.js'
import {dayKey} from 'pwa/ozon-analytics.js'
import {snapshot,widgetResult,orderIssues,widgetRetrySeconds,recentWidgetSource} from './widgets.js'
import {nativeFetch,adsRequest} from './network.js'

import {buyoutChart,weeklyReport,reportFeedback,promotionCards,promotionCart,refreshCard,accrualCards,horizontalOrders,todayList,watchReports} from './cards.js'
Object.assign(window,{funnelCards,reportFeedback,promotionCards,promotionCart,refreshCard,accrualCards,horizontalOrders})
const byId=id=>document.getElementById(id)
const ledger=byId('ledger-workspace')
const sales=byId('sales-workspace'), analytics=byId('analytics-workspace'),notice=byId('notice')
function message(text,loading=false){notice.dataset.state=loading?'loading':'error';notice.hidden=!text;notice.textContent=text}
window.addEventListener('error',()=>message('Не удалось показать отчёт. Перезапустите приложение или обновите Android System WebView.'))
const keys=JSON.parse(Android.config())
import {enableLive,readLive,resetLive,peekLive} from 'pwa/live-sync.js'
import {orderScope,readLiveWB} from 'pwa/live-orders.js'
import {enableRelay} from 'pwa/relay.js'
import {markLiveWidgets} from './live-widgets.js'
window.fetch=nativeFetch
const firebaseOnly=location.origin==='https://appassets.androidplatform.net'||!!Android.liveKey
if(firebaseOnly){
  enableLive({required:true})
  enableRelay(()=>({}),{mobile:true})
}
const rejectDirect=()=>{throw Error('Для обновления нужны данные Firebase')}
window.mobileAds={id:keys.adsId,secret:keys.adsId?'native':''}
window.adsRequest=adsRequest
import {installOrderPhoto} from './order-photo.js'
installOrderPhoto()
const db={products:[],ozonPromotion:{products:[]},orderSnapshots:[],...JSON.parse(Android.read())}
const firstWatch=!db.alertsSince
const alerts=orderAlerts(db,keys)
if(firstWatch&&!Android.save(JSON.stringify(db)))message('Не удалось сохранить дату начала наблюдения за заказами')
const showCreated=todayList(db,keys)
const showWeek=weeklyReport()
let purchases,todayOnly=false,weekOnly=false
watchReports(analytics)
const profit=profitPage(db,keys,job=>historyQueue.enqueue(job))
const finances=financePage(db,keys,job=>historyQueue.enqueue(job),refresh)
function refresh(){
  const data=snapshot(db,keys)
  finances.draw(data)
  purchases?.draw()
  profit.draw()
  if(weekOnly)showWeek(data.combined)
  markLiveWidgets(data,keys,peekLive(),Date.now(),db)
  Android.snapshot(JSON.stringify(data))
}
Object.assign(window,{widgetResult,widgetSettled:refresh})
function save(checked){
  const rollback=alerts.prepare()
  if(!Android.save(JSON.stringify(db))){rollback();message('Не удалось сохранить данные на телефоне');return false}
  alerts.saved(checked)
  if(todayOnly)showCreated(true)
  if(checked)orderScreens.update()
  refresh()
  analytics.querySelector('[data-analytics-report-panel="product-orders"]')?.mobileDraw?.()
  return true
}
function commitAds(next,fresh){
  const before=db.adsStamp,wasPartial=db.adsPartial
  if(fresh){widgetResult('ads');db.adsStamp=analyticsAt('ads',dayKey(new Date()))??Date.now();db.adsPartial=fresh.partial}
  if(commit('ozonPromotion',next))return true
  db.adsStamp=before;db.adsPartial=wasPartial
  return false
}
function commit(key,value,checked){
  const old=db[key]
  db[key]=value
  if(key==='wbBuyouts'&&value.preview&&value.preview!==old?.preview)widgetResult('wb-buyouts')
  if(save(checked))return true
  db[key]=old
  return false
}
function costList(text,apply=false){
  if(text==null)return [db.unitCosts?.items?.length??0,db.unitCosts?.stamp??0]
  let next
  try{next=readCosts(text)}catch{return [0,0]}
  if(apply&&!commit('unitCosts',next))return [-1,0]
  return [next.items.length,next.stamp]
}
// Extend only the sales request, leaving order dates and notification filters alone.
let buyoutCheck
let salesFrom='',salesTo='',salesDay=''
window.financeSalesFilter=filter=>salesFrom && filter.dateFrom>salesFrom?
  {...filter,dateFrom:salesFrom}:filter
window.recordSales=(sales,filter)=>{
  // Hold the same Moscow date across requests that cross midnight.
  if(salesDay&&salesTo===salesDay&&dayKey(new Date())!==salesDay){widgetResult('wb-buyouts',Error('busy'));return}
  const day=salesTo||financeDay()
  if(filter.dateFrom>(salesFrom.slice(0,10)||day)+'T00:00:00.000')return
  const report=wbBuyouts(sales,day,salesFrom.slice(0,10)||day,db.wbBuyouts)
  if(!report){widgetResult('wb-buyouts',Error('empty'));return}
  widgetResult('wb-buyouts')
  if(!commit('wbBuyouts',report))widgetResult('wb-buyouts',Error('storage'))
  else if(buyoutCheck&&filter.dateFrom<=financeDay(salesDay)+'T00:00:00.000')buyoutCheck.wb(sales)
}
window.hydrate=root=>{
  for(const node of root.querySelectorAll('[data-product-image],[data-stored-photo-product],[data-stored-photo-sku]')){
    const item=db.products.find(p=>p.id===(node.dataset.productImage||node.dataset.storedPhotoProduct)||p.sku===node.dataset.storedPhotoSku)
    const src=item?.imageUrl||node.dataset.marketplacePhotoUrl
    if(!src||!src.startsWith('https://'))continue
    const img=node.tagName==='IMG'?node:document.createElement('img')
    if(node!==img){img.className='table-product-photo';node.replaceChildren(img)}
    img.loading='lazy';img.src=src;img.hidden=false;img.onerror=()=>{img.hidden=true}
  }
}
installSkuCopy(document,{writeClipboard:sku=>{
  if(!Android.copySku(sku))throw Error('Не удалось скопировать артикул')
}})
const common={database:db,getCredentials:()=>keys,getProducts:()=>db.products,getSelectedProductId:()=>'',
  hydrateProductImages:window.hydrate,onOpenApi:()=>Android.settings(),save}
const state={promotion:{tab:'daily'}}
let cataloguePending=false
let disposeAnalytics,loadingCatalogue,syncing,syncScope
// Legacy imports were stamped with the phone's clock. A later local time
// must not block a verified shipment reference from the same accounting day.
// Never infer a cross-day match here. Revenue, quantities and dates are
// always taken from the newer day, even when adding a missing shipment.
function restorePostings(current,reference){
  if(!Array.isArray(current)||!Array.isArray(reference)||!reference.some(r=>r.posting))return current
  const same=(a,b)=>a.sku&&a.sku===b.sku&&(!a.article||!b.article||a.article===b.article)&&
    Number.isSafeInteger(a.quantity)&&a.quantity>0&&a.quantity===b.quantity&&
    Number.isSafeInteger(a.paid)&&a.paid>=0&&a.paid===b.paid&&
    (!a.accrualId||!b.accrualId||a.accrualId===b.accrualId)
  return current.map(row=>{
    if(row.posting)return row
    const matches=reference.filter(r=>same(row,r))
    if(matches.length!==1||!matches[0].posting||current.filter(r=>same(r,matches[0])).length!==1)return row
    return {...row,posting:matches[0].posting}
  })
}
function commitOzonDays(days,retry){
  if(retry)return commit('refundSearch',retry)
  const next=mergeOzonDays(days)
  return !next||commit('ozonAnalytics',next)
}
function mergeOzonDays(days){
  const clientId=keys.ozonClient,accounts=db.ozonAnalytics?.accounts??[]
  const previous=accounts.find(a=>a.clientId===clientId)?.days??[]
  const merged=new Map(previous.map(d=>[d.date,d]))
  let changed=false
  for(let day of days){
    const old=merged.get(day.date)
    if(!Array.isArray(day.buyouts)||!Array.isArray(day.refunds)||!Number.isFinite(Date.parse(day.updatedAt)))continue
    if(old){
      if((old.buyouts?.length||old.refunds?.length)&&!day.buyouts.length&&!day.refunds.length)continue
      const [current,reference]=Date.parse(old.updatedAt)>Date.parse(day.updatedAt)?[old,day]:[day,old]
      day={...current,buyouts:restorePostings(current.buyouts,reference.buyouts),
        refunds:restorePostings(current.refunds,reference.refunds)}
      if(JSON.stringify(old)===JSON.stringify(day))continue
    }
    merged.set(day.date,day)
    changed=true
  }
  return changed&&{accounts:[...accounts.filter(a=>a.clientId!==clientId),
    {clientId,days:[...merged.values()]}]}
}
const commitDay=(clientId,day)=>{
  if(clientId!==keys.ozonClient)return false
  if(day.date===financeDay())widgetResult('ozon-money')
  if(day.date===dayKey(new Date()))widgetResult('ozon-today')
  return commitOzonDays([day])
}
const commitWbDays=(seller,dates,loaded)=>{
  const received=new Set(loaded.map(d=>d.date))
  if(received.has(financeDay()))widgetResult('wb-money')
  const accounts=db.wbAnalytics?.accounts??{}
  const days=[...(accounts[seller]??[]).filter(d=>!received.has(d.date)),...loaded]
  const missing={...db.wbAnalytics?.missing}
  if(firebaseOnly){
    const checked=new Set(dates)
    const absent=new Set((missing[seller]??[]).filter(d=>!checked.has(d)))
    for(const date of dates)if(!received.has(date))absent.add(date)
    for(const day of days)absent.delete(day.date)
    missing[seller]=[...absent].sort().slice(-800)
  }
  return commit('wbAnalytics',{accounts:{...accounts,[seller]:days},missing})
}
let lastRoute,routeFade
function show(tab,report,openDaily=false,month=0){
  document.querySelector('dialog.order-photo[open]')?.close()
  const modal=document.querySelector('dialog.campaign-detail[open]')
  if(modal&&(tab!==1||report!==(modal.classList.contains('funnel-detail')?'funnel':'promotion')))modal.close()
  if(cataloguePending&&(tab!==1||report!==state.report)){
    cataloguePending=false
    disposeAnalytics?.()
    disposeAnalytics=null
  }
  const details=tab===3
  const exceptionLink=details&&/^returns(?::(\d{4}-\d{2}-\d{2}):(wb|ozon))?$/.exec(report)
  if(details)report='ledger'
  ledger.hidden=!details
  const route=tab+'/'+(report??'')
  if(lastRoute!==route){
    routeFade?.cancel()
    if(lastRoute!==undefined && !document.hidden && document.body.animate &&
       !document.documentElement.classList.contains('motion-off') &&
       window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches){
      routeFade=document.body.animate([{opacity:.78},{opacity:1}],{duration:180,easing:'cubic-bezier(.2,0,0,1)'})
    }
    lastRoute=route
  }
  purchases?.leave()
  document.querySelector('dialog.product-sheet[open]')?.close()
  const reports=tab===1
  document.body.dataset.tone=!reports||report==='product-orders'?'orders':
    report==='promotion'?'promotion':['finance','profit','accruals','price-profit'].includes(report)?'finance':'analytics'
  todayOnly=!reports&&report==='today'
  weekOnly=!reports&&report==='week'
  showWeek(weekOnly?snapshot(db,keys).combined:null)
  const detail=report?.startsWith('order:')||['today','orders','inbox','week'].includes(report)
  const page=details?'ledger':reports?'analytics':detail?report:'sales'
  // Background notices remain accessible below sales, without displacing the chart.
  const job=document.querySelector('.history-job')
  if(page==='sales')sales.querySelector('.orders-analytics').after(notice,job)
  else if(page==='inbox'||page.startsWith('order:'))document.querySelector('.order-pages').after(notice,job)
  else document.body.prepend(notice,job)
  showCreated(todayOnly)
  sales.hidden=details||reports||todayOnly||weekOnly||page==='inbox'||page.startsWith('order:')
  const finance=reports&&report==='finance'
  const daily=reports&&report==='profit'
  profit.page.hidden=!daily
  analytics.hidden=!reports||finance||daily
  finances.page.hidden=!finance
  if(orderScreens.show(page)||todayOnly||weekOnly)return
  if(details){
    if(!ledger.firstElementChild){
      mountDailyOrders({root:ledger,database:db,getCredentials:()=>keys,mobile:true,standalone:true,auto:firebaseOnly})
    }else{
      ledger.querySelector('[type=date]').max=dayKey(new Date())
      ledger.querySelector('[type=search]').dispatchEvent(new Event('input'))
    }
    if(exceptionLink){
      // A notification targets the original order day. Clear filters left by
      // the previous visit before selecting the tab, which performs one GET.
      const date=ledger.querySelector('[type=date]')
      const today=dayKey(new Date())
      date.max=today
      date.value=exceptionLink[1]||today
      if(!date.value||date.value>today)date.value=today
      ledger.querySelector('[type=search]').value=''
      ledger.querySelector('select').value=exceptionLink[2]||'all'
      ledger.querySelector('.day-switch button:last-child').click()
    }else ledger.refreshDay()
    window.scrollTo(0,0)
    return
  }
  if(daily){profit.draw();window.scrollTo(0,0);return}
  if(finance){finances.draw(snapshot(db,keys));window.scrollTo(0,0);return}
  if(!reports){
    sales.mobileDraw?.()
    if(report==='buyouts')purchases.open()
    return
  }
  if(!disposeAnalytics){
    state.report=report
    disposeAnalytics=mountAnalyticsWorkspace({...common,root:analytics,state,
      saveOrders:save,savePrices:save,getState:()=>db.ozonAnalytics,getWbState:()=>db.wbAnalytics,
      getPromotion:()=>db.ozonPromotion,savePromotion:commitAds,
      commitDay,commitWbDays})
    // Android owns selection in the Compose header. Keep the module's internal
    // buttons for switching panels without remounting or losing filters.
    analytics.querySelector('.analytics-report-picker')?.remove()
  }else if(report!==state.report)analytics.querySelector('[data-analytics-report="'+CSS.escape(report)+'"]')?.click()
  organizeReport(analytics.querySelector('[data-analytics-report-panel]:not([hidden])'))
  if(openDaily && report==='accruals'){
    const form=analytics.querySelector('.ozon-analytics form')
    const today=dayKey(new Date())
    const range=month?monthRange(today,month===2):null
    form.elements.from.max=form.elements.to.max=today
    form.elements.from.value=range?.from??financeDay(today)
    form.elements.to.value=range?.dates.length?range.to:form.elements.from.value
    analytics.querySelector('[data-analytics-market="all"]')?.click()
    analytics.querySelector('[data-analytics-mode="days"]')?.click()
    form.elements.from.onchange()
    window.scrollTo(0,0)
  }
  if(openDaily && report==='promotion' && state.promotion.tab!=='daily')analytics.querySelector('[data-promotion-tab="daily"]')?.click()
}
function catalogue(){
  if(loadingCatalogue)return loadingCatalogue
  message('Обновляем каталог…',true)
  const call=market=>(method,body)=>marketRequest(market,method,keys,body)
  const entries=new Map(db.products.map(p=>[p.sku,p]))
  function add(sku,name,photo,ids=[],market,alternatives=[]){
    sku=sku?.trim()
    if(!sku)return
    const old=entries.get(sku)
    const photos={...old?.photos}
    if(market){
      const urls=[...new Set(alternatives.flat().map(mainPhoto).filter(Boolean))]
      if(urls.length)photos[market]=urls
    }
    entries.set(sku,{photos,id:'article:'+sku,sku,name:name||old?.name||sku,imageUrl:photo||old?.imageUrl,
      skus:ids.length?ids:old?.skus??[]})
  }
  for(const s of db.orderSnapshots)for(const r of s.rows)if(!entries.has(r.sku))add(r.sku,r.name,r.imageUrl)
  async function wb(){
    if(!keys.wbToken)return
    for(const c of await readAllWBCards(call('wb'))){
      const image=c.photos?.[0]
      add(c.vendorCode,c.title,mainPhoto(image),[],'wb',[image?.c516x688,image?.c246x328,mainPhoto(image)])
    }
  }
  async function ozon(){
    if(!keys.ozonKey)return
    const request=call('ozon'),seen=new Set()
    let last_id=''
    do{
      const data=(await request('list',{filter:{visibility:'ALL'},limit:1000,last_id})).result
      if(!Array.isArray(data?.items))throw Error()
      const offers=data.items.map(x=>x.offer_id).filter(Boolean)
      for(const sku of offers)add(sku)
      for(let i=0;i<offers.length;i+=100){
        const info=await request('info',{offer_id:offers.slice(i,i+100),product_id:[],sku:[]})
        for(const row of info.items??info.result?.items??[]){
          const skus=[row.sku,...(row.sources??[]).map(s=>s.sku)].filter(Boolean).map(String)
          const photo=mainPhoto(row.primary_image)||mainPhoto(row.images)
          add(row.offer_id,row.name,photo,[...new Set(skus)],'ozon',[photo,mainPhoto(row.images)])
        }
      }
      last_id=data.last_id
      if(!offers.length||!last_id)break
      if(seen.has(last_id))throw Error()
      seen.add(last_id)
    }while(last_id)
  }
  loadingCatalogue=Promise.allSettled([wb(),ozon()]).then(result=>{
    const incomplete=result.some(r=>r.status==='rejected')
    db.products=[...entries.values()]
    if(!incomplete)db.catalogueStamp=Date.now()
    if(!save())return
    message(incomplete?'Каталог загружен не полностью. Повторите в настройках.':'')
    sales.mobileDraw?.()
    function reload(){
      if(!disposeAnalytics)return
      // Keep the active drill-down and the underlying buttons mounted until
      // the user changes reports. Do not schedule an endless polling loop.
      if(!analytics.hidden&&(state.report==='funnel'&&analytics.querySelector('[data-funnel-results]:not([hidden]) .funnel-list')||
          state.report==='promotion'&&analytics.querySelector('#promotion-view-panel-campaigns:not([hidden]) [data-campaign-day]'))){
        cataloguePending=true
        return
      }
      if(document.querySelector('dialog[open]') || analytics.contains(document.activeElement) &&
        document.activeElement.matches('textarea,input') || analytics.querySelector('[aria-busy="true"],[data-analytics-stop]:not([hidden]),[data-price-report-stop]:not([hidden]),[data-clusters-stop]:not([hidden]),[data-funnel-stop]:not([hidden]),[data-load-performance]:disabled')){
        setTimeout(reload,1000);return
      }
      disposeAnalytics();disposeAnalytics=null
      if(!analytics.hidden)show(1,state.report)
    }
    reload()
  }).finally(()=>{loadingCatalogue=null})
  return loadingCatalogue
}

const run=historyLoader({db,keys,commit,commitAds,commitDay,commitWbDays,sales})
const historyQueue=mountHistory({db,keys,run,save,notice:message,busy:kind=>
  kind==='sales'?syncing||byId('orders-refresh')?.disabled:kind==='ads'?syncing||analytics.querySelector('[data-load-performance]:disabled'):
    syncing||(kind==='finance'&&byId('orders-refresh')?.disabled)||analytics.querySelector('#analytics-refresh:disabled')})
window.showRunningHistory=historyQueue.revealIfRunning
window.historyQueued=kind=>db.history?.kind===kind&&db.history.parts.length
async function adsToday(){
  if(!keys.adsId)return
  if(historyQueue.running('ads')||analytics.querySelector('[data-load-performance]:disabled'))throw Error('busy')
  const today=dayKey(new Date())
  await run('ads',{from:today,to:today},AbortSignal.timeout(120000),()=>{})
}
// Today is already fetched by adsToday(). Fill missing older dates once,
// using the live API for yesterday and grouped exports for older days.
async function campaignWeek(week,live){
  let issue
  try{await live}catch(error){
    if(error.message!=='partial'||error.status===429)throw error
    issue=error
  }
  if(historyQueue.running('ads')||analytics.querySelector('[data-load-performance]:disabled'))throw Error('busy')
  const today=week[6],dayBefore=week[5]
  const state=db.cartArchive?.day===today?db.cartArchive:{day:today}
  const checkpoint=()=>{if(!commit('cartArchive',state))throw Error('storage')}
  const signal=AbortSignal.timeout(115000)
  // A cached row from 23:40 is not a final daily total.
  if(!state.yesterday){
    const part=state.previous??={from:dayBefore,to:dayBefore}
    try{
      await run('ads',part,signal,checkpoint)
      state.yesterday=true
      delete state.previous
    }catch(error){
      if(error.status===429||error.message!=='partial')throw error
      issue=error
    }finally{checkpoint()}
  }
  const current=campaignCarts(db,week)
  const older=week.slice(0,5).filter(d=>current[d]==null)
  // Even a full set of dates can be missing campaigns. Resume their existing export.
  if(state.part||(!state.archived&&older.length)){
    if(Date.now()-state.attempt<1800000)throw issue??Error('partial')
    const part=state.part??={from:older[0],to:older.at(-1)}
    try{
      await run('ads',part,signal,checkpoint)
      delete state.part
      state.archived=true
    }catch(error){state.attempt=Date.now();throw error}
    finally{checkpoint()}
  }
  if(issue)throw issue
}
// Scheduled checks don't depend on a mounted, idle sales screen. Fetch all
// connected schemes independently and merge each result into the latest snapshot.
let salesDirty=false
function resumeOrders(){
  if(!salesDirty)return
  salesDirty=false
  sales.mobileDraw?.()
}
function checkedSources(count,sources){
  Android.orderCheck?.(count,sources.length,orderIssues(sources))
}
function widgetOrderIds(scope){
  return ['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo'].filter(id=>
    id.startsWith('wb')?scope!=='ozon'&&keys.wbToken:scope!=='wb'&&keys.ozonKey)
}
async function backgroundOrders(withFinance,scope,requested,onlyOrders,tap){
  const today=dayKey(new Date()),first=shiftDay(today,-89)
  const sources=requested??widgetOrderIds(scope)
  if(!sources.length)return
  const button=byId('orders-refresh')
  if(!tap&&button.disabled){
    for(const source of sources)widgetResult(source,Error('busy'))
    if(!scope)checkedSources(0,sources)
    return
  }
  if(!tap)button.disabled=true
  let completed=0
  try{
    // Do not turn a widget refresh into a 30-day marketplace backfill.
    const remote=await readLive(keys,!!tap)
    if(tap&&(!remote||remote.offline))throw Error('offline')
    const valid=()=>!tap||tap.current()&&peekLive()===remote&&dayKey(new Date())===today
    if(!valid())return
    // Each scheme merges into the latest DB after its last await. Reject a
    // commit when a push invalidated the document or the account changed.
    const load=tap?historyLoader({db,keys,commit:(...args)=>valid()&&commit(...args)}):run
    await Promise.all(sources.map(async source=>{
      const saved=db.orderSnapshots.find(s=>s.source===source)
      let last=scope==='today'?today:saved?.resumeFrom||saved?.to||shiftDay(today,scope==='combined'?-6:-29)
      if(scope==='combined'){
        const week=shiftDay(today,-6)
        if(last<week||!saved||saved.from>week)last=week
      }
      // Include yesterday in the shared WB feed to avoid a second rate-limited sales call.
      if(withFinance && source==='wb-fbw' && last>=today)last=financeDay(today)
      const pending=new Set(db.orderOutbox.filter(o=>o.source===source).map(o=>o.id))
      if(!scope&&pending.size)for(const r of saved?.rows??[]){
        if(!pending.has(r.orderId)||!r.orderedAt)continue
        const date=r.orderedAt.slice(0,10)
        if(date<last)last=date
      }
      if(remote && (!saved||last<shiftDay(today,-6)))last=shiftDay(today,-6)
      const from=last<first?first:last>today?today:last
      try{
        await load('sales',{source,from,to:today,background:true,remoteOnly:firebaseOnly,ordersOnly:!!scope||onlyOrders,narrow:remote?!!saved:scope==='today'||scope==='combined'},tap?.signal??AbortSignal.timeout(105000))
        if(!valid())return
        salesDirty=true
        widgetResult(source)
        completed++
      }catch(error){if(valid())widgetResult(source,error)}
    }))
  }finally{
    if(!tap)button.disabled=false
    if(!scope)checkedSources(completed,sources)
    if(!Android.inBackground?.()&&(!tap||tap.current()))resumeOrders()
  }
}
async function pollOrders(){
  if(!keys.ozonKey&&!keys.wbToken)return
  // Do not race a historical merge or lose a check because a chunk is in flight.
  const button=byId('orders-refresh')
  const until=Date.now()+220000
  while(historyQueue.running('sales')||button.disabled){
    if(Date.now()>until)throw Error('Загрузка ещё не завершена')
    await new Promise(resolve=>setTimeout(resolve,300))
  }
  if(firebaseOnly)return backgroundOrders(false,"",undefined,false)
  return button.onclick(true)
}
// Monthly history is filled only by the explicit finance queue. All widgets
// share a single yesterday refresh regardless of which months are on screen.
async function syncFinance(orders,started,yesterday,needed,finance,week){
  // Let the current history step finish first. The queue checks syncing
  // before beginning the next step, so the widget cannot be starved.
  while(historyQueue.running('money')||historyQueue.running('finance')||byId('analytics-refresh')?.disabled){
    if(Date.now()-started>150000){
      if(keys.wbToken)widgetResult(finance?'wb-money':'wb-buyouts',Error('busy'))
      if(keys.ozonKey)widgetResult('ozon-money',Error('busy'))
      return
    }
    await new Promise(resolve=>setTimeout(resolve,300))
  }
  const loads=[]
  if(finance&&keys.wbToken&&needed('wb-money'))loads.push(
    run('money',{source:'wb',from:yesterday,to:yesterday},AbortSignal.timeout(155000))
      .then(()=>widgetResult('wb-money'),e=>widgetResult('wb-money',e)))
  if(keys.ozonKey)loads.push((async()=>{
    const signal=AbortSignal.timeout(155000),types={}
    const today=shiftDay(yesterday,1)
    const dates=week&&!firebaseOnly?buyoutHistory(db,keys,today).visible.slice(0,-2)
      .filter(d=>d.ozon==null).map(d=>d.day).reverse():[]
    if(needed('ozon-money'))dates.unshift(yesterday)
    if((week||buyoutCheck)&&needed('ozon-today'))dates.unshift(today)
    if(firebaseOnly){
      try{
        const remote=await readLive(keys)
        const part=remote?.parts?.ozonDays
        const rows=(part?.rows??[]).filter(d=>d.date>=shiftDay(today,-6)&&d.date<=today&&d.date>=part.from&&d.date<=part.to)
        if(dayKey(new Date())!==today)throw Error('busy')
        if(!commitOzonDays(rows))throw Error('storage')
        if(week)widgetResult('ozon-week',new Set(rows.map(d=>d.date)).size===7?null:Error('empty'))
        await repairReturns(db,keys,today,commitOzonDays,signal)
      }catch(error){widgetResult('ozon-week',error)}
    }else if(week&&!dates.some(d=>d<yesterday))widgetResult('ozon-week')
    for(const date of dates){
      if(week&&dayKey(new Date())!==today){widgetResult('ozon-today',Error('busy'));return}
      const id=date===today?'ozon-today':date===yesterday?'ozon-money':'ozon-week'
      try{
        await run('money',{source:'ozon',from:date,to:date,types,remoteOnly:firebaseOnly},signal)
        buyoutCheck?.ozon(date)
        widgetResult(id)
      }catch(error){
        widgetResult(id,error)
        // Today can be unavailable even when all prior dates are ready.
        if(date!==today||signal.aborted||[401,403,429].includes(error.status))return
      }
    }
  })())
  if(keys.wbToken)loads.push(orders.catch(()=>{}).then(async()=>{
    const recent=db.wbBuyouts?.days?.find(d=>d.day===yesterday)
    const preview=db.wbBuyouts?.preview
    const covered=buyoutCheck?buyoutCheck.hasWB():!week||(preview?.day===salesTo&&Date.parse(preview.updatedAt)>started-61000&&
      Array.from({length:6},(_,i)=>shiftDay(yesterday,-i))
        .every(date=>db.wbBuyouts?.days?.some(d=>d.day===date&&Array.isArray(d.items))))
    if(syncScope!=='live'&&covered&&Date.parse(recent?.updatedAt)>started-61000&&Array.isArray(recent.items)){
      widgetResult('wb-buyouts')
      return
    }
    try{
      const filter={dateFrom:salesFrom,flag:0}
      const rows=await orderRequest('wbReportSales',keys,filter,firebaseOnly?rejectDirect:undefined)
      if(!Array.isArray(rows)||rows.length>=80000)throw Error('empty')
      window.recordSales(rows,filter)
    }catch(error){widgetResult('wb-buyouts',error)}
  }))
  await Promise.all(loads)
}
// A manual request is scoped even when the app is visible. Never click the
// general sales form for a single widget. The scheduler retains its own cycle.
// The launcher needs the live week, never the monthly return search.
// Merge after the last await so a concurrent history write cannot be lost.
function buyoutIds(){
  return [keys.wbToken&&'wb-buyouts',...(keys.ozonKey?['ozon-money','ozon-today','ozon-week']:[])].filter(Boolean)
}
async function loadWidgetWeek(current){
  const today=dayKey(new Date()),from=shiftDay(today,-6),ids=buyoutIds()
  const account=Android.liveKey?.()
  try{
    if(!account)throw Error('missing')
    const remote=await readLive(keys,true)
    if(!current())return
    if(!remote||remote.offline)throw Error('offline')
    let sales
    if(keys.wbToken){
      const scoped=orderScope(keys,{read:()=>remote})
      try{sales=await readLiveWB('wbReportSales',scoped,{dateFrom:from,flag:0})}catch{}
    }
    if(!current()||peekLive()!==remote)return
    if(dayKey(new Date())!==today)throw Error('busy')
    const changes={}
    if(keys.wbToken){
      const report=sales&&sales.length<80000&&wbBuyouts(sales,today,from,db.wbBuyouts)
      const old=db.wbBuyouts?.preview
      const lost=report&&old?.day===today&&old.items?.length&&!report.preview?.items?.length
      if(report){
        if(lost)report.preview=old
        changes.wbBuyouts=report
      }
      widgetResult('wb-buyouts',lost?Error('retained'):report?null:Error('empty'))
    }
    if(keys.ozonKey){
      const part=remote.parts.ozonDays
      const rows=(part?.rows??[]).filter(d=>d?.date>=from&&d.date<=today&&d.date>=part.from&&d.date<=part.to&&
        Array.isArray(d.buyouts)&&Array.isArray(d.refunds)&&Number.isFinite(Date.parse(d.updatedAt)))
      const saved=db.ozonAnalytics?.accounts?.find(a=>a.clientId===keys.ozonClient)?.days
      const old=saved?.find(d=>d.date===today)
      const day=rows.find(d=>d.date===today)
      const lost=day&&(old?.buyouts?.length||old?.refunds?.length)&&!day.buyouts.length&&!day.refunds.length
      const next=mergeOzonDays(rows)
      if(next)changes.ozonAnalytics=next
      const dates=new Set(rows.map(d=>d.date))
      widgetResult('ozon-week',dates.size===7?null:Error('empty'))
      widgetResult('ozon-money',dates.has(financeDay(today))?null:Error('empty'))
      widgetResult('ozon-today',lost?Error('retained'):day?null:Error('empty'))
    }
    if(Object.keys(changes).length){
      if(!Android.save(JSON.stringify({...db,...changes})))throw Error('storage')
      Object.assign(db,changes)
    }
  }catch(error){
    if(current())for(const id of ids)widgetResult(id,error)
  }
}

// Live reads bypass the report queue and the completed cache. Concurrent
// consumers share the Firebase GET. A newer push owns all subsequent writes.
let pushWeek
const pendingTaps=new Set()
function publishWidgets(){
  const data=snapshot(db,keys)
  markLiveWidgets(data,keys,peekLive(),Date.now(),db)
  Android.snapshot(JSON.stringify(data))
}
function beginPushWeek(token){
  if(!token&&pushWeek?.pending&&!pushWeek.done)return pushWeek.pending
  const started=Date.now(),account=Android.liveKey?.(),ids=widgetOrderIds('live')
  const task={}
  pushWeek=task
  resetLive()
  window.dispatchEvent(new Event('workshop-live-refresh'))
  for(const wake of pendingTaps)wake()
  const current=()=>pushWeek===task&&account===Android.liveKey?.()
  const signal=AbortSignal.timeout(17000)
  const week=loadWidgetWeek(current)
  const orders=backgroundOrders(false,'live',ids,true,{current,signal}).catch(error=>{
    if(current())for(const id of ids)widgetResult(id,error)
  })
  task.pending=Promise.allSettled([week,orders]).then(()=>{
    if(!current())return
    publishWidgets()
    if(!Android.inBackground?.())purchases?.draw()
  })
  return task.pending.finally(()=>{
    task.done=true
    Android.finished(started,current()?widgetRetrySeconds([...ids,...buyoutIds()]):0,token||'live')
  })
}
async function manualWidget(scope,token){
  const week=scope==='buyouts'
  const started=Date.now(),ids=week?buyoutIds():widgetOrderIds(scope),account=Android.liveKey?.()
  const signal=AbortSignal.timeout(17000)
  const timeout=new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
  const origin=pushWeek
  let owner=origin
  const current=()=>!signal.aborted&&pushWeek===origin&&account===Android.liveKey?.()
  try{
    if(!account)throw Error('missing')
    let job=owner&&!owner.done?owner.pending:week?loadWidgetWeek(current):
      backgroundOrders(false,scope,ids,true,{current,signal})
    for(;;){
      let wake
      const superseded=new Promise(resolve=>{wake=resolve})
      pendingTaps.add(wake)
      try{await Promise.race([job,superseded,timeout])}
      finally{pendingTaps.delete(wake)}
      if(signal.aborted||account!==Android.liveKey?.()||pushWeek===owner)break
      owner=pushWeek
      job=owner.pending
    }
  }catch(error){
    if(current())for(const id of ids)widgetResult(id,error)
  }finally{
    // An expired latch is released by the native deadline as a timeout.
    if(signal.aborted)return
    try{
      if(current()){
        publishWidgets()
        if(week&&!Android.inBackground?.())purchases?.draw()
      }
    }finally{Android.finished(started,widgetRetrySeconds(ids),token)}
  }
}
function sync(worker=false,diagnostic=false,scope='',manual=false,token){
  if(firebaseOnly&&scope==='live')return beginPushWeek(token)
  if(firebaseOnly&&manual&&['sales','wb','ozon','today','buyouts'].includes(scope))
    return manualWidget(scope,token||(scope==='buyouts'?'manual-buyouts':'manual-orders'))
  if(scope===true)scope='finance'
  if(!scope)scope=''
  // A worker can arrive during an automatic foreground sync. A different
  // scope needs its own completion callback and its own requests.
  if(syncing)return scope!==syncScope?syncing.then(()=>sync(worker,diagnostic,scope)):syncing
  const liveOnly=scope==='live'
  if(liveOnly)resetLive()
  syncScope=scope
  const started=Date.now(),today=dayKey(new Date(started))
  const background=worker&&(diagnostic||Android.inBackground?.())
  const onlyOrders=!scope&&background&&Android.ordersOnly?.()
  const yesterday=financeDay(today)
  const wantsFinance=!scope||scope==='finance'||(scope==='previous'&&today.endsWith('-01'))||
    (scope==='current'&&!today.endsWith('-01'))
  const moneyIds=[...(keys.wbToken?['wb-money','wb-buyouts']:[]),...(keys.ozonKey?['ozon-money']:[])]
  const withFinance=wantsFinance&&!onlyOrders&&Android.financeWidgets?.()&&
    (!scope||!moneyIds.every(id=>recentWidgetSource(id,started)))
  const week=liveOnly||(firebaseOnly&&!scope&&!worker)||scope==='buyouts'||(!scope&&!onlyOrders&&Android.buyoutWidgets?.())
  const epoch=(!scope||scope==='buyouts')&&Android.buyoutEpoch?.()
  buyoutCheck=epoch?buyoutCycle(db,keys,today,epoch):null
  const wantsOrders=liveOnly||!scope||['sales','wb','ozon','today','combined'].includes(scope)
  const wantsCart=!onlyOrders&&(!scope||scope==='cart'||scope==='combined')
  const wantsAds=!onlyOrders&&(!scope||scope==='ads')
  const orderIds=widgetOrderIds(scope)
  const needed=id=>liveOnly||!scope||!recentWidgetSource(id,started)
  const relevant=[...(wantsOrders?orderIds:[]),...(wantsCart?['wb-cart','ozon-cart']:[]),
    ...(wantsAds?['ads']:[]),...(withFinance?moneyIds:[]),
    ...(week?[keys.wbToken&&'wb-buyouts',keys.ozonKey&&'ozon-money',keys.ozonKey&&'ozon-today',keys.ozonKey&&'ozon-week'].filter(Boolean):[])]
  salesDay=today
  salesTo=week||buyoutCheck?today:withFinance?yesterday:''
  salesFrom=salesTo?(week?shiftDay(today,-6):yesterday)+'T00:00:00.000':''
  const combined=firebaseOnly&&scope==='combined'
  const needsOrders=id=>{
    if(combined)return true
    if(needed(id)||scope==='today')return needed(id)
    const saved=db.orderSnapshots.find(s=>s.source===id)
    return !!saved?.resumeFrom&&(scope!=='combined'||saved.from>shiftDay(today,-6))
  }
  const owner=pushWeek,account=combined&&Android.liveKey?.()
  const tap=combined?{current:()=>pushWeek===owner&&account===Android.liveKey?.(),signal:AbortSignal.timeout(17000)}:null
  const orders=!wantsOrders?Promise.resolve():scope||background?
    backgroundOrders(withFinance,scope,orderIds.filter(needsOrders),onlyOrders,tap):pollOrders()
  // The cart only needs Performance when the seller API cannot provide carts.
  let live
  const ads=()=>live??=(needed('ads')?adsToday():Promise.resolve())
  // Give order notifications the network and WebView first on scheduled runs.
  const afterOrders=load=>liveOnly?orders.then(load):background?orders.catch(()=>{}).then(load):load()
  const advertising=wantsAds?afterOrders(ads):null
  const cart=wantsCart?afterOrders(()=>syncCart(db,keys,commit,widgetResult,week=>campaignWeek(week,ads()),
    ['wb','ozon'].filter(m=>needed(m+'-cart')))):null
  const money=(withFinance||week||buyoutCheck?afterOrders(()=>syncFinance(orders,started,yesterday,needed,withFinance,week)):null)
  syncing=Promise.allSettled([orders,advertising,cart,money]).then(results=>{
    if(results[0].status==='rejected'&&(!tap||tap.current()))for(const id of orderIds)widgetResult(id,results[0].reason)
    if(results[1].status==='rejected'&&results[1].reason.message!=='partial')widgetResult('ads',results[1].reason)
    refresh()
    if(buyoutCheck)alerts.buyouts(buyoutCheck.finish())
    if(!liveOnly&&(wantsOrders||buyoutCheck))return alerts.drain()
  }).finally(()=>{
    buyoutCheck=null;salesFrom=salesTo=salesDay='';syncing=null
    Android.finished(started,widgetRetrySeconds(relevant),scope)
  })
  return syncing
}
mountMarketplaceOrders({...common,root:sales})
// Keep the chart and its period controls together above the sales summaries.
const charts=sales.querySelector('.orders-chart-grid')
charts.after(byId('orders-statistics'))
purchases=buyoutChart(charts,()=>buyoutHistory(db,keys,dayKey(new Date()),90),(days,fill)=>{
  const limit=shiftDay(dayKey(new Date()),-89)
  days=days.filter(d=>d.day>=limit)
  if(!days.length)return
  const dates=days.map(d=>d.day)
  const range={from:dates[0],to:dates.at(-1),dates}
  const sources=buyoutSources(days,keys)
  const replace=!fill&&!sources.some(s=>s.missing.length)
  historyQueue.enqueue(financePlan(db,keys,range,replace,sources))
})
sales.querySelector('.table-browser').prepend(sales.querySelector('.orders-analytics'))
const rail=sales.querySelector('.table-filter-rail')
const options=document.createElement('details')
options.className='order-options'
options.innerHTML='<summary>Поиск и фильтры</summary>'
options.append(rail)
const reloadOrders=rail.querySelector('#orders-refresh')
reloadOrders.textContent='Обновить заказы'
const toolbar=document.createElement('div')
toolbar.className='mobile-toolbar'
toolbar.append(reloadOrders,options)
byId('orders-attention').before(toolbar,byId('orders-progress'))
byId('orders-from').closest('label').firstChild.textContent='Загрузить с даты'
options.querySelector('#orders-from').closest('label').parentElement.after(Object.assign(document.createElement('div'),{innerHTML:
  '<button class="queue-button" type="button" data-queue-history="sales">Догрузить заказы в фоне</button>'}))
const orderScreens=orderPages(db,sales)
function testNotice(){
  const item=db.products.find(p=>p.imageUrl)
  Android.testNotice(JSON.stringify({sku:item?.sku||'Пример',name:item?.name||'Проверка уведомлений',
    imageUrl:item?.imageUrl,photos:[item?.photos?.wb,item?.photos?.ozon].flat().filter(Boolean),quantity:1}))
}
window.mobile={invalidateLive:resetLive,costList,show,catalogue,sync,testNotice,resumeOrders,delivered:(id,ok)=>{alerts.delivered(id,ok);if(ok)orderScreens.update()},...historyQueue}
if(!Android.scopedRefresh?.()&&(!db.catalogueStamp||Date.now()-db.catalogueStamp>86400000))catalogue()
if(!Android.scopedRefresh?.()&&!Android.inBackground?.()&&(!db.history?.parts.length||db.history.paused)&&(!db.orderSnapshots.length||db.orderSnapshots.some(s=>!s.updatedAt||Date.now()-Date.parse(s.updatedAt)>900000)))sync()
else{
  refresh()
  if(firebaseOnly&&keys.ozonKey&&!Android.scopedRefresh?.()&&!Android.inBackground?.()&&
     (!db.history?.parts.length||db.history.paused))sync(false,false,'buyouts')
}
