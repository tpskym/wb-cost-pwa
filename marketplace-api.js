import {relayEnabled,relayRead,readPrepared,desktopFirst,noteMarketChange} from './relay.js?v=0.2.587';
import {isWrite} from './relay-policy.js?v=0.2.587';
const HOSTS={wb:'https://content-api.wildberries.ru',ozon:'https://api-seller.ozon.ru'};
const OPERATIONS={
 wb:{npdSalesReports:['POST','/api/finance/v1/sales-reports/list'],npdDocuments:['GET','/api/v1/documents/list'],npdDocument:['GET','/api/v1/documents/download'],salesFunnel:['POST','/api/analytics/v3/sales-funnel/products'],salesFunnelHistory:['POST','/api/analytics/v3/sales-funnel/products/history'],commission:['GET','/api/v1/tariffs/commission?locale=ru'],pricesAll:['GET','/api/v2/list/goods/filter'],setStocks:['PUT','/api/v3/stocks/'],warehouseReport:['POST','/api/analytics/v1/stocks-report/wb-warehouses'],merge:['POST','/content/v2/cards/moveNm'],prices:['GET','/api/v2/list/goods/filter'],setPrice:['POST','/api/v2/upload/task'],barcodes:['POST','/content/v2/barcodes'],warehouses:['GET','/api/v3/warehouses'],stocks:['POST','/api/v3/stocks/'],list:['POST','/content/v2/get/cards/list'],create:['POST','/content/v2/cards/upload'],update:['POST','/content/v2/cards/update'],errors:['POST','/content/v2/cards/error/list'],categories:['GET','/content/v2/object/all'],attributes:['GET','/content/v2/object/charcs/'],pictures:['POST','/content/v3/media/save']},
 ozon:{importPictures:['POST','/v2/product/pictures/import'],npdRealizationList:['POST','/v1/report/finance/realization/list'],npdRealizationCreate:['POST','/v1/report/finance/realization/number/create'],npdRealizationInfo:['POST','/v1/report/info'],productQueries:['POST','/v1/analytics/product-queries/details'],salesFunnel:['POST','/v1/analytics/data'],sellerInfo:['POST','/v1/seller/info'],accrualDay:['POST','/v1/finance/accrual/by-day'],accrualTypes:['POST','/v1/finance/accrual/types'],warehouses:['POST','/v2/warehouse/list'],richText:['POST','/v1/product/attributes/update'],updateAttributes:['POST','/v1/product/attributes/update'],setStocks:['POST','/v2/products/stocks'],warehouseFbs:['POST','/v2/product/info/stocks-by-warehouse/fbs'],warehouseFbo:['POST','/v1/analytics/stocks'],pictures:['POST','/v2/product/pictures/info'],prices:['POST','/v5/product/info/prices'],setPrice:['POST','/v1/product/import/prices'],barcodes:['POST','/v1/barcode/generate'],stocks:['POST','/v4/product/info/stocks'],quality:['POST','/v1/product/rating-by-sku'],roles:['POST','/v1/roles'],list:['POST','/v3/product/list'],info:['POST','/v3/product/info/list'],details:['POST','/v4/product/info/attributes'],create:['POST','/v3/product/import'],update:['POST','/v3/product/import'],status:['POST','/v1/product/import/info'],categories:['POST','/v1/description-category/tree'],attributes:['POST','/v1/description-category/attribute'],values:['POST','/v1/description-category/attribute/values'],searchValues:['POST','/v1/description-category/attribute/values/search']}
};
export function redact(text,credentials){let output=String(text);for(const value of [credentials?.wbToken,credentials?.ozonKey])if(value)output=output.split(value).join('[скрыто]');return output;}
export function statusHint(status){return status===401?'Проверьте Client-Id и API-ключ Ozon или токен WB и нажмите «Применить ключи».':status===403?'Проверьте права ключа на работу с товарами и категориями.':status===429?'Лимит запросов. Подождите перед повтором.':status>=500?'Временная ошибка площадки. Повторите позже.':'';}
// Role names match the Ozon Seller key settings. A 403 alone does not prove a role is absent.
export function ozonPermissionHint(operation,confirmedMissing=false){
 if(['accrualDay','accrualTypes'].includes(operation))return 'Проверьте доступ ключа Ozon к методам /v1/finance/accrual/by-day и /v1/finance/accrual/types. В приложении откройте «API и доступы → Проверить права ключа Ozon». После изменения ключа нажмите «Применить ключи». Вместо финансовых данных подставлять расчётные значения нельзя.';
 const role=operation==='barcodes'?'Barcode':operation==='quality'?'Rating':['stocks','warehouseFbs'].includes(operation)?'Stocks':operation==='warehouseFbo'?'Report':['categories','attributes','values','searchValues'].includes(operation)?'Description Category':['list','info','details','create','update','status','prices','setPrice','setStocks','richText','updateAttributes'].includes(operation)?'Product':null;
 if(operation==='warehouseFbo')return (confirmedMissing?'Не хватает доступа к методу ':'Проверьте доступ к методу ')+'/v1/analytics/stocks. Отдельную роль «Analytics» искать не нужно. В Seller API проверьте роль «Report» (отчёты), затем в приложении откройте «API и доступы → Проверить права ключа Ozon» и найдите /v1/analytics/stocks в списке методов. Если метод отсутствует и после обновления ключа, уточните доступ к нему в поддержке Ozon. Новый ключ примените кнопкой «Применить ключи».';
 if(operation?.startsWith('npdRealization'))return 'Проверьте доступ ключа Ozon к отчётам о реализации в Seller API.';
 if(operation==='salesFunnel')return 'Проверьте права ключа Ozon на /v1/analytics/data. Для расширенных метрик нужен Premium Plus или Premium Pro.';
 if(operation==='productQueries')return 'Проверьте доступ ключа и подписки Ozon к аналитике «Запросы моего товара».';
 if(!role)return 'Не удалось проверить права ключа. Проверьте роли в настройках Ozon Seller.';
 const path=OPERATIONS.ozon[operation][1];
 return (confirmedMissing?'Не хватает доступа к методу ':'Проверьте доступ к методу ')+path+'. Нужная роль Ozon: «'+role+'». Откройте Ozon Seller → настройки Seller API → роли ключа, включите «'+role+'» и сохраните. Если создали новый ключ, замените его в приложении и нажмите «Применить ключи». Затем повторите запрос.';
}
function needCurrentData(){
 throw Error('Для изменения данных на площадке откройте настольную «Мастерскую».');
}
export async function marketRequest(market,operation,credentials,body={},fetcher=fetch,context={}){
 if(isWrite('market',market,operation))noteMarketChange(market);
 else if(desktopFirst()&&!context.directOnly){
  const copy=await readPrepared({kind:'market',market,op:operation,body},credentials,{...context,
   direct:next=>marketRequest(market,operation,credentials,next,fetcher,{...context,directOnly:true})});
  if(copy!==undefined)return copy;
 }
 if(relayEnabled()){
  if(isWrite('market',market,operation))needCurrentData();
  return relayRead({kind:'market',market,op:operation,body});
 }
 if(desktopFirst()&&operation==='npdRealizationInfo'&&String(body.code).startsWith('prepared-'))
  throw Error('Копия финансового отчёта устарела. Повторите загрузку.');
 if(desktopFirst()&&context.view&&[body.settings?.cursor?.updatedAt,body.last_id,body.cursor].some(c=>typeof c==='string'&&c.startsWith('prepared-')))
  throw Error('Копия каталога изменилась. Загрузите список заново.');
 if(context.beforeDirect)await context.beforeDirect(operation);
 const route=OPERATIONS[market]?.[operation];if(!route)throw Error('Недопустимая операция API');
 if(market==='wb'&&!credentials.wbToken)throw Error('Введите API-токен WB и нажмите «Применить ключи»');
 if(market==='ozon'&&(!credentials.ozonKey||!credentials.ozonClient))throw Error('Введите Client-Id и API-ключ Ozon и нажмите «Применить ключи»');
 if(market==='wb'&&operation==='merge'){if(!Number.isSafeInteger(body.targetIMT)||body.targetIMT<=0||!Array.isArray(body.nmIDs)||!body.nmIDs.length||body.nmIDs.length>30||body.nmIDs.some(id=>!Number.isSafeInteger(id)||id<=0))throw Error('Некорректная группа WB: нужны существующая группа и от 1 до 30 nmID');}
 if(market==='wb'&&['create','update'].includes(operation))body=prepareWBContent(body,operation);
 if(market==='ozon'&&operation==='richText'){const rows=body.items,entry=rows?.[0],attr=entry?.attributes?.[0];if(!Array.isArray(rows)||rows.length!==1||typeof entry.offer_id!=='string'||!entry.offer_id.trim()||Object.keys(body).some(k=>k!=='items')||Object.keys(entry).some(k=>!['offer_id','attributes'].includes(k))||entry.attributes?.length!==1||attr?.id!==11254||attr.complex_id!==0||attr.values?.length!==1||typeof attr.values[0].value!=='string'||attr.values[0].value.length>2000000)throw Error('Для рич-контента разрешён только атрибут 11254 одного артикула');const document=JSON.parse(attr.values[0].value);if(!Array.isArray(document.content)||!document.content.length)throw Error('Нет блоков рич-контента');}
 let [method,path]=route;
 if(market==='wb'&&operation==='attributes'){if(!Number.isSafeInteger(body.subjectID)||body.subjectID<=0)throw Error('Укажите ID предмета WB');path+=body.subjectID;}
 if(market==='wb'&&operation==='categories')path+='?limit=1000&offset='+Number(body.offset||0)+'&locale=ru'+(body.name?'&name='+encodeURIComponent(body.name):'');
 if(operation==='setStocks'){const rows=body.stocks;const batch=market==='wb'&&body.initialBatch===true;
 if(!Array.isArray(rows)||!rows.length||rows.length>(batch?100:1))throw Error('Укажите один товар для пополнения');
 if(batch&&(new Set(rows.map(r=>r.chrtId)).size!==rows.length||rows.some(r=>!Number.isSafeInteger(r.chrtId)||r.chrtId<=0||r.amount!==rows[0].amount||r.amount<=0||Object.keys(r).some(k=>!['chrtId','amount'].includes(k)))))throw Error('Проверьте список первого пополнения WB');
 const row=rows[0];if(market==='wb'){if(!Number.isSafeInteger(body.warehouseId)||body.warehouseId<=0||!Number.isSafeInteger(row.chrtId)||row.chrtId<=0||!Number.isSafeInteger(row.amount)||row.amount<0||row.amount>1000000)throw Error('Некорректный остаток или склад WB');path+=body.warehouseId;body={stocks:rows};}else if(typeof row.offer_id!=='string'||!row.offer_id.trim()||!Number.isSafeInteger(row.warehouse_id)||row.warehouse_id<=0||!Number.isSafeInteger(row.stock)||row.stock<0||row.stock>1000000)throw Error('Некорректный остаток или склад Ozon');}
 if(market==='wb'&&operation==='stocks'){if(!Number.isSafeInteger(body.warehouseId)||body.warehouseId<=0)throw Error('Нет ID склада WB');path+=body.warehouseId;body={chrtIds:body.chrtIds};}
 if(market==='wb'&&operation==='pricesAll'){if(!Number.isSafeInteger(body.offset)||body.offset<0)throw Error('Некорректная страница цен WB');path+='?limit=1000&offset='+body.offset;}
 if(market==='wb'&&operation==='prices'){if(!Number.isSafeInteger(Number(body.nmID))||Number(body.nmID)<=0)throw Error('Укажите nmID карточки WB');path+='?limit=1000&offset=0&filterNmID='+Number(body.nmID);}
 if(market==='wb'&&operation==='npdDocuments'){
  const {beginTime,endTime,limit,offset}=body;
  path+='?'+new URLSearchParams({locale:'ru',beginTime,endTime,limit,offset,sort:'date',order:'desc'});
 }
 if(market==='wb'&&operation==='npdDocument'){
  const {serviceName,extension}=body;
  path+='?'+new URLSearchParams({serviceName,extension});
 }
 const host=market==='wb'&&operation==='npdSalesReports'?'https://finance-api.wildberries.ru':
  market==='wb'&&['npdDocuments','npdDocument'].includes(operation)?'https://documents-api.wildberries.ru':
  market==='wb'&&operation==='commission'?'https://common-api.wildberries.ru':market==='wb'&&['warehouseReport','salesFunnel','salesFunnelHistory'].includes(operation)?'https://seller-analytics-api.wildberries.ru':market==='wb'&&['prices','pricesAll','setPrice'].includes(operation)?'https://discounts-prices-api.wildberries.ru':market==='wb'&&['warehouses','stocks','setStocks'].includes(operation)?'https://marketplace-api.wildberries.ru':HOSTS[market];
 const headers={'Content-Type':'application/json',...(market==='wb'?{Authorization:credentials.wbToken}:{'Client-Id':credentials.ozonClient,'Api-Key':credentials.ozonKey})};
 let response;
 try{response=await fetcher(host+path,{method,headers,...(['POST','PUT'].includes(method)?{body:JSON.stringify(body)}:{}),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000)});}catch{throw Error('Нет ответа API. Проверьте сеть и разрешения браузера. Если отправляли карточку — сначала проверьте её состояние на площадке, не повторяйте отправку автоматически.');}
 if(response.status===429&&['npdSalesReports','accrualDay','salesFunnel','salesFunnelHistory'].includes(operation)){
  const retry=response.headers?.get('Retry-After');
  const retryAfterMs=Number(retry)*1000||Date.parse(retry)-Date.now()||0;
  throw Object.assign(Error('API '+market.toUpperCase()+' · HTTP 429. Лимит запросов.'),{status:429,retryAfterMs,noRetry:desktopFirst()});
 }
 if(operation==='npdSalesReports'&&response.status===204)return [];
 const raw=redact(await response.text(),credentials);const hint=response.status===403&&market==='ozon'?ozonPermissionHint(operation,/missing a required role/i.test(raw)):(market==='wb'&&response.status===403&&['prices','pricesAll','setPrice'].includes(operation)?'Для цены WB нужен токен с доступом «Цены и скидки», для изменения — с правом записи.':market==='wb'&&response.status===403&&['warehouses','stocks','setStocks'].includes(operation)?'Для остатков WB нужен токен с доступом «Маркетплейс»; для добавления — с правом записи.':market==='wb'&&response.status===403&&operation==='warehouseReport'?'Для остатков на складах WB нужен токен категории «Аналитика» с правом чтения. Новый отчёт доступен персональному, сервисному или базовому токену с секретом.':market==='wb'&&response.status===403&&['salesFunnel','salesFunnelHistory'].includes(operation)?'Для воронки WB нужен токен категории «Аналитика» с правом чтения.':statusHint(response.status));let data;try{
  data=raw?JSON.parse(raw,operation==='npdSalesReports'?((key,value,context)=>key==='reportId'&&typeof value==='number'?
   context?.source??(Number.isSafeInteger(value)?String(value):null):value):undefined):{};
 }catch{throw Error('API вернул ответ, который не удалось прочитать (HTTP '+response.status+'). '+hint);}
 if(!response.ok||data.error===true){const error=Error('API '+market.toUpperCase()+': '+response.status+' · '+String(data.errorText||data.message||data.error||'Запрос отклонён').slice(0,800)+(hint?' · '+hint:''));error.status=response.status;const retry=response.headers?.get('Retry-After'),seconds=Number(retry);if(retry){const delay=Number.isFinite(seconds)?seconds*1000:Date.parse(retry)-Date.now();if(Number.isFinite(delay)&&delay>0)error.retryAfterMs=delay;}throw error;}
 return data;
}
let wbCommissionCache;
export async function readWbFbsCommission(subjectId,credentials){
 if(!Number.isSafeInteger(subjectId)||subjectId<=0)throw Error('Выберите категорию WB в параметрах товара.');
 let cache=wbCommissionCache;
 if(!cache||cache.token!==credentials.wbToken||cache.expires<=Date.now()){
  // WB returns the whole table and limits how often a seller can read it.
  cache={token:credentials.wbToken,expires:Date.now()+15*60*1000,
   promise:marketRequest('wb','commission',credentials).then(data=>{
    if(!Array.isArray(data.report))throw Error('WB не вернул таблицу комиссий.');
    return data.report;
   })};
  wbCommissionCache=cache;
 }
 let rows;
 try{rows=await cache.promise;}catch(error){
  if(wbCommissionCache===cache)wbCommissionCache=undefined;
  throw error;
 }
 const row=rows.find(item=>Number(item?.subjectID)===subjectId);
 const rate=row?.kgvpMarketplace;
 if(!Number.isFinite(rate)||rate<0||rate>100)throw Error('WB не вернул ставку FBS для этой категории.');
 return rate;
}
export function listBody(market,search='',cursor=null){return market==='wb'?{settings:{sort:{ascending:true},filter:{withPhoto:-1,...(search?{textSearch:search}:{})},cursor:{limit:100,...(cursor||{})}}}:{filter:{...(search?{offer_id:[search]}:{}),visibility:'ALL'},last_id:cursor||'',limit:100};}
export function blankListing(market,product){return market==='wb'?[{subjectID:null,variants:[{vendorCode:product.sku||'',title:product.name,description:'',brand:'',dimensions:{length:null,width:null,height:null,weightBrutto:null},characteristics:[],sizes:[{techSize:'0',skus:[]}]}]}]:{items:[{offer_id:product.sku||'',name:product.name,description_category_id:null,type_id:null,price:String(product.marketplaces?.ozon?.price||''),currency_code:'RUB',vat:'0',barcode:'',height:null,width:null,depth:null,dimension_unit:'mm',weight:null,weight_unit:'g',attributes:[],images:[]}]};}
// Remove legacy packed weight only; 90630 is item height and must be retained.
export function prepareWBContent(body,mode='update',schema=[]){
 const result=structuredClone(body),obsolete=new Set([88952]);
 for(const def of schema){const name=String(def.name||'').toLowerCase();if(/(?:вес|масса).*с упаковкой/.test(name)&&!/без упаковки/.test(name))obsolete.add(Number(def.id));}
 const items=mode==='create'?result.flatMap(group=>group.variants||[]):result;
 for(const item of items){if(Array.isArray(item.characteristics))item.characteristics=item.characteristics.filter(attr=>!obsolete.has(Number(attr.id)));if(item.dimensions){item.dimensions=Object.fromEntries(['length','width','height','weightBrutto'].filter(key=>key in item.dimensions).map(key=>[key,item.dimensions[key]]));}}
 return result;
}
export function wbUpdateDraft(card){
 if(!card?.nmID||!Array.isArray(card.sizes)||!card.sizes.length||card.sizes.some(s=>!s.chrtID))throw Error('У карточки нет nmID или chrtID размеров. Автоматическое обновление заблокировано');
 const keys=['nmID','vendorCode','brand','title','description','dimensions','characteristics','sizes','wholesale','kizMarked'];const result={};for(const key of keys)if(key in card)result[key]=structuredClone(card[key]);
 // Do not copy read-only size names/IDs from responses into write requests.
 result.sizes=card.sizes.map(size=>Object.fromEntries(['chrtID','techSize','wbSize','skus'].filter(key=>key in size).map(key=>[key,structuredClone(size[key])])));
 return prepareWBContent([result]);
}
export function prepareOzonUpdate(body,omitCover=false){
 const result=structuredClone(body);
 for(const item of result.items){
  const color=item.color_image;
  if(Array.isArray(color)&&color.length>1)throw Error('Проверьте образец цвета Ozon');
  const first=Array.isArray(color)?color[0]:color;
  const url=typeof first==='string'?first:first?.url||first?.file_name;
  if(first&&!url)throw Error('Не удалось прочитать образец цвета Ozon');
  if(url)item.color_image=url;else delete item.color_image;
  if(omitCover){
   if(result.items.length!==1||!Array.isArray(item.images)||item.images.length<2)throw Error('Проверьте фотографии Ozon');
   item.images.shift();
  }
 }
 return result;
}
// Ozon can return a flat list of fields instead of import-format groups.
function ozonComplexGroups(fields){
 const groups=[],byId=new Map();
 for(const field of fields){
  if(Array.isArray(field?.attributes)||!field?.complex_id||!field.id){
   groups.push(field);
   continue;
  }
  const id=String(field.complex_id);
  let group=byId.get(id);
  if(!group||group.attributes.some(a=>String(a.id)===String(field.id))){
   group={attributes:[]};
   groups.push(group);
   byId.set(id,group);
  }
  group.attributes.push(field);
 }
 return groups;
}
export function ozonUpdateDraft(info,details){
 if(!info?.offer_id||!details)throw Error('Не удалось получить все сведения товара Ozon');
 const product={...details,...info};const keys=['offer_id','name','description_category_id','type_id','price','old_price','vat','barcode','height','width','depth','dimension_unit','weight','weight_unit','attributes','complex_attributes','pdf_list','color_image','images','currency_code'];
 const item={};for(const key of keys)if(product[key]!==undefined)item[key]=structuredClone(product[key]);
 for(const key of ['description_category_id','type_id','height','width','depth','dimension_unit','weight','weight_unit','attributes','complex_attributes'])if(details[key]!==undefined&&(!['description_category_id','type_id'].includes(key)||Number(details[key])>0))item[key]=structuredClone(details[key]);
 if(Array.isArray(item.complex_attributes))item.complex_attributes=ozonComplexGroups(item.complex_attributes);
 item.currency_code||='RUB';item.attributes=(item.attributes||[]).map(a=>({id:a.id,complex_id:a.complex_id||0,values:(a.values||[]).map(v=>({...(v.dictionary_value_id?{dictionary_value_id:v.dictionary_value_id}:{}),...(v.value!==undefined?{value:v.value}:{})}))}));
 const imageUrl=image=>typeof image==='string'?image:image?.file_name||image?.url;
 const array=value=>Array.isArray(value)?value:value?[value]:[];const images=[...array(info.primary_image),...array(info.images||details.images)].map(imageUrl).filter(Boolean);if(images.length)item.images=[...new Set(images)];
 return {items:[item]};
}
export function validateListing(market,mode,body){
 const errors=[];let items;
 if(market==='wb'){items=mode==='create'?body?.[0]?.variants:body;if(!Array.isArray(body)||body.length!==1||!Array.isArray(items)||items.length!==1)return ['Отправляется ровно один товар за раз'];if(mode==='create'&&!(body[0].subjectID>0))errors.push('Укажите ID предмета WB');}
 else {items=body?.items;if(!Array.isArray(items)||items.length!==1)return ['Отправляется ровно один товар за раз'];}
 const item=items[0];if(!item||typeof item!=='object')return ['Некорректный товар'];
 const nonempty=(key,title)=>{if(typeof item[key]!=='string'||!item[key].trim())errors.push('Заполните '+title);};
 nonempty(market==='wb'?'vendorCode':'offer_id','артикул продавца');nonempty(market==='wb'?'title':'name','название');
 if(market==='wb'){
  if(mode==='update'&&!(item.nmID>0))errors.push('Для обновления нужен nmID');
  if(!Array.isArray(item.sizes)||!item.sizes.length)errors.push('Укажите размеры и штрихкоды');
  else for(const size of item.sizes){if(mode==='update'&&!(size.chrtID>0))errors.push('Нельзя обновлять без исходных chrtID');if(!Array.isArray(size.skus)||!size.skus.length)errors.push('Укажите штрихкод');}
  if(!Array.isArray(item.characteristics))errors.push('Характеристики должны быть массивом');
  for(const key of ['length','width','height','weightBrutto'])if(!(Number(item.dimensions?.[key])>0))errors.push('Укажите габариты и массу WB');
 }else{
  for(const key of ['description_category_id','type_id','height','width','depth','weight'])if(!(Number(item[key])>0))errors.push('Укажите '+key);
  if(!(Number(item.price)>0))errors.push('Укажите цену Ozon');
  if(!Array.isArray(item.attributes))errors.push('Укажите характеристики Ozon');
  if(!Array.isArray(item.images)||!item.images.length)errors.push('Укажите изображения Ozon');
  if(!['mm','cm','in'].includes(item.dimension_unit)||!['g','kg','lb'].includes(item.weight_unit))errors.push('Проверьте единицы габаритов и массы');
  if(typeof item.vat!=='string'||!item.currency_code)errors.push('Укажите НДС и валюту');
 }
 if(market==='ozon'&&Array.isArray(item.images)&&item.images.some(url=>{try{return new URL(url).protocol!=='https:';}catch{return true;}}))errors.push('Изображения должны иметь доступные HTTPS-ссылки');
 return [...new Set(errors)];
}

