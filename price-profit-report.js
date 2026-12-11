import {marketRequest,redact} from './marketplace-api.js?v=0.2.392';
import {bindTablePhotos,tableProductPhoto} from './marketplace-metrics.js?v=0.2.392';
import {loadMarketplacePrices,saveMarketplacePriceSnapshot} from './marketplace-prices.js?v=0.2.486';
import {openFunnelProductPicker} from './sales-funnel.js?v=0.2.485';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';

const markets=[
 {id:'wb',name:'WB',priceLabel:'Цена продавца со скидкой',fbs:'wbFbs',warehouse:'wbFbw',warehouseLabel:'FBW'},
 {id:'ozon',name:'Ozon',priceLabel:'Минимальная для акций',fbs:'ozonFbs',warehouse:'ozonFbo',warehouseLabel:'FBO'}
];
const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const percent=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
const compare=new Intl.Collator('ru',{numeric:true,sensitivity:'base'}).compare;
const pageSize=30;
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const shown=(value,format,partial)=>
 Number.isFinite(value)?(partial?'≈ ':'')+format.format(value):'—';
const account=(market,keys)=>market==='wb'?keys.wbToken??'':JSON.stringify([keys.ozonClient,keys.ozonKey]);

export function priceForReport(market,row,product,sku){
 const stored=product?.marketplaceCardPrices?.[market];
 const card=stored?.sku===sku?stored:null;
 if(row&&row.currency!=='RUB')return {price:null,note:'Цена в '+row.currency};
 if(market==='wb'){
  const sizes=row?.raw?.sizes;
  const prices=new Set(Array.isArray(sizes)?sizes.map(size=>size?.discountedPrice??size?.price).filter(Number.isFinite):[]);
  if(row?prices.size>1:card?.differentSizePrices)return {price:null,note:'Цена зависит от размера'};
 }
 const value=market==='ozon'?(row?row.minimum:card?.minimum):(row?row.price:card?.sale);
 if(Number.isFinite(value)&&value>0)return {price:value,note:''};
 return {price:null,note:value===0&&market==='ozon'?'Минимальная цена не задана':'Цена не загружена'};
}

function marketCell(market,scheme,{price,note},{cost,costPartial,amount,partial}){
 const fraction=Number.isFinite(amount)&&cost>0?amount/cost:null;
 const tone=amount<0?'negative':amount>0?'positive':'neutral';
 const line=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
 return `<td class="price-profit-market" data-label="${market.name} · ${scheme}">
  <dl>
   ${line(market.priceLabel,shown(price,money))}
   ${line('Себестоимость',shown(cost,money,costPartial))}
  </dl>
  <dl class="price-profit-summary" data-tone="${tone}">
   ${line('Прибыль на шт.',shown(amount,money,partial))}
   ${line('Прибыль от себестоимости',shown(fraction,percent,partial))}
  </dl>
  ${note?`<small>${escape(note)}</small>`:''}
 </td>`;
}

