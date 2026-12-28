import {autoAddField,autoAddStatus,blockOzonAutoActions} from './ozon-auto-actions.js?v=0.2.522';
import {stockPresence,presenceMatches} from './availability-filters.js?v=0.2.392';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';
import {mainPhoto,tableProductPhoto,bindTablePhotos} from './marketplace-metrics.js?v=0.2.392';
import {listFiles} from './attachments.js?v=0.2.392';
import {marketRequest,readAllWBCards,redact} from './marketplace-api.js?v=0.2.392';
import {readWBPrice,wbPriceValue,wbPriceBody} from './wb-prices.js?v=0.2.392';
import {readOzonPrice,ozonPriceBody,discountedPrice,wbBaseFromFinal} from './price-editor.js?v=0.2.392';
import {confirmAction} from './listing-fields.js?v=0.2.392';
import {renderFreshness,mountFreshness} from './data-freshness.js?v=0.2.392';
import {ozonSalePriceLimit} from './marketplace-delivery.js?v=0.2.392';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>v===null||v===undefined?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(v));
const number=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v);
export function calculatedWBPrice(base,discount){return Number.isSafeInteger(base)&&base>0&&Number.isInteger(discount)&&discount>=0&&discount<=99?discountedPrice(base,discount):null;}
function wbPricePreset(amount,discount){
 const base=wbBaseFromFinal(amount,discount);
 if(base===null)return amount;
 const total=calculatedWBPrice(base,discount);
 return total>=amount?total:calculatedWBPrice(base+1,discount);
}
function priceFields(market,values,disabled=false){
 const wb=market==='wb';
 const input=(key,label)=>`<label>${label}<input data-no-stepper data-price-field="${key}" type="number" min="0" step="${wb&&key!=='price'?'1':'0.01'}" value="${esc(values[key]??'')}" ${wb&&key==='base'?'readonly':''} ${disabled?'disabled':''}></label>`;
 return `<div class="price-row-fields">${input('price',wb?'Конечная цена, ₽':'Цена продажи, ₽')}
  ${wb?input('discount','Скидка, %')+input('base','Начальная, ₽ · автоматически'):
  input('base','Зачёркнутая, ₽ · 0 — нет')+input('minimum','Минимальная, ₽')}</div>`;
}
function readPriceFields(root,market){
 const get=key=>number(root.querySelector(`[data-price-field="${key}"]`).value);
 const price=get('price');
 if(market==='ozon')return {price,base:get('base'),minimum:get('minimum')};
 const discount=get('discount');
 return {price,discount,base:wbBaseFromFinal(price,discount)};
}
function matchesSubmission(row,submission){
 return !!submission&&['base','price','discount','minimum'].every(field=>row[field]===submission.expected[field]);
}
export function normalizePrice(market,item){
 if(market==='wb'){const base=wbPriceValue(item),sale=[...new Set((item.sizes||[]).map(s=>number(s.discountedPrice)))];return {sku:String(item.vendorCode||''),name:String(item.title||item.vendorCode||''),market,id:Number(item.nmID),currency:item.currencyIsoCode4217||'RUB',base,price:sale.length===1?sale[0]:(base===null||number(item.discount)===null?null:discountedPrice(base,number(item.discount))),discount:number(item.discount),minimum:null,raw:item};}
 const p=item.price||{};return {sku:String(item.offer_id||''),name:String(item.name||item.offer_id||''),market,id:String(item.product_id||''),currency:p.currency_code||'RUB',base:number(p.old_price),price:number(p.price),discount:null,minimum:number(p.min_price),raw:p};
}
export async function loadMarketplacePrices(market,request,{wait=ms=>new Promise(r=>setTimeout(r,ms)),offers,pricesOnly=false}={}){
 const rows=[],ids=new Set(),cursors=new Set();let cursor='';
 for(let page=0;page<1000;page++){
  if(page)await wait(650);
  const response=await request(market==='wb'?'pricesAll':'prices',market==='wb'?{offset:page*1000}:{filter:{visibility:'ALL',...(offers?{offer_id:offers}:{})},limit:1000,cursor}),data=market==='wb'?response.data:response.result||response,batch=market==='wb'?data?.listGoods:data?.items;
  if(!Array.isArray(batch))throw Error('Площадка не вернула список цен');
  for(const item of batch){const row=normalizePrice(market,item),id=market==='wb'?String(row.id):row.sku;if(!row.sku||!id||ids.has(id))throw Error('Не удалось сопоставить цены: повтор или отсутствие артикула');ids.add(id);rows.push(row);if(rows.length>100000)throw Error('Слишком много товаров для локальной таблицы цен');}
  if(market==='wb'){if(batch.length<1000)break;}else{const next=data.cursor;if(!next||!batch.length)break;if(cursors.has(next))throw Error('Ozon повторил страницу цен');cursors.add(next);cursor=next;}
  if(page===999)throw Error('Слишком много страниц цен');
 }
 if(pricesOnly)return {rows};
 // Names are optional: prices remain usable if access to card content is restricted.
 let warning='';try{if(market==='wb'){const cards=await readAllWBCards(request),byId=new Map(cards.map(c=>[Number(c.nmID),c]));for(const row of rows){const card=byId.get(row.id);row.name=card?.title||row.name;row.imageUrl=mainPhoto(card?.photos);}}else{for(let i=0;i<rows.length;i+=100){if(i)await wait(650);const response=await request('info',{offer_id:rows.slice(i,i+100).map(r=>r.sku),product_id:[],sku:[]});for(const item of response.items||response.result?.items||[]){const row=rows.find(r=>r.sku===item.offer_id);if(row){row.name=item.name||row.name;row.imageUrl=mainPhoto(item.primary_image)||mainPhoto(item.images);}}}}}catch{warning='Названия и фото не обновлены; цены загружены по артикулам.';}
 return {market,updatedAt:new Date().toISOString(),rows,warning};
}
export function samePrice(a,b){return a.market===b.market&&String(a.id)===String(b.id)&&a.sku===b.sku&&a.currency===b.currency&&['base','price','discount','minimum'].every(k=>a[k]===b[k])&&(a.market!=='wb'||a.raw.editableSizePrice===b.raw.editableSizePrice);}
export function priceChangeBody(row,values){
 if(row.currency!=='RUB')throw Error('Редактирование поддерживается только для цен в RUB');
 for(const value of Object.values(values))if(value===null||!Number.isFinite(value)||value<0||value>100000000)throw Error('Заполните цены корректными числами');
 if(row.market==='ozon'&&Object.values(values).some(v=>Math.abs(v*100-Math.round(v*100))>0.000001))throw Error('В цене Ozon допускается не больше двух знаков после запятой');
 return row.market==='wb'?wbPriceBody(row.raw,values.base,values.discount):ozonPriceBody({offer_id:row.sku,currency_code:row.currency},values.base,values.price,values.minimum);
}
export async function freshPrice(row,request){
 if(row.market==='wb'){const item=await readWBPrice(request,row.id);if(item.vendorCode&&item.vendorCode!==row.sku)throw Error('Артикул WB изменился. Обновите список цен.');return {...normalizePrice('wb',{...item,vendorCode:row.sku,title:row.name}),imageUrl:row.imageUrl||''};}
 return {...normalizePrice('ozon',{offer_id:row.sku,product_id:row.id,name:row.name,price:await readOzonPrice(request,row.sku)}),imageUrl:row.imageUrl||''};
}
export function expectedPrice(row,values){return {...row,base:values.base,price:row.market==='wb'?discountedPrice(values.base,values.discount):values.price,discount:row.market==='wb'?values.discount:null,minimum:row.market==='wb'?null:values.minimum};}
export async function submitPriceChange(row,values,{request,confirm,save=()=>{},isAlive=()=>true}){
 const body=priceChangeBody(row,values),latest=await freshPrice(row,request);if(!samePrice(row,latest))throw Error('Цена на площадке изменилась. Нажмите «Проверить / получить» и повторите изменение.');
 if(!isAlive())return false;
 const expected=expectedPrice(row,values);if(!await confirm('Артикул: '+row.sku+'\nПлощадка: '+(row.market==='wb'?'WB':'Ozon')+'\nЦена продажи: '+money(row.price)+' → '+money(expected.price)+' ₽\n'+(row.market==='wb'?'Начальная: '+values.base+' ₽ · скидка: '+values.discount+'%':'Зачёркнутая: '+values.base+' ₽ · минимальная: '+values.minimum+' ₽')))return false;
 if(!isAlive())return false;
 const previousSubmission=row.submission;row.submission={status:'sending',at:new Date().toISOString(),expected:{base:expected.base,price:expected.price,discount:expected.discount,minimum:expected.minimum}};
 var saveResult=save();if(saveResult===false||(saveResult?.then&&await saveResult===false)){if(previousSubmission)row.submission=previousSubmission;else delete row.submission;throw Error('Не удалось сохранить изменение. Цена не отправлена.');}
 try{const result=await request('setPrice',body);if(row.market==='ozon'){const entry=result.result?.find(r=>r.offer_id===row.sku);if(!entry||entry.errors?.length||!entry.updated){row.submission.status=entry?'rejected':'unknown';throw Error(entry?.errors?.map(e=>e.message||e.code).join('; ')||'Ozon не подтвердил изменение цены');}row.submission.status='accepted';}else{if(result.error===true){row.submission.status='rejected';throw Error(result.errorText||'WB отклонил изменение цены');}if(!result.data?.id){row.submission.status='unknown';throw Error('WB не вернул номер задачи. Проверьте цену перед повторной отправкой.');}row.submission.taskId=String(result.data.id);row.submission.status='accepted';}save();return true;}catch(error){if(row.submission.status==='sending')row.submission.status=error.status>=400&&error.status<500&&![408,429].includes(error.status)?'rejected':'unknown';save();throw error;}
}
export async function saveMarketplacePriceRow(database,row,save){
 const previous=database.priceSnapshots;
 const snapshot=previous?.find(item=>item.market===row.market);
 const next=snapshot?{...snapshot,rows:[...snapshot.rows]}:
  {market:row.market,updatedAt:new Date().toISOString(),complete:false,rows:[]};
 const index=next.rows.findIndex(item=>item.sku===row.sku);
 next.rows[index<0?next.rows.length:index]=row;
 const snapshots=(previous??[]).filter(item=>item!==snapshot).concat(next);
 database.priceSnapshots=snapshots;
 let saved=false;
 try{
  saved=await save()!==false;
  return saved;
 }finally{
  if(!saved&&database.priceSnapshots===snapshots)database.priceSnapshots=previous;
 }
}
export async function saveMarketplacePriceSnapshot(database,snapshot,save){
 const previous=database.priceSnapshots;
 const previousRows=new Map((previous?.find(item=>item.market===snapshot.market)?.rows??[]).map(row=>[row.sku,row]));
 for(const row of snapshot.rows){
  const old=previousRows.get(row.sku);
  if(!row.imageUrl&&old?.imageUrl)row.imageUrl=old.imageUrl;
  if(old?.submission&&String(old.id)===String(row.id)){
   row.submission={...old.submission};
   if(matchesSubmission(row,row.submission))row.submission.status='confirmed';
  }
 }
 const next=(previous??[]).filter(item=>item.market!==snapshot.market).concat(snapshot);
 database.priceSnapshots=next;
 let saved=false;
 try{
  saved=await save()!==false;
  return saved;
 }finally{
  if(!saved&&database.priceSnapshots===next)database.priceSnapshots=previous;
 }
}
export function openMarketplacePriceDialog({trigger,market,sku,plannedPrice,readPrice,request,save,
 getSavedRow,isCurrent,formatError=error=>error.message}){
 const doc=trigger.ownerDocument;
 if(doc.querySelector('.marketplace-price-dialog[open]'))return;
 const label=market==='wb'?'WB':'Ozon',wb=market==='wb';
 const dialog=doc.createElement('dialog');
 dialog.className='marketplace-price-dialog';
 dialog.setAttribute('aria-labelledby','marketplace-price-dialog-title');
 dialog.innerHTML=`<div class="modal-head"><h2 id="marketplace-price-dialog-title">Изменить цену ${label}</h2><button type="button" data-price-close>Закрыть</button></div>
  <p>${esc(sku)}</p>
  <p data-current-price hidden></p>
  <div data-price-fields hidden></div>
  <p class="price-row-status" role="status"></p>
  <div class="price-cell-buttons"><button type="button" data-price-send disabled>Отправить цену</button>
   <button type="button" data-price-check>Проверить / получить</button></div>`;
 const $=selector=>dialog.querySelector(selector);
 const fields=$('[data-price-fields]'),current=$('[data-current-price]'),status=$('[role="status"]');
 const send=$('[data-price-send]'),check=$('[data-price-check]'),close=$('[data-price-close]');
 let row,busy=false,editable=false;
 const isAlive=()=>dialog.open&&dialog.isConnected&&isCurrent();
 const busyState=value=>{
  busy=value;
  close.disabled=check.disabled=busy;
  send.disabled=busy||!editable;
  for(const field of fields.querySelectorAll('input'))field.disabled=busy;
 };
 function draw(usePlannedPrice){
  current.textContent='Цена на площадке '+money(row.price)+' '+(row.currency==='RUB'?'₽':row.currency);
  current.hidden=false;
  editable=row.currency==='RUB'&&(!wb||(!row.raw.editableSizePrice&&row.base!==null));
  fields.hidden=!editable;
  if(!editable){
   status.textContent=row.currency!=='RUB'?'Редактирование доступно для цен в рублях.':'У товара цены по размерам. Измените их в кабинете WB.';
   return;
  }
  const values={...row};
  if(usePlannedPrice&&plannedPrice>0&&plannedPrice<=100000000){
   values.price=wb?wbPricePreset(plannedPrice,row.discount):plannedPrice;
   if(wb)values.base=wbBaseFromFinal(values.price,row.discount);
  }
  fields.innerHTML=priceFields(market,values,busy)+(wb?'<p>После округления WB <output data-wb-calculated></output></p>':'');
  if(wb)fields.oninput=()=>{
   const values=readPriceFields(fields,market);
   fields.querySelector('[data-price-field="base"]').value=values.base??'';
   $('[data-wb-calculated]').textContent=money(calculatedWBPrice(values.base,values.discount))+' ₽';
  };
  fields.oninput?.();
 }
 async function run(sending){
  if(busy||!isAlive())return;
  busyState(true);
  status.textContent='Проверяю актуальную цену…';
  let sent=false;
  try{
   const initial=!row;
   if(sending){
    sent=await submitPriceChange(row,readPriceFields(fields,market),{
     request,isAlive,save:()=>save(row),confirm:message=>confirmAction(message,{
      title:'Подтвердите изменение цены '+label,accept:'Отправить цену',document:doc
     })
    });
    if(!sent){status.textContent='Изменение отменено.';return;}
    status.textContent='Цена отправлена. Проверяю применение…';
   }
   let latest=initial?await readPrice():await freshPrice(row,request);
   if(!isAlive())return;
   const saved=initial?getSavedRow?.():row;
   const submission=saved?.submission;
   if(sent&&!matchesSubmission(latest,submission)){
    await new Promise(resolve=>setTimeout(resolve,1000));
    if(!isAlive())return;
    latest=await freshPrice(row,request);
    if(!isAlive())return;
   }
   row={...latest,imageUrl:latest.imageUrl||saved?.imageUrl||''};
   if(submission&&String(saved.id)===String(row.id))row.submission={...submission};
   const applied=matchesSubmission(row,row.submission);
   if(applied)row.submission.status='confirmed';
   status.textContent=applied?'Применение цены подтверждено.':
    sent?'Цена отправлена. Площадка ещё не подтвердила применение.':
    row.submission&&row.submission.status!=='rejected'?'Цена получена. Применение отправленной цены пока не подтверждено.':'';
   draw(initial);
   if(!initial&&await save(row)===false)status.textContent+=' Не удалось сохранить полученную цену в приложении.';
  }catch(error){
   if(isAlive())status.textContent=(sent?'Цена отправлена. Не удалось проверить применение. ':'')+formatError(error);
  }finally{if(dialog.open)busyState(false);}
 }
 send.onclick=()=>run(true);
 check.onclick=()=>run(false);
 close.onclick=()=>dialog.close();
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
 doc.body.append(dialog);
 dialog.showModal();
 run(false);
 return dialog;
}

