import {routeText as desktopRouteText,ownedSnapshots} from './order-route.js?v=0.2.595';
import {ozonRoute,wbRoute,wbRoutes,carryRoute,orderOwner} from './order-route.js?v=0.2.595';
import {printerLabel,watchPrinters} from './printers.js?v=0.2.592';
import {relayEnabled,relayRead,readPrepared,desktopFirst} from './relay.js?v=0.2.587';
import {orderScope,serverAvailable,applyLivePhotos,readLiveWB,readLivePostings,liveEvidence,livePostingStates} from './live-orders.js?v=0.2.587';
import {printActionIcon} from './print-action-controls.js?v=0.2.392';
import {openStockLabelDialog} from './product-labels.js?v=0.2.429';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';
import {renderFreshness,mountFreshness} from './data-freshness.js?v=0.2.594';
import {marketRequest} from './marketplace-api.js?v=0.2.392';
import {tableProductPhoto,bindTablePhotos,enrichRowPhotos} from './marketplace-metrics.js?v=0.2.392';
import {redact} from './marketplace-api.js?v=0.2.392';
import {dayKey,validDay} from './ozon-analytics.js?v=0.2.392';
export const orderSources={'wb-fbs':'WB · FBS','wb-fbw':'WB · FBW','ozon-fbs':'Ozon · FBS','ozon-fbo':'Ozon · FBO'};
const routes={
 wbOrders:['wb','GET','https://marketplace-api.wildberries.ru/api/v3/orders','Маркетплейс'],
 wbStatuses:['wb','POST','https://marketplace-api.wildberries.ru/api/v3/orders/status','Маркетплейс'],
 wbReportOrders:['wb','GET','https://statistics-api.wildberries.ru/api/v1/supplier/orders','Статистика'],
 wbReportSales:['wb','GET','https://statistics-api.wildberries.ru/api/v1/supplier/sales','Статистика'],
 ozonFbs:['ozon','POST','https://api-seller.ozon.ru/v4/posting/fbs/list','Posting FBS read-only'],
 ozonFbsGet:['ozon','POST','https://api-seller.ozon.ru/v3/posting/fbs/get','Posting FBS read-only'],
 ozonFbo:['ozon','POST','https://api-seller.ozon.ru/v3/posting/fbo/list','Posting FBO'],
 ozonFboGet:['ozon','POST','https://api-seller.ozon.ru/v2/posting/fbo/get','Posting FBO']
};
const lastRequest=new Map();
function waitForRetry(value,now){
 const ms=Number.isFinite(Number(value))?Number(value)*1000:Date.parse(value)-now;
 return Number.isFinite(ms)&&ms>0?ms:0;
}
const fetchWithSignal=signal=>(url,options)=>fetch(url,{
 ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
});
export async function orderRequest(operation,credentials,body={},fetcher=fetch,context={}){
 const route=routes[operation];if(!route)throw Error('Недопустимая операция чтения заказов');const [market,method,address,role]=route,key=market==='wb'?credentials.wbToken:credentials.ozonKey;if(!key||(market==='ozon'&&!credentials.ozonClient))throw Error('Введите ключи в «API и доступы». Для '+market.toUpperCase()+' нужен доступ «'+role+'».');
 if(market==='wb'){
  const copy=await readLiveWB(operation,credentials,body);
  if(copy!==null)return copy;
 }
 if(relayEnabled())return relayRead({kind:'order',market,op:operation,body});
 if(desktopFirst()&&!context.directOnly){
  const copy=await readPrepared({kind:'order',market,op:operation,body},credentials,{...context,
   direct:next=>orderRequest(operation,credentials,next,fetcher,{...context,directOnly:true})});
  if(copy!==undefined)return copy;
 }
 const limited=error=>{if(desktopFirst())error.noRetry=true;throw error;};
 // The Android bundler removes the local guard; its transport owns the deadline.
 let pauseReport;
 if(operation.startsWith('wbReport')){const stamp=lastRequest.get(operation+key)||0;pauseReport=until=>lastRequest.set(operation+key,until);const now=Date.now();if(stamp>now)return limited(Object.assign(Error('Лимит WB. Повторите чтение отчёта позже.'),{status:429,retryAfterMs:stamp-now}));pauseReport(now+61000);}
 const url=new URL(address);
 if(method==='GET')for(const [name,value] of Object.entries(body))url.searchParams.set(name,String(value));
 const marketplace=market==='wb'?'WB':'Ozon';
 const timeout=AbortSignal.timeout(45000);
 let response,raw;
 try{
  response=await fetcher(url.href,{
   method,headers:{'Content-Type':'application/json',...(market==='wb'?{Authorization:key}:{'Client-Id':credentials.ozonClient,'Api-Key':key})},
   ...(method==='POST'?{body:JSON.stringify(body)}:{}),credentials:'omit',redirect:'error',cache:'no-store',signal:timeout
  });
  raw=redact(await response.text(),credentials);
 }catch(error){
  if(timeout.aborted||error.name==='TimeoutError')throw Error('API '+marketplace+' не ответил за 45 секунд.');
  if(error.name==='AbortError')throw error;
  throw Error('Не удалось подключиться к API '+marketplace+' ('+url.hostname+').');
 }
 if(response.status===429&&operation.startsWith('wbReport')){
  const now=Date.now();
  const retryAfterMs=Math.max(61000,...['X-Ratelimit-Retry','Retry-After'].map(name=>waitForRetry(response.headers?.get(name),now)));
  pauseReport?.(now+retryAfterMs);
  const title=operation==='wbReportSales'?'выкупов':'заказов';
  return limited(Object.assign(Error('WB ограничил частоту запросов '+title+'. Повторите позже.'),{status:429,retryAfter:Math.ceil(retryAfterMs/1000),retryAfterMs}));
 }
 if(response.status===429)return limited(Object.assign(Error('API '+marketplace+' · HTTP 429. Лимит запросов. Повторите позже.'),{status:429,retryAfter:response.headers?.get('Retry-After')||response.headers?.get('X-Ratelimit-Retry')}));
 if(!response.ok)throw Error('API '+marketplace+' · HTTP '+response.status+'. Доступ «'+role+'».'+
  (response.status===429?' Лимит запросов. Повторите позже.':'')+' '+raw.slice(0,2000));
 if(operation==='wbOrders')raw=raw.replace(/("next"\s*:\s*)(\d+)(?=\s*[,}])/g,'$1"$2"');
 const result=JSON.parse(raw);
 if(result?.error===true||result?.code)throw Error('API не подтвердил чтение заказов');
 return result;
}
export function orderPeriod(from,to,now=Date.now()){
 if(!validDay(from)||!validDay(to))throw Error('Укажите даты периода');
 const start=Date.parse(from+'T00:00:00+03:00'),end=Date.parse(to+'T23:59:59.999+03:00');
 if(end<start||end-start>90*86400000)throw Error('Выберите период от 1 до 90 дней');
 if(start<now-91*86400000)throw Error('Для общей загрузки доступны последние 90 дней WB');
 return {start,end,since:new Date(start).toISOString(),to:new Date(end).toISOString()};
}
const amount=value=>{const raw=value&&typeof value==='object'?value.amount:value;return raw===null||raw===undefined||raw===''?null:Number.isFinite(Number(raw))?Number(raw):null;};
const wbStatuses={sold:'Получен покупателем / выкуплен',ready_for_pickup:'Ожидает получения в ПВЗ',sorted:'Отсортирован WB',waiting:'В работе WB',canceled:'Отменён',canceled_by_client:'Отменён покупателем при получении',declined_by_client:'Отменён покупателем',defect:'Отменён: брак',accepted_by_carrier:'Принят перевозчиком',sent_to_carrier:'Передан перевозчику',canceled_by_carrier:'Отменён перевозчиком'};
const supplierStatuses={new:'Заказан · ожидает сборки',confirm:'На сборке · ожидает отгрузки',complete:'В доставке',cancel:'Отменён продавцом',cancel_carrier:'Отменён перевозчиком'};
const closedWBStatuses=new Set(['sold','canceled','canceled_by_client','declined_by_client','defect','canceled_by_carrier','cancel','cancel_carrier']);
function wbFbsOrderState(state){
 const wbStatus=typeof state?.wbStatus==='string'?state.wbStatus.trim():'';
 const supplierStatus=typeof state?.supplierStatus==='string'?state.supplierStatus.trim():'';
 const status=wbStatus&&wbStatus!=='waiting'
  ?wbStatuses[wbStatus]||'Неизвестный статус WB: '+wbStatus
  :supplierStatuses[supplierStatus];
 return {status:status||'Статус не получен',substatus:supplierStatuses[supplierStatus]||'',
  rawStatus:status?[supplierStatus,wbStatus].filter(Boolean).join(' / '):'unknown'};
}
async function readWBFbsStatusBatch(orders,request){
 const data=await request('wbStatuses',{orders});
 if(!Array.isArray(data?.orders))throw Error('Статусы WB не получены');
 return data.orders;
}
const orderTimestamp=date=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(date)?date:date+'+03:00');
const ozonStatuses={awaiting_registration:'Ожидает регистрации',acceptance_in_progress:'Приёмка',awaiting_approve:'Ожидает подтверждения',awaiting_packaging:'Ожидает сборки',awaiting_deliver:'Ожидает отгрузки',arbitration:'Спор',client_arbitration:'Спор покупателя',delivering:'Доставляется',driver_pickup:'У курьера',delivered:'Доставлен',cancelled:'Отменён',not_accepted:'Не принят',sent_by_seller:'Отправлен продавцом'};
const ozonSubstatuses={posting_created:'Создан',posting_packing:'На упаковке',posting_transferring_to_delivery:'Передаётся в доставку',posting_on_way_to_city:'В пути в город доставки',posting_on_way_to_pickup_point:'В пути в ПВЗ',posting_in_pickup_point:'Ожидает получения в ПВЗ',posting_received:'Получен в ПВЗ',posting_delivered:'Доставлен курьером',posting_returned_to_warehouse:'Возвращён на склад',posting_canceled:'Отменён'};
function ozonPostingState(posting){
 return {
  shipmentAt:posting.shipment_date||'',
  status:ozonStatuses[posting.status]||'Неизвестный статус: '+posting.status,
  substatus:ozonSubstatuses[posting.substatus]||posting.substatus||'',
  rawStatus:[posting.status,posting.substatus].filter(Boolean).join(' / ')
 };
}
export function normalizeOzonPostings(postings,source){return postings.flatMap(posting=>(posting.products||[]).map((product,index)=>{const price=amount(product.price);return {...ozonRoute(posting,product),id:source+':'+posting.posting_number+':'+(product.sku||product.offer_id||index),source,orderId:String(posting.posting_number),sku:String(product.offer_id||''),name:String(product.name||product.offer_id||''),orderedAt:posting.created_at||posting.in_process_at||'',dateLabel:posting.created_at?'Создано':'Начало обработки',eventAt:'',...ozonPostingState(posting),quantity:Number(product.quantity)||1,price,currency:product.price?.currency||product.currency_code||'RUB',buyoutByMarketplace:product.is_marketplace_buyout===true};}));}
export function normalizeWBFbs(orders,statuses){
 const byId=new Map(statuses.map(row=>[String(row.id),row]));
 return orders.map(order=>{
  const price=amount(order.convertedPrice??order.price);
  return {...wbRoute(order),id:'wb-fbs:'+order.id,source:'wb-fbs',orderId:String(order.id),sku:String(order.article||''),
   name:String(order.article||order.nmId||''),orderedAt:order.createdAt||'',eventAt:'',shipmentAt:'',quantity:1,
   price:price===null?null:price/100,currency:Number(order.convertedCurrencyCode??order.currencyCode)===643?'RUB':String(order.convertedCurrencyCode??order.currencyCode??''),
   ...(typeof order.rid==='string'&&order.rid?{wbRid:order.rid}:{}),
   ...wbFbsOrderState(byId.get(String(order.id)))};
 });
}
function wbSellerPrice(row){
 const price=amount(row.priceWithDisc);
 return price>0?price:null;
}
const wbStatisticsDate=start=>new Date(start+3*3600000).toISOString().slice(0,-1);
function wbPricesByRid(orders){
 const prices=new Map();
 for(const row of orders){
  if(typeof row?.srid!=='string'||!row.srid)continue;
  const price=wbSellerPrice(row);
  if(price!==null)prices.set(row.srid,price);
 }
 return prices;
}
function checkedWBReport(report){
 if(!Array.isArray(report))throw Error('Неожиданный формат отчёта WB');
 if(report.length>=80000)throw Error('Отчёт слишком большой: сократите период');
 return report;
}

