import {relayEnabled} from './relay.js?v=0.2.587';
import {marketRequest,redact} from './marketplace-api.js?v=0.2.418';
import {dateRange,dayKey,validDay} from './ozon-analytics.js?v=0.2.392';
import {openFunnelProductPicker,resolveOzonProductSkus,resolveOzonSkus} from './sales-funnel.js?v=0.2.440';
import {actionIcon,confirmAction} from './listing-fields.js?v=0.2.433';
import {adRatio,periodRatio,campaignSnapshot,hiddenArchivedCampaigns,groupCampaignProducts,loadRecentOzonQueries,promotionDays,promotionNoteLimit,promotionSummaryDays,queryTextLimit,readPastedOzonQueries,recentQueryPeriod,sellerQueriesPerSku,shiftDay} from './ozon-promotion.js?v=0.2.542';
import {loadOzonPerformance,performanceCredentials,performanceRequest,performanceStart,savePerformanceCredentials} from './ozon-performance.js?v=0.2.542';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const formatNumber=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const dateLabel=day=>day.split('-').reverse().join('.');
const display=(value,unit='')=>value==null?'—':formatNumber.format(value)+(unit?' '+unit:'');
const ratio=(a,b,scale=1)=>a!=null&&b>0?a/b*scale:null;
const tabLabels={queries:'Поисковые запросы',daily:'Оплата за клик по дням'};
const dailyViewLabels={summary:'Итого по всем кампаниям',campaigns:'По кампаниям',products:'Детализация по товарам'};
const queryRange=({from,to})=>to&&to!==from?dateLabel(from)+' — '+dateLabel(to):dateLabel(from);
const phraseKey=phrase=>phrase.toLocaleLowerCase('ru-RU');
const sellerSearchUrl='https://seller.ozon.ru/app/analytics-search/search-results/apz';
const dailyFromKey='workshop-ozon-promotion-from-v1';
const performanceStageSeconds=60;

const dailyMetrics=[
 ['Показы',m=>m.views],['Клики',m=>m.clicks],['CTR',m=>ratio(m.clicks,m.views,100),'%','average'],
 ['Добавили в корзину',m=>m.cart],['Расход с НДС',m=>m.expense,'₽'],
 ['Средняя цена клика',m=>ratio(m.expense,m.clicks),'₽','average'],
 ['Заказы из рекламы',m=>m.orders],['Продажи из рекламы',m=>m.sales,'₽'],
 ['Заказы других вариантов',m=>m.modelOrders],['Продажи других вариантов',m=>m.modelSales,'₽'],
 ['Заказано на сумму',m=>m.totalSales,'₽'],
 ['Цена добавления в корзину',m=>ratio(m.expense,m.cart),'₽','average'],['Цена заказа',m=>ratio(m.expense,m.orders),'₽','average'],
 ['Продажи с вариантами',m=>m.attributedSales,'₽'],
 ['ДРР',m=>m,'%','attributedSales'],['ДРР по продажам товара',m=>m,'%','sales'],['Общий ДРР',m=>m,'%','totalSales']
];

function queryMarkup(report){
 const {period,requestedPeriod,ids,rows}=report;
 const requested=requestedPeriod.to?'за '+queryRange(requestedPeriod):'с '+dateLabel(requestedPeriod.from);
 const sameDates=period.from===requestedPeriod.from&&period.to===requestedPeriod.to;
 let dates;
 if(period.from&&period.to){
  dates='Seller API вернул данные за '+queryRange(period)+(!sameDates?'. Запрос '+requested:'');
 }else{
  const response=period.from?'В ответе Ozon указал только начало '+dateLabel(period.from):
   period.to?'В ответе Ozon указал только окончание '+dateLabel(period.to):'Ozon вернул данные без дат периода';
  dates='Запрос в Seller API '+requested+'. '+response;
 }
 const summary=`<p class="promotion-caption">${dates} · SKU Ozon ${esc(ids.join(', '))} · Строк из API ${display(rows.length)} (до ${sellerQueriesPerSku} на SKU)</p>`;
 if(!rows.length)return summary+'<p class="analytics-empty">Ozon не вернул поисковые запросы за этот период.</p>';
 const notice=rows.some(row=>row.orders===null&&row.sales>0)?
  `<p class="promotion-caption">У строк с суммой и прочерком Seller API не подтвердил количество заказов.
   <a href="${sellerSearchUrl}" target="_blank" rel="noopener noreferrer">Сверить с кабинетом Ozon ↗</a></p>`:'';
 return summary+notice+queryTable(rows);
}