export function filterPriceArticles(database,{market='all',query='',groups=null,price='',stock=''}={}){
 const products=new Map((database.products||[]).map(p=>[p.sku,p])),skus=new Set(products.keys()),priceRows=new Map(),stockRows=new Map(),names=new Map(),snapshots=new Set((database.priceSnapshots||[]).filter(s=>s.complete!==false).map(s=>s.market)),markets=market==='all'?['wb','ozon']:[market],q=query.trim().toLocaleLowerCase('ru');
 for(const snapshot of database.priceSnapshots||[])for(const row of snapshot.rows){skus.add(row.sku);priceRows.set(row.market+':'+row.sku,row);names.set(row.sku,(names.get(row.sku)||'')+' '+(row.name||''));}
 for(const snapshot of database.stockSnapshots||[])for(const row of snapshot.rows){skus.add(row.sku);const key=snapshot.source.split('-')[0]+':'+row.sku;if(!stockRows.has(key))stockRows.set(key,[]);stockRows.get(key).push(row);}
 return [...skus].filter(Boolean).filter(sku=>{const product=products.get(sku);if(groups&&!groups.has(product?.productGroup||'__ungrouped__'))return false;if(![sku,product?.name,product?.productGroup,names.get(sku)].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(q))return false;return markets.some(m=>{const row=priceRows.get(m+':'+sku),effective=row?.market==='wb'?(calculatedWBPrice(row.base,row.discount)??row.price):row?.price,hasPrice=row||snapshots.has(m)?Number.isFinite(effective)&&effective>0:null,hasStock=stockPresence(stockRows.get(m+':'+sku)||[]);return presenceMatches(hasPrice,price)&&presenceMatches(hasStock,stock);});}).sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
}
export const roiDrrPercent=15;
export const roiDrrLabel=`ROI 80% + ДРР ${roiDrrPercent}%`;
const costPriceKinds=[
 ['breakEven','Без убытка'],['minimumWorking','Минимальная'],['suggested','Предлагаемая'],['roiWithReserve',roiDrrLabel]
];