async function readWBFbsOrders(period,request,onProgress,pause){
 const orders=new Map(),states=new Map();
 for(let start=period.start;start<=period.end;start+=29*86400000){
  let next=0,dateFrom=Math.floor(start/1000);
  const seen=new Set(),end=Math.min(period.end,start+29*86400000-1);
  for(let page=0;;page++){
   if(page>=1000)throw Error('Слишком много страниц WB');
   onProgress('Чтение WB · FBS, страница '+(page+1));
   const data=await request('wbOrders',{dateFrom,dateTo:Math.floor(end/1000),limit:1000,next});
   if(!Array.isArray(data?.orders))throw Error('Неожиданный формат WB');
   for(const row of data.orders)orders.set(String(row.id),row);
   if(data.directFrom!=null)dateFrom=data.directFrom;
   for(const state of data.preparedStates??[])states.set(String(state.id),state);
   if(!data.orders.length||data.next===undefined||String(data.next)==='0')break;
   const cursor=String(data.next);
   if(!/^[0-9]+$/.test(cursor)||(typeof data.next==='number'&&!Number.isSafeInteger(data.next))||seen.has(cursor))throw Error('Некорректный курсор WB; сократите период');
   seen.add(cursor);next=cursor;await pause(250);
  }
 }
 return {orders:[...orders.values()],states};
}
export function normalizeWBReports(orders,sales){
 const map=new Map(),salesRoute=wbRoutes(sales);
 for(const row of orders){
  if(!row.srid||/продавца/i.test(row.warehouseType||''))continue;
  map.set(row.srid,{id:'wb-fbw:'+row.srid,source:'wb-fbw',orderId:row.srid,sku:row.supplierArticle||'',
   ...wbRoute(row),name:row.subject||row.supplierArticle||'',orderedAt:row.date||'',eventAt:row.isCancel?row.cancelDate||'':'',
   shipmentAt:'',quantity:1,price:amount(row.finishedPrice),sellerPrice:wbSellerPrice(row),currency:'RUB',
   status:row.isCancel?'Отменён':'Заказан · этап доставки API не сообщает',
   substatus:row.warehouseType?'':'Схема склада в отчёте WB не указана',
   rawStatus:row.isCancel?'isCancel=true':'order',warehouseType:row.warehouseType||'Не указан'});
 }
 for(const sale of [...sales].sort((a,b)=>(a.date||'').localeCompare(b.date||''))){
  if(!sale.srid||/продавца/i.test(sale.warehouseType||''))continue;
  const row=map.get(sale.srid)||{id:'wb-fbw:'+sale.srid,source:'wb-fbw',orderId:sale.srid,
   sku:sale.supplierArticle||'',name:sale.subject||sale.supplierArticle||'',orderedAt:'',shipmentAt:'',
   quantity:1,price:amount(sale.finishedPrice),sellerPrice:null,currency:'RUB',substatus:'',warehouseType:sale.warehouseType||'Не указан'};
  const path=salesRoute(row);
  if(!row.origin&&path.origin)row.origin=path.origin;
  if(!row.destination&&path.destination)row.destination=path.destination;
  row.eventAt=sale.date||'';
  row.status=String(sale.saleID).startsWith('R')?'Возврат':String(sale.saleID).startsWith('S')?'Выкуплен':'Событие из отчёта продаж · тип не определён';
  if(row.status==='Выкуплен')row.sellerPrice=wbSellerPrice(sale)??row.sellerPrice;
  row.rawStatus='saleID='+sale.saleID;
  map.set(sale.srid,row);
 }
 return [...map.values()];
}
export async function* readOzonPostingPages(source,period,request,{financialData=!!period.credentials&&!relayEnabled(),onProgress=()=>{},pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),signal}={}){
 const operation=source==='ozon-fbs'?'ozonFbs':source==='ozon-fbo'?'ozonFbo':null;
 if(!operation)throw Error('Неизвестная схема Ozon');
 let cursor='',since=period.since;
 const seen=new Set();
 for(let page=1;page<=1000;page++){
  signal?.throwIfAborted();
  onProgress(`Чтение ${orderSources[source]}, страница ${page}`);
  const data=await request(operation,{
   cursor,limit:100,sort_dir:'ASC',filter:{since,to:period.to},
   with:{analytics_data:false,financial_data:financialData}
  });
  signal?.throwIfAborted();
  if(!Array.isArray(data?.postings))throw Error('Неожиданный формат списка Ozon');
  if(data.directSince)since=data.directSince;
  yield data.postings;
  if(!data.has_next)return;
  if(!data.cursor||seen.has(data.cursor)||!data.postings.length)throw Error('Ozon повторил курсор; загрузка не завершена');
  seen.add(data.cursor);
  cursor=data.cursor;
  await pause(250);
 }
 throw Error('Слишком много страниц; сократите период');
}
export async function loadOrderSource(source,period,request,onProgress=()=>{},pause=ms=>new Promise(r=>setTimeout(r,ms))){
 if(!orderSources[source])throw Error('Неизвестная схема');let rows=[];
 // A historical refresh must never replace the seven live days with an
 // older monthly export. Fetch both before exposing any rows to the caller.
 const weekStart=Date.parse(dayKey(new Date())+'T00:00:00+03:00')-6*86400000;
 const combined=period.credentials&&relayEnabled()&&period.start<weekStart&&period.end>=weekStart;
 if(combined){
  const recent=await readLivePostings(period.credentials,source,{start:weekStart,end:period.end});
  if(!recent)throw Error('Сервер Mac ещё не подготовил заказы за текущую неделю.');
  const end=weekStart-1;
  const older=await loadOrderSource(source,{...period,end,to:new Date(end).toISOString()},request,onProgress,pause);
  rows=[...older,...recent];
 }else if(source.startsWith('ozon')){
  const copy=await readLivePostings(period.credentials,source,period);
  if(copy)rows=copy;
  else for await(const postings of readOzonPostingPages(source,period,request,{onProgress,pause}))rows.push(...normalizeOzonPostings(postings,source));
 }
 else if(source==='wb-fbs'){
  const {orders,states}=await readWBFbsOrders(period,request,onProgress,pause),statuses=[...states.values()];
  const missing=orders.filter(row=>!states.has(String(row.id)));
  for(let i=0;i<missing.length;i+=1000){
   await pause(250);
   onProgress('Получаем статусы WB · FBS');
   statuses.push(...await readWBFbsStatusBatch(missing.slice(i,i+1000).map(row=>row.id),request));
  }
  rows=normalizeWBFbs(orders,statuses);
 }else{
  const filter={dateFrom:wbStatisticsDate(period.start),flag:0};
  onProgress('Чтение заказов WB из отчёта');
  const orders=checkedWBReport(await request('wbReportOrders',filter));
  onProgress('Чтение выкупов и возвратов WB');
  const sales=checkedWBReport(await request('wbReportSales',filter));
  rows=normalizeWBReports(orders,sales);
 }
 if(period.credentials)applyLivePhotos(period.credentials,source,rows);
 if(rows.some(row=>!row.orderId||row.orderId==='undefined'||!Number.isSafeInteger(row.quantity)||row.quantity<1||(row.price!==null&&(!Number.isFinite(row.price)||row.price<0))))throw Error('Площадка вернула некорректные строки заказов; снимок не заменён');
 const inPeriod=date=>{const stamp=orderTimestamp(date);return stamp>=period.start&&stamp<=period.end;};return [...new Map(rows.filter(row=>inPeriod(row.orderedAt||row.eventAt)).map(row=>[row.id,row])).values()];
}
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const orderDetail=row=>row.source==='wb-fbs'?row.status:row.substatus||row.status;
const orderStatusRank=status=>/отмен/i.test(status)?6:/возврат/i.test(status)?5:/получен(?:\s|$)|выкуплен|^доставлен(?:\s|$)/i.test(status)?4:/ожидает получения/i.test(status)?3:/ожидает сборки|на сборке|ожидает упаковки/i.test(status)?0:/ожидает отгрузки/i.test(status)?1:/достав|перевозчик/i.test(status)?2:7;
export function sortOrderRows(rows){return [...rows].sort((a,b)=>Number(a.source.startsWith('ozon'))-Number(b.source.startsWith('ozon'))||orderStatusRank(a.status)-orderStatusRank(b.status)||a.status.localeCompare(b.status,'ru')||(b.orderedAt||b.eventAt).localeCompare(a.orderedAt||a.eventAt)||a.sku.localeCompare(b.sku,'ru'));}
function orderPrintActions(sku,product){
 const hasLabel=product?.labelPdf?.data?.startsWith('data:application/pdf;base64,');
 return `<span class="order-print-actions">
  <button type="button" class="print-action print-action--label" data-order-label-sku="${escape(sku||'')}" ${hasLabel?'':'disabled'} title="${hasLabel?'Открыть этикетку этого товара':'Прикрепите PDF этикетки в карточке товара'}">${printActionIcon('label')}${hasLabel?'Открыть этикетку':'Нет этикетки'}</button>
  <button type="button" class="print-action print-action--model" data-order-model-sku="${escape(sku||'')}" disabled title="Проверяем сохранённую модель">${printActionIcon('model')}Печать модели</button>
 </span>`;
}

function activePrinter(database,id){
 return id&&database.workshopPrinters?.find(p=>p.id===id&&p.status==='active');
}
function printRecord(database,key,legacyKey){
 const records=database.orderPrinting;
 if(records&&Object.hasOwn(records,key))return records[key];
 // The former order-wide note carries a stage only. Never infer a machine
 // from a purchase or allow an old name to become a selectable printer.
 const old=records?.[legacyKey];
 return old?{done:old.done}:null;
}
function printValue(database,record){
 if(record?.done)return 'done';
 if(!record)return '';
 return activePrinter(database,record.printerId)?'printer:'+record.printerId:'printing';
}
function orderPrintPicker(row,database){
 const key=JSON.stringify([row.source,row.orderId,row.id||row.sku]);
 const old=JSON.stringify([row.source,row.orderId]);
 const printers=(database.workshopPrinters||[]).filter(p=>p.status==='active');
 const options=[['','Не начата'],['printing','Печатается'],...printers.map(p=>['printer:'+p.id,'Печатается · '+printerLabel(p)]),['done','Распечатано']];
 const value=printValue(database,printRecord(database,key,old));
 return `<label class="order-print-state">Печать<select class="ui-select" data-order-print="${escape(key)}" data-order-legacy="${escape(old)}" aria-label="Печать заказа ${escape(row.orderId)} · ${escape(row.sku||row.name||'')}">${options.map(([id,text])=>`<option value="${escape(id)}"${id===value?' selected':''}>${escape(text)}</option>`).join('')}</select><small></small></label>`;
}
function syncPrintPicker(field,database){
 const record=printRecord(database,field.dataset.orderPrint,field.dataset.orderLegacy);
 const printer=activePrinter(database,record?.printerId);
 field.dataset.stage=record?.done?'done':record?'printing':'idle';
 field.value=printValue(database,record);
 field.nextElementSibling.textContent=record?.done?record.completedOn||'':printer?printerLabel(printer):
  record?'Принтер не выбран':'';
}
const pendingPrintSaves=new WeakMap();
function bindPrintPickers(root,database,save,status){
 let pending=pendingPrintSaves.get(database);
 if(!pending)pendingPrintSaves.set(database,pending=new Map());
 for(const field of root.querySelectorAll('[data-order-print]')){
  const key=field.dataset.orderPrint,old=field.dataset.orderLegacy;
  syncPrintPicker(field,database);
  if(pending.has(key)){
   field.disabled=true;
   pending.get(key).add(field);
  }
  field.onchange=async()=>{
   if(pending.has(key)||!root.contains(field)){syncPrintPicker(field,database);return;}
   const records=database.orderPrinting??={},before=records[key],value=field.value;
   if(value.startsWith('printer:')){
    const printer=activePrinter(database,value.slice(8));
    if(!printer){
     syncPrintPicker(field,database);
     status.textContent='Принтер недоступен. Выберите работающий принтер.';
     return;
    }
    records[key]={done:false,printerId:printer.id};
   }else if(value==='done'){
    const printer=activePrinter(database,before?.printerId);
    records[key]={done:true,completedOn:printer?printerLabel(printer):before?.completedOn||''};
   }else if(value==='printing')records[key]={done:false};
   else if(records[old])records[key]=null;
   else delete records[key];
   const changed=records[key],controls=new Set();
   pending.set(key,controls);
   for(const item of root.querySelectorAll('[data-order-print]')){
    if(item.dataset.orderPrint!==key)continue;
    controls.add(item);
    syncPrintPicker(item,database);
    item.disabled=true;
   }
   try{if(await save()===false)throw Error();}
   catch{
    if(records[key]===changed){
     if(before!==undefined)records[key]=before;
     else delete records[key];
    }
    status.textContent='Не удалось сохранить отметку печати. Повторите выбор.';
   }finally{
    pending.delete(key);
    for(const item of controls){
     syncPrintPicker(item,database);
     item.disabled=false;
    }
   }
  };
 }
}

// Returns take precedence when a cancelled posting also has a return substatus.
function orderException(row){
 if(returnedOrderLine(row)||/^saleID=R/.test(row.rawStatus)||/posting_returned/i.test(row.substatus))return 'return';
 if(cancelledOrderLine(row)||/отмен|cancel|не принят/i.test([row.status,row.substatus].join(' ')))return 'cancel';
 return '';
}
function exceptionBadge(row){
 const kind=orderException(row);
 return kind?'<span class="sale-outcome" data-outcome="'+kind+'">'+(kind==='return'?'Возврат':'Отмена')+'</span>':'';
}
function orderRouteLabel(row){
 const text=desktopRouteText(row);
 return text?'<small class="sale-route">'+escape(text)+'</small>':'';
}
export function renderOrderTables(rows,products,formatDate=value=>value||'—',printDatabase){const bySku=new Map(products.map(p=>[p.sku,p]));const bodies=['wb','ozon'].map(market=>{const items=rows.filter(row=>row.source.startsWith(market));if(!items.length)return '';const statuses=new Map();for(const row of items){
 if(printDatabase&&orderException(row)){
  const title='Возвраты и отмены';
  if(!statuses.has(title))statuses.set(title,[]);
  statuses.get(title).push(row);
  continue;
 }
 if(!statuses.has(row.status))statuses.set(row.status,[]);statuses.get(row.status).push(row);}return `<tbody class="stock-market-group" data-market="${market}"><tr class="stock-platform-heading"><th colspan="7" scope="rowgroup"><span class="stock-market-badge">${market==='wb'?'WB':'OZ'}</span><strong>${market==='wb'?'Wildberries':'Ozon'}</strong><small>На этой странице: заказов ${new Set(items.map(row=>row.orderId)).size} · позиций ${items.length}</small></th></tr>${[...statuses].map(([status,group])=>`<tr class="stock-group-heading order-status-group"><th colspan="7" scope="rowgroup"><span class="order-status-dot" data-tone="${orderStatusRank(status)}"></span>${escape(status)}<span>Заказов: ${new Set(group.map(row=>row.orderId)).size} · позиций: ${group.length}</span></th></tr>${group.map(row=>{const product=bySku.get(row.sku),name=product?.name||row.name;return `<tr class="stock-item-row"><th scope="row" class="stock-product-cell"><div class="table-product-with-photo">${tableProductPhoto(row,product,market)}<span class="table-product-copy"><span class="sku-with-copy"><strong class="stock-sku">${escape(row.sku||'Артикул не получен')}</strong>${skuCopyButton(row.sku)}</span><small class="stock-product-name" title="${escape(name)}">${escape(name)}</small>${orderPrintActions(row.sku,product)}</span></div></th><td class="order-id-cell">${escape(row.orderId)}<small class="stock-scheme">${orderSources[row.source]}</small>${printDatabase?orderPrintPicker(row,printDatabase):''}</td><td class="order-date-cell">${escape(formatDate(row.orderedAt))}${row.dateLabel?'<small>'+escape(row.dateLabel)+'</small>':''}</td><td class="order-detail-cell">${printDatabase?exceptionBadge(row):''}${escape(orderDetail(row))}${row.buyoutByMarketplace?'<small class="order-buyout">Выкуп маркетплейсом</small>':''}<details class="order-api-status"><summary>Статус API</summary><small>${escape(row.rawStatus)}</small></details></td><td class="stock-number">${row.quantity}</td><td class="stock-number">${row.price===null?'—':escape(new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(row.price)+' '+(row.currency==='RUB'?'₽':row.currency))}</td><td class="order-event-cell">${printDatabase?orderRouteLabel(row):''}${row.shipmentAt?'<small>Отгрузка</small>'+escape(formatDate(row.shipmentAt)):row.eventAt?'<small>Выкуп / возврат / отмена</small>'+escape(formatDate(row.eventAt)):printDatabase&&desktopRouteText(row)?'':'—'}</td></tr>`;}).join('')}`).join('')}</tbody>`;}).join('');return `<section class="stock-market order-market stock-combined-table"><div class="stock-table-scroll"><table class="stock-data-table order-data-table"><caption class="stock-sr-only">Заказы Wildberries и Ozon по статусам</caption><thead><tr><th scope="col">Артикул / товар</th><th scope="col">Заказ / схема</th><th scope="col">Дата заказа</th><th scope="col">Этап / подробности</th><th scope="col" class="stock-number">Кол-во</th><th scope="col" class="stock-number">Цена за шт.</th><th scope="col">Отгрузка / событие</th></tr></thead>${bodies}</table></div></section>`;}