export async function uploadWBPhoto(credentials,nmId,number,file,fetcher=fetch){
 if(relayEnabled())needCurrentData();
 if(!credentials.wbToken)throw Error('Введите API-токен WB и нажмите «Применить ключи»');if(!Number.isSafeInteger(nmId)||nmId<=0||!Number.isSafeInteger(number)||number<1)throw Error('Нет идентификатора карточки или позиции фото');
 noteMarketChange('wb');
 const video=file.type==='video/mp4';
 const form=new FormData();form.append('uploadfile',file,file.name||'photo.jpg');let response;
 try{response=await fetcher(HOSTS.wb+'/content/v3/media/file',{method:'POST',headers:{Authorization:credentials.wbToken,'X-Nm-Id':String(nmId),'X-Photo-Number':String(number)},body:form,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(video?180000:60000)});}catch{const error=Error(video?'Результат загрузки видео неизвестен. Проверьте WB перед повтором.':'Результат загрузки фото неизвестен. Проверьте фотографии в WB перед повтором.');error.uncertain=true;throw error;}
 const raw=redact(await response.text(),credentials);let data;try{data=raw?JSON.parse(raw):{};}catch{const error=Error('Не удалось прочитать ответ загрузки WB. Проверьте материалы перед повтором.');error.uncertain=true;throw error;}if(!response.ok||data.error===true)throw Error((video?'WB отклонил видео: ':'WB отклонил фото: ')+String(data.errorText||response.status));return data;
}

