import {cardClassificationCodes} from './catalogue-status.js?v=0.2.430';
import {marketRequest,readAllWBCards,redact} from './marketplace-api.js?v=0.2.392';
import {normalizeCategories,categoryOf} from './listing-fields.js?v=0.2.392';
function openCatalogDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open('workshop-category-catalogs-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('catalogs',{keyPath:'market'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
async function catalogTransaction(mode,action){const db=await openCatalogDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('catalogs',mode),request=action(tx.objectStore('catalogs'));let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Сохранение справочника отменено'));});}finally{db.close();}}
export const readCatalog=market=>catalogTransaction('readonly',store=>store.get(market));
export const writeCatalog=catalog=>catalogTransaction('readwrite',store=>store.put(catalog));
const normalize=s=>String(s).toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
export function searchCatalog(rows,query){const words=normalize(query).split(' ').filter(Boolean);return rows.filter(row=>{const label=normalize(row.label);return words.every(word=>label.includes(word));});}
export async function fetchCatalog(market,request,progress=()=>{},pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 const rows=[],seen=new Set();
 if(market==='wb'){
  let offset=0;
  for(;;){const result=await request('categories',{offset});if(!Array.isArray(result.data))throw Error('Не удалось прочитать справочник WB');const batch=normalizeCategories('wb',result);let added=0;for(const row of batch){const key=String(row.id);if(!seen.has(key)){seen.add(key);rows.push(row);added++;}}progress(rows.length);
   if(result.data.length<1000)break;if(!added)throw Error('WB вернул повторную страницу. Старый справочник сохранён, попробуйте обновить позже');offset+=result.data.length;await pause(650);
  }
 }else if(market==='ozon'){const result=await request('categories',{language:'DEFAULT'});if(!Array.isArray(result.result))throw Error('Не удалось прочитать справочник Ozon');for(const row of normalizeCategories('ozon',result)){const key=row.id+':'+row.typeId;if(!seen.has(key)){seen.add(key);rows.push(row);}}progress(rows.length);}
 else throw Error('Неизвестная площадка');
 return {market,rows,updatedAt:new Date().toISOString(),complete:true};
}

const pendingDownloads=new Map();
export async function downloadCatalog(market,credentials,progress){
 const pending=pendingDownloads.get(market);
 if(pending)return pending;
 const completed=fetchCatalog(market,(operation,body)=>marketRequest(market,operation,credentials,body),progress)
  .then(async catalog=>{
   if(!catalog.rows.length)throw Error('Площадка вернула пустой справочник.');
   await writeCatalog(catalog);
   return catalog;
  });
 pendingDownloads.set(market,completed);
 try{return await completed;}
 finally{pendingDownloads.delete(market);}
}

const html=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const measurementFields=[['depth','Длина'],['width','Ширина (глубина)'],['height','Высота']];
export function productDetailsMarkup(product){
 const measurements=product.measurements||{};
 return `<fieldset class="packaging-group product-measurements"><legend>Размеры и вес</legend><p class="group-hint">Размеры — в миллиметрах, вес — в граммах. Пустое поле означает, что значение ещё не задано.</p><div class="product-details-columns">${[['product','Товар'],['packaged','Товар в упаковке']].map(([part,title])=>`<section${part==='packaged'?' class="packaged-product-measurements"':''}><h3>${title}</h3><div class="measurement-grid">${measurementFields.map(([key,label])=>`<label><span>${label}, мм</span><input type="number" min="0" step="any" data-no-stepper data-measurement="${part}.${key}" value="${html(measurements[part]?.[key])}" placeholder="Не задано"></label>`).join('')}</div><label><span>${part==='product'?'Вес товара':'Вес товара в упаковке'}, г</span><input type="number" min="0" step="any" data-no-stepper data-measurement="${part==='product'?'productWeight':'packagingWeight'}" value="${html(measurements[part==='product'?'productWeight':'packagingWeight'])}" placeholder="Не задано"></label><button type="button" class="product-category-copy" data-measurement-copy="${part}">Взять размеры из другого товара</button><small data-measurement-copy-status="${part}" role="status"></small></section>`).join('')}</div></fieldset><fieldset class="packaging-group"><legend>Категории товаров на маркетплейсах</legend><p class="group-hint">Выберите из загруженных справочников. Выбор сохраняется у товара для дальнейшего оформления карточки.</p><div class="product-details-columns" data-product-categories></div><button type="button" class="product-category-copy" data-category-copy>Взять категории из другого товара</button><p class="group-hint" data-category-copy-status role="status"></p></fieldset><fieldset class="packaging-group"><legend>Коды товаров на маркетплейсах</legend><p class="group-hint">ТН ВЭД и ОКПД 2 хранятся отдельно для каждой площадки. Заполняются при обновлении карточек.</p><div class="product-details-columns">${['wb','ozon'].map(market=>`<section><h3>${market==='wb'?'Wildberries':'Ozon'}</h3>${[['tnved','Код ТН ВЭД'],['okpd2','ОКПД 2']].map(([key,label])=>`<label>${label}<input type="text" data-marketplace-code="${market}.${key}" value="${html(codesFromProduct(product)[market]?.[key])}" placeholder="Не задано"></label>`).join('')}</section>`).join('')}</div><button type="button" class="product-category-copy" data-codes-copy>Взять коды из другого товара</button><p class="group-hint" data-codes-copy-status role="status"></p></fieldset>`;
}
export function savedProductCategory(product,market){try{const draft=product.listingDrafts?.[market];if(!draft)return null;const category=categoryOf(market,draft);return category.id?{...category,label:category.label||'Категория '+category.id}:null;}catch{return null;}}
export async function pullProductCategory(product,market,{products=[product],credentials={},request=marketRequest}={}){const sku=String(product.sku||'').trim();const candidates=[product,...products.filter(p=>p!==product&&sku&&String(p.sku||'').trim()===sku)];for(const source of candidates){const category=savedProductCategory(source,market);if(category)return category;}if(!sku)throw Error('Сначала укажите артикул товара');let category;if(market==='ozon'){const result=await request('ozon','details',credentials,{filter:{offer_id:[sku],visibility:'ALL'},limit:1000});const rows=Array.isArray(result.result)?result.result:result.result?.items||result.items||[];const item=rows.find(item=>String(item.offer_id||'').trim()===sku);if(!item)throw Error('Карточка Ozon с этим артикулом не найдена');category={id:Number(item.description_category_id),typeId:Number(item.type_id),label:item.category_name||''};}else{const cards=await readAllWBCards((operation,body)=>request('wb',operation,credentials,{...body,settings:{...body.settings,filter:{...body.settings.filter,textSearch:sku}}}));const item=cards.find(card=>String(card.vendorCode||'').trim()===sku);if(!item)throw Error('Карточка WB с этим артикулом не найдена');category={id:Number(item.subjectID),label:item.subjectName||''};}if(!Number.isSafeInteger(category.id)||category.id<=0||(market==='ozon'&&(!Number.isSafeInteger(category.typeId)||category.typeId<=0)))throw Error('Площадка не вернула категорию товара');return {...category,label:category.label||'Категория '+category.id};}
export function categoriesFromProduct(product){const categories={};for(const market of ['wb','ozon']){const category=product.marketplaceCategories?.[market]||savedProductCategory(product,market);if(category?.id)categories[market]={id:Number(category.id),...(category.typeId!=null?{typeId:Number(category.typeId)}:{}),label:category.label||'Категория '+category.id};}return categories;}
export function codesFromProduct(product){const result={};for(const market of ['wb','ozon']){let saved={};const draft=product.listingDrafts?.[market];if(draft?.mode==='update')try{const body=JSON.parse(draft.body),card=market==='wb'?body[0]:body.items?.[0];if(card)saved=cardClassificationCodes({...card,measurementSchema:draft.attributeSchema});}catch{}result[market]={...saved,...product.marketplaceCodes?.[market]};}return result;}
export function mountProductDetails({root,product,save,read=readCatalog,loadCategory,products=[product],getSourcePhoto,onCategoriesRendered,getCredentials=()=>({})}){
 for(const input of root.querySelectorAll('[data-marketplace-code]'))input.onchange=async()=>{const [market,key]=input.dataset.marketplaceCode.split('.'),previous=product.marketplaceCodes;product.marketplaceCodes={...previous,[market]:{...codesFromProduct(product)[market],[key]:input.value.trim()}};try{if(await save()===false)throw Error('Не удалось сохранить код');}catch(error){product.marketplaceCodes=previous;input.value=codesFromProduct(product)[market]?.[key]||'';root.querySelector('[data-codes-copy-status]').textContent=error.message;}};
 for(const input of root.querySelectorAll('[data-measurement]'))input.onchange=()=>{if(!input.checkValidity())return;const value=input.value===''?null:Number(input.value);if(value!==null&&(!Number.isFinite(value)||value<0))return;product.measurements??={};const [part,key]=input.dataset.measurement.split('.');if(key){product.measurements[part]??={};product.measurements[part][key]=value;}else product.measurements[part]=value;save();};
 const host=root.querySelector('[data-product-categories]');if(!host)return;
 const draw=()=>{host.innerHTML=['wb','ozon'].map(market=>`<section><label>${market==='wb'?'Wildberries':'Ozon'}</label><button type="button" class="product-category-choice" data-category-market="${market}"><span>${html(product.marketplaceCategories?.[market]?.label||'Выбрать категорию')}</span><span aria-hidden="true">⌄</span></button><p class="group-hint">${product.marketplaceCategories?.[market]?'Код: '+html(product.marketplaceCategories[market].id)+(product.marketplaceCategories[market].typeId?' · Тип: '+html(product.marketplaceCategories[market].typeId):''):'Категория ещё не выбрана'}</p><button type="button" data-category-pull="${market}" ${savedProductCategory(product,market)||loadCategory?'':'disabled'}>Подтянуть из карточки</button><small data-category-pull-status="${market}" role="status"></small></section>`).join('');host.querySelectorAll('[data-category-market]').forEach(button=>button.onclick=()=>open(button.dataset.categoryMarket));host.querySelectorAll('[data-category-pull]').forEach(button=>button.onclick=async()=>{const market=button.dataset.categoryPull,previous=product.marketplaceCategories;button.disabled=true;const status=host.querySelector('[data-category-pull-status='+market+']');status.textContent='Получаем категорию…';try{const category=savedProductCategory(product,market)||await loadCategory?.(market);if(!category)throw Error('Загрузите существующую карточку товара в приложение');const catalog=await read(market).catch(()=>null),found=catalog?.rows?.find(row=>row.id===category.id&&(market==='wb'||row.typeId===category.typeId));product.marketplaceCategories={...previous,[market]:found?{id:found.id,...(found.typeId!=null?{typeId:found.typeId}:{}),label:found.label}:category};if(await save()===false)throw Error('Не удалось сохранить категорию');draw();host.querySelector('[data-category-pull-status='+market+']').textContent='Категория получена из карточки';}catch(error){product.marketplaceCategories=previous;host.querySelector('[data-category-pull-status='+market+']').textContent=error.message;button.disabled=false;}});onCategoriesRendered?.(host);};
 for(const copyButton of root.querySelectorAll('[data-category-copy], [data-measurement-copy], [data-codes-copy]'))copyButton.onclick=()=>{
 const part=copyButton.dataset.measurementCopy,copyMeasurements=Boolean(part),copyCodes=copyButton.hasAttribute('data-codes-copy');
 const sources=products.filter(source=>source.id!==product.id).map(source=>({source,categories:categoriesFromProduct(source)})).filter(row=>copyCodes?Object.values(codesFromProduct(row.source)).some(codes=>codes.tnved||codes.okpd2):copyMeasurements?measurementFields.some(([key])=>Number.isFinite(row.source.measurements?.[part]?.[key])&&row.source.measurements[part][key]>=0):Object.keys(row.categories).length).sort((a,b)=>String(a.source.sku||a.source.name).localeCompare(String(b.source.sku||b.source.name),'ru',{numeric:true}));
 const dialog=document.createElement('dialog');dialog.className='product-category-dialog';dialog.innerHTML=`<div class="product-category-heading"><h2>${copyCodes?'Коды из другого товара':copyMeasurements?'Размеры из другого товара':'Категории из другого товара'}</h2><button type="button" data-close aria-label="Закрыть">×</button></div><p>${copyCodes?'Выберите товар: скопируем его коды ТН ВЭД и ОКПД 2 отдельно для WB и Ozon. Пустые коды не заменят заполненные.':copyMeasurements?'Выберите похожий товар. Скопируем ширину, высоту и глубину: '+(part==='packaged'?'товар в упаковке':'товар без упаковки')+'. Вес не изменится. Незаполненные размеры сохранят текущие значения.':'Выберите похожий товар из себестоимости. Его категории WB и Ozon будут скопированы. Если одна категория не задана, текущее значение этой площадки сохранится.'}</p><label>Найти товар<input type="search" data-source-search placeholder="Название, артикул или группа"></label><div class="category-source-filters">${['wb','ozon'].map(market=>`<label>Категория ${market==='wb'?'WB':'Ozon'}<select class="ui-select" data-source-category="${market}"><option value="">Все категории</option>${[...new Map(sources.filter(row=>row.categories[market]).map(row=>{const category=row.categories[market];return [category.id+':'+(category.typeId||''),category];})).entries()].sort((a,b)=>a[1].label.localeCompare(b[1].label,'ru')).map(([key,category])=>`<option value="${html(key)}">${html(category.label)}</option>`).join('')}</select></label>`).join('')}</div><p data-source-status role="status"></p><div class="product-category-results"></div><div class="product-category-footer"><button type="button" data-close>Отмена</button><button type="button" data-source-apply disabled>${copyCodes?'Применить коды':copyMeasurements?'Применить размеры':'Применить категории'}</button></div>`;let selected=null;const photoURLs=new Map(),photos=new Map();document.body.append(dialog);dialog.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>dialog.close());dialog.onclose=()=>{for(const url of photoURLs.values())URL.revokeObjectURL(url);dialog.remove();};dialog.showModal();
 const results=dialog.querySelector('.product-category-results'),status=dialog.querySelector('[data-source-status]'),apply=dialog.querySelector('[data-source-apply]');
 const filter=()=>{const words=normalize(dialog.querySelector('[data-source-search]').value).split(' ').filter(Boolean),matches=sources.filter(({source,categories})=>words.every(word=>normalize([source.sku,source.name,source.productGroup,source.variantNote].join(' ')).includes(word))&&['wb','ozon'].every(market=>{const key=dialog.querySelector('[data-source-category='+market+']').value,category=categories[market];return !key||category&&category.id+':'+(category.typeId||'')===key;}));status.textContent=sources.length?'Найдено товаров: '+matches.length:(copyCodes?'В других товарах пока нет сохранённых кодов.':copyMeasurements?'В других товарах пока нет сохранённых размеров.':'В других товарах пока нет сохранённых категорий. Сначала укажите категорию хотя бы у одного товара.');results.innerHTML=matches.map(({source,categories})=>`<button type="button" class="product-category-option category-source-option" data-category-source="${html(source.id)}" aria-pressed="${selected?.source.id===source.id}"><span class="category-source-photo"><img data-source-photo="${html(source.id)}" alt="${html(source.name||source.sku)}" hidden><span data-no-source-photo>Нет фото</span></span><span class="category-source-copy"><strong>${html(source.sku||source.name)}</strong><span>${html(source.name)}${source.variantNote?' · '+html(source.variantNote):''}</span><span class="category-source-markets">${copyCodes?['wb','ozon'].map(market=>`<span><b>${market==='wb'?'WB':'Ozon'}</b> ТН ВЭД: ${html(codesFromProduct(source)[market]?.tnved||'Не задано')} · ОКПД 2: ${html(codesFromProduct(source)[market]?.okpd2||'Не задано')}</span>`).join(''):copyMeasurements?measurementFields.map(([key,label])=>`<span><b>${label}</b> ${html(source.measurements?.[part]?.[key]??'Не задано')}${source.measurements?.[part]?.[key]!=null?' мм':''}</span>`).join(''):''}</span><span class="category-source-markets">${['wb','ozon'].map(market=>`<span><b>${market==='wb'?'WB':'Ozon'}</b> ${html(categories[market]?.label||'Не задана — сохраним текущую')}</span>`).join('')}</span></span></button>`).join('');if(getSourcePhoto)for(const img of results.querySelectorAll('[data-source-photo]')){const id=img.dataset.sourcePhoto;if(!photos.has(id))photos.set(id,Promise.resolve().then(()=>getSourcePhoto(sources.find(row=>row.source.id===id).source)).catch(()=>null));photos.get(id).then(blob=>{if(!blob||!img.isConnected||!dialog.isConnected)return;let url=photoURLs.get(id);if(!url){url=URL.createObjectURL(blob);photoURLs.set(id,url);}img.src=url;img.hidden=false;img.nextElementSibling.hidden=true;});}results.querySelectorAll('[data-category-source]').forEach(button=>button.onclick=()=>{selected=sources.find(row=>row.source.id===button.dataset.categorySource);apply.disabled=false;filter();});};dialog.querySelector('[data-source-search]').oninput=filter;dialog.querySelectorAll('[data-source-category]').forEach(select=>select.onchange=filter);filter();
 apply.onclick=async()=>{if(!selected)return;if(copyCodes){const previous=product.marketplaceCodes,next=structuredClone(previous||{});for(const market of ['wb','ozon'])for(const [key,value] of Object.entries(codesFromProduct(selected.source)[market]))if(value){next[market]??={};next[market][key]=value;}product.marketplaceCodes=next;apply.disabled=true;try{if(await save()===false)throw Error('Не удалось сохранить коды');for(const input of root.querySelectorAll('[data-marketplace-code]')){const [market,key]=input.dataset.marketplaceCode.split('.');input.value=next[market]?.[key]||'';}root.querySelector('[data-codes-copy-status]').textContent='Коды скопированы из '+(selected.source.sku||selected.source.name);dialog.close();}catch(error){product.marketplaceCodes=previous;status.textContent=error.message;apply.disabled=false;}return;}if(copyMeasurements){const previous=product.measurements;apply.disabled=true;const dimensions={...previous?.[part]};for(const [key] of measurementFields){const value=selected.source.measurements?.[part]?.[key];if(Number.isFinite(value)&&value>=0)dimensions[key]=value;}product.measurements={...previous,[part]:dimensions};try{if(await save()===false)throw Error('Не удалось сохранить размеры');for(const [key] of measurementFields){const input=root.querySelector('[data-measurement="'+part+'.'+key+'"]');if(input)input.value=dimensions[key]??'';}root.querySelector('[data-measurement-copy-status='+part+']').textContent='Размеры скопированы из '+(selected.source.sku||selected.source.name);dialog.close();}catch(error){product.measurements=previous;status.textContent=error.message;apply.disabled=false;}return;}const previous=product.marketplaceCategories;apply.disabled=true;product.marketplaceCategories={...previous,...structuredClone(selected.categories)};try{if(await save()===false)throw Error('Не удалось сохранить категории');draw();root.querySelector('[data-category-copy-status]').textContent='Категории скопированы из '+(selected.source.sku||selected.source.name)+': '+Object.keys(selected.categories).map(market=>market==='wb'?'WB':'Ozon').join(' и ');dialog.close();}catch(error){product.marketplaceCategories=previous;status.textContent=error.message;apply.disabled=false;}};
 };
 async function open(market){
  const doc=root.ownerDocument,marketName=market==='wb'?'WB':'Ozon';
  const dialog=doc.createElement('dialog');
  dialog.className='product-category-dialog';
  dialog.setAttribute('aria-labelledby','product-category-dialog-title');
  dialog.innerHTML=`<div class="product-category-heading">
   <h2 id="product-category-dialog-title">Категория ${market==='wb'?'Wildberries':'Ozon'}</h2>
   <button type="button" data-close aria-label="Закрыть">×</button>
  </div>
  <label>Поиск по загруженным категориям<input type="search" data-search placeholder="Название категории"></label>
  <button type="button" class="product-category-download" data-download-category-catalog disabled>Загрузить категории ${marketName}</button>
  <p data-catalog-status role="status">Читаем сохранённый справочник…</p>
  <div class="product-category-results"></div>
  <div class="product-category-footer"><button type="button" data-clear>Убрать категорию</button><button type="button" data-close>Закрыть</button></div>`;
  const search=dialog.querySelector('[data-search]'),download=dialog.querySelector('[data-download-category-catalog]');
  const results=dialog.querySelector('.product-category-results'),status=dialog.querySelector('[data-catalog-status]');
  let rows=[],notice=status.textContent;
  function report(message){
   notice=message;
   status.textContent=message;
  }
  async function choose(category){
   const previous=product.marketplaceCategories;
   product.marketplaceCategories={...previous,[market]:category?{
    id:category.id,...(category.typeId!=null?{typeId:category.typeId}:{}),label:category.label
   }:null};
   try{
    if(await save()===false)throw Error('Не удалось сохранить категорию');
    draw();
    dialog.close();
   }catch(error){product.marketplaceCategories=previous;status.textContent=error.message;}
  }
  function filter(){
   const matches=searchCatalog(rows,search.value),selected=product.marketplaceCategories?.[market];
   status.textContent=notice||(rows.length?`Найдено: ${matches.length}${matches.length>150?' · Уточните поиск, показаны первые 150':''}`:'Справочник ещё не загружен.');
   results.innerHTML=matches.slice(0,150).map((row,index)=>`<button type="button" data-category-index="${index}"
    class="product-category-option" aria-pressed="${String(selected?.id)===String(row.id)&&String(selected?.typeId??'')===String(row.typeId??'')}">${html(row.label)}</button>`).join('');
   results.querySelectorAll('[data-category-index]').forEach(button=>button.onclick=()=>choose(matches[Number(button.dataset.categoryIndex)]));
  }
  function ready(){
   download.textContent=(rows.length?'Обновить':'Загрузить')+' категории '+marketName;
   download.disabled=false;
   filter();
  }
  search.oninput=filter;
  download.onclick=async()=>{
   if(download.disabled)return;
   download.disabled=true;
   const credentials=getCredentials();
   status.classList.remove('catalog-error');
   report('Загружаю справочник '+marketName+'…');
   try{
    const catalog=await downloadCatalog(market,credentials,count=>{
     if(dialog.open)report('Загружено категорий: '+count+'…');
    });
    rows=catalog.rows;
    notice='';
   }catch(error){
    status.classList.add('catalog-error');
    report('Не удалось загрузить категории. '+redact(error.message,credentials));
   }
   if(dialog.open){
    ready();
    if(doc.activeElement===doc.body||doc.activeElement===dialog)search.focus();
   }
  };
  dialog.querySelector('[data-clear]').onclick=()=>choose(null);
  dialog.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>dialog.close());
  dialog.onclose=()=>dialog.remove();
  doc.body.append(dialog);
  dialog.showModal();
  try{
   rows=(await read(market))?.rows??[];
   notice='';
  }
  catch{notice='Не удалось прочитать сохранённый справочник.';}
  if(dialog.open)ready();
 }
 draw();
}
