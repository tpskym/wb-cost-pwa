import {dailyOrderCounts,chartPeriodKey} from './marketplace-orders.js?v=0.2.546'
import {buyoutHistory,buyoutSources} from './buyout-history.js?v=0.2.546'
import {accrualLoaders} from './ozon-analytics-ui.js?v=0.2.542'
import {dayKey} from './ozon-analytics.js?v=0.2.542'
import {wbSellerId} from './wb-analytics.js?v=0.2.535'
import {wbSalesLoader} from './profit-report.js?v=0.2.546'

const number=n=>n==null?'—':n.toLocaleString('ru-RU',{maximumFractionDigits:2})
const date=d=>d.split('-').reverse().join('.')
const metric=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`

export function mountBuyouts(options){
 const {root,database,getCredentials,now=()=>new Date()}=options
 const section=root.ownerDocument.createElement('section')
 section.className='orders-daily-chart sales-buyouts'
 section.setAttribute('aria-labelledby','buyout-title')
 section.innerHTML=`<div class="orders-chart-head"><div><small class="orders-chart-eyebrow">ПО ДАТЕ ВЫКУПА · ШТ.</small>
   <h3 id="buyout-title">Динамика выкупов</h3></div>
   <div class="buyout-actions"><button type="button" data-fill class="primary">Догрузить историю</button>
   <button type="button" data-refresh>Обновить неделю</button>
   <button type="button" data-cancel hidden>Остановить</button></div></div>
  <div role="status"></div><dl class="buyout-stats"></dl><p data-coverage></p>
  <div class="buyout-actions buyout-paging">
   <button type="button" data-back>← Раньше</button><strong data-range></strong>
   <button type="button" data-next>Позже →</button></div>
  <div data-rows></div><p data-note></p>`
 root.append(section)
 const find=q=>section.querySelector(q)
 const back=find('[data-back]'),next=find('[data-next]'),fill=find('[data-fill]'),refresh=find('[data-refresh]')
 const stop=find('[data-cancel]'),status=find('[role=status]')
 let offset=0,controller,loadingDay,disposed=false
 function read(){
  const keys=getCredentials()
  const db={orderSnapshots:database.orderSnapshots,ozonAnalytics:database.ozonAnalytics,
    wbBuyouts:database.wbBuyouts?.[wbSellerId(keys.wbToken)]}
  return buyoutHistory(db,{...keys,ozonClient:String(keys.ozonClient||'')},dayKey(now()))
 }
 function draw(){
  if(disposed)return
  const report=read(),{days,markets,summary:s,history,missing}=report
  const enabled=markets.length>0
  if(offset>=days.length)offset=0
  const rows=days.slice(Math.max(0,days.length-offset-7),days.length-offset).reverse()
  const dates=date(rows.at(-1).day)+' — '+date(rows[0].day)
  back.disabled=!!controller||!enabled||offset+7>=days.length
  next.disabled=!!controller||!offset
  stop.hidden=!controller
  fill.disabled=!!controller||!enabled||!missing
  fill.textContent=!enabled||s.total==null?'Загрузить историю':missing?'Догрузить историю':'История загружена'
  refresh.disabled=!!controller||!enabled||rows[0].day<history[0].day
  refresh.textContent=rows.length===7?'Обновить неделю':'Обновить дни'
  find('[data-range]').textContent=dates
  find('.buyout-stats').innerHTML=stats(s)
  find('[data-coverage]').textContent=!enabled?'Подключите WB или Ozon в разделе «API и доступы».':
    (s.first?'Всего с '+date(s.first)+' · полных дней '+s.covered+' из '+s.span+'. ':'')+
    (missing?'Догрузка с '+date(history[0].day)+' по '+date(history.at(-1).day)+' · пропущено дней полностью или частично — '+missing+'.':
    s.partial?'Есть пропуски старше 90 дней.':'Все дни загружены.')
  drawRows(find('[data-rows]'),rows,markets)
  find('[data-note]').textContent=enabled?(s.review?'Проверьте возвраты Ozon. ':'')+
    'Сегодня по Москве · предварительно. «Всего» включает все загруженные выкупы. Место и среднее за день считаются по полным датам. Прочерк означает, что данных недостаточно.':''
  return report
 }
 const progress=text=>{if(!disposed)status.textContent=text}
 const sales=wbSalesLoader({...options,draw})
 const {loadOzon}=accrualLoaders({...options,draw,commitDay:(id,day)=>{
  if(day.date===loadingDay&&loadingDay!==dayKey(now()))throw Error('Сменился день по Москве. Обновите выкупы ещё раз.')
  return options.commitDay(id,day)
 }})
 async function sync(history){
  if(controller||disposed)return
  const report=draw(),keys=getCredentials()
  const days=history?report.history:report.days.slice(Math.max(0,report.days.length-offset-7),report.days.length-offset)
   .filter(d=>d.day>=report.history[0].day)
  loadingDay=dayKey(now())
  const sources=buyoutSources(days,keys)
  const errors=[]
  controller=new AbortController()
  const {signal}=controller
  draw()
  try{
   for(const {id,missing} of sources){
    const dates=history?missing:days.map(d=>d.day)
    if(!dates.length||signal.aborted)continue
    try{
     if(id==='wb-buyouts')await sales(dates,keys,signal,progress)
     else await loadOzon(dates,keys,signal,progress)
    }catch(error){if(!signal.aborted)errors.push(error.message)}
   }
   progress(signal.aborted?'Остановлено. Загруженные дни сохранены.':errors.join(' ')||'Выкупы обновлены.')
  }finally{controller=null;draw()}
 }
 back.onclick=()=>{offset+=7;draw()}
 next.onclick=()=>{offset-=7;draw()}
 fill.onclick=()=>sync(true)
 refresh.onclick=()=>sync(false)
 stop.onclick=()=>controller?.abort()
 draw()
 return ()=>{disposed=true;controller?.abort()}
}

function stats(s){
  return metric('Сегодня',number(s.today))+
   metric('Место',s.rank==null?'—':s.rank+' / '+s.covered)+metric('В день',number(s.avg))+
   metric('Всего',number(s.total))+metric('Ср. 5 дней',number(s.rolling))
}

function drawRows(box,rows,markets,period='days'){
  const peak=Math.max(1,...rows.map(d=>(d.wb??0)+(d.ozon??0)))
  const wb=markets.includes('wb'),oz=markets.includes('ozon')
  const head='<div class="buyout-line buyout-labels"><span>Дата</span><span></span>'+
   (wb?'<span class="buyout-wb">WB</span>':'')+(oz?'<span class="buyout-oz">Ozon</span>':'')+
   '<span>Всего</span><span>Ср. 5 дн.</span></div>'
  box.className=markets.length===1?'buyout-one':''
  box.innerHTML=rows.length&&markets.length?head+rows.map(d=>`<div class="buyout-line">
    <time datetime="${d.day}">${period==='months'?d.day.slice(5,7)+'.'+d.day.slice(2,4):date(d.day).slice(0,5)}</time>
    <div class="buyout-track" aria-hidden="true"><i style="width:${(d.wb??0)*100/peak}%"></i><i style="width:${(d.ozon??0)*100/peak}%"></i></div>
    ${wb?'<span class="buyout-wb">'+number(d.wb)+'</span>':''}${oz?'<span class="buyout-oz">'+number(d.ozon)+'</span>':''}
    <strong>${number(d.total)}</strong><span>${number(d.rolling)}</span></div>`).join(''):''
}

// Keep distinct order IDs and the same common reporting period used by the
// existing order statistics. The last five calendar days can precede the page.
function orderDays({snapshots,rows,coverage}){
 const counts=dailyOrderCounts(rows,coverage)
 const from=[counts[0]?.day,coverage?.from].filter(Boolean).sort()[0]
 if(!from||!counts.length)return []
 const indexed=new Map(counts.map(d=>[d.day,d]))
 const result=[]
 for(let ms=Date.parse(from);ms<=Date.parse(counts.at(-1).day);ms+=86400000){
  const day=new Date(ms).toISOString().slice(0,10)
  const {wb,ozon}=indexed.get(day)??{wb:0,ozon:0}
  const known=market=>snapshots.some(s=>s.source.startsWith(market)&&s.from<=day&&s.to>=day)
  const d={day,wb:wb||known('wb')?wb:null,ozon:ozon||known('ozon')?ozon:null,total:wb+ozon}
  result.push(d)
  const five=result.slice(-5)
  d.rolling=five.length===5&&coverage&&five[0].day>=coverage.from&&day<=coverage.to?
    five.reduce((sum,row)=>sum+row.total,0)/5:null
 }
 return result
}

function groupOrders(days,period){
 if(period==='days')return days
 const buckets=new Map()
 for(const d of days){
  const day=chartPeriodKey(d.day,period)
  const row=buckets.get(day)??{day,wb:null,ozon:null,total:0}
  for(const key of ['wb','ozon'])if(d[key]!=null)row[key]=(row[key]??0)+d[key]
  row.total+=d.total
  row.rolling=d.rolling
  row.end=d.day
  buckets.set(day,row)
 }
 return [...buckets.values()]
}

export function orderTrend(root,now=()=>new Date()){
 let section,period='days',offset=0,days,report,previous
 const find=q=>section.querySelector(q)
 function draw(){
  const buckets=groupOrders(days,period)
  if(offset>=buckets.length)offset=0
  const rows=buckets.slice(Math.max(0,buckets.length-offset-7),buckets.length-offset).reverse()
  const {coverage,snapshots}=report
  const markets=['wb','ozon'].filter(m=>snapshots.some(s=>s.source.startsWith(m)))
  const full=days.filter(d=>coverage&&d.day>=coverage.from&&d.day<=coverage.to)
  const today=dayKey(now()),current=days.find(d=>d.day===today)
  const total=full.length?full.reduce((n,d)=>n+d.total,0):null
  const latest=days.at(-1)
  const rank=current&&coverage?.to===today?1+full.filter(d=>d.total>current.total).length:null
  find('.buyout-stats').innerHTML=stats({total,avg:full.length?total/full.length:null,rank,covered:full.length,
    today:current?.total,rolling:current?.rolling})
  for(const b of section.querySelectorAll('[data-period]'))b.setAttribute('aria-pressed',String(b.dataset.period===period))
  find('[data-range]').textContent=rows.length?date(rows.at(-1).day)+' — '+date(rows[0].end??rows[0].day):'Загрузите заказы'
  find('[data-coverage]').textContent=full.length?
    'Всего за '+date(coverage.from)+' — '+date(coverage.to)+' · '+full.length+' дн., включая дни без заказов.':
    snapshots.length?'У загруженных схем нет общих дат.':''
  find('[data-back]').disabled=offset+7>=buckets.length
  find('[data-next]').disabled=!offset
  drawRows(find('[data-rows]'),rows,markets,period)
  find('[data-note]').textContent=(latest&&latest.day>coverage?.to?'Последние даты неполные. ':'')+
    'Один заказ учитывается один раз, даже если в нём несколько товаров. '+
    (period==='days'?'Среднее за пять дней включает выбранную дату.':'Среднее за пять дней показано на конец каждого периода.')+
    (report.hasProcessingDates?' Для части данных Ozon используется начало обработки.':'')
 }
 return data=>{
  if(!section){
   const grid=root.querySelector('.orders-chart-grid'),toolbar=root.querySelector('.orders-period-toolbar')
   const other=root.ownerDocument.createElement('details')
   other.className='order-extra'
   other.innerHTML='<summary>Другие графики заказов</summary>'
   toolbar.before(other)
   other.append(toolbar,grid)
   section=root.ownerDocument.createElement('section')
   section.className='orders-daily-chart sales-buyouts order-trend'
   section.setAttribute('aria-labelledby','order-trend-title')
   section.innerHTML=`<div class="orders-chart-head"><div><small class="orders-chart-eyebrow">ПО ДАТЕ ЗАКАЗА</small>
    <h3 id="order-trend-title">Динамика заказов</h3></div>
    <div class="orders-chart-types buyout-actions" role="group" aria-label="Период заказов">
     <button type="button" data-period="days">Дни</button><button type="button" data-period="weeks">Недели</button>
     <button type="button" data-period="months">Месяцы</button></div></div>
    <dl class="buyout-stats"></dl><p data-coverage></p>
    <div class="buyout-actions buyout-paging"><button type="button" data-back>← Раньше</button>
     <strong data-range></strong><button type="button" data-next>Позже →</button></div>
    <div data-rows></div><p data-note></p>`
   other.before(section)
   section.append(other)
   find('[data-back]').onclick=()=>{offset+=7;draw()}
   find('[data-next]').onclick=()=>{offset-=7;draw()}
   for(const b of section.querySelectorAll('[data-period]'))b.onclick=()=>{period=b.dataset.period;offset=0;draw()}
  }
  const sources=data.snapshots.map(s=>s.source).sort().join(',')
  if(sources!==previous)offset=0
  previous=sources
  report=data
  days=orderDays(data)
  draw()
 }
}