export function describeOzonRoles(data){const roles=data.roles||data.result?.roles||(Array.isArray(data.result)?data.result:[]);if(!Array.isArray(roles)||!roles.length)return 'Ozon не вернул список ролей в ожидаемом формате. Проверьте роли ключа в кабинете Ozon Seller.';const lines=[];for(const role of roles){lines.push('Роль: '+String(role.name||role.role_name||role.id));for(const method of role.methods||[]){const label=typeof method==='string'?method:method.path||method.name||method.method;if(label)lines.push('  '+label);}}return lines.join('\n');}

export function ozonAccessSummary(data){
 const roles=data.roles||data.result?.roles||(Array.isArray(data.result)?data.result:null);
 if(!Array.isArray(roles)||!roles.length)return 'Не удалось определить, достаточно ли прав Ozon: список ролей не получен.';
 const names=roles.map(r=>String(r.name||r.role_name||'').toLowerCase().replace(/[ _-]/g,''));
 const methods=new Set(roles.flatMap(r=>r.methods||[]).map(m=>typeof m==='string'?m:m.path||m.name||m.method));
 const groups=[['Product',['list','info','details','create','status','prices','setPrice','setStocks']],['Description Category',['categories','attributes','values','searchValues']],['Stocks',['stocks']],['Rating',['quality']],['Barcode',['barcodes']]];
 const missing=groups.filter(([name,operations])=>!names.includes(name.toLowerCase().replace(/ /g,''))&&!names.includes('admin')&&!operations.every(op=>methods.has(OPERATIONS.ozon[op][1]))).map(([name])=>name);
 const extra=[['Posting FBS read-only','/v4/posting/fbs/list'],['Posting FBO','/v3/posting/fbo/list'],['Report: доступ к /v1/analytics/stocks','/v1/analytics/stocks']].filter(([name,path])=>!names.includes('admin')&&!names.includes(name.toLowerCase().replace(/[ _-]/g,''))&&!(name==='Posting FBS read-only'&&names.includes('postingfbs'))&&!methods.has(path)).map(([name])=>name);
 const base=missing.length?'Для функций приложения не подтверждены права Ozon: '+missing.join(', ')+'. Проверьте эти роли в Ozon Seller.':'Прав Ozon достаточно для карточек, категорий, остатков, контент-рейтинга и генерации баркодов (по списку прав ключа).';return base+(extra.length?' Для заказов и складов дополнительно не подтверждены: '+extra.join(', ')+'.':' Доступ к заказам и складам подтверждён по списку прав.');
}

