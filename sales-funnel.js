import {marketRequest,readAllWBCards,redact} from './marketplace-api.js?v=0.2.405';
import {dayKey,validDay} from './ozon-analytics.js?v=0.2.392';
import {bindTablePhotos,tableProductPhoto} from './marketplace-metrics.js?v=0.2.392';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';

const platformNames={wb:'Wildberries',ozon:'Ozon'};
const figureLabels=[
 ['impressions','Показы в поиске и категории'],
 ['opens','Открыли карточку'],
 ['cart','Добавили в корзину'],
 ['cartRate','Конверсия в корзину','percent'],
 ['wishlist','Добавили в отложенные'],
 ['ordered','Заказали, шт.'],
 ['orderRate','Конверсия в заказ','percent'],
 ['orderSum','Сумма заказов','money'],
 ['bought','Выкупили, шт.'],
 ['buyoutRate','Процент выкупа','percent'],
 ['buyoutSum','Сумма выкупов','money'],
 ['cancelled','Отменили и вернули, шт.'],
 ['cancelSum','Сумма отмен и возвратов','money'],
 ['delivered','Доставили, шт.'],
 ['returned','Вернули, шт.']
];
const wbMetrics={opens:'openCount',cart:'cartCount',wishlist:'addToWishlist',ordered:'orderCount',
 orderSum:'orderSum',bought:'buyoutCount',buyoutSum:'buyoutSum',cancelled:'cancelCount',cancelSum:'cancelSum',share:'shareOrderPercent'};
const wbConversions={cartRate:['addToCartPercent','cart','opens'],
 orderRate:['cartToOrderPercent','ordered','cart'],buyoutRate:['buyoutPercent','bought','bought','cancelled']};
const wbColumns=[['share','Доля в выручке','percent'],...figureLabels.filter(([key])=>Object.hasOwn(wbMetrics,key)||Object.hasOwn(wbConversions,key))];
const ozonBasicMetrics={ordered:'ordered_units'};
const ozonExtendedMetrics={...ozonBasicMetrics,impressions:'hits_view_search',opens:'hits_view_pdp',
 cart:'hits_tocart',delivered:'delivered_units',returned:'returns'};
const format=new Intl.NumberFormat('ru-RU');
const dateLabel=day=>day.split('-').reverse().join('.');
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const numericId=value=>/^\d+$/.test(String(value??''))&&Number.isSafeInteger(Number(value))&&Number(value)>0?String(Number(value)):'';
const metric=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;

function waitForApi(signal,ms=61000){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
  signal?.addEventListener('abort',abort,{once:true});
 });
}

function sumMetrics(values){
 const counts=values.map(metric);
 return counts.includes(null)?null:counts.reduce((sum,value)=>sum+value,0);
}

function wbTotals(rows){
 const totals=Object.fromEntries(Object.entries(wbMetrics).map(([key,field])=>[key,sumMetrics(rows.map(row=>row[field]))]));
 for(const [key,[field,numerator,...denominators]] of Object.entries(wbConversions)){
  const count=totals[numerator],base=sumMetrics(denominators.map(name=>totals[name]));
  totals[key]=(rows.length===1?metric(rows[0].conversions?.[field]):null)??
   (count!==null&&base>0?count/base*100:null);
 }
 return totals;
}

async function requestWbFunnelPage({from,to},request,body){
 const response=await request('salesFunnel',{selectedPeriod:{start:from,end:to},...body});
 const data=response.data;
 if(!Array.isArray(data?.products))throw Error('WB вернул отчёт в неожиданном формате.');
 return data;
}

function checkWbPeriod(period,{from,to}){
 if(period&&(period.start!==from||period.end!==to))throw Error('WB вернул данные за другие даты. Проверьте выбранный период.');
}

