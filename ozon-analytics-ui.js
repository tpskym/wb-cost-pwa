import {readLiveOzonDay} from './live-orders.js?v=0.2.587';
import {marketRequest} from './marketplace-api.js?v=0.2.392';
import {mainPhoto} from './marketplace-metrics.js?v=0.2.392';
import {accrualBreakdownVersion,analyticsGroups,dayKey,dateRange,parseAccrualTypes,fetchAccrualDay,analyticsPeriods,aggregateDays} from './ozon-analytics.js?v=0.2.542';
import {mountOzonClusterOrders} from './ozon-cluster-orders.js?v=0.2.529';
import {loadWarehouseStocks} from './warehouse-stocks.js?v=0.2.474';
import {mountSalesFunnel} from './sales-funnel.js?v=0.2.485';
import {mountOzonPromotion} from './ozon-promotion-ui.js?v=0.2.600';
import {loadWbAccrualDays,requestWbFinanceReport,wbAccrualDays,wbEarningsDay,wbAnalyticsGroups,wbSellerId} from './wb-analytics.js?v=0.2.535';
import {mountProductOrdersReport} from './marketplace-orders.js?v=0.2.578';
import {mountPriceProfitReport} from './price-profit-report.js?v=0.2.497';

const moneyFormat=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const pointsFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const money=value=>moneyFormat.format(value/100);
const points=value=>pointsFormat.format(value/100);
const dateLabel=value=>new Date(value+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const pause=(ms,signal)=>new Promise((resolve,reject)=>{
 signal.throwIfAborted();
 const abort=()=>{clearTimeout(timer);reject(signal.reason);};
 const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
 signal.addEventListener('abort',abort,{once:true});
});
const standardRows={
 sales:['Выручка','Баллы за скидки','Программы партнёров'],
 returns:['Возврат выручки','Баллы за скидки','Программы партнёров'],
 commission:['Вознаграждение за продажу','Возврат вознаграждения']
};
const baseReports=[['accruals','Начисления WB и Ozon'],['product-orders','Заказы по товарам'],['price-profit','Цены и прибыль'],['clusters','Заказы и остатки по кластерам Ozon'],['funnel','Воронка'],['promotion','Поиск и продвижение Ozon']];

function requestClusterStocks(credentials,{signal,onProgress,queriedSkus,photos}){
 const request=async(operation,body)=>{
  signal.throwIfAborted();
  const data=await marketRequest('ozon',operation,credentials,body,(url,options)=>fetch(url,{
   ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
  }));
  if(operation==='info'){
   for(const item of data.items??data.result?.items??[]){
    if(/^\d+$/.test(item.sku)&&Number(item.sku)>0)queriedSkus.add(item.offer_id);
    const url=mainPhoto(item.primary_image)||mainPhoto(item.images);
    if(url&&item.offer_id)photos.set(item.offer_id,url);
   }
  }
  return data;
 };
 return loadWarehouseStocks('ozon-fbo',request,{onProgress,wait:ms=>pause(ms,signal)});
}

export function mountAnalyticsWorkspace({renderPromotionExport,showBonuses,root,state,database,mountDynamics,mountMonth,mountProfit,clusterPlanning=false,dayRows=false,profitForRow,calculatePriceProfit,saveOrders,savePrices,getState,commitDay,getWbState,commitWbDays,getCredentials,getProducts,getSelectedProductId,hydrateProductImages,getPromotion,savePromotion,onOpenApi}){
 const reports=baseReports.slice();
 if(mountMonth)reports.splice(1,0,['monthly','Финансовый результат за месяц']);
 if(mountProfit)reports.splice(1,0,['profit','Прибыль по дням']);
 if(mountDynamics)reports.splice(1,0,['dynamics','Заказы и выкупы']);
 root.innerHTML=`
  <nav class="analytics-report-list" aria-labelledby="analytics-reports-label">
   <h2 id="analytics-reports-label">Отчёты</h2>
   ${reports.map(([id,label])=>`<button type="button" data-analytics-report="${id}" aria-pressed="false"><span>${label}</span></button>`).join('')}
  </nav>
  <label class="analytics-report-picker">Отчёт
   <select class="ui-select" data-analytics-report-picker>${reports.map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select>
  </label>
  ${reports.map(([id])=>`<div data-analytics-report-panel="${id}" hidden></div>`).join('')}`;
 const buttons=root.querySelectorAll('[data-analytics-report]');
 const picker=root.querySelector('[data-analytics-report-picker]');
 const panels=new Map([...root.querySelectorAll('[data-analytics-report-panel]')].map(panel=>[panel.dataset.analyticsReportPanel,panel]));
 const mounted=new Map();
 const mount={
  dynamics:mountDynamics,
  monthly:root=>mountMonth({root,database,getCredentials,getState,getWbState}),
  profit:root=>mountProfit({showBonuses,root,getCredentials,getState,getWbState,commitDay,commitWbDays}),
  accruals:root=>mountAccrualAnalytics({showBonuses,root,getState,commitDay,getWbState,commitWbDays,getCredentials,onOpenApi,dayRows}),
  'product-orders':root=>mountProductOrdersReport({root,database,state:state.productOrders??={},profitForRow,save:saveOrders,getCredentials}),
  'price-profit':root=>mountPriceProfitReport({root,database,state:state.priceProfit??={},calculateProfit:calculatePriceProfit,save:savePrices,getCredentials,onOpenApi}),
  clusters:root=>mountOzonClusterOrders({root,planning:clusterPlanning,state:state.clusters??={},database,getCredentials,getProducts,onOpenApi,loadStocks:requestClusterStocks}),
  funnel:root=>mountSalesFunnel({root,state:state.funnel??={},database,getCredentials,getProducts,hydrateProductImages,onOpenApi}),
  promotion:root=>mountOzonPromotion({renderPromotionExport,root,state:state.promotion??={},getCredentials,getProducts,getSelectedProductId,
   hydrateProductImages,getPromotion,savePromotion,onOpenApi})
 };
 function show(report){
  state.report=report;
  for(const [id,panel] of panels)panel.hidden=id!==report;
  for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.analyticsReport===report));
  picker.value=report;
  const panel=panels.get(report);
  if(mounted.has(report))panel.dispatchEvent(new root.ownerDocument.defaultView.Event('workshop:report-shown'));
  else mounted.set(report,mount[report](panel));
 }
 function select(report){
  if(report===state.report)return;
  show(report);
  root.ownerDocument.defaultView?.scrollTo?.({top:0,behavior:'instant'});
 }
 for(const button of buttons)button.onclick=()=>select(button.dataset.analyticsReport);
 picker.onchange=()=>select(picker.value);
 show(panels.has(state.report)?state.report:'accruals');
 return ()=>{for(const dispose of mounted.values())dispose();};
}