// Verify content from WB rather than treating an accepted write as an applied update.
export function wbContentDifferences(expected,actual){
 const differences=[],same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),scalar=value=>String(value??'').trim();
 for(const [key,label] of [['vendorCode','Артикул'],['title','Название'],['description','Описание'],['brand','Бренд']])if(key in expected&&scalar(expected[key])!==scalar(actual[key]))differences.push(label);
 for(const [key,label] of [['length','Длина'],['width','Ширина'],['height','Высота'],['weightBrutto','Масса']])if(key in (expected.dimensions||{})&&Number(expected.dimensions[key])!==Number(actual.dimensions?.[key]))differences.push(label);
 const attrs=list=>(list||[]).map(a=>[String(a.id),[...(Array.isArray(a.value)?a.value:[a.value])].map(scalar).sort()]).sort((a,b)=>a[0].localeCompare(b[0]));
 if(!same(attrs(expected.characteristics),attrs(actual.characteristics)))differences.push('Характеристики');
 const sizes=list=>(list||[]).map(s=>[String(s.chrtID),scalar(s.techSize),scalar(s.wbSize),[...(s.skus||[])].map(String).sort()]).sort((a,b)=>a[0].localeCompare(b[0]));
 if(!same(sizes(expected.sizes),sizes(actual.sizes)))differences.push('Размеры / штрихкоды');
 if('kizMarked' in expected&&!!expected.kizMarked!==!!actual.kizMarked)differences.push('Маркировка');
 return differences;
}
export async function verifyWBContent(request,body){
 const expected=body?.[0];if(!expected?.nmID)throw Error('Для проверки нужна отправленная карточка с nmID');
 let cursor=null;const seen=new Set();
 for(;;){const response=await request('list',listBody('wb',String(expected.nmID),cursor));if(!Array.isArray(response.cards))throw Error('Не удалось прочитать карточку WB');
 const card=response.cards.find(card=>String(card.nmID)===String(expected.nmID));if(card)return {card,differences:wbContentDifferences(expected,card)};
 if(!(response.cursor?.total>=100))return {card:null,differences:[]};
 const next={updatedAt:response.cursor.updatedAt,nmID:response.cursor.nmID},key=JSON.stringify(next);if(!next.updatedAt||!next.nmID||seen.has(key))throw Error('WB повторил страницу при проверке карточки');seen.add(key);cursor=next;
 }
}

