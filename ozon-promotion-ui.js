import {marketRequest,redact} from './marketplace-api.js?v=0.2.418';
import {dayKey,validDay} from './ozon-analytics.js?v=0.2.392';
import {openFunnelProductPicker,resolveOzonSkus} from './sales-funnel.js?v=0.2.418';
import {actionIcon,confirmAction} from './listing-fields.js?v=0.2.433';
import {loadRecentOzonQueries,promotionDays,promotionNoteLimit,queryTextLimit,readPastedOzonQueries,recentQueryPeriod,sellerQueriesPerSku,shiftDay} from './ozon-promotion.js?v=0.2.430';
import {loadOzonPerformance,performanceCredentials,performanceRequest,performanceStart,savePerformanceCredentials} from './ozon-performance.js?v=0.2.430';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const formatNumber=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const dateLabel=day=>day.split('-').reverse().join('.');
const display=(value,unit='')=>value==null?'—':formatNumber.format(value)+(unit?' '+unit:'');
const ratio=(a,b,scale=1)=>a!=null&&b>0?a/b*scale:null;
const tabLabels={queries:'Поисковые запросы',daily:'Оплата за клик по дням'};
const queryRange=({from,to})=>to&&to!==from?dateLabel(from)+' — '+dateLabel(to):dateLabel(from);
const phraseKey=phrase=>phrase.toLocaleLowerCase('ru-RU');
const sellerSearchUrl='https://seller.ozon.ru/app/analytics-search/search-results/apz';
const dailyFromKey='workshop-ozon-promotion-from-v1';

const dailyMetrics=[
 ['Показы',m=>m.views],['Клики',m=>m.clicks],['CTR',m=>ratio(m.clicks,m.views,100),'%'],
 ['Добавили в корзину',m=>m.cart],['Расход с НДС',m=>m.expense,'₽'],
 ['Средняя цена клика',m=>ratio(m.expense,m.clicks),'₽','asc'],
 ['Заказы из рекламы',m=>m.orders],['Продажи из рекламы',m=>m.sales,'₽'],
 ['Заказы других вариантов',m=>m.modelOrders],['Продажи других вариантов',m=>m.modelSales,'₽'],
 ['Заказано на сумму',m=>m.totalSales,'₽'],
 ['Цена добавления в корзину',m=>ratio(m.expense,m.cart),'₽','asc'],['Цена заказа',m=>ratio(m.expense,m.orders),'₽','asc'],
 ['ДРР по продажам товара',m=>ratio(m.expense,m.sales,100),'%','asc'],['Общий ДРР',m=>ratio(m.expense,m.totalSales,100),'%','asc']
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
 if(!lookup.matchedRows)return 'В отчётах кампаний есть данные по другим SKU. Сверьте SKU выбранного товара с товаром в кампании Ozon.';
 return 'Ozon вернул строки выбранного товара с пустыми показателями.';
}

function mergeDailyRows(saved,received){
 const key=row=>row.campaignId+'/'+row.day;
 const rows=new Map(saved.map(row=>[key(row),row]));
 for(const row of received){
  const id=key(row),previous=rows.get(id);
  rows.set(id,previous?{...previous,...Object.fromEntries(Object.entries(row).filter(([,value])=>value!==null))}:row);
 }
 return [...rows.values()];
}

function mergeDailyReport(saved,received,singleDay){
 if(!saved?.rows.length||saved.client!==received.client)return received;
 const campaigns=new Map(saved.campaigns.map(item=>[item.id,item]));
 for(const item of received.campaigns){
  if(item.title||!campaigns.has(item.id))campaigns.set(item.id,item);
 }
 return {
  ...received,
  from:saved.from<received.from?saved.from:received.from,
  to:saved.to>received.to?saved.to:received.to,
  lastRequest:singleDay?(saved.lastRequest??{from:saved.from,to:saved.to}):{from:received.from,to:received.to},
  ...(singleDay?{lookup:saved.lookup,archived:saved.archived}:{}),
  rows:mergeDailyRows(saved.rows,received.rows),
  campaigns:[...campaigns.values()]
 };
}