function analyticsSummary({rows,total},hasDays){
 const groupTotal=(...groups)=>rows.reduce((sum,row)=>sum+(groups.includes(row.group)?row.amount:0),0);
 const turnoverRows=rows.filter(row=>row.group==='sales'||row.group==='returns');
 const turnoverPart=(...labels)=>turnoverRows.reduce((sum,row)=>sum+(labels.includes(row.label)?row.amount:0),0);
 const turnover=groupTotal('sales','returns');
 const commission=groupTotal('commission');
 const services=groupTotal('delivery','partners','promotion','other');
 const adjustments=groupTotal('adjustments');
 const unclassified=groupTotal('unclassified');
 const value=(amount,format=money)=>hasDays?format(amount):'—';
 const row=(label,amount,format)=>`<div><dt>${label}</dt><dd>${value(amount,format)}</dd></div>`;

 return `<div class="analytics-summary">
  <section class="analytics-summary-block">
   <div class="analytics-summary-heading"><h2>Продажи и возвраты</h2><strong>${value(turnover)}</strong></div>
   <dl>
    ${row('Выручка',turnoverPart('Выручка','Возврат выручки'))}
    ${row('Баллы за скидки',turnoverPart('Баллы за скидки'),points)}
    ${row('Программы партнёров',turnoverPart('Программы партнёров'))}
   </dl>
  </section>
  <section class="analytics-summary-block">
   <div class="analytics-summary-heading"><h2>Начисления</h2><strong>${value(commission+services+adjustments+unclassified)}</strong></div>
   <dl>
    ${row('Вознаграждение Ozon',commission)}
    ${row('Услуги и штрафы',services)}
    ${row('Другие начисления',adjustments)}
    ${unclassified?row('Не распределено по статьям',unclassified):''}
   </dl>
  </section>
  <div class="analytics-net"><h2>К выплате за период</h2><strong>${value(total)}</strong></div>
 </div>`;
}

const platforms={ozon:'Ozon',wb:'WB'};
const platformGroups=Object.entries(platforms);
const viewGroups={ozon:analyticsGroups,wb:wbAnalyticsGroups,all:platformGroups};
const payoutLabels={ozon:'К выплате за период',wb:'Итого WB без пополнений',all:'Общий итог без пополнений WB'};
const headings={ozon:'Начисления Ozon',wb:'Начисления WB',all:'Начисления WB и Ozon'};

function combineAccruals(ozon,wb){
 const markets={ozon,wb};
 const rows=platformGroups.flatMap(([market])=>viewGroups[market].flatMap(([group,label])=>{
  const entries=markets[market].rows.filter(row=>row.group===group);
  return entries.length?[{group:market,label,amount:entries.reduce((sum,row)=>sum+row.amount,0)}]:[];
 }));
 return {...ozon,markets,rows,loaded:ozon.loaded+wb.loaded,expected:ozon.expected+wb.expected,total:ozon.total+wb.total};
}

function payoutSummary(sum,market){
 if(market==='ozon')return analyticsSummary(sum,sum.loaded>0);
 const value=(amount,available)=>available?money(amount):'—';
 const card=(label,amount,available)=>`<section class="analytics-summary-block"><div class="analytics-summary-heading"><h2>${label}</h2><strong>${value(amount,available)}</strong></div></section>`;
 const rows=market==='all'?
  platformGroups.map(([key,name])=>card(key==='wb'?'WB · без пополнений':`${name} · к выплате`,sum.markets[key].total,sum.markets[key].loaded)).join(''):
  card('Продажи за вычетом возвратов',sum.rows.find(row=>row.group==='sales')?.amount??0,sum.loaded)+
  card('К перечислению за товар',sum.rows.filter(row=>['sales','settlement'].includes(row.group)).reduce((n,row)=>n+row.amount,0),sum.loaded);
 return `<div class="analytics-summary">${rows}<div class="analytics-net"><h2>${payoutLabels[market]}</h2><strong>${value(sum.total,sum.loaded)}</strong></div></div>`;
}