export function copyListingForProduct(market,source,target){
 const body=JSON.parse(source.body),old=market==='wb'?(source.mode==='create'?body[0]?.variants?.[0]:body[0]):body.items?.[0];
 if(!old)throw Error('Исходная карточка повреждена');
 const sourceSku=old[market==='wb'?'vendorCode':'offer_id'];if(!target.sku?.trim())throw Error('Сначала заполните артикул нового варианта в себестоимости');if(target.sku.trim()===String(sourceSku).trim())throw Error('Артикул нового варианта должен отличаться от исходной карточки');
 const item=structuredClone(old),draft={mode:'create'};
 for(const key of ['subjectID','categoryLabel','referenceCategory','attributeSchema','attributesLoaded'])if(source[key]!==undefined)draft[key]=structuredClone(source[key]);
 if(market==='wb'){
 const subjectID=source.subjectID||body[0]?.subjectID;if(!subjectID)throw Error('В исходной карточке нет категории WB. Загрузите её заново');draft.subjectID=subjectID;
 for(const key of ['nmID','imtID','nmUUID','subjectID','photos','video','createdAt','updatedAt'])delete item[key];item.vendorCode=target.sku.trim();
 item.sizes=(item.sizes||[{techSize:'0'}]).map((size,index)=>({...Object.fromEntries(['techSize','wbSize'].filter(key=>key in size).map(key=>[key,size[key]])),skus:index===0&&target.barcode?[target.barcode]:[]}));
 for(const def of draft.attributeSchema||[])if(/^цвет(?: товара)?$/i.test(def.name.trim())){item.characteristics=(item.characteristics||[]).filter(attr=>Number(attr.id)!==Number(def.id));if(target.variantNote)item.characteristics.push({id:def.id,value:[target.variantNote]});}
 draft.body=JSON.stringify(prepareWBContent([{subjectID,variants:[item]}],'create',draft.attributeSchema),null,2);draft.photos=[];draft.photoURLs=[];
 }else{
 item.offer_id=target.sku.trim();item.barcode=target.barcode||'';item.images=[];delete item.color_image;delete item.pdf_list;
 for(const key of ['id','product_id','sku','sources','statuses','errors','created_at','updated_at'])delete item[key];
 for(const def of draft.attributeSchema||[])if(/^цвет(?: товара)?$/i.test(def.name.trim()))item.attributes=(item.attributes||[]).filter(attr=>Number(attr.id)!==Number(def.id));
 draft.body=JSON.stringify({items:[item]},null,2);
 }
 return draft;
}

