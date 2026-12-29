import {filterStockArticles,presenceMatches,stockPresence} from './availability-filters.js?v=0.2.392';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';
import {queueOutstanding} from './print-queue-state.js?v=0.2.392';
import {renderFreshness,mountFreshness} from './data-freshness.js?v=0.2.392';
import {renderStockAddition,mountStockAdditions,mountWBInitialization} from './stock-additions.js?v=0.2.554';
import {tableProductPhoto,bindTablePhotos,enrichRowPhotos} from './marketplace-metrics.js?v=0.2.392';
import {blankProduct} from './calc.js?v=0.2.430';
import {marketRequest,readAllWBCards,listBody,redact} from './marketplace-api.js?v=0.2.392';
import {dayKey} from './ozon-analytics.js?v=0.2.392';
import {clusterOrdersPeriod,requestOzonClusterOrders,clusterNameKey,groupOzonClusterStocks,namedOzonStockClusters,
 clusterAvailableStock} from './ozon-cluster-orders.js?v=0.2.474';
const schemes={'wb-fbs':'WB · FBS','wb-fbw':'WB · FBW','ozon-fbs':'Ozon · FBS','ozon-fbo':'Ozon · FBO'},num=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v):null;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rowLabel=n=>n%100>=11&&n%100<=14?'строк':n%10===1?'строка':n%10>=2&&n%10<=4?'строки':'строк';
export function stockLoadSummary(source,rows){const known=rows.filter(r=>Number.isFinite(r.available)&&r.available>=0),quantity=known.reduce((sum,r)=>sum+r.available,0);return schemes[source]+': доступно '+quantity+' шт.'+(known.length<rows.length?' + неизвестный остаток':'')+' · записей API: '+rows.length;}
async function ozonProducts(request){const items=[],seen=new Set();let cursor='';for(let page=0;;page++){if(page>1000)throw Error('Слишком много страниц товаров');const response=await request('list',listBody('ozon','',cursor)),data=response.result||response;if(!Array.isArray(data.items))throw Error('Не удалось получить товары Ozon');items.push(...data.items.filter(p=>p.archived!==true&&p.is_archived!==true));if(data.items.length<100)break;if(!data.last_id||seen.has(data.last_id))throw Error('Ozon повторил страницу товаров');seen.add(data.last_id);cursor=data.last_id;}return [...new Map(items.map(p=>[p.offer_id,p])).values()];}
export async function loadWarehouseStocks(source,request,{wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onProgress=()=>{}}={}){const original=request;request=async(op,body)=>{if(op==='warehouseFbo')await wait(1000);for(let attempt=0;;attempt++){try{return await original(op,body);}catch(error){if(error.status!==429||attempt>=3)throw error;const delay=Math.max(op==='warehouseReport'?20000:2000*2**attempt,error.retryAfterMs||0);if(delay>60000)throw error;onProgress('Лимит '+(source.startsWith('wb')?'WB':'Ozon')+': повтор чтения через '+Math.ceil(delay/1000)+' сек. ('+(attempt+1)+'/3)');await wait(delay);}}};const rows=[];if(source==='wb-fbs'){const cards=await readAllWBCards(request),warehouses=await request('warehouses',{});if(!Array.isArray(warehouses))throw Error('Склады WB не получены');const sizes=cards.flatMap(c=>(c.sizes||[]).filter(s=>s.chrtID).map(s=>({id:Number(s.chrtID),sku:c.vendorCode||'',name:c.title||c.vendorCode||'',barcode:(s.skus||[]).join(', ')})));for(const warehouse of warehouses)for(let i=0;i<sizes.length;i+=1000){const batch=sizes.slice(i,i+1000),response=await request('stocks',{warehouseId:Number(warehouse.id),chrtIds:batch.map(s=>s.id)});if(!Array.isArray(response.stocks))throw Error('Остатки WB не получены');for(const size of batch){const stock=response.stocks.find(s=>String(s.chrtId??s.chrtID)===String(size.id));rows.push({sku:size.sku,name:size.name,barcode:size.barcode,warehouse:String(warehouse.name||warehouse.id),warehouseId:Number(warehouse.id),chrtId:size.id,catalogActive:true,available:stock?num(stock.amount):null,reserved:null,toCustomer:null,fromCustomer:null});}}for(const card of cards)if(card.vendorCode&&!rows.some(r=>r.sku===card.vendorCode))rows.push({sku:card.vendorCode,name:card.title||card.vendorCode,barcode:'',warehouse:'Остаток не задан',catalogActive:true,available:null,reserved:null,toCustomer:null,fromCustomer:null});}
 else if(source==='wb-fbw'){const limit=250000,items=[],seen=new Set();for(let offset=0;;offset+=limit){if(offset)await wait(20000);const response=await request('warehouseReport',{limit,offset}),batch=response.data?.items;if(!Array.isArray(batch))throw Error('Новый отчёт остатков WB не получен');const signature=JSON.stringify(batch);if(batch.length&&seen.has(signature))throw Error('WB повторил страницу отчёта остатков');seen.add(signature);items.push(...batch);if(batch.length<limit)break;if(offset>=limit*20)throw Error('Слишком много страниц отчёта WB');}if(items.length){const cards=await readAllWBCards(request),byNm=new Map(cards.map(c=>[String(c.nmID),c]));for(const r of items){const card=byNm.get(String(r.nmId));if(!card?.vendorCode)throw Error('Не удалось сопоставить nmID '+r.nmId+' с артикулом продавца. Обновите доступ к карточкам WB.');const size=card.sizes?.find(s=>String(s.chrtID)===String(r.chrtId));rows.push({sku:card.vendorCode,name:card.title||card.vendorCode,barcode:(size?.skus||[]).join(', '),warehouse:r.warehouseName||String(r.warehouseId||'Не указан'),available:num(r.quantity),reserved:null,toCustomer:num(r.inWayToClient),fromCustomer:num(r.inWayFromClient)});}}}

 else if(source==='ozon-fbs'||source==='ozon-fbo'){const products=await ozonProducts(request);for(let i=0;i<products.length;i+=100){const batch=products.slice(i,i+100);if(source==='ozon-fbs'){let cursor='';const seen=new Set();for(;;){const r=await request('warehouseFbs',{offer_id:batch.map(p=>p.offer_id),limit:1000,cursor});if(!Array.isArray(r.products))throw Error('Остатки складов Ozon FBS не получены');for(const s of r.products)rows.push({sku:s.offer_id||'',name:s.offer_id||'',barcode:'',warehouse:s.warehouse_name||String(s.warehouse_id),warehouseId:Number(s.warehouse_id),catalogActive:true,available:num(s.free_stock),reserved:num(s.reserved),toCustomer:null,fromCustomer:null});if(!r.has_next)break;if(!r.cursor||seen.has(r.cursor))throw Error('Ozon повторил страницу остатков');seen.add(r.cursor);cursor=r.cursor;}for(const product of batch)if(!rows.some(r=>r.sku===product.offer_id))rows.push({sku:product.offer_id,name:product.offer_id,barcode:'',warehouse:'Остаток не задан',catalogActive:true,available:null,reserved:null,toCustomer:null,fromCustomer:null});}else{const info=await request('info',{offer_id:batch.map(p=>p.offer_id),product_id:[],sku:[]}),items=info.items||info.result?.items;if(!Array.isArray(items)||batch.some(p=>!items.some(s=>s.offer_id===p.offer_id)))throw Error('Не удалось получить SKU всех товаров Ozon');const skus=[...new Set(items.map(p=>String(p.sku||'')).filter(s=>/^\d+$/.test(s)&&Number(s)>0))];if(!skus.length)continue;const r=await request('warehouseFbo',{skus});if(!Array.isArray(r.items))throw Error('Аналитика остатков Ozon FBO не получена');for(const s of r.items)rows.push({sku:s.offer_id||'',name:s.name||s.offer_id||'',barcode:'',warehouse:s.warehouse_name||String(s.warehouse_id),clusterId:String(s.cluster_id||'').trim().replace(/^0$/,''),clusterName:String(s.cluster_name||'').trim(),available:num(s.available_stock_count),reserved:null,toCustomer:num(s.outbound_pending_delivery),fromCustomer:num(s.return_from_customer_stock_count)});}}}else throw Error('Неизвестная схема остатков');return rows;}