function coverageLabel(column,day=false){
 if(column.markets)return platformGroups.map(([key,label])=>{
  const {loaded,expected}=column.markets[key];
  return day?`${label} ${loaded?'✓':'—'}`:`${label} ${loaded}/${expected}`;
 }).join(' · ');
 return day?(column.loaded?'Загружен':'Не загружен'):`${column.loaded} из ${column.expected} дней`;
}

function accrualChart(periods,market,mode){
 if(!periods.some(period=>period.loaded))return '';
 const combined=market==='all';
 const series=combined?[...platformGroups,['all','Итого']]:[[market,platforms[market]]];
 const shortDate=date=>date.slice(5).split('-').reverse().join('.');
 const label=period=>mode==='months'?period.key.split('-').reverse().join('.'):
  mode==='weeks'?shortDate(period.from)+'–'+shortDate(period.to):shortDate(period.key);
 const columns=periods.map(period=>({
  period,values:series.map(([key,name])=>{
   const data=period.markets?.[key]??period;
   const partial=data.loaded>0&&data.loaded<data.expected;
   const text=data.loaded?money(data.total)+(partial?'*':''):'—';
   return {key,name,partial,text,amount:data.loaded?data.total:null};
  })
 }));
 const values=columns.flatMap(column=>column.values);
 const amounts=values.map(value=>value.amount).filter(amount=>amount!==null);
 const low=Math.min(0,...amounts),high=Math.max(0,...amounts);
 // Keep the baseline on a tick and round the scale in kopecks, even for small refunds.
 const rough=Math.max(1,(high-low)/4);
 const unit=10**Math.floor(Math.log10(rough));
 const step=unit*[1,2,2.5,5,10].find(n=>n*unit>=rough&&Number.isInteger(n*unit));
 const first=Math.floor(low/step),last=high===low?1:Math.ceil(high/step);
 const position=amount=>100*(amount/step-first)/(last-first);
 const zero=position(0);
 const ticks=Array.from({length:last-first+1},(_,i)=>(i+first)*step);
 const axis=ticks.map(value=>`<span style="bottom:${position(value)}%">${points(value)} ₽</span>`).join('');
 const grid=ticks.map(value=>`<i class="${value===0?'baseline':''}" style="bottom:${position(value)}%"></i>`).join('');
 const legend=series.map(([key,name])=>`<span class="accrual-key accrual-${key}">${name}</span>`).join('');
 let path='',connected=false;
 const items=columns.map(({period,values},i)=>{
  const total=values.at(-1);
  if(combined&&total.amount!==null)path+=`${connected?'L':'M'}${i+.5} ${100-position(total.amount)} `;
  connected=total.amount!==null;
  const marks=values.map(({key,amount,partial})=>{
   if(key==='all')return amount===null?'':`<i class="accrual-point${partial?' partial':''}" style="bottom:${position(amount)}%"></i>`;
   if(amount===null)return '<i class="accrual-bar"></i>';
   const y=position(amount);
   return `<i class="accrual-bar accrual-${key}${amount<0?' negative':''}" style="bottom:${Math.min(zero,y)}%;height:max(2px,${Math.abs(y-zero)}%)"></i>`;
  }).join('');
  const labels=values.map(({key,text,name})=>`<span class="accrual-${key}" aria-label="${name} ${text}">${text}</span>`).join('');
  const title=`${dateLabel(period.from)}${period.from===period.to?'':' — '+dateLabel(period.to)} · ${coverageLabel(period,mode==='days')}`;
  return `<li title="${esc(title)}"><div class="accrual-marks" aria-hidden="true">${marks}</div><b>${label(period)}</b>${labels}</li>`;
 }).join('');
 const periodName={days:'по дням',weeks:'по неделям',months:'по месяцам'}[mode];
 const width=Math.max(mode==='weeks'?98:78,...values.map(value=>value.text.length*8+8));
 return `<section class="accrual-chart" aria-labelledby="accrual-chart-title">
  <h2 id="accrual-chart-title">Начисления ${periodName}</h2>
  <div class="accrual-body">
   <div class="accrual-scale" aria-hidden="true"><div>${axis}</div>${legend}</div>
   <div class="accrual-scroll" tabindex="0" role="region" aria-label="График начислений в рублях">
    <div class="accrual-plot" data-min-column="${width}" style="min-width:${width*periods.length}px">
     <div class="accrual-grid" aria-hidden="true">${grid}
      ${path?`<svg viewBox="0 0 ${periods.length} 100" preserveAspectRatio="none"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>`:''}
     </div>
     <ol>${items}</ol>
    </div>
   </div>
  </div>
  ${values.some(value=>value.partial)?'<p>* Итог по загруженным данным. Часть начислений ещё не получена.</p>':''}
 </section>`;
}