function costPriceMarkup(prices,market,scheme,{disabled,editable,missing,values}){
 if(!prices)return `<small>${missing}</small>`;
 const buttons=costPriceKinds.map(([kind,label])=>{
  const capped=(kind==='minimumWorking'||kind==='suggested')&&prices[kind]===null&&prices.atLimit;
  const amount=capped?ozonSalePriceLimit:prices[kind];
  const canUse=editable&&Number.isFinite(amount)&&amount>0&&amount<=100000000;
  const display=Number.isFinite(amount)?(prices.partial&&!capped?'≈ ':'')+money(amount)+' ₽':'Недостижима';
  const accessibleLabel=label+' · '+display+' · '+(market==='wb'?'WB':'Ozon '+scheme)+(capped?' · лимит расчёта':'');
  const attributes=`type="button" data-price-preset="${canUse?amount:''}" ${disabled||!canUse?'disabled':''}`;
  const summary=`<span>${label}</span><b>${display}</b>`;
  if(market==='wb')return `<button ${attributes} aria-label="${esc(accessibleLabel)}">${summary}</button>`;
  return `<div class="price-cost-choice">
   <div class="price-cost-choice-summary">${summary}</div>
   <div class="price-cost-choice-actions">
    <button ${attributes} aria-pressed="${Boolean(canUse&&amount===values?.price)}" aria-label="${esc(accessibleLabel+' · в цену продажи')}">В продажу</button>
    <button ${attributes} data-price-preset-field="minimum" aria-pressed="${Boolean(canUse&&amount===values?.minimum)}" aria-label="${esc(accessibleLabel+' · в минимальную цену')}">В минимум</button>
   </div>
  </div>`;
 }).join('');
 const notes=[
  prices.partial?'Расчёт по неполным данным.':'',
  prices.atLimit?(prices.atLimit.amount<0?`При лимите расчёта ${ozonSalePriceLimit} ₽ расчёт показывает убыток.`:`Часть целей недостижима при лимите расчёта ${ozonSalePriceLimit} ₽.`):'',
  !editable?missing:''
 ].filter(Boolean).join(' ');
 return `<div class="price-cost-buttons">${buttons}</div>${notes?`<small>${notes}</small>`:''}`;
}