export function wbMergeBody(cards,targetId,selectedIds){
 const target=cards.find(card=>String(card.nmID)===String(targetId));if(!target||!Number.isSafeInteger(target.imtID)||target.imtID<=0)throw Error('Не удалось получить группу основной карточки WB');
 const selected=[...new Set(selectedIds.map(String))].map(id=>cards.find(card=>String(card.nmID)===id));if(!selected.length||selected.some(card=>!card))throw Error('Выберите существующие карточки для объединения');
 if(!target.subjectID||selected.some(card=>Number(card.subjectID)!==Number(target.subjectID)))throw Error('Объединять можно только карточки одного предмета WB');
 const moving=selected.filter(card=>card.imtID!==target.imtID),group=new Set([...cards.filter(card=>card.imtID===target.imtID),...moving].map(card=>String(card.nmID)));
 if(group.size>30)throw Error('В группе WB может быть не более 30 карточек');if(!moving.length)throw Error('Выбранные карточки уже находятся в одной группе');
 return {targetIMT:target.imtID,nmIDs:moving.map(card=>Number(card.nmID))};
}
export async function readAllWBCards(request,search=''){const cards=[],seen=new Set();let cursor=null;for(;;){const result=await request('list',listBody('wb',search,cursor));if(!Array.isArray(result.cards))throw Error('Не удалось проверить все карточки WB');cards.push(...result.cards);if(!(result.cursor?.total>=100))return cards;const next={updatedAt:result.cursor.updatedAt,nmID:result.cursor.nmID},key=JSON.stringify(next);if(!next.updatedAt||!next.nmID||seen.has(key))throw Error('WB повторил страницу карточек');seen.add(key);cursor=next;}}

function sharedCategory(market,draft){const body=JSON.parse(draft.body),item=market==='wb'?(draft.mode==='create'?body[0].variants[0]:body[0]):body.items[0];return {body,item,key:market==='wb'?String(draft.subjectID||body[0].subjectID||''):item.description_category_id+':'+item.type_id};}
export function applySharedListingChanges(market,draft,patch){
 if(!patch)return false;const {body,item,key}=sharedCategory(market,draft);if(key!==patch.category)return false;
 const target=market==='wb'?(item.dimensions??={}):item;Object.assign(target,patch.dimensions);Object.assign(item,patch.fields);
 const attrKey=market==='wb'?'characteristics':'attributes';for(const change of patch.attributes||[]){item[attrKey]=(item[attrKey]||[]).filter(attr=>Number(attr.id)!==Number(change.id));if(change.attribute)item[attrKey].push(structuredClone(change.attribute));}
 draft.body=JSON.stringify(body);return true;
}
export function syncLocalListingGroup(products,source,market,beforeBody,afterBody,selectedIds=[]){
 const selected=new Set(selectedIds.map(String));if(!selected.has(String(source.id))||selected.size<2||!source.productGroup?.trim())return 0;const draft=source.listingDrafts?.[market];if(!draft)return 0;
 const before=sharedCategory(market,{...draft,body:JSON.stringify(beforeBody)}),after=sharedCategory(market,{...draft,body:JSON.stringify(afterBody)});if(!after.key||before.key!==after.key)return 0;
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b),patch={category:after.key,dimensions:{},fields:{},attributes:[]};
 const dims=market==='wb'?['length','width','height','weightBrutto']:['height','width','depth','weight','dimension_unit','weight_unit'];
 for(const key of dims){const a=market==='wb'?before.item.dimensions?.[key]:before.item[key],b=market==='wb'?after.item.dimensions?.[key]:after.item[key];if(!equal(a,b))patch.dimensions[key]=b;}
 for(const key of market==='wb'?['brand','description']:[])if(!equal(before.item[key],after.item[key]))patch.fields[key]=after.item[key];
 const attrKey=market==='wb'?'characteristics':'attributes',oldAttrs=before.item[attrKey]||[],newAttrs=after.item[attrKey]||[],defs=draft.attributeSchema||[];
 for(const id of new Set([...oldAttrs,...newAttrs].map(attr=>Number(attr.id)))){const def=defs.find(def=>Number(def.id)===id);if(!def||/цвет|color|штрихкод|баркод|артикул/i.test(def.name)||id===14177449||id===88952)continue;const old=oldAttrs.find(attr=>Number(attr.id)===id),next=newAttrs.find(attr=>Number(attr.id)===id);if(!equal(old,next))patch.attributes.push({id,attribute:next?structuredClone(next):null});}
 if(!Object.keys(patch.dimensions).length&&!Object.keys(patch.fields).length&&!patch.attributes.length)return 0;let changed=0;
 for(const target of new Map([source,...products].map(product=>[product.id,product])).values()){
 if(!selected.has(String(target.id))||target.productGroup!==source.productGroup)continue;target.listingDrafts??={};let other=target.listingDrafts[market];
 if(!other){if(!target.sku||target.sku===source.sku)continue;try{other=copyListingForProduct(market,draft,target);}catch{continue;}}
 if(!applySharedListingChanges(market,other,patch))continue;target.listingDrafts[market]=other;target.sharedListingChanges??={};const previous=target.sharedListingChanges[market]?.category===patch.category?target.sharedListingChanges[market]:{category:patch.category,dimensions:{},fields:{},attributes:[]};
 const attributes=new Map(previous.attributes.map(change=>[change.id,change]));for(const change of patch.attributes)attributes.set(change.id,change);target.sharedListingChanges[market]={category:patch.category,dimensions:{...previous.dimensions,...patch.dimensions},fields:{...previous.fields,...patch.fields},attributes:[...attributes.values()]};changed++;
 }
 return changed;
}