export async function loadWbFunnel(filters,request,{onCards=()=>{}}={}){
 const ids=[...new Set((await readAllWBCards(request,filters.sku))
  .filter(card=>card.vendorCode===filters.sku).map(card=>numericId(card.nmID)).filter(Boolean))];
 if(!ids.length)throw Error('Карточку WB по артикулу «'+filters.sku+'» не нашли.');
 onCards(ids);
 const {products,currency}=await requestWbFunnelPage(filters,request,{nmIds:ids.map(Number),limit:ids.length,offset:0});
 const byId=new Map(products.map(entry=>[numericId(entry.product?.nmId??entry.product?.nmID),entry.statistic?.selected]));
 const rows=ids.map(id=>byId.get(id));
 for(const row of rows)checkWbPeriod(row?.period,filters);
 const totals=rows.every(Boolean)?wbTotals(rows):null;
 return {ids,totals,currency,note:totals?'Выкупы, отмены и возвраты относятся к дате заказа.':
  'WB не вернул полный отчёт по найденным карточкам за выбранный период.'};
}

export async function loadWbFunnelReport(filters,request,{signal,onProgress=()=>{},pause=waitForApi}={}){
 const limit=1000,seen=new Set(),rows=[];
 const day=86400000,from=Date.parse(filters.from+'T00:00:00Z'),to=Date.parse(filters.to+'T00:00:00Z');
 const previous={start:new Date(from-day-(to-from)).toISOString().slice(0,10),end:new Date(from-day).toISOString().slice(0,10)};
 const comparisonFilter=!filters.earliest||previous.start>=filters.earliest?{pastPeriod:previous}:{};
 let currency,pastPeriod;
 for(let offset=0;offset<100000;offset+=limit){
  if(offset){
   onProgress(`Проверяем следующую страницу WB · загружено ${format.format(rows.length)} карточек.`);
   await pause(signal,20000);
  }
  signal?.throwIfAborted();
  const data=await requestWbFunnelPage(filters,request,{...comparisonFilter,nmIds:[],orderBy:{field:'orderCount',mode:'desc'},limit,offset});
  signal?.throwIfAborted();
  if(currency&&data.currency&&currency!==data.currency)throw Error('WB вернул отчёт в разных валютах.');
  currency??=data.currency;
  for(const {product,statistic} of data.products){
   const id=numericId(product?.nmId??product?.nmID);
   if(!id||seen.has(id))throw Error('WB вернул карточку без номера или повторил её. Отчёт не обновлён.');
   seen.add(id);
   checkWbPeriod(statistic?.selected?.period,filters);
   const sku=typeof product.vendorCode==='string'?product.vendorCode.trim():'';
   const past=statistic?.past?.period;
   const hasPast=validDay(past?.start)&&validDay(past?.end)&&past.start<=past.end&&past.end<filters.from;
   if(hasPast)pastPeriod??=past;
   const comparison=hasPast&&past.start===pastPeriod.start&&past.end===pastPeriod.end?statistic.comparison:null;
   rows.push({id,sku,name:product.title||sku||'Товар WB',category:product.subjectName,
    totals:statistic?.selected?wbTotals([statistic.selected]):null,comparison});
  }
  if(data.products.length<limit)return {rows,currency,pastPeriod};
 }
 throw Error('Слишком много карточек в отчёте WB.');
}

export async function resolveOzonProductSkus(articles,request){
 const unique=[...new Set(articles)],matched=new Map();
 for(let offset=0;offset<unique.length;offset+=100){
  const batch=unique.slice(offset,offset+100),wanted=new Set(batch);
  const result=await request('info',{offer_id:batch,product_id:[],sku:[]});
  const items=result.items??result.result?.items;
  if(!Array.isArray(items))throw Error('Ozon вернул карточку в неожиданном формате.');
  for(const item of items){
   if(!wanted.has(item.offer_id))continue;
   const ids=matched.get(item.offer_id)??new Set();
   for(const value of [item.sku,...(item.sources??[]).map(source=>source.sku)]){
    const id=numericId(value);
    if(id)ids.add(id);
   }
   if(ids.size)matched.set(item.offer_id,ids);
  }
 }
 return new Map([...matched].map(([article,ids])=>[article,[...ids]]));
}

export async function resolveOzonSkus(sku,request){
 const ids=(await resolveOzonProductSkus([sku],request)).get(sku);
 if(!ids)throw Error('Карточку Ozon по артикулу «'+sku+'» не нашли.');
 return ids;
}