export function mountPriceProfitReport({root,database,state={},calculateProfit,save,getCredentials,onOpenApi,
 request=marketRequest,loadPrices=loadMarketplacePrices}){
 const products=new Map();
 for(const product of database.products){
  const sku=product.sku?.trim();
  if(!sku)continue;
  if(!products.has(sku))products.set(sku,[]);
  products.get(sku).push(product);
 }
 const articles=[...products.keys()].sort(compare);
 const choices=articles.map(sku=>{
  const [product,...otherProducts]=products.get(sku);
  return {id:sku,sku,name:product.name,variantNote:product.variantNote,productGroup:product.productGroup,
   product:otherProducts.length?null:product};
 });
 let page=0,controller,dialog,disposed=false;
 let selectedSku=products.has(state.sku)?state.sku:'';
 root.innerHTML=`<section class="panel ozon-analytics price-profit-report">
  <div class="analytics-heading"><h1>Цены и прибыль</h1><button type="button" data-price-report-api>Настроить доступ API</button></div>
  <div class="analytics-controls price-profit-filters">
   <div class="funnel-product">
    <span id="price-report-product-label">Товар или артикул</span>
    <button type="button" class="ui-select" aria-haspopup="dialog" aria-labelledby="price-report-product-label price-report-product-name"
     data-price-report-product ${articles.length?'':'disabled'}><span id="price-report-product-name"></span></button>
   </div>
   <label>Схема продаж<select class="ui-select" data-price-report-scheme>
    <option value="fbs">FBS</option><option value="warehouse">FBW (WB) и FBO (Ozon)</option>
   </select></label>
  </div>
  <div class="analytics-cluster-actions">
   <button type="button" class="primary" data-price-report-refresh>Обновить цены</button>
   <button type="button" data-price-report-stop hidden>Стоп</button>
  </div>
  <p class="analytics-status" role="status" data-price-report-status></p>
  <p class="analytics-coverage">Прибыль на штуку рассчитана по тарифам и налогу из «Себестоимости», до расходов на рекламу. «≈» отмечает предварительный расчёт.</p>
  <div class="price-profit-freshness" data-price-report-freshness></div>
  <div data-price-report-results></div>
 </section>`;
 const $=selector=>root.querySelector(selector);
 const picker=$('[data-price-report-product]'),pickerName=$('#price-report-product-name');
 const scheme=$('[data-price-report-scheme]');
 const refresh=$('[data-price-report-refresh]'),stop=$('[data-price-report-stop]'),status=$('[data-price-report-status]');
 const result=$('[data-price-report-results]'),freshness=$('[data-price-report-freshness]');
 scheme.value=state.scheme==='warehouse'?'warehouse':'fbs';

 function draw(){
  const product=products.get(selectedSku)?.[0];
  const selection=product?[product.name,product.variantNote,selectedSku].filter(Boolean).join(' · '):'Все товары';
  pickerName.textContent=selection;
  picker.title=selection;
  const warehouse=scheme.value==='warehouse';
  const labels=markets.map(market=>warehouse?market.warehouseLabel:'FBS');
  const snapshots=new Map((database.priceSnapshots??[]).map(snapshot=>[snapshot.market,snapshot]));
  const prices=markets.map(market=>new Map((snapshots.get(market.id)?.rows??[]).map(row=>[row.sku.trim(),row])));
  freshness.innerHTML=markets.map(market=>{
   const snapshot=snapshots.get(market.id),updated=snapshot?.complete!==false?Date.parse(snapshot?.updatedAt):NaN;
   return `<span><strong>${market.name}</strong> · ${Number.isFinite(updated)?date.format(updated)+' МСК':'общий список цен ещё не загружен'}</span>`;
  }).join('');
  const matches=selectedSku?[selectedSku]:articles;
  if(!matches.length){
   result.innerHTML='<p class="analytics-empty">Добавьте товары с артикулами в «Себестоимость».</p>';
   return;
  }
  const pages=Math.ceil(matches.length/pageSize);
  page=Math.min(page,pages-1);
  const rows=matches.slice(page*pageSize,(page+1)*pageSize).map(sku=>{
   const matches=products.get(sku),[product]=matches;
   const priceRows=prices.map(prices=>prices.get(sku));
   const photoRow=priceRows.find(row=>row?.imageUrl);
   const unique=matches.length===1;
   const inputs=markets.map((market,index)=>({
    ...priceForReport(market.id,priceRows[index],unique?product:null,sku),scheme:warehouse?market.warehouse:market.fbs
   }));
   const figures=unique?calculateProfit(product,inputs):[{},{}];
   return `<tr><th scope="row"><div class="table-product-with-photo">
    ${tableProductPhoto({sku,imageUrl:photoRow?.imageUrl},unique?product:null,photoRow?.market)}
    <span class="table-product-copy"><strong>${escape([product.name,product.variantNote].filter(Boolean).join(' · ')||sku)}</strong>
     <span class="sku-with-copy price-profit-sku"><small>${escape(sku)}</small>${skuCopyButton(sku)}</span>
     ${unique?'':'<small>Несколько товаров с этим артикулом в «Себестоимости»</small>'}
    </span>
   </div></th>${markets.map((market,index)=>marketCell(market,labels[index],inputs[index],figures[index])).join('')}</tr>`;
  }).join('');
  result.innerHTML=`<div class="analytics-cluster-results price-profit-scroll" role="region" aria-label="Цены и прибыль по товарам" tabindex="0">
   <table class="analytics-cluster-table price-profit-table">
    <thead><tr><th scope="col">Товар</th>${markets.map((market,index)=>`<th scope="col">${market.name} · ${labels[index]}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody>
   </table>
  </div>${pages>1?`<div class="table-pagination price-profit-pages">
   <button type="button" data-price-report-page="-1" ${page===0?'disabled':''}>Назад</button>
   <span aria-live="polite">${page+1} / ${pages}</span>
   <button type="button" data-price-report-page="1" ${page+1===pages?'disabled':''}>Далее</button>
  </div>`:''}`;
  bindTablePhotos(result,database);
 }
 picker.onclick=()=>{
  if(picker.disabled||dialog?.open)return;
  dialog=openFunnelProductPicker({button:picker,products:choices,selectedId:selectedSku,allLabel:'Все товары',
   renderPhoto:choice=>tableProductPhoto(choice,choice.product,'wb'),
   hydrateProductImages:dialog=>bindTablePhotos(dialog,database),
   onSelect:sku=>{
    if(selectedSku===sku)return;
    state.sku=selectedSku=sku;
    page=0;
    draw();
   }
  });
 };
 scheme.onchange=()=>{state.scheme=scheme.value;draw();};
 result.onclick=event=>{
  const button=event.target.closest('[data-price-report-page]');
  if(!button||button.disabled)return;
  const direction=button.dataset.priceReportPage;
  page+=Number(direction);
  draw();
  (result.querySelector(`[data-price-report-page="${direction}"]:enabled`)??result.querySelector('[data-price-report-page]:enabled'))?.focus();
 };
 $('[data-price-report-api]').onclick=onOpenApi;
 stop.onclick=()=>controller?.abort();
 refresh.onclick=async()=>{
  if(controller||disposed)return;
  const credentials=getCredentials();
  controller=new AbortController();
  const {signal}=controller,messages=[];
  refresh.disabled=true;
  stop.hidden=false;
  try{
   for(const {id,name} of markets){
    signal.throwIfAborted();
    status.textContent='Загружаю цены '+name+'…';
    const read=(operation,body)=>{
     signal.throwIfAborted();
     return request(id,operation,credentials,body,(url,options)=>fetch(url,{
      ...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))
     }));
    };
    try{
     const snapshot=await loadPrices(id,read);
     signal.throwIfAborted();
     if(account(id,credentials)!==account(id,getCredentials()))throw Error('Кабинет изменился. Обновите цены ещё раз.');
     if(!await saveMarketplacePriceSnapshot(database,snapshot,save))throw Error('Не удалось сохранить цены.');
     messages.push(`${name} · обновлено цен: ${snapshot.rows.length}.`);
    }catch(error){
     signal.throwIfAborted();
     messages.push(name+' · '+redact(error.message,credentials));
    }
   }
  }catch(error){
   if(signal.aborted)messages.push('Загрузка остановлена.');
   else messages.push(redact(error.message,credentials));
  }finally{
   controller=null;
   if(!disposed){
    status.textContent=messages.join(' ');
    refresh.disabled=false;
    stop.hidden=true;
    draw();
   }
  }
 };
 draw();
 return ()=>{disposed=true;controller?.abort();dialog?.remove();};
}