const stockOrder=(a,b)=>a.localeCompare(b,'ru',{numeric:true});
const clusterOrderState=new WeakMap();

function orderedClusterProducts(postings){
 const groups=new Map();
 for(const {cluster,products} of postings){
  const key=clusterNameKey(cluster||'');
  if(!groups.has(key))groups.set(key,{name:cluster,products:new Map()});
  const group=groups.get(key);
  for(const {sku,name,quantity} of products){
   if(!quantity)continue;
   if(!group.products.has(sku))group.products.set(sku,{name,quantity:0});
   group.products.get(sku).quantity+=quantity;
  }
 }
 return groups;
}

function stockByCluster(rows,products,query,presence,ordered){
 const clusters=groupOzonClusterStocks(rows);
 const addProduct=(cluster,sku,apiName)=>{
  const name=products.get(sku)?.name||apiName||sku||'Артикул не указан';
  if(!cluster.products.has(sku))cluster.products.set(sku,{sku,name,matches:false,stocks:[],ordered:0});
  const product=cluster.products.get(sku);
  product.matches||=[sku,apiName,name].join(' ').toLocaleLowerCase().includes(query);
  return product;
 };
 for(const cluster of clusters.values()){
  cluster.products=new Map();
  for(const row of cluster.rows)addProduct(cluster,row.sku,row.name).stocks.push(row);
 }
 if(ordered){
  const byName=namedOzonStockClusters(clusters.values());
  for(const [nameKey,group] of ordered){
   if(!group.products.size)continue;
   const stockCluster=byName.get(nameKey),key='orders:'+nameKey;
   const name=stockCluster===null?group.name+' · заказы':group.name;
   const cluster=stockCluster||{key,name,fallback:'Кластер доставки не указан',ordersOnly:true,products:new Map()};
   if(!stockCluster)clusters.set(key,cluster);
   for(const [sku,product] of group.products)addProduct(cluster,sku,product.name).ordered=product.quantity;
  }
  for(const cluster of clusters.values()){
   if(cluster.name&&byName.get(clusterNameKey(cluster.name))===null)cluster.unmatchedOrders=true;
  }
 }
 return [...clusters.values()]
  .sort((a,b)=>Number(!a.name)-Number(!b.name)||stockOrder(a.name||a.fallback,b.name||b.fallback))
  .flatMap(cluster=>[...cluster.products.values()]
   .filter(product=>product.matches&&presenceMatches(stockPresence(product.stocks),presence))
   .sort((a,b)=>stockOrder(a.name,b.name)||stockOrder(a.sku,b.sku))
   .map(({sku,name,stocks,ordered:quantity})=>({
     sku,name,clusterKey:cluster.key,clusterName:cluster.name||cluster.fallback,
     ordered:ordered&&!cluster.unmatchedOrders&&(cluster.name||cluster.ordersOnly)?quantity:null,
     ...clusterAvailableStock(stocks)
   })));
}

function renderClusterStocks(rows,products){
 const sections=new Map();
 for(const {sku,name,clusterKey,clusterName,available,partial,ordered} of rows){
  if(!sections.has(clusterKey))sections.set(clusterKey,{clusterName,items:[]});
  const quantity=available===null?'—':available+(partial?' + ?':'');
  const photo=tableProductPhoto({sku},products.get(sku),'ozon');
  sections.get(clusterKey).items.push(`<tr class="stock-item-row"><th scope="row"><div class="table-product-with-photo">${photo}<span class="table-product-copy"><strong>${esc(name)}</strong>${sku&&name!==sku?`<small>${esc(sku)}</small>`:''}</span></div></th><td class="stock-number"><span class="stock-quantity${available===0&&!partial?' stock-zero':''}">${quantity}</span></td><td class="stock-number"><span class="stock-quantity${ordered===0?' stock-zero':''}">${ordered??'—'}</span></td></tr>`);
 }
 const content=[...sections.values()].map(({clusterName,items})=>`<tbody><tr class="stock-group-heading"><th scope="rowgroup" colspan="3">${esc(clusterName)}</th></tr>${items.join('')}</tbody>`).join('');
 return `<div class="stock-table-scroll"><table class="stock-data-table stock-cluster-table" aria-label="Остатки и заказы Ozon FBO по кластерам"><thead><tr><th scope="col">Товар</th><th scope="col" class="stock-number">Доступно, шт.</th><th scope="col" class="stock-number">Заказано за период, шт.</th></tr></thead>${content}</table></div>`;
}

