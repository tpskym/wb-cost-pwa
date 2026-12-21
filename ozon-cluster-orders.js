import {dayKey,validDay} from './ozon-analytics.js?v=0.2.392';
import {orderRequest,readOzonPostingPages} from './marketplace-orders.js?v=0.2.429';
import {redact} from './marketplace-api.js?v=0.2.392';
import {bindTablePhotos,tableProductPhoto} from './marketplace-metrics.js?v=0.2.392';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';
import {openFunnelProductPicker} from './sales-funnel.js?v=0.2.477';

const sourcesByScheme={all:['ozon-fbs','ozon-fbo'],fbs:['ozon-fbs'],fbo:['ozon-fbo']};
const text=value=>typeof value==='string'?value.trim():'';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const integers=new Intl.NumberFormat('ru-RU');
const dateLabel=date=>date.split('-').reverse().join('.');
const compareText=(a,b)=>a.localeCompare(b,'ru',{numeric:true});
export function monthBefore(today){
 const [year,month,day]=today.split('-').map(Number);
 const date=new Date(Date.UTC(year,month-1,0));
 date.setUTCDate(Math.min(day,date.getUTCDate()));
 return date.toISOString().slice(0,10);
}
export const clusterNameKey=name=>name.trim().toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').replace(/ *, */g,',');

export function groupOzonClusterStocks(rows){
 const clusters=new Map();
 for(const row of rows){
  const id=text(row.clusterId),name=text(row.clusterName);
  const key=id?'id:'+id:name?'name:'+clusterNameKey(name):'';
  if(!clusters.has(key))clusters.set(key,{key,name,fallback:id?'Кластер № '+id:'Кластер не указан',rows:[]});
  const cluster=clusters.get(key);
  if(!cluster.name&&name)cluster.name=name;
  cluster.rows.push(row);
 }
 return clusters;
}

export function namedOzonStockClusters(clusters){
 const byName=new Map();
 for(const cluster of clusters){
  if(!cluster.name)continue;
  const key=clusterNameKey(cluster.name);
  byName.set(key,byName.has(key)?null:cluster);
 }
 return byName;
}

export function clusterAvailableStock(rows){
 const known=rows.filter(row=>Number.isFinite(row.available)&&row.available>=0);
 return {available:known.length?known.reduce((sum,row)=>sum+row.available,0):null,
  partial:known.length>0&&known.length<rows.length};
}

export function clusterOrdersPeriod(from,to,today){
 if(!validDay(from)||!validDay(to)||from>to||to>today)throw Error('Укажите корректный период до сегодняшнего дня включительно.');
 const start=Date.parse(from+'T00:00:00+03:00');
 const end=Date.parse(to+'T23:59:59.999+03:00');
 return {start,end,since:new Date(start).toISOString(),to:new Date(end).toISOString()};
}

export async function loadOzonClusterOrders(period,scheme,request,{onProgress,signal,pause}={}){
 const sources=sourcesByScheme[scheme];
 if(!Array.isArray(sources))throw Error('Выберите схему Ozon.');
 const postings=new Map();
 for(const source of sources){
  for await(const page of readOzonPostingPages(source,period,request,{financialData:true,onProgress,signal,pause})){
   for(const posting of page){
    const orderedAt=Date.parse(posting?.created_at||posting?.in_process_at);
    if(!Number.isFinite(orderedAt))throw Error('Ozon вернул отправление без даты заказа.');
    if(orderedAt<period.start||orderedAt>period.end)continue;
    const number=text(posting.posting_number);
    const orderNumber=text(posting.order_number)||text(posting.order_id)||
     (Number.isSafeInteger(posting.order_id)&&posting.order_id>0?String(posting.order_id):'');
    if(!number||!orderNumber||!Array.isArray(posting.products))throw Error('Ozon вернул неполные сведения об отправлении.');
    const products=posting.products.map(product=>{
     const quantity=Number(product?.quantity);
     if(product?.quantity==null||product.quantity===''||!Number.isSafeInteger(quantity)||quantity<0)throw Error('Ozon вернул некорректное количество товара.');
     return {sku:text(product.offer_id),name:text(product.name),quantity};
    });
    postings.set(source+':'+number,{source,orderNumber,cluster:text(posting.financial_data?.cluster_to)||null,products});
   }
  }
 }
 signal?.throwIfAborted();
 return [...postings.values()];
}

export function requestOzonClusterOrders(period,scheme,credentials,{request=orderRequest,signal,onProgress}={}){
 const call=(operation,body)=>request(operation,credentials,body,signal?(url,options)=>fetch(url,{
  ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
 }):undefined);
 return loadOzonClusterOrders(period,scheme,call,{signal,onProgress});
}