function dailyRank(values,order){
 const last=values.at(-1);
 if(!Number.isFinite(last))return '';
 const comparable=values.filter(Number.isFinite);
 if(comparable.length<2)return '';
 const lastText=formatNumber.format(last);
 const ahead=comparable.filter(value=>(order==='asc'?value<last:value>last)&&formatNumber.format(value)!==lastText).length;
 const direction=order==='asc'?'от меньшего к большему':'от большего к меньшему';
 return `<span class="promotion-day-rank" title="Место среди дней с данными · ${direction}">${ahead+1}-е из ${comparable.length}</span>`;
}

function dailyMarkup(days,notes,source,notices,busy){
 const byDay=new Map(notes.map(note=>[note.day,note]));
 const count=days.filter(day=>day.metrics).length;
 const lastIndex=days.length-1;
 const rows=dailyMetrics.map(([label,measure,unit,order])=>{
  const values=days.map(({metrics})=>metrics?measure(metrics):null);
  return {label,unit,values,rank:dailyRank(values,order)};
 });
 return `<p class="promotion-caption">${source?esc(source)+' · ':''}Данные за ${count} из ${days.length} дней · «—» означает, что показателя нет</p>
 ${rows.some(({rank})=>rank)?'<p class="promotion-caption">Место последнего дня среди дней с данными. Цены и ДРР сравниваются от меньшего к большему.</p>':''}
 ${notices.map(notice=>`<p class="analytics-status promotion-status">${esc(notice)}</p>`).join('')}
 <div class="analytics-cluster-results promotion-daily-scroll" role="region" aria-label="Оплата за клик по дням" tabindex="0">
  <table class="analytics-cluster-table promotion-daily-table">
   <thead><tr><th scope="col">Показатель</th>${days.map(({day},index)=>{
    const note=byDay.get(day);
    const refreshLabel='Обновить статистику за '+dateLabel(day);
    return `<th scope="col"${index===lastIndex?' class="promotion-last-day"':''}><div class="promotion-day-heading">
     <time datetime="${day}">${dateLabel(day)}</time>
     <button type="button" class="icon-action" data-refresh-performance-day="${day}"
      aria-label="${refreshLabel}" title="${refreshLabel}" ${busy?'disabled':''}>${actionIcon('refresh')}</button>
    </div>
     <button type="button" class="promotion-note${note?' has-note':''}" data-promotion-note="${day}"
      aria-label="${note?'Редактировать':'Добавить'} заметку за ${dateLabel(day)}" ${note?`aria-describedby="promotion-note-${day}" title="${esc(note.text)}"`:''}>
      ${note?`${note.time?`<small>${note.time} МСК</small>`:''}<span id="promotion-note-${day}">${esc(note.text)}</span>`:'＋ Заметка'}
     </button></th>`;
   }).join('')}</tr></thead>
   <tbody>${rows.map(({label,unit,values,rank})=>`<tr><th scope="row">${label}</th>
    ${values.map((value,index)=>{
     const number=display(value,unit);
     if(index!==lastIndex)return `<td>${number}</td>`;
     return `<td class="promotion-last-day"><span class="promotion-day-number">${number}</span>${rank?' '+rank:''}</td>`;
    }).join('')}</tr>`).join('')}</tbody>
  </table>
 </div>`;
}