export function sortStockRows(rows,products){const bySku=new Map(products.map(p=>[p.sku,p]));return [...rows].sort((a,b)=>{const market=Number(a.source.startsWith('ozon'))-Number(b.source.startsWith('ozon'));if(market)return market;for(const [x,y] of [[bySku.get(a.sku)?.productGroup||'Без группы',bySku.get(b.sku)?.productGroup||'Без группы'],[a.sku,b.sku],[a.warehouse,b.warehouse],[a.source,b.source]]){const result=x.localeCompare(y,'ru',{numeric:true});if(result)return result;}return 0;});}
export function visibleStockRows(rows){const present=new Set(rows.filter(r=>r.catalogActive===true||Number.isFinite(r.available)&&r.available>=0).map(r=>r.sku));return rows.filter(r=>present.has(r.sku));}
export function stockSchemeTotals(rows,market){return (market==='wb'?['wb-fbs','wb-fbw']:['ozon-fbs','ozon-fbo']).map(source=>{const items=rows.filter(r=>r.source===source),known=items.filter(r=>Number.isFinite(r.available)&&r.available>=0),total=known.reduce((n,r)=>n+r.available,0);return {source,label:source.slice(source.indexOf('-')+1).toUpperCase(),total,unknown:!items.length||known.length!==items.length,known:known.length>0};});}
function renderSchemeBreakdown(rows,market){return '<div class="stock-scheme-breakdown" aria-label="Остатки по схемам">'+stockSchemeTotals(rows,market).map(s=>`<span title="${s.unknown?'Данные по схеме неполные или не получены':'Сумма доступного остатка по схеме'}"><span>${s.label}</span><b>${s.unknown?(s.known?s.total+' + ?':'—'):s.total}</b></span>`).join('')+'</div>';}
export function stockQueueCovered(plan,queue,sku){const needed=plan.filter(row=>row.sku===sku).reduce((sum,row)=>sum+(row.quantity>0?row.quantity:0),0);return needed>0&&queueOutstanding({printQueue:queue},sku)>=needed;}
export function renderStockQueueNote(queue,sku){const quantity=queueOutstanding({printQueue:queue},sku);return quantity?`<small class="stock-queued-note">✓ Уже в очереди: <strong>${quantity} шт.</strong><span>всего по товару</span></small>`:'';}
export function renderStockTargetControls(product,sku,market){const rule=product?.stockTargets?.[market]||{},name=market==='wb'?'WB':'Ozon';return `<section class="stock-target-controls" data-target-controls-market="${market}" data-target-controls-sku="${esc(sku)}" aria-label="Нормы ${name} ${esc(sku)}">${[['minimum','Минимум'],['normal','Норма']].map(([key,label])=>{const value=rule[key];return `<div class="stock-target-setting"><span>${label}, шт.</span><div class="stock-target-counter"><button type="button" data-target-step="-1" data-target-key="${key}" aria-label="Уменьшить ${label.toLocaleLowerCase()} ${name} ${esc(sku)}" ${value===null||value===undefined||value===0?'disabled':''}>−</button><output data-target-sku="${esc(sku)}" data-target-market="${market}" data-target-key="${key}" aria-label="${label} ${name} ${esc(sku)}">${value??'—'}</output><button type="button" data-target-step="1" data-target-key="${key}" aria-label="Увеличить ${label.toLocaleLowerCase()} ${name} ${esc(sku)}" ${value===1000000?'disabled':''}>+</button></div></div>`;}).join('')}${rule.minimum!==null&&rule.minimum!==undefined||rule.normal!==null&&rule.normal!==undefined?'<button type="button" class="stock-target-reset" data-target-reset>Не учитывать нормы</button>':''}</section>`;}
const lowStockKey='workshop.lowStockLimit';
export function lowStockReport(rows,limit,filter='any'){
 const totals=new Map();
 for(const row of rows){
  const sku=row.sku?.trim();
  if(!sku)continue;
  if(!totals.has(sku))totals.set(sku,{});
  const market=row.source.split('-')[0],pair=totals.get(sku);
  const item=pair[market]??={sum:0,partial:false};
  if(Number.isFinite(row.available)&&row.available>=0)item.sum+=row.available;
  else item.partial=true;
 }
 const matches=new Map();
 let wb=0,ozon=0;
 for(const [sku,pair] of totals){
  const low=item=>!!item&&!item.partial&&item.sum<limit;
  const flags={wb:low(pair.wb),ozon:low(pair.ozon)};
  if(flags.wb)wb++;
  if(flags.ozon)ozon++;
  if(filter==='both'?flags.wb&&flags.ozon:filter==='any'?flags.wb||flags.ozon:flags[filter])matches.set(sku,flags);
 }
 return {matches,wb,ozon};
}
export function renderStockTables(rows,products,showTargets=false,plan=[],additions=[],queue=[],lowStocks=null){rows=visibleStockRows(rows);const bySku=new Map(products.map(p=>[p.sku,p])),articles=new Map();for(const row of rows){if(!articles.has(row.sku))articles.set(row.sku,[]);articles.get(row.sku).push(row);}const groups=new Map();for(const [sku,items] of [...articles].sort(([a],[b])=>a.localeCompare(b,'ru',{numeric:true}))){const name=bySku.get(sku)?.productGroup||'Без группы';if(!groups.has(name))groups.set(name,[]);groups.get(name).push([sku,items]);}const header=market=>`<th scope="col" class="stock-platform-column" data-market="${market}"><span class="stock-market-badge">${market==='wb'?'WB':'OZ'}</span> ${market==='wb'?'Wildberries':'Ozon'}${showTargets?`<button type="button" class="stock-copy-targets" data-copy-targets-to="${market}">Скопировать нормы из ${market==='wb'?'Ozon':'WB'}</button>`:''}</th>`;const marketCell=(sku,items,market)=>{const subset=items.filter(r=>r.source.startsWith(market)),known=subset.filter(r=>Number.isFinite(r.available)&&r.available>=0),total=known.reduce((sum,r)=>sum+r.available,0),unknown=!subset.length||known.length!==subset.length,need=plan.find(r=>r.sku.trim()===sku.trim()&&r.market===market&&r.quantity>0);return `<td class="stock-market-total" data-stock-sku="${esc(sku)}" data-stock-market="${market}">${lowStocks?.get(sku)?.[market]?'<span class="stock-low-flag">Мало</span>':''}<span class="stock-quantity${total===0&&!unknown?' stock-zero':''}">${unknown?(known.length?total+' + ?':'—'):total}</span>${renderSchemeBreakdown(subset,market)}${showTargets?renderStockTargetControls(bySku.get(sku),sku,market):''}${subset.some(r=>r.catalogActive&&r.available===null)?'<small class="stock-not-set">Остаток не задан площадкой · для расчёта допечатки: 0</small>':''}${renderStockQueueNote(queue,sku)}${need?`<small class="stock-replenish-note ${stockQueueCovered(plan,queue,sku)?'queue-covered':''}">Пополнить: ${need.quantity} шт.${stockQueueCovered(plan,queue,sku)?'':`<button type="button" data-queue-sku="${esc(sku)}" data-queue-quantity="${need.quantity}" data-queue-market="${market}">В очередь печати</button>`}</small>`:''}${subset.length?`<details class="stock-warehouse-details"><summary>${subset.some(r=>r.source.endsWith('-fbs'))?'Склады и пополнение':'Склады и схемы'} · ${subset.length}</summary>${subset.map(r=>`<div><strong>${esc(r.warehouse)}</strong><small>${schemes[r.source]} · доступно ${r.available??'—'}</small><small>Резерв: ${r.reserved??'—'} · к покупателю: ${r.toCustomer??'—'} · возврат: ${r.fromCustomer??'—'}</small>${r.barcode?`<small>Штрихкод: ${esc(r.barcode)}</small>`:''}${r.source.endsWith('-fbs')?renderStockAddition(r,market,additions):'<small>Корректировка FBW/FBO — через кабинет площадки.</small>'}</div>`).join('')}</details>`:'<small>Нет данных в выборке</small>'}</td>`;};return `<section class="stock-market stock-combined-table"><div class="stock-table-scroll"><table class="stock-data-table stock-side-by-side${showTargets?' stock-targets-visible':''}"><caption class="stock-sr-only">Остатки WB и Ozon рядом по артикулам</caption><thead><tr><th scope="col">Артикул / товар</th>${header('wb')}${header('ozon')}</tr></thead>${[...groups].sort(([a],[b])=>a.localeCompare(b,'ru',{numeric:true})).map(([group,entries])=>`<tbody><tr class="stock-group-heading stock-product-group"><th colspan="3" scope="rowgroup">${esc(group)}<span>${entries.length} арт.</span></th></tr>${entries.map(([sku,items])=>{const product=bySku.get(sku),row=items.find(r=>r.imageUrl)||items[0],market=row.source.startsWith('wb')?'wb':'ozon',name=product?.name||row.name;return `<tr class="stock-item-row"><th scope="row" class="stock-product-cell"><div class="table-product-with-photo">${tableProductPhoto(row,product,market)}<span class="table-product-copy"><span class="sku-with-copy"><strong class="stock-sku">${esc(sku||'Артикул не получен')}</strong>${skuCopyButton(sku)}</span><small class="stock-product-name">${esc(name)}</small>${product?.variantNote?`<small>${esc(product.variantNote)}</small>`:''}</span></div></th>${marketCell(sku,items,'wb')}${marketCell(sku,items,'ozon')}</tr>`;}).join('')}</tbody>`).join('')}</table></div></section>`;}