export function summarizeOzonClusters(postings,stockRows,{sku='',scheme='all',productsBySku=new Map(),queriedSkus}={}){
 const clusters=groupOzonClusterStocks(stockRows??[]);
 const unassigned=new Set(stockRows?.filter(row=>!text(row.clusterName)).map(row=>row.sku));
 const stockByName=namedOzonStockClusters(clusters.values()),uniqueOrders=new Set();
 const makeProduct=(cluster,sku,name)=>{
  const key=sku?'sku:'+sku:'name:'+name;
  if(!cluster.products.has(key))cluster.products.set(key,{
   sku,name:productsBySku.get(sku)?.name||name||sku||'Артикул не указан',orders:new Set(),stocks:[]
  });
  return cluster.products.get(key);
 };
 for(const cluster of clusters.values()){
  cluster.products=new Map();
  cluster.orders=new Set();
  for(const row of cluster.rows){
   if(!sku||row.sku===sku)makeProduct(cluster,row.sku,text(row.name)).stocks.push(row);
  }
 }
 for(const posting of postings??[]){
  if(!sourcesByScheme[scheme]?.includes(posting.source))continue;
  const products=sku?posting.products.filter(product=>product.sku===sku):posting.products;
  if(!products.length)continue;
  const nameKey=clusterNameKey(posting.cluster||''),stockCluster=stockByName.get(nameKey),key='orders:'+nameKey;
  if(!stockCluster&&!clusters.has(key))clusters.set(key,{name:posting.cluster||'',fallback:'Кластер доставки не указан',
   rows:[],orders:new Set(),products:new Map(),ambiguous:stockCluster===null});
  const cluster=stockCluster||clusters.get(key);
  cluster.orders.add(posting.orderNumber);
  for(const {sku,name} of products)makeProduct(cluster,sku,name).orders.add(posting.orderNumber);
  uniqueOrders.add(posting.orderNumber);
 }
 const sections=[...clusters.values()].filter(cluster=>cluster.products.size).map(cluster=>{
  const ordersKnown=postings!=null&&(!cluster.rows.length||(cluster.name&&stockByName.get(clusterNameKey(cluster.name))!==null));
  return {
   name:cluster.name?(cluster.ambiguous?cluster.name+' · заказы':cluster.name):cluster.fallback,
   unnamed:!cluster.name,orders:ordersKnown?cluster.orders.size:null,
   ...clusterAvailableStock(cluster.rows.filter(row=>!sku||row.sku===sku)),
   products:[...cluster.products.values()].sort((a,b)=>compareText(a.name,b.name)||compareText(a.sku,b.sku))
    .map(product=>{
     const orders=ordersKnown?product.orders.size:null;
     const stock=clusterAvailableStock(product.stocks);
     const identified=!!cluster.name&&!cluster.ambiguous&&!!product.sku&&!unassigned.has(product.sku);
     // Only a successful FBO query for this SKU can imply an empty warehouse.
     if(identified&&!product.stocks.length&&queriedSkus?.has(product.sku))stock.available=0;
     const supply=orders===0?0:identified&&orders!=null&&stock.available!=null&&!stock.partial?
      Math.max(0,orders-stock.available):null;
     return {sku:product.sku,name:product.name,orders,...stock,supply};
    })
  };
 });
 sections.sort((a,b)=>Number(a.unnamed)-Number(b.unnamed)||(b.orders??0)-(a.orders??0)||compareText(a.name,b.name));
 // Never offset one product's shortage with another product's excess stock.
 const total=rows=>rows.some(row=>row.supply==null)?null:rows.reduce((sum,row)=>sum+row.supply,0);
 for(const section of sections)section.supply=total(section.products);
 return {sections,orders:postings==null?null:uniqueOrders.size,supply:total(sections),
  ...clusterAvailableStock(stockRows?.filter(row=>!sku||row.sku===sku)??[])};
}

function renderClusterProduct(product,productsBySku){
 return `<div class="table-product-with-photo">
      ${tableProductPhoto(product,productsBySku.get(product.sku),'ozon')}
      <span class="table-product-copy"><strong>${escape(product.name)}</strong>${product.sku?`
       <span class="sku-with-copy analytics-cluster-sku">${product.name!==product.sku?`<small>${escape(product.sku)}</small>`:''}${skuCopyButton(product.sku)}</span>`:''}</span>
     </div>`;
}