export async function loadOzonFunnel(filters,request,{signal,onCards=()=>{},onProgress=()=>{},pause=waitForApi}={}){
 const cards=resolveOzonSkus(filters.sku,request).then(ids=>{signal?.throwIfAborted();onCards(ids);return ids;});
 const [ids,account]=await Promise.all([cards,request('sellerInfo',{}).catch(()=>null)]);
 signal?.throwIfAborted();
 const tier=account?.subscription?.type??account?.result?.subscription?.type;
 let fields=/^PREMIUM_(PLUS|PRO)$/i.test(tier??'')?ozonExtendedMetrics:ozonBasicMetrics;
 const wanted=new Set(ids),rows=new Map();
 const limit=1000;
 let offset=0, previousPage='';
 while(true){
  signal?.throwIfAborted();
  const metrics=Object.values(fields);
  let data;
  try{
   const response=await request('salesFunnel',{
    date_from:filters.from,date_to:filters.to,dimension:['sku'],metrics,
    filters:ids.length===1?[{key:'sku',op:'EQ',value:ids[0]}]:[],
    sort:[{key:'ordered_units',order:'DESC'}],limit,offset
   });
   data=response.result?.data;
  }catch(error){
   if(fields!==ozonExtendedMetrics||!/deprecated metrics|premium|подписк/i.test(error.message)||
    ![400,403].includes(error.status))throw error;
   fields=ozonBasicMetrics;
   rows.clear();
   offset=0;
   previousPage='';
   onProgress('Ozon запросил другой набор метрик. Загружаем базовые данные с учётом лимита API.');
   await pause(signal);
   continue;
  }
  if(!Array.isArray(data))throw Error('Ozon вернул отчёт в неожиданном формате.');
  for(const entry of data){
   const id=numericId(entry.dimensions?.[0]?.id);
   if(wanted.has(id))rows.set(id,entry.metrics);
  }
  if(data.length<limit||rows.size===wanted.size)break;
  const signature=data.map(entry=>entry.dimensions?.[0]?.id).join(',');
  if(signature===previousPage)throw Error('Ozon повторил страницу. Загрузите отчёт ещё раз.');
  previousPage=signature;
  offset+=limit;
  onProgress('Ожидаем следующую страницу Ozon. API разрешает один запрос в минуту.');
  await pause(signal);
 }
 const totals=rows.size?Object.fromEntries(Object.keys(fields).map((key,index)=>
  [key,sumMetrics([...rows.values()].map(values=>values?.[index]))])):null;
 const note=fields===ozonExtendedMetrics?'Открытия — просмотры внутри карточки. Доставленные товары показаны отдельно от выкупов WB.':
  account?'Показаны базовые данные. Для показов, просмотров, корзины и доставок нужен Premium Plus или Premium Pro.':
   'Не удалось определить подписку Ozon. Показаны базовые данные.';
 return {ids,totals,note:totals?note:'Ozon не вернул показатели по выбранным SKU за этот период. '+note};
}

function formatMetric(value,kind,currency){
 const suffix=kind==='percent'?' %':kind==='money'?' '+(currency&&currency!=='RUB'?escape(currency):'₽'):'';
 return value==null?'<span aria-label="Нет данных">—</span>':format.format(value)+suffix;
}

function wbDelta(row,key){
 const conversion=wbConversions[key];
 const value=conversion?row.comparison?.conversions?.[conversion[0]]:
  row.comparison?.[wbMetrics[key]+'Dynamic'];
 if(!Number.isFinite(value)||row.totals?.[key]==null)return '';
 const direction=value>0?'up':value<0?'down':'flat';
 return `<small class="funnel-change" data-direction="${direction}">${value>0?'+':''}${format.format(value)} ${conversion?'п. п.':'%'}</small>`;
}

const wbViewPageSize=40;
function groupWbRows(rows,productsBySku){
 const groups=new Map();
 for(const row of rows){
  const product=productsBySku.get(row.sku);
  const groupName=product?.productGroup?.trim();
  const name=groupName||product?.name?.trim()||row.name;
  const keyName=name.replace(/\s+/g,' ').toLocaleLowerCase('ru-RU');
  const key=groupName?JSON.stringify(['catalogue',keyName]):
   JSON.stringify(['title',row.category,name==='Товар WB'?row.id:keyName]);
  if(!groups.has(key))groups.set(key,{name,rows:[]});
  groups.get(key).rows.push(row);
 }
 return [...groups.values()];
}