const shortDate=day=>day.split('-').reverse().join('.');
const detailAmount=(group,label,amount)=>label==='Баллы за скидки'&&['sales','returns'].includes(group)?points(amount)+' б.':money(amount);
function monthBoundary(value,offset,day=1){
 const [year,m]=value.split('-').map(Number);
 return new Date(Date.UTC(year,m-1+offset,day)).toISOString().slice(0,10);
}
function monthRange(from,to){
 if(from===to)return shortDate(from);
 if(from.endsWith('-01')&&to===monthBoundary(from,1,0)){
  return new Date(from).toLocaleDateString('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
 }
 return Number(from.slice(-2))+'–'+dateLabel(to);
}

function mountMonthPicker(form,today,onChange){
 const {from,to}=form.elements;
 const max=today.slice(0,7),min='2022-01';
 form.insertAdjacentHTML('afterbegin',`<div class="accrual-month">
  <button type="button" data-prev-month aria-label="Предыдущий месяц" title="Предыдущий месяц">‹</button>
  <label>Месяц<input type="month" name="month" min="${min}" max="${max}"></label>
  <button type="button" data-next-month aria-label="Следующий месяц" title="Следующий месяц">›</button>
 </div>`);
 const month=form.elements.month,prev=form.querySelector('[data-prev-month]'),next=form.querySelector('[data-next-month]');
 const end=value=>value===max?today:monthBoundary(value,1,0);
 function sync(){
  const start=from.value.slice(0,7),finish=to.value.slice(0,7);
  month.value=start&&from.value===start+'-01'&&to.value===end(start)?start:'';
  prev.disabled=!start||start<=min;
  next.disabled=!finish||finish>=max;
 }
 function select(value){
  if(!value||value<min||value>max||!/^\d{4}-\d{2}$/.test(value)){sync();return;}
  from.value=value+'-01';
  to.value=end(value);
  onChange();
 }
 month.onchange=()=>select(month.value);
 prev.onclick=()=>select(monthBoundary(from.value,-1).slice(0,7));
 next.onclick=()=>select(monthBoundary(to.value,1).slice(0,7));
 sync();
 return {sync,fields:[month,prev,next]};
}

function showBreakdown(dialog,{source,title,period,coverage,group,entries,amount}){
 const lines=entries.map(row=>`<div><dt>${esc(row.label)}</dt><dd>${detailAmount(group,row.label,row.amount)}</dd></div>`).join('');
 dialog.innerHTML=`<p>${platforms[source]} · ${esc(period)}${coverage?' · '+coverage:''}</p><h2>${esc(title)}</h2>
  <dl>${lines}<div><dt>Итого</dt><dd>${money(amount)}</dd></div></dl>
  ${group==='other'?'<p>Сюда входят услуги и штрафы, которые не попали в отдельные категории. Начисления и списания по каждой статье суммируются с их знаком.</p>':''}
  <button type="button" autofocus>Закрыть</button>`;
 dialog.setAttribute('aria-label',title+' · '+period);
 dialog.querySelector('button').onclick=()=>dialog.close();
 dialog.showModal();
}

// Reuse the same periods as the chart. The combined view retains the source
// rows under markets, even though its top-level rows contain only group totals.
function renderDailyAccruals(table,dialog,days,months,sum,market,collapsed){
 const all=market==='all',details=[];
 const columns=[];
 const toggle=(group,title)=>`<button type="button" data-analytics-group="${group}" aria-expanded="${!collapsed.has(group)}"><span aria-hidden="true">${collapsed.has(group)?'+':'−'}</span>${esc(title)}</button>`;
 if(all)for(const [source,title] of platformGroups){
  columns.push({source,heading:toggle(source,title),kind:'source'});
 }
 for(const [source,name] of all?platformGroups:[[market,platforms[market]]]){
  if(all&&collapsed.has(source))continue;
  const rows=(sum.markets?.[source]??sum).rows;
  for(const [group,title] of viewGroups[source]){
   const labels=[...new Set([...(source==='ozon'?standardRows[group]||[]:[]),...rows.filter(row=>row.group===group).map(row=>row.label)])];
   if(!labels.length&&(all||['adjustments','unclassified'].includes(group)))continue;
   const heading=all?`<small>${name}</small>${esc(title)}`:labels.length?toggle(group,title):esc(title);
   columns.push({source,group,title,heading,kind:group==='unclassified'?'warning':'category'});
   if(!all&&!collapsed.has(group))for(const label of labels){
    columns.push({source,group,label,heading:`<small>${esc(title)}</small>${esc(label)}`,kind:'detail'});
   }
  }
 }
 const headers=columns.map(({source,heading,kind,group})=>`<th scope="col" class="accrual-${kind}" data-source="${source}" ${group?`data-category="${group}"`:''}>${heading}</th>`).join('');
 function cells(data,period){
  const total=data.loaded?money(data.total)+(data.loaded<data.expected?'*':''):'—';
  return `<td class="accrual-day-total">${total}</td>`+columns.map(({source,group,title,kind,label})=>{
   const part=data.markets?.[source]??data;
   let value='—';
   if(part.loaded){
    if(!group)value=money(part.total);
    else{
     const entries=part.rows.filter(row=>row.group===group);
     if(kind==='detail')value=detailAmount(group,label,entries.find(row=>row.label===label)?.amount??0);
     else if(entries.length){
      const amount=entries.reduce((n,row)=>n+row.amount,0);
      const coverage=part.expected>1?coverageLabel(part):'';
      const index=details.push({source,title,period,coverage,group,entries,amount})-1;
      value=`<button type="button" data-breakdown="${index}" aria-haspopup="dialog" aria-label="${esc(platforms[source]+' · '+title+' · '+period+' · '+money(amount))}">${money(amount)}</button>`;
     }else value=money(0);
    }
   }
   return `<td class="accrual-${kind}" data-source="${source}">${value}</td>`;
  }).join('');
 }
 const subtotal=(period,title,range=title)=>`<tr class="accrual-subtotal"><th scope="row">${esc(title)}<small>${coverageLabel(period)}</small></th>${cells(period,range)}</tr>`;
 const rows=days.map((day,i)=>{
  const coverage=coverageLabel(day,true);
  const title=shortDate(day.key);
  let html=`<tr data-day="${day.key}"><th scope="row" title="${coverage}">${title}${day.loaded<day.expected?`<small>${coverage}</small>`:''}</th>${cells(day,title)}</tr>`;
  const month=day.key.slice(0,7);
  if(months.length>1&&days[i+1]?.key.slice(0,7)!==month){
   const summary=months.find(p=>p.key===month);
   html+=subtotal(summary,monthRange(summary.from,summary.to));
  }
  return html;
 }).join('');
 const first=days.at(-1).key,last=days[0].key;
 const totalTitle=months.length>1?'Всего за период':monthRange(first,last);
 const totalRange=months.length>1?shortDate(first)+' – '+shortDate(last):totalTitle;
 table.innerHTML=`<caption class="analytics-table-caption">«—» означает отсутствие данных. * Итог по загруженным данным.</caption>
  <thead><tr><th scope="col">Дата</th><th scope="col">Итого</th>${headers}</tr></thead>
  <tbody>${rows}</tbody><tfoot>${subtotal(sum,totalTitle,totalRange)}</tfoot>`;
 table.onclick=event=>{
  const button=event.target.closest('button');
  if(!button)return;
  if(button.hasAttribute('data-breakdown'))return showBreakdown(dialog,details[button.dataset.breakdown]);
  const group=button.dataset.analyticsGroup;
  if(collapsed.has(group))collapsed.delete(group);else collapsed.add(group);
  renderDailyAccruals(table,dialog,days,months,sum,market,collapsed);
  table.querySelector(`[data-analytics-group="${group}"]`).focus({preventScroll:true});
 };
}

function analyticsTable(periods,sum,mode,collapsed,market) {
 const columns=[...periods,{...sum,key:'total'}];
 const cell=(column,value,format=money,group)=>`<td class="${column.key==='total'?'analytics-total-column':''}">${(column.markets?.[group]?.loaded??column.loaded)?format(value):'—'}</td>`;
 const headers=columns.map(column=>{
  const title=column.key==='total'?'Всего за период':mode==='months'?new Date(column.key+'-01T00:00:00Z').toLocaleDateString('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}):mode==='weeks'?`Неделя с ${dateLabel(column.key)}`:new Date(column.key+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
  const fullExpected=mode==='weeks'?7:mode==='months'?new Date(Number(column.key.slice(0,4)),Number(column.key.slice(5,7)),0).getDate():1;
  const day=column.key!=='total'&&mode==='days';
  const expected=column.key==='total'?column.expected:fullExpected*(market==='all'?2:1);
  const coverage=coverageLabel(column,day)+(!day&&column.loaded<expected?' · неполный итог':'');
  return `<th scope="col" class="${column.key==='total'?'analytics-total-column':''}">${esc(title)}<small>${coverage}</small></th>`;
 }).join('');
 const body=viewGroups[market].map(([group,title])=>{
  const labels=[...new Set([...(market==='ozon'?standardRows[group]||[]:[]),...sum.rows.filter(row=>row.group===group).map(row=>row.label)])];
  if(['unclassified','adjustments'].includes(group)&&!labels.length)return '';
  const groupValue=column=>column.markets?.[group]?.total??column.rows.filter(row=>row.group===group).reduce((n,row)=>n+row.amount,0);
  return `<tr class="analytics-group-row ${group==='unclassified'?'analytics-warning':''}"><th scope="row">${labels.length?`<button type="button" data-analytics-group="${group}" aria-expanded="${!collapsed.has(group)}"><span aria-hidden="true">${collapsed.has(group)?'›':'⌄'}</span>${title}</button>`:title}</th>${columns.map(column=>cell(column,groupValue(column),money,group)).join('')}</tr>`+
   labels.map(label=>{
    const format=label==='Баллы за скидки'&&['sales','returns'].includes(group)?points:money;
    const amount=column=>column.rows.filter(row=>row.group===group&&row.label===label).reduce((n,row)=>n+row.amount,0);
    return `<tr class="analytics-detail-row" data-analytics-detail="${group}" ${collapsed.has(group)?'hidden':''}><th scope="row">${esc(label)}</th>${columns.map(column=>cell(column,amount(column),format,group)).join('')}</tr>`;
   }).join('');
 }).join('');
 return `<caption class="analytics-table-caption">Суммы в рублях. ${market==='ozon'?'Баллы за скидки показаны отдельно. ':''}«—» означает отсутствие загруженных данных.</caption><thead><tr><th scope="col">Статья доходов / расходов</th>${headers}</tr></thead><tbody>${body}<tr class="analytics-net-row"><th scope="row">${payoutLabels[market]}</th>${columns.map(column=>cell(column,column.total)).join('')}</tr></tbody>`;
}
export function mountOzonAnalytics(options){
 return mountAccrualAnalytics(options);
}

export function mountAccrualAnalytics({showBonuses,root,getState,commitDay,getWbState=()=>undefined,commitWbDays,getCredentials,onOpenApi,request=marketRequest,requestWb=requestWbFinanceReport,now=()=>new Date(),dayRows=true}) {
 let disposed=false,controller=null,mode='days';const collapsed=new Set();
 const dayGroups={all:new Set(),wb:new Set(wbAnalyticsGroups.map(([key])=>key)),ozon:new Set(analyticsGroups.map(([key])=>key))};
 let market=commitWbDays?'all':'ozon';
 const today=dayKey(now()),monthStart=today.slice(0,8)+'01';
 root.innerHTML=`<section class="panel ozon-analytics"><div class="analytics-heading"><div><h1>${headings[market]}</h1><p>Доходы и расходы по дням с итогами за недели и месяцы.</p></div><button type="button" data-analytics-api>${commitWbDays?'Настроить доступ API':'Настроить доступ Ozon'}</button></div>
 ${commitWbDays?`<div class="analytics-view analytics-market-view" role="group" aria-label="Площадка">${[['all','Все площадки'],...platformGroups].map(([key,label])=>`<button type="button" data-analytics-market="${key}" aria-pressed="${key===market}">${label}</button>`).join('')}</div>`:''}
 <form class="analytics-controls"><label>С даты<input type="date" name="from" value="${monthStart}" min="2022-01-01" max="${today}" required></label><label>По дату<input type="date" name="to" value="${today}" min="2022-01-01" max="${today}" required></label><button class="primary" type="submit" id="analytics-refresh">Загрузить из Ozon</button><button type="button" data-analytics-stop hidden>Стоп</button></form>
 <p class="analytics-status" role="status" aria-live="polite"></p>
 <div class="analytics-view" role="group" aria-label="Период аналитики"><button type="button" data-analytics-mode="days" aria-pressed="true">По дням</button><button type="button" data-analytics-mode="weeks" aria-pressed="false">Итоги по неделям</button><button type="button" data-analytics-mode="months" aria-pressed="false">Итоги по месяцам</button></div>
 <div data-analytics-results></div>
 <div class="analytics-table-layout" hidden>
  ${dayRows?'<p class="accrual-tip">Нажмите на подчёркнутую сумму, чтобы посмотреть расшифровку по статьям.</p><dialog class="accrual-breakdown"></dialog>':''}
  <div class="analytics-table-scrollbar" role="region" aria-label="Горизонтальная прокрутка таблицы" tabindex="0" hidden><div aria-hidden="true"></div></div>
  <div class="analytics-table-scroll" role="region" aria-label="Таблица начислений" tabindex="0"><table class="analytics-table"></table></div>
 </div>
 <details class="analytics-help"><summary>Как считаются данные</summary>
 ${commitWbDays?'<p>К сумме Ozon добавляем итог WB без пополнений. В строках WB «Штрафы» и «Прочие удержания и выплаты» учитываем только списания. Если отчёт одной площадки ещё не загружен, итог включает доступные суммы.</p><p>Для загрузки WB нужен персональный или сервисный токен категории «Финансы». В разрезе WB продажи показаны за вычетом возвратов, а строка «К перечислению за товар» в сводке уже учитывает комиссию и платёжные расходы.</p>':''}<p>Продажи и возвраты складываются из выручки по цене покупателя, баллов за скидки и выплат по программам партнёров. Возвраты вычитаются. К этой сумме прибавляются начисления с их знаком: вознаграждение Ozon, услуги, штрафы и другие операции.</p><p>«К выплате за период» показывает итог операций за выбранные дни по данным Seller API. В кабинете Ozon в сумму также может войти задолженность на начало периода.</p><p>Периоды определяются по дате начисления. Недели начинаются в понедельник, месяцы календарные. Итоги включают загруженные дни.</p><p>Названия услуг берутся из справочника Ozon. Если разбивка не сходится с итогом операции из API, разница видна отдельной строкой. Чтобы учесть изменения Ozon за прошлые дни, снова загрузите период.</p><p>Загруженные дни сохраняются на устройстве и входят в полный бэкап.</p><a href="https://docs.ozon.ru/api/seller/#operation/GetFinanceAccrualByDay" target="_blank" rel="noopener noreferrer">Описание начислений в API Ozon ↗</a></details></section>`;
 const form=root.querySelector('form'),from=form.elements.from,to=form.elements.to,status=root.querySelector('.analytics-status'),results=root.querySelector('[data-analytics-results]'),stop=root.querySelector('[data-analytics-stop]');
 const tableLayout=root.querySelector('.analytics-table-layout');
 const tableScroll=tableLayout.querySelector('.analytics-table-scroll');
 const table=tableScroll.querySelector('table');
 const dialog=tableLayout.querySelector('dialog'),tip=tableLayout.querySelector('.accrual-tip');
 const scrollbar=tableLayout.querySelector('.analytics-table-scrollbar');
 const scrollbarSpacer=scrollbar.firstElementChild;
 const view=root.ownerDocument.defaultView;

 // Show whole columns next to the fixed scale, including when a hidden report reopens.
 function fitChart(){
  const plot=results.querySelector('.accrual-plot');
  if(!plot)return;
  const scroll=plot.parentElement,width=scroll.clientWidth;
  if(!width)return;
  const count=plot.querySelector('ol').childElementCount;
  const visible=Math.max(1,Math.floor(width/Number(plot.dataset.minColumn)));
  plot.style.width=Math.max(width,width*count/visible)+'px';
  scroll.scrollLeft=scroll.scrollWidth;
 }
 const chartObserver=view?.ResizeObserver?new view.ResizeObserver(fitChart):null;
 chartObserver?.observe(results);

 function updateScrollbar(){
  const {clientWidth,scrollWidth}=tableScroll;
  scrollbar.hidden=!clientWidth||scrollWidth<=clientWidth;
  if(scrollbar.hidden)return;
  // Use the inner width so both tracks have the same horizontal range, even with a vertical scrollbar.
  scrollbar.style.width=`${clientWidth}px`;
  scrollbarSpacer.style.width=`${scrollWidth}px`;
  scrollbar.scrollLeft=tableScroll.scrollLeft;
 }
 scrollbar.onscroll=()=>{
  if(!scrollbar.hidden&&tableScroll.scrollLeft!==scrollbar.scrollLeft)tableScroll.scrollLeft=scrollbar.scrollLeft;
 };
 tableScroll.onscroll=()=>{
  if(!scrollbar.hidden&&scrollbar.scrollLeft!==tableScroll.scrollLeft)scrollbar.scrollLeft=tableScroll.scrollLeft;
 };
 const resizeObserver=view?.ResizeObserver?new view.ResizeObserver(updateScrollbar):null;
 resizeObserver?.observe(tableScroll);
 resizeObserver?.observe(table);
 view?.addEventListener('resize',updateScrollbar);
 view?.addEventListener('workshop:zoom',updateScrollbar);

 const stateDays=()=>getState()?.accounts?.find(account=>account.clientId===String(getCredentials().ozonClient||''))?.days||[];
 const refresh=form.querySelector('[type="submit"]');
 const marketButtons=root.querySelectorAll('[data-analytics-market]');
 const selectedDates=()=>{const dates=dateRange(from.value,to.value);if(to.value>dayKey(now()))throw Error('Будущие дни ещё нельзя загрузить.');return dates;};
 function draw(){
  if(disposed)return;
  let dates;
  try{dates=selectedDates();}catch(error){
   tableLayout.hidden=true;
   results.innerHTML=`<p class="analytics-empty">${esc(error.message)}</p>`;
   return;
  }
  const {scrollLeft,scrollTop}=tableScroll;
  const datesSet=new Set(dates);
  const ozon=market==='wb'?[]:stateDays().filter(day=>datesSet.has(day.date));
  const wb=market==='ozon'?[]:wbAccrualDays(getWbState(),wbSellerId(getCredentials().wbToken)).filter(day=>datesSet.has(day.date)).map(wbEarningsDay);
  const dataset=days=>({...aggregateDays(days),loaded:days.length,expected:dates.length});
  const days=market==='wb'?wb:ozon;
  const sum=market==='all'?combineAccruals(dataset(ozon),dataset(wb)):dataset(days);
  function byPeriod(unit){
   if(market!=='all')return analyticsPeriods(dates,days,unit);
   const wbPeriods=analyticsPeriods(dates,wb,unit);
   return analyticsPeriods(dates,ozon,unit).map((period,index)=>combineAccruals(period,wbPeriods[index]));
  }
  const periods=byPeriod(mode);
  const needsRefresh=ozon.some(day=>day.count>0&&day.breakdownVersion!==accrualBreakdownVersion);
  const newestFirst=dayRows&&mode==='days'?[...periods]:null;
  periods.reverse();
  results.innerHTML=`${accrualChart(periods,market,mode)}${payoutSummary(sum,market)}
  <p class="analytics-coverage">${dateLabel(from.value)} — ${dateLabel(to.value)} · ${coverageLabel(sum)}${sum.loaded<sum.expected?' · итоги неполные':''}</p>
  ${needsRefresh?'<p class="analytics-empty">В выбранном периоде есть дни со старой разбивкой Ozon. Обновите период, чтобы пересчитать выручку, баллы и выплаты партнёров.</p>':''}
  ${sum.loaded?'':'<p class="analytics-empty">За этот период нет сохранённых данных. Для загрузки используются ключи из раздела «API и доступы».</p>'}`;
  if(market!=='wb')showBonuses?.(results,dates,getCredentials);
  fitChart();
  table.classList.toggle('accrual-days',!!newestFirst);
  if(tip)tip.hidden=!newestFirst||!sum.loaded;
  if(newestFirst){
   const months=dates[0].slice(0,7)===dates.at(-1).slice(0,7)?[]:byPeriod('months');
   renderDailyAccruals(table,dialog,newestFirst,months,sum,market,dayGroups[market]);
  }else{
   table.onclick=null;
   table.innerHTML=analyticsTable(periods,sum,mode,collapsed,market);
  }
  tableLayout.hidden=false;
  tableScroll.scrollLeft=scrollLeft;
  tableScroll.scrollTop=scrollTop;
  updateScrollbar();
  if(newestFirst)return;
  table.querySelectorAll('[data-analytics-group]').forEach(button=>button.onclick=()=>{
   const group=button.dataset.analyticsGroup,hide=!collapsed.has(group);
   if(hide)collapsed.add(group);else collapsed.delete(group);
   button.setAttribute('aria-expanded',String(!hide));button.querySelector('span').textContent=hide?'›':'⌄';
   table.querySelectorAll(`[data-analytics-detail="${group}"]`).forEach(row=>row.hidden=hide);
  });
 }
 root.querySelector('[data-analytics-api]').onclick=onOpenApi;
 const picker=dayRows?mountMonthPicker(form,today,changeRange):null;
 let lastRange=from.value+to.value;
 function changeRange(){
  picker?.sync();
  if(lastRange!==from.value+to.value){
   tableScroll.scrollLeft=tableScroll.scrollTop=0;
   lastRange=from.value+to.value;
  }
  status.textContent='';
  draw();
 }
 from.onchange=to.onchange=changeRange;
 const modeButtons=root.querySelectorAll('[data-analytics-mode]');
 modeButtons.forEach(button=>button.onclick=()=>{
  mode=button.dataset.analyticsMode;
  tableScroll.scrollLeft=0;
  tableScroll.scrollTop=0;
  modeButtons.forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  draw();
 });
 function selectMarket(next){
  if(market!==next)status.textContent='';
  market=next;
  root.querySelector('h1').textContent=headings[market];
  refresh.textContent=market==='all'?'Загрузить WB и Ozon':'Загрузить из '+platforms[market];
  for(const button of marketButtons)button.setAttribute('aria-pressed',String(button.dataset.analyticsMarket===market));
  tableScroll.scrollLeft=0;
  tableScroll.scrollTop=0;
  draw();
 }
 for(const button of marketButtons)button.onclick=()=>selectMarket(button.dataset.analyticsMarket);

 const {loadOzon,loadWb}=accrualLoaders({getCredentials,request,requestWb,commitDay,commitWbDays,draw});
 stop.onclick=()=>controller?.abort();
 form.onsubmit=async event=>{
  event.preventDefault();
  if(controller)return;
  let dates;
  try{dates=selectedDates();}catch(error){status.textContent=error.message;return;}
  controller=new AbortController();
  const {signal}=controller,credentials=getCredentials();
  const fields=[from,to,refresh,...marketButtons,...(picker?.fields??[])];
  for(const field of fields)field.disabled=true;
  stop.hidden=false;
  const messages=[];
  const progress=message=>{if(!disposed)status.textContent=[...messages,message].join(' ');};
  try{
   const targets=market==='all'?['wb','ozon']:[market];
   for(const target of targets){
    if(signal.aborted)break;
    try{
     const load=target==='wb'?loadWb:loadOzon;
     messages.push(await load(dates,credentials,signal,progress));
    }catch(error){
     messages.push(signal.aborted?(target==='wb'?'Загрузка WB остановлена.':error.message):platforms[target]+' · '+error.message);
    }
   }
   progress('');
  }finally{
   controller=null;
   if(!disposed){
    for(const field of fields)field.disabled=false;
    picker?.sync();
    stop.hidden=true;
    draw();
   }
  }
 };
 selectMarket(market);
 if(showBonuses)root.addEventListener('workshop:report-shown',draw);
 return ()=>{
  root.removeEventListener('workshop:report-shown',draw);
  disposed=true;
  controller?.abort();
  chartObserver?.disconnect();
  resizeObserver?.disconnect();
  view?.removeEventListener('resize',updateScrollbar);
  view?.removeEventListener('workshop:zoom',updateScrollbar);
 };
}

export function accrualLoaders({getCredentials,request=marketRequest,requestWb=requestWbFinanceReport,commitDay,commitWbDays,draw}){
 async function loadOzon(dates,credentials,signal,progress){
  const clientId=String(credentials.ozonClient||'');
  if(!clientId||!credentials.ozonKey)throw Error('Добавьте Client-Id и API-ключ Ozon в разделе «API и доступы».');
  let completed=0;
  const call=async(operation,body)=>{
   for(let attempt=0;;attempt++){
    signal.throwIfAborted();
    try{
     return await request('ozon',operation,credentials,body,(url,options)=>fetch(url,{
      ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
     }));
    }catch(error){
     if(signal.aborted||error.noRetry||error.status!==429||attempt>=3)throw error;
     const delay=Math.max(1000,Number(error.retryAfterMs)||1000*2**attempt);
     if(delay>60000)throw error;
     progress(`Ozon ограничил частоту запросов. Повтор через ${Math.ceil(delay/1000)} сек. · сохранено ${completed} дней`);
     await pause(delay,signal);
    }
   }
  };
  try{
   let types;
   for(const date of dates){
    signal.throwIfAborted();
    progress(`Ozon · ${dateLabel(date)} · ${completed} из ${dates.length} дней сохранено`);
    const copy=await readLiveOzonDay(credentials,date);
    if(!copy&&!types){
     progress('Получаем справочник начислений Ozon…');
     types=parseAccrualTypes(await call('accrualTypes',{}));
    }
    const day=copy??await fetchAccrualDay(date,call,types,{signal,onPage:page=>progress(`Ozon · ${dateLabel(date)} · страница ${page}`)});
    signal.throwIfAborted();
    if(String(getCredentials().ozonClient||'')!==clientId)throw Error('Кабинет Ozon изменился.');
    if(!await commitDay(clientId,day))throw Error('Не удалось сохранить день Ozon.');
    completed++;
    draw();
   }
   return `Готово. Ozon · сохранено ${completed} из ${dates.length} дней.`;
  }catch(error){
   const message=signal.aborted?'Остановлено.':error.message;
   throw Error(`${message} Сохранено ${completed} из ${dates.length} дней Ozon.`);
  }
 }

 async function loadWb(dates,credentials,signal,progress){
  const sellerId=wbSellerId(credentials.wbToken);
  if(!sellerId)throw Error('Добавьте персональный или сервисный токен WB с категорией «Финансы» в разделе «API и доступы».');
  const days=await loadWbAccrualDays(dates,body=>requestWb(credentials.wbToken,body,signal),{signal,onProgress:progress});
  signal.throwIfAborted();
  if(wbSellerId(getCredentials().wbToken)!==sellerId)throw Error('Кабинет WB изменился.');
  if(!await commitWbDays(sellerId,dates,days))throw Error('Не удалось сохранить отчёты WB.');
  draw();
  return days.length?`WB · сохранено ${days.length} из ${dates.length} дней.`:'WB · за выбранный период ежедневные отчёты пока отсутствуют.';
 }

 return {loadOzon,loadWb};
}