export function mountOzonPromotion({root,state,getProducts,getSelectedProductId,hydrateProductImages,getCredentials,
 getPromotion,savePromotion,onOpenApi,request=marketRequest,requestPerformance=performanceRequest,now=()=>new Date()}){
 const doc=root.ownerDocument,window=doc.defaultView;
 const today=dayKey(now());
 let dailyToday=today;
 const latestQueries=recentQueryPeriod(today);
 const products=getProducts().filter(product=>product.sku?.trim());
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
 let active=state.tab??'queries',campaign='',pending,dialog,disposed=false,manualKey,pasted=false;
 let performanceAccess=performanceCredentials(window);
 const attemptedDaily=new Set();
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
  <p class="analytics-status promotion-status" data-promotion-status role="status" hidden></p>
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
    <button type="button" data-refresh-performance-last>Обновить последний день</button>
    <label>Кампания<select class="ui-select" data-promotion-campaign></select></label>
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
   <div data-daily-results></div>
  </div>
 </section>`;
 const $=selector=>root.querySelector(selector);
 const form=$('[data-promotion-filters]'),from=form.elements.from,to=form.elements.to;
 const productButton=$('[data-promotion-product]'),loadButton=$('[data-load-queries]');
 const manualEntry=$('[data-manual-queries]'),manualForm=$('[data-manual-query-form]');
 const manualText=manualForm.elements.phrases,manualSave=manualForm.querySelector('button'),manualResults=$('[data-manual-query-results]');
 const performanceButton=$('[data-load-performance]'),performanceSetup=$('[data-performance-setup]');
 const lastDayButton=$('[data-refresh-performance-last]');
 const performanceForm=$('[data-performance-credentials]'),removePerformanceAccess=$('[data-remove-performance-access]');
 const performanceId=performanceForm.elements.namedItem('id'),performanceSecret=performanceForm.elements.namedItem('secret');
 performanceId.value=performanceAccess.id;
 performanceSecret.required=!performanceAccess.secret;
 if(performanceAccess.secret)performanceSecret.placeholder='Сохранён на этом устройстве';
 const campaignSelect=$('[data-promotion-campaign]');
 const status=$('[data-promotion-status]'),accessNote=$('[data-query-access-note]');
 const queryResults=$('[data-query-results]'),dailyResults=$('[data-daily-results]');
 const product=()=>byId.get(filters.productId);
 const record=()=>getPromotion().products.find(entry=>entry.id===filters.productId)??{id:filters.productId,rows:[],notes:[]};
 const dailyReport=()=>record().performance?.client===performanceAccess.id?record().performance:null;
 const dailyKey=()=>JSON.stringify([filters.productId,product()?.sku,filters.from,filters.to,performanceAccess.id]);
 const credentialId=()=>String(getCredentials().ozonClient||'');
 const currentKey=()=>JSON.stringify([filters.productId,product()?.sku,latestQueries.from,latestQueries.to,credentialId()]);
 const samePeriod=entry=>entry.from===latestQueries.from&&entry.to===latestQueries.to;
 function message(text){status.textContent=text;status.hidden=!text;}
 function remember(event){
  filters.from=from.value;
  filters.to=to.value;
  if(event.target===from&&validFrom(filters.from)){
   try{window.localStorage.setItem(dailyFromKey,filters.from);}catch{}
  }
 }
 function draw(){
  const selected=product();
  const name=selected?[selected.name,selected.variantNote,selected.sku].filter(Boolean).join(' · '):'Выбрать товар';
  productButton.querySelector('span').textContent=name;
  productButton.title=name;
  productButton.disabled=!products.length||Boolean(pending);
  const noProduct=selected?'':products.length?'Выберите товар из «Себестоимости».':'Укажите артикул хотя бы для одного товара в «Себестоимости».';
  loadButton.disabled=!selected||Boolean(pending);
  form.classList.toggle('promotion-query-filters',active==='queries');
  form.querySelectorAll('[data-promotion-dates]').forEach(label=>label.hidden=active==='queries');
  manualText.disabled=manualSave.disabled=Boolean(pending);
  performanceButton.disabled=!selected||Boolean(pending);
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
   if(noProduct){dailyResults.innerHTML=`<p class="analytics-empty">${noProduct}</p>`;return;}
   const report=dailyReport(),previous=record();
   const rows=report?mergeDailyRows(previous.rows,report.rows):previous.rows;
   const names=new Map((report?.campaigns??[]).map(({id,title})=>[id,title]));
   const campaigns=[...new Set(rows.filter(row=>row.day>=filters.from&&row.day<=filters.to).map(row=>row.campaignId))].sort();
   if(!campaigns.includes(campaign))campaign='';
   campaignSelect.replaceChildren(new window.Option('Все кампании',''),...campaigns.map(id=>
    new window.Option(names.get(id)?names.get(id)+' · № '+id:'Кампания № '+id,id)));
   campaignSelect.value=campaign;
   campaignSelect.disabled=!campaigns.length||Boolean(pending);
   try{
    if(filters.to>dailyToday)throw Error('Дата окончания не может быть позже сегодняшней.');
    if(filters.from<performanceStart)throw Error('Статистика Performance API доступна с 1 февраля 2025 года.');
    const archiveNote=report?.archived?' · Архивных кампаний пропущено '+report.archived:'';
    const lookup=report?.lookup;
    const stats=lookup?` · SKU ${lookup.skus.join(', ')} · Запрошено кампаний ${lookup.requested}`:'';
    const source=report?'Ozon Performance API · '+queryRange(report)+stats+archiveNote:rows.length?'Ранее сохранённые данные':'';
    const notices=[];
    const lastRequest=report?.lastRequest??report;
    if(lastRequest&&lastRequest.from<=filters.from&&lastRequest.to>=filters.to){
     if(!rows.length&&!lookup?.unavailable?.length){
      const reason=dailyEmptyReason(report);
      if(reason)notices.push(reason);
     }
     if(lookup?.unavailable?.length){
      notices.push(`Часть статистики недоступна · кампании № ${lookup.unavailable.join(', ')}.`);
     }
    }
    if(state.performanceExtensionVersion===1&&filters.to>=shiftDay(dailyToday,-1)){
     notices.push('Для статистики за сегодня и вчера обновите расширение «Мастерская — Ozon Performance API» до версии 1.1.0.');
    }
    const previousScroll=dailyResults.querySelector('.promotion-daily-scroll');
    const scrollLeft=previousScroll?.scrollLeft||0,scrollTop=previousScroll?.scrollTop||0;
    dailyResults.innerHTML=dailyMarkup(promotionDays(rows,filters.from,filters.to,campaign),previous.notes,source,notices,Boolean(pending));
    const scroll=dailyResults.querySelector('.promotion-daily-scroll');
    scroll.scrollLeft=scrollLeft;
    scroll.scrollTop=scrollTop;
   }catch(error){dailyResults.innerHTML=`<p class="analytics-empty">${esc(error.message)}</p>`;}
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
  if(next==='daily'&&active!==next){
   dailyToday=dayKey(now());
   filters.to=to.value=dailyToday;
   from.max=to.max=dailyToday;
  }
  active=state.tab=next;message('');draw();
  maybeLoadActive();
 });
 productButton.onclick=()=>{
  if(dialog?.open)return;
  dialog=openFunnelProductPicker({button:productButton,products,selectedId:filters.productId,hydrateProductImages,onSelect:id=>{
   filters.productId=id;campaign='';message('');draw();
   maybeLoadActive();
  }});
 };
 $('[data-promotion-api]').onclick=onOpenApi;
 campaignSelect.onchange=()=>{campaign=campaignSelect.value;draw();};

 const run=async(text,task)=>{
  if(disposed||pending||!product())return;
  pending=new AbortController();
  const {signal}=pending,credentials=getCredentials();
  const call=(op,body)=>{
   signal.throwIfAborted();
   return request('ozon',op,credentials,body,(url,options)=>fetch(url,{
    ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
   }));
  };
  message(text);draw();
  try{await task(call,signal);}
  catch(error){if(!disposed)message(redact(error.message,credentials));}
  finally{pending=null;if(!disposed)draw();}
 };
 async function saveRecord(updated){
  if(disposed)return false;
  const data=getPromotion();
  const next={products:[...data.products.filter(entry=>entry.id!==updated.id),updated]};
  if(await savePromotion(next)===false)throw Error('Не удалось сохранить изменения.');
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

 const fetchPerformance=(day='')=>{
  if(day&&(!validFrom(day)||day<filters.from||day>filters.to))return;
  if(!performanceAccess.id||!performanceAccess.secret){
   performanceSetup.open=true;
   performanceId.focus();
   message('Укажите доступ к Ozon Performance API.');
   return;
  }
  if(!form.reportValidity())return;
  const scope=day?' за '+dateLabel(day):'';
  return run(day?`Загружаю статистику Ozon${scope}…`:'Загружаю кампании из Ozon…',async(call,signal)=>{
   const period=day?{from:day,to:day}:{from:filters.from,to:filters.to};
   const access=performanceAccess;
   if(!day)attemptedDaily.add(dailyKey());
   const ads=(operation,body,token)=>requestPerformance(window,operation,body,token,signal);
   let report;
   try{
    const link=await ads('ping',{});
    if(![1,2].includes(link?.version))throw Error('Обновите расширение «Мастерская — Ozon Performance API».');
    state.performanceExtensionVersion=link.version;
    const ids=await resolveOzonSkus(product().sku.trim(),call);
    report=await loadOzonPerformance(ids,period,access,ads,{signal,today:link.version>=2?dailyToday:undefined,onProgress:(index,total)=>{
     message(`Получаю статистику Ozon${scope} · часть ${index} из ${total}…`);
    }});
   }catch(error){
    if(['EXTENSION_REQUIRED','PERFORMANCE_ACCESS_DENIED'].includes(error.code))performanceSetup.open=true;
    throw error;
   }
   signal.throwIfAborted();
   const previous=record(),saved=previous.performance;
   const hasSaved=saved?.rows.length||previous.rows.length;
   const unavailable=report.lookup?.unavailable;
   if(!report.rows.length&&(hasSaved||day)){
    const reason=unavailable?.length
     ? `Часть статистики недоступна · кампании № ${unavailable.join(', ')}.`
     : dailyEmptyReason(report);
    const prefix=day?`За ${dateLabel(day)} обновление не получено. `:'';
    message(prefix+reason+(hasSaved?' Ранее загруженная статистика сохранена.':''));
    return;
   }
   if(!await saveRecord({...previous,performance:mergeDailyReport(saved,report,Boolean(day))})||disposed)return;
   if(day)message(`Статистика Ozon${scope} ${unavailable?.length?'обновлена частично.':'обновлена.'}`);
   else message(report.rows.length?'Статистика Ozon обновлена.':'');
  });
 };
 function maybeLoadActive(){
  if(active==='queries'){maybeLoadQueries();return;}
  if(disposed||pending||!product()||!performanceAccess.id||!performanceAccess.secret||attemptedDaily.has(dailyKey()))return;
  const report=dailyReport();
  const lastRequest=report?.lastRequest??report;
  if(!report||(!report.lookup?.unavailable&&!report.rows.length)||lastRequest.from>filters.from||lastRequest.to<filters.to)fetchPerformance();
 }
 performanceButton.onclick=()=>fetchPerformance();
 lastDayButton.onclick=()=>{
  if(!lastDayButton.disabled)return fetchPerformance(filters.to);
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
  performanceAccess={id,secret};
  performanceSecret.value='';
  performanceSecret.required=false;
  performanceSecret.placeholder='Сохранён на этом устройстве';
  performanceSetup.open=false;
  return fetchPerformance();
 };
 removePerformanceAccess.onclick=async()=>{
  if(!await confirmAction('Удалить сохранённые Client ID и Client Secret с этого устройства?',{
   title:'Удалить доступ к Performance API',accept:'Удалить',document:doc
  })||disposed||pending)return;
  try{savePerformanceCredentials(window,{});}
  catch{message('Браузер не разрешил удалить сохранённый доступ.');return;}
  performanceAccess={id:'',secret:''};
  performanceId.value=performanceSecret.value=performanceSecret.placeholder='';
  performanceSecret.required=true;
  attemptedDaily.clear();
  message('Доступ к Performance API удалён с устройства.');
  draw();
 };

 dailyResults.onclick=async event=>{
  if(dialog?.open||pending)return;
  const refresh=event.target.closest('[data-refresh-performance-day]');
  if(refresh){
   const day=refresh.dataset.refreshPerformanceDay,wasFocused=doc.activeElement===refresh;
   await fetchPerformance(day);
   if(wasFocused&&!disposed&&doc.activeElement===doc.body){
    dailyResults.querySelector(`[data-refresh-performance-day="${day}"]`)?.focus({preventScroll:true});
   }
   return;
  }
  const button=event.target.closest('[data-promotion-note]');
  if(!button)return;
  const day=button.dataset.promotionNote,note=record().notes.find(entry=>entry.day===day);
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
    const original=record();
    const notes=original.notes.filter(entry=>entry.day!==day);
    if(next)notes.push(next);
    if(await saveRecord({...original,notes})&&!disposed){
     modal.close();draw();dailyResults.querySelector(`[data-promotion-note="${day}"]`)?.focus({preventScroll:true});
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
 return ()=>{disposed=true;pending?.abort();if(dialog?.open)dialog.close();dialog?.remove();};
}