function wbReportMarkup({rows,currency,pastPeriod},filters,productsBySku,page){
 const header=`<h2>Этапы воронки продаж WB</h2><p class="analytics-coverage">
  ${dateLabel(filters.from)} — ${dateLabel(filters.to)}${pastPeriod?' · Сравнение с '+dateLabel(pastPeriod.start)+' — '+dateLabel(pastPeriod.end):''}</p>`;
 if(!rows.length)return header+'<p class="analytics-empty">WB не вернул карточки за выбранный период.</p>';
 const start=page*wbViewPageSize;
 const pageRows=groupWbRows(rows,productsBySku).flatMap(group=>group.rows.map(row=>({row,group})))
  .slice(start,start+wbViewPageSize);
 const pagination=rows.length>wbViewPageSize?`<div class="table-pagination wb-funnel-pages">
  <button type="button" data-wb-funnel-page="-1" ${page===0?'disabled':''}>Назад</button>
  <span aria-live="polite">${start+1}–${start+pageRows.length} из ${rows.length}</span>
  <button type="button" data-wb-funnel-page="1" ${start+pageRows.length===rows.length?'disabled':''}>Далее</button>
 </div>`:'';
 const rowMarkup=row=>`<tr><th scope="row"><div class="table-product-with-photo">
  ${tableProductPhoto(row,productsBySku.get(row.sku),'wb')}<span class="table-product-copy"><strong>${escape(row.name)}</strong>
   ${row.category?`<small>${escape(row.category)}</small>`:''}
   ${row.sku?`<span class="sku-with-copy wb-funnel-sku"><small>${escape(row.sku)}</small>${skuCopyButton(row.sku)}</span>`:''}
   <small>WB № ${row.id}</small>
  </span></div></th>${wbColumns.map(([key,,kind])=>`<td>${formatMetric(row.totals?.[key],kind,currency)}${wbDelta(row,key)}</td>`).join('')}</tr>`;
 const groups=new Map();
 for(const {row,group} of pageRows){
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(row);
 }
 return header+`<div class="analytics-cluster-results" role="region" aria-label="Воронка WB по товарам" tabindex="0">
  <table class="analytics-cluster-table wb-funnel-table">
   <thead><tr><th scope="col">Товар</th>${wbColumns.map(([,label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
   ${[...groups].map(([group,members])=>`<tbody>
    ${group.rows.length>1?`<tr class="analytics-cluster-group"><th scope="rowgroup">${escape(group.name)}</th><td colspan="${wbColumns.length}" aria-hidden="true"></td></tr>`:''}
    ${members.map(rowMarkup).join('')}</tbody>`).join('')}
  </table>
 </div>`+pagination+'<p class="analytics-coverage">Показы и CTR доступны в кабинете WB с подпиской «Джем».</p>';
}

function reportMarkup(filters,results){
 const statuses=Object.entries(platformNames).map(([market,name])=>{
  const result=results[market];
  const ids=result.ids;
  return `<div><strong>${name}${ids?.length?'<small data-funnel-ids="'+market+'"> · '+(market==='wb'?'№ ':'SKU ')+escape(ids.join(', '))+'</small>':''}</strong>
   <p data-funnel-status="${market}">${escape(result.message||result.data?.note||'Получаем данные…')}</p></div>`;
 }).join('');
 return `<p class="analytics-coverage">${filters.sku?`${escape(filters.sku)} · `:''}${dateLabel(filters.from)} — ${dateLabel(filters.to)}</p>
  <div class="funnel-sources" role="status">${statuses}</div>
  <div class="analytics-cluster-results" role="region" aria-label="Воронка товара WB и Ozon" tabindex="0">
   <table class="analytics-cluster-table funnel-table">
    <thead><tr><th scope="col">Показатель</th><th scope="col">WB</th><th scope="col">Ozon</th></tr></thead>
    <tbody>${figureLabels.filter(([key])=>['impressions','opens','cart','ordered','bought','delivered','returned'].includes(key)||
     Object.values(results).some(result=>result.data?.totals?.[key]!=null)).map(([key,label,kind])=>`<tr><th scope="row">${label}</th>${Object.keys(platformNames).map(market=>{
     const data=results[market].data;
     return `<td>${formatMetric(data?.totals?.[key],kind,data?.currency)}</td>`;
    }).join('')}</tr>`).join('')}</tbody>
   </table>
  </div>`;
}