export function dailyOrderCounts(rows,coverage){
 const days=new Map(),seen=new Set();
 for(const row of rows){
  const key=row.source+':'+row.orderId;
  if(seen.has(key)||!row.orderedAt)continue;
  const stamp=/(?:Z|[+-]\d\d:\d\d)$/.test(row.orderedAt)?row.orderedAt:row.orderedAt+'+03:00';
  const date=new Date(stamp);
  if(!Number.isFinite(date.getTime()))continue;
  seen.add(key);
  const day=dayKey(date);
  if(!days.has(day))days.set(day,{day,wb:0,ozon:0});
  days.get(day)[row.source.startsWith('wb-')?'wb':'ozon']++;
 }
 const keys=[...days.keys()].sort();
 const first=keys[0]??coverage?.from;
 if(!first)return [];
 const lastOrderDay=keys.at(-1),through=coverage?.to;
 const last=through&&(!lastOrderDay||through>lastOrderDay)?through:lastOrderDay;
 const result=[];
 for(let time=Date.parse(first),end=Date.parse(last);time<=end;time+=86400000){
  const day=new Date(time).toISOString().slice(0,10);
  result.push(days.get(day)||{day,wb:0,ozon:0});
 }
 return result;
}
export function smoothOrderPath(points){if(!points.length)return '';if(points.length===1)return `M ${points[0][0]} ${points[0][1]}`;const slopes=points.slice(1).map((p,i)=>(p[1]-points[i][1])/(p[0]-points[i][0])),tangents=points.map((_,i)=>i===0?slopes[0]:i===points.length-1?slopes.at(-1):slopes[i-1]*slopes[i]<=0?0:2/(1/slopes[i-1]+1/slopes[i]));return `M ${points[0][0]} ${points[0][1]}`+points.slice(1).map((p,i)=>{const a=points[i],dx=(p[0]-a[0])/3;return ` C ${a[0]+dx} ${a[1]+tangents[i]*dx} ${p[0]-dx} ${p[1]-tangents[i+1]*dx} ${p[0]} ${p[1]}`;}).join('');}
export function rollingOrders5Days(rows,coverage){const days=dailyOrderCounts(rows,coverage),values=new Map(days.map(d=>[d.day,d.wb+d.ozon]));return days.map(d=>{let sum=0;const time=Date.parse(d.day+'T12:00:00Z');for(let offset=0;offset<5;offset++)sum+=values.get(new Date(time-offset*86400000).toISOString().slice(0,10))||0;return {day:d.day,average:sum/5};});}
export function chartPeriodKey(day,period='days'){if(period==='months')return day.slice(0,7)+'-01';if(period==='weeks'){const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);return date.toISOString().slice(0,10);}return day;}
const chartWindowSize=14;
export function orderChartPeriods(rows,period='days',coverage){
 const buckets=new Map();
 for(const day of dailyOrderCounts(rows,coverage)){
  const key=chartPeriodKey(day.day,period);
  if(!buckets.has(key))buckets.set(key,{day:key,wb:0,ozon:0});
  const bucket=buckets.get(key);
  bucket.wb+=day.wb;
  bucket.ozon+=day.ozon;
 }
 return [...buckets.values()];
}
export function rollingChartPeriods(rows,period='days',coverage){
 const buckets=new Map();
 for(const day of rollingOrders5Days(rows,coverage)){
  const key=chartPeriodKey(day.day,period);
  buckets.set(key,{...day,periodDay:key});
 }
 return [...buckets.values()];
}
export function chartVisiblePeriods(items,start=Math.max(0,items.length-chartWindowSize)){
 return items.slice(start,start+chartWindowSize);
}
const chartShowsDate=(index,count,width)=>{const stride=Math.ceil(count/Math.max(2,Math.floor((width-60)/46)));return index===0||index===count-1||index%stride===0&&index<count-1-Math.max(0,stride-1);};
const chartDateLabel=(day,period)=>period==='months'?day.slice(5,7)+'.'+day.slice(2,4):day.slice(8)+'.'+day.slice(5,7);
const chartDate=day=>day.split('-').reverse().join('.');
const chartNumber=value=>value.toLocaleString('ru-RU',{maximumFractionDigits:1});
const orderPlural=new Intl.PluralRules('ru-RU');
const orderWord=count=>({one:'заказ',few:'заказа',many:'заказов',other:'заказа'})[orderPlural.select(count)];
function chartDateText(day,x,period,index,count,width){
 const hidden=index<0||index>=count||!chartShowsDate(index,count,width);
 return `<text class="chart-date" x="${x}" y="244" text-anchor="middle"${hidden?' hidden':''}>${chartDateLabel(day,period)}</text>`;
}
function chartPlot(body,id,left,width,height,step,containerWidth,start){
 return `<defs><clipPath id="${id}"><rect x="${left}" y="0" width="${width}" height="${height}"/></clipPath></defs>
 <g clip-path="url(#${id})"><g data-chart-track data-step="${step}" data-label-width="${Math.max(160,Number(containerWidth)||400)}" transform="translate(${-start*step} 0)">${body}</g></g>`;
}
function dailyChartHeading(days,period){
 const total=days.reduce((sum,day)=>sum+day.wb+day.ozon,0);
 return `${chartDate(days[0].day)} — ${chartDate(days.at(-1).day)} · ${period==='months'?'Месяцы':period==='weeks'?'Недели':'Дни'} · Заказов: ${total}`;
}
export function renderRollingOrders5Days(rows,containerWidth=720,period='days'){
 return renderRollingOrderChart(chartVisiblePeriods(rollingChartPeriods(rows,period)),containerWidth,period);
}
function renderRollingOrderChart(days,containerWidth,period,start=0){
 if(!days.length)return '';
 const count=Math.min(days.length,chartWindowSize);
 const width=Math.max(400,Math.round(containerWidth)||400,count*40+60);
 const left=42,right=18,top=42,bottom=218,step=(width-left-right)/count;
 const peak=days.reduce((max,day)=>Math.max(max,day.average),0);
 const tick=Math.max(.2,Math.ceil(peak/4*5)/5),maximum=tick*4;
 const x=i=>left+step*(i+.5),y=n=>bottom-n/maximum*(bottom-top);
 const path=smoothOrderPath(days.map((day,index)=>[x(index),y(day.average)]));
 const latest=days[start+count-1];
 const marks=days.map((day,index)=>`<g data-chart-point${index<start||index>=start+count?' aria-hidden="true"':''}>
  <title>${day.day}: ${chartNumber(day.average)} заказа в день</title>
  <circle cx="${x(index)}" cy="${y(day.average)}" r="3" fill="#5a8351" stroke="white" stroke-width="1.5"/>
  <circle class="rolling-value-badge" cx="${x(index)}" cy="${y(day.average)-17}" r="12" fill="url(#rolling-value-badge)" stroke="#c4d5b4" stroke-width="1"/>
  <text class="rolling-point-number" x="${x(index)}" y="${y(day.average)-13.5}" text-anchor="middle">${chartNumber(day.average)}</text>
  ${chartDateText(day.periodDay||day.day,x(index),period,index-start,count,Math.max(160,Number(containerWidth)||400))}</g>`).join('');
 const line=`<path d="${path} L ${x(days.length-1)} ${bottom} L ${x(0)} ${bottom} Z" fill="url(#rolling-five-fill)"/><path d="${path}" fill="none" stroke="#5a8351" stroke-width="2.7" stroke-linecap="round"/>`;
 return `<div class="orders-chart-head"><div><small class="orders-chart-eyebrow">СКОЛЬЗЯЩЕЕ СРЕДНЕЕ</small><h3>Среднее число заказов за день</h3><p>Окно 5 дней · WB и Ozon вместе${period==='days'?'':' · на конец периода'}</p></div><div class="rolling-latest"><strong>${chartNumber(latest.average)}</strong><span>в день<br><span data-rolling-date>на ${chartDate(latest.day)}</span></span></div></div><p class="rolling-explanation">Каждая точка — среднее за этот день и 4 предыдущих. Дни без заказов учитываются. По загруженным данным, до вычета возвратов.</p><div class="orders-chart-scroll"><svg role="img" aria-label="Скользящее среднее заказов за 5 дней" viewBox="0 0 ${width} 260" data-visible-periods="${count}" style="width:100%;height:auto;min-width:0"><defs><radialGradient id="rolling-value-badge" cx="30%" cy="20%" r="90%"><stop offset="0%" stop-color="#ffffff"/><stop offset="60%" stop-color="#f3f8eb"/><stop offset="100%" stop-color="#cbdcbb"/></radialGradient><linearGradient id="rolling-five-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6b9460" stop-opacity=".23"/><stop offset="100%" stop-color="#6b9460" stop-opacity=".025"/></linearGradient></defs>${[0,1,2,3,4].map(i=>{const v=maximum*i/4;return `<g class="chart-axis"><line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" stroke="#e7ece2" stroke-dasharray="3 5"/><text x="${left-12}" y="${y(v)+4}" text-anchor="end">${chartNumber(v)}</text></g>`;}).join('')}${chartPlot(line+marks,'rolling-plot-clip',left,width-left-right,260,step,containerWidth,start)}</svg></div><p class="orders-stats-note">Окно всегда составляет 5 календарных дней; отсутствующие в загруженных данных заказы не учитываются.</p>`;
}
const returnedOrderLine=row=>/возврат|возвращ[её]н|returned/i.test([row.status,row.substatus,row.rawStatus].join(' '));
const cancelledOrderLine=row=>/отмен|cancel|declined|defect|not_accepted/i.test([row.status,row.rawStatus].join(' '));
const orderCostBreakdown=[['materials','Материалы'],['printing','Печать'],['electricity','Электричество'],['labor','Труд']];
const purchaseStatuses=new Set(['sold','delivered','posting_received','posting_delivered',
 'Выкуплен','Получен покупателем / выкуплен','Доставлен','Получен в ПВЗ','Доставлен курьером']);
const purchasedOrderLine=row=>[...(row.rawStatus||'').split(' / '),row.status,row.substatus].some(status=>purchaseStatuses.has(status));
function orderMoney(items,profitForRow){
 const result={revenue:0,missingRevenue:0,profit:0,missingProfit:0,profitQuantity:0,purchasedProfit:0,returnLoss:0,missingReturnLoss:0,packaging:0,purchasedLines:0,missingPurchasedProfit:0,cost:0,missingCost:0,profitRevenue:0,materials:0,printing:0,electricity:0,labor:0,lines:0,saleLines:0};
 for(const row of items){
  const returned=returnedOrderLine(row)||cancelledOrderLine(row);
  result.lines++;
  const hasPrice=row.currency==='RUB'&&Number.isFinite(row.price);
  if(!returned){
   result.saleLines++;
   if(hasPrice)result.revenue+=row.price*row.quantity;
   else result.missingRevenue++;
  }
  const amounts=profitForRow?.(row,returned)??{};
  const {profit,cost}=amounts;
  if(!returned&&purchasedOrderLine(row)){
   result.purchasedLines++;
   if(Number.isFinite(profit))result.purchasedProfit+=profit*row.quantity;
   else result.missingPurchasedProfit++;
  }
  if(returned){
   if(Number.isFinite(profit))result.returnLoss+=profit*row.quantity;
   else result.missingReturnLoss++;
  }
  if(Number.isFinite(profit)){
   result.profit+=profit*row.quantity;
   if(!returned){
    result.profitQuantity+=row.quantity;
    if(hasPrice)result.profitRevenue+=row.price*row.quantity;
   }
  }else result.missingProfit++;
  if(!returned){
   if(Number.isFinite(cost)){
    result.cost+=cost*row.quantity;
    for(const [key] of orderCostBreakdown)result[key]+=(amounts[key]??0)*row.quantity;
    result.packaging+=(amounts.packaging??0)*row.quantity;
   }
   else result.missingCost++;
  }

 }
 return result;
}
const productOrdersMetrics=[
 ['revenue','missingRevenue','Сумма заказов'],
 ['cost','missingCost','Себестоимость'],
 ['profit','missingProfit','Расчётная прибыль'],
 ['averageProfit','missingProfit','Средняя прибыль за шт.']
];
const productOrdersRubles=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const productOrdersUnits=new Intl.NumberFormat('ru-RU');
const productOrdersEmpty='За выбранный период и по этим фильтрам заказов для расчёта нет.';

function sumProductOrders(results){
 const total={quantity:0,lines:0,revenue:0,missingRevenue:0,cost:0,missingCost:0,profit:0,missingProfit:0,profitQuantity:0};
 for(const result of results){
  for(const key of Object.keys(total))total[key]+=result[key];
 }
 return total;
}

function renderProductOrderCells(result){
 const averageProfit=result.profitQuantity?result.profit/result.profitQuantity:null;
 return `<td class="stock-number" data-label="Заказано, шт.">${productOrdersUnits.format(result.quantity)}</td>`+
  productOrdersMetrics.map(([key,missing,label])=>{
   const known=result.lines-result[missing];
   const value=key==='averageProfit'?averageProfit:result[key];
   return `<td class="stock-number" data-label="${label}">${known&&value!==null?productOrdersRubles.format(value):'—'}${known&&known<result.lines?`<small>По ${known} из ${result.lines} поз.</small>`:''}</td>`;
  }).join('');
}

function renderProductOrdersTable(label,entries,totalLabel,total){
 return `<div class="product-orders-scroll"><table class="stock-data-table product-orders-table" aria-label="${label}">
  <thead><tr><th scope="col">${entries?'Товар':'Площадки'}</th><th scope="col" class="stock-number">Заказано, шт.</th>${productOrdersMetrics.map(([, , metric])=>`<th scope="col" class="stock-number">${metric}</th>`).join('')}</tr></thead>
  ${entries?`<tbody>${entries}</tbody>`:''}<tfoot><tr><th scope="row">${totalLabel}</th>${renderProductOrderCells(total)}</tr></tfoot>
 </table></div>`;
}