function fitPriceWorkspace(root){
 const workspace=root.closest('main[data-workspace="prices"]');
 if(!workspace)return ()=>{};
 const view=root.ownerDocument.defaultView;
 const viewport=view.visualViewport;
 const update=()=>{
  const zoom=parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).zoom)||1;
  workspace.style.setProperty('--prices-viewport-height',`${(viewport?.height||view.innerHeight)/zoom}px`);
 };
 view.addEventListener('resize',update);
 view.addEventListener('workshop:zoom',update);
 viewport?.addEventListener('resize',update);
 update();
 return ()=>{
  view.removeEventListener('resize',update);
  view.removeEventListener('workshop:zoom',update);
  viewport?.removeEventListener('resize',update);
  workspace.style.removeProperty('--prices-viewport-height');
 };
}

export function mountMarketplacePrices({root,database,save,getCredentials,getCostPrices,onOpenApi,request:overrideRequest,confirm:overrideConfirm}){
 database.priceSnapshots??=[];let busy=false,page=0,disposed=false,selectedGroups=null,groupDialog=null;const edits=new Map(),$=s=>root.querySelector(s),doc=root.ownerDocument;
 const request=(market)=>(op,body)=>(overrideRequest?overrideRequest(market,op,body):marketRequest(market,op,getCredentials(),body));
 root.innerHTML=`<div class="prices-layout">
  <aside class="table-filter-rail panel"><h2>Цены WB / Ozon</h2>
   <p>Цены продавца. Скидки и акции площадки могут менять цену для покупателя.</p>
   <span class="price-filter-label">Площадка</span>
   <select id="prices-market" hidden aria-label="Площадка"><option value="all">WB и Ozon</option><option value="wb">Wildberries</option><option value="ozon">Ozon</option></select>
   <div class="price-market-switch" role="group" aria-label="Площадка">${[['all','Все'],['wb','WB'],['ozon','Ozon']].map(([id,label])=>`<button type="button" data-prices-market="${id}" aria-pressed="${id==='all'}">${label}</button>`).join('')}</div>
   <button type="button" id="prices-groups" class="prices-groups-button" aria-haspopup="dialog"><span>Группы товаров</span><b data-price-group-count>Все</b><span aria-hidden="true">⌄</span></button>
   <div id="prices-group-tags"></div>
   <label>Цены<select id="prices-price-presence"><option value="">Все</option><option value="yes">Есть цены</option><option value="no">Нет цен</option><option value="unknown">Нет данных</option></select></label>
   <label>Остатки<select id="prices-stock-presence"><option value="">Все</option><option value="yes">Есть остатки</option><option value="no">Нет остатков</option><option value="unknown">Нет данных</option></select></label>
   <small class="prices-filter-hint">Цены и остатки проверяются на одной площадке. Остатки — из сохранённых данных.</small>
   <label>Поиск<input type="search" id="prices-query" placeholder="Артикул или название"></label>
   <button type="button" id="prices-filter-reset" class="prices-filter-reset">Сбросить фильтры</button><button id="prices-refresh">Обновить цены</button><button id="prices-keys">API и доступы</button>
   <section id="ozon-auto-actions" class="ozon-auto-actions">
    <strong>Автоакции Ozon</strong>
    <small>Для всего каталога, независимо от фильтров.</small>
    <button type="button" id="ozon-block-all">Заблокировать для всех товаров</button>
    <div class="ozon-block-result" role="status"></div>
   </section>
   <div id="prices-freshness"></div><p id="prices-status" role="status"></p>
   <small>Для публикации нажмите «Отправить цену» у нужной площадки.</small>
   <small>WB: доступ «Цены и скидки» с записью. Ozon: Product с записью.</small>
  </aside>
  <div class="table-results">
   <div class="prices-table-scroll" role="region" aria-label="Таблица цен" tabindex="0"><table class="prices-table"><thead><tr><th>Артикул / товар</th><th>Wildberries</th><th>Ozon</th></tr></thead><tbody id="prices-rows"></tbody></table></div>
   <div class="table-pagination"><button id="prices-prev">Назад</button><span id="prices-page"></span><button id="prices-next">Далее</button></div>
  </div>
 </div>`;
 const key=row=>row.market+':'+row.sku,allRows=()=>database.priceSnapshots.flatMap(s=>s.rows);
 function submissionStatus(row){
  const submission=row.submission;
  if(!submission)return '';
  if(submission.status==='confirmed')return 'Применение подтверждено';
  if(submission.status==='rejected')return 'Площадка отклонила изменение';
  return 'Отправка '+new Date(submission.at).toLocaleString('ru-RU')+' · применение ещё не подтверждено';
 }
 const quoteMarkup=({row,market,prices,fboPrices,missing},values)=>{
  const options={disabled:busy,editable:row?.currency==='RUB',missing:row&&row.currency!=='RUB'?'Подстановка доступна для цен в рублях.':missing,values};
  return `<div class="price-cost-targets"><strong>Расчёт из «Себестоимости» · FBS</strong>
   ${costPriceMarkup(prices,market,'FBS',options)}
   ${fboPrices?`<details><summary>Расчёт из «Себестоимости» · FBO</summary>${costPriceMarkup(fboPrices,market,'FBO',options)}</details>`:''}
   <small data-price-preset-status role="status"></small>
  </div>`;
 };
 const statusLabel=value=>value===false?'Заблокированы':value===true?'Разрешены':'Статус неизвестен';
 const actionLabel=value=>value===false?'Проверить блокировку':'Заблокировать автоакции';
 function autoActionMarkup(row){
  const status=autoAddStatus(row);
  return `<div class="ozon-auto-actions">
   <strong>Автоакции Ozon <span data-allowed="${status}">${statusLabel(status)}</span></strong>
   <div class="price-cell-buttons"><button type="button" data-ozon-block ${busy?'disabled':''}>${actionLabel(status)}</button></div>
   <div class="ozon-block-result" role="status"></div>
  </div>`;
 }
 function priceCellMarkup(entry){
  const {row}=entry;
  const draft=edits.get(key(row)),values=draft||row;
  const wb=row.market==='wb',currency=esc(row.currency==='RUB'?'₽':row.currency);
  const total=calculatedWBPrice(values.base,values.discount);
  const sale=wb&&!draft&&!(values.price>0)?total:values.price;
  return `<div class="price-cell">
   ${wb?`<div class="price-calculated"><small>Фактический итог после округления WB</small><output class="price-current" data-wb-calculated aria-live="polite">${money(total)} ${currency}</output><small>На площадке при загрузке: ${money(row.price)} ${currency}</small></div>`:`<strong class="price-current">${money(row.price)} ${currency}</strong>`}
   ${priceFields(row.market,{...values,price:sale},busy)}
   ${quoteMarkup(entry,values)}
   <div class="price-cell-actions">
    <small class="price-row-status" role="status">${submissionStatus(row)}</small>
    <div class="price-cell-buttons">
     <button type="button" data-price-send ${busy?'disabled':''}>Отправить цену</button>
     <button type="button" data-price-check ${busy?'disabled':''}>Проверить / получить</button>
    </div>
   </div>
   ${wb?'':autoActionMarkup(row)}
  </div>`;
 }
 let rendered=[];const photoUrls=new Map();
 async function loadLocalPhotos(){
  for(const holder of root.querySelectorAll('[data-price-photo-sku]')){if(disposed)return;const product=database.products.find(p=>p.sku===holder.dataset.pricePhotoSku);if(!database.id||!product)continue;try{const file=(await listFiles(database.id+':'+product.id)).filter(f=>f.category==='product-image').sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];if(!file||disposed||!holder.isConnected)continue;const url=URL.createObjectURL(file.blob);photoUrls.set(holder,url);let img=holder.querySelector('img');if(!img){img=doc.createElement('img');img.className='table-product-photo';img.alt='Изображение '+holder.dataset.pricePhotoSku;holder.querySelector('.table-product-image').append(img);}img.src=url;img.hidden=false;img.onerror=()=>{img.hidden=true;};}catch{}}
  for(const [holder,url] of photoUrls)if(!holder.isConnected){URL.revokeObjectURL(url);photoUrls.delete(holder);}
 }

 function draw(){
  if(!root.isConnected)return;
  const market=$('#prices-market').value,markets=market==='all'?['wb','ozon']:[market];
  $('#ozon-auto-actions').hidden=market==='wb';
  const rows=new Map(allRows().map(row=>[key(row),row]));
  const skus=filterPriceArticles(database,{market,query:$('#prices-query').value,groups:selectedGroups,price:$('#prices-price-presence').value,stock:$('#prices-stock-presence').value});
  const pages=Math.max(1,Math.ceil(skus.length/30));
  page=Math.min(page,pages-1);
  rendered=[];
  $('.prices-table').dataset.market=market;
  $('.prices-table thead tr').innerHTML='<th>Артикул / товар</th>'+markets.map(m=>'<th>'+(m==='wb'?'Wildberries':'Ozon')+'</th>').join('');
  for(const button of root.querySelectorAll('[data-prices-market]'))button.setAttribute('aria-pressed',String(button.dataset.pricesMarket===market));
  $('[data-price-group-count]').textContent=selectedGroups===null?'Все':selectedGroups.size;
  $('#prices-group-tags').innerHTML=selectedGroups?[...selectedGroups].map(name=>'<span>'+esc(name==='__ungrouped__'?'Без группы':name)+'</span>').join(''):'';
  $('#prices-rows').innerHTML=skus.slice(page*30,page*30+30).map(sku=>{
   const pair=markets.map(m=>rows.get(m+':'+sku));
   const matches=database.products.filter(product=>product.sku?.trim()===sku.trim());
   const [product]=matches;
   const quotes=matches.length===1?getCostPrices?.(product):null;
   const missing=matches.length>1?'Несколько товаров с этим артикулом в «Себестоимости».':
    product?'Проверьте настройки расчёта FBS в «Себестоимости».':'Артикул не найден в «Себестоимости».';
   const name=product?.name||pair.find(Boolean)?.name;
   const photoRow=pair.find(r=>r?.imageUrl)||pair.find(Boolean);
   const cells=pair.map((row,index)=>{
    const market=markets[index],prices=quotes?.[market],fboPrices=market==='ozon'?quotes?.ozonFbo:null;
    const entry={row,market,prices,fboPrices,missing};
    if(!row)return `<td class="price-absent">Нет карточки в загруженных ценах${prices||fboPrices?quoteMarkup(entry):''}</td>`;
    const rowIndex=rendered.length;
    rendered.push(entry);
    return `<td data-price-index="${rowIndex}">${priceCellMarkup(entry)}</td>`;
   }).join('');
   return `<tr><th scope="row"><div class="price-product">
    <span class="table-product-copy"><span class="sku-with-copy"><strong>${esc(sku).replaceAll('_','_<wbr>')}</strong>${skuCopyButton(sku)}</span><small>${esc(name||'')}</small></span>
    <span data-price-photo-sku="${esc(sku)}">${tableProductPhoto({sku,imageUrl:photoRow?.imageUrl},product,photoRow?.market||'wb')}</span>
   </div></th>${cells}</tr>`;
  }).join('')||'<tr><td colspan="'+(markets.length+1)+'">Нет товаров для выбранных фильтров. Измените фильтры или обновите цены.</td></tr>';
  $('#prices-page').textContent=skus.length+' артикулов · '+(page+1)+' / '+pages;
  $('#prices-prev').hidden=$('#prices-next').hidden=pages===1;
  $('#prices-prev').disabled=page===0;
  $('#prices-next').disabled=page===pages-1;
  $('#prices-freshness').innerHTML=database.priceSnapshots.map(s=>'<strong>'+(s.market==='wb'?'WB':'Ozon')+'</strong>'+
   (s.complete===false?'<small>Цены отдельных карточек</small>':renderFreshness(s.updatedAt))).join('');
  bindTablePhotos(root,database);
  loadLocalPhotos();
  mountFreshness(root);
 }
 function openGroups(){const universe=filterPriceArticles(database),grouped=new Map();for(const sku of universe){const p=database.products.find(p=>p.sku===sku),name=p?.productGroup||'__ungrouped__';if(!grouped.has(name))grouped.set(name,[]);grouped.get(name).push(sku);}const names=[...grouped.keys()].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})),chosen=new Set(selectedGroups===null?names:selectedGroups),dialog=doc.createElement('dialog');groupDialog=dialog;dialog.className='price-groups-dialog';dialog.setAttribute('aria-labelledby','price-groups-title');dialog.innerHTML='<header><div><small>ФИЛЬТР ТОВАРОВ</small><h2 id="price-groups-title">Выберите группы</h2></div><button type="button" data-price-groups-close aria-label="Закрыть выбор групп">×</button></header><input type="search" data-price-groups-search placeholder="Название группы или артикул" aria-label="Поиск групп"><div class="price-group-tools"><strong data-price-groups-count></strong><span><button type="button" data-price-groups-all>Выбрать все</button><button type="button" data-price-groups-none>Снять все</button></span></div><div class="price-group-options"></div><footer><button type="button" data-price-groups-apply>Показать товары</button><button type="button" data-price-groups-close>Отмена</button></footer>';
 const drawGroups=()=>{const query=dialog.querySelector('[data-price-groups-search]').value.trim().toLocaleLowerCase('ru');dialog.querySelector('[data-price-groups-count]').textContent='Выбрано '+chosen.size+' из '+names.length;dialog.querySelector('.price-group-options').innerHTML=names.filter(name=>[name,...grouped.get(name)].join(' ').toLocaleLowerCase('ru').includes(query)).map(name=>`<label class="price-group-option"><input type="checkbox" data-price-group="${esc(name)}" ${chosen.has(name)?'checked':''}><span><strong>${esc(name==='__ungrouped__'?'Без группы':name)}</strong><small>Артикулов: ${grouped.get(name).length}</small></span></label>`).join('')||'<p>Группы не найдены</p>';};doc.body.append(dialog);drawGroups();dialog.querySelector('[data-price-groups-search]').oninput=drawGroups;dialog.querySelector('.price-group-options').onchange=event=>{const input=event.target;if(!input.matches('[data-price-group]'))return;if(input.checked)chosen.add(input.dataset.priceGroup);else chosen.delete(input.dataset.priceGroup);dialog.querySelector('[data-price-groups-count]').textContent='Выбрано '+chosen.size+' из '+names.length;};dialog.querySelector('[data-price-groups-all]').onclick=()=>{names.forEach(name=>chosen.add(name));drawGroups();};dialog.querySelector('[data-price-groups-none]').onclick=()=>{chosen.clear();drawGroups();};dialog.querySelector('[data-price-groups-apply]').onclick=()=>{selectedGroups=chosen.size===names.length?null:new Set(chosen);page=0;draw();dialog.close();};dialog.querySelectorAll('[data-price-groups-close]').forEach(button=>button.onclick=()=>dialog.close());dialog.addEventListener('close',()=>{groupDialog=null;dialog.remove();$('#prices-groups')?.focus({preventScroll:true});},{once:true});dialog.showModal();}
 const readValues=(cell,row)=>readPriceFields(cell,row.market);
 function updateDraft(cell,row){
  const values=readValues(cell,row);
  edits.set(key(row),values);
  if(row.market==='wb'){
   cell.querySelector('[data-price-field="base"]').value=values.base??'';
   cell.querySelector('[data-wb-calculated]').textContent=money(calculatedWBPrice(values.base,values.discount))+' '+(row.currency==='RUB'?'₽':row.currency);
  }else{
   for(const button of cell.querySelectorAll('[data-price-preset]')){
    const amount=number(button.dataset.pricePreset);
    const field=button.dataset.pricePresetField||'price';
    button.setAttribute('aria-pressed',String(amount!==null&&amount===values[field]));
   }
  }
  return values;
 }
 function applyPreset(cell,row,amount,destination){
  const field=cell.querySelector(`[data-price-field="${destination}"]`);
  if(row.market==='wb')amount=wbPricePreset(amount,number(cell.querySelector('[data-price-field="discount"]').value));
  field.value=String(amount);
  const values=updateDraft(cell,row);
  const status=cell.querySelector('[data-price-preset-status]');
  if(row.market==='wb'){
   status.textContent=`Подставлено ${money(amount)} ₽.`;
   return;
  }
  const label=destination==='minimum'?'Минимальная цена':'Цена продажи';
  const warnings=[
   values.price===null?'Укажите цену продажи.':'',
   values.price!==null&&values.base>0&&values.base<=values.price?'Зачёркнутая цена должна быть выше цены продажи.':'',
   values.price!==null&&values.minimum>values.price?'Минимальная цена должна быть не выше цены продажи.':''
  ].filter(Boolean);
  status.textContent=[`${label} — ${money(amount)} ₽.`,...warnings].join(' ');
 }
 $('#prices-rows').oninput=event=>{
  const cell=event.target.closest('[data-price-index]');
  if(!cell)return;
  updateDraft(cell,rendered[Number(cell.dataset.priceIndex)].row);
  const status=cell.querySelector('[data-price-preset-status]');
  if(status)status.textContent='';
 };
 async function blockAutoActions(button,target){
  if(busy||button.disabled)return;
  const container=button.closest('.ozon-auto-actions');
  const status=container.querySelector('.ozon-block-result');
  const controls=root.querySelectorAll('button:enabled,input:enabled,select:enabled');
  const credentials=getCredentials();
  const alive=()=>!disposed&&container.isConnected;
  const call=(operation,body)=>{
   if(!alive()||getCredentials().ozonClient!==credentials.ozonClient||getCredentials().ozonKey!==credentials.ozonKey)
    throw Error('Профиль Ozon изменился. Обновите цены.');
   return overrideRequest?overrideRequest('ozon',operation,body):marketRequest('ozon',operation,credentials,body);
  };
  const observations=new Map();
  const progress=text=>{if(alive())status.textContent=text;};
  busy=true;
  controls.forEach(control=>control.disabled=true);
  progress(target?'Проверяю карточку Ozon…':'Проверяю весь каталог Ozon…');
  try{
   const result=await blockOzonAutoActions({
    target,request:call,alive,progress,wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
    read:async offers=>(await loadMarketplacePrices('ozon',call,{offers,pricesOnly:true})).rows,
    confirm:overrideConfirm||(message=>confirmAction(message,{
     document:doc,title:target?'Заблокировать автоакции Ozon?':'Заблокировать автоакции для всего каталога Ozon?',
     accept:target?'Заблокировать':'Заблокировать для всех'
    })),
    observed:(row,value=autoAddStatus(row))=>observations.set(row.sku,{id:row.id,value})
   });
   if(!alive())return;
   progress(redact(result||'',credentials));
   let changed=false;
   for(const row of database.priceSnapshots.find(s=>s.market==='ozon')?.rows||[]){
    const observation=observations.get(row.sku);
    if(!observation||row.id&&row.id!==observation.id||autoAddStatus(row)===observation.value)continue;
    row.raw={...row.raw,[autoAddField]:observation.value};
    changed=true;
   }
   if(changed){
    for(const [index,{row}] of rendered.entries()){
     if(row.market!=='ozon'||!observations.has(row.sku))continue;
     const block=root.querySelector(`[data-price-index="${index}"] .ozon-auto-actions`);
     const allowed=autoAddStatus(row);
     const label=block.querySelector('[data-allowed]');
     label.dataset.allowed=String(allowed);
     label.textContent=statusLabel(allowed);
     block.querySelector('button').textContent=actionLabel(allowed);
     if(block!==container)block.querySelector('.ozon-block-result').textContent='';
    }
    try{if(await save()===false)throw Error();}catch{status.textContent+=' Не удалось сохранить статус на устройстве. Обновите цены.';}
   }
  }catch(error){progress(redact(error.message,credentials));}
  finally{
   busy=false;
   controls.forEach(control=>control.disabled=false);
   if(alive())button.focus({preventScroll:true});
  }
 }
 $('#ozon-block-all').onclick=event=>blockAutoActions(event.currentTarget);
 $('#prices-rows').onclick=async event=>{
  const cell=event.target.closest('[data-price-index]');
  if(!cell||busy)return;
  const entry=rendered[Number(cell.dataset.priceIndex)],{row}=entry;
  const block=event.target.closest('[data-ozon-block]');
  if(block&&row.market==='ozon')return blockAutoActions(block,row);
  const preset=event.target.closest('[data-price-preset]');
  if(preset){
   if(!preset.disabled)applyPreset(cell,row,Number(preset.dataset.pricePreset),preset.dataset.pricePresetField||'price');
   return;
  }
  const button=event.target.closest('[data-price-send],[data-price-check]');
  if(!button||button.disabled)return;
  const sending=button.hasAttribute('data-price-send');
  const restoreFocus=doc.activeElement===button;
  const status=cell.querySelector('.price-row-status');
  const controls=root.querySelectorAll('button:enabled,input:enabled,select:enabled');
  const isAlive=()=>!disposed&&cell.isConnected;
  const priceRequest=request(row.market);
  let message,received=false,sent=false;
  busy=true;
  controls.forEach(control=>control.disabled=true);
  status.textContent='Проверяю актуальную цену…';
  try{
   if(sending){
    const values=readValues(cell,row);
    sent=await submitPriceChange(row,values,{request:priceRequest,save,isAlive,confirm:overrideConfirm||((text)=>confirmAction(text,{title:'Изменить цену?',accept:'Отправить цену',document:doc}))});
    if(!sent||!isAlive())return;
    status.textContent='Цена отправлена. Проверяю применение…';
   }
   const submission=row.submission;
   let latest=await freshPrice(row,priceRequest);
   if(sent&&!matchesSubmission(latest,submission)){
    status.textContent='Цена отправлена. Проверю повторно через секунду…';
    await new Promise(resolve=>setTimeout(resolve,1000));
    if(!isAlive())return;
    latest=await freshPrice(row,priceRequest);
   }
   const applied=matchesSubmission(latest,submission);
   if(applied)submission.status='confirmed';
   received=!sent||applied||!samePrice(row,latest);
   Object.assign(row,latest);
   if(!sent||applied)edits.delete(key(row));
   save();
   if(applied)message='Применение подтверждено';
   else if(sent)message='Цена отправлена. Площадка ещё не подтвердила применение. Позже нажмите «Проверить / получить».';
   else if(submission)message='Цена получена. Применение отправленной цены пока не подтверждено.';
   else message='Цена получена.';
  }catch(error){
   const detail=redact(error.message,getCredentials());
   message=sent?`Цена отправлена. Проверка не удалась. ${detail}`:detail;
  }finally{
   busy=false;
   controls.forEach(control=>control.disabled=false);
   if(!disposed&&cell.isConnected){
    if(received)cell.innerHTML=priceCellMarkup(entry);
    cell.querySelector('.price-row-status').textContent=message??submissionStatus(row);
    if(restoreFocus&&doc.activeElement===doc.body){
     const actionSelector=sending?'[data-price-send]':'[data-price-check]';
     (received?cell.querySelector(actionSelector):button).focus({preventScroll:true});
    }
   }
  }
 };
 $('#prices-refresh').onclick=async()=>{if(busy)return;if(edits.size&&!await (overrideConfirm||((text)=>confirmAction(text,{document:doc})) )('Обновить цены с площадок? Несохранённые значения в таблице будут заменены.'))return;busy=true;root.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);const messages=[];try{for(const market of $('#prices-market').value==='all'?['wb','ozon']:[$('#prices-market').value]){try{$('#prices-status').textContent='Загружаю все цены '+(market==='wb'?'WB':'Ozon')+'…';const previous=database.priceSnapshots.find(item=>item.market===market);
    const keys=getCredentials(),view={notBefore:Date.parse(previous?.updatedAt)};
    const direct=overrideRequest||previous?.rows.some(row=>row.submission&&row.submission.status!=='confirmed');
    const read=direct?request(market):(op,body)=>marketRequest(market,op,keys,body,fetch,{view});
    const snapshot=await loadMarketplacePrices(market,read);
    if(!overrideRequest&&['wbToken','ozonKey','ozonClient'].some(k=>keys[k]!==getCredentials()[k]))throw Error('Кабинет изменился.');
    if(view.at){snapshot.updatedAt=new Date(view.at).toISOString();snapshot.warning='Firebase · '+new Date(view.at).toLocaleString('ru-RU')+' '+snapshot.warning;}
    if(!root.isConnected)return;if(!await saveMarketplacePriceSnapshot(database,snapshot,save))throw Error('Не удалось сохранить загруженные цены');for(const k of edits.keys())if(k.startsWith(market+':'))edits.delete(k);messages.push((market==='wb'?'WB':'Ozon')+': '+snapshot.rows.length+' товаров. '+snapshot.warning);}catch(error){messages.push((market==='wb'?'WB':'Ozon')+': '+redact(error.message,getCredentials())+'. Предыдущие цены сохранены.');}}}finally{busy=false;root.querySelectorAll('button,input,select').forEach(el=>el.disabled=false);$('#prices-status').textContent=messages.join('\n');draw();}};
 const showPage=index=>{page=index;draw();$('.prices-table-scroll').scrollTop=0;};
 for(const button of root.querySelectorAll('[data-prices-market]'))button.onclick=()=>{
  $('#prices-market').value=button.dataset.pricesMarket;
  showPage(0);
 };
 $('#prices-filter-reset').onclick=()=>{
  selectedGroups=null;
  $('#prices-market').value='all';
  for(const id of ['prices-query','prices-price-presence','prices-stock-presence'])$('#'+id).value='';
  showPage(0);
 };
 for(const id of ['prices-query','prices-market','prices-price-presence','prices-stock-presence'])$('#'+id).oninput=()=>showPage(0);
 $('#prices-prev').onclick=()=>showPage(page-1);
 $('#prices-next').onclick=()=>showPage(page+1);
 $('#prices-keys').onclick=onOpenApi;
 $('#prices-groups').onclick=openGroups;
 draw();
 const disposeViewport=fitPriceWorkspace(root);
 return ()=>{
  disposed=true;
  disposeViewport();
  groupDialog?.close();
  for(const url of photoUrls.values())URL.revokeObjectURL(url);
  photoUrls.clear();
 };
}