export function openFunnelProductPicker({button,products,selectedId,allLabel,hydrateProductImages=()=>{},renderPhoto,onSelect}){
 const doc=button.ownerDocument;
 const groups=new Map();
 for(const product of products){
  const group=product.productGroup?.trim()||'';
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(product);
 }
 const dialog=doc.createElement('dialog');
 dialog.className='marketplace-profit-picker funnel-product-picker';
 dialog.setAttribute('aria-labelledby','funnel-product-picker-title');
 dialog.innerHTML=`<form method="dialog">
  <div class="modal-head"><h2 id="funnel-product-picker-title">Выберите товар</h2></div>
  <input type="search" aria-label="Найти товар" placeholder="Название, артикул, вариант или группа" autofocus>
  <div class="marketplace-profit-targets">
  ${allLabel?`<label><input type="radio" name="target" value="" ${selectedId===''?'checked':''}><strong>${escape(allLabel)}</strong></label>`:''}
  ${[...groups].map(([group,items])=>`<fieldset>
   <legend>${escape(group||'Без группы')} · ${items.length}</legend>
   ${items.map(product=>`<label>
    <input type="radio" name="target" value="${escape(product.id)}" ${product.id===selectedId?'checked':''}>
    ${renderPhoto?renderPhoto(product):`<img data-product-image="${escape(product.id)}" alt="" hidden>`}
    <span><strong>${escape(product.sku)}</strong><small>${escape([product.name,product.variantNote].filter(Boolean).join(' · '))}</small></span>
   </label>`).join('')}
  </fieldset>`).join('')}</div>
  <p data-funnel-product-empty role="status" hidden>Товары не найдены.</p>
  <div class="sync-actions"><button type="submit" class="primary">${allLabel?'Применить':'Выбрать товар'}</button><button type="button">Отмена</button></div>
 </form>`;
 const form=dialog.querySelector('form');
 const search=form.querySelector('input[type="search"]');
 const apply=form.querySelector('button[type="submit"]');
 const empty=form.querySelector('[data-funnel-product-empty]');
 const groupFields=[...form.querySelectorAll('fieldset')];
 const selected=()=>form.querySelector('label:not([hidden]) input[name="target"]:checked');
 const updateSelection=()=>{apply.disabled=!selected();};
 search.oninput=()=>{
  const terms=search.value.trim().toLocaleLowerCase('ru-RU').split(/\s+/).filter(Boolean);
  for(const group of groupFields){
   const groupName=group.querySelector('legend').textContent.toLocaleLowerCase('ru-RU');
   const rows=[...group.querySelectorAll('label')];
   for(const row of rows){
    const text=(row.textContent+' '+groupName).toLocaleLowerCase('ru-RU');
    row.hidden=!terms.every(term=>text.includes(term));
   }
   group.hidden=rows.every(row=>row.hidden);
  }
  empty.hidden=groupFields.some(group=>!group.hidden);
  updateSelection();
 };
 form.onchange=updateSelection;
 form.onsubmit=event=>{
  event.preventDefault();
  const choice=selected();
  if(!choice)return;
  onSelect(choice.value);
  dialog.close();
 };
 form.querySelector('button[type="button"]').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{dialog.remove();if(button.isConnected)button.focus();},{once:true});
 updateSelection();
 doc.body.append(dialog);
 dialog.showModal();
 hydrateProductImages(dialog);
 return dialog;
}