function renderSupplyPlan(sections,productsBySku,period,monthly){
 const groups=sections.map(({name,products})=>{
  const items=products.filter(p=>p.orders>=2&&p.supply>0);
  return {name,items,units:items.reduce((sum,p)=>sum+p.supply,0)};
 }).filter(group=>group.items.length);
 const units=groups.reduce((sum,g)=>sum+g.units,0);
 const skipped=sections.some(s=>s.products.some(p=>p.orders>=2&&p.supply===null));
 return `<section class="cluster-plan" aria-labelledby="cluster-plan-title">
  <div class="cluster-plan-heading"><h2 id="cluster-plan-title">План поставок</h2><strong>${integers.format(units)} шт.</strong></div>
  <p>${period} · Только товары с нехваткой и минимум двумя заказами в одном кластере.</p>
  ${skipped?'<p class="cluster-plan-warning">Некоторые позиции пропущены. Для них не удалось определить кластер, артикул или полный остаток.</p>':''}
  ${groups.length?groups.map(group=>`<section class="cluster-shipment">
   <div class="cluster-plan-heading"><h3>${escape(group.name)}</h3><strong>${integers.format(group.units)} шт.</strong></div>
   <table aria-label="Поставка · ${escape(group.name)}">
    <thead><tr><th scope="col">Товар</th><th scope="col">Заказы за ${monthly?'месяц':'период'}</th><th scope="col">Поставить</th></tr></thead>
    <tbody>${group.items.map(p=>`<tr>
     <th scope="row">${renderClusterProduct(p,productsBySku)}</th>
     <td>${integers.format(p.orders)}</td>
     <td><strong>${integers.format(p.supply)} шт.</strong></td>
    </tr>`).join('')}</tbody>
   </table>
  </section>`).join(''):`<p>${skipped?'Нет позиций с подтверждённой нехваткой.':'Поставки не требуются.'}</p>`}
 </section>`;
}

function renderResults({sections,orders,available,partial,supply},productsBySku,planning,ready){
 if(!sections.length)return '';
 const number=value=>value===null?'—':integers.format(value);
 const counts=({orders,available,partial,supply})=>`<td>${number(orders)}</td><td>${number(available)}${partial?' + ?':''}</td>${planning?`<td class="cluster-supply">${ready?number(supply):'—'}</td>`:''}`;
 return `<div class="analytics-cluster-results" role="region" aria-label="Заказы и остатки по кластерам Ozon" tabindex="0">
   <table class="analytics-cluster-table${planning?' cluster-planning':''}">
    <thead><tr><th scope="col">Кластер / товар</th><th scope="col">Заказы за период</th><th scope="col">Остаток FBO, шт.</th>${planning?'<th scope="col">Поставить, шт.</th>':''}</tr></thead>
    ${sections.map(section=>`<tbody>
     <tr class="analytics-cluster-group${section.unnamed?' analytics-cluster-unknown':''}"><th scope="rowgroup">${escape(section.name)}</th>${counts(section)}</tr>
     ${section.products.map(product=>`<tr><th scope="row">${renderClusterProduct(product,productsBySku)}</th>${counts(product)}</tr>`).join('')}
    </tbody>`).join('')}
    <tfoot><tr><th scope="row">Всего</th>${counts({orders,available,partial,supply})}</tr></tfoot>
   </table>
  </div>`;
}