function queryTable(rows,currency=''){
 const columns=[
  ['SKU Ozon',row=>row.sku,new Set(rows.map(row=>row.sku)).size>1],
  ['Покупателей искало',row=>display(row.searches),true],
  ['Покупателей увидело',row=>display(row.views),rows.some(row=>row.views!==null)],
  ['Позиция в поиске',row=>display(row.position),rows.some(row=>row.position!==null)],
  ['Заказы по запросу',row=>display(row.orders),true],
  ['Заказано на сумму',row=>esc(display(row.sales,row.currency||currency)),true]
 ].filter(([, ,visible])=>visible);
 return `<div class="analytics-cluster-results" role="region" aria-label="Поисковые запросы Ozon" tabindex="0">
  <table class="analytics-cluster-table promotion-query-table">
   <thead><tr><th scope="col">Запрос</th>${columns.map(([label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
   <tbody>${rows.map(row=>`<tr><th scope="row">${esc(row.query)}</th>${columns.map(([,value])=>`<td>${value(row)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>
 </div>`;
}

function clipboardQueryTable(doc,html){
 if(!html||html.length>queryTextLimit*10)return '';
 const template=doc.createElement('template');
 template.innerHTML=html;
 return [...template.content.querySelectorAll('tr,[role="row"]')].map(row=>[...row.querySelectorAll(
  ':scope > td,:scope > th,:scope > [role="cell"],:scope > [role="gridcell"],:scope > [role="columnheader"],:scope > [role="rowheader"]'
 )].map(cell=>cell.textContent.replace(/\s+/g,' ').trim()))
 .filter(cells=>cells.length>1).map(cells=>cells.join('\t')).join('\n');
}

function pastedQueryMarkup(list){
 const byPhrase=new Map(list.rows?.map(row=>[phraseKey(row.query),row]));
 const content=list.rows?queryTable(list.phrases.map(query=>({
  searches:null,views:null,position:null,orders:null,sales:null,...byPhrase.get(phraseKey(query)),query
 })),'₽'):`<ul>${list.phrases.map(phrase=>`<li>${esc(phrase)}</li>`).join('')}</ul>`;
 return `<section class="promotion-manual-phrases"><h2>Запросы из кабинета Ozon</h2>
  <p class="promotion-caption">${queryRange(list)} · Запросов ${display(list.phrases.length)}</p>${content}</section>`;
}

function dailyEmptyReason(report){
 const lookup=report.lookup;
 if(!lookup)return '';
 if(!lookup.listed)return 'Performance API вернул пустой список кампаний. Проверьте, что ключи относятся к тому же кабинету Ozon, где запущена реклама.';
 if(!lookup.clickCampaigns)return `Ozon вернул кампании (${lookup.listed}), среди них нет кампаний «Оплата за клик».`;
 if(!lookup.requested)return 'На выбранные даты нет кампаний, доступных для выгрузки через Ozon Performance API.';
 if(!lookup.productRows)return 'В выгруженных кампаниях нет строк по товарам за выбранный период.';
 return 'Ozon вернул строки с пустыми показателями.';
}

const campaignDay=row=>row.campaignId+'/'+row.day;

function mergeDailyRows(saved,received){
 const key=campaignDay;
 const rows=new Map(saved.map(row=>[key(row),row]));
 for(const row of received){
  const id=key(row),previous=rows.get(id);
  const changed=previous?.skus&&row.skus&&
   (row.skus.length!==previous.skus.length||row.skus.some(sku=>!previous.skus.includes(sku)));
  const merged=previous&&!changed?{...previous,...Object.fromEntries(Object.entries(row).filter(([,value])=>value!==null))}:row;
  // A fresh direct amount and an older variant amount may be combined
  // only for one SKU. Never reuse a stale derived denominator.
  if(merged!==row&&row.attributedSales==null)delete merged.attributedSales;
  rows.set(id,merged);
 }
 return [...rows.values()];
}

function mergeDailyReport(saved,received,partialRange){
 if(!saved?.rows.length||saved.client!==received.client)return received;
 const campaigns=new Map(saved.campaigns.map(item=>[item.id,item]));
 for(const item of received.campaigns){
  if(item.title||!campaigns.has(item.id))campaigns.set(item.id,item);
 }
 return {
  ...received,
  from:saved.from<received.from?saved.from:received.from,
  to:saved.to>received.to?saved.to:received.to,
  lastRequest:partialRange?(saved.lastRequest??{from:saved.from,to:saved.to}):{from:received.from,to:received.to},
  rows:mergeDailyRows(saved.rows,received.rows),
  campaigns:[...campaigns.values()]
 };
}

function dayHeading(day,busy){
 const date=dateLabel(day);
 const refreshLabel='Обновить статистику за '+date;
 return `<div class="promotion-day-heading">
  <time datetime="${day}">${date}</time>
  <button type="button" class="icon-action" data-refresh-performance-day="${day}"
   aria-label="${refreshLabel}" title="${refreshLabel}" ${busy?'disabled':''}>${actionIcon('refresh')}</button>
 </div>`;
}

function aggregateMetricValues(values,aggregation){
 const available=values.filter(value=>value!=null);
 if(!available.length)return null;
 const sum=available.reduce((total,value)=>total+value,0);
 return aggregation==='average'?sum/available.length:sum;
}

const periodTotalHeader='<th scope="col" class="promotion-period-total" title="Итого за выбранные даты">Итого</th>';

function metricCells(values,unit,aggregation){
 if(['attributedSales','sales','totalSales'].includes(aggregation)){
  return values.map(metrics=>`<td>${display(adRatio(metrics,aggregation),unit)}</td>`).join('')+
   `<td class="promotion-period-total" title="Расход за период / продажи за период">${display(periodRatio(values,aggregation),unit)}</td>`;
 }
 const title=aggregation==='average'?'Среднее по дням':'Сумма по дням';
 return values.map(value=>`<td>${display(value,unit)}</td>`).join('')+
  `<td class="promotion-period-total" title="${title}">${display(aggregateMetricValues(values,aggregation),unit)}</td>`;
}

function cartChartMarkup(days,summary){
 const values=days.map(({day})=>summary.get(day)?.totals.cart??null);
 const total=aggregateMetricValues(values);
 const format=value=>display(value,'шт.');
 const title='Добавили в корзину',titleId='promotion-cart-chart-title';
 const heading=`<div class="promotion-cart-head">
  <div><h2 id="${titleId}">${title}</h2><p>По всем кампаниям</p></div>
  <div class="promotion-chart-total"><strong>${format(total)}</strong><small>За период</small></div>
 </div>`;
 if(total===null)return `<section class="promotion-cart-chart" data-cart-series="cart" aria-labelledby="${titleId}">
  ${heading}<p class="analytics-empty">За выбранный период нет данных о добавлениях в корзину.</p>
 </section>`;
 const peak=Math.max(2,Math.ceil(Math.max(0,...values)/2)*2);
 const shares=values.map(value=>value===null?null:value/peak*100);
 const path=shares.flatMap((share,index)=>share===null?[]:
  [`${shares[index-1]==null?'M':'L'} ${index+.5} ${100-share}`]).join(' ');
 const dayMarkup=days.map(({day},index)=>{
  const date=dateLabel(day),value=format(values[index]),share=shares[index];
  return `<li class="promotion-cart-day">
   <div class="promotion-cart-track" aria-hidden="true">${share===null?'':`
    <span class="promotion-cart-point" style="--cart-share:${share}%"></span>`}</div>
   <time datetime="${day}" aria-label="${date}">${date.slice(0,5)}</time>
   <div class="promotion-chart-value" title="${value}">${value}</div>
  </li>`;
 }).join('');
 return `<section class="promotion-cart-chart" data-cart-series="cart" aria-labelledby="${titleId}">
  ${heading}
  <div class="promotion-chart-body">
   <div class="promotion-chart-axis" aria-hidden="true">${[peak,peak/2,0].map(tick=>`<span>${format(tick)}</span>`).join('')}</div>
   <div class="promotion-cart-scroll" role="region" aria-label="${title} по дням" tabindex="0">
    <div class="promotion-cart-plot" style="--cart-days:${days.length}">
     <svg aria-hidden="true" viewBox="0 0 ${days.length} 100" preserveAspectRatio="none">
      <path d="${path}" vector-effect="non-scaling-stroke"/>
     </svg>
     <ol class="promotion-cart-days">${dayMarkup}</ol>
    </div>
   </div>
  </div>
 </section>`;
}

function summaryMarkup(days,summary,dateHeaders){
 if(!summary.size)return '<p class="analytics-empty">Нет статистики за выбранный период.</p>';
 return `<p class="promotion-caption">ДРР за ${summary.size} из ${days.length} дн. · расход с НДС / продажи из рекламы с другими вариантами. Учитываем архивные кампании и расходы в дни без заказов. Общий ДРР доступен, когда Ozon передал сумму всех заказов.</p>
 <div class="analytics-cluster-results promotion-summary-scroll" role="region" aria-label="${dailyViewLabels.summary}" tabindex="0">
  <table class="analytics-cluster-table promotion-period-table promotion-summary-table" data-promotion-table="summary">
   <thead><tr><th scope="col">Показатель</th>${dateHeaders}${periodTotalHeader}</tr></thead>
   <tbody>${dailyMetrics.map(([label,measure,unit,aggregation])=>{
    const values=days.map(({day})=>{
     const data=summary.get(day);
     if(!data)return null;
     return aggregation==='average'?aggregateMetricValues(Array.from(data.campaigns.values(),measure),aggregation):measure(data.totals);
    });
    return `<tr><th scope="row">${label}</th>${metricCells(values,unit,aggregation)}</tr>`;
   }).join('')}</tbody>
  </table>
 </div>`;
}

function campaignBreakdownMarkup(days,summary,campaigns,dateHeaders){
 if(!campaigns.length)return '<p class="analytics-empty">Нет кампаний для сравнения.</p>';
 return `<div class="analytics-cluster-results promotion-breakdown-scroll" role="region" aria-label="${dailyViewLabels.campaigns}" tabindex="0">
  <table class="analytics-cluster-table promotion-period-table promotion-breakdown-table" data-promotion-table="campaigns" style="--promotion-value-columns:${days.length+1}">
   <colgroup><col><col><col span="${days.length+1}"></colgroup>
   <thead><tr><th scope="col">Показатель</th><th scope="col" class="promotion-breakdown-campaign">Кампания</th>
    ${dateHeaders}${periodTotalHeader}</tr></thead>
   ${dailyMetrics.map(([label,measure,unit,aggregation])=>`<tbody>${campaigns.map(([id,name],index)=>`<tr>
    ${index===0?`<th scope="rowgroup" rowspan="${campaigns.length}"><span>${label}</span></th>`:''}
    <th scope="row" class="promotion-breakdown-campaign">${esc(name)}</th>
    ${metricCells(days.map(({day})=>{
     const metrics=summary.get(day)?.campaigns.get(id);
     return metrics?measure(metrics):null;
    }),unit,aggregation)}</tr>`).join('')}</tbody>`).join('')}
  </table>
 </div>`;
}

function productBreakdownMarkup(groups,dateHeaders,{source,busy,grouped,campaignFiltered}){
 const days=groups[0].days;
 const visible=groups.filter(group=>group.hasData||!campaignFiltered&&group.notes.size);
 const count=new Set(groups.flatMap(group=>group.days.filter(day=>day.metrics).map(({day})=>day))).size;
 const noteButton=(day,group,index)=>{
  const note=group.notes.get(day),noteId='promotion-note-'+index+'-'+day;
  const label=(note?'Редактировать':'Добавить')+' заметку за '+dateLabel(day)+(grouped?' · '+group.name:'');
  return `<button type="button" class="promotion-note${note?' has-note':''}" data-promotion-note="${day}"
   aria-label="${esc(label)}" ${note?`aria-describedby="${noteId}" title="${esc(note.text)}"`:''}>
   ${note?`${note.time?`<small>${note.time} МСК</small>`:''}<span id="${noteId}">${esc(note.text)}</span>`:'＋ Заметка'}
  </button>`;
 };
 return `<p class="promotion-caption">${source?esc(source)+' · ':''}Данные за ${count} из ${days.length} дней · «—» означает, что показателя нет</p>
 ${visible.length?'':`<p class="analytics-empty">${campaignFiltered?'По выбранным кампаниям нет данных за этот период.':'Нет статистики и заметок за выбранный период.'}</p>`}
 <div class="analytics-cluster-results promotion-daily-scroll" role="region" aria-label="${dailyViewLabels.products}" tabindex="0">
  <table class="analytics-cluster-table promotion-period-table promotion-daily-table" data-promotion-table="products">
   <thead><tr><th scope="col">Показатель</th>${!grouped&&(!campaignFiltered||visible.length)?
    days.map(({day})=>`<th scope="col">${dayHeading(day,busy)}${noteButton(day,groups[0],0)}</th>`).join(''):dateHeaders}${periodTotalHeader}</tr></thead>
   ${visible.map((group,index)=>{
    const heading=grouped?`<tr class="promotion-product-row"><th scope="rowgroup" colspan="${days.length+2}">
     <div><strong>${esc(group.name)}</strong><small>${group.campaigns.length?
      esc((group.campaigns.length===1?'Кампания':'Кампании')+' · '+group.campaigns.join(', ')):'Нет статистики за период'}</small></div></th></tr>`:'';
    return `<tbody data-promotion-rows="${esc(group.id)}">${heading}
     ${grouped?`<tr class="promotion-notes-row"><th scope="row">Заметки</th>
      ${days.map(({day})=>`<td>${noteButton(day,group,index)}</td>`).join('')}<td class="promotion-period-total"></td></tr>`:''}
     ${group.hasData?dailyMetrics.map(([label,measure,unit,aggregation])=>`<tr><th scope="row">${label}</th>
      ${metricCells(group.days.map(({metrics})=>metrics?measure(metrics):null),unit,aggregation)}</tr>`).join(''):''}</tbody>`;
   }).join('')}
  </table>
 </div>`;
}

function skuDetails(groups,catalogueCheck,campaignOptions,byId,inPeriod,selectedCampaigns){
 let diagnostics='';
 if(catalogueCheck===null){
  diagnostics='<p class="promotion-caption">Не удалось сверить артикулы с Ozon. Данные кампаний учтены по SKU.</p>';
 }else if(catalogueCheck?.length){
  const items=catalogueCheck.map(({id,article})=>{
   const history=groups.find(group=>group.entry.id===id)?.rows??[];
   const linked=[...new Set(history.map(row=>campaignOptions.get(row.campaignId)))];
   return `<li><strong>${esc(article)}</strong> · ${linked.length?'В сохранённой статистике — '+esc(linked.join(', ')):'В сохранённой статистике нет связанных кампаний'}</li>`;
  });
  diagnostics=`<details class="analytics-help promotion-import-help" data-catalogue-check>
   <summary>Артикулы из «Себестоимости» без SKU Ozon · ${items.length}</summary>
   <p>Ozon не вернул SKU по этим артикулам. Это не ограничивает загрузку кампаний.</p><ul>${items.join('')}</ul></details>`;
 }
 const history=new Map();
 for(const {rows,entry} of groups)for(const row of rows){
  if(!inPeriod(row)||selectedCampaigns.size&&!selectedCampaigns.has(row.campaignId))continue;
  if(!history.has(row.campaignId))history.set(row.campaignId,new Map());
  const items=history.get(row.campaignId);
  // Older exports kept the product ID only. Never infer a historical SKU
  // from today's catalogue or merge two SKUs just because titles match.
  const skus=Array.isArray(row.skus)&&row.skus.length?row.skus:[null];
  for(const sku of skus){
   const key=sku?'sku:'+sku:'product:'+entry.id;
   const span=items.get(key)??{sku,id:entry.id,from:row.day,to:row.day,article:byId.get(entry.id)?.sku};
   if(row.day<span.from)span.from=row.day;
   if(row.day>span.to)span.to=row.day;
   items.set(key,span);
  }
 }
 const multiple=[];
 for(const [id,items] of history){
  const spans=[...items.values()];
  if(new Set(spans.map(span=>span.id)).size<2&&spans.filter(span=>span.sku).length<2)continue;
  const lines=spans.sort((a,b)=>a.from.localeCompare(b.from)).map(span=>{
   const source=span.sku?'SKU '+esc(span.sku):'сохранено без SKU';
   return `<li>${esc(span.article||'Без привязки')} · ${source} · ${queryRange(span)}</li>`;
  });
  multiple.push(`<strong>${esc(campaignOptions.get(id))}</strong><ul>${lines.join('')}</ul>`);
 }
 if(multiple.length)diagnostics+=`<details class="analytics-help promotion-import-help" data-campaign-skus>
  <summary>Кампании с несколькими товарами или SKU · ${multiple.length}</summary>
  <p>Показаны первая и последняя даты с данными за выбранный период. В старых отчётах мог сохраниться только артикул.</p>
  ${multiple.join('')}</details>`;
 return diagnostics;
}

function dailyMarkup(groups,{days,summary,campaigns,source,notices,busy,grouped,campaignFiltered,view,diagnostics}){
 const dateHeaders=days.map(({day})=>`<th scope="col">${dayHeading(day,busy)}</th>`).join('');
 const panels={
  summary:summaryMarkup(days,summary,dateHeaders),
  campaigns:campaignBreakdownMarkup(days,summary,campaigns,dateHeaders),
  products:diagnostics+(groups.length?productBreakdownMarkup(groups,dateHeaders,{source,busy,grouped,campaignFiltered}):'<p class="analytics-empty">Нет данных по товарам за выбранный период.</p>')
 };
 return notices.map(notice=>`<p class="analytics-status promotion-status">${esc(notice)}</p>`).join('')+
  Object.entries(panels).map(([id,markup])=>`<section role="tabpanel" id="promotion-view-panel-${id}"
   aria-labelledby="promotion-view-tab-${id}" tabindex="0" ${id===view?'':'hidden'}>${markup}</section>`).join('');
}

let performanceRecovery;
export function setPerformanceRecovery(handler){performanceRecovery=handler;}

export function mountOzonPromotion({renderPromotionExport,root,state,getProducts,getSelectedProductId,hydrateProductImages,getCredentials,
 getPromotion,savePromotion,onOpenApi,request=marketRequest,requestPerformance=performanceRequest,now=()=>new Date()}){
 const doc=root.ownerDocument,window=doc.defaultView;
 const today=dayKey(now());
 let dailyToday=today;
 const latestQueries=recentQueryPeriod(today);
 const products=getProducts().filter(product=>product.sku?.trim());
 let catalogueCheck;
 const byId=new Map(products.map(product=>[product.id,product]));
 const filters=state.filters??={productId:''};
 const validFrom=value=>validDay(value)&&value>=performanceStart&&value<=dailyToday;
 if(!validFrom(filters.from)){
  let previousFrom;
  try{previousFrom=window.localStorage.getItem(dailyFromKey);}catch{}
  filters.from=validFrom(previousFrom)?previousFrom:shiftDay(dailyToday,-13);
 }
 filters.to=dailyToday;
 const selectedId=getSelectedProductId();
 if(!byId.has(filters.productId))filters.productId=byId.has(selectedId)?selectedId:'';
 let active=state.tab??'queries',pending,dialog,disposed=false,manualKey,pasted=false;
 let dailyView=Object.hasOwn(dailyViewLabels,state.dailyView)?state.dailyView:'summary';
 let performanceAccess=performanceCredentials(window);
 let campaignOptions=new Map(),showArchived=null;
 let selectedCampaigns=new Set(state.dailyCampaignFilter?.client===performanceAccess.id?state.dailyCampaignFilter.ids:[]);
 root.innerHTML=`<section class="panel ozon-analytics promotion-report">
  <div class="analytics-heading"><h1>Поиск и продвижение Ozon</h1>
   <button type="button" data-promotion-api>Настроить доступ Ozon</button></div>
  <form class="analytics-controls funnel-controls" data-promotion-filters>
   <div class="funnel-product"><span id="promotion-product-label">Товар из «Себестоимости»</span>
    <button type="button" class="ui-select" aria-haspopup="dialog" aria-labelledby="promotion-product-label promotion-product-name"
     data-promotion-product><span id="promotion-product-name"></span></button>
   </div>
   <label data-promotion-dates>С даты<input name="from" type="date" value="${esc(filters.from)}" min="${performanceStart}" max="${today}" required></label>
   <label data-promotion-dates>По дату<input name="to" type="date" value="${esc(filters.to)}" min="${performanceStart}" max="${today}" required></label>
  </form>
  <div class="analytics-view" role="group" aria-label="Данные отчёта">
   ${Object.entries(tabLabels).map(([id,label])=>`<button type="button" data-promotion-tab="${id}" aria-pressed="false">${label}</button>`).join('')}
  </div>
  <div class="promotion-progress">
   <p class="analytics-status promotion-status" data-promotion-status role="status" hidden></p>
   <div class="promotion-actions" data-performance-wait hidden>
    <span role="timer" data-performance-timer></span>
    <button type="button" data-stop-performance>Стоп</button>
   </div>
  </div>
  <div data-promotion-section="queries">
   <p class="analytics-status promotion-status promotion-access-note" data-query-access-note role="status" hidden>
    Ozon ограничил выгрузку поисковых запросов через API. Доступные фразы и цифры можно посмотреть в отчёте Ozon Seller.
   </p>
   <div class="promotion-actions">
    <button type="button" class="primary" data-load-queries>Загрузить за последние 7 дней</button>
    <a class="promotion-open-seller" data-query-open-seller href="${sellerSearchUrl}" target="_blank" rel="noopener noreferrer">Открыть отчёт в Ozon ↗</a>
   </div>
   <details class="analytics-help promotion-import-help promotion-query-entry" data-manual-queries hidden>
    <summary>Вставить список из кабинета Ozon</summary>
    <p>Скопируйте запросы выбранного товара за ${queryRange(latestQueries)}. Чтобы сохранить цифры, захватите заголовки столбцов. Если отчёт разбит на страницы, вставляйте их по очереди.</p>
    <form data-manual-query-form>
     <label>Запросы Ozon<textarea name="phrases" rows="4" maxlength="${queryTextLimit}" required placeholder="Вставьте таблицу или список фраз"></textarea></label>
     <button type="submit">Сохранить список</button>
    </form>
   </details>
   <div data-manual-query-results></div>
   <div data-query-results></div>
  </div>
  <div data-promotion-section="daily" hidden>
   <div class="promotion-actions">
    <button type="button" class="primary" data-load-performance>Загрузить из Ozon</button>
    <button type="button" data-promotion-month>С начала месяца по вчера</button>
    <button type="button" data-refresh-performance-last>Обновить последний день</button>
    <div class="promotion-campaign-control">
     <span id="promotion-campaign-label">Кампании</span>
     <button type="button" class="ui-select" aria-haspopup="dialog" aria-labelledby="promotion-campaign-label promotion-campaign-name"
      data-promotion-campaign><span id="promotion-campaign-name">Все кампании</span></button>
    </div>
    <button type="button" data-toggle-archived hidden></button>
   </div>
   <details class="analytics-help promotion-import-help" data-performance-setup ${performanceAccess.id?'':'open'}><summary>Доступ к Ozon Performance API</summary>
    <p>Установите <a href="./workshop-ozon-performance.zip" download>расширение «Мастерская — Ozon Performance API»</a> для Chrome или Edge.</p>
    <p>Распакуйте архив. На странице расширений браузера включите «Режим разработчика», нажмите «Загрузить распакованное расширение» и выберите папку из архива. Затем обновите «Мастерскую».</p>
    <p>В Ozon Seller откройте «Настройки → API-интеграции → Performance API» и укажите данные оттуда.</p>
    <form data-performance-credentials>
     <div class="promotion-credentials">
      <label>Client ID<input name="id" maxlength="2048" autocomplete="off" spellcheck="false" required></label>
      <label>Client Secret<input name="secret" type="password" maxlength="2048" autocomplete="off" required></label>
     </div>
     <div class="promotion-actions"><button type="submit">Сохранить и загрузить</button>
      <button type="button" data-remove-performance-access>Удалить доступ с устройства</button></div>
    </form>
   </details>
   <div data-promotion-cart-chart></div>
   <div class="analytics-view promotion-result-tabs" role="tablist" aria-label="Таблицы продвижения Ozon">
    ${Object.entries(dailyViewLabels).map(([id,label])=>`<button type="button" role="tab" id="promotion-view-tab-${id}"
     data-promotion-view="${id}" aria-controls="promotion-view-panel-${id}" aria-selected="${id===dailyView}"
     tabindex="${id===dailyView?0:-1}">${label}</button>`).join('')}
   </div>
   <div data-daily-results></div>
  </div>
 </section>`;
 const $=selector=>root.querySelector(selector);
 const form=$('[data-promotion-filters]'),from=form.elements.from,to=form.elements.to;
 const productButton=$('[data-promotion-product]'),loadButton=$('[data-load-queries]');
 const manualEntry=$('[data-manual-queries]'),manualForm=$('[data-manual-query-form]');
 const manualText=manualForm.elements.phrases,manualSave=manualForm.querySelector('button'),manualResults=$('[data-manual-query-results]');
 const performanceButton=$('[data-load-performance]'),performanceSetup=$('[data-performance-setup]');
 const monthButton=$('[data-promotion-month]');
 monthButton.onclick=()=>{
  syncDailyToday();
  to.value=shiftDay(dailyToday,-1);
  from.value=to.value.slice(0,7)+'-01';
  remember({target:from});
  message('');
  draw();
 };
 const lastDayButton=$('[data-refresh-performance-last]');
 const waitControls=$('[data-performance-wait]'),countdown=$('[data-performance-timer]'),stopButton=$('[data-stop-performance]');
 const performanceForm=$('[data-performance-credentials]'),removePerformanceAccess=$('[data-remove-performance-access]');
 const performanceId=performanceForm.elements.namedItem('id'),performanceSecret=performanceForm.elements.namedItem('secret');
 performanceId.value=performanceAccess.id;
 performanceSecret.required=!performanceAccess.secret;
 if(performanceAccess.secret)performanceSecret.placeholder='Сохранён на этом устройстве';
 const campaignButton=$('[data-promotion-campaign]');
 const archiveButton=$('[data-toggle-archived]');
 const includesArchive=()=>showArchived??(filters.to<dailyToday);
 archiveButton.onclick=()=>{showArchived=!includesArchive();draw();};
 const status=$('[data-promotion-status]'),accessNote=$('[data-query-access-note]');
 const queryResults=$('[data-query-results]'),dailyResults=$('[data-daily-results]');
 const cartChart=$('[data-promotion-cart-chart]');
 const dailySection=$('[data-promotion-section="daily"]'),dailyTabs=[...root.querySelectorAll('[data-promotion-view]')];
 const dailyScrollTops=new Map();
 const dailyPanel=id=>$(`#promotion-view-panel-${id}`);
 const activeScroll=()=>dailyPanel(dailyView)?.querySelector('.analytics-cluster-results');
 const dailyScrollObserver=window.ResizeObserver?new window.ResizeObserver(([entry])=>{
  if(entry?.contentRect.width>0)scrollToDailyTotal(entry.target);
 }):null;
 const product=()=>byId.get(filters.productId);
 const records=()=>new Map(getPromotion().products.map(entry=>[entry.id,entry]));
 const record=(id=filters.productId,saved=records())=>saved.get(id)??{id,rows:[],notes:[]};
 const campaignHistory=()=>{
  const snapshot=getPromotion().campaignHistory;
  return snapshot?.client===performanceAccess.id?snapshot:undefined;
 };
 const dailyReport=entry=>entry.performance?.client===performanceAccess.id?entry.performance:null;
 const productName=product=>[product.name,product.variantNote,product.sku].filter(Boolean).join(' · ');
 const credentialId=()=>String(getCredentials().ozonClient||'');
 const currentKey=()=>JSON.stringify([filters.productId,product()?.sku,latestQueries.from,latestQueries.to,credentialId()]);
 const samePeriod=entry=>entry.from===latestQueries.from&&entry.to===latestQueries.to;
 function message(text){status.textContent=text;status.hidden=!text;}
 function rememberDailyScroll(){
  if(dailySection.hidden)return;
  const scroll=activeScroll();
  if(scroll)dailyScrollTops.set(dailyView,scroll.scrollTop);
 }
 function scrollToDailyTotal(scroll){
  if(scroll)scroll.scrollLeft=Math.max(0,scroll.scrollWidth-scroll.clientWidth);
 }
 function restoreDailyScroll(){
  dailyScrollObserver?.disconnect();
  const scroll=activeScroll();
  if(scroll){
   scrollToDailyTotal(scroll);
   scroll.scrollTop=dailyScrollTops.get(dailyView)??0;
   dailyScrollObserver?.observe(scroll);
  }
 }
 function selectDailyView(next){
  if(next===dailyView){scrollToDailyTotal(activeScroll());return;}
  rememberDailyScroll();
  dailyView=state.dailyView=next;
  for(const tab of dailyTabs){
   const id=tab.dataset.promotionView,selected=id===next,panel=dailyPanel(id);
   tab.setAttribute('aria-selected',String(selected));
   tab.tabIndex=selected?0:-1;
   if(panel)panel.hidden=!selected;
  }
  restoreDailyScroll();
 }
 dailyTabs.forEach((tab,index)=>{
  tab.onclick=()=>selectDailyView(tab.dataset.promotionView);
  tab.onkeydown=event=>{
   const count=dailyTabs.length;
   const next={ArrowLeft:(index-1+count)%count,ArrowRight:(index+1)%count,Home:0,End:count-1}[event.key];
   if(!Number.isInteger(next))return;
   event.preventDefault();
   const target=dailyTabs[next];
   selectDailyView(target.dataset.promotionView);
   target.focus({preventScroll:true});
  };
 });
 function syncDailyToday(resetEnd=false){
  const previous=dailyToday;
  dailyToday=dayKey(now());
  from.max=to.max=dailyToday;
  if(resetEnd||filters.to===previous)filters.to=to.value=dailyToday;
  return dailyToday!==previous;
 }
 function remember(event){
  filters.from=from.value;
  filters.to=to.value;
  showArchived=null;
  if(event.target===from&&validFrom(filters.from)){
   try{window.localStorage.setItem(dailyFromKey,filters.from);}catch{}
  }
 }
 function draw(){
  rememberDailyScroll();
  const selected=product();
  const name=selected?productName(selected):'Выбрать товар';
  productButton.querySelector('span').textContent=name;
  productButton.title=name;
  productButton.disabled=!products.length||Boolean(pending);
  const noProduct=selected?'':products.length?'Выберите товар из «Себестоимости».':'Укажите артикул хотя бы для одного товара в «Себестоимости».';
  loadButton.disabled=!selected||Boolean(pending);
  productButton.parentElement.hidden=active==='daily';
  form.classList.toggle('promotion-daily-filters',active==='daily');
  form.querySelectorAll('[data-promotion-dates]').forEach(label=>label.hidden=active==='queries');
  manualText.disabled=manualSave.disabled=Boolean(pending);
  monthButton.disabled=performanceButton.disabled=Boolean(pending);
  const validLastDay=validFrom(filters.to)&&validFrom(filters.from)&&filters.to>=filters.from;
  lastDayButton.disabled=performanceButton.disabled||!validLastDay;
  lastDayButton.title=validLastDay?'Обновить статистику за '+dateLabel(filters.to):'';
  removePerformanceAccess.hidden=!performanceAccess.id;
  performanceForm.querySelectorAll('input,button').forEach(control=>control.disabled=Boolean(pending));
  from.disabled=to.disabled=Boolean(pending);
  root.querySelectorAll('[data-promotion-tab]').forEach(button=>{
   button.setAttribute('aria-pressed',String(button.dataset.promotionTab===active));
   button.disabled=Boolean(pending);
  });
  root.querySelectorAll('[data-promotion-section]').forEach(section=>section.hidden=section.dataset.promotionSection!==active);
  if(active==='daily'){
   const available=state.dailyCampaigns?.client===performanceAccess.id?state.dailyCampaigns.campaigns:campaignHistory()?.campaigns??[];
   const saved=records(),names=new Map(available.map(({id,title})=>[id,title])),campaignIds=new Set(names.keys());
   // Saved Performance rows remain visible even if the local product was removed.
   const entries=new Map(products.map(p=>[p.id,record(p.id,saved)]));
   const refreshed=new Set();
   for(const entry of saved.values()){
    const report=dailyReport(entry);
    if(!report)continue;
    if(report.rows.length||entry.notes.length)entries.set(entry.id,entry);
    for(const row of report.rows)if(row.skus)refreshed.add(campaignDay(row));
   }
   const groups=[...entries.values()].map(entry=>{
    const report=dailyReport(entry);
    const legacy=entry.rows.filter(row=>!refreshed.has(campaignDay(row)));
    const rows=report?mergeDailyRows(legacy,report.rows):legacy;
    for(const item of report?.campaigns??[])if(!names.get(item.id))names.set(item.id,item.title);
    for(const row of rows)campaignIds.add(row.campaignId);
    const local=byId.get(entry.id);
    const name=local?productName(local):'SKU Ozon '+(report?.lookup?.skus?.join(', ')||entry.id);
    return {entry,rows,name};
   });
   const grouped=groups.length!==1||!byId.has(groups[0].entry.id);
   for(const id of selectedCampaigns)campaignIds.add(id);
   const inPeriod=({day})=>day>=filters.from&&day<=filters.to;
   const periodRows=groups.flatMap(group=>group.rows.filter(inPeriod));
   const hidden=hiddenArchivedCampaigns(available,periodRows,filters);
   // For a report ending today, the current status takes priority over
   // historical clicks and late orders. Keep the unfiltered period totals.
   const archived=new Set(available.filter(c=>c.state==='CAMPAIGN_STATE_ARCHIVED').map(c=>c.id));
   const included=includesArchive();
   const archiveCount=[...archived].filter(id=>!hidden.has(id)).length;
   archiveButton.hidden=!archiveCount;
   archiveButton.disabled=Boolean(pending);
   archiveButton.textContent=(included?'Скрыть архивные':'Показать архивные')+' · '+archiveCount;
   archiveButton.title='Влияет на детализацию по кампаниям и товарам. Общие итоги включают все кампании.';
   if(!included)for(const id of archived)hidden.add(id);
   for(const id of hidden)campaignIds.delete(id);
   const effectiveSelection=new Set([...selectedCampaigns].filter(id=>!hidden.has(id)));
   const campaignName=id=>(names.get(id)?.trim()||'Без названия')+(archived.has(id)?' · Архив':'');
   campaignOptions=new Map([...campaignIds].sort().map(id=>[id,campaignName(id)+' · № '+id]));
   const selection=[...effectiveSelection].map(id=>campaignOptions.get(id));
   campaignButton.querySelector('span').textContent=selection.length>1?'Выбрано '+selection.length:selection[0]??'Все кампании';
   campaignButton.title=selection.join(', ')||'Все кампании';
   campaignButton.disabled=!campaignOptions.size||Boolean(pending);
   try{
    if(filters.to>dailyToday)throw Error('Дата окончания не может быть позже сегодняшней.');
    if(filters.from<performanceStart)throw Error('Статистика Performance API доступна с 1 февраля 2025 года.');
    const source='Ozon Performance API';
    const notices=[];
    if(state.performanceExtensionVersion===1&&filters.to>=shiftDay(dailyToday,-1)){
     notices.push('Для статистики за сегодня и вчера обновите расширение «Мастерская — Ozon Performance API» до версии 1.1.0.');
    }
    const campaignFiltered=effectiveSelection.size>0;
    const summary=promotionSummaryDays(periodRows);
    const detailGroups=groups.map(group=>({...group,rows:group.rows.filter(row=>!hidden.has(row.campaignId))}));
    const diagnostics=skuDetails(detailGroups,catalogueCheck,campaignOptions,byId,inPeriod,effectiveSelection);
    const visibleCampaigns=campaignFiltered?effectiveSelection:
     new Set([...available.filter(campaign=>campaign.state==='CAMPAIGN_STATE_RUNNING').map(campaign=>campaign.id),
      ...periodRows.filter(row=>!hidden.has(row.campaignId)).map(row=>row.campaignId)]);
    const campaigns=[...visibleCampaigns].sort().map(id=>[id,campaignName(id)]);
    const productGroups=detailGroups.map(({entry,rows,name})=>{
     const visibleRows=rows.filter(row=>inPeriod(row)&&(!campaignFiltered||effectiveSelection.has(row.campaignId)));
     return {
      id:entry.id,name,hasData:visibleRows.length>0,
      campaigns:[...new Set(visibleRows.map(row=>row.campaignId))].sort().map(id=>campaignOptions.get(id)),
      days:promotionDays(visibleRows,filters.from,filters.to),
      notes:new Map(entry.notes.filter(inPeriod).map(note=>[note.day,note]))
     };
    });
    const days=productGroups[0]?.days??promotionDays([],filters.from,filters.to);
    renderPromotionExport?.(dailyTabs[0].parentElement,{
     today:dailyToday,from:filters.from,to:filters.to,groups:detailGroups,byId,names,archived,selection:visibleCampaigns,message,
     metrics:dailyMetrics,aggregate:aggregateMetricValues,busy:Boolean(pending)
    });
    const chartMarkup=cartChartMarkup(days,summary);
    if(cartChart.innerHTML!==chartMarkup){
     cartChart.innerHTML=chartMarkup;
     cartChart.querySelectorAll('.promotion-cart-scroll').forEach(scrollToDailyTotal);
    }
    dailyResults.innerHTML=dailyMarkup(productGroups,{days,diagnostics,summary,campaigns,source,notices,busy:Boolean(pending),grouped,campaignFiltered,view:dailyView});
    restoreDailyScroll();
   }catch(error){
    root.querySelector('[data-promotion-excel]')?.remove();
    cartChart.replaceChildren();
    dailyResults.innerHTML=`<p class="analytics-empty">${esc(error.message)}</p>`;
   }
  }else{
   const key=currentKey(),denied=state.queryDenied===key;
   accessNote.hidden=!denied||Boolean(pending);
   const lists=(selected&&record().queryLists)||[];
   const saved=lists.find(samePeriod);
   const apiReport=state.queries?.key===key?state.queries.data:null;
   const apiOpen=queryResults.querySelector('details')?.open;
   queryResults.innerHTML=apiReport?(saved?.rows?
    `<details class="analytics-help promotion-import-help" ${apiOpen?'open':''}>
     <summary>Данные Seller API · ${display(apiReport.rows.length)} строк</summary>${queryMarkup(apiReport)}</details>`:
    queryMarkup(apiReport)):noProduct?
    `<p class="analytics-empty">${noProduct}</p>`:'';
   manualEntry.hidden=!selected;
   if(manualKey!==key){
    manualKey=key;
    pasted=false;
    manualText.value=saved?.rows?'':saved?.phrases.join('\n')||'';
   }
   manualResults.innerHTML=lists.map(pastedQueryMarkup).join('');
  }
 }
 form.onsubmit=event=>event.preventDefault();
 form.oninput=event=>{remember(event);message('');draw();};
 root.querySelectorAll('[data-promotion-tab]').forEach(button=>button.onclick=()=>{
  const next=button.dataset.promotionTab;
  if(next==='daily'&&active===next){refreshOnNewDay();return;}
  if(next==='daily')syncDailyToday(true);
  active=state.tab=next;message('');draw();
  maybeLoadActive();
 });
 productButton.onclick=()=>{
  if(active!=='queries'||dialog?.open)return;
  dialog=openFunnelProductPicker({button:productButton,products,selectedId:filters.productId,hydrateProductImages,onSelect:id=>{
   filters.productId=id;
   message('');draw();
   maybeLoadActive();
  }});
 };
 $('[data-promotion-api]').onclick=onOpenApi;
 campaignButton.onclick=()=>{
  if(dialog?.open)return;
  const modal=doc.createElement('dialog');
  dialog=modal;
  modal.className='marketplace-profit-picker funnel-product-picker promotion-campaign-dialog';
  modal.setAttribute('aria-labelledby','promotion-campaign-title');
  modal.innerHTML=`<form>
   <div class="modal-head"><h2 id="promotion-campaign-title">Выберите кампании</h2></div>
   <input type="search" aria-label="Найти кампанию" placeholder="Название или номер кампании" autofocus>
   <div class="marketplace-profit-targets">${[...campaignOptions].map(([id,label])=>`<label>
    <input type="checkbox" name="campaign" value="${esc(id)}" ${selectedCampaigns.has(id)?'checked':''}>
    <span>${esc(label)}</span>
   </label>`).join('')}</div>
   <p role="status" hidden>Кампании не найдены.</p>
   <div class="sync-actions"><button type="submit" class="primary">Применить</button>
    <button type="button" data-all-campaigns>Все кампании</button><button type="button" data-close-campaigns>Отмена</button></div>
  </form>`;
  const choices=[...modal.querySelectorAll('label')],search=modal.querySelector('input[type="search"]');
  search.oninput=()=>{
   const term=search.value.trim().toLocaleLowerCase('ru-RU');
   for(const choice of choices)choice.hidden=!choice.textContent.toLocaleLowerCase('ru-RU').includes(term);
   modal.querySelector('[role="status"]').hidden=choices.some(choice=>!choice.hidden);
  };
  function apply(ids){
   selectedCampaigns=new Set(ids);
   state.dailyCampaignFilter={client:performanceAccess.id,ids};
   modal.close();
   draw();
  }
  modal.querySelector('form').onsubmit=event=>{
   event.preventDefault();
   apply([...modal.querySelectorAll('input[name="campaign"]:checked')].map(input=>input.value));
  };
  modal.querySelector('[data-all-campaigns]').onclick=()=>apply([]);
  modal.querySelector('[data-close-campaigns]').onclick=()=>modal.close();
  modal.onclose=()=>{modal.remove();if(campaignButton.isConnected)campaignButton.focus({preventScroll:true});};
  doc.body.append(modal);
  modal.showModal();
 };

 const run=async(text,task)=>{
  if(disposed||pending||(active==='queries'&&!product()))return;
  pending=new AbortController();
  const {signal}=pending,credentials=getCredentials();
  const call=(op,body,extraSignal)=>{
   signal.throwIfAborted();
   return request('ozon',op,credentials,body,(url,options)=>fetch(url,{
    ...options,signal:AbortSignal.any([signal,extraSignal,options.signal].filter(Boolean))
   }));
  };
  message(text);draw();
  try{await task(call,signal);}
  catch(error){if(!disposed)message(redact(error.message,credentials));}
  finally{pending=null;if(!disposed)draw();}
 };
 const saveRecord=updated=>saveRecords([updated]);
 async function saveRecords(updates,history=getPromotion().campaignHistory){
  if(disposed)return false;
  const next=records();
  for(const entry of updates)next.set(entry.id,entry);
  if(await savePromotion({products:[...next.values()],...(history?{campaignHistory:history}:{})})===false)throw Error('Не удалось сохранить изменения.');
  return true;
 }

 const fetchQueries=()=>run('Загружаю поисковые запросы Ozon…',async(call,signal)=>{
  const key=currentKey(),article=product().sku.trim();
  const ids=await resolveOzonSkus(article,call);
  const data=await loadRecentOzonQueries(ids,today,call);
  signal.throwIfAborted();
  state.queryDenied=data?'':key;
  if(data)state.queries={key,data};
  message('');
 });
 function maybeLoadQueries(){
  if(disposed||pending)return;
  const credentials=getCredentials();
  if(active==='queries'&&product()&&credentials.ozonKey&&credentials.ozonClient){
   const key=currentKey();
   if(state.queries?.key!==key&&state.queryDenied!==key)fetchQueries();
  }
 }
 loadButton.onclick=fetchQueries;
 manualText.onpaste=event=>{
  pasted=true;
  const table=clipboardQueryTable(root.ownerDocument,event.clipboardData?.getData('text/html'));
  if(!table||table.length>queryTextLimit)return;
  event.preventDefault();
  manualText.value=table;
 };
 manualForm.onsubmit=event=>{
  event.preventDefault();
  return run('Сохраняю запросы…',async()=>{
   const {phrases,rows}=readPastedOzonQueries(manualText.value),original=record();
   const prior=original.queryLists?.find(samePeriod);
   const list={...latestQueries,phrases};
   if(pasted||rows||prior?.rows){
    const merged=new Map((prior?.phrases??[]).map(phrase=>[phraseKey(phrase),phrase]));
    for(const phrase of phrases)merged.set(phraseKey(phrase),phrase);
    list.phrases=[...merged.values()];
    if(rows||prior?.rows){
     const byPhrase=new Map(prior?.rows?.map(row=>[phraseKey(row.query),row]));
     for(const row of rows??[])byPhrase.set(phraseKey(row.query),row);
     list.rows=[...byPhrase.values()];
    }
   }
   if(list.phrases.join('\n').length>queryTextLimit)throw Error('Список запросов слишком длинный.');
   const queryLists=[...(original.queryLists??[]).filter(entry=>!samePeriod(entry)),list];
   if(!await saveRecord({...original,queryLists})||disposed)return;
   manualText.value=pasted||list.rows?'':list.phrases.join('\n');
   pasted=false;
   manualEntry.open=false;
   message('Список запросов сохранён.');
  });
 };

 // Limit a whole part, including polling and retries. A silent extension may never call back.
 async function downloadPerformance(controller,read){
  const {signal}=controller;
  let deadline,timeout,abort,stage;
  const cancelled=new Promise((_,reject)=>{
   abort=()=>reject(signal.reason);
   signal.addEventListener('abort',abort,{once:true});
  });
  function expire(){
   controller.abort(Object.assign(Error(`Статистика Ozon · ${stage} не завершена за ${performanceStageSeconds} с. Сохранённые данные не изменились. Повторите загрузку или сократите период.`),{code:'PERFORMANCE_TIMEOUT'}));
  }
  function tick(){
   const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
   if(!seconds)return expire();
   countdown.textContent=`До остановки ${seconds} с`;
  }
  function startStage(name){
   signal.throwIfAborted();
   stage=name;
   clearTimeout(timeout);
   deadline=Date.now()+performanceStageSeconds*1000;
   tick();
   timeout=setTimeout(expire,performanceStageSeconds*1000);
  }
  startStage('подготовка');
  const ticker=setInterval(tick,1000);
  window.addEventListener('focus',tick);
  doc.addEventListener('visibilitychange',tick);
  stopButton.onclick=()=>controller.abort(new DOMException('Загрузка остановлена. Сохранённые данные не изменились.','AbortError'));
  waitControls.hidden=false;
  try{
   return await Promise.race([read(startStage),cancelled]);
  }finally{
   clearTimeout(timeout);
   clearInterval(ticker);
   window.removeEventListener('focus',tick);
   doc.removeEventListener('visibilitychange',tick);
   signal.removeEventListener('abort',abort);
   stopButton.onclick=null;
   waitControls.hidden=true;
  }
 }

 const fetchPerformance=({day='',latest=false,incremental=false,newDay=false}={})=>{
  if(disposed||pending)return;
  if(syncDailyToday())draw();
  if(latest)day=filters.to;
  if(day&&(!validFrom(day)||day<filters.from||day>filters.to))return;
  if(!relayEnabled()&&(!performanceAccess.id||!performanceAccess.secret)){
   performanceSetup.open=true;
   performanceId.focus();
   message('Укажите доступ к Ozon Performance API.');
   return;
  }
  if(!form.reportValidity())return;
  if(filters.from>filters.to){message('Дата начала должна быть не позже даты окончания.');return;}
  const saved=records(),end=day||filters.to;
  const targets=products.map(product=>({id:product.id,article:product.sku.trim(),entry:record(product.id,saved)}));
  // The archive spans all campaigns. A single inactive or new SKU must not pull
  // the entire history into the automatic refresh of a previously loaded report.
  const cached=incremental?[...saved.values()].map(dailyReport).filter(Boolean):[];
  const yesterday=shiftDay(dailyToday,-1);
  const quick=incremental&&(newDay||cached.length>0)&&end>=yesterday;
  const includeYesterday=quick&&filters.from<=yesterday&&!cached.some(report=>report.rows.some(row=>row.day===end));
  const fromDay=day||(quick?(includeYesterday?yesterday:end):filters.from);
  const period={from:fromDay,to:end};
  const partialRange=Boolean(day||quick);
  const scope=partialRange?' за '+queryRange(period):'';
  let loadSignal;
  return run(partialRange?`Загружаю статистику Ozon${scope}…`:'Загружаю кампании из Ozon…',async(call,signal)=>{
   loadSignal=signal;
   const access=performanceAccess,ads=(operation,body,token)=>{
    signal.throwIfAborted();
    return requestPerformance(window,operation,body,token,signal,stage=>{
     message(`Ozon Performance · ${stage}. Нет ответа, повторяю запрос…`);
    });
   };
   const keys={...getCredentials()};
   const preferCopy=performanceRecovery&&!relayEnabled()&&!globalThis.Android;
   const verify=()=>{
    pending.signal.throwIfAborted();
    if(!preferCopy)return;
    const fresh=getCredentials(),ads=performanceCredentials(window);
    if(disposed||ads.id!==access.id||ads.secret!==access.secret||
      ['wbToken','ozonKey','ozonClient'].some(k=>keys[k]!==fresh[k]))
     throw Error('Кабинет изменился. Повторите загрузку.');
   };
   const days=dateRange(period.from,period.to);
   let listed,knownProducts,copy,result,missing=days,unfinished;
   const completedRows=[];
   try{
    result=await downloadPerformance(pending,async startStage=>{
    if(preferCopy&&period.from<dailyToday&&period.from>=performanceStart){
     try{
      copy=await performanceRecovery({period,keys,client:access.id,today:dailyToday,verify,progress:message});
     }catch{copy=null;}
     verify();
     if(copy){
      missing=days.filter(d=>!copy.covered.has(d));
      // A prepared snapshot may add campaign-days, never replace local observations.
      const savedDays=new Set();
      for(const entry of saved.values())for(const row of dailyReport(entry)?.rows??[])savedDays.add(campaignDay(row));
      copy.rows=copy.rows.filter(row=>!savedDays.has(campaignDay(row)));
      if(!missing.length)return {report:copy};
     }
     startStage('подготовка');
    }
    const link=await ads('ping',{});
    signal.throwIfAborted();
    if(![1,2].includes(link?.version))throw Error('Обновите расширение «Мастерская — Ozon Performance API».');
    state.performanceExtensionVersion=link.version;
    const options={signal,covered:copy?.covered,
     onPlan:jobs=>{unfinished=new Set(jobs);},onComplete:job=>unfinished.delete(job),
     onBatch:preferCopy?rows=>{if(!signal.aborted)completedRows.push(...rows);}:undefined,
     today:link.version>=2?dailyToday:undefined,allowArchiveFallback:!partialRange,onCampaigns:campaigns=>{
     listed=campaigns;
     if(!preferCopy)state.dailyCampaigns=campaignSnapshot(campaignHistory(),access.id,campaigns,dailyToday);
    },onProgress:(index,total,part)=>{
     startStage(`часть ${index} из ${total}`);
     message(`${part.recent?'Получаю статистику':'Запрашиваю архив'} Ozon за ${queryRange(part)} · часть ${index} из ${total}…`);
    }};
    // Seller names are optional. Start Performance independently and bound the
    // catalogue lookup even when a transport ignores its abort signal.
    const stats=loadOzonPerformance(null,period,access,ads,options);
    const timeout=AbortSignal.timeout(4000);
    const mapping=resolveOzonProductSkus(targets.map(target=>target.article),(op,body)=>call(op,body,timeout))
     .then(map=>knownProducts=map).catch(()=>null);
    const expired=new Promise(resolve=>timeout.addEventListener('abort',()=>resolve(null),{once:true}));
    const [report,byArticle]=await Promise.all([stats,Promise.race([mapping,expired])]);
    return {report,byArticle};
    });
   }catch(error){
    if(['EXTENSION_REQUIRED','PERFORMANCE_ACCESS_DENIED'].includes(error.code))performanceSetup.open=true;
    if(!preferCopy||(!copy&&!completedRows.length)||signal.aborted&&signal.reason?.code!=='PERFORMANCE_TIMEOUT')throw error;
    if(signal.aborted)pending=new AbortController();
    verify();
    result={byArticle:knownProducts,report:{...period,client:access.id,archived:0,rows:completedRows,
     campaigns:listed??[],limited:error.status===429,interrupted:true,
     lookup:{listed:listed?.length??0,clickCampaigns:listed?.length??0,requested:listed?.length??0,
      productRows:completedRows.length,matchedRows:completedRows.length,unavailable:[]}}};
   }
   const {report,byArticle}=result;
   verify();
   if(preferCopy){
    if(copy&&report!==copy){
     report.rows.push(...copy.rows);
     const ids=new Set(report.campaigns.map(c=>c.id));
     report.campaigns.push(...copy.campaigns.filter(c=>!ids.has(c.id)));
     report.lookup.productRows+=copy.rows.length;
     report.lookup.matchedRows+=copy.rows.length;
     report.copyNotice=copy.copyNotice;
    }
    const campaigns=listed??copy?.campaigns;
    if(listed||campaigns&&copy.campaignDate===dailyToday)
     state.dailyCampaigns=campaignSnapshot(campaignHistory(),access.id,campaigns,dailyToday);
    if(report.interrupted||report.limited||report.lookup.unavailable.length){
     const left=unfinished?.size?[...unfinished]:null;
     const gaps=missing.filter(d=>!left||left.some(job=>job.from<=d&&d<=job.to));
     report.copyNotice=[report.copyNotice,'Частичные данные. Не удалось обновить полностью: '+gaps.join(', ')+'.'].filter(Boolean).join(' ');
    }
   }
   catalogueCheck=byArticle?targets.filter(target=>!byArticle.has(target.article)):null;
   const mapped=targets.map(({id,article})=>({
    id,skus:byArticle?.get(article)??[]
   }));
   // A previous association can still identify a retired SKU. A current
   // Seller match always takes precedence over a historical association.
   for(const {id,entry} of targets){
    const skus=dailyReport(entry)?.lookup?.skus;
    if(skus?.length)mapped.push({id,skus});
   }
   const reports=groupCampaignProducts(report,mapped);
   const updates=[];
   // Each refreshed campaign/day replaces its previous SKU allocation. Empty
   // replies and unavailable campaigns leave their saved history untouched.
   const refreshed=new Set(report.rows.map(campaignDay));
   for(const id of new Set([...saved.keys(),...reports.keys()])){
    const entry=record(id,saved),old=dailyReport(entry),received=reports.get(id);
    const incoming=new Set(received?.rows.map(campaignDay));
    const rows=old?.rows.filter(row=>!refreshed.has(campaignDay(row))||incoming.has(campaignDay(row)));
    const previous=old&&{...old,rows};
    if(received)updates.push({...entry,performance:mergeDailyReport(previous,received,partialRange)});
    else if(old&&rows.length!==old.rows.length)updates.push({...entry,performance:previous});
   }
   const history=state.dailyCampaigns??campaignHistory();
   const historyChanged=saved.size&&JSON.stringify(history)!==JSON.stringify(campaignHistory());
   if((updates.length||historyChanged)&&(!await saveRecords(updates,history)||disposed))return;
   const unavailable=report.lookup.unavailable;
   const problem=report.limited?'Достигнут лимит отчётов Ozon. Доступны только полученные данные.':
    unavailable.length?`Часть статистики недоступна · кампании № ${unavailable.join(', ')}.`:'';
   const preserved=!updates.length&&[...saved.values()].some(entry=>dailyReport(entry)?.rows.length||entry.rows.length);
   if(copy&&report===copy&&!updates.length&&preserved){
    message(copy.copyNotice+' Сохранённая статистика оставлена без изменений.');
    return;
   }
   const outcome=reports.size?`Статистика Ozon${scope} ${unavailable.length||report.interrupted||report.limited?'обновлена частично.':'обновлена.'}`:
    `За ${queryRange(period)} обновление не получено.`;
   message([report.copyNotice,outcome,problem||(!reports.size?dailyEmptyReason(report):''),
    preserved?'Ранее загруженная статистика сохранена.':''].filter(Boolean).join(' '));
  }).finally(()=>{
   if(incremental&&loadSignal?.reason?.name!=='AbortError'&&dailyToday!==dayKey(now()))refreshOnNewDay();
  });
 };

 function maybeLoadActive(){
  if(active==='queries'){maybeLoadQueries();return;}
  if(disposed||pending||!performanceAccess.id||!performanceAccess.secret)return;
  return fetchPerformance({incremental:true});
 }
 function refreshOnNewDay(){
  if(doc.visibilityState!=='visible'||root.hidden||active!=='daily'||disposed||pending||dialog?.open)return;
  const throughToday=filters.to===dailyToday;
  if(!syncDailyToday())return;
  draw();
  if(throughToday&&performanceAccess.id&&performanceAccess.secret)fetchPerformance({incremental:true,newDay:true});
 }
 performanceButton.onclick=()=>fetchPerformance();
 lastDayButton.onclick=()=>{
  if(!lastDayButton.disabled)return fetchPerformance({latest:true});
 };
 performanceForm.onsubmit=event=>{
  event.preventDefault();
  const id=performanceId.value.trim();
  const secret=performanceSecret.value.trim()||(id===performanceAccess.id?performanceAccess.secret:'');
  if(!id||!secret||/\s/.test(id)||/\s/.test(secret)){
   message('Введите Client ID и Client Secret из Ozon Performance API.');
   return;
  }
  try{savePerformanceCredentials(window,{id,secret});}
  catch{message('Браузер не разрешил сохранить доступ к Performance API.');return;}
  if(id!==performanceAccess.id){
   showArchived=null;
   selectedCampaigns.clear();
   delete state.dailyCampaignFilter;
   catalogueCheck=undefined;
   delete state.dailyCampaigns;
  }
  performanceAccess={id,secret};
  performanceSecret.value='';
  performanceSecret.required=false;
  performanceSecret.placeholder='Сохранён на этом устройстве';
  performanceSetup.open=false;
  return fetchPerformance({incremental:true});
 };
 removePerformanceAccess.onclick=async()=>{
  if(!await confirmAction('Удалить сохранённые Client ID и Client Secret с этого устройства?',{
   title:'Удалить доступ к Performance API',accept:'Удалить',document:doc
  })||disposed||pending)return;
  try{savePerformanceCredentials(window,{});}
  catch{message('Браузер не разрешил удалить сохранённый доступ.');return;}
  performanceAccess={id:'',secret:''};
  showArchived=null;
  selectedCampaigns.clear();
  delete state.dailyCampaignFilter;
  catalogueCheck=undefined;
  delete state.dailyCampaigns;
  performanceId.value=performanceSecret.value=performanceSecret.placeholder='';
  performanceSecret.required=true;
  message('Доступ к Performance API удалён с устройства.');
  draw();
 };

 dailyResults.onclick=async event=>{
  if(dialog?.open||pending)return;
  const refresh=event.target.closest('[data-refresh-performance-day]');
  if(refresh){
   const day=refresh.dataset.refreshPerformanceDay,wasFocused=doc.activeElement===refresh;
   const table=refresh.closest('[data-promotion-table]').dataset.promotionTable;
   await fetchPerformance({day});
   if(wasFocused&&!disposed&&doc.activeElement===doc.body){
    dailyResults.querySelector(`[data-promotion-table="${table}"] [data-refresh-performance-day="${day}"]`)?.focus({preventScroll:true});
   }
   return;
  }
  const button=event.target.closest('[data-promotion-note]');
  if(!button)return;
  const id=button.closest('[data-promotion-rows]')?.dataset.promotionRows??products[0].id;
  const day=button.dataset.promotionNote,note=record(id).notes.find(entry=>entry.day===day);
  const modal=doc.createElement('dialog');
  dialog=modal;
  modal.className='promotion-note-dialog';
  modal.setAttribute('aria-labelledby','promotion-note-title');
  modal.innerHTML=`<form>
   <div class="modal-head"><h2 id="promotion-note-title">Заметка за ${dateLabel(day)}</h2></div>
   <label>Что изменилось<textarea name="text" rows="4" maxlength="${promotionNoteLimit}" required autofocus placeholder="Например, поднял ставку с 8 до 10 ₽">${esc(note?.text)}</textarea></label>
   <label>Время изменения по Москве<input name="time" type="time" value="${note?.time??''}"></label>
   <p role="status"></p>
   <div class="sync-actions"><button type="submit" class="primary">Сохранить заметку</button>
    ${note?'<button type="button" data-delete-note>Удалить</button>':''}<button type="button" data-close-note>Отмена</button></div>
  </form>`;
  const noteForm=modal.querySelector('form'),noteStatus=modal.querySelector('[role="status"]');
  let saving=false;
  async function commit(next){
   if(saving)return;
   saving=true;
   const controls=noteForm.querySelectorAll('button,input,textarea');
   controls.forEach(control=>control.disabled=true);
   try{
    const original=record(id);
    const notes=original.notes.filter(entry=>entry.day!==day);
    if(next)notes.push(next);
    if(await saveRecord({...original,notes})&&!disposed){
     modal.close();draw();
     const group=[...dailyResults.querySelectorAll('[data-promotion-rows]')].find(row=>row.dataset.promotionRows===id);
     (group??dailyResults).querySelector(`[data-promotion-note="${day}"]`)?.focus({preventScroll:true});
    }
   }catch(error){noteStatus.textContent=error.message;}
   finally{saving=false;controls.forEach(control=>control.disabled=false);}
  }
  noteForm.onsubmit=event=>{
   event.preventDefault();
   const text=noteForm.elements.text.value.trim();
   if(!text){noteStatus.textContent='Напишите, что изменилось.';return;}
   return commit({day,text,time:noteForm.elements.time.value});
  };
  modal.querySelector('[data-close-note]').onclick=()=>modal.close();
  const remove=modal.querySelector('[data-delete-note]');
  if(remove)remove.onclick=async()=>{
   if(await confirmAction('Удалить заметку за '+dateLabel(day)+'?',{title:'Удалить заметку',accept:'Удалить',document:doc})&&!disposed&&modal.open)await commit(null);
  };
  modal.oncancel=event=>{if(saving)event.preventDefault();};
  modal.onclose=()=>{modal.remove();if(button.isConnected)button.focus({preventScroll:true});};
  doc.body.append(modal);
  modal.showModal();
 };
 draw();
 queueMicrotask(maybeLoadActive);
 function reportShown(){
  if(active==='daily'&&dailyToday!==dayKey(now()))refreshOnNewDay();
  else draw();
 }
 root.addEventListener('workshop:report-shown',reportShown);
 doc.addEventListener('visibilitychange',refreshOnNewDay);
 window.addEventListener('focus',refreshOnNewDay);
 return ()=>{
  disposed=true;
  root.removeEventListener('workshop:report-shown',reportShown);
  dailyScrollObserver?.disconnect();
  doc.removeEventListener('visibilitychange',refreshOnNewDay);
  window.removeEventListener('focus',refreshOnNewDay);
  pending?.abort();
  if(dialog?.open)dialog.close();
  dialog?.remove();
 };
}
