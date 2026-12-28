import {orderScope,applyLivePhotos,liveEvidence,readLiveOzonDay} from './live-orders.js?v=0.2.587'
import {priceList,financeReports,closedOzonDay,collectBuyouts} from './daily-finance.js?v=0.2.595'
import {dayKey,validDay,parseAccrualTypes,fetchAccrualDay} from './ozon-analytics.js?v=0.2.542'
import {wbSellerId} from './wb-analytics.js?v=0.2.535'
import {matchingOrder,routeText,wbRoutes,ownedSnapshots,orderOwner} from './order-route.js?v=0.2.595'
import {tableProductPhoto,bindTablePhotos,enrichRowPhotos,mainPhoto,productMainPhoto} from './marketplace-metrics.js?v=0.2.392'
import {orderRequest,loadOrderSource,orderPeriod,orderSources,normalizeWBReports} from './marketplace-orders.js?v=0.2.595'
import {marketRequest} from './marketplace-api.js?v=0.2.553'
import {skuCopyButton} from './sku-copy.js?v=0.2.392'

const stamp=value=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(value)?value:value+'+03:00')
const dateOf=value=>Number.isFinite(stamp(value))?dayKey(new Date(stamp(value))):''
const when=value=>dateOf(value)?new Date(stamp(value)).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}):''
const money=(n,c='RUB')=>Number.isFinite(n)?n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' '+(c==='RUB'?'₽':c):'Цена не указана'
const labels={wb:'WB',ozon:'Ozon',...orderSources}
const cents=n=>Number.isFinite(n)?n/100:null
const sum=row=>Number.isFinite(row.price)?Math.round(row.price*row.quantity*100)/100:null

export function wbDay(rows,date){
 if(!Array.isArray(rows))throw Error('WB')
 const report=collectBuyouts(rows,date,[date])
 if(!report)throw Error('WB')
 return report.days[0]
}

// Legacy snapshots do not identify their owner. Stop trusting them after
// switching credentials, including when resolving photos in the shared loader.
function scopedDatabase(db,keys,changed=new Set()){
 const allowed=s=>s.owner?s.owner===orderOwner(s.source,keys):
  (!changed.size||s.source&&!changed.has(s.source.split('-')[0]))
 return {...db,orderSnapshots:ownedSnapshots(db,keys).filter(allowed),
  stockSnapshots:(db.stockSnapshots||[]).filter(allowed)}
}