export function mountOzonClusterOrders({root,state={},database,getCredentials,getProducts=()=>[],onOpenApi,
 request=orderRequest,loadStocks,now=()=>new Date(),planning=true}){
 const today=dayKey(now());
 const filters=state.filters??={from:planning?monthBefore(today):today.slice(0,8)+'01',to:today,sku:'',scheme:'all'};
 let reopen=false,controller=null,disposed=false,articleDialog=null,articleChoices=[];
 root.innerHTML=`<section class="panel ozon-analytics">
  <div class="analytics-heading"><h1>Заказы и остатки по кластерам Ozon</h1><button type="button" data-clusters-api>Настроить доступ Ozon</button></div>
  <form class="analytics-controls analytics-cluster-controls">
   <label>С даты<input type="date" name="from" value="${escape(filters.from)}" max="${today}" required></label>
   <label>По дату<input type="date" name="to" value="${escape(filters.to)}" max="${today}" required></label>
   <label>Схема заказов<select name="scheme" class="ui-select"><option value="all">FBS и FBO</option><option value="fbs">Только FBS</option><option value="fbo">Только FBO</option></select></label>
   <div class="analytics-cluster-sku-filter">
    <label for="ozon-cluster-sku">Артикул продавца</label>
    <div><input id="ozon-cluster-sku" name="sku" type="search" value="${escape(filters.sku)}" placeholder="Все артикулы" autocomplete="off">
     <button type="button" data-clusters-pick-sku aria-label="Выбрать артикул" aria-haspopup="dialog">Выбрать</button></div>
   </div>
   <div class="analytics-cluster-actions">
    <button type="submit" class="primary" id="ozon-clusters-refresh">${planning?'Обновить заказы и остатки':'Загрузить заказы'}</button>
    <button type="button" data-clusters-stocks>Обновить остатки FBO</button>
    <button type="button" data-clusters-stop hidden>Стоп</button>
   </div>
  </form>
  <p class="analytics-status" role="status" data-clusters-orders-status></p>
  <p class="analytics-status" role="status" data-clusters-stocks-status></p>
  <div data-cluster-results></div>
 </section>`;
 const form=root.querySelector('form'),result=root.querySelector('[data-cluster-results]');
 const orderStatus=root.querySelector('[data-clusters-orders-status]'),stockStatus=root.querySelector('[data-clusters-stocks-status]');
 const stop=root.querySelector('[data-clusters-stop]'),refreshStocks=root.querySelector('[data-clusters-stocks]');
 const pickSku=root.querySelector('[data-clusters-pick-sku]');
 const {from,to,sku,scheme}=form.elements;
 scheme.value=filters.scheme;

 const clientId=()=>String(getCredentials().ozonClient||'').trim();
 const snapshot=()=>state.stocks?.clientId===clientId()?state.stocks:null;
 const remember=()=>Object.assign(filters,{from:from.value,to:to.value,sku:sku.value.trim(),scheme:scheme.value});
 function updateArticles(){
  const choices=new Map();
  const add=(row,product)=>{
   const sku=text(row.sku);
   if(!sku)return;
   const existing=choices.get(sku);
   if(existing){
    if(!existing.name||existing.name===sku)existing.name=text(row.name)||existing.name;
    existing.imageUrl||=row.imageUrl;
    return;
   }
   choices.set(sku,{id:sku,sku,name:text(row.name)||sku,product,productGroup:product?.productGroup,
    variantNote:product?.variantNote,imageUrl:row.imageUrl});
  };
  for(const product of getProducts())add(product,product);
  if(state.report?.clientId===clientId()){
   for(const posting of state.report.postings)for(const product of posting.products)add(product);
  }
  for(const row of snapshot()?.rows??[])add(row);
  articleChoices=[...choices.values()].sort((a,b)=>compareText(a.name,b.name)||compareText(a.sku,b.sku));
  pickSku.disabled=!!controller||!articleChoices.length;
 }
 function draw(){
  const report=state.report;
  const available=report?.clientId===clientId()&&report.from===filters.from&&report.to===filters.to&&
   (report.scheme==='all'||report.scheme===filters.scheme);
  const stocks=snapshot(),productsBySku=new Map(getProducts().map(product=>[text(product.sku),product]));
  const data=summarizeOzonClusters(available?report.postings:null,stocks?.rows,{...filters,productsBySku,queriedSkus:stocks?.queriedSkus});
  // The FBO lookup already returned Ozon photos, including for SKUs outside the catalogue.
  const photos=stocks?.photos;
  if(photos?.size)for(const section of data.sections)for(const product of section.products)product.imageUrl=photos.get(product.sku);
  const period=validDay(filters.from)&&validDay(filters.to)?`${dateLabel(filters.from)} — ${dateLabel(filters.to)}`:'';
  const stockTime=stocks?.updatedAt.toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'});
  const details=[
   available?`Заказы за ${period}`:'Заказы за выбранный период не загружены',
   stockTime?`Остатки FBO на ${stockTime} МСК`:'Остатки FBO ещё не загружены'
  ];
  result.innerHTML=`<p class="analytics-coverage">${details.join(' · ')}</p>`+
   (data.sections.length?renderResults(data,productsBySku,planning,available&&stocks):
    `<p class="analytics-empty">${available||stocks?'По выбранным условиям строк нет.':'Выберите период и загрузите заказы.'}</p>`)+
   '<p class="analytics-coverage">Заказы считаются по уникальным номерам, включая отмены. Остаток FBO — товары, доступные к продаже на складах кластера. «—» означает, что данных нет, «+ ?» — что остаток известен частично.</p>'+
   (planning&&available&&stocks?
    '<p class="analytics-coverage">Поставить = заказы за период минус доступный остаток FBO. Нехватка считается отдельно по каждому артикулу и кластеру.</p>'+
    renderSupplyPlan(data.sections,productsBySku,period,filters.from===monthBefore(filters.to)):'');
  const photoDatabase=photos?.size&&database?.products?{...database,products:database.products.map(p=>
   !p.marketplaceImageUrl&&photos.has(p.sku)?{...p,marketplaceImageUrl:photos.get(p.sku)}:p)}:database;
  bindTablePhotos(result,photoDatabase);
 }
 function change(){
  remember();
  orderStatus.textContent='';
  draw();
 }
 scheme.onchange=sku.oninput=change;
 from.onchange=to.onchange=()=>{
  const changed=from.value!==filters.from||to.value!==filters.to;
  change();
  if(changed&&validDay(filters.from)&&validDay(filters.to)&&filters.from<=filters.to&&filters.to<=dayKey(now())){
   return refresh(false);
  }
 };
 pickSku.onclick=()=>{
  if(pickSku.disabled||articleDialog?.open)return;
  articleDialog=openFunnelProductPicker({
   button:pickSku,products:articleChoices,selectedId:filters.sku,
   renderPhoto:choice=>tableProductPhoto(choice,choice.product,'ozon'),
   hydrateProductImages:dialog=>bindTablePhotos(dialog,database),
   onSelect:article=>{sku.value=article;change();}
  });
 };
 root.querySelector('[data-clusters-api]').onclick=onOpenApi;
 stop.onclick=()=>controller?.abort();

 async function refresh(withOrders){
  const withStocks=planning||!withOrders||!snapshot();
  if(controller)return;
  remember();
  const credentials={...getCredentials()},account=clientId(),selection={...filters};
  const status=withOrders?orderStatus:stockStatus;
  let period;
  try{
   if(withOrders)period=clusterOrdersPeriod(filters.from,filters.to,dayKey(now()));
   if(!account||!credentials.ozonKey)throw Error('Добавьте Client-Id и API-ключ Ozon в разделе «API и доступы».');
  }catch(error){status.textContent=error.message;return;}
  controller=new AbortController();
  if(planning){
   if(withOrders)state.report=null;
   state.stocks=null;
   result.replaceChildren();
  }
  const {signal}=controller,controls=[sku,scheme,form.querySelector('[type="submit"]'),refreshStocks,pickSku];
  if(withOrders)controls.push(from,to);
  controls.forEach(control=>control.disabled=true);
  stop.hidden=false;
  const load=async (target,label,read,store)=>{
   const onProgress=message=>{if(!disposed&&!signal.aborted)target.textContent=message;};
   onProgress(`Загружаем ${label}…`);
   try{
    const data=await read(onProgress);
    signal.throwIfAborted();
    if(clientId()!==account)throw Error('Кабинет Ozon изменился. Повторите загрузку.');
    store(data);
    updateArticles();
    draw();
    target.textContent=`Загружены ${label}.`;
   }catch(error){
    if(!disposed)target.textContent=signal.aborted?'Загрузка остановлена.':redact(`${label}: ${error.message}`,credentials);
   }
  };
  try{
   const operations=[];
   if(withOrders)operations.push(load(orderStatus,'заказы Ozon',
    onProgress=>requestOzonClusterOrders(period,selection.scheme,credentials,{request,signal,onProgress}),
    postings=>{state.report={clientId:account,from:selection.from,to:selection.to,scheme:selection.scheme,postings};}));
   const queriedSkus=new Set(),photos=new Map();
   if(withStocks)operations.push(load(stockStatus,'остатки Ozon FBO',
    onProgress=>loadStocks(credentials,{signal,onProgress,queriedSkus,photos}),
    rows=>{state.stocks={clientId:account,updatedAt:now(),rows,queriedSkus,photos};}));
   await Promise.all(operations);
  }finally{
   controller=null;
   if(!disposed){
    controls.forEach(control=>control.disabled=false);
    pickSku.disabled=!articleChoices.length;
    stop.hidden=true;
    if(reopen)openMonth();
    else if(planning&&!result.childElementCount)draw();
   }
  }
 }
 function openMonth(){
  if(controller){reopen=true;controller.abort();return;}
  reopen=false;
  const end=dayKey(now());
  from.max=to.max=to.value=end;
  from.value=monthBefore(end);
  return refresh(true);
 }
 form.onsubmit=event=>{event.preventDefault();return refresh(true);};
 refreshStocks.onclick=()=>refresh(false);
 updateArticles();
 if(planning){
  root.addEventListener('workshop:report-shown',openMonth);
  openMonth();
 }else draw();
 return ()=>{root.removeEventListener('workshop:report-shown',openMonth);disposed=true;controller?.abort();if(articleDialog?.open)articleDialog.close();};
}