let busy=false;
const planningStock=row=>row.available===null&&row.catalogActive===true?0:row.available;
export function replenishmentPlan(products,snapshots){const result=[];for(const product of products){if(!product.sku?.trim())continue;for(const market of ['wb','ozon']){const rule=product.stockTargets?.[market];if(!rule||!Number.isSafeInteger(rule.minimum)||!Number.isSafeInteger(rule.normal)||rule.minimum<0||rule.normal<=rule.minimum)continue;const sources=snapshots.filter(s=>s.source.startsWith(market+'-')),rows=sources.flatMap(s=>s.rows).filter(r=>r.sku.trim()===product.sku.trim());if(!rows.length||rows.some(r=>!Number.isFinite(planningStock(r))||planningStock(r)<0)){result.push({productId:product.id,sku:product.sku,market,minimum:rule.minimum,normal:rule.normal,available:null,quantity:null});continue;}const available=rows.reduce((sum,r)=>sum+planningStock(r),0);if(available<=rule.minimum)result.push({productId:product.id,sku:product.sku,market,minimum:rule.minimum,normal:rule.normal,available,quantity:Math.ceil(rule.normal-available)});}}return result.sort((a,b)=>a.sku.localeCompare(b.sku,'ru',{numeric:true})||a.market.localeCompare(b.market));}
export function renderReplenishment(plan,configured=true){const needed=plan.filter(r=>r.quantity!==null),unknown=plan.filter(r=>r.quantity===null);return `<h2>Надо допечатать</h2><p class="restock-note">До нормального остатка. Сумма доступных остатков всех загруженных схем и складов площадки; фильтры основной таблицы не влияют на расчёт.</p>${needed.length?`<table class="restock-table"><thead><tr><th>Артикул / площадка</th><th>Допечатать</th></tr></thead><tbody>${needed.map(r=>`<tr><th scope="row"><strong>${esc(r.sku)}</strong><small>${r.market==='wb'?'WB':'Ozon'} · остаток ${r.available} · минимум ${r.minimum} · норма ${r.normal}</small></th><td><strong>${r.quantity} шт.</strong></td></tr>`).join('')}</tbody></table>`:configured?'<p>По известным остаткам допечатка не требуется.</p>':'<p>Сначала задайте минимальный и нормальный остаток в настройках товара ниже.</p>'}${unknown.length?`<details class="restock-unknown"><summary>Не хватает данных: ${unknown.length}</summary>${unknown.map(r=>`<p>${esc(r.sku)} · ${r.market==='wb'?'WB':'Ozon'}: остаток неизвестен. Обновите нужные схемы.</p>`).join('')}</details>`:''}`;}
export function copyStockTargets(products,from,to){if(!['wb','ozon'].includes(from)||!['wb','ozon'].includes(to)||from===to)throw Error('Некорректное направление копирования норм');let count=0;for(const product of products){const rule=product.stockTargets?.[from];if(!Number.isSafeInteger(rule?.minimum)||!Number.isSafeInteger(rule?.normal)||rule.minimum<0||rule.normal<=rule.minimum)continue;product.stockTargets[to]={minimum:rule.minimum,normal:rule.normal};count++;}return count;}
export function stockSummary(products,snapshots){const bySku=new Map(products.filter(p=>p.sku?.trim()).map(p=>[p.sku.trim(),p]));for(const s of snapshots)for(const row of s.rows)if(row.sku?.trim()&&!bySku.has(row.sku.trim()))bySku.set(row.sku.trim(),{sku:row.sku.trim(),name:row.name});const plan=replenishmentPlan(products,snapshots);return [...bySku].map(([sku,product])=>{const markets={};for(const market of ['wb','ozon']){const rows=snapshots.filter(s=>s.source.startsWith(market+'-')).flatMap(s=>s.rows).filter(r=>r.sku.trim()===sku),known=rows.filter(r=>Number.isFinite(r.available)&&r.available>=0);markets[market]={listed:rows.some(r=>r.catalogActive===true),known:known.length>0,available:known.reduce((sum,r)=>sum+r.available,0),unknown:!rows.length||known.length!==rows.length};}const quantity=plan.filter(r=>r.sku.trim()===sku&&r.quantity!==null).reduce((sum,r)=>sum+r.quantity,0);return {sku,name:product.name||'',hasLabel:!!product.labelPdf,markets,available:markets.wb.available+markets.ozon.available,unknown:markets.wb.unknown||markets.ozon.unknown,quantity,needs:plan.filter(r=>r.sku.trim()===sku&&r.quantity!==null)};}).filter(r=>r.markets.wb.known||r.markets.ozon.known||r.markets.wb.listed||r.markets.ozon.listed).sort((a,b)=>Number(b.quantity>0)-Number(a.quantity>0)||a.sku.localeCompare(b.sku,'ru',{numeric:true}));}
export function renderStockSummary(rows,filter='all',queue=[]){const visible=filter==='to-queue'?rows.filter(r=>r.quantity>queueOutstanding({printQueue:queue},r.sku)):filter==='needed'?rows.filter(r=>r.quantity>0):rows;const action=r=>{if(!r.quantity)return '<span class="stock-no-action">Не требуется</span>';const queued=queueOutstanding({printQueue:queue},r.sku),extra=Math.max(0,r.quantity-queued);return `<div class="stock-queue-plan ${extra?'needs-queue':'queue-covered'}"><div class="stock-queue-metric"><span>Допечатать</span><strong class="restock-needed-quantity">${r.quantity} шт.</strong></div><div class="stock-queue-metric"><span>Уже в очереди</span><strong data-queued-sku="${esc(r.sku)}">${queued} шт.</strong></div>${extra?`<p>Добавить ещё <strong>${extra} шт.</strong></p><button type="button" data-queue-sku="${esc(r.sku)}" data-queue-quantity="${r.quantity}">В очередь · ${extra} шт.</button>`:'<p class="stock-queue-covered">✓ Уже в очереди<br>Добавлять не нужно</p>'}</div>`;};const qty=m=>m.unknown?(m.available?m.available+' + ?':'—'):String(m.available);return visible.length?`<div class="stock-summary-scroll stock-summary-cards">${visible.map(r=>`<article class="stock-summary-card ${r.quantity>0?'restock-needed':'restock-normal'} ${r.quantity>0&&queueOutstanding({printQueue:queue},r.sku)>=r.quantity?'queue-covered':''}"><header class="stock-summary-card-head"><strong>${esc(r.sku)}</strong><span class="stock-summary-total">Всего <b>${r.unknown?(r.available?r.available+' + ?':'—'):r.available}</b></span></header><div class="stock-card-markets"><span>WB <b>${qty(r.markets.wb)}</b></span><span>Ozon <b>${qty(r.markets.ozon)}</b></span></div>${r.quantity?action(r):'<p class="stock-card-ok">Допечатка не требуется</p>'}${r.needs.length?`<p class="stock-card-destinations">Пополнение: ${r.needs.map(n=>(n.market==='wb'?'WB':'Ozon')+' '+n.quantity+' шт.').join(' · ')}</p>`:''}<div class="stock-card-files"><button type="button" class="stock-print-model" data-print-model-sku="${esc(r.sku)}" title="Открыть модель в слайсере">Печать модели</button><button type="button" class="stock-label-button" data-label-sku="${esc(r.sku)}" data-label-quantity="${r.quantity||0}" ${r.hasLabel?'':'disabled title="Добавьте PDF этикетки в себестоимости рядом с моделью"'}>${r.hasLabel?'Печать этикетки':'Нет этикетки'}</button></div></article>`).join('')}</div>`:`<p>${filter==='to-queue'?'Всё необходимое уже в очереди или допечатка не требуется.':filter==='needed'?'По известным остаткам допечатка не требуется.':'Нет полученных остатков. Обновите данные.'}</p>`;}