function renderProductOrders(rows,products,profitForRow,{from,to,today,query,source,hasOrders}){
 if(!validDay(from)||!validDay(to)||from>to||to>today)return '<p>Укажите период по сегодня включительно.</p>';
 if(!hasOrders)return '<p>Чтобы получить данные для отчёта, откройте «Продажи» и нажмите «Загрузить / обновить заказы».</p>';
 const start=orderTimestamp(from+'T00:00:00'),end=orderTimestamp(to+'T23:59:59.999');
 const bySku=new Map(products.filter(product=>product.sku?.trim()).map(product=>[product.sku.trim(),product]));
 const byMarket={wb:new Map(),ozon:new Map()};
 let purchased=0,pending=0,excluded=0,missingWbPrice=false;
 for(const row of rows){
  const date=orderTimestamp(row.orderedAt);
  if(!(date>=start&&date<=end))continue;
  const sku=row.sku?.trim()||'',product=bySku.get(sku);
  if(query&&![sku,row.name,product?.name,row.orderId].some(value=>(value||'').toLocaleLowerCase().includes(query)))continue;
  if(returnedOrderLine(row)||cancelledOrderLine(row)){excluded+=row.quantity;continue;}
  if(row.source.startsWith('wb-')&&!Number.isFinite(row.sellerPrice))missingWbPrice=true;
  if(purchasedOrderLine(row))purchased+=row.quantity;
  else pending+=row.quantity;
  const grouped=byMarket[row.source.startsWith('wb-')?'wb':'ozon'];
  const key=sku?'sku:'+sku:'unknown:'+row.source+':'+row.id;
  if(!grouped.has(key))grouped.set(key,{sku,product,items:[]});
  grouped.get(key).items.push(row);
 }
 const units=value=>productOrdersUnits.format(value)+' шт.';
 const coverage=`<p class="product-orders-note">Заказано ${units(purchased+pending+excluded)} · Выкуплено ${units(purchased)} · Без подтверждённого выкупа ${units(pending)}${excluded?' · Возвраты и отмены '+units(excluded):''}</p>`;
 if(!byMarket.wb.size&&!byMarket.ozon.size)return coverage+`<p>${productOrdersEmpty}</p>`;

 const markets=[['wb','Wildberries'],['ozon','Ozon']].filter(([market])=>source==='all'||source.startsWith(market+'-'));
 const marketTotals=[];
 const sections=markets.map(([market,label])=>{
  const groups=[...byMarket[market].values()].map(({sku,product,items})=>{
   const first=items.find(row=>row.imageUrl)||items[0];
   const quantity=items.reduce((sum,row)=>sum+row.quantity,0);
   return {sku,product,first,name:product?.name||first.name||sku||'Товар без артикула',quantity,...orderMoney(items,profitForRow)};
  }).sort((a,b)=>b.quantity-a.quantity||a.name.localeCompare(b.name,'ru',{numeric:true})||a.sku.localeCompare(b.sku,'ru',{numeric:true}));
  const total=sumProductOrders(groups);
  marketTotals.push(total);
  const entries=groups.map(result=>{
   const {sku,product,first,name}=result;
   const photo=tableProductPhoto(first,product,market);
   return `<tr><th scope="row"><div class="table-product-with-photo">${photo}<span class="table-product-copy"><strong>${escape(name)}</strong>${sku&&name!==sku?`<small>${escape(sku)}</small>`:''}</span></div></th>${renderProductOrderCells(result)}</tr>`;
  }).join('');
  const table=entries?renderProductOrdersTable('Заказы по товарам · '+label,entries,'Итого '+label,total):`<p class="product-orders-note">${productOrdersEmpty}</p>`;
  return `<section class="product-orders-market"><h2>${label}</h2>${table}</section>`;
 }).join('');
 const total=sumProductOrders(marketTotals);
 const overall=markets.length>1?`<div class="product-orders-overall">${renderProductOrdersTable('Общий итог','', 'Всего Wildberries и Ozon',total)}</div>`:'';
 const missingNote=total.missingRevenue||total.missingCost||total.missingProfit?'<p class="product-orders-note">Прочерк означает, что для показателя не хватает данных.</p>':'';
 const wbPriceNote=missingWbPrice?'<p class="product-orders-note">Прибыль по заказам WB без цены продавца пропущена.</p>':'';
 return coverage+wbPriceNote+sections+overall+missingNote;
}

async function readWBPriceUpdates(rows,period,request,onProgress,signal){
 const needsIds=rows.some(row=>row.source==='wb-fbs'&&!row.wbRid);
 const readReport=async operation=>checkedWBReport(await request(operation,{dateFrom:wbStatisticsDate(period.start),flag:0}));
 const [assembly,statistics]=await Promise.allSettled([
  needsIds?readWBFbsOrders(period,request,onProgress,pause=>new Promise(resolve=>setTimeout(resolve,pause))):[],
  readReport('wbReportOrders')
 ]);
 signal.throwIfAborted();
 const issues=[];
 if(assembly.status==='rejected')issues.push(assembly.reason);
 if(statistics.status==='rejected')issues.push(statistics.reason);
 const assemblyIds=new Map((assembly.value?.orders??[]).flatMap(order=>typeof order?.rid==='string'&&order.rid?[[String(order.id),order.rid]]:[]));
 const statisticsPrices=wbPricesByRid(statistics.value??[]);
 const rid=row=>row.source==='wb-fbs'?row.wbRid||assemblyIds.get(row.orderId):row.orderId;
 let purchasePrices=new Map();
 if(rows.some(row=>rid(row)&&!Number.isFinite(row.sellerPrice)&&!statisticsPrices.has(rid(row)))){
  onProgress('Сверяем недостающие цены по выкупам WB…');
  try{
   const sales=await readReport('wbReportSales');
   purchasePrices=wbPricesByRid(sales.filter(sale=>String(sale?.saleID).startsWith('S')));
  }catch(error){issues.push(error);}
 }
 signal.throwIfAborted();
 const patches=new Map();
 let available=0;
 for(const row of rows){
  const key=rid(row),price=statisticsPrices.get(key)??purchasePrices.get(key)??row.sellerPrice;
  const next={};
  if(row.source==='wb-fbs'&&!row.wbRid&&key)next.wbRid=key;
  if(Number.isFinite(price)){
   available++;
   if(price!==row.sellerPrice)next.sellerPrice=price;
  }
  if(Object.keys(next).length)patches.set(row.id,next);
 }
 return {patches,available,issues};
}

export function mountProductOrdersReport({root,database,state={},profitForRow,save,getCredentials=()=>({}),requester,now=()=>new Date()}){
 const today=dayKey(now());
 const filters=state.filters??={from:today.slice(0,8)+'01',to:today,source:'all',query:''};
 let refreshController;
 root.innerHTML=`
  <section class="panel product-orders-report" aria-labelledby="product-orders-title">
   <h1 id="product-orders-title">Заказы по товарам</h1>
   <div class="product-orders-period" role="group" aria-label="Фильтры отчёта по заказам">
    <label>С даты<input id="product-orders-from" type="date" value="${escape(filters.from)}" max="${today}"></label>
    <label>По дату<input id="product-orders-to" type="date" value="${escape(filters.to)}" max="${today}"></label>
    <label>Схема<select id="product-orders-source" class="ui-select"><option value="all">Все схемы</option>${Object.entries(orderSources).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></label>
    <label class="product-orders-search">Товар, артикул или заказ<input id="product-orders-query" type="search" value="${escape(filters.query)}"></label>
   </div>
   ${save?`<div class="product-orders-actions">
    <button id="product-orders-refresh-wb" type="button">Обновить цены WB</button>
    <span id="product-orders-refresh-status" role="status"></span>
   </div>`:''}
   <p class="product-orders-note">По дате заказа (МСК). Итоги за вычетом возвратов и отмен. Прибыль рассчитана при условии выкупа по параметрам карточки.</p>
   <div id="product-orders-results"></div>
  </section>`;
 const $=selector=>root.querySelector(selector);
 const from=$('#product-orders-from'),to=$('#product-orders-to'),source=$('#product-orders-source'),query=$('#product-orders-query'),result=$('#product-orders-results');
 const refresh=$('#product-orders-refresh-wb'),refreshStatus=$('#product-orders-refresh-status');
 source.value=filters.source;
 function draw(){
  Object.assign(filters,{from:from.value,to:to.value,source:source.value,query:query.value});
  const currentDay=dayKey(now());
  from.max=to.max=currentDay;
  const snapshots=(database.orderSnapshots??[]).filter(snapshot=>filters.source==='all'||snapshot.source===filters.source);
  if(refresh){
   refresh.parentElement.hidden=filters.source.startsWith('ozon-');
   refresh.disabled=!!refreshController||!snapshots.some(snapshot=>snapshot.source.startsWith('wb-')&&snapshot.rows.length);
  }
  result.innerHTML=renderProductOrders(snapshots.flatMap(snapshot=>snapshot.rows),database.products,profitForRow,{
   from:filters.from,to:filters.to,today:currentDay,query:filters.query.trim().toLocaleLowerCase(),source:filters.source,hasOrders:snapshots.length>0
  });
  bindTablePhotos(result,database);
 }
 for(const field of [from,to,query])field.oninput=draw;
 source.onchange=draw;
 if(refresh)refresh.onclick=async()=>{
  if(refreshController)return;
  const clickedAt=now(),currentDay=dayKey(clickedAt);
  const earliest=new Date(Date.parse(currentDay)-89*86400000).toISOString().slice(0,10);
  const fromDay=from.value<earliest?earliest:from.value,toDay=to.value;
  if(!validDay(from.value)||!validDay(toDay)||from.value>toDay||toDay>currentDay){
   refreshStatus.textContent='Укажите период по сегодня включительно.';
   return;
  }
  if(toDay<earliest){
   refreshStatus.textContent='API статистики WB отдаёт цены по заказам за последние 90 дней.';
   return;
  }
  const period=orderPeriod(fromDay,toDay,clickedAt.getTime());
  const snapshots=(database.orderSnapshots??[]).filter(snapshot=>snapshot.source.startsWith('wb-')&&(source.value==='all'||source.value===snapshot.source));
  const rows=snapshots.flatMap(snapshot=>snapshot.rows).filter(row=>{
   const date=orderTimestamp(row.orderedAt);
   return date>=period.start&&date<=period.end&&row.currency==='RUB'&&!returnedOrderLine(row)&&!cancelledOrderLine(row);
  });
  if(!rows.length){
   refreshStatus.textContent='За выбранный период нет сохранённых заказов WB для обновления цен.';
   return;
  }
  const credentials=getCredentials();
  refreshController=new AbortController();
  const {signal}=refreshController,fetcher=fetchWithSignal(signal);
  const progress=message=>{if(!signal.aborted)refreshStatus.textContent=message;};
  const request=(operation,body)=>{
   signal.throwIfAborted();
   return requester?requester(operation,body):orderRequest(operation,credentials,body,fetcher);
  };
  refresh.disabled=true;
  progress('Загружаем цены продавца WB…');
  try{
   const {patches,available,issues}=await readWBPriceUpdates(rows,period,request,progress,signal);
   if(patches.size){
    const previous=database.orderSnapshots;
    const updated=previous.map(snapshot=>snapshots.includes(snapshot)?{...snapshot,rows:snapshot.rows.map(row=>{
     const patch=patches.get(row.id);
     return patch?{...row,...patch}:row;
    })}:snapshot);
    database.orderSnapshots=updated;
    try{
     if(await save()===false)throw Error('Не удалось сохранить цены WB.');
    }catch(error){
     if(database.orderSnapshots===updated)database.orderSnapshots=previous;
     throw error;
    }
   }
   const coverage=`Цены продавца есть для ${available} из ${rows.length} поз.`;
   const errors=[...new Set(issues.map(error=>redact(error.message,credentials)))];
   progress([coverage,...errors].join(' · '));
  }catch(error){progress(redact(error.message,credentials));}
  finally{
   refreshController=undefined;
   if(!signal.aborted)draw();
  }
 };
 draw();
 return ()=>refreshController?.abort();
}

export function orderPeriodStatistics(rows,now=new Date(),includeMoney,profitForRow){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),orders=new Map();for(const row of rows){if(!row.orderId)continue;const key=row.source+':'+row.orderId;if(!orders.has(key))orders.set(key,[]);orders.get(key).push(row);}
 const entries=[...orders.values()].map(items=>{const row=items.find(r=>r.orderedAt)||items[0],stamp=row.orderedAt&&new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(row.orderedAt)?row.orderedAt:row.orderedAt+'+03:00'),day=stamp&&Number.isFinite(stamp.getTime())?new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(stamp):'',returned=items.every(returnedOrderLine),cancelled=!returned&&items.every(cancelledOrderLine);return {day,returned,cancelled,money:includeMoney?orderMoney(items,profitForRow):null};});
 return [['month',today.slice(0,7)],['year',today.slice(0,4)],['all','']].map(([key,prefix])=>{const selected=entries.filter(r=>(!r.day||r.day<=today)&&(!prefix||r.day.startsWith(prefix))),returns=selected.filter(r=>r.returned).length,cancelled=selected.filter(r=>r.cancelled).length;return {key,total:selected.length,returns,cancelled,net:selected.length-returns-cancelled,...(includeMoney?{money:selected.reduce((sum,row)=>{for(const metric of Object.keys(sum))sum[metric]+=row.money[metric];return sum;},orderMoney([]))}:{})};});
}
function renderOrderMoney(money,showProfit){
 if(!money)return '';
 const format=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
 const {revenue,missingRevenue,profit,missingProfit,cost,missingCost,profitRevenue,lines,saleLines}=money;
 return `<dl class="orders-period-money"><div><dt>Сумма заказов</dt><dd>${missingRevenue&&missingRevenue===saleLines?'Нет данных':format.format(revenue)}</dd>${missingRevenue?`<small>Без данных по ${missingRevenue} поз.</small>`:''}</div>${showProfit?`<div><dt>Расчётная прибыль</dt><dd>${missingProfit&&missingProfit===lines?'Нет данных':format.format(profit)}</dd>${missingProfit?`<small>Без расчёта по ${missingProfit} поз.</small>` :''}${profitRevenue>0?`<dl class="orders-profit-breakdown">${orderCostBreakdown.map(([key,label])=>`<div><dt>${label}</dt><dd>${format.format(money[key])}</dd></div>`).join('')}</dl>`:''}</div><div><dt>Прибыль по выкупленным</dt><dd>${money.missingPurchasedProfit&&money.missingPurchasedProfit===money.purchasedLines?'Нет данных':format.format(money.purchasedProfit)}</dd>${money.missingPurchasedProfit?`<small>Без расчёта по ${money.missingPurchasedProfit} поз.</small>`:''}</div><div><dt>Себестоимость</dt><dd>${missingCost&&missingCost===saleLines?'Нет данных':format.format(cost)}</dd>${missingCost?`<small>Без расчёта по ${missingCost} поз.</small>`:''}</div><div><dt>Маржинальность</dt><dd>${profitRevenue>0?(profit/profitRevenue).toLocaleString('ru-RU',{style:'percent',maximumFractionDigits:1}):'—'}</dd>${missingProfit?'<small>По рассчитанным позициям</small>':''}</div>`:''}</dl>`;
}
function sharedOrderPeriod(snapshots){
 const periods=snapshots.filter(({from,to})=>validDay(from)&&validDay(to)&&from<=to);
 if(!periods.length)return undefined;
 const from=periods.map(period=>period.from).sort().at(-1);
 const to=periods.map(period=>period.to).sort()[0];
 return from<=to?{from,to}:null;
}