export function dailyRows(db,keys,date,today,kind,market,live={},mobile=false){
 if(!mobile)db=scopedDatabase(db,keys,live.changedMarkets)
 const {lookup}=priceList(db)
 const stored=(db.orderSnapshots||[]).flatMap(s=>s.rows)
 // The daily screen keeps manually loaded days in memory, separate from the
 // saved order list. A posting can have been ordered before the buyout date.
 const recent=mobile?[]:[live,...(live.history||[])].flatMap(day=>Object.keys(orderSources).flatMap(source=>
  (day[source]?.rows||[]).filter(r=>r.source===source).map(r=>source==='wb-fbs'?{...r,...day['wb-fbw']?.routes?.(r)}:r)))
 const all=mobile?stored:[...recent,...stored]
 const sources=Object.keys(kind==='orders'?orderSources:{wb:1,ozon:1}).filter(s=>market==='all'||s.startsWith(market))
 const missing=[],rows=[],times=[]
 const selected=mobile?db:{...db,wbBuyouts:db.wbBuyouts?.[wbSellerId(keys.wbToken)]}
 const {sales,ozon}=financeReports(selected,keys,today)
 for(const source of sources){
  const m=source.split('-')[0]
  if(kind==='orders'){
   const snap=live[source]||db.orderSnapshots?.find(s=>s.source===source&&s.from<=date&&s.to>=date)
   if(!snap){missing.push(labels[source]);continue}
   times.push(when(snap.updatedAt))
   for(const r of snap.rows)if(dateOf(r.orderedAt)===date)rows.push({...r,m,time:r.orderedAt,total:sum(r),
    ...(!mobile&&source==='wb-fbs'&&live['wb-fbw']?.routes?.(r))})
   continue
  }
  const report=live[m]||(m==='wb'?(date===today?selected.wbBuyouts?.preview:sales.get(date)):ozon.get(date))
  const items=m==='wb'?report?.items:report?.buyouts
  if(!items||(m==='wb'?report.day!==date:report.needsRefunds||date!==today&&!closedOzonDay(report,date)))missing.push(labels[m])
  if(!items||m==='wb'&&report.day!==date)continue
  times.push(when(report.updatedAt))
  for(const item of items){
   const article=item.article||(m==='ozon'&&lookup.get(String(item.sku)))
   const quantity=Number.isSafeInteger(item.quantity)&&item.quantity>0?item.quantity:null
   if(!mobile){
    append(matchingOrder(all,m,item,article),cents(item.paid))
    continue
   }
   // The Android build replaces this lookup with its account-scoped ledger.
   const order=item.posting&&all.find(r=>r.source.startsWith(m+'-')&&(r.orderId===item.posting||m==='wb'&&r.wbRid===item.posting)&&
    (r.sku===article||m==='ozon'&&item.sku&&String(r.ozonSku)===String(item.sku)))
   const total=cents(item.paid)
   append(order,total)
   function append(order,total){
    const source=order?.source||(m==='wb'&&item.warehouseType?(/продавца/i.test(item.warehouseType)?'wb-fbs':'wb-fbw'):m)
    rows.push({...order,...item,source,m,quantity,sku:article||order?.sku||String(item.sku||''),marketSku:item.sku,
     name:order?.name||item.name,orderId:order?.orderId||item.posting,status:'Выкуплен',substatus:'',eventAt:'',
     currency:'RUB',total,price:total==null||!quantity?null:total/quantity,sellerPrice:quantity&&item.sellerAmount>0?cents(item.sellerAmount)/quantity:null,
     orderPrice:order?.price,orderCurrency:order?.currency})
   }
  }
 }
 for(const r of rows){
  const p=db.products?.find(p=>r.sku&&p.sku===r.sku)
  r.product=p
  r.title=p?.name||r.name||r.sku||'Без названия'
  r.imageUrl=r.imageUrl||p?.imageUrl||all.find(a=>a.sku===r.sku&&a.imageUrl)?.imageUrl
  if(!mobile)r.imageUrl=mainPhoto(r.imageUrl)||mainPhoto(p?.marketplaceImageUrl)||productMainPhoto(p,r.m)||
    mainPhoto(db.stockSnapshots?.flatMap(s=>s.rows??[]).find(a=>a.sku===r.sku&&a.imageUrl)?.imageUrl)
 }
 return {rows:rows.sort((a,b)=>(stamp(b.time)||0)-(stamp(a.time)||0)),missing,times:[...new Set(times.filter(Boolean))]}
}

async function readDay(source,date,db,keys,signal){
 const call=(op,body)=>{signal.throwIfAborted();return marketRequest('ozon',op,keys,body)}
 const request=(op,body)=>{signal.throwIfAborted();return orderRequest(op,keys,body)}
 if(source==='wb')return wbDay(await request('wbReportSales',{dateFrom:date,flag:1}),date)
 if(source==='ozon'){
  const day=await readLiveOzonDay(keys,date)??await fetchAccrualDay(date,call,parseAccrualTypes(await call('accrualTypes',{})),{signal})
  const days=db.ozonAnalytics?.accounts?.find(a=>a.clientId===keys.ozonClient)?.days||[]
  const accounts=[{clientId:keys.ozonClient,days:[...days.filter(d=>d.date!==date),day]}]
  return financeReports({ozonAnalytics:{accounts}},keys,dayKey(new Date())).ozon.get(date)
 }
 const period=orderPeriod(date,date)
 period.credentials=keys
 let rows,routes
 if(source==='wb-fbw'){
  const raw=await request('wbReportOrders',{dateFrom:date,flag:1})
  if(!Array.isArray(raw))throw Error('WB')
  rows=normalizeWBReports(raw,[])
  routes=wbRoutes(raw)
  applyLivePhotos(keys,source,rows)
 }else rows=await loadOrderSource(source,period,request)
 const names=source==='wb-fbs'?['wbOrders','wbStatuses']:source==='wb-fbw'?['wbReportOrders']:[source]
 return {rows,routes,updatedAt:new Date(liveEvidence(keys,names).at??Date.now()).toISOString()}
}