export function captureStockView(root){const scroll=root.querySelector('#stock-table .stock-table-scroll'),box=scroll?.getBoundingClientRect(),anchor=box?.height?[...scroll.querySelectorAll('.stock-item-row')].find(row=>row.getBoundingClientRect().bottom>box.top&&row.getBoundingClientRect().top<box.bottom):null,view=root.ownerDocument.defaultView;return {top:scroll?.scrollTop||0,left:scroll?.scrollLeft||0,summaryTop:root.querySelector('#stock-replenishment')?.scrollTop||0,windowTop:view.scrollY,windowLeft:view.scrollX,anchorSku:anchor?.querySelector('[data-stock-sku]')?.dataset.stockSku,anchorOffset:anchor&&box?anchor.getBoundingClientRect().top-box.top:null,open:[...root.querySelectorAll('#stock-table .stock-warehouse-details[open]')].map(details=>{const cell=details.closest('[data-stock-sku]');return {sku:cell?.dataset.stockSku,market:cell?.dataset.stockMarket};})};}
export function restoreStockView(root,state){for(const entry of state.open){const cell=[...root.querySelectorAll('[data-stock-sku]')].find(cell=>cell.dataset.stockSku===entry.sku&&cell.dataset.stockMarket===entry.market);const details=cell?.querySelector('.stock-warehouse-details');if(details)details.open=true;}const scroll=root.querySelector('#stock-table .stock-table-scroll');if(scroll){scroll.scrollTop=state.top;scroll.scrollLeft=state.left;if(state.anchorSku&&state.anchorOffset!==null){const cell=[...scroll.querySelectorAll('[data-stock-sku]')].find(cell=>cell.dataset.stockSku===state.anchorSku),row=cell?.closest('tr');if(row)scroll.scrollTop+=row.getBoundingClientRect().top-scroll.getBoundingClientRect().top-state.anchorOffset;}}const summary=root.querySelector('#stock-replenishment');if(summary)summary.scrollTop=state.summaryTop;const view=root.ownerDocument.defaultView;if(view.scrollY!==state.windowTop||view.scrollX!==state.windowLeft)view.scrollTo({top:state.windowTop,left:state.windowLeft,behavior:'instant'});}
export function stockViewportHeight({height,top,footer=0,zoom=1}){return Math.max(180,Math.floor((height-Math.max(0,top)-footer-16)/(zoom>0?zoom:1)));}
let disposeStockViewport=()=>{};
export function fitStockTableViewport(root){disposeStockViewport();const view=root.ownerDocument.defaultView;let observer,removalObserver;
 const update=()=>{if(!root.isConnected){dispose();return;}const table=root.querySelector('#stock-table .stock-table-scroll'),workspace=root.querySelector('.warehouse-stocks');if(!table||!workspace)return;if(workspace.getBoundingClientRect().width<=760){root.style.removeProperty('--stock-viewport-height');return;}const zoom=parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).zoom)||1,footer=root.querySelector('.table-pagination'),footerHeight=footer?footer.getBoundingClientRect().height+(parseFloat(view.getComputedStyle(footer).marginTop)||0)*zoom:0,height=view.visualViewport?.height||view.innerHeight;root.style.setProperty('--stock-viewport-height',stockViewportHeight({height,top:table.getBoundingClientRect().top,footer:footerHeight,zoom})+'px');};
 const dispose=()=>{view.removeEventListener('resize',update);view.removeEventListener('workshop:zoom',update);view.visualViewport?.removeEventListener('resize',update);observer?.disconnect();removalObserver?.disconnect();};
 view.addEventListener('resize',update);view.addEventListener('workshop:zoom',update);view.visualViewport?.addEventListener('resize',update);if(view.ResizeObserver){observer=new view.ResizeObserver(update);observer.observe(root);}if(view.MutationObserver){removalObserver=new view.MutationObserver(()=>{if(root.isConnected)update();else dispose();});removalObserver.observe(root.ownerDocument.body,{childList:true,subtree:true});}disposeStockViewport=dispose;update();return dispose;
}
export function mountWarehouseStocks({root,database,getCredentials,save,onOpenApi,onOpenProduct,onOpenModel,onOpenLabel,onEnqueue,now=()=>new Date()}){
 database.stockSnapshots??=[];
 const today=dayKey(now());
 if(!clusterOrderState.has(database))clusterOrderState.set(database,{from:today.slice(0,8)+'01',to:today});
 const orderState=clusterOrderState.get(database);
 let limit=5;
 try{
  const saved=Number(root.ownerDocument.defaultView.localStorage.getItem(lowStockKey));
  if(Number.isSafeInteger(saved)&&saved>0&&saved<=1000000)limit=saved;
 }catch{}
 let page=0,showTargets=false,showLow=false,showClusters=false,orderController=null,disposed=false;
 root.innerHTML=`<section class="panel warehouse-stocks">
 <div class="stock-view-controls" role="group" aria-label="Вид остатков">
  <button type="button" id="stock-view-articles" aria-pressed="true"><span aria-hidden="true">✓</span> По товарам</button>
  <button type="button" id="stock-view-low" aria-pressed="false"><span aria-hidden="true" hidden>✓</span> Мало осталось</button>
  <button type="button" id="stock-view-clusters" aria-pressed="false"><span aria-hidden="true" hidden>✓</span> По кластерам Ozon</button>
 </div>
 <div class="table-browser" id="stock-browser"><aside class="table-filter-rail" aria-label="Фильтры остатков"><div class="table-rail-intro"><h2>Остатки по площадкам</h2><p id="stock-view-description">Общий остаток и разбивка по схемам. «—» — нет данных.</p></div><div class="stock-toolbar"><div class="stock-toolbar-controls"><div id="stock-low-controls" hidden>
 <label>Меньше, шт.<input id="stock-limit" type="number" min="1" max="1000000" value="${limit}" data-buttons-only></label>
 <div role="group" aria-label="Где мало товара">${[['any','Хотя бы на одной'],['wb','WB'],['ozon','Ozon'],['both','На обеих']].map(([key,title])=>`<button type="button" data-low-market="${key}" aria-pressed="${key==='any'}"><span aria-hidden="true" ${key==='any'?'':'hidden'}>✓</span> ${title}</button>`).join('')}</div>
 </div><label id="stock-source-label">Схема<select id="stock-source"><option value="all">Все схемы</option>${Object.entries(schemes).map(([id,n])=>`<option value="${id}">${n}</option>`).join('')}</select></label><label>Поиск по товару или артикулу<input id="stock-query" type="search"></label><label>Наличие остатков<select id="stock-presence"><option value="">Все</option><option value="yes">Есть остатки</option><option value="no">Нет остатков</option><option value="unknown">Нет данных</option></select></label><label id="stock-warehouse-label">Склад<select id="stock-warehouse"><option value="">Все склады</option></select></label><div class="stock-toolbar-actions"><button id="stock-refresh">Обновить остатки</button><button id="stock-keys">API и доступы</button></div></div><div class="stock-toolbar-meta"><div id="stock-updated"></div></div><p id="stock-status" role="status"></p><details class="stock-reading-help"><summary>Как читать остатки</summary><p>Общее число — сумма доступного остатка загруженных складов. FBS — ваш склад, FBW/FBO — склады площадки. «—» означает отсутствие данных, а «+ ?» — неполные данные. Количество записей API — строки отчёта по товарам и складам, включая нулевые; это не количество товара. Нулевые строки добавляют к сумме 0, прочерки не считаются товаром. Нормы редактируются только в приложении. Новые детали добавляются через «Склады и пополнение».</p></details></div><p id="stock-total" class="table-result-count"></p></aside><div class="table-results"><p id="stock-target-status" role="status"></p>
 <section id="stock-cluster-orders" aria-label="Период заказов" hidden>
  <form class="stock-order-period" novalidate>
   <label>Заказы с<input type="date" name="from" value="${esc(orderState.from)}" max="${today}" required></label>
   <label>По<input type="date" name="to" value="${esc(orderState.to)}" max="${today}" required></label>
   <button type="submit" class="primary">Загрузить заказы</button>
   <button type="button" id="stock-orders-stop" hidden>Стоп</button>
  </form>
  <p class="stock-order-note">Заказы FBO по кластеру доставки, включая отмены.</p>
  <p id="stock-orders-status" role="status"></p>
 </section>
 <details id="wb-init" hidden style="margin:12px 0;overflow-wrap:anywhere">
 <summary style="padding:14px 0;cursor:pointer">Первое пополнение WB по списку</summary>
 <p>Только для одного склада FBS. Если у товара уже есть остаток или несколько размеров, приложение остановит отправку. Проверка занимает около минуты.</p>
 <label>Артикулы продавца, по одному в строке<textarea rows="5" style="box-sizing:border-box;display:block;width:100%;max-width:100%;margin:8px 0 16px;padding:12px;border:1px solid #b5c5b2;border-radius:10px;font:14px/1.45 system-ui"></textarea></label>
 <label>Штук на каждый артикул<input type="number" min="1" max="1000000" value="1" data-buttons-only></label>
 <div style="display:flex;flex-wrap:wrap;gap:12px;margin:20px 0">
 <button type="button" data-init style="min-height:44px;font-size:14px">Проверить список WB</button>
 <button type="button" data-verify-init style="min-height:44px;font-size:14px">Сверить отправленные</button></div>
 <small>Сверка отправленных только проверяет остатки по списку. Количество берётся из журнала.</small><p role="status"></p></details>
 <p id="stock-low-summary" role="status" hidden></p><div id="stock-table"></div><div class="table-pagination"><button type="button" id="stock-prev">Назад</button><span id="stock-page" aria-live="polite"></span><button id="stock-next">Далее</button></div></div><aside class="restock-panel panel"><h2>Остатки по артикулам</h2><button id="stock-toggle-targets" type="button" aria-expanded="false">Показать нормы</button><label>Показать<select id="stock-summary-filter"><option value="all">Все</option><option value="needed">Нужно допечатать</option><option value="to-queue">Нужно добавить в очередь</option></select></label><p class="restock-note">Сумма доступных остатков загруженных складов. «?» — данные неполные. Допечатка считается отдельно для WB и Ozon по нормам товара.</p><div id="stock-replenishment"></div><details class="restock-settings"><summary>Настроить нормы товаров</summary><p>Минимальный и нормальный остаток задаются отдельно для WB и Ozon в товаре.</p><label>Товар<select id="stock-target-product">${database.products.map(p=>`<option value="${esc(p.id)}">${esc(p.sku||p.name)}</option>`).join('')}</select></label><button id="stock-edit-targets" type="button">Открыть нормы товара</button></details></aside></div></section>`;const $=s=>root.querySelector(s);root.addEventListener('click',event=>{const button=event.target.closest('[data-queue-sku]');if(button){const dialog=onEnqueue?.(button.dataset.queueSku,Number(button.dataset.queueQuantity),button.dataset.queueMarket||'');dialog?.addEventListener('close',drawSummary,{once:true});}});const drawSummary=()=>{$('#stock-replenishment').innerHTML=renderStockSummary(stockSummary(database.products,database.stockSnapshots),$('#stock-summary-filter').value,database.printQueue||[]);const plan=replenishmentPlan(database.products,database.stockSnapshots);for(const row of root.querySelectorAll('[data-stock-sku]')){row.querySelector('.stock-replenish-note')?.remove();row.querySelector('.stock-queued-note')?.remove();const queuedNote=renderStockQueueNote(database.printQueue||[],row.dataset.stockSku);if(queuedNote){const breakdown=row.querySelector('.stock-scheme-breakdown');if(breakdown)breakdown.insertAdjacentHTML('afterend',queuedNote);else row.insertAdjacentHTML('beforeend',queuedNote);}const need=plan.find(r=>r.sku.trim()===row.dataset.stockSku.trim()&&r.market===row.dataset.stockMarket&&r.quantity>0);if(need){const note=root.ownerDocument.createElement('small');note.className='stock-replenish-note'+(stockQueueCovered(plan,database.printQueue||[],row.dataset.stockSku)?' queue-covered':'');note.innerHTML='Пополнить: '+need.quantity+' шт.'+(stockQueueCovered(plan,database.printQueue||[],row.dataset.stockSku)?'':'<button type="button" data-queue-sku="'+esc(row.dataset.stockSku)+'" data-queue-quantity="'+need.quantity+'" data-queue-market="'+row.dataset.stockMarket+'">В очередь печати</button>');const breakdown=row.querySelector('.stock-scheme-breakdown');if(breakdown)breakdown.after(note);else row.append(note);}}};const selectedSource=()=>showLow?'all':showClusters?'ozon-fbo':$('#stock-source').value;
 const getOrderReport=()=>{
  const report=orderState.report;
  return report?.from===orderState.from&&report.to===orderState.to&&report.client===String(getCredentials().ozonClient||'').trim()?report:null;
 };
 const draw=({preservePosition=true}={})=>{
  $('#wb-init').hidden=$('#stock-source').value!=='wb-fbs'||showClusters||showLow;
  const viewState=preservePosition?captureStockView(root):null;
  if(!showClusters&&!showLow)drawSummary();
  const source=selectedSource(),snapshots=database.stockSnapshots.filter(s=>source==='all'||s.source===source);
  const all=snapshots.flatMap(s=>s.rows.map(r=>({...r,source:s.source})));
  if(!showClusters&&!showLow){
   const warehouse=$('#stock-warehouse'),previous=warehouse.value,names=[...new Set(all.map(r=>r.warehouse))].sort();
   warehouse.innerHTML='<option value="">Все склады</option>'+names.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join('');
   warehouse.value=names.includes(previous)?previous:'';
  }
  $('#stock-updated').innerHTML=Object.entries(schemes).filter(([id])=>source==='all'||id===source).map(([id,name])=>{
   const snapshot=snapshots.find(s=>s.source===id);
   return '<span class="stock-sync-badge" data-state="'+(snapshot?'ready':'missing')+'"><strong>'+name+'</strong>'+renderFreshness(snapshot?.updatedAt,Date.now(),name)+'</span>';
  }).join('');

  const query=$('#stock-query').value.trim().toLocaleLowerCase(),presence=$('#stock-presence').value;
  const productsBySku=new Map(database.products.map(product=>[product.sku,product]));
  let count,renderPage;
  if(showLow){
   const rows=all.filter(r=>r.sku?.trim()).map(r=>({...r,sku:r.sku.trim()}));
   const found=new Set(rows.filter(r=>[r.sku,r.name,productsBySku.get(r.sku)?.name].join(' ').toLocaleLowerCase().includes(query)).map(r=>r.sku));
   const {matches,wb,ozon}=lowStockReport(rows.filter(r=>found.has(r.sku)),limit,$('[data-low-market][aria-pressed="true"]').dataset.lowMarket);
   const keys=[...matches.keys()].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
   count=keys.length;
   const missing=Object.keys(schemes).filter(key=>!snapshots.some(s=>s.source===key));
   $('#stock-low-summary').textContent='Меньше '+limit+' шт. · WB '+wb+' · Ozon '+ozon+' · В списке '+count+
    (missing.length?' · Не загружены '+missing.map(key=>schemes[key]).join(', '):'');
   $('#stock-total').textContent='';
   renderPage=()=>{
    if(!all.length)return '<p>Нет загруженных остатков. Нажмите «Обновить остатки».</p>';
    if(!count)return '<p>По выбранным условиям нет товаров с известным остатком меньше '+limit+' шт.</p>';
    const pageKeys=new Set(keys.slice(page*50,page*50+50));
    return renderStockTables(rows.filter(r=>pageKeys.has(r.sku)),database.products,false,[],database.stockAdditions||[],database.printQueue||[],matches);
   };
  }else if(showClusters){
   const hasClusterData=all.some(row=>'clusterId' in row||'clusterName' in row);
   const report=getOrderReport();
   const rows=stockByCluster(hasClusterData?all:[],productsBySku,query,presence,report?.groups);
   count=rows.length;
   $('#stock-total').textContent=count?'Позиций в кластерах: '+count:'';
   renderPage=()=>count?renderClusterStocks(rows.slice(page*50,page*50+50),productsBySku):hasClusterData
    ?'<p>По выбранным фильтрам товаров нет.</p>'
    :report?.groups.size?'<p>По выбранным фильтрам товаров нет.</p>'
    :snapshots.length&&!all.length?'<p>В отчёте Ozon FBO нет строк остатков.</p>'
    :'<p>Нажмите «Обновить остатки», чтобы загрузить разбивку Ozon FBO по кластерам.</p>';
  }else{
   const warehouse=$('#stock-warehouse').value;
   const rows=filterStockArticles(visibleStockRows(all.filter(row=>(!warehouse||row.warehouse===warehouse)&&[row.sku,row.name,productsBySku.get(row.sku)?.name||''].join(' ').toLocaleLowerCase().includes(query))),presence);
   const sorted=sortStockRows(rows,database.products),articleKeys=[...new Set(sorted.map(row=>row.sku))];
   count=articleKeys.length;
   $('#stock-total').textContent=count?count+' артикулов · доступно: '+rows.reduce((sum,row)=>sum+(row.available??0),0)+' шт.'+(rows.some(row=>row.available===null)?' · есть неизвестные остатки':''):'Нет загруженных строк для выбранного фильтра';
   renderPage=()=>{
    if(!count)return '<p>Нет строк остатков. Проверьте обновление схем и фильтры.</p>';
    const pageKeys=new Set(articleKeys.slice(page*50,page*50+50));
    return renderStockTables(sorted.filter(row=>pageKeys.has(row.sku)),database.products,showTargets,replenishmentPlan(database.products,database.stockSnapshots),database.stockAdditions||[],database.printQueue||[]);
   };
  }
  const pages=Math.max(1,Math.ceil(count/50));
  page=Math.min(page,pages-1);
  $('#stock-table').innerHTML=renderPage();
  bindTablePhotos(root,database);
  mountFreshness(root);
  $('#stock-page').textContent=pages===1?(showClusters?'Показано позиций: ':'Показано артикулов: ')+count:'Страница '+(page+1)+' из '+pages+' · '+(page*50+1)+'–'+Math.min(count,(page+1)*50)+' из '+count;
  $('#stock-prev').hidden=pages===1;
  $('#stock-next').hidden=pages===1;
  $('#stock-page').parentElement.hidden=count===0;
  $('#stock-prev').disabled=page===0;
  $('#stock-next').disabled=page===pages-1;
  if(viewState)restoreStockView(root,viewState);
 };
 for(const id of ['stock-source','stock-query','stock-warehouse','stock-presence'])$('#'+id).oninput=()=>{page=0;draw({preservePosition:false});};
 $('#stock-limit').oninput=event=>{
  limit=event.target.valueAsNumber;
  try{root.ownerDocument.defaultView.localStorage.setItem(lowStockKey,String(limit));}catch{}
  page=0;draw({preservePosition:false});
 };
 const marketButtons=root.querySelectorAll('[data-low-market]');
 for(const button of marketButtons)button.onclick=()=>{
  for(const other of marketButtons){
   other.setAttribute('aria-pressed',String(other===button));
   other.querySelector('span').hidden=other!==button;
  }
  page=0;draw({preservePosition:false});
 };
 const views=['articles','low','clusters'];
 for(const view of views)$('#stock-view-'+view).onclick=()=>{
  showClusters=view==='clusters';
  showLow=view==='low';
  page=0;
  $('#stock-browser').dataset.stockView=view;
  for(const key of views){
   const button=$('#stock-view-'+key);
   button.setAttribute('aria-pressed',String(key===view));
   button.querySelector('span').hidden=key!==view;
  }
  for(const selector of ['#stock-source-label','#stock-warehouse-label','.restock-panel','#stock-target-status'])$(selector).hidden=showClusters||showLow;
  $('#stock-presence').closest('label').hidden=showLow;
  $('#stock-low-controls').hidden=!showLow;
  $('#stock-low-summary').hidden=!showLow;
  $('#stock-view-description').textContent=showLow?'Сумма по загруженным складам каждой площадки. Ноль учитывается, «—» и «+ ?» пропускаются.':showClusters?'Ozon FBO. Доступный остаток суммируется по складам кластера.':'Общий остаток и разбивка по схемам. «—» — нет данных.';
  $('#stock-cluster-orders').hidden=!showClusters;
  draw({preservePosition:false});
 };
 const orderForm=$('#stock-cluster-orders form'),{from,to}=orderForm.elements;
 const orderStatus=$('#stock-orders-status'),orderSubmit=orderForm.querySelector('[type="submit"]'),orderStop=$('#stock-orders-stop');
 const orderFields=[from,to,orderSubmit];
 orderForm.onfocusin=()=>{from.max=to.max=dayKey(now());};
 const rememberPeriod=()=>Object.assign(orderState,{from:from.value,to:to.value});
 from.oninput=to.oninput=()=>{
  rememberPeriod();
  orderStatus.textContent='';
  page=0;
  draw({preservePosition:false});
 };
 orderStop.onclick=()=>orderController?.abort();
 orderForm.onsubmit=async event=>{
  event.preventDefault();
  if(orderController)return;
  rememberPeriod();
  const dates={from:from.value,to:to.value};
  const credentials={...getCredentials()},client=String(credentials.ozonClient||'').trim();
  let period;
  try{
   period=clusterOrdersPeriod(dates.from,dates.to,dayKey(now()));
   if(!client||!credentials.ozonKey)throw Error('Добавьте Client-Id и API-ключ Ozon в разделе «API и доступы».');
  }catch(error){orderStatus.textContent=error.message;return;}
  orderController=new AbortController();
  const {signal}=orderController;
  orderFields.forEach(field=>field.disabled=true);
  orderStop.hidden=false;
  try{
   const postings=await requestOzonClusterOrders(period,'fbo',credentials,{signal,onProgress:message=>orderStatus.textContent=message});
   signal.throwIfAborted();
   if(client!==String(getCredentials().ozonClient||'').trim())throw Error('Кабинет Ozon изменился. Загрузите заказы ещё раз.');
   orderState.report={...dates,client,groups:orderedClusterProducts(postings)};
   page=0;
   draw({preservePosition:false});
   orderStatus.textContent=postings.length?'Заказы за выбранный период загружены.':'Заказов FBO за выбранный период нет.';
  }catch(error){
   if(!disposed)orderStatus.textContent=signal.aborted?'Загрузка остановлена.':redact(error.message,credentials);
  }finally{
   orderController=null;
   if(!disposed){
    orderFields.forEach(field=>field.disabled=false);
    orderStop.hidden=true;
   }
  }
 };
 $('#stock-prev').onclick=()=>{page--;draw({preservePosition:false});};$('#stock-next').onclick=()=>{page++;draw({preservePosition:false});};$('#stock-keys').onclick=onOpenApi;$('#stock-summary-filter').onchange=drawSummary;$('#stock-replenishment').onclick=event=>{const button=event.target.closest('[data-print-model-sku]');if(button)onOpenModel?.(button.dataset.printModelSku);const label=event.target.closest('[data-label-sku]');if(label){const dialog=onOpenLabel?.(label.dataset.labelSku,Number(label.dataset.labelQuantity));dialog?.addEventListener('close',drawSummary,{once:true});}};$('#stock-toggle-targets').onclick=()=>{const scroll=$('.stock-table-scroll'),top=scroll?.scrollTop||0,left=scroll?.scrollLeft||0;showTargets=!showTargets;$('#stock-toggle-targets').textContent=showTargets?'Скрыть нормы':'Показать нормы';$('#stock-toggle-targets').setAttribute('aria-expanded',String(showTargets));draw();const next=$('.stock-table-scroll');if(next){next.scrollTop=top;next.scrollLeft=left;}};$('#stock-table').onclick=async event=>{const button=event.target.closest('[data-copy-targets-to]');if(!button||targetSaving)return;const to=button.dataset.copyTargetsTo,from=to==='wb'?'ozon':'wb',scroll=$('.stock-table-scroll'),top=scroll?.scrollTop||0,left=scroll?.scrollLeft||0,previous=database.products.map(product=>({product,targets:structuredClone(product.stockTargets||{})})),count=copyStockTargets(database.products,from,to);if(count){targetSaving=true;try{const result=save();if((result?.then?await result:result)===false)throw Error('Не удалось сохранить скопированные нормы');}catch(error){for(const item of previous)item.product.stockTargets=item.targets;$('#stock-target-status').textContent=error.message;draw();return;}finally{targetSaving=false;}}draw();const next=$('.stock-table-scroll');if(next){next.scrollTop=top;next.scrollLeft=left;}$('#stock-target-status').textContent=count?'Нормы '+(from==='wb'?'WB':'Ozon')+' → '+(to==='wb'?'WB':'Ozon')+' скопированы для '+count+' товаров.':'Нет заполненных норм '+(from==='wb'?'WB':'Ozon')+' для копирования.';};let targetSaving=false;$('#stock-table').addEventListener('click',async event=>{const button=event.target.closest('[data-target-step],[data-target-reset]');if(!button||targetSaving)return;const controls=button.closest('[data-target-controls-market]'),sku=controls.dataset.targetControlsSku,market=controls.dataset.targetControlsMarket,key=button.dataset.targetKey,reset=button.hasAttribute('data-target-reset');let product=database.products.find(product=>product.sku.trim()===sku.trim()),created=false;if(!product){product=blankProduct();product.sku=sku;product.name=database.stockSnapshots.flatMap(snapshot=>snapshot.rows).find(row=>row.sku===sku)?.name||sku;database.products.push(product);created=true;}const previous=structuredClone(product.stockTargets||{});product.stockTargets??={};product.stockTargets[market]??={minimum:null,normal:null};const rule=product.stockTargets[market];if(reset){rule.minimum=null;rule.normal=null;}else{const value=(rule[key]??0)+Number(button.dataset.targetStep);if(!Number.isSafeInteger(value)||value<0||value>1000000)return;rule[key]=value;}targetSaving=true;root.querySelectorAll('[data-target-step],[data-target-reset]').forEach(el=>el.disabled=true);try{const result=save();if((result?.then?await result:result)===false)throw Error('Не удалось сохранить нормы');if(created)$('#stock-target-product').add(new root.ownerDocument.defaultView.Option(sku,product.id));$('#stock-target-status').textContent=rule.minimum!==null&&rule.normal!==null&&rule.normal<=rule.minimum?'Норма должна быть больше минимума: '+sku+' · '+(market==='wb'?'WB':'Ozon')+'.':reset?'Учёт норм отключён: '+sku+' · '+(market==='wb'?'WB':'Ozon')+'.':'Нормы сохранены: '+sku+' · '+(market==='wb'?'WB':'Ozon')+'.';}catch(error){product.stockTargets=previous;if(created)database.products=database.products.filter(item=>item!==product);$('#stock-target-status').textContent=error.message;}finally{targetSaving=false;draw();const next=[...root.querySelectorAll('[data-target-controls-market]')].find(el=>el.dataset.targetControlsSku===sku&&el.dataset.targetControlsMarket===market);let focus=next?.querySelector(reset?'[data-target-reset]':'[data-target-step="'+button.dataset.targetStep+'"][data-target-key="'+key+'"]');if(!focus||focus.disabled)focus=next?.querySelector('[data-target-step]:not(:disabled)');focus?.focus({preventScroll:true});}});$('#stock-edit-targets').onclick=()=>onOpenProduct?.($('#stock-target-product').value);$('#stock-refresh').onclick=async()=>{if(busy)return;busy=true;$('#stock-refresh').disabled=true;const credentials=getCredentials(),messages=[];try{const choice=selectedSource();for(const source of choice==='all'?Object.keys(schemes):[choice]){try{$('#stock-status').textContent='Читаю '+schemes[source];const market=source.startsWith('wb')?'wb':'ozon';
 const view={notBefore:Date.parse(database.stockSnapshots.find(s=>s.source===source)?.updatedAt)};
 const viewRequest=(op,b)=>marketRequest(market,op,credentials,b,fetch,{view});
 const rows=await loadWarehouseStocks(source,viewRequest,{onProgress:message=>{if(!root.isConnected)throw Error('Раздел закрыт');$('#stock-status').textContent=message;}});try{await enrichRowPhotos(market,rows,database.products,viewRequest);}catch(error){messages.push(schemes[source]+': остатки загружены, фото не обновлены: '+redact(error.message,credentials));}if(!root.isConnected)return;
 if(['wbToken','ozonKey','ozonClient'].some(k=>credentials[k]!==getCredentials()[k]))throw Error('Кабинет изменился.');
 database.stockSnapshots=database.stockSnapshots.filter(s=>s.source!==source);database.stockSnapshots.push({source,updatedAt:new Date(view.at??Date.now()).toISOString(),rows});save();messages.push(stockLoadSummary(source,rows)+(view.at?' · Firebase · '+new Date(view.at).toLocaleString('ru-RU'):''));}catch(e){messages.push(schemes[source]+': '+redact(e.message,credentials)+'. Сохранённый снимок не заменён.');}draw();}}finally{busy=false;$('#stock-refresh').disabled=false;$('#stock-status').textContent=messages.join('\n');}};mountStockAdditions({root,database,getCredentials,save,draw});
 mountWBInitialization({root,database,getCredentials,save,draw,isActive:()=>!disposed&&!busy&&!$('#wb-init').hidden});draw();mountFreshness(root);
 const stopViewport=fitStockTableViewport(root);
 return ()=>{disposed=true;orderController?.abort();stopViewport();};
}