export function sharedListingChangesApplied(market,draft,patch){
 if(!patch)return true;const {item,key}=sharedCategory(market,draft);if(key!==patch.category)return false;
 const dimensions=market==='wb'?item.dimensions||{}:item;for(const [name,value] of Object.entries(patch.dimensions))if(String(dimensions[name]??'')!==String(value??''))return false;
 for(const [name,value] of Object.entries(patch.fields))if(String(item[name]??'')!==String(value??''))return false;
 const attrs=item[market==='wb'?'characteristics':'attributes']||[];for(const change of patch.attributes){const actual=attrs.find(attr=>Number(attr.id)===Number(change.id));if(!change.attribute){if(actual)return false;}else{const value=market==='wb'?'value':'values';if(JSON.stringify(actual?.[value])!==JSON.stringify(change.attribute[value]))return false;}}
 return true;
}

export function listingGroupDifferences(products,market){
 const entries=[],skipped=[];for(const product of products){const draft=product.listingDrafts?.[market];if(!draft){skipped.push(product);continue;}try{const {item}=sharedCategory(market,draft),values=new Map(),put=(key,label,value)=>values.set(key,{label,value:value??''});
 for(const [key,label] of market==='wb'?[['title','Название'],['description','Описание'],['brand','Бренд']]:[['name','Название'],['price','Цена'],['old_price','Зачёркнутая цена'],['barcode','Штрихкод'],['vat','НДС'],['dimension_unit','Единица габаритов'],['weight_unit','Единица массы']])put(key,label,item[key]);
 for(const [key,label] of market==='wb'?[['length','Длина упаковки'],['width','Ширина упаковки'],['height','Высота упаковки'],['weightBrutto','Масса с упаковкой, кг']]:[['depth','Длина упаковки'],['width','Ширина упаковки'],['height','Высота упаковки'],['weight','Масса с упаковкой']])put('dimension:'+key,label,market==='wb'?item.dimensions?.[key]:item[key]);
 if(market==='wb')put('sizes','Размеры и штрихкоды',(item.sizes||[]).map(size=>({размер:size.techSize||'',российский:size.wbSize||'',штрихкоды:size.skus||[]})));
 const schema=draft.attributeSchema||[];const addAttr=(attr,group='')=>{const def=schema.find(def=>Number(def.id)===Number(attr.id));put('attr:'+group+attr.id,(group?'Группа '+group+' · ':'')+(def?.name||attr.name||'Характеристика '+attr.id),market==='wb'?attr.value:(attr.values||[]).map(value=>value.value||String(value.dictionary_value_id||'')));};for(const attr of item[market==='wb'?'characteristics':'attributes']||[])addAttr(attr);for(const [index,group] of (item.complex_attributes||[]).entries())for(const attr of group.attributes||[])addAttr(attr,(index+1)+':');
 put('photos','Фотографии',market==='wb'?(draft.photos?.map(photo=>photo.url||photo.name)||draft.photoURLs||[]):item.images||[]);entries.push({product,values});
 }catch{skipped.push(product);}}
 const keys=new Set(entries.flatMap(entry=>[...entry.values.keys()])),rows=[];for(const key of keys){const cells=entries.map(entry=>entry.values.get(key)?.value??''),normalized=cells.map(value=>{if(value===''||value==null||Array.isArray(value)&&!value.length)return '';if(Array.isArray(value)&&value.every(entry=>typeof entry!=='object'))return JSON.stringify(value.map(String).sort());if(typeof value!=='object')return JSON.stringify([String(value)]);return JSON.stringify(value);});if(new Set(normalized).size>1)rows.push({key,label:entries.map(entry=>entry.values.get(key)?.label).find(Boolean),values:cells});}
 return {products:entries.map(entry=>entry.product),rows,skipped};
}

export function differenceFieldEditor(market,draft,key){
 const {item}=sharedCategory(market,draft);if(key.startsWith('dimension:'))return {type:'number',value:market==='wb'?item.dimensions?.[key.slice(10)]??'':item[key.slice(10)]??''};
 if(key.startsWith('attr:')){const parts=key.split(':');if(parts.length!==2)return null;const id=Number(parts[1]),def=draft.attributeSchema?.find(def=>Number(def.id)===id);if(!def||def.dictionary||def.complexId)return null;const attr=(item[market==='wb'?'characteristics':'attributes']||[]).find(attr=>Number(attr.id)===id),values=market==='wb'?attr?.value:(attr?.values||[]).map(value=>value.value||'');return {type:def.type==='number'?'number':'text',value:Array.isArray(values)?values.join('\n'):values??'',def};}
 const allowed=market==='wb'?['title','description','brand']:['name','price','old_price','barcode'];return allowed.includes(key)?{type:['price','old_price'].includes(key)?'number':'text',value:item[key]||''}:null;
}
export function editDifferenceField(product,market,key,input){
 const draft=product.listingDrafts?.[market],spec=differenceFieldEditor(market,draft,key);if(!spec)throw Error('Для этого поля используйте редактор карточки');const {body,item}=sharedCategory(market,draft),text=String(input).trim();
 if(spec.type==='number'&&text&&(!Number.isFinite(Number(text))||(key.startsWith('dimension:')&&Number(text)<=0)))throw Error('Укажите корректное число больше нуля');
 if(key==='price'&&!(Number(text)>0))throw Error('Цена должна быть больше нуля');if(key==='old_price'&&text&&Number(text)<0)throw Error('Цена не может быть отрицательной');
 if(['title','name'].includes(key)&&!text)throw Error('Название не может быть пустым');
 if(key.startsWith('dimension:')){const name=key.slice(10);if(market==='wb')(item.dimensions??={})[name]=text?Number(text):null;else item[name]=text?Number(text):null;delete product.sharedListingChanges?.[market]?.dimensions?.[name];}
 else if(key.startsWith('attr:')){const def=spec.def,attrKey=market==='wb'?'characteristics':'attributes',values=text.split('\n').map(value=>value.trim()).filter(Boolean);if(def.required&&!values.length)throw Error('Обязательное поле');if(def.maxCount&&values.length>def.maxCount)throw Error('Слишком много значений');item[attrKey]=(item[attrKey]||[]).filter(attr=>Number(attr.id)!==Number(def.id));if(values.length)item[attrKey].push(market==='wb'?{id:def.id,value:spec.type==='number'?Number(text):values}:{id:def.id,complex_id:0,values:values.map(value=>({value}))});const patch=product.sharedListingChanges?.[market];if(patch)patch.attributes=patch.attributes.filter(change=>Number(change.id)!==Number(def.id));}
 else{item[key]=text;delete product.sharedListingChanges?.[market]?.fields?.[key];}
 draft.body=JSON.stringify(body);return draft;
}