function renderOrderAverage(rows,period){
 const counts=dailyOrderCounts(rows);
 const range=period===undefined&&counts.length?{from:counts[0].day,to:counts.at(-1).day}:period;
 const days=range?(Date.parse(range.to)-Date.parse(range.from))/86400000+1:0;
 const covered=range?counts.filter(({day})=>day>=range.from&&day<=range.to):[];
 const totals={wb:0,ozon:0};
 for(const count of covered){
  totals.wb+=count.wb;
  totals.ozon+=count.ozon;
 }
 const dateRange=range?(range.from===range.to?chartDate(range.from):chartDate(range.from)+' — '+chartDate(range.to)):'';
 const dayLabel=days.toLocaleString('ru-RU',{style:'unit',unit:'day',unitDisplay:'long'});
 const average=count=>days?`${chartNumber(count/days)}<small> / день</small>`:'—';
 const details=days?`${dateRange} · ${dayLabel}<br>Включая дни без заказов`:
  period===null?'У загруженных схем нет общих дат':'Сначала загрузите заказы';
 const latest=covered.at(-1);
 const lastCount=latest&&latest.day===range.to?latest.wb+latest.ozon:0;
 const place=1+covered.filter(({wb,ozon})=>wb+ozon>lastCount).length;
 const lastDay=days?`<div class="orders-last-day">
  <time datetime="${range.to}">${chartDate(range.to)}</time>
  <b>${chartNumber(lastCount)} ${orderWord(lastCount)}</b>
  ${days>1?`<small>${place}-е место из ${days}</small>`:''}
 </div>`:'';
 return `<div class="orders-average orders-chart-metrics">
 <div class="chart-main-metric"><div class="orders-average-total"><span>В среднем за день</span><strong>${average(totals.wb+totals.ozon)}</strong><small>${details}</small></div>${lastDay}</div>
 ${[['wb','Wildberries'],['ozon','Ozon']].map(([market,label])=>`<div><span><i class="chart-${market}"></i> ${label}</span><strong>${average(totals[market])}</strong>${days?`<small>${totals[market]} за этот период</small>`:''}</div>`).join('')}
 </div>`;
}

export function renderOrderStatisticCards(rows,profitForRow,period){
 const statistics=orderPeriodStatistics(rows,new Date(),true,profitForRow);
 return `<div class="orders-period-stats">${statistics.map(stat=>`<div><span>${stat.key==='month'?'В этом месяце':stat.key==='year'?'В этом году':'Всего в базе'}</span><strong>${stat.net}<small> ${orderWord(stat.net)}</small></strong><small>Всего: ${stat.total} · возвраты: −${stat.returns}${stat.cancelled?' · отмены: −'+stat.cancelled:''}</small>${renderOrderMoney(stat.money,!!profitForRow)}</div>`).join('')}</div><p class="orders-stats-note">Заказы за вычетом известных полных возвратов и отмен. Итоги только по загруженным данным; частичный возврат не исключает весь заказ. В прибыли возвраты и отмены учитываются как две доставки.</p>${renderOrderAverage(rows,period)}`;
}
export function renderDailyOrders(rows,type='bars',containerWidth=720,period='days',showStatistics=true){
 const days=chartVisiblePeriods(orderChartPeriods(rows,period));
 return renderDailyOrderChart(days,type,containerWidth,period,
  showStatistics&&days.length?renderOrderStatisticCards(rows):'',rows.some(row=>row.dateLabel==='Начало обработки'));
}
function renderDailyOrderChart(days,type,containerWidth,period,statistics='',hasProcessingDates=false,start=0){
 if(!days.length)return '<p>Нет загруженных заказов с датой для диаграммы.</p>';
 const count=Math.min(days.length,chartWindowSize);
 const width=Math.max(400,Math.round(containerWidth)||400,count*40+60),height=260;
 const left=38,right=18,top=type==='lines'?64:22,bottom=218,step=(width-left-right)/count;
 const peak=days.reduce((max,day)=>Math.max(max,type==='lines'?Math.max(day.wb,day.ozon):day.wb+day.ozon),1);
 const tick=Math.max(1,Math.ceil(peak/4)),maximum=Math.ceil(peak/tick)*tick;
 const x=i=>left+step*(i+.5),y=n=>bottom-n/maximum*(bottom-top),colours=['#9361b4','#4c80d1'];
 const grid=Array.from({length:maximum/tick+1},(_,i)=>i*tick).map(value=>`<g class="chart-axis"><line x1="${left}" x2="${width-right}" y1="${y(value)}" y2="${y(value)}" stroke="${value?'#e9ede7':'#d5ded1'}" ${value?'stroke-dasharray="3 5"':''}/><text x="${left-12}" y="${y(value)+4}" text-anchor="end">${value}</text></g>`).join('');
 const lines=type==='lines'?['wb','ozon'].map((market,index)=>{const path=smoothOrderPath(days.map((d,i)=>[x(i),y(d[market])])),area=path+` L ${x(days.length-1)} ${bottom} L ${x(0)} ${bottom} Z`;return `<path class="chart-area" d="${area}" fill="url(#orders-fill-${market})"/><path data-chart-line d="${path}" fill="none" stroke="${colours[index]}" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round"/>`;}).join(''):'';
 const referenceBar=(d,i)=>{const total=d.wb+d.ozon;if(!total)return '';const w=Math.min(42,Math.max(22,step*.56)),l=x(i)-w/2,r=x(i)+w/2,t=y(total),h=bottom-t,radius=Math.min(w/2,h/2),shape=`M ${l} ${bottom} V ${t+radius} Q ${l} ${t} ${x(i)} ${t} Q ${r} ${t} ${r} ${t+radius} V ${bottom} Z`,badgeY=h>=24?t+12:t-12;return `<defs><clipPath id="orders-bar-clip-${i}"><path d="${shape}"/></clipPath></defs><path class="chart-bar-shell" d="${shape}" fill="url(#orders-bar-ozon)" filter="url(#orders-bar-shadow)"/><g clip-path="url(#orders-bar-clip-${i})"><rect data-chart-bar x="${l}" y="${y(d.wb)}" width="${w}" height="${bottom-y(d.wb)}" fill="url(#orders-bar-wb)"/><rect data-chart-bar x="${l}" y="${t}" width="${w}" height="${y(d.wb)-t}" fill="url(#orders-bar-ozon)"/></g><path d="${shape}" fill="none" stroke="#8197bf" stroke-opacity=".22" stroke-width=".7"/><circle class="chart-bar-badge" cx="${x(i)}" cy="${badgeY}" r="10" fill="#fffdf9" stroke="#dce2ec" stroke-width="1"/><text class="chart-bar-value" x="${x(i)}" y="${badgeY+3.6}" text-anchor="middle">${total}</text>${d.wb>0&&d.ozon>0?`<g class="chart-wb-count"><title>Wildberries: ${d.wb}</title><circle cx="${x(i)}" cy="${Math.max(badgeY+23,bottom-Math.max(12,(bottom-y(d.wb))/2))}" r="10" fill="url(#orders-wb-badge)" stroke="#d9c7e6" stroke-width="1"/><text x="${x(i)}" y="${Math.max(badgeY+23,bottom-Math.max(12,(bottom-y(d.wb))/2))+3.6}" text-anchor="middle">${d.wb}</text></g>`:''}`;};
 const lineBadge=(d,i,market,index)=>{if(d[market]===0&&days.length>1)return '';const close=d.wb>0&&d.ozon>0&&Math.abs(y(d.wb)-y(d.ozon))<26,cy=close?Math.min(y(d.wb),y(d.ozon))-(index?42:17):y(d[market])-17;return `<g data-line-value="${market}"><circle cx="${x(i)}" cy="${y(d[market])}" r="3.3" fill="${colours[index]}" stroke="#fff" stroke-width="1.7"/><circle class="orders-line-badge" cx="${x(i)}" cy="${cy}" r="11" fill="url(#orders-line-badge-${market})" stroke="${index?'#bdcde4':'#d7c3e5'}" stroke-width="1"/><text class="orders-line-number" x="${x(i)}" y="${cy+3.5}" text-anchor="middle" fill="${index?'#3e6496':'#76518c'}">${d[market]}</text></g>`;};
 const marks=days.map((day,index)=>{
  const title=`${chartDate(day.day)} · WB: ${day.wb} · Ozon: ${day.ozon} · Всего: ${day.wb+day.ozon}`;
  const accessibility=index>=start&&index<start+count?' data-chart-day tabindex="0"':' aria-hidden="true"';
  return `<g class="chart-day" data-chart-point data-chart-label="${title}" aria-label="${title}"${accessibility}>
   <title>${title}</title><rect class="chart-hover-band" x="${x(index)-step/2}" y="${top}" width="${step}" height="${bottom-top}" fill="#506a3d" opacity="0"/>
   ${type==='lines'?['wb','ozon'].map((market,i)=>lineBadge(day,index,market,i)).join(''):referenceBar(day,index)}
   ${chartDateText(day.day,x(index),period,index-start,count,Math.max(160,Number(containerWidth)||400))}</g>`;
 }).join('');
 return `<div class="orders-chart-head"><div><small class="orders-chart-eyebrow">СТАТИСТИКА ЗАКАЗОВ</small><h3>Динамика заказов</h3><p data-daily-heading>${dailyChartHeading(chartVisiblePeriods(days,start),period)}</p></div><div class="orders-chart-types" role="group" aria-label="Вид диаграммы"><button type="button" data-chart-type="bars" aria-pressed="${type==='bars'}">Столбцы</button><button type="button" data-chart-type="lines" aria-pressed="${type==='lines'}">Линии</button></div></div>${statistics}<div class="orders-chart-caption"><span>Новые заказы до возвратов, шт.</span><span>${type==='lines'?'Каждая линия — отдельная площадка':'Верхний кружок — всего · нижний — WB'}</span></div><div class="orders-chart-scroll"><svg role="img" aria-label="Количество новых заказов по дням: WB и Ozon" viewBox="0 0 ${width} ${height}" data-visible-periods="${count}" style="width:100%;height:auto;min-width:0"><defs>${[['wb','#e5d7ef'],['ozon','#d7e3f3']].map(([market,color])=>`<radialGradient id="orders-line-badge-${market}" cx="30%" cy="20%" r="90%"><stop offset="0%" stop-color="#ffffff"/><stop offset="65%" stop-color="#fbfcff"/><stop offset="100%" stop-color="${color}"/></radialGradient>`).join('')}<radialGradient id="orders-wb-badge" cx="30%" cy="20%" r="90%"><stop offset="0%" stop-color="#ffffff"/><stop offset="65%" stop-color="#faf6ff"/><stop offset="100%" stop-color="#e1d3ed"/></radialGradient><filter id="orders-bar-shadow" x="-60%" y="-25%" width="220%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#29436b" flood-opacity=".16"/></filter>${[['wb','#c9b5df','#70428c'],['ozon','#b9c8eb','#3c609e']].map(([market,light,dark])=>`<linearGradient id="orders-bar-${market}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${light}"/><stop offset="100%" stop-color="${dark}"/></linearGradient>`).join('')}${['wb','ozon'].map((m,i)=>`<linearGradient id="orders-fill-${m}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${colours[i]}" stop-opacity=".26"/><stop offset="100%" stop-color="${colours[i]}" stop-opacity=".035"/></linearGradient>`).join('')}</defs>${grid}${chartPlot(lines+marks,'orders-plot-clip',left,width-left-right,height,step,containerWidth,start)}</svg></div><div class="chart-day-readout" data-chart-readout aria-live="polite">Наведите на день, чтобы увидеть количество заказов</div><div class="orders-chart-foot"><span>Все загруженные заказы выбранной схемы · без фильтра статусов · Москва</span></div>${hasProcessingDates?'<small>Для заказов без даты создания Ozon используется дата начала обработки, предоставленная площадкой.</small>':''}`;
}
export function orderActionCounts(rows){const selected=rows.filter(requiresSellerAction),count=items=>new Set(items.map(row=>row.source+':'+(row.orderId||row.id))).size;return {orders:count(selected),wb:count(selected.filter(row=>row.source.startsWith('wb-'))),ozon:count(selected.filter(row=>row.source.startsWith('ozon-'))),positions:selected.length};}
export function requiresSellerAction(row){return row.source?.endsWith('-fbs')&&[row.status].some(s=>['Заказан · ожидает сборки','На сборке · ожидает отгрузки','Ожидает сборки','Ожидает отгрузки','Ожидает подтверждения','Ожидает регистрации'].includes(s));}
async function refreshOpenWBOrders(saved,received,earliest,request,progress,signal){
 const current=new Set(received.filter(row=>row.rawStatus!=='unknown').map(row=>row.orderId));
 const cutoff=orderTimestamp(earliest+'T00:00:00');
 const pending=[...new Set(saved.filter(row=>!current.has(row.orderId)&&orderTimestamp(row.orderedAt)>=cutoff&&
  !(row.rawStatus||'').split(' / ').some(status=>closedWBStatuses.has(status)))
  .map(row=>Number(row.orderId)).filter(id=>Number.isSafeInteger(id)&&id>0))];
 const states=new Map();
 let failed=0;
 if(pending.length)progress('Сверяем статусы сохранённых заказов WB · FBS…');
 for(let i=0;i<pending.length;i+=1000){
  const batch=pending.slice(i,i+1000);
  const wanted=new Set(batch.map(String));
  await new Promise(resolve=>setTimeout(resolve,250));
  signal.throwIfAborted();
  try{
   const statuses=await readWBFbsStatusBatch(batch,request);
   signal.throwIfAborted();
   for(const status of statuses){
    const id=String(status?.id),state=wbFbsOrderState(status);
    if(wanted.has(id)&&state.rawStatus!=='unknown')states.set(id,state);
   }
  }catch{signal.throwIfAborted();}
  failed+=batch.filter(id=>!states.has(String(id))).length;
 }
 return {states,failed};
}
async function refreshOpenOzonPostings(source,saved,received,request,progress,signal){
 const operation=source==='ozon-fbo'?'ozonFboGet':'ozonFbsGet';
 const current=new Set(received.map(row=>row.orderId));
 const pending=new Set(saved.filter(row=>row.orderId&&!current.has(row.orderId)&&
  !purchasedOrderLine(row)&&!returnedOrderLine(row)&&!cancelledOrderLine(row)).map(row=>row.orderId));
 const states=new Map();
 let failed=0;
 if(pending.size)progress('Сверяем статусы сохранённых отправлений '+orderSources[source]+'…');
 for(const number of pending){
  try{
   const {result}=await request(operation,{posting_number:number});
   signal.throwIfAborted();
   if(result?.posting_number!==number||!result.status)throw Error('Ozon не вернул статус отправления.');
   const {shipmentAt,...state}=ozonPostingState(result);
   states.set(number,shipmentAt?{...state,shipmentAt}:state);
  }catch{
   signal.throwIfAborted();
   failed++;
  }
 }
 return {states,failed};
}
function mergeOrderRows(saved,received,photos,states=new Map(),wbPrices,routeFor){
 const withSellerPrice=row=>{
  if(routeFor)row={...row,...routeFor(row)};
  const price=wbPrices?.get(row.wbRid);
  return row.currency==='RUB'&&price!==undefined&&price!==row.sellerPrice?{...row,sellerPrice:price}:row;
 };
 for(const row of received){
  if(row.source.startsWith('ozon-')){
   const {shipmentAt,status,substatus,rawStatus}=row;
   states.set(row.orderId,{shipmentAt,status,substatus,rawStatus});
  }
 }
 const merged=new Map(saved.map(row=>{
  const state=states.get(row.orderId);
  return [row.id,withSellerPrice(state?{...row,...state}:row)];
 }));
 const refreshed=received.map(row=>{
  const old=merged.get(row.id);
  let updated=row;
  if(old&&row.source==='wb-fbs'){
   if(row.rawStatus==='unknown'){
    const {status,substatus,rawStatus}=old;
    updated={...row,status,substatus,rawStatus};
   }
   if(!row.wbRid&&old.wbRid)updated={...updated,wbRid:old.wbRid};
   if(Number.isFinite(old.sellerPrice)&&(!row.wbRid||row.wbRid===old.wbRid))updated={...updated,sellerPrice:old.sellerPrice};
  }else if(old&&row.source==='wb-fbw'){
   if(!row.orderedAt&&old.orderedAt){
    updated={...old,sellerPrice:row.sellerPrice??old.sellerPrice??null,eventAt:row.eventAt,status:row.status,rawStatus:row.rawStatus};
   }else if(row.rawStatus==='order'&&old.eventAt){
    updated={...row,sellerPrice:old.sellerPrice??row.sellerPrice,eventAt:old.eventAt,status:old.status,rawStatus:old.rawStatus};
   }else if(row.sellerPrice===null&&Number.isFinite(old.sellerPrice)){
    updated={...row,sellerPrice:old.sellerPrice};
   }
  }
  const imageUrl=old?.imageUrl||photos.get(updated.sku);
  if(imageUrl)updated={...updated,imageUrl};
  updated=carryRoute(updated,old,row);
  updated=withSellerPrice(updated);
  merged.set(row.id,updated);
  return updated;
 });
 return {merged:[...merged.values()],refreshed};
}

