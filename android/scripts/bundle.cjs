// Bundle the audited web reporting modules locally. No remote scripts or PWA data.
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..')
const pwa=fs.existsSync(path.resolve(root,'../daily-finance.js'))?path.dirname(root):path.resolve(root,'../wb-cost-pwa')
const esbuild=require(path.join(pwa,'node_modules/esbuild'))
const out=path.join(root,'app/src/main/assets')
function change(input,match,value) {
  const result=input.replace(match,value)
  if(result===input)throw Error('Проверьте новую версию модуля: '+match)
  return result
}
// On mobile the operation block only survives completion when a request failed.
// Preserve diagnostics per source, including failures within a successful order import.
function compactStatus(name,s){
  s=require('./wb-status.cjs')(name,s,change)
  if(name==='live-orders.js'){
    s=change(s,'orders:structuredClone(orders),next:0','orders:fillRegions(structuredClone(orders),scopes.get(keys)?.snapshot?.parts),next:0')
    s="import {fillRegions} from 'mobile-destination';\nimport {orderNotice} from 'mobile-order-times';\n"+s
    s=change(s,'return {at,notice:liveStatus(snapshot,used),', `return {at,parts:snapshot.parts,times:Object.fromEntries(used.map(k=>[k,snapshot.parts[k].at])),notice:liveStatus(snapshot,used),`)
    s=change(s,"'Сервер Mac',time&&'данные на '+time+' МСК'","orderNotice(snapshot,partNames)")
  }
  if(name==='live-sync.js'){
    // A tap bypasses the completed minute cache, but joins an in-flight GET.
    s=change(s,'function readLive(credentials){','function readLive(credentials,force=false){')
    s=change(s,'if(state.until>Date.now())','if(!force&&state.until>Date.now())')
  }
  if(name==='relay.js'){
    // Keep report times and the authenticated monthly reader inside the mobile bundle.
    s=change(s,' return entry.data',` if(name.startsWith('analytics-'))reportTimes.set(name,entry.at)
 return entry.data`)
    s+=`
const reportTimes=new Map()
export const analyticsAt=(tag,date)=>reportTimes.get('analytics-'+tag+'-'+date.slice(0,7))
export async function accrualArchive(month,signal){
 if(!mobile||!/^\\d{4}-\\d{2}$/.test(month))throw missing()
 const secret=await identity()
 const data=await getReport(secret,'orders-accrualDay-'+month)
 signal.throwIfAborted()
 if(secret!==await identity()||!data?.days)throw missing()
 return data.days
}
`
  }
  if(name==='daily-orders.js'){
    s=`import {bindDaily,newestDay,dayResult} from ${JSON.stringify(path.join(root,'web/daily-refresh.js'))}
import {readLive as readDailySnapshot} from './live-sync.js'
`+s
    s=change(s,'standalone=false,read=readDay','standalone=false,auto=false,read=readDay')
    s=change(s,'load.onclick=()=>loadDay(false)',
      'const unbind=bindDaily({root,date,market,load,reset,loadDay,today,validDay,enabled:auto})')
    s=change(s,'photos?.abort();panel.remove()','unbind();photos?.abort();panel.remove()')
    s=change(s,"message='';render()\n }\n tabs", "message='';render();root.refreshDay()\n }\n tabs")
    // Every explicit refresh bypasses the completed cache. Abort only this
    // view's old consumer; readLive still shares a concurrent GET with push.
    s=change(s,'orderScope(credentials(),{direct:bypass}),day=date.value\n  if(controller)return',
      `orderScope(credentials(),{read:k=>readDailySnapshot(k,true)}),day=date.value
  const account=Android.liveKey?.()
  controller?.abort();controller=null
  live=cache.get(day)||{}`)
    s=change(s,'live[slot]||saved||live[source]','newestDay(live[slot],saved)||live[source]')
    s=change(s,"const report=live[m]||(m==='wb'?(date===today?selected.wbBuyouts?.preview:sales.get(date)):ozon.get(date))",
      "const report=newestDay(live[m],m==='wb'?(date===today&&selected.wbBuyouts?.preview?.day===date?selected.wbBuyouts.preview:sales.get(date)):ozon.get(date))")
    s=change(s,'times.push(when(snap.updatedAt))',"if(when(snap.updatedAt))times.push(labels[source]+' '+when(snap.updatedAt))")
    s=change(s,'times.push(when(report.updatedAt))',"if(!report.archiveTimeUnknown&&when(report.updatedAt))times.push(labels[m]+' '+when(report.updatedAt))")
    s=change(s,'return {rows,routes,updatedAt:new Date(liveEvidence(keys,names).at??Date.now()).toISOString()}',
      `const evidence=liveEvidence(keys,names)
 return {rows,routes,sourceTimes:evidence.times,updatedAt:evidence.at?new Date(evidence.at).toISOString():''}`)
    s=change(s,'if(!signal.aborted)live[daySlot(kind,s)]=result',
      `if(signal.aborted)return
    const slot=daySlot(kind,s)
    if(account!==Android.liveKey?.())throw Error('Кабинет изменился')
    const stored=s==='wb'?(database.wbBuyouts?.preview?.day===day?database.wbBuyouts.preview:database.wbBuyouts?.days?.find(d=>d.day===day)):
      s==='ozon'?database.ozonAnalytics?.accounts?.find(a=>a.clientId===keys.ozonClient)?.days?.find(d=>d.date===day):
      database.orderSnapshots?.find(r=>r.source===s&&r.from<=day&&r.to>=day)
    live[slot]=dayResult(result,live[slot],stored,s,auto&&Date.parse(today())-Date.parse(day)<=6*86400000)`)
    s=change(s,'if(evidence.notice)message=',"if(auto&&!errors.length&&!evidence.at)message='Архив Firebase · время обновления неизвестно'\n  if(evidence.notice)message=")
    s=change(s,'if(evidence.at)return\n  const {rows}=dayRows(keys)','if(auto||evidence.at)return\n  const {rows}=dayRows(keys)')
    s=change(s,'  if(!items||(m===',`  if(m==='ozon'&&report?.unmatchedRefunds)missing.push('Ozon · проверьте возвраты')
  if(!items||(m===`)
    s=change(s,'rows.push({...r,m,time:r.orderedAt','rows.push({...r,source,m,time:r.orderedAt')
    s=change(s,"add(body,'small',[labels[r.source],when(r.time)].filter(Boolean).join(' · '))",
      "const meta=add(body,'small','');add(meta,'b',labels[r.source]).className='order-scheme';meta.append(' '+when(r.time))")
  }
  if(name==='marketplace-orders.js'){
    s=change(s,'<small class="stock-scheme">${orderSources[row.source]}</small>','')
    // Keep the shared formatter (unit price, currency and missing values).
    const amounts=s.match(/<td class="stock-number">\$\{row.quantity\}<\/td><td class="stock-number">([^<]+)<\/td>/)
    if(!amounts)throw Error('Проверьте цену в таблице заказов')
    s=change(s,'<th scope="row" class="stock-product-cell"><div class="table-product-with-photo">',
      '<th scope="row" class="stock-product-cell"><span class="order-topline"><span class="order-scheme">${orderSources[row.source]}</span><span>${row.quantity} шт.</span><b>'+amounts[1]+'${row.quantity>1&&row.price!==null?" / шт.":""}</b></span><small class="${locationLabel(row)?"order-destination":"order-destination-missing"}">${escape(locationLabel(row)||missingLocation(row))}</small><div class="table-product-with-photo">')
    s=change(s,/<td class="order-detail-cell">[\s\S]*?<td class="order-event-cell">[\s\S]*?<\/td>/,'')
    s=change(s,'${escape(name)}</small>','${escape(name)}</small>${row.buyoutByMarketplace?\'<small class="order-buyout">Выкуп маркетплейсом</small>\':\'\'}')
    s=change(s,/<span class="order-status-dot".*?<\/span>\$\{escape\(status\)\}<span>.*?<\/span>/,
      '<div class="order-group-label"><strong>${escape(status)}</strong><small>Заказов ${new Set(group.map(row=>row.orderId)).size} · позиций ${group.length}</small></div>')
  }
  if(name==='daily-finance.js'){
    s="import {place} from 'mobile-destination';\n"+s
    s=change(s,'entry.items.push({time:date,saleID:id,','entry.items.push({time:date,saleID:id,...(place(sale.regionName)?{destination:place(sale.regionName)}:{}),')
  }
  if(name==='daily-orders.js'){
    s="import {place,appendDestination,ledgerOrders} from 'mobile-destination';\n"+s
    // Use the same date, exception and WB deduplication rules as the desktop ledger.
    s=change(s,/\$\{mobile\?'':'(<button [^']+>Возвраты и отмены<\/button>)'\}/,'$1')
    s=change(s,'if(!mobile){\n   if(r.outcome){','if(!mobile||r.outcome){\n   if(r.outcome){')
    s=change(s,'const route=routeText(r)',"const route=mobile?'':routeText(r)")
    s=change(s,'if(mobile)card(r)',"if(mobile&&kind!=='exceptions')card(r)")
    s=change(s,"if(!mobile)for(const m of ['wb','ozon'])","if(!mobile||kind==='exceptions')for(const m of ['wb','ozon'])")
    s=change(s,'entries=wbExceptionsForDay(entries,all,date)',`entries=wbExceptionsForDay(entries,mobile?[...stored,...[...cache.values(),live].flatMap(day=>
     [...(day['wb-fbw']?.rows||[]),...(day.wbExceptions?.rows||[])])]:all,date)`)
    s=change(s,'market,live={},mobile=false){','market,live={},mobile=false,cache=new Map()){')
    s=change(s,/kind,market.value,live,mobile\)/g,'kind,market.value,live,mobile,cache)')
    s=change(s,' const missing=[],rows=[],times=[]', " const orderFor=kind==='buyouts'?ledgerOrders(db.orderSnapshots||[],cache,live):null;\n$&")
    s=change(s,/const order=item\.posting&&all\.find\([\s\S]*?\n   const total=cents/,'const order=orderFor(m,item,article)\n   const total=cents')
    s=change(s,'rows.push({...order,...item,source,m,quantity,','rows.push({...order,...item,destination:place(item.destination)||place(order?.destination),source,m,quantity,')
    s=change(s,"add(body,'b',r.title)","appendDestination(body,[r]);add(body,'b',r.title)")
  }
  if(name==='marketplace-orders.js'){
    s="import {place,locationLabel,missingLocation,carryPlace,saleRegions} from 'mobile-destination';\n"+s
    s=change(s,"...ozonPostingState(posting),quantity:", "...ozonPostingState(posting),destination:place(posting.financial_data?.cluster_to),quantity:")
    s=change(s,"...wbFbsOrderState(byId.get(String(order.id)))","destination:place(order.regionName),$&")
    s=change(s,'map.set(row.srid,{id:', 'map.set(row.srid,{destination:place(row.regionName),id:')
    s=change(s,'function normalizeWBReports(orders,sales){','$&const fromSales=saleRegions(sales);')
    s=change(s,"row.eventAt=sale.date||'';", "row.destination ||= fromSales(row);$&")
    s=change(s,'updated=withSellerPrice(updated);','updated=carryPlace(withSellerPrice(updated),old,row);')
  }
  if(name==='marketplace-orders.js'){
    s="import {orderTimes} from 'mobile-order-times';\nimport {readLive as readOrderSnapshot} from './live-sync.js';\n"+s
    s=change(s,'orderScope(getCredentials(),{direct:bypass})','orderScope(getCredentials(),{direct:bypass,read:k=>readOrderSnapshot(k,background!==true)})')
    s=change(s,"?['wbOrders','wbStatuses']:id==='wb-fbw'?['wbReportOrders','wbReportSales']", "?['wbOrders','wbStatuses','wb-fbs']:id==='wb-fbw'?['wbReportOrders','wbReportSales','wb-fbw']")
    s=change(s,/      if\(evidence\.at&&Date\.parse\(saved\?\.updatedAt\)>evidence\.at\)throw Error\(.*?;/,
      `      const clocks=orderTimes(id,saved,evidence);
      if(clocks.older){
       retained.push(orderSources[id]+' · сохранены более новые данные телефона');
       return;
      }`)
    s=change(s,'updatedAt:evidence.at?new Date(evidence.at).toISOString()', 'sourceTimes:clocks.sourceTimes,updatedAt:clocks.at?new Date(clocks.at).toISOString()')
    s=change(s,'loaded=[],messages=new Map();','loaded=[],retained=[],messages=new Map();')
    s=change(s,'[status.textContent,evidence.notice].filter(Boolean)', '[status.textContent,...retained,evidence.notice].filter(Boolean)')
    // The Android transport shares one deadline for local and server rate limits.
    s=change(s,"const lastRequest=new Map();","")
    s=change(s,/ if\(operation.startsWith\('wbReport'\)\)\{const stamp=lastRequest.*?\n/,"")
    s=change(s,"if(!response.ok)throw Error('API '+marketplace+", "if(!response.ok)throw Object.assign(Error('API '+marketplace+")
    s=change(s,"+raw.slice(0,2000));","+raw.slice(0,2000)),{status:response.status,retryAfter:response.headers.get('Retry-After')});")
    s=change(s,"if(await save()===false)throw Error('Не удалось сохранить заказы')",
      "if(await save({source:id,rows})===false)throw Error('Не удалось сохранить заказы')")
    s=change(s,'loaded.push({snapshot,refreshed});','window.widgetResult(id);$&')
    s=change(s,'const saved=database.orderSnapshots.some(old=>old.source===id);','window.widgetResult(id,error);$&')
    s=change(s,'refreshButton.disabled=false;', '$& window.widgetSettled();')
    s=change(s,'if(evidence.notice)status.textContent=', "status.dataset.feed=evidence.notice&&!evidence.bypass&&!status.textContent?'ready':'';if(evidence.notice)status.textContent=")
    s=change(s,/  const progress=\(id,message\)=>\{[\s\S]*?\n  \};/,
      "  const progress=(id,message)=>{if(!signal.aborted&&root.isConnected)status.textContent=message};")
    s=change(s,/      const dates=chartDate\(from\)[\s\S]*?      const reviewNote=/,'      const reviewNote=')
    s=change(s,/      progress\(id,orderSources\[id\]\+' · загружено '.*?;/,
      '      if(reviewNote||priceNote)messages.set(id,orderSources[id]+reviewNote+priceNote);')
    s=change(s,"progress(id,orderSources[id]+' · '+redact","messages.set(id,orderSources[id]+' · '+redact")
    s=change(s,'refreshButton.disabled=false;',String.raw`$&
   status.textContent=sources.map(id=>messages.get(id)).filter(Boolean).join('\n');`)
    s=change(s,"progress([coverage,...errors].join(' · '));","progress(errors.join(' · '));")
    s=change(s,"refresh.disabled=true;\n  progress(", "refresh.disabled=true;refreshStatus.dataset.state='loading';\n  progress(")
    s=change(s,'refreshController=undefined;', '$& delete refreshStatus.dataset.state;')
  }
  if(name==='ozon-analytics-ui.js'){
    s=change(s,'messages.push(await load(dates,credentials,signal,progress));','await load(dates,credentials,signal,progress);')
    s=change(s,/messages\.push\(signal.aborted\?.*?:platforms\[target\]/,'if(!signal.aborted)messages.push(platforms[target]')
    s=change(s,"[...messages,message].join(' ')","[...messages,message].filter(Boolean).join(' ')")
  }
  if(name==='price-profit-report.js'){
    s=change(s,/messages\.push\(.*?обновлено цен:.*?\);/,'')
    s=change(s,/if\(signal.aborted\)messages.push\('Загрузка остановлена.'\);\s*else messages.push/,'if(!signal.aborted)messages.push')
  }
  if(name==='ozon-cluster-orders.js')s=change(s,'target.textContent=`Загружены ${label}.`;',"target.textContent='';")
  if(name==='ozon-cluster-orders.js'||name==='sales-funnel.js')
    s=change(s,"signal.aborted?'Загрузка остановлена.':redact","signal.aborted?'':redact")
  if(name==='ozon-promotion-ui.js'){
    s=change(s,"message('Список запросов сохранён.');","message('');")
    s=change(s,"message('Доступ к Performance API удалён с устройства.');","message('');")
  }
  return s
}
function adapt(name,s){
  if(name==='prepared-analytics.js'){
    // Only the Android Ozon funnel accepts gaps. Widgets and cart still require
    // a complete week. Transport and integrity errors must reach the caller.
    s=change(s,'async function readDays(tag,days,get){','async function readDays(tag,days,get,missingDates){')
    s=change(s,'  requireData(value)\n  rows.push(value)',`  if(value===undefined&&missingDates)missingDates.push(date)
  else requireData(value)
  rows.push(value)`)
    s=change(s,"const dates=dateRange(b.date_from,b.date_to),days=await readDays('ozon',dates,get)",`const dates=dateRange(b.date_from,b.date_to)
 const missingDates=b.metrics.includes('ordered_units')&&b.metrics.includes('revenue')?[]:undefined
 const days=await readDays('ozon',dates,get,missingDates)
 if(missingDates?.length===dates.length)throw Error('На сервере Mac пока нет воронки Ozon за выбранные даты. Выберите другой период или проверьте состояние сервера в настройках.')`)
    s=change(s,'  const cols=b.metrics.map(m=>day.metrics.indexOf(m))',`  if(day===undefined)continue
  if(!Array.isArray(day.metrics)||!Array.isArray(day.rows))throw Error('Повреждены данные воронки Ozon.')
  const cols=b.metrics.map(m=>day.metrics.indexOf(m))`)
    s=change(s,'return {result:{data:page(data,b)}}','return {result:{data:page(data,b),...(missingDates?{missingDates}:{})}}')
  }
  if(name==='prepared-orders.js'){
    s=change(s,"return {accruals,last_id:''}", "return {accruals,last_id:'',preparedAt:doc.days[body.date].at}")
  }
  if(name==='ozon-analytics.js'){
    s=change(s,'if(!result.last_id)return summarizeAccruals(date,accruals,types);',
      `if(!result.last_id){
        const at=result.preparedAt
        if(at!=null&&(!Number.isSafeInteger(at)||at<0||at>Date.now()+300000))throw Error('Неверное время отчёта Ozon')
        return summarizeAccruals(date,accruals,types,at==null?undefined:new Date(at).toISOString())
      }`)
    s=change(s,'buyouts.push({...line,paid:revenue,','buyouts.push({...line,accrualId:id,paid:revenue,')
    s=change(s,'refunds.push({...line,quantity:', 'refunds.push({...line,accrualId:id,quantity:')
  }
  if(name==='marketplace-orders.js'){
    s=change(s,"orderId:String(posting.posting_number),sku:","orderId:String(posting.posting_number),ozonSku:String(product.sku??''),sku:")
    s=change(s,"const sales=checkedWBReport(await request('wbReportSales',filter));", `let sales=[];
    if(!period.ordersOnly){
      const salesFilter=window.financeSalesFilter(filter);
      try{sales=checkedWBReport(await request('wbReportSales',salesFilter));}
      catch(error){if(!period.salesUnavailable)throw error;period.salesUnavailable(error);}
      if(!period.ordersOnly)window.recordSales(sales,salesFilter);
    }`)
  }
  if(name==='sales-funnel.js'){
    s=change(s," const wanted=new Set(ids),rows=new Map(),dates=dateRange(filters.from,filters.to),eligibleDays=new Set(dates);",`$&
 const missingDates=new Set();`)
    s=change(s,'   data=response.result?.data;',`$&
   for(const date of response.result?.missingDates??[])if(eligibleDays.has(date))missingDates.add(date);`)
    s=change(s,' return {ids,days,columns,totals,note};',` return {ids,days,columns,totals,note,missingDates:[...missingDates]};`)
    s=change(s,'  <div class="analytics-cluster-results" role="region" aria-label="Воронка по дням"',`
  \${data.missingDates?.length?'<p role="status" class="analytics-coverage">Нет данных за '+escape(data.missingDates.map(dateLabel).join(', '))+'. Итог только по загруженным дням.</p>':''}
$&`)
    s=change(s,'signal,...(route?{pause:async()=>{}}:{}),summary:',"signal,...(route||relayEnabled()?{pause:async()=>{}}:{}),summary:")
    s=change(s,/export function openFunnelProductPicker[\s\S]*?(?=export function mountSalesFunnel)/,
      "import {openFunnelProductPicker} from 'mobile-picker'; export {openFunnelProductPicker};\n")
  }
  if(name==='ozon-cluster-orders.js'){
    s=change(s,/<label for="ozon-cluster-sku">[\s\S]*?<\/button><\/div>/,
      `<span>Товар</span><input type="hidden" name="sku" value="\${escape(filters.sku)}">
       <button type="button" class="ui-select" data-clusters-pick-sku aria-haspopup="dialog">Все товары</button>`)
    s=change(s,'function draw(){',`function draw(){
  pickSku.textContent=filters.sku||'Все товары';`)
    s=change(s,'button:pickSku,products:articleChoices','button:pickSku,allLabel:"Все товары",products:articleChoices')
  }
  if(name==='wb-analytics.js'){
    s=change(s,"throw Error('Не удалось загрузить финансовые отчёты WB.", "if(error.name==='TimeoutError')throw error;throw Error('Не удалось загрузить финансовые отчёты WB.")
  }
  if(name==='ozon-analytics-ui.js'){
    s=change(s,'Таблица начислений','Начисления по периодам')
    s=change(s,'${accrualChart(periods,market,mode)}','')
    s=change(s,'table.innerHTML=analyticsTable(periods,sum,mode,collapsed,market);','$& window.accrualCards(table,periods);')

    s=change(s,' selectMarket(market);',' root.mobileDraw=draw; selectMarket(market);')
    s=change(s,'<button type="button" data-analytics-stop','<button class="queue-button" type="button" data-queue-history="money">Догрузить в фоне</button><button type="button" data-analytics-stop')
    s=change(s,'if(controller)return;',`if(controller)return;if(window.showRunningHistory('money'))return;`)
  }
  if(name==='marketplace-orders.js'){
    s=change(s,'chartNumber(count/days)'," (count/days).toLocaleString('ru-RU',{maximumFractionDigits:2})")
    s=change(s,'<br>Включая дни без заказов','<br>${totals.wb+totals.ozon} ${orderWord(totals.wb+totals.ozon)} ÷ ${days} дн. · с нулевыми днями')
    s=change(s,'возвраты: −${stat.returns}', 'возвраты: ${stat.returns?"−"+stat.returns:"0"}')
    // Place the averages first in every render, including refreshes and scheme changes.
    s=change(s,'</p>${renderOrderAverage(rows,period)}','</p>')
    s=change(s,'<div class="orders-period-stats">','${renderOrderAverage(rows,period)}$&')
    s=change(s,/ function syncChartWindow\(\)\{[\s\S]*? function updateChartPeriods\(\)\{/, `
 function drawCharts(){
  const index=Math.round(activeStart()),max=lastStart(),visible=chartVisiblePeriods(dailyPeriods,index);
  moving.hidden=true;
  window.horizontalOrders(chart,visible,chartVisiblePeriods(movingPeriods,index),chartPeriod);
  range.hidden=!visible.length;
  range.textContent=visible.length?dailyChartHeading(visible,chartPeriod):'';
  position.max=max;position.step=1;position.value=index;
  position.parentElement.hidden=!max;
  earlier.disabled=!index;later.disabled=index===max;
 }
 function syncChartWindow(){drawCharts()}
 function updateChartPeriods(){`)
    s=change(s,/ function moveChartBy\(delta\)\{[\s\S]*? earlier\.onclick=/,' function moveChartBy(delta){setChartStart(Math.round(activeStart())+delta)}\n earlier.onclick=')
    s=change(s,/ chart\.onclick=event=>\{[\s\S]*? let chartResize;/,' let chartResize;')

    s=change(s,'function mergeOrderRows(', 'export function mergeOrderRows(')
    s=change(s,"const clickedAt=now(),to=dayKey(clickedAt)", "if(window.showRunningHistory('sales'))return;const clickedAt=now(),to=dayKey(clickedAt)")
    s=change(s,"Object.entries(orderSources).filter(([id])=>selected==='all'||selected===id)",
      "Object.entries(orderSources).filter(([id])=>(selected==='all'||selected===id)&&(id.startsWith('wb')?getCredentials().wbToken:getCredentials().ozonKey))")
    s=change(s,'const first=keys[0]??coverage?.from;', 'const first=[keys[0],coverage?.from].filter(Boolean).sort()[0];')
    s=change(s,'orderRefreshRange(saved,id,firstFrom,to,earliest){','orderRefreshRange(saved,id,firstFrom,to,earliest,manual){')
    s=change(s,"if(resume&&id==='wb-fbw'", "if(manual && validDay(firstFrom) && firstFrom>=earliest && firstFrom<saved?.from)from=firstFrom; if(resume&&id==='wb-fbw'")
    s=change(s,'...orderRefreshRange(saved,id,firstFrom,to,earliest)', '...orderRefreshRange(saved,id,firstFrom,to,earliest,background!==true && firstFrom!==root.querySelector(\'#orders-from\').defaultValue)')
    s=change(s,'loadOrderSource(id,period,requestOrderSource', "loadOrderSource(id,{...period,known:id==='wb-fbw'?new Set(saved?.rows.map(r=>r.id)):null},requestOrderSource")
    s=change(s,"rows.filter(row=>inPeriod(row.orderedAt||row.eventAt))","rows.filter(row=>inPeriod(row.orderedAt||row.eventAt)||period.known?.has(row.id))")
    s=change(s,'return ()=>refreshController?.abort();','root.mobileDraw=draw; return ()=>refreshController?.abort();')
    s=change(s,'${orderPrintActions(row.sku,product)}</span></div>','</span></div><button type="button" class="open-order" data-open-order="${escape(row.source+":"+row.orderId)}">Открыть заказ</button>')
    s=change(s,/function orderPrintActions[\s\S]*?export function renderOrderTables/,'export function renderOrderTables')
    s=change(s,/\s*\/\/ Check the local files[\s\S]*?database.orderSnapshots\?\?=/,'\n function bindOrderModels(){}\n database.orderSnapshots??=')
    s=change(s,/const productOrdersMetrics=\[[\s\S]*?\n\];/,"const productOrdersMetrics=[['revenue','missingRevenue','Сумма заказов']];")
    s=change(s,/const wbPriceNote=.*?;/,"const wbPriceNote='';")
    s=s.replace('total.missingRevenue||total.missingCost||total.missingProfit','total.missingRevenue')
      .replace(' Прибыль рассчитана при условии выкупа по параметрам карточки.','')
      .replace(' В прибыли возвраты и отмены учитываются как две доставки.','')
    s=change(s,/function renderOrderMoney[\s\S]*?function sharedOrderPeriod/, `function renderOrderMoney(m){
      if(!m)return ''
      const value=m.missingRevenue&&m.missingRevenue===m.saleLines?'Нет данных':productOrdersRubles.format(m.revenue)
      return '<dl class="orders-period-money"><div><dt>Сумма заказов</dt><dd>'+value+'</dd><small>'+(m.missingRevenue?'Без цены · '+m.missingRevenue:'')+'</small></div></dl>'
    }
    function sharedOrderPeriod`)
    s=change(s,"refreshButton.onclick=async()=>{","refreshButton.onclick=async(background=false)=>{")
    s=change(s,"const selection=$('#orders-source').value;","const selection=background===true?'all':$('#orders-source').value;")
    s=change(s,"const sources=selection==='all'?Object.keys(orderSources):[selection];",
      "const sources=(selection==='all'?Object.keys(orderSources):[selection]).filter(s=>s.startsWith('wb')?getCredentials().wbToken:getCredentials().ozonKey); if(!sources.length){status.textContent='Подключите площадку в настройках';return}")
    s=s.replace('if(!requester&&!signal.aborted','if(background!==true&&!requester&&!signal.aborted')
    s=change(s,'const refreshButton=',"root.mobileDraw=draw; const refreshButton=")
  }
  if(name==='price-profit-report.js'){
    s=change(s,/function marketCell[\s\S]*?export function mountPriceProfitReport/, `function marketCell(market,scheme,{price,note}){
      return '<td class="price-profit-market" data-label="'+market.name+' · '+scheme+'"><small>'+market.priceLabel+'</small><strong>'+shown(price,money)+'</strong><small>'+escape(note)+'</small></td>'
    }
    export function mountPriceProfitReport`)
    s=s.replace(/<p class="analytics-coverage">Прибыль.*?<\/p>/,'').replace('Добавьте товары с артикулами в «Себестоимость».','Обновите список товаров в настройках.')
      .replace('const figures=unique?calculateProfit(product,inputs):[{},{}];','const figures=[{},{}];')
  }
  if(name==='ozon-performance.js'){
    s=change(s,'allowArchiveFallback=true','onlyCampaigns,allowArchiveFallback=true')
    s=change(s,'const candidates=clickCampaigns.filter(c=>{','const candidates=clickCampaigns.filter(c=>{if(onlyCampaigns&&!onlyCampaigns.includes(String(c.id)))return false;')

    s=change(s,/async function checkPerformanceConnection[\s\S]*?function transientFailure/, "async function checkPerformanceConnection(){return null}\nfunction transientFailure")
    s=change(s,/export function performanceCredentials[\s\S]*?const performanceStages=/,`export function performanceCredentials(){return window.mobileAds}
    export function savePerformanceCredentials(){throw Error("Используйте настройки Android")}
    const performanceStages=`)
    s=change(s,/function sendPerformanceRequest[\s\S]*?async function checkPerformanceConnection/,`function sendPerformanceRequest(win,op,body,token,signal){return window.adsRequest(op,body,signal)}
    async function checkPerformanceConnection`)
    s=change(s,'Расширение не получило ответ Ozon. Проверьте подключение и доступ расширения к api-performance.ozon.ru.','Ozon Performance не ответил. Проверьте подключение к сети.')
  }
  if(name==='ozon-promotion-ui.js'){
    s=change(s,'const chartMarkup=cartChartMarkup(days,summary);',
      `const chartStart=shiftDay(filters.to,-13)
       const chartRows=groups.flatMap(group=>group.rows.filter(row=>row.day>=chartStart&&row.day<=filters.to))
       const chartMarkup=window.promotionCart(filters.to,promotionSummaryDays(chartRows));`)
    s=change(s,'const campaigns=[...visibleCampaigns].sort().map(id=>[id,campaignName(id)]);',
      `const counts=new Map()
       for(const id of visibleCampaigns)counts.set(campaignName(id),(counts.get(campaignName(id))||0)+1)
       const campaigns=[...visibleCampaigns].sort().map(id=>[id,counts.get(campaignName(id))>1?campaignOptions.get(id):campaignName(id)]);`)
    s=change(s,/dailyResults\.innerHTML=(dailyMarkup\(productGroups,.*?\));/,'window.promotionCards(dailyResults,$1);')
    // The desktop report builds three large tables. WebView only needs one.
    // Keep all three tabpanel IDs for aria-controls, rendering on selection.
    s=change(s,/^  (summary|campaigns|products):(.+?)(,?)$/gm,
      (line,id,body,end)=>/Markup\(/.test(body)?`  ${id}:view==='${id}'?${body}:''${end}`:line)
    s=change(s,'const productGroups=detailGroups.map(', "const productGroups=dailyView!=='products'?[]:detailGroups.map(")
    s=change(s,'const diagnostics=skuDetails(', "const diagnostics=dailyView!=='products'?'':skuDetails(")
    s=change(s,'  restoreDailyScroll();\n }\n dailyTabs.forEach','  draw();\n }\n dailyTabs.forEach')
    // Lock the form immediately without replacing cards or computing any totals.
    s=change(s,'function draw(){\n  rememberDailyScroll();',`function draw(controlsOnly=false){
  if(!controlsOnly)rememberDailyScroll();`)
    s=change(s,'   const available=state.dailyCampaigns',`   if(controlsOnly){
    archiveButton.disabled=campaignButton.disabled=true;
    for(const button of dailyResults.querySelectorAll('[data-refresh-performance-day],[data-promotion-note]'))button.disabled=true;
    return;
   }
   const available=state.dailyCampaigns`)
    // Allow a paint even on a cache hit. The timer also covers a hidden WebView.
    s=change(s,'return await Promise.race([read(startStage),cancelled]);',`await Promise.race([new Promise(resolve=>{
    const timer=setTimeout(resolve,80);
    requestAnimationFrame(()=>{clearTimeout(timer);setTimeout(resolve,0);});
   }),cancelled]);
   signal.throwIfAborted();
   return await Promise.race([read(startStage),cancelled]);`)
    s=change(s,'function message(text){status.textContent=text;', 'function message(text){delete status.dataset.state;status.textContent=text;')
    s=change(s,'const run=async(text,task)=>{', "const run=async(text,task,refreshDay=null)=>{")
    s=change(s,'message(text);draw();',`message(text);
  window.reportFeedback(dailyResults,status,refreshDay??'', 'loading');
  draw(true);`)
    s=change(s,'catch(error){if(!disposed)message(redact(error.message,credentials));}',`catch(error){if(!disposed){
      const reason=signal.reason??error;
      const timedOut=reason?.name==='TimeoutError'||reason?.code==='PERFORMANCE_TIMEOUT'||
        /timeout|timed out|не ответил/i.test(reason?.message??'');
      message(timedOut?'Firebase не ответил вовремя. Сохранённые данные не изменились. Повторите позже.':redact(error.message,credentials));
      window.reportFeedback(dailyResults,status,refreshDay??'',signal.aborted&&signal.reason?.name==='AbortError'?'stopped':'error',status.textContent);
    }}`)
    s=change(s,"if(data)state.queries={key,data};\n  message('');",`if(data)state.queries={key,data};
  message(data?'':'Ozon не предоставил данные по запросам.');
  window.reportFeedback(dailyResults,status,'',data?'success':'empty');`)
    s=change(s,"  }).finally(()=>{\n   if(incremental&&loadSignal",`   window.reportFeedback(dailyResults,status,day,
     !reports.size?'empty':problem?'partial':'success',
     !reports.size?'Ozon не вернул статистику за этот период':problem?'Получены не все кампании':'');
  },day).finally(()=>{
   if(incremental&&loadSignal`)
    s=change(s,'await fetchPerformance({day});','await window.refreshCard(refresh,()=>fetchPerformance({day}));')

    s=change(s,'<button type="button" data-refresh-performance-last','<button type="button" class="queue-button" data-queue-history="ads">Догрузить в фоне</button><button type="button" data-refresh-performance-last')
    s=change(s,'if(syncDailyToday())draw();',`if(window.showRunningHistory('ads'))return;if(syncDailyToday())draw();`)
    // Navigation must be local. Explicit refreshes keep the same Firebase
    // reader as history and widgets, but have their own stoppable UI deadline.
    s=change(s,/ function maybeLoadActive\(\)\{[\s\S]*?\n function refreshOnNewDay\(\)\{/,
      ' root.mobileDraw=draw;\n function refreshOnNewDay(){')
    s=change(s,/ function maybeLoadQueries\(\)\{[\s\S]*?\n loadButton.onclick=fetchQueries;/,' loadButton.onclick=fetchQueries;')
    s=change(s,/^ +(?:maybeLoadActive\(\)|queueMicrotask\(maybeLoadActive\));$/gm,'')
    s=change(s,/  if\(throughToday&&performanceAccess\.id.*?newDay:true\}\);/,'')
    s=change(s,'data-load-performance>Загрузить из Ozon','data-load-performance>Обновить из Firebase')
    s=change(s,'Загружаю кампании из Ozon…','Читаю кампании Ozon из Firebase…')
    s=change(s,'Загружаю статистику Ozon','Читаю статистику Ozon из Firebase')
    s=change(s,'Загружаю поисковые запросы Ozon…','Читаю поисковые запросы Ozon из Firebase…')
    s=change(s,"'Получаю статистику':'Запрашиваю архив'} Ozon за","'Статистика':'Архив'} Ozon из Firebase за")
    s=change(s,'const performanceStageSeconds=60;', 'const performanceStageSeconds=15;')
    s=change(s,"const key=currentKey(),article=product().sku.trim();",
      "return downloadPerformance(pending,async()=>{const key=currentKey(),article=product().sku.trim();")
    s=change(s,"data?'success':'empty');","data?'success':'empty');\n  });")


    s=change(s,"Укажите артикул хотя бы для одного товара в «Себестоимости».","Обновите каталог товаров в настройках.")
    s=change(s,"async function saveRecords(updates,history=getPromotion().campaignHistory)", "async function saveRecords(updates,history=getPromotion().campaignHistory,fresh)")
    s=change(s,"...(history?{campaignHistory:history}:{})})===false","...(history?{campaignHistory:history}:{})},fresh)===false")
    s=change(s,"await saveRecords(updates,history)", "await saveRecords(updates,history,report.rows.some(r=>r.day===dayKey(now()))?{partial:!!(report.limited||report.lookup.unavailable.length)}:null)")
    s=change(s,/    <p>Установите <a[\s\S]*?<form data-performance-credentials>/,'    <p>Добавьте ключи в настройках приложения.</p><form data-performance-credentials hidden>')
    s=change(s,"message('Укажите доступ к Ozon Performance API.');","message('Укажите доступ к Ozon Performance API.');window.reportFeedback(dailyResults,status,day,'error',status.textContent);")
    s=change(s,'function mergeDailyReport(','export function mergeDailyReport(')

  }
  if(name==='marketplace-metrics.js'){
    s=change(s,/export function bindTablePhotos[\s\S]*?export async function enrichRowPhotos/,`export function bindTablePhotos(root,database){window.hydrate(root)}
    export async function enrichRowPhotos`)
  }
  return compactStatus(name,s).replaceAll('Цены и прибыль','Цены').replaceAll('из «Себестоимости»','из каталога')
}
async function run(){
 fs.mkdirSync(out,{recursive:true})
 await esbuild.build({entryPoints:[path.join(root,'web/main.js')],bundle:true,format:'iife',target:'chrome105',charset:'utf8',
   legalComments:'inline',outfile:path.join(out,'reports.js'),plugins:[{name:'android',setup(build){
    build.onResolve({filter:/^mobile-destination$/},()=>({path:path.join(root,'web/destination.js')}))
    build.onResolve({filter:/^mobile-order-times$/},()=>({path:path.join(root,'web/order-times.js')}))
    build.onResolve({filter:/^mobile-picker$/},()=>({path:path.join(root,'web/product-picker.js')}))
    build.onResolve({filter:/^pwa\//},args=>({path:path.join(pwa,args.path.substring(4))}))
    build.onResolve({filter:/\.js\?v=/},args=>({path:path.resolve(args.resolveDir,args.path.split('?')[0])}))
    build.onLoad({filter:/\.js$/},args=>path.dirname(args.path)===pwa?{contents:adapt(path.basename(args.path),fs.readFileSync(args.path,'utf8')),loader:'js'}:undefined)
   }}]})
 fs.copyFileSync(path.join(root,'web/index.html'),path.join(out,'index.html'))
 fs.writeFileSync(path.join(out,'reports.css'),fs.readFileSync(path.join(pwa,'style.css'),'utf8')+'\n'+fs.readFileSync(path.join(root,'web/mobile.css'),'utf8'))
}
run().catch(e=>{console.error(e);process.exitCode=1})