export function wbBarcodeRemovalErrors(baseline,sizes){const errors=[];for(const original of baseline||[]){const size=(sizes||[]).find(size=>String(size.chrtID)===String(original.chrtID)),removed=(original.skus||[]).filter(code=>!(size?.skus||[]).includes(code));if(removed.length)errors.push('WB не позволяет удалить или заменить уже привязанные штрихкоды через API: '+removed.join(', ')+'. Верните их в список; добавлять новые штрихкоды можно.');}return errors;}

export async function pullProductBarcodes(product,products,credentials,{request=marketRequest}={}){
 const sku=String(product.sku||'').trim();if(!sku)throw Error('Сначала укажите артикул товара');const found=new Map(),errors=[];
 const collect=(market,item)=>{if(!item||String(item[market==='wb'?'vendorCode':'offer_id']||'').trim()!==sku)return;for(const raw of [...(Array.isArray(item.barcodes)?item.barcodes:[]),item.barcode,...(item.sizes||[]).flatMap(size=>size.skus||[])]){if(typeof raw!=='string'||!raw.trim())continue;const value=raw.trim(),row=found.get(value)||{value,markets:[]};if(!row.markets.includes(market))row.markets.push(market);found.set(value,row);}};
 for(const source of products)for(const market of ['wb','ozon']){const draft=source.listingDrafts?.[market];if(draft?.mode!=='update')continue;try{const body=JSON.parse(draft.body);collect(market,market==='wb'?body[0]:body.items?.[0]);}catch{}}
 if(found.size)return {codes:[...found.values()],errors};
 for(const market of ['wb','ozon']){if(market==='wb'?!credentials.wbToken:!credentials.ozonKey||!credentials.ozonClient)continue;try{if(market==='wb'){const cards=await readAllWBCards((operation,body)=>request('wb',operation,credentials,{...body,settings:{...body.settings,filter:{...body.settings.filter,textSearch:sku}}}));cards.forEach(item=>collect(market,item));}else{const result=await request('ozon','info',credentials,{offer_id:[sku],product_id:[],sku:[]});(result.items||result.result?.items||[]).forEach(item=>collect(market,item));}}catch(error){errors.push((market==='wb'?'WB':'Ozon')+': '+redact(error.message,credentials));}}
 if(!found.size)throw Error(errors.length?errors.join('\n'):'Штрихкод не найден в сохранённых карточках. Проверьте артикул и настройте API-доступы WB / Ozon.');return {codes:[...found.values()],errors};
}

// WB replaces the card, so build the update from a fresh read, never a local draft.
export async function confirmWBNoDocuments(request,{vendorCode,nmID},onSend=()=>{},pause=ms=>new Promise(r=>setTimeout(r,ms))){
 if(!vendorCode?.trim()||!Number.isSafeInteger(nmID)||nmID<=0)throw Error('Не указан артикул или ID WB');
 async function read(){
  const matches=(await readAllWBCards(request,vendorCode)).filter(c=>c.vendorCode===vendorCode);
  if(matches.length!==1||matches[0].nmID!==nmID)throw Error('Не совпадает артикул или ID WB');
  return matches[0];
 }
 const card=await read();
 const docs=card.documents;
 if(docs?.excludeDocuments===true)return card;
 const verdict=docs?.overallVerdict;
 const missingOnly=verdict?.isFullyChecked===true&&verdict.status===2&&verdict.reason==='documents_missing'&&
   Object.keys(verdict).every(k=>['isFullyChecked','status','reason','createdAt'].includes(k))&&
   Array.isArray(docs.issues)&&docs.issues.length>0&&docs.issues.every(issue=>
    issue?.code==='document_missing'&&Object.keys(issue).every(k=>['code','documentTypes'].includes(k))&&
    Array.isArray(issue.documentTypes)&&issue.documentTypes.length>0&&issue.documentTypes.every(Number.isSafeInteger));
 const allowed=missingOnly?['items','excludeDocuments','overallVerdict','issues']:['items','excludeDocuments'];
 if(docs!=null&&(typeof docs!=='object'||Array.isArray(docs)||Object.keys(docs).some(k=>!allowed.includes(k))||
   (docs.items!=null&&(!Array.isArray(docs.items)||docs.items.length))))throw Error('Проверьте прикреплённые документы WB');
 if(!card.title||!card.dimensions||!Array.isArray(card.characteristics)||!card.sizes?.every(s=>s.skus?.length))throw Error('WB вернул неполные данные карточки');
 const body=wbUpdateDraft(card);
 if(body[0].characteristics.length!==card.characteristics.length)throw Error('Есть несовместимые характеристики WB');
 if(card.gtin)body[0].gtin=card.gtin;
 body[0].documents={excludeDocuments:true};
 onSend();
 await request('update',body);
 for(const delay of [1800,3500,6000]){
  await pause(delay);
  const updated=await read();
  if(updated.documents?.excludeDocuments===true)return updated;
 }
 return null;
}

export async function publishWBVideo({articles,file,request,upload,confirm,progress,active,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const skus=articles.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!skus.length||skus.length>100||new Set(skus.map(x=>x.toLowerCase())).size!==skus.length)throw Error('Укажите от 1 до 100 артикулов без повторов');
 if(!file||!file.name.toLowerCase().endsWith('.mp4')||file.type!=='video/mp4'||file.size<=12||await file.slice(4,8).text()!=='ftyp')throw Error('Выберите видео MP4');
 function find(cards,sku){
  const found=cards.filter(x=>x.vendorCode?.trim().toLowerCase()===sku.toLowerCase());
  if(found.length!==1||found[0].vendorCode!==sku||!Number.isSafeInteger(found[0].nmID)||found[0].nmID<=0)throw Error('WB не подтвердил точный артикул — '+sku);
  return found[0];
 }
 active();
 const cards=await readAllWBCards(request);
 const rows=skus.map(sku=>find(cards,sku));
 if(new Set(rows.map(x=>x.nmID)).size!==rows.length)throw Error('В списке повторяется ID WB');
 active();
 const lines=rows.map(x=>x.vendorCode+' · WB '+x.nmID+' · '+(x.video?'замена':'загрузка'));
 if(!await confirm('Загрузить «'+file.name+'» в карточки WB? Если в карточке есть видео, оно будет заменено.\n'+lines.join('\n')))return;
 for(const row of rows){
  await pause(900);
  active();
  const sku=row.vendorCode;
  const fresh=find(await readAllWBCards(request,sku),sku);
  if(fresh.nmID!==row.nmID||JSON.stringify(fresh.video)!==JSON.stringify(row.video))throw Error('Карточка изменилась — '+sku+'. Проверьте её заново.');
  active();
  progress(sku+' · отправка видео. Перед повтором проверьте WB');
  await upload(fresh.nmID,file);
  progress(sku+' · запрос принят, проверьте обработку видео на WB');
 }
}