function wbBackfillFrom(rows,earliest,from,needsData){
 for(const row of rows){
  if(!needsData(row)||returnedOrderLine(row)||cancelledOrderLine(row))continue;
  const date=orderTimestamp(row.orderedAt||row.eventAt);
  if(!Number.isFinite(date))continue;
  const day=dayKey(new Date(date));
  if(day>=earliest&&day<from)from=day;
 }
 return from;
}

function orderRefreshRange(saved,id,firstFrom,to,earliest){
 const resume=validDay(saved?.to)?saved.to:'';
 const limited=resume!==''&&resume<earliest;
 let from=limited?earliest:resume>to?to:resume||firstFrom;
 if(resume&&id==='wb-fbw'&&!saved.wbSellerPricesRefreshed){
  from=wbBackfillFrom(saved.rows,earliest,from,row=>row.sellerPrice===undefined);
 }
 if(resume&&id==='wb-fbs'&&!saved.wbOrderIdsRefreshed){
  from=wbBackfillFrom(saved.rows,earliest,from,row=>!row.wbRid);
 }
 return {from,limited};
}

export function mountMarketplaceOrders({root,database,save,onChartData,mode,getCredentials=()=>({}),products=()=>database.products,requester,onOpenApi=()=>{},onOpenLabel,hasModel,onOpenModel,profitForRow,now=()=>new Date()}){
 let refreshController=null,photoController=null;
 // Check the local files once per product, even across repeated orders and filter changes.
 const modelChecks=new Map();
 function bindOrderModels(){
  const bySku=new Map();
  for(const product of products()){
   const sku=product.sku?.trim();
   if(sku)bySku.set(sku,bySku.has(sku)?null:product);
  }
  for(const button of root.querySelectorAll('[data-order-model-sku]')){
   const sku=button.dataset.orderModelSku.trim(),product=bySku.get(sku);
   if(!product||!hasModel||!onOpenModel){
    button.title=product===null?'Несколько товаров с этим артикулом':'Товар не найден в «Себестоимости»';
    continue;
   }
   if(!modelChecks.has(product))modelChecks.set(product,Promise.resolve().then(()=>hasModel(product)));
   modelChecks.get(product).then(ready=>{
    button.title=ready?'Печать модели этого варианта':'Прикрепите модель в «Файлах товара»';
    if(!ready)return;
    button.disabled=false;
    button.onclick=async()=>{
     button.disabled=true;
     try{await onOpenModel(product);}
     catch(error){status.textContent=error.message;}
     finally{button.disabled=false;}
    };
   }).catch(()=>{
    modelChecks.delete(product);
    button.title='Не удалось проверить модель';
   });
  }
 }
 root.addEventListener('click',event=>{const button=event.target.closest('[data-order-label-sku]');if(!button||button.disabled)return;const sku=button.dataset.orderLabelSku;if(onOpenLabel){Promise.resolve().then(()=>onOpenLabel(sku)).catch(error=>{const status=root.querySelector('#orders-progress');if(status)status.textContent=error.message;});}else openStockLabelDialog({database,sku,document:root.ownerDocument,notify:message=>{const status=root.querySelector('#orders-progress');if(status)status.textContent=message;}});});
 database.orderSnapshots??=[];const today=dayKey(now()),monthAgo=new Date(Date.parse(today)-29*86400000).toISOString().slice(0,10);let page=0,actionOnly=false,chartType='bars',chartPeriod='days';const statusFilters={wb:new Set(),ozon:new Set()};
 root.innerHTML=`<section class="panel marketplace-orders"><div class="table-browser"><aside class="table-filter-rail" aria-label="Фильтры заказов"><div class="table-rail-intro"><h2>Заказы и продажи с площадок</h2><p>Только чтение · WB FBS / FBW и Ozon FBS / FBO. Записи с площадок не добавляются в ручной журнал продаж.</p></div><div class="sales-form-grid"><label>Поиск по товару, артикулу или заказу<input id="orders-query" type="search" placeholder="Название или артикул"></label><div id="orders-status" class="order-status-filters" role="group" aria-label="Статусы заказов WB и Ozon"></div></div><div class="sales-form-grid orders-period"><label>Схема<select id="orders-source"><option value="all">Все схемы</option>${Object.entries(orderSources).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><label>Первая загрузка с<input id="orders-from" type="date" value="${monthAgo}"></label><label>По<input id="orders-to" type="date" value="${today}" readonly></label></div><div class="file-actions"><button id="orders-refresh">Загрузить / обновить заказы</button><button id="orders-open-keys">Ключи API</button></div><details><summary>Доступ и особенности статусов</summary><p>WB: токен с правами чтения «Маркетплейс» для FBS и «Статистика» для цен продавца FBS и заказов, выкупов и возвратов FBW. Ozon: «Posting FBS read-only» и «Posting FBO». Используются ключи из общего раздела «API и доступы». При ограничении прав текст ошибки покажет нужный доступ.</p><p>Период — последние 90 дней. WB обновляет отчёты примерно раз в 30 минут; между запросами одного отчёта — не менее минуты (для базовых токенов лимит может быть строже). В FBW отчёты не сообщают промежуточные этапы доставки. «Доставлен» Ozon и «выкуп маркетплейсом» — разные признаки. Статус заказа не подтверждает выплату на ваш счёт. Если Ozon не возвращает дату создания, показывается дата начала обработки с соответствующей подписью.</p></details><details class="table-sync-details"><summary>Обновление данных</summary><div id="orders-sync-status"></div></details><p id="orders-count" class="table-result-count"></p></aside><div class="table-results"><p id="orders-progress" role="status"></p><div class="orders-analytics"><section id="orders-statistics" class="orders-shared-statistics"></section>
 <div class="orders-period-toolbar">
  <strong id="orders-chart-range" role="status" hidden></strong>
  <div class="orders-chart-types" role="group" aria-label="Группировка диаграмм">
   <button type="button" data-chart-period="days" aria-pressed="true">Дни</button>
   <button type="button" data-chart-period="weeks" aria-pressed="false">Недели</button>
   <button type="button" data-chart-period="months" aria-pressed="false">Месяцы</button>
  </div>
  <div class="orders-chart-navigation" role="group" aria-label="Навигация по истории заказов" hidden>
   <button type="button" id="orders-chart-earlier" aria-controls="orders-chart orders-moving-chart">← Раньше</button>
   <input type="range" id="orders-chart-position" min="0" max="0" value="0" step="0.01" aria-label="Период обоих графиков" aria-controls="orders-chart orders-moving-chart">
   <button type="button" id="orders-chart-later" aria-controls="orders-chart orders-moving-chart">Позже →</button>
  </div>
 </div>
 <div class="orders-chart-grid"><section class="orders-daily-chart" id="orders-chart"></section><section class="orders-daily-chart rolling-orders-chart" id="orders-moving-chart"></section></div></div><button type="button" id="orders-attention" class="orders-attention-summary" aria-pressed="false" aria-labelledby="orders-attention-title" aria-describedby="orders-attention-counts" aria-controls="orders-table">
 <span class="orders-attention-copy"><strong id="orders-attention-title">Требуют внимания сейчас</strong><small>По загруженным данным · все страницы выбранной схемы</small></span>
 <span id="orders-attention-counts" class="orders-attention-counts"><b data-attention-count></b><span>WB <strong data-attention-wb></strong></span><span>Ozon <strong data-attention-ozon></strong> · к отгрузке <strong data-attention-ozon-ready></strong></span></span>
 </button><div id="orders-table"></div><div class="table-pagination"><button type="button" id="orders-prev">Назад</button><span id="orders-page" aria-live="polite"></span><button id="orders-next">Далее</button></div></div></div></section>`;
 const $=s=>root.querySelector(s),date=value=>{if(!value)return '—';const d=new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(value)?value:value+'+03:00');return Number.isNaN(d.getTime())?value:new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(d);};
 const chart=$('#orders-chart'),moving=$('#orders-moving-chart'),range=$('#orders-chart-range');
 const earlier=$('#orders-chart-earlier'),later=$('#orders-chart-later'),position=$('#orders-chart-position');
 const view=root.ownerDocument.defaultView;
 let chartStart=null,chartRows=[],chartCoverage,dailyPeriods=[],movingPeriods=[],hasProcessingDates=false;
 let plotted=[],shownStart=0,animationFrame=null,animationTarget=null;
 const lastStart=()=>Math.max(0,dailyPeriods.length-chartWindowSize);
 const activeStart=()=>Math.min(chartStart??lastStart(),lastStart());

 function syncChartWindow(){
  const start=activeStart(),index=Math.round(start),max=lastStart();
  const visible=chartVisiblePeriods(dailyPeriods,index);
  for(const {track,step,labelWidth,points,interactive} of plotted){
   track.setAttribute('transform',`translate(${-start*step} 0)`);
   if(shownStart===index)continue;
   for(const point of points.slice(shownStart,shownStart+chartWindowSize)){
    point.setAttribute('aria-hidden','true');
    point.removeAttribute('tabindex');
    point.removeAttribute('data-chart-day');
    point.querySelector('.chart-date').setAttribute('hidden','');
   }
   points.slice(index,index+chartWindowSize).forEach((point,offset)=>{
    point.removeAttribute('aria-hidden');
    if(interactive){
     point.setAttribute('tabindex','0');
     point.setAttribute('data-chart-day','');
    }
    point.querySelector('.chart-date').toggleAttribute('hidden',!chartShowsDate(offset,visible.length,labelWidth));
   });
  }
  if(visible.length&&shownStart!==index){
   chart.querySelector('[data-daily-heading]').textContent=dailyChartHeading(visible,chartPeriod);
   const latest=movingPeriods[index+visible.length-1];
   moving.querySelector('.rolling-latest strong').textContent=chartNumber(latest.average);
   moving.querySelector('[data-rolling-date]').textContent='на '+chartDate(latest.day);
  }
  shownStart=index;
  range.hidden=!visible.length;
  const first=visible[0]?.day,last=visible.at(-1)?.day;
  const dates=!first?'':first===last?chartDate(first):`${chartDate(first)} — ${chartDate(last)}`;
  if(range.textContent!==dates){
   range.textContent=dates;
   position.setAttribute('aria-valuetext',dates);
  }
  if(Number(position.max)!==max)position.max=max;
  if(Math.abs(position.valueAsNumber-start)>=.005)position.value=start;
  position.parentElement.hidden=!max;
  const {activeElement}=root.ownerDocument;
  if(max&&((start===0&&activeElement===earlier)||(start===max&&activeElement===later))){
   position.focus({preventScroll:true});
  }
  earlier.disabled=start===0;
  later.disabled=start===max;
 }
 function drawCharts(){
  shownStart=Math.round(activeStart());
  moving.hidden=!dailyPeriods.length;
  chart.innerHTML=renderDailyOrderChart(dailyPeriods,chartType,(chart.clientWidth||768)-48,chartPeriod,'',hasProcessingDates,shownStart);
  moving.innerHTML=renderRollingOrderChart(movingPeriods,(moving.clientWidth||768)-48,chartPeriod,shownStart);
  plotted=[...root.querySelectorAll('[data-chart-track]')].map(track=>({
   track,step:Number(track.dataset.step),labelWidth:Number(track.dataset.labelWidth),
   points:[...track.querySelectorAll('[data-chart-point]')],interactive:chart.contains(track)
  }));
  syncChartWindow();
 }
 function updateChartPeriods(){
  dailyPeriods=orderChartPeriods(chartRows,chartPeriod,chartCoverage);
  movingPeriods=rollingChartPeriods(chartRows,chartPeriod,chartCoverage);
  drawCharts();
 }
 function setChartStart(next){
  const start=Math.max(0,Math.min(next,lastStart()));
  chartStart=start===lastStart()?null:start;
  syncChartWindow();
 }
 function stopChartAnimation(){
  if(animationFrame!==null)view.cancelAnimationFrame(animationFrame);
  animationFrame=null;
  animationTarget=null;
 }
 function moveChartBy(delta){
  const start=activeStart();
  const next=Math.max(0,Math.min(Math.round(animationTarget??start)+delta,lastStart()));
  stopChartAnimation();
  if(start===next)return;
  if(!view.requestAnimationFrame||view.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
   setChartStart(next);
   return;
  }
  animationTarget=next;
  const began=view.performance.now();
  const scroll=time=>{
   const progress=Math.min(1,Math.max(0,(time-began)/180));
   const eased=1-(1-progress)**3;
   setChartStart(start+(next-start)*eased);
   if(progress<1)animationFrame=view.requestAnimationFrame(scroll);
   else stopChartAnimation();
  };
  animationFrame=view.requestAnimationFrame(scroll);
 }
 earlier.onclick=()=>moveChartBy(-1);
 later.onclick=()=>moveChartBy(1);
 position.oninput=()=>{
  stopChartAnimation();
  setChartStart(position.valueAsNumber);
 };
 position.onkeydown=event=>{
  const direction={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[event.key];
  if(!direction)return;
  event.preventDefault();
  moveChartBy(direction);
 };
 const grouping=root.querySelectorAll('[data-chart-period]');
 for(const button of grouping)button.onclick=()=>{
  if(chartPeriod===button.dataset.chartPeriod)return;
  stopChartAnimation();
  chartPeriod=button.dataset.chartPeriod;
  chartStart=null;
  for(const choice of grouping)choice.setAttribute('aria-pressed',String(choice===button));
  updateChartPeriods();
 };
 chart.onclick=event=>{
  const button=event.target.closest('[data-chart-type]');
  if(!button||chartType===button.dataset.chartType)return;
  chartType=button.dataset.chartType;
  drawCharts();
  chart.querySelector('[data-chart-type="'+chartType+'"]').focus({preventScroll:true});
 };
 const readDay=event=>{
  const day=event.target.closest('[data-chart-day]');
  if(day)chart.querySelector('[data-chart-readout]').textContent=day.dataset.chartLabel;
 };
 chart.onpointerover=readDay;
 chart.onfocusin=readDay;
 chart.onpointerleave=()=>{
  const readout=chart.querySelector('[data-chart-readout]');
  if(readout&&!chart.contains(chart.ownerDocument.activeElement))readout.textContent='Наведите на день, чтобы увидеть количество заказов';
 };
 let chartResize;
 const ChartResizeObserver=root.ownerDocument.defaultView.ResizeObserver;
 if(ChartResizeObserver&&mode!=='prepare'){
  let previousWidth=0;
  chartResize=new ChartResizeObserver(entries=>{
   const width=Math.round(entries[0].contentRect.width);
   if(width===previousWidth)return;
   previousWidth=width;
   drawCharts();
  });
  chartResize.observe(root);
 }
 if(mode==='prepare'){
  $('.orders-analytics').remove();
  $('.table-rail-intro h2').textContent='Подготовка заказов';
  $('.table-rail-intro p').textContent='Отметки печати сохраняются на этом устройстве. Принтеры можно добавить в «Расходах».';
 }
 // A rejected read does not advance the snapshot clock. Keep its reason
 // next to the results instead of inviting an immediate identical request.
 const salesSnapshots=()=>mode?ownedSnapshots(database,getCredentials()):database.orderSnapshots;
 const limits=new Map();
 let retrySource,limitTimer;
 function showLimits(){
  if(mode!=='prepare')return;
  clearTimeout(limitTimer);
  const selected=$('#orders-source').value;
  const panel=$('.orders-limits');
  const current=Date.now();
  let next=Infinity;
  for(const [id,entry] of limits){
   const visible=includesScheme(selected,id);
   entry.line.hidden=!visible;
   if(!visible)continue;
   const paused=current<entry.until;
   entry.button.disabled=refreshButton.disabled||paused;
   entry.label.textContent=orderSources[id]+' · '+(paused?'Лимит WB до '+entry.time+' МСК':'Можно повторить загрузку')+
    (salesSnapshots().some(s=>s.source===id)?' · показаны сохранённые данные':' · данные не загружены');
   if(paused)next=Math.min(next,entry.until);
  }
  panel.hidden=![...limits.values()].some(e=>!e.line.hidden);
  for(const item of root.querySelectorAll('#orders-sync-status [data-freshness-label]')){
   item.toggleAttribute('data-refresh-deferred',[...limits.keys()].some(id=>orderSources[id]===item.dataset.freshnessLabel));
  }
  if(Number.isFinite(next)){
   limitTimer=setTimeout(()=>{if(root.isConnected)showLimits();},Math.min(next-current,2147483647));
   limitTimer.unref?.();
  }
 }
 function clearLimit(id){
  limits.get(id)?.line.remove();
  limits.delete(id);
 }
 function recordLimit(id,error){
  if(mode!=='prepare'||!id.startsWith('wb-')||error.status!==429)return;
  const current=Date.now(),retry=error.retryAfter;
  const header=waitForRetry(retry,current);
  const delay=Math.max(Number(error.retryAfterMs)||0,header||0);
  const until=current+(Number.isFinite(delay)&&delay>0?delay:61000);
  const time=new Date(until).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  clearLimit(id);
  const doc=root.ownerDocument,line=doc.createElement('div'),label=doc.createElement('span'),button=doc.createElement('button');
  button.type='button';
  button.textContent='Повторить '+orderSources[id];
  button.onclick=()=>{
   if(button.disabled||refreshButton.disabled||Date.now()<until||line.hidden)return;
   retrySource=id;
   try{return refreshButton.onclick();}finally{retrySource=null;}
  };
  line.append(label,button);
  $('.orders-limits').append(line);
  limits.set(id,{line,label,button,until,time});
 }
 if(mode==='prepare'){
  const panel=root.ownerDocument.createElement('div');
  panel.className='orders-limits';
  panel.hidden=true;
  panel.setAttribute('role','status');
  $('#orders-progress').before(panel);
 }
 const attentionButton=$('#orders-attention');
 let exceptionsOnly=false;
 const scheme=$('#orders-source');
 const marketFor=id=>id.split('-')[0];
 const includesScheme=(selection,id)=>selection==='all'||id===selection||marketFor(id)===selection;
 function createOrderFilters(){
  const doc=root.ownerDocument,bar=doc.createElement('div');
  bar.className='sales-views';
  const option=(value,title)=>{
   const item=doc.createElement('option');
   item.value=value;item.textContent=title;return item;
  };
  scheme.options[0].after(option('wb','WB · все схемы'),option('ozon','Ozon · все схемы'));
  const group=(title,choices,onSelect)=>{
   const box=doc.createElement('div');
   box.setAttribute('role','group');box.setAttribute('aria-label',title);
   for(const [key,text] of choices){
    const button=doc.createElement('button');
    button.type='button';button.dataset.salesView=key;button.textContent=text;
    button.onclick=()=>onSelect(key);box.append(button);
   }
   bar.append(box);
  };
  group('Площадка',[['all','Все площадки'],['wb','WB'],['ozon','Ozon']],key=>{
   scheme.value=key;
   scheme.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
   scheme.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
  });
  group('Тип заказа',[['orders','Все заказы'],['exceptions','Возвраты и отмены']],key=>{
   exceptionsOnly=key==='exceptions';
   actionOnly=false;
   syncActionStatusFilters([]);
   page=0;
   draw();
  });
  attentionButton.after(bar);
  return bar;
 }
 const viewsDesktop=mode==='prepare'?createOrderFilters():null;
 function syncActionStatusFilters(available){
  for(const market of ['wb','ozon']){
   statusFilters[market].clear();
   if(!actionOnly)continue;
   for(const row of available){
    if(row.source.startsWith(market+'-')&&requiresSellerAction(row)){
     for(const status of [row.status,orderDetail(row)].filter(Boolean))statusFilters[market].add(status);
    }
   }
  }
 }
 const setActionOnly=(checked,restoreSidebarFocus=false)=>{
  exceptionsOnly=false;
  actionOnly=checked;
  if(!checked)syncActionStatusFilters([]);
  page=0;
  draw();
  if(restoreSidebarFocus)$('[data-action-only]').focus({preventScroll:true});
 };
 attentionButton.onclick=()=>setActionOnly(!actionOnly);
 const draw=()=>{const selected=$('#orders-source').value,snapshots=salesSnapshots().filter(s=>includesScheme(selected,s.source)),all=snapshots.flatMap(s=>s.rows);const attention=orderActionCounts(all);if(mode!=='report'){attentionButton.classList.toggle('has-actions',attention.orders>0);
 attentionButton.setAttribute('aria-pressed',String(actionOnly));
 $('[data-attention-count]').textContent=attention.orders;
 $('[data-attention-wb]').textContent=attention.wb;
 $('[data-attention-ozon]').textContent=attention.ozon;
 $('[data-attention-ozon-ready]').textContent=orderActionCounts(all.filter(row=>row.source==='ozon-fbs'&&row.status==='Ожидает отгрузки')).ozon;
 }
 const selectedSources=mode==='prepare'?Object.entries(orderSources).filter(([id])=>includesScheme(selected,id)):Object.entries(orderSources).filter(([id])=>selected==='all'||selected===id);
 $('#orders-sync-status').innerHTML=selectedSources.map(([id,name])=>{const snapshot=snapshots.find(s=>s.source===id);return `<p><strong>${name}:</strong> ${renderFreshness(snapshot?.updatedAt,Date.now(),name)}${snapshot?' · период '+escape(snapshot.from)+' — '+escape(snapshot.to)+' · строк '+snapshot.rows.length:''}</p>`;}).join('');
 if(mode!=='prepare'){
 chartCoverage=sharedOrderPeriod(snapshots);
 $('#orders-statistics').innerHTML=renderOrderStatisticCards(all,profitForRow,chartCoverage);
 chartRows=all;
 hasProcessingDates=all.some(row=>row.dateLabel==='Начало обработки');
 updateChartPeriods();
 onChartData?.({snapshots,rows:all,coverage:chartCoverage,hasProcessingDates});
 }
 showLimits();
 if(mode==='report'){mountFreshness(root);return;}
 const available=salesSnapshots().flatMap(s=>s.rows),statusRoot=$('#orders-status');
 if(actionOnly)syncActionStatusFilters(available);
 if(viewsDesktop){
  const active=new Set([marketFor(selected),actionOnly?'':exceptionsOnly?'exceptions':'orders']);
  for(const button of viewsDesktop.querySelectorAll('button'))button.setAttribute('aria-pressed',String(active.has(button.dataset.salesView)));
 }
 const opened=new Map([...statusRoot.querySelectorAll('details')].map(d=>[d.dataset.market,d.open]));statusRoot.innerHTML='<div class="order-status-heading"><strong>Статусы</strong><button type="button" data-status-reset>Сбросить</button></div><label class="order-action-toggle"><input type="checkbox" data-action-only '+(actionOnly?'checked':'')+'><span><strong>Собрать и отгрузить <b class="order-action-count" data-action-count>'+attention.orders+'</b></strong><small>WB и Ozon · только статусы, требующие действий</small></span></label>'+['wb','ozon'].map(market=>{const marketRows=available.filter(row=>row.source.startsWith(market+'-')),statuses=[...new Set(marketRows.flatMap(row=>[row.status,orderDetail(row)].filter(Boolean)))].sort((a,b)=>a.localeCompare(b,'ru')),chosen=statusFilters[market];return `<details data-market="${market}" ${opened.get(market)!==false?'open':''}><summary>${market==='wb'?'Wildberries':'Ozon'} · ${chosen.size?'выбрано '+chosen.size:'все статусы'}</summary><div class="order-status-options"><label><input type="checkbox" data-status-all="${market}" ${chosen.size?'':'checked'}> Все статусы ${market==='wb'?'WB':'Ozon'}</label>${statuses.map((status,index)=>`<label><input type="checkbox" data-status-market="${market}" data-status-index="${index}" value="${escape(status)}" ${chosen.has(status)?'checked':''}><span>${escape(status)}</span></label>`).join('')}${statuses.length?'':'<p>Сначала загрузите заказы</p>'}</div></details>`;}).join('');statusRoot.querySelector('[data-action-only]').onchange=event=>{
  setActionOnly(event.target.checked,event.target===root.ownerDocument.activeElement);
 };statusRoot.querySelector('[data-status-reset]').onclick=()=>{actionOnly=false;exceptionsOnly=false;statusFilters.wb.clear();statusFilters.ozon.clear();page=0;draw();};statusRoot.querySelectorAll('[data-status-all]').forEach(input=>input.onchange=()=>{actionOnly=false;statusFilters[input.dataset.statusAll].clear();page=0;draw();});statusRoot.querySelectorAll('[data-status-market]').forEach(input=>input.onchange=()=>{actionOnly=false;const chosen=statusFilters[input.dataset.statusMarket];if(input.checked)chosen.add(input.value);else chosen.delete(input.value);const market=input.dataset.statusMarket,value=input.value;page=0;draw();[...statusRoot.querySelectorAll('[data-status-market]')].find(e=>e.dataset.statusMarket===market&&e.value===value)?.focus({preventScroll:true});});const query=$('#orders-query').value.trim().toLocaleLowerCase();const rows=all.filter(row=>{const chosen=statusFilters[row.source.startsWith('wb-')?'wb':'ozon'];return (!actionOnly||requiresSellerAction(row))&&(!exceptionsOnly||orderException(row))&&(!chosen.size||chosen.has(row.status)||chosen.has(orderDetail(row)))&&(!query||[row.name,row.sku,row.orderId,products().find(p=>p.sku===row.sku)?.name||''].some(v=>v.toLocaleLowerCase().includes(query)));});const sorted=sortOrderRows(rows);const pages=Math.max(1,Math.ceil(rows.length/50));page=Math.min(page,pages-1);$('#orders-count').textContent='Позиций: '+rows.length+' · даты и время — Москва';$('#orders-table').innerHTML=rows.length?renderOrderTables(sorted.slice(page*50,(page+1)*50),products(),date,mode==='prepare'?database:null):'<p>Заказов для выбранного фильтра нет. Проверьте даты и статус загрузки каждой схемы.</p>';if(mode==='prepare')bindPrintPickers(root,database,save,status);
 if(exceptionsOnly&&!rows.length)$('#orders-table').textContent='Среди загруженных заказов по выбранным условиям нет возвратов и отмен.';
 bindOrderModels();bindTablePhotos(root,database);mountFreshness(root);$('#orders-page').textContent=pages===1?'Показано позиций: '+rows.length:'Страница '+(page+1)+' из '+pages+' · '+(page*50+1)+'–'+Math.min(rows.length,(page+1)*50)+' из '+rows.length;$('#orders-prev').hidden=pages===1;$('#orders-next').hidden=pages===1;$('#orders-page').parentElement.hidden=rows.length===0;$('#orders-prev').disabled=page===0;$('#orders-next').disabled=page>=pages-1;};
 $('#orders-open-keys').onclick=onOpenApi;
 $('#orders-source').oninput=()=>{stopChartAnimation();page=0;chartStart=null;draw();};
 $('#orders-query').oninput=()=>{page=0;draw();};$('#orders-prev').onclick=()=>{page--;draw();};$('#orders-next').onclick=()=>{page++;draw();};
 if(mode==='report'){
  const panel=$('.marketplace-orders'),settings=root.ownerDocument.createElement('details');
  settings.className='order-report-settings';
  settings.innerHTML='<summary>Загрузка заказов и выбор схемы</summary>';
  settings.append($('.orders-period'),$('.file-actions'),$('.table-sync-details'));
  panel.replaceChildren(settings,$('#orders-progress'),$('.orders-analytics'));
 }
 const refreshButton=$('#orders-refresh'),status=$('#orders-progress');
 const bypass=false;
 async function updatePhotos(updates,credentials,signal){
  const catalogueSkus=new Set(products().map(product=>product.sku));
  const fetcher=fetchWithSignal(AbortSignal.any([signal,AbortSignal.timeout(20000)]));
  let changed=false;
  await Promise.all(['wb','ozon'].map(async market=>{
   const sources=updates.filter(({snapshot})=>snapshot.source.startsWith(market+'-'));
   const rows=sources.flatMap(({refreshed})=>refreshed);
   const candidates=[...new Set(rows.filter(row=>row.sku&&!row.imageUrl&&!catalogueSkus.has(row.sku)).map(row=>row.sku))].map(sku=>({sku}));
   if(!candidates.length)return;
   try{
    await enrichRowPhotos(market,candidates,[],(operation,body)=>marketRequest(market,operation,credentials,body,fetcher));
   }catch{}
   if(signal.aborted||!root.isConnected)return;
   const images=new Map(candidates.filter(row=>row.imageUrl).map(row=>[row.sku,row.imageUrl]));
   for(const {snapshot,refreshed} of sources){
    if(!salesSnapshots().includes(snapshot))continue;
    for(const row of refreshed){
     const photo=images.get(row.sku);
     if(photo&&!row.imageUrl){row.imageUrl=photo;changed=true;}
    }
   }
  }));
  if(changed&&!signal.aborted&&root.isConnected){save();draw();}
 }

 refreshButton.onclick=async()=>{
  if(refreshController)return;
  const clickedAt=now(),to=dayKey(clickedAt),firstFrom=$('#orders-from').value;
  $('#orders-to').value=to;
  const earliest=new Date(Date.parse(to)-89*86400000).toISOString().slice(0,10);
  const selection=$('#orders-source').value;
  const sources=selection==='all'?Object.keys(orderSources):[selection];
  if(mode==='prepare'&&['wb','ozon'].includes(selection))sources.splice(0,sources.length,...Object.keys(orderSources).filter(id=>includesScheme(selection,id)));
  if(retrySource)sources.splice(0,sources.length,retrySource);
  const plans=new Map(sources.map(id=>{
   const saved=salesSnapshots().find(snapshot=>snapshot.source===id);
   return [id,{saved,...orderRefreshRange(saved,id,firstFrom,to,earliest)}];
  }));
  for(const plan of plans.values()){
   const resume=plan.saved?.resumeFrom;
   if(validDay(resume)&&resume<plan.from)plan.from=resume<earliest?earliest:resume;
  }
  const fbsPlan=plans.get('wb-fbs');
  let fbsPricesFrom=fbsPlan?.from;
  if(fbsPlan?.saved&&validDay(fbsPricesFrom)){
   const syncedThrough=fbsPlan.saved.wbSellerPricesThrough;
   if(validDay(syncedThrough)&&syncedThrough<fbsPricesFrom){
    fbsPricesFrom=syncedThrough<earliest?earliest:syncedThrough;
   }else if(!validDay(syncedThrough)){
    fbsPricesFrom=wbBackfillFrom(fbsPlan.saved.rows,earliest,fbsPricesFrom,row=>row.wbRid&&!Number.isFinite(row.sellerPrice));
   }
  }
  let wbReportFrom=[fbsPricesFrom,plans.get('wb-fbw')?.from].filter(day=>validDay(day)&&day>=earliest&&day<=to).sort()[0];
  const credentials=orderScope(getCredentials(),{direct:bypass}),loaded=[],messages=new Map();

  let saves=Promise.resolve();
  photoController?.abort();
  refreshController=new AbortController();
  const {signal}=refreshController;
  const fetcher=fetchWithSignal(signal);
  refreshButton.disabled=true;
  showLimits();
  status.textContent='Запрашиваем заказы…';
  const progress=(id,message)=>{
   if(signal.aborted||!root.isConnected)return;
   messages.set(id,message);
   status.textContent=sources.map(source=>messages.get(source)).filter(Boolean).join('\n');
  };
  const request=(operation,body)=>{
   signal.throwIfAborted();
   const source=({wbOrders:'wb-fbs',wbReportOrders:'wb-fbw',wbReportSales:'wb-fbw',ozonFbo:'ozon-fbo',ozonFbs:'ozon-fbs'})[operation];
   const notBefore=Date.parse(plans.get(source)?.saved?.updatedAt);
   return requester?requester(operation,body):orderRequest(operation,credentials,body,fetcher,{signal,to,notBefore});
  };
  let wbOrdersReport;
  const readWBOrdersReport=()=>{
   if(!wbOrdersReport){
    const pause=limits.get('wb-fbw');
    if(pause?.until>Date.now())return Promise.reject(Object.assign(Error('Лимит WB до '+pause.time+' МСК'),{status:429,retryAfterMs:pause.until-Date.now()}));
    const dateFrom=wbReportFrom+'T00:00:00.000';
    wbOrdersReport=Promise.resolve().then(()=>request('wbReportOrders',{dateFrom,flag:0})).then(checkedWBReport);
   }
   return wbOrdersReport;
  };
  const requestOrderSource=async(operation,body)=>{
   if(operation!=='wbReportOrders')return request(operation,body);
   const orders=await readWBOrdersReport();
   if(body.dateFrom===wbReportFrom+'T00:00:00.000')return orders;
   // FBW keeps its original change-date window when sharing a wider FBS price request.
   const start=orderTimestamp(body.dateFrom);
   return orders.filter(row=>orderTimestamp(row.lastChangeDate||row.date)>=start);
  };
  async function loadSchemes(schemes){
   for(const id of schemes.filter(source=>sources.includes(source))){
    const market=id.startsWith('wb-')?'wb':'ozon';
    if(signal.aborted||!root.isConnected)return;
    try{
     if(limits.get(id)?.until>Date.now()){
      progress(id,orderSources[id]+' · ожидаем снятия лимита WB');
      continue;
     }
     const {saved,from,limited,gap}=plans.get(id);
     const period=orderPeriod(from,to,clickedAt.getTime());
     if(!requester)period.credentials=credentials;
     const rows=await loadOrderSource(id,period,requestOrderSource,message=>progress(id,message));
     const reviewProgress=message=>progress(id,message);
     let review,wbPrices,routeFor,priceNote='';
     if(id==='wb-fbs'){
      const savedRows=saved?.rows??[];
      review=await refreshOpenWBOrders(savedRows,rows,earliest,request,reviewProgress,signal);
      if([...rows,...savedRows].some(row=>row.wbRid&&row.currency==='RUB'&&!cancelledOrderLine(row)&&!returnedOrderLine(row))){
       progress(id,'Получаем цены продавца WB · FBS');
       try{
        const statistics=await readWBOrdersReport();
        wbPrices=wbPricesByRid(statistics);
        routeFor=wbRoutes(statistics);
       }catch(error){
        priceNote=' · цены продавца WB не обновлены: '+redact(error.message,credentials);
       }
      }
     }
     if(market==='ozon')review=livePostingStates(credentials,id)??await refreshOpenOzonPostings(id,saved?.rows??[],rows,request,reviewProgress,signal);
     const persist=saves.then(async()=>{
      if(signal.aborted||!root.isConnected)return;
      const owner=mode&&orderOwner(id,credentials);
      if(mode){
       const current=getCredentials();
       if(owner!==orderOwner(id,current)||(!owner&&(market==='wb'?credentials.wbToken!==current?.wbToken:credentials.ozonKey!==current?.ozonKey)))
        throw Error('Кабинет изменился. Повторите загрузку.');
      }
      const previous=database.orderSnapshots;
      const photos=new Map(salesSnapshots().filter(snapshot=>snapshot.source.startsWith(market+'-')).flatMap(snapshot=>
       snapshot.rows.filter(row=>row.imageUrl).map(row=>[row.sku,row.imageUrl])));
      const {merged,refreshed}=mergeOrderRows(saved?.rows??[],rows,photos,review?.states,wbPrices,routeFor);
      if(merged.length>100000)throw Error('Достигнут предел хранения заказов этой схемы');
      const coveredFrom=!limited&&validDay(saved?.from)&&saved.from<=from?saved.from:from;
      const evidence=liveEvidence(credentials,id==='wb-fbs'?['wbOrders','wbStatuses']:id==='wb-fbw'?['wbReportOrders','wbReportSales']:[id]);
      if(evidence.at&&Date.parse(saved?.updatedAt)>evidence.at)throw Error('На устройстве уже есть более свежие данные.');
      const snapshot={source:id,from:coveredFrom,to,updatedAt:evidence.at?new Date(evidence.at).toISOString():now().toISOString(),rows:merged};
      if(owner)snapshot.owner=owner;
      // A server refresh after a long break can leave a hole in the local
      // history. Count only the continuous range, retain all older rows.
      if(gap){
       snapshot.resumeFrom=gap;
       snapshot.historyStart=saved?.historyStart||saved?.from||gap;
       snapshot.from=saved?.resumeFrom&&saved.from<from&&Date.parse(from)-Date.parse(saved.to)<=86400000?saved.from:from;
      }else if(saved?.resumeFrom&&from<=saved.resumeFrom&&saved.historyStart<snapshot.from){
       snapshot.from=saved.historyStart;
      }
      if(id==='wb-fbw')snapshot.wbSellerPricesRefreshed=true;
      if(id==='wb-fbs'){
       snapshot.wbOrderIdsRefreshed=true;
       const pricesThrough=wbPrices?to:saved?.wbSellerPricesThrough;
       if(pricesThrough)snapshot.wbSellerPricesThrough=pricesThrough;
      }
      const next=[...previous.filter(old=>old.source!==id),snapshot];
      database.orderSnapshots=next;
      try{
       if(await save()===false)throw Error('Не удалось сохранить заказы');
      }catch(error){
       if(database.orderSnapshots===next)database.orderSnapshots=previous;
       throw error;
      }
      if(signal.aborted||!root.isConnected)return;
      clearLimit(id);
      loaded.push({snapshot,refreshed});
      const dates=chartDate(from)+(from===to?'':' — '+chartDate(to));
      const windowNote=limited?' · начало ограничено 90 днями · прежние заказы сохранены':'';
      const verifiedNote=review?.states.size?` · сверено статусов ${review.states.size}`:'';
      const reviewNote=review?.failed?` · не удалось сверить статусы · ${id==='wb-fbs'?'заказов':'отправлений'} ${review.failed}`:'';
      progress(id,orderSources[id]+' · загружено '+rows.length+' · '+dates+windowNote+verifiedNote+reviewNote+priceNote);
      draw();
     });
     saves=persist.catch(()=>{});
     await persist;
    }catch(error){
     clearLimit(id);
     recordLimit(id,error);
     const saved=database.orderSnapshots.some(old=>old.source===id);
     progress(id,orderSources[id]+' · '+redact(error.message,credentials)+(saved&&salesSnapshots().some(s=>s.source===id)?' · показаны сохранённые данные':''));
    }
   }
  }
  try{
   // Ordinary refreshes must not trigger an automatic historical API read,
   // even after a long break. Older rows are merged on explicit request.
   if(!requester&&firstFrom===monthAgo&&await serverAvailable(credentials)){
    const week=new Date(Date.parse(to)-6*86400000).toISOString().slice(0,10);
    for(const plan of plans.values()){
     if(plan.from<week){plan.from=week;plan.limited=false;}
     const prior=plan.saved;
     if(validDay(prior?.resumeFrom)&&prior.resumeFrom<plan.from)plan.gap=prior.resumeFrom;
     else if(validDay(prior?.to)&&Date.parse(plan.from)-Date.parse(prior.to)>86400000)plan.gap=prior.to;
    }
    const starts=['wb-fbs','wb-fbw'].map(id=>plans.get(id)?.from).filter(Boolean);
    if(starts.length)wbReportFrom=starts.sort()[0];
   }
   await Promise.all([
    loadSchemes(['wb-fbs']),loadSchemes(['wb-fbw']),loadSchemes(['ozon-fbs','ozon-fbo'])
   ]);
  }finally{
   refreshController=null;
   refreshButton.disabled=false;
   if(mode==='prepare'&&root.isConnected){showLimits();mountFreshness(root);}
   const evidence=liveEvidence(credentials);

   if(evidence.notice)status.textContent=[status.textContent,evidence.notice].filter(Boolean).join('\n');
   const incomplete=loaded.some(({snapshot})=>snapshot.resumeFrom);
   if(incomplete)status.textContent+='\nЕсть пропуск в истории. Чтобы заполнить его, обновите заказы за пропущенный период.';

  }
  if(!requester&&!signal.aborted&&root.isConnected&&loaded.length&&!liveEvidence(credentials).at){
   photoController=new AbortController();
   void updatePhotos(loaded,credentials,photoController.signal).catch(()=>{});
  }
 };
 draw();
 const stopPrinters=mode==='prepare'?watchPrinters(database,draw):null;
 return ()=>{
  clearTimeout(limitTimer);
  stopPrinters?.();
  stopChartAnimation();
  chartResize?.disconnect();
  refreshController?.abort();
  photoController?.abort();
 };
}