export function mountSalesFunnel({root,state={},database,getCredentials,getProducts=()=>[],hydrateProductImages=()=>{},onOpenApi,request=marketRequest,now=()=>new Date()}){
 const today=dayKey(now());
 const filters=state.filters??={from:today.slice(0,8)+'01',to:today,productId:''};
 const products=getProducts().filter(product=>product.sku?.trim());
 const byId=new Map(products.map(product=>[product.id,product]));
 const productsBySku=new Map(products.map(product=>[product.sku.trim(),product]));
 if(!byId.has(filters.productId))filters.productId='';
 const title=product=>[product.name,product.variantNote,product.sku.trim()].filter(Boolean).join(' · ');
 const earliest=dayKey(new Date(Date.parse(today+'T12:00:00Z')-364*86400000));
 let controller,productDialog,dateTimer,disposed=false,wbPage=0,renderedWb,renderedWbPage;
 root.innerHTML=`<section class="panel ozon-analytics">
  <div class="analytics-heading"><h1>Воронка</h1><button type="button" data-funnel-access>Настроить доступ API</button></div>
  <form class="analytics-controls funnel-controls">
   <div class="funnel-product"><span id="funnel-product-label">Товар</span>
    <button type="button" class="ui-select" aria-haspopup="dialog" aria-labelledby="funnel-product-label funnel-product-name" data-funnel-product ${products.length?'':'disabled'}><span id="funnel-product-name"></span></button>
   </div>
   <label>С даты<input name="from" type="date" value="${escape(filters.from)}" min="${earliest}" max="${today}" required></label>
   <label>По дату<input name="to" type="date" value="${escape(filters.to)}" min="${earliest}" max="${today}" required></label>
   <div class="funnel-actions"><button type="submit" class="primary"></button>
    <button type="button" data-funnel-stop hidden>Стоп</button></div>
  </form>
  <p class="analytics-status" role="status"></p>
  <section class="wb-funnel-report" data-wb-funnel-results hidden></section>
  <div data-funnel-results></div>
 </section>`;
 const form=root.querySelector('form'),result=root.querySelector('[data-funnel-results]');
 const status=root.querySelector('.analytics-status'),stop=root.querySelector('[data-funnel-stop]');
 const wbResult=root.querySelector('[data-wb-funnel-results]');
 const productButton=form.querySelector('[data-funnel-product]');
 const productName=productButton.querySelector('span');
 const submit=form.querySelector('button[type="submit"]');
 const controls=[...form.querySelectorAll('input:enabled,button[type="submit"]:enabled,[data-funnel-product]:enabled')];
 const filterNames=['from','to'];
 const remember=()=>{for(const name of filterNames)filters[name]=form.elements.namedItem(name).value;};
 const identity=credentials=>[credentials.wbToken,credentials.ozonClient,credentials.ozonKey].join('\u0000');
 const selectedSku=()=>byId.get(filters.productId)?.sku.trim()||'';
 const filterKey=()=>JSON.stringify([filters.productId,selectedSku(),filters.from,filters.to]);
 const matchingWb=token=>{
  const wb=state.wbReport;
  return wb&&wb.from===filters.from&&wb.to===filters.to&&wb.account===token?wb:null;
 };

 function draw(){
  const product=byId.get(filters.productId);
  productName.textContent=product?title(product):'Все товары WB';
  productButton.title=product?title(product):'';
  submit.textContent=product?'Загрузить WB и Ozon':'Обновить воронку WB';
  const report=state.report;
  const credentials=getCredentials();
  const visibleWb=product?null:matchingWb(credentials.wbToken);
  if(visibleWb!==renderedWb||wbPage!==renderedWbPage){
   renderedWb=visibleWb;
   renderedWbPage=wbPage;
   wbResult.hidden=!visibleWb;
   wbResult.innerHTML=visibleWb?wbReportMarkup(visibleWb.data,filters,productsBySku,wbPage):'';
   if(visibleWb)bindTablePhotos(wbResult,database);
  }
  result.innerHTML=product&&report?.key===filterKey()&&report.account===identity(credentials)?
   reportMarkup({...filters,sku:selectedSku()},report.results):
   product?`<p class="analytics-empty">Загрузите воронку выбранного товара для сравнения WB и Ozon.</p>`:'';
 }
 wbResult.onclick=event=>{
  const button=event.target.closest('[data-wb-funnel-page]');
  if(!button||button.disabled)return;
  wbPage+=Number(button.dataset.wbFunnelPage);
  draw();
  const next=wbResult.querySelector('[data-wb-funnel-page="'+button.dataset.wbFunnelPage+'"]:enabled')??
   wbResult.querySelector('[data-wb-funnel-page]:enabled');
  next?.focus({preventScroll:true});
 };
 function ensureWbReport(){
  if(!filters.productId&&!matchingWb(getCredentials().wbToken))return loadReport();
 }
 form.onchange=()=>{
  if(controller)return;
  remember();
  status.textContent='';
  draw();
  clearTimeout(dateTimer);
  dateTimer=setTimeout(ensureWbReport,300);
 };
 productButton.onclick=()=>{
  if(productDialog?.open)return;
  productDialog=openFunnelProductPicker({button:productButton,products,selectedId:filters.productId,allLabel:'Все товары WB',hydrateProductImages,onSelect:id=>{
   clearTimeout(dateTimer);
   filters.productId=id;
   status.textContent='';
   draw();
   queueMicrotask(ensureWbReport);
  }});
 };
 root.querySelector('[data-funnel-access]').onclick=onOpenApi;
 stop.onclick=()=>controller?.abort();

 async function loadReport(){
  if(controller||disposed)return;
  clearTimeout(dateTimer);
  remember();
  const {from,to}=filters,sku=selectedSku();
  const allWb=!sku;
  if(!validDay(from)||!validDay(to)||from>to||from<earliest||to>dayKey(now())){
   status.textContent='Укажите даты в пределах последних 365 дней.';return;
  }
  const selection={from,to,sku};
  const credentials=getCredentials(),account=identity(credentials);
  if(allWb&&!credentials.wbToken){
   status.textContent='Добавьте ключ WB в разделе «API и доступы».';
   return;
  }
  controller=new AbortController();
  const {signal}=controller;
  const report={key:filterKey(),account,results:{wb:{},ozon:{}}};
  if(!allWb)state.report=report;
  controls.forEach(control=>control.disabled=true);
  stop.hidden=false;
  status.textContent='';
  draw();
  const call=market=>(operation,body)=>{
   signal.throwIfAborted();
   return request(market,operation,credentials,body,(url,options)=>fetch(url,{
    ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
   }));
  };
  async function load(market,loader,enabled){
   const entry=report.results[market];
   try{
    if(!enabled)throw Error('Добавьте ключ в разделе «API и доступы».');
    const onCards=ids=>{
     signal.throwIfAborted();
     entry.ids=ids;
     if(!disposed)draw();
    };
    const onProgress=message=>{entry.message=message;if(!disposed&&!signal.aborted)draw();};
    entry.data=await loader(selection,call(market),{signal,onCards,onProgress});
    signal.throwIfAborted();
    entry.message='';
   }catch(error){
    if(signal.aborted)delete entry.data;
    entry.message=signal.aborted?'Загрузка остановлена.':redact(error.message,credentials);
   }
   if(!disposed)draw();
  }
  try{
   if(allWb){
    status.textContent='Загружаем воронку WB по товарам…';
    const data=await loadWbFunnelReport({from,to,earliest},call('wb'),{
     signal,onProgress:message=>{status.textContent=message;}
    });
    signal.throwIfAborted();
    if(credentials.wbToken!==getCredentials().wbToken)throw Error('Кабинет WB изменился. Повторите загрузку.');
    wbPage=0;
    state.wbReport={from,to,account:credentials.wbToken,data};
    status.textContent='';
    if(!disposed)draw();
   }else{
    await Promise.all([
     load('wb',loadWbFunnel,credentials.wbToken),
     load('ozon',loadOzonFunnel,credentials.ozonClient&&credentials.ozonKey)
    ]);
   }
  }catch(error){
   if(!disposed)status.textContent=signal.aborted?'Загрузка остановлена.':redact(error.message,credentials);
  }finally{
   controller=null;
   if(!disposed){controls.forEach(control=>control.disabled=false);stop.hidden=true;}
  }
 }
 form.onsubmit=event=>{event.preventDefault();return loadReport();};
 draw();
 ensureWbReport();
 return ()=>{disposed=true;clearTimeout(dateTimer);controller?.abort();productDialog?.remove();};
}