export function mountDailyOrders({root,database,getCredentials,mobile=false,standalone=false,read=readDay}){
 const doc=root.ownerDocument
 const panel=doc.createElement(standalone?'section':'details')
 panel.className='day-ledger'
 panel.innerHTML=`<summary>Заказы и выкупы за день</summary>
 <div class="day-body">
 <div class="day-switch"><button type="button" aria-pressed="true">Заказы</button><button type="button" aria-pressed="false">Выкупы</button></div>
 <div class="day-fields"><div class="day-date">Дата · МСК<span class="day-step"><button type="button" aria-label="Предыдущий день">‹</button><input type="date" aria-label="Дата по Москве"><button type="button" aria-label="Следующий день">›</button></span></div><label>Площадка<select class="ui-select"><option value="all">Все площадки</option><option value="wb">WB</option><option value="ozon">Ozon</option></select></label>
 <label>Поиск<input type="search" placeholder="Товар, артикул, номер"></label></div>
 <button type="button" class="day-load">Обновить день</button>
 <div role="status"></div><strong class="day-total"></strong><div class="day-list"></div></div>`
 if(standalone)panel.querySelector('summary').remove()
 root.prepend(panel)
 const find=s=>panel.querySelector(s)
 const date=find('[type=date]'),market=find('select'),search=find('[type=search]'),load=find('.day-load'),list=find('.day-list')
 const tabs=[...panel.querySelectorAll('.day-switch button')]
 const today=()=>dayKey(new Date())
 date.max=date.value=today()
 const [prev,next]=panel.querySelectorAll('.day-step button')
 const cache=new Map()
 let kind='orders',live={},message='',controller,photos
 let owner
 const changedMarkets=new Set()
 function credentials(){
  const keys=getCredentials()
  if(!mobile&&owner&&(owner.wbToken!==keys.wbToken||owner.ozonKey!==keys.ozonKey||owner.ozonClient!==keys.ozonClient)){
   if(owner.wbToken!==keys.wbToken)changedMarkets.add('wb')
   if(owner.ozonKey!==keys.ozonKey||owner.ozonClient!==keys.ozonClient)changedMarkets.add('ozon')
   photos?.abort();controller=null;cache.clear();live={};message=''
  }
  if(!mobile)owner={wbToken:keys.wbToken,ozonKey:keys.ozonKey,ozonClient:keys.ozonClient}
  return keys
 }
 function dayRows(keys){
  if(mobile)return dailyRows(database,keys,date.value,today(),kind,market.value,live,mobile)
  const history=[...cache.values()].reverse().filter(day=>day!==live)
  return dailyRows(database,keys,date.value,today(),kind,market.value,{...live,history,changedMarkets})
 }
 function move(n){
  if(!validDay(date.value))return
  const d=new Date(date.value)
  d.setUTCDate(d.getUTCDate()+n)
  date.value=d.toISOString().slice(0,10)
  reset()
 }
 prev.onclick=()=>move(-1)
 next.onclick=()=>move(1)
 function add(parent,tag,text){
  const e=doc.createElement(tag);e.textContent=text;parent.append(e);return e
 }
 function card(r){
  const detail=add(list,'details','')
  const el=add(detail,'summary','')
  el.className='day-card'
  el.innerHTML=tableProductPhoto(r,mobile&&!r.product?.imageUrl?null:r.product,r.m)
  const body=add(el,'span','')
  add(body,'small',[labels[r.source],when(r.time)].filter(Boolean).join(' · '))
  if(!mobile){
   const route=routeText(r)
   if(route)add(body,'span',route).className='day-route'
  }
  add(body,'b',r.title)
  const sku=add(body,'span',r.sku||'Артикул не указан')
  sku.insertAdjacentHTML('beforeend',skuCopyButton(r.sku))
  add(body,'strong',!r.quantity?'Количество не указано · '+money(r.total,r.currency):r.quantity+' шт. × '+money(r.price,r.currency)+(r.quantity>1?' = '+money(r.total,r.currency):''))
  add(body,'span',[r.status,r.substatus].filter(Boolean).join(' · '))
  add(body,'small','Подробнее')
  const event=kind==='orders'?'Заказан':'Выкуплен'
  for(const [key,value] of [['Товар',r.title],['Площадка',labels[r.source]],
    [event,when(r.time)?when(r.time)+' МСК':date.value.split('-').reverse().join('.')+' · время не передано'],
    ['Количество',r.quantity?r.quantity+' шт.':'Не указано'],['Цена за штуку',money(r.price,r.currency)],
    ['Сумма',money(r.total,r.currency)],['Номер заказа / отправления',r.orderId],
    ['Дата заказа',kind!=='orders'&&when(r.orderedAt)],['Отгрузка',when(r.shipmentAt)],['Событие',when(r.eventAt)],
    ['Цена заказа',r.orderPrice!=null&&money(r.orderPrice,r.orderCurrency)],[r.calculated?'Расчётная цена продавца за шт.':'Цена продавца за шт.',r.sellerPrice!=null&&money(r.sellerPrice,r.currency)],
    ['Склад',r.warehouse],['Тип склада',r.warehouseType],['Регион',r.region],['Артикул площадки',r.marketSku||r.ozonSku],
    ['Штрихкод',r.barcode],['Выкуп',r.saleID||r.accrualId],['RID',r.wbRid],['Код статуса',kind==='orders'&&r.rawStatus]])
   if(value)add(detail,'div',key+' · '+value)

 }
 function render(){
  const status=find('[role=status]'),total=find('.day-total')
  list.replaceChildren();total.textContent=''
  next.disabled=!validDay(date.value)||date.value>=today()
  prev.disabled=!validDay(date.value)
  if(!validDay(date.value)||date.value>today()){load.disabled=true;status.textContent='Выберите дату не позднее сегодняшней';return}
  const keys=credentials()
  load.disabled=!!controller
  const {rows,missing,times}=dayRows(keys)
  const q=search.value.trim().toLowerCase()
  const shown=rows.filter(r=>[r.sku,r.title,r.orderId,r.marketSku,r.saleID,r.accrualId].join(' ').toLowerCase().includes(q))
  status.textContent=[message,missing.length?'Нет полных данных: '+missing.join(', '):'',times.length?'Обновлено (МСК): '+times.join(' · '):'',
   date.value===today()?'День ещё идёт':''].filter(Boolean).join(' · ')
  if(!shown.length){total.textContent=q?'Совпадений нет':missing.length?'Нажмите «Обновить день»':'За этот день записей нет';return}
  const amounts=new Map()
  for(const r of shown){
   if(r.total!=null)amounts.set(r.currency,(amounts.get(r.currency)||0)+Math.round(r.total*100))
   if(mobile)card(r)
  }
  if(!mobile)for(const m of ['wb','ozon']){
   const group=shown.filter(r=>r.m===m)
   if(!group.length)continue
   const head=add(list,'h3','')
   head.className='day-market'
   head.dataset.market=m
   add(head,'strong',m==='wb'?'Wildberries':'Ozon')
   const count=kind==='orders'?'Заказов '+new Set(group.map(r=>r.source+':'+r.orderId)).size+' · ':''
   add(head,'span',count+'Позиций '+group.length)
   for(const r of group)card(r)
  }
  total.textContent=[kind==='orders'?'Заказов: '+new Set(shown.map(r=>r.source+':'+r.orderId)).size:'Позиций: '+shown.length,
   shown.some(r=>!r.quantity)?'Количество указано не везде':shown.reduce((n,r)=>n+r.quantity,0)+' шт.',...[...amounts].map(([c,n])=>money(n/100,c)),shown.some(r=>r.total==null)?'Есть строки без цены':'',
   kind==='orders'&&shown.some(r=>/отмен|отказ/i.test(r.status))?'Включая отмены':''].filter(Boolean).join(' · ')
  if(mobile)doc.defaultView.hydrate?.(list)
  // A product ID selects its local attachment first. Also expose the daily
  // row URLs to the shared loader when that product has no saved attachment.
  else {
   const scoped=scopedDatabase(database,keys,changedMarkets)
   bindTablePhotos(list,{...scoped,orderSnapshots:[{rows:shown},...scoped.orderSnapshots]})
  }
 }
 function reset(){
  controller?.abort();photos?.abort();controller=null

  live=cache.get(date.value)||{}
  message='';render()
 }
 tabs.forEach((button,i)=>button.onclick=()=>{
  kind=i?'buyouts':'orders'
  tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===button)))
  reset()
 })
 date.oninput=reset;market.onchange=render;search.oninput=render
 panel.ontoggle=()=>{date.max=today();if(panel.open)render()}
 load.onclick=()=>loadDay(false)
 async function loadDay(bypass){
  const keys=orderScope(credentials(),{direct:bypass}),day=date.value
  if(controller)return
  const sources=Object.keys(kind==='orders'?orderSources:{wb:1,ozon:1}).filter(s=>(market.value==='all'||s.startsWith(market.value))&&(s.startsWith('wb')?keys.wbToken:keys.ozonKey&&keys.ozonClient))
  if(!sources.length){message='Подключите площадку в настройках API';render();return}
  photos?.abort()
  const {signal}=photos=controller=new AbortController()
  cache.set(day,live)
  if(cache.size>31)cache.delete(cache.keys().next().value)
  message='Загружаем…';render()
  const errors=[]
  await Promise.all(sources.map(async s=>{
   try{
    const result=await read(s,day,database,keys,signal)
    credentials()
    if(!signal.aborted)live[s]=result
   }catch(e){errors.push(labels[s]+(e.status===429?' (лимит запросов)':''))}
  }))
  credentials()
  if(signal.aborted){if(!controller&&panel.isConnected)render();return}
  message=errors.length?'Не обновлено: '+errors.join(', ')+'. Показаны доступные данные.':''
  const evidence=liveEvidence(keys)

  if(evidence.notice)message=[message,evidence.notice].filter(Boolean).join(' · ')
  controller=null;render()
  if(evidence.at)return
  const {rows}=dayRows(keys)
  await Promise.all(['wb','ozon'].map(async m=>{
   const need=rows.filter(r=>r.m===m&&!r.product?.imageUrl&&!r.imageUrl&&live[kind==='orders'?r.source:m])
   if(!need.length)return
   try{
    await enrichRowPhotos(m,need,[],(op,body)=>{signal.throwIfAborted();return marketRequest(m,op,keys,body)})
    credentials()
    if(signal.aborted||day!==date.value)return
    for(const r of need)if(r.imageUrl){
     const result=live[kind==='orders'?r.source:m]
     for(const item of result?.rows||result?.items||result?.buyouts||[])if((item.article||item.sku)===r.sku||(!mobile&&m==='ozon'&&!item.article&&r.marketSku&&String(item.sku)===String(r.marketSku)))item.imageUrl=r.imageUrl
    }
    if(!controller)render()
   }catch{}
  }))
 }
 if(standalone)render()
 return ()=>{photos?.abort();panel.remove()}
}
