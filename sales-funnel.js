import {relayEnabled,desktopFirst} from './relay.js?v=0.2.587';
import {marketRequest,readAllWBCards,redact} from './marketplace-api.js?v=0.2.483';
import {dateRange,dayKey,validDay} from './ozon-analytics.js?v=0.2.392';
import {bindTablePhotos,tableProductPhoto} from './marketplace-metrics.js?v=0.2.392';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';

const clicksPerOrder='clicksPerOrder';
const clicksPerOrderNote='Кликов на заказ = открытия карточки ÷ заказанные единицы.';
const figureLabels=[
 ['impressions','Показы в поиске и категории'],
 ['opens','Открыли карточку'],
 ['cart','Добавили в корзину'],
 ['cartRate','Конверсия в корзину','percent'],
 ['wishlist','Добавили в отложенные'],
 ['ordered','Заказали, шт.'],
 [clicksPerOrder,'Кликов на заказ'],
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
const wbColumns=[['share','Доля в выручке','percent'],...figureLabels.filter(([key])=>
 key===clicksPerOrder||Object.hasOwn(wbMetrics,key)||Object.hasOwn(wbConversions,key))];
const ozonBasicMetrics={ordered:'ordered_units',orderSum:'revenue'};
const ozonExtendedMetrics={...ozonBasicMetrics,impressions:'hits_view_search',opens:'hits_view_pdp',
 cart:'hits_tocart',delivered:'delivered_units',returned:'returns',cancelled:'cancellations'};
const format=new Intl.NumberFormat('ru-RU');
const dateLabel=day=>day.split('-').reverse().join('.');
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const numericId=value=>/^\d+$/.test(String(value??''))&&Number.isSafeInteger(Number(value))&&Number(value)>0?String(Number(value)):'';
const metric=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;

function waitForApi(signal,ms=61000){if(relayEnabled())return Promise.resolve();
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

async function resolveWbFunnelIds(sku,request){
 const ids=[...new Set((await readAllWBCards(request,sku))
  .filter(card=>card.vendorCode===sku).map(card=>numericId(card.nmID)).filter(Boolean))];
 if(!ids.length)throw Error('Карточку WB по артикулу «'+sku+'» не нашли.');
 return ids;
}

export async function loadWbFunnel(filters,request,{onCards=()=>{},ids:knownIds}={}){
 const ids=knownIds??await resolveWbFunnelIds(filters.sku,request);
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
 const ids=filters.sku?await resolveWbFunnelIds(filters.sku,request):null;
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
  const batch=ids?.slice(offset,offset+limit)??[];
  const data=await requestWbFunnelPage(filters,request,{
   ...comparisonFilter,nmIds:batch.map(Number),orderBy:{field:'orderCount',mode:'desc'},
   limit:ids?batch.length:limit,offset:ids?0:offset
  });
  signal?.throwIfAborted();
  if(currency&&data.currency&&currency!==data.currency)throw Error('WB вернул отчёт в разных валютах.');
  currency??=data.currency;
  for(const {product,statistic} of data.products){
   const id=numericId(product?.nmId??product?.nmID);
   if(ids&&id&&!batch.includes(id))continue;
   if(!id||seen.has(id))throw Error('WB вернул карточку без номера или повторил её. Отчёт не обновлён.');
   seen.add(id);
   checkWbPeriod(statistic?.selected?.period,filters);
   const sku=ids?filters.sku:typeof product.vendorCode==='string'?product.vendorCode.trim():'';
   const past=statistic?.past?.period;
   const hasPast=validDay(past?.start)&&validDay(past?.end)&&past.start<=past.end&&past.end<filters.from;
   if(hasPast)pastPeriod??=past;
   const comparison=hasPast&&past.start===pastPeriod.start&&past.end===pastPeriod.end?statistic.comparison:null;
   rows.push({id,sku,name:product.title||sku||'Товар WB',category:product.subjectName,
    totals:statistic?.selected?wbTotals([statistic.selected]):null,comparison});
  }
  if(ids?offset+limit>=ids.length:data.products.length<limit)return {rows,currency,pastPeriod,ids};
 }
 throw Error('Слишком много карточек в отчёте WB.');
}

function wbDailyTotals(rows){
 if(!rows.length)return null;
 const totals=Object.fromEntries(Object.keys(wbMetrics).map(key=>[key,sumMetrics(rows.map(row=>row?.[key]))]));
 for(const [key,[,numerator,...denominators]] of Object.entries(wbConversions)){
  const count=totals[numerator],base=sumMetrics(denominators.map(name=>totals[name]));
  totals[key]=rows.length===1?rows[0]?.[key]??null:count!==null&&base>0?count/base*100:null;
 }
 return totals;
}

export async function loadWbDailyFunnel(filters,request,{signal,summary,onProgress=()=>{},pause=waitForApi}={}){
 const dates=dateRange(filters.from,filters.to);
 const recent=dates.filter(date=>date>=filters.firstHistoryDay);
 const older=dates.filter(date=>date<filters.firstHistoryDay);
 const byDate=new Map();
 let currency;
 const readCurrency=next=>{
  if(currency&&next&&currency!==next)throw Error('WB вернул данные в разных валютах.');
  currency??=next;
 };
 // Older days use the period endpoint, which shares its limit across pages and days.
 let lastPeriodRequest=false;
 const periodRequest=async (operation,body)=>{
  if(lastPeriodRequest)await pause(signal,20000);
  lastPeriodRequest=true;
  return request(operation,body);
 };
 const selectedIds=filters.sku?(summary?.ids??await resolveWbFunnelIds(filters.sku,request)):null;
 if(recent.length){
  const base=summary??(selectedIds?null:await loadWbFunnelReport(filters,periodRequest,{signal,onProgress,pause:async()=>{}}));
  readCurrency(base?.currency);
  const ids=selectedIds??base.rows.map(row=>row.id);
  const entriesByDay=new Map(),seen=new Set();
  for(let offset=0;offset<ids.length;offset+=20){
   if(offset)await pause(signal,20000);
   signal?.throwIfAborted();
   onProgress(`Загружаем историю WB · карточки ${offset+1}–${Math.min(offset+20,ids.length)} из ${ids.length}.`);
   const batch=ids.slice(offset,offset+20);
   const response=await request('salesFunnelHistory',{
    selectedPeriod:{start:recent[0],end:recent.at(-1)},nmIds:batch.map(Number),aggregationLevel:'day'
   });
   signal?.throwIfAborted();
   if(!Array.isArray(response))throw Error('WB вернул историю в неожиданном формате.');
   for(const entry of response){
    const id=numericId(entry.product?.nmId??entry.product?.nmID);
    if(!batch.includes(id)||seen.has(id)||!Array.isArray(entry.history))throw Error('WB вернул неожиданные карточки в истории.');
    seen.add(id);
    readCurrency(entry.currency);
    const days=new Set();
    for(const day of entry.history){
     if(!recent.includes(day.date)||days.has(day.date))throw Error('WB вернул неверные даты в истории.');
     days.add(day.date);
     if(!entriesByDay.has(day.date))entriesByDay.set(day.date,[]);
     entriesByDay.get(day.date).push(wbTotals([{...day,addToWishlist:day.addToWishlistCount,conversions:{
      addToCartPercent:day.addToCartConversion,cartToOrderPercent:day.cartToOrderConversion,buyoutPercent:day.buyoutPercent
     }}]));
    }
   }
  }
  for(const [date,entries] of entriesByDay)byDate.set(date,wbDailyTotals(entries));
 }
 for(const [index,date] of older.entries()){
  signal?.throwIfAborted();
  onProgress(`Загружаем WB за ${dateLabel(date)} · день ${index+1} из ${older.length} до последней недели.`);
  const period={...filters,from:date,to:date};
  const data=selectedIds?await loadWbFunnel(period,periodRequest,{ids:selectedIds}):
   await loadWbFunnelReport(period,periodRequest,{signal,onProgress,pause:async()=>{}});
  readCurrency(data.currency);
  byDate.set(date,selectedIds?data.totals:wbDailyTotals(data.rows.map(row=>row.totals)));
 }
 const days=dates.map(date=>({date,totals:byDate.get(date)??null}));
 return {days,currency,totals:wbDailyTotals(days.filter(day=>day.totals).map(day=>day.totals)),
  note:'Выкупы, отмены и возвраты относятся к дате заказа.'};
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

export async function loadOzonFunnel(filters,request,{signal,onProgress=()=>{},pause=waitForApi}={}){
 const cards=filters.sku?resolveOzonSkus(filters.sku,request):Promise.resolve([]);
 const [ids,account]=await Promise.all([cards,request('sellerInfo',{}).catch(()=>null)]);
 signal?.throwIfAborted();
 const tier=account?.subscription?.type??account?.result?.subscription?.type;
 let fields=/^PREMIUM_(PLUS|PRO)$/i.test(tier??'')?ozonExtendedMetrics:ozonBasicMetrics;
 const wanted=new Set(ids),rows=new Map(),dates=dateRange(filters.from,filters.to),eligibleDays=new Set(dates);
 const dimension=ids.length?['sku','day']:['day'];
 const limit=1000;
 let offset=0, previousPage='';
 while(true){
  signal?.throwIfAborted();
  const metrics=Object.values(fields);
  let data;
  try{
   const response=await request('salesFunnel',{
    date_from:filters.from,date_to:filters.to,dimension,metrics,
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
   const id=ids.length?numericId(entry.dimensions?.[0]?.id):'';
   if(ids.length&&!wanted.has(id))continue;
   const day=entry.dimensions?.[dimension.length-1]?.id;
   const date=typeof day==='string'?day.replace(/(?:T| )00:00:00(?:Z)?$/,''):day;
   const key=id+'|'+date;
   if(!eligibleDays.has(date))throw Error('Ozon вернул данные за другие даты.');
   if(rows.has(key))throw Error('Ozon повторил строку. Загрузите отчёт ещё раз.');
   rows.set(key,{date,metrics:entry.metrics});
  }
  if(data.length<limit||rows.size===dates.length*Math.max(1,wanted.size))break;
  const signature=data.map(entry=>entry.dimensions?.map(item=>item.id).join('|')).join(',');
  if(signature===previousPage)throw Error('Ozon повторил страницу. Загрузите отчёт ещё раз.');
  previousPage=signature;
  offset+=limit;
  onProgress('Ожидаем следующую страницу Ozon. API разрешает один запрос в минуту.');
  await pause(signal);
 }
 const byDate=new Map();
 for(const {date,metrics} of rows.values()){
  if(!byDate.has(date))byDate.set(date,[]);
  byDate.get(date).push(metrics);
 }
 const columns=Object.keys(fields);
 const days=dates.map(date=>{
  const entries=byDate.get(date);
  return {date,totals:entries?Object.fromEntries(columns.map((key,index)=>[key,sumMetrics(entries.map(values=>values?.[index]))])):null};
 });
 const reported=days.filter(day=>day.totals);
 const totals=reported.length?Object.fromEntries(columns.map(key=>[key,sumMetrics(reported.map(day=>day.totals[key]))])):null;
 const note=fields===ozonExtendedMetrics?'Открытия карточки соответствуют просмотрам внутри неё.':
  'Показаны заказы и их сумма. Расширенные показатели зависят от подписки Ozon.';
 return {ids,days,columns,totals,note};
}

function formatMetric(totals,key,kind,currency){
 let value=totals?.[key];
 if(key===clicksPerOrder&&totals?.opens!=null&&totals.ordered>0)value=totals.opens/totals.ordered;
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

function wbReportMarkup({rows,currency,pastPeriod,ids},filters,productsBySku,page){
 const available=ids?rows.filter(row=>row.totals).length:0;
 const header=`<h2>Этапы воронки продаж WB</h2><p class="analytics-coverage">
  ${dateLabel(filters.from)} — ${dateLabel(filters.to)}${pastPeriod?' · Сравнение с '+dateLabel(pastPeriod.start)+' — '+dateLabel(pastPeriod.end):''}</p>`;
 if(!rows.length)return header+'<p class="analytics-empty">WB не вернул карточки за выбранный период.</p>';
 const coverage=ids&&available<ids.length?`<p class="analytics-coverage">Получены показатели по ${available} из ${ids.length} карточек выбранного артикула.</p>`:'';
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
  </span></div></th>${wbColumns.map(([key,,kind])=>`<td>${formatMetric(row.totals,key,kind,currency)}${wbDelta(row,key)}</td>`).join('')}</tr>`;
 const groups=new Map();
 for(const {row,group} of pageRows){
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(row);
 }
 return header+coverage+`<div class="analytics-cluster-results" role="region" aria-label="Воронка WB по товарам" tabindex="0">
  <table class="analytics-cluster-table wb-funnel-table">
   <thead><tr><th scope="col">Товар</th>${wbColumns.map(([,label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
   ${[...groups].map(([group,members])=>`<tbody>
    ${group.rows.length>1?`<tr class="analytics-cluster-group"><th scope="rowgroup">${escape(group.name)}</th><td colspan="${wbColumns.length}" aria-hidden="true"></td></tr>`:''}
    ${members.map(rowMarkup).join('')}</tbody>`).join('')}
  </table>
 </div>`+pagination+`<p class="analytics-coverage">${clicksPerOrderNote} Показы и CTR доступны в кабинете WB с подпиской «Джем».</p>`;
}

function dailyReportMarkup(data,filters,market){
 const {days,totals,currency,note}=data;
 const columns=market==='wb'?wbColumns.filter(([key])=>key!=='share'&&
  (key==='ordered'||key===clicksPerOrder||days.some(day=>day.totals?.[key]!=null))):
  figureLabels.filter(([key])=>key===clicksPerOrder||data.columns.includes(key))
   .map(column=>column[0]==='cancelled'?['cancelled','Отменили, шт.']:column);
 const cells=values=>columns.map(([key,,kind])=>`<td>${formatMetric(values,key,kind,currency)}</td>`).join('');
 const cards=data.ids?.length?' · SKU '+escape(data.ids.join(', ')):'';
 const totalLabel=days.every(day=>day.totals)?'Итого за период':'Итого по загруженным дням';
 return `<h2>Воронка ${market==='wb'?'WB':'Ozon'} по дням</h2>
  <p class="analytics-coverage">${escape(filters.sku||'Все товары')}${cards} · ${dateLabel(filters.from)} — ${dateLabel(filters.to)}</p>
  <div class="analytics-cluster-results" role="region" aria-label="Воронка по дням" tabindex="0">
   <table class="analytics-cluster-table daily-funnel-table">
    <thead><tr><th scope="col">Дата</th>${columns.map(([,label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${days.map(day=>`<tr><th scope="row">${dateLabel(day.date)}</th>${cells(day.totals)}</tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">${totalLabel}</th>${cells(totals)}</tr></tfoot>
   </table>
  </div><p class="analytics-coverage">${escape(note)} ${clicksPerOrderNote} «—» означает, что показатель недоступен.</p>`;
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
 const dayBefore=days=>new Date(Date.parse(today)-days*86400000).toISOString().slice(0,10);
 const earliest=dayBefore(364),firstHistoryDay=dayBefore(6);
 const cache=state.marketReports??={};
 let market=state.market==='ozon'?'ozon':'wb',wbView=state.wbView==='days'?'days':'products';
 let controller,productDialog,dateTimer,disposed=false,wbPage=0,renderedResult,renderedPage;
 root.innerHTML=`<section class="panel ozon-analytics">
  <div class="analytics-heading"><h1>Воронка</h1><button type="button" data-funnel-access>Настроить доступ API</button></div>
  <div class="funnel-tabs" role="tablist" aria-label="Маркетплейс">
   <button id="funnel-tab-wb" type="button" role="tab" aria-controls="funnel-market-report" data-funnel-market="wb">WB</button>
   <button id="funnel-tab-ozon" type="button" role="tab" aria-controls="funnel-market-report" data-funnel-market="ozon">Ozon</button>
  </div>
  <div id="funnel-market-report" role="tabpanel">
   <form class="analytics-controls funnel-controls">
    <div class="funnel-product"><span id="funnel-product-label">Товар</span>
     <button type="button" class="ui-select" aria-haspopup="dialog" aria-labelledby="funnel-product-label funnel-product-name" data-funnel-product ${products.length?'':'disabled'}><span id="funnel-product-name"></span></button>
    </div>
    <label>С даты<input name="from" type="date" value="${escape(filters.from)}" min="${earliest}" max="${today}" required></label>
    <label>По дату<input name="to" type="date" value="${escape(filters.to)}" min="${earliest}" max="${today}" required></label>
    <div class="funnel-actions">
     <div class="funnel-tabs" role="group" aria-label="Разбивка отчёта WB" data-funnel-wb-views>
      <button type="button" data-funnel-view="products">По товарам</button>
      <button type="button" data-funnel-view="days">По дням</button>
     </div>
     <button type="submit" class="primary"></button>
     <button type="button" data-funnel-stop hidden>Стоп</button>
    </div>
   </form>
   <p class="analytics-status" role="status"></p>
   <section class="wb-funnel-report" data-funnel-results hidden></section>
  </div>
 </section>`;
 const form=root.querySelector('form'),result=root.querySelector('[data-funnel-results]');
 const status=root.querySelector('.analytics-status'),stop=root.querySelector('[data-funnel-stop]');
 const productButton=form.querySelector('[data-funnel-product]'),productName=productButton.querySelector('span');
 const submit=form.querySelector('button[type="submit"]');
 const tabs=[...root.querySelectorAll('[data-funnel-market]')],views=[...root.querySelectorAll('[data-funnel-view]')];
 const viewSwitch=root.querySelector('[data-funnel-wb-views]'),panel=root.querySelector('[role="tabpanel"]');
 const controls=[...form.querySelectorAll('input:enabled,[data-funnel-product]:enabled,button[type="submit"]')];
 const remember=()=>{for(const name of ['from','to'])filters[name]=form.elements.namedItem(name).value;};
 const accountKey=(credentials,platform)=>platform==='wb'?credentials.wbToken:[credentials.ozonClient,credentials.ozonKey].join('\u0000');
 const selectedSku=()=>byId.get(filters.productId)?.sku.trim()||'';
 const filterKey=()=>JSON.stringify([filters.productId,selectedSku(),filters.from,filters.to]);
 const viewKey=()=>market==='wb'?'wb-'+wbView:'ozon-days';
 function matchingReport(view,credentials){
  const report=cache[view];
  const platform=view.startsWith('wb-')?'wb':'ozon';
  return report?.key===filterKey()&&report.account===accountKey(credentials,platform)?report:null;
 }

 function draw(){
  const product=byId.get(filters.productId),label=market==='wb'?'WB':'Ozon';
  productName.textContent=product?title(product):'Все товары '+label;
  productButton.title=product?title(product):'';
  submit.textContent='Обновить воронку '+label;
  viewSwitch.hidden=market!=='wb';
  for(const tab of tabs){
   const active=tab.dataset.funnelMarket===market;
   tab.setAttribute('aria-selected',String(active));
   tab.tabIndex=active?0:-1;
   if(active)panel.setAttribute('aria-labelledby',tab.id);
  }
  for(const view of views)view.setAttribute('aria-pressed',String(view.dataset.funnelView===wbView));
  const key=viewKey(),report=matchingReport(key,getCredentials());
  if(report===renderedResult&&wbPage===renderedPage)return;
  renderedResult=report;
  renderedPage=wbPage;
  result.hidden=!report;
  const selection={...filters,sku:selectedSku()};
  result.innerHTML=!report?'':key!=='wb-products'?dailyReportMarkup(report.data,selection,market):
   wbReportMarkup(report.data,selection,productsBySku,wbPage);
  if(report&&key==='wb-products')bindTablePhotos(result,database);
 }
 result.onclick=event=>{
  const button=event.target.closest('[data-wb-funnel-page]');
  if(!button||button.disabled)return;
  wbPage+=Number(button.dataset.wbFunnelPage);
  draw();
  const next=result.querySelector('[data-wb-funnel-page="'+button.dataset.wbFunnelPage+'"]:enabled')??
   result.querySelector('[data-wb-funnel-page]:enabled');
  next?.focus({preventScroll:true});
 };
 function ensureReport(){
  if(!matchingReport(viewKey(),getCredentials()))return loadReport();
 }
 function setLoading(loading){
  controls.forEach(control=>control.disabled=loading);
  stop.hidden=!loading;
 }
 function cancelLoad(){
  if(!controller)return;
  controller.abort();
  controller=null;
  setLoading(false);
 }
 function filtersChanged(){
  clearTimeout(dateTimer);
  status.textContent='';
  wbPage=0;
  draw();
 }
 for(const tab of tabs){
  tab.onclick=()=>{
   if(market===tab.dataset.funnelMarket)return;
   cancelLoad();
   state.market=market=tab.dataset.funnelMarket;
   filtersChanged();
   ensureReport();
  };
  tab.onkeydown=event=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();
   const target=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs.find(button=>button!==tab);
   target.focus();
   target.click();
  };
 }
 for(const view of views)view.onclick=()=>{
  if(wbView===view.dataset.funnelView)return;
  cancelLoad();
  state.wbView=wbView=view.dataset.funnelView;
  filtersChanged();
  ensureReport();
 };
 form.onchange=()=>{
  if(controller)return;
  remember();
  filtersChanged();
  dateTimer=setTimeout(ensureReport,300);
 };
 productButton.onclick=()=>{
  if(productDialog?.open)return;
  productDialog=openFunnelProductPicker({button:productButton,products,selectedId:filters.productId,
   allLabel:'Все товары '+(market==='wb'?'WB':'Ozon'),hydrateProductImages,onSelect:id=>{
    if(id===filters.productId)return;
    filters.productId=id;
    filtersChanged();
    queueMicrotask(ensureReport);
   }});
 };
 root.querySelector('[data-funnel-access]').onclick=onOpenApi;
 stop.onclick=()=>controller?.abort();

 async function loadReport(){
  if(controller||disposed)return;
  clearTimeout(dateTimer);
  remember();
  const {from,to}=filters,sku=selectedSku(),key=viewKey();
  if(!validDay(from)||!validDay(to)||from>to||from<earliest||to>dayKey(now())){
   status.textContent='Укажите даты в пределах последних 365 дней.';return;
  }
  const credentials=getCredentials(),platform=market,label=market==='wb'?'WB':'Ozon';
  const enabled=platform==='wb'?credentials.wbToken:credentials.ozonClient&&credentials.ozonKey;
  if(!enabled){
   status.textContent='Добавьте ключ '+label+' в разделе «API и доступы».';
   return;
  }
  const account=accountKey(credentials,platform);
  const loading=new AbortController();
  controller=loading;
  const {signal}=loading;
  setLoading(true);
  status.textContent='Загружаем воронку '+label+'…';
  draw();
  // The quota applies to seller calls only. A complete saved day never
  // waits behind another day's direct request.
  const calls=new Map(),route=desktopFirst()&&request===marketRequest;
  const beforeDirect=async operation=>{
   signal.throwIfAborted();
   if(operation!=='salesFunnel'&&operation!=='salesFunnelHistory')return;
   const remaining=(calls.get(operation)??0)+(platform==='wb'?20000:61000)-Date.now();
   if(remaining>0)await waitForApi(signal,remaining);
   signal.throwIfAborted();
   if(account!==accountKey(getCredentials(),platform))throw Error('Кабинет изменился.');
   calls.set(operation,Date.now());
  };
  const view={};
  const call=(operation,body)=>{
   signal.throwIfAborted();
   return request(platform,operation,credentials,body,(url,options)=>fetch(url,{
    ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
   }),route?{signal,beforeDirect,directOnly:from>=dayKey(now()),view:to<dayKey(now())?view:null}:undefined);
  };
  try{
   const loader=key==='ozon-days'?loadOzonFunnel:key==='wb-days'?loadWbDailyFunnel:loadWbFunnelReport;
   const data=await loader({from,to,sku,earliest,firstHistoryDay},call,{
    signal,...(route?{pause:async()=>{}}:{}),summary:matchingReport('wb-products',credentials)?.data,
    onProgress:message=>{if(controller===loading)status.textContent=message;}
   });
   signal.throwIfAborted();
   if(account!==accountKey(getCredentials(),platform))throw Error('Кабинет изменился. Повторите загрузку.');
   wbPage=0;
   cache[key]={key:filterKey(),account,data};
   status.textContent='';
   if(!disposed)draw();
  }catch(error){
   if(!disposed&&controller===loading)status.textContent=signal.aborted?'Загрузка остановлена.':redact(error.message,credentials);
  }finally{
   if(controller===loading){
    controller=null;
    if(!disposed)setLoading(false);
   }
  }
 }
 form.onsubmit=event=>{event.preventDefault();return loadReport();};
 draw();
 ensureReport();
 return ()=>{disposed=true;clearTimeout(dateTimer);controller?.abort();productDialog?.remove();};
}
