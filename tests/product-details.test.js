import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import {blankProduct,validateDB,createTemplate,applyTemplate} from '../calc.js';
import {productDetailsMarkup,mountProductDetails,readCatalog,savedProductCategory} from '../category-catalog.js';
import {createFullBackup,parseFullBackup,stageFullRestore} from '../full-backup.js';
import {attachCardDesignZip,makeZip} from '../attachments.js';
const sample=()=>({...blankProduct(),sku:'item',packagingType:'bag',measurements:{product:{width:25.5,height:40,depth:20},packaged:{width:30,height:50,depth:25},productWeight:32,packagingWeight:4},marketplaceCategories:{wb:{id:12,label:'Дом / Подставки'},ozon:{id:22,typeId:23,label:'Дом / Аксессуары'}}});

test('category chooser downloads both marketplace catalogs in place and keeps the cached list after a failed refresh',async()=>{
 const {window}=new JSDOM('<main></main>');
 const doc=window.document,root=doc.querySelector('main'),product=sample();
 const previousFetch=globalThis.fetch,previousIndexedDB=globalThis.indexedDB;
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 globalThis.indexedDB=new IDBFactory();
 const credentials={wbToken:'wb-test-token',ozonClient:'123',ozonKey:'ozon-test-key'};
 const requests=[];
 let wbError=false,saves=0;
 globalThis.fetch=async(url,{headers})=>{
  if(url.startsWith('https://content-api.wildberries.ru/')){
   requests.push('wb');
   assert.equal(headers.Authorization,credentials.wbToken);
   if(wbError)return new Response(JSON.stringify({errorText:'Denied '+credentials.wbToken}),{status:403});
   return new Response(JSON.stringify({data:[{subjectID:99,parentName:'Дом',subjectName:'Подставки'}]}));
  }
  assert.equal(url,'https://api-seller.ozon.ru/v1/description-category/tree');
  requests.push('ozon');
  assert.equal(headers['Client-Id'],credentials.ozonClient);
  assert.equal(headers['Api-Key'],credentials.ozonKey);
  return new Response(JSON.stringify({result:[{description_category_id:90,category_name:'Дом',
   children:[{type_id:91,type_name:'Подставки Ozon'}]}]}));
 };
 try{
  root.innerHTML=productDetailsMarkup(product);
  mountProductDetails({root,product,save:()=>{saves++;},getCredentials:()=>credentials});
  const open=market=>root.querySelector('[data-category-market="'+market+'"]').onclick();
  await open('wb');
  let dialog=doc.querySelector('dialog');
  let download=dialog.querySelector('[data-download-category-catalog]');
  assert.equal(download.textContent,'Загрузить категории WB');
  const search=dialog.querySelector('[data-search]');
  search.value='подстав';
  search.dispatchEvent(new window.Event('input'));
  const loading=download.onclick();
  assert.equal(download.disabled,true);
  await loading;
  assert.equal(doc.querySelector('dialog'),dialog);
  assert.equal(search.value,'подстав');
  assert.equal(dialog.querySelector('[data-category-index]').textContent,'Дом / Подставки');
  assert.equal(download.textContent,'Обновить категории WB');
  assert.equal((await readCatalog('wb')).rows[0].id,99);
  assert.equal(saves,0);

  wbError=true;
  await download.onclick();
  const status=dialog.querySelector('[data-catalog-status]').textContent;
  assert.match(status,/Не удалось загрузить категории.*Denied \[скрыто\]/);
  assert.doesNotMatch(status,/wb-test-token/);
  assert.equal(download.disabled,false);
  assert.equal(dialog.querySelector('[data-category-index]').textContent,'Дом / Подставки');
  assert.equal((await readCatalog('wb')).rows[0].id,99);
  dialog.close();

  await open('ozon');
  dialog=doc.querySelector('dialog');
  download=dialog.querySelector('[data-download-category-catalog]');
  assert.equal(download.textContent,'Загрузить категории Ozon');
  await download.onclick();
  assert.equal((await readCatalog('ozon')).rows[0].typeId,91);
  await dialog.querySelector('[data-category-index]').onclick();
  assert.equal(doc.querySelector('dialog'),null);
  assert.deepEqual(product.marketplaceCategories.ozon,{id:90,typeId:91,label:'Дом / Подставки Ozon'});
  assert.equal(product.marketplaceCategories.wb.id,12);
  assert.equal(saves,1);
  assert.deepEqual(requests,['wb','wb','ozon']);
 }finally{
  globalThis.fetch=previousFetch;
  globalThis.indexedDB=previousIndexedDB;
  window.close();
 }
});
test('dimensions, separate packaging weight and selected categories survive both ZIP modes',async()=>{for(const mode of ['full','costs']){const p=sample(),db={schema:1,id:'source',products:[p]};const parsed=await parseFullBackup(await createFullBackup(db,[],{mode}));const local={schema:1,id:'local',products:[{...blankProduct(),sku:'item'}]};const restored=stageFullRestore(parsed,{localDatabase:local}).database.products[0];assert.equal(restored.packagingType,'bag');assert.deepEqual(restored.measurements,p.measurements);assert.deepEqual(restored.marketplaceCategories,p.marketplaceCategories);}});
test('cost templates do not replace product dimensions or marketplace categories',()=>{const p=sample(),template=createTemplate({...sample(),measurements:{productWeight:999}},'Template');assert.equal(template.inputs.measurements,undefined);assert.equal(template.inputs.marketplaceCategories,undefined);assert.deepEqual(applyTemplate(p,template).measurements,p.measurements);assert.deepEqual(applyTemplate(p,template).marketplaceCategories,p.marketplaceCategories);assert.throws(()=>validateDB({schema:1,id:'db',products:[{...p,measurements:{productWeight:-1}}]}));});
test('Important editor saves dimensions and chooses/searches saved categories without API requests',async()=>{const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};const p=sample(),root=document.querySelector('main');root.innerHTML=productDetailsMarkup(p);let saves=0;mountProductDetails({root,product:p,save:()=>{saves++;},read:async()=>({rows:[{id:33,typeId:34,label:'Дом / Игрушки'},{id:35,typeId:36,label:'Кухня / Посуда'}]})});const width=root.querySelector('[data-measurement="product.width"]');width.value='48.5';width.dispatchEvent(new dom.window.Event('change'));assert.equal(p.measurements.product.width,48.5);root.querySelector('[data-category-market=ozon]').click();await new Promise(r=>setTimeout(r,0));const search=document.querySelector('[data-search]');search.value='игруш';search.dispatchEvent(new dom.window.Event('input'));assert.equal(document.querySelectorAll('[data-category-index]').length,1);document.querySelector('[data-category-index]').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(p.marketplaceCategories.ozon,{id:33,typeId:34,label:'Дом / Игрушки'});assert.equal(saves,2);dom.window.close();delete globalThis.document;});
test('category can be pulled from existing Ozon card even without a category catalog',()=>{const p=sample();p.listingDrafts={ozon:{mode:'update',body:JSON.stringify({items:[{description_category_id:55,type_id:66}]}),referenceCategory:{id:55,typeId:66,label:'Дом / Ёлки'}}};assert.deepEqual(savedProductCategory(p,'ozon'),{id:55,typeId:66,label:'Дом / Ёлки'});assert.equal(savedProductCategory(p,'wb'),null);});
test('ready ZIP is attached as original bytes instead of a ZIP nested inside another archive',async()=>{const blob=await makeZip([{name:'photo.txt',blob:new Blob(['art'])}]);blob.name='materials.zip';const record=await attachCardDesignZip('db:product',blob);assert.equal(record.name,'materials.zip');assert.equal(record.blob,blob);assert.equal(record.category,'card-design');await assert.rejects(()=>attachCardDesignZip('db:product',{name:'bad.zip',size:3,slice:()=>new Blob(['bad'])}));});

test('archive progress reports real packing, validation and restoration stages',async()=>{const {commitFullRestore}=await import('../full-backup.js');const events=[],source={schema:1,id:'db',products:[sample()]};const blob=await createFullBackup(source,[],{onProgress:event=>events.push(event)});assert.equal(events.at(-1).done,events.at(-1).total);assert.equal(events.at(-1).stage,'Создание ZIP');const parsed=await parseFullBackup(blob,{onProgress:event=>events.push(event)});await commitFullRestore(parsed,{savePrevious:async()=>{},writeFiles:async()=>{},commitDatabase:async()=>{},onProgress:event=>events.push(event)});assert.ok(events.some(event=>event.stage==='Проверка ZIP'));assert.ok(events.some(event=>event.stage==='Сохранение файлов'));assert.equal(events.at(-1).stage,'Восстановлено');});

test('category pull reads Ozon category for a published SKU without requiring a local draft',async()=>{const {pullProductCategory}=await import('../category-catalog.js');const p=sample();let calls=0;const category=await pullProductCategory(p,'ozon',{credentials:{ozonKey:'test'},request:async(market,operation,credentials,body)=>{calls++;assert.equal(market,'ozon');assert.equal(operation,'details');assert.deepEqual(body.filter.offer_id,['item']);return {result:[{offer_id:'other',description_category_id:1,type_id:2},{offer_id:'item',description_category_id:55,type_id:66}]};}});assert.equal(category.id,55);assert.equal(category.typeId,66);assert.equal(calls,1);});

test('copy categories from a cost product applies both together and leaves source untouched',async()=>{const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new dom.window.Event('close'));};const target=sample(),source={...sample(),id:'source',sku:'similar',name:'Похожий товар',marketplaceCategories:{wb:{id:101,label:'Дом / Декор'},ozon:{id:202,typeId:203,label:'Дом / Украшения'}}},root=document.querySelector('main');let saves=0;root.innerHTML=productDetailsMarkup(target);mountProductDetails({root,product:target,products:[target,source],save:()=>{saves++;}});assert.match(root.textContent,/Вес товара в упаковке, г/);assert.doesNotMatch(root.textContent,/Вес упаковки, г/);root.querySelector('[data-category-copy]').click();assert.equal(document.querySelector('[data-source-apply]').disabled,true);const search=document.querySelector('[data-source-search]');search.value='similar';search.dispatchEvent(new dom.window.Event('input'));document.querySelector('[data-category-source]').click();assert.notDeepEqual(target.marketplaceCategories,source.marketplaceCategories);document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(target.marketplaceCategories,source.marketplaceCategories);assert.notEqual(target.marketplaceCategories.wb,source.marketplaceCategories.wb);assert.equal(saves,1);assert.match(root.querySelector('[data-category-copy-status]').textContent,/similar/);dom.window.close();delete globalThis.document;});
test('copying a single available category preserves the other and save failure restores prior categories',async()=>{const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;dom.window.HTMLDialogElement.prototype.showModal=function(){};dom.window.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new dom.window.Event('close'));};const target=sample(),before=structuredClone(target.marketplaceCategories),source={...sample(),id:'other',marketplaceCategories:{wb:{id:66,label:'Коробки'}}},root=document.querySelector('main');let fail=true;root.innerHTML=productDetailsMarkup(target);mountProductDetails({root,product:target,products:[target,source],save:()=>!fail});root.querySelector('[data-category-copy]').click();document.querySelector('[data-category-source]').click();document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(target.marketplaceCategories,before);assert.ok(document.querySelector('dialog'));fail=false;document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.equal(target.marketplaceCategories.wb.id,66);assert.deepEqual(target.marketplaceCategories.ozon,before.ozon);dom.window.close();delete globalThis.document;});

test('category source picker combines category filters and loads saved photo once across redraws',async()=>{const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;dom.window.HTMLDialogElement.prototype.showModal=function(){};dom.window.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new dom.window.Event('close'));};const target=sample(),a={...sample(),id:'a',sku:'one'},b={...sample(),id:'b',sku:'two',marketplaceCategories:{wb:{id:88,label:'Другая'},ozon:{id:99,typeId:100,label:'Другая Ozon'}}},root=document.querySelector('main');root.innerHTML=productDetailsMarkup(target);let reads=0;mountProductDetails({root,product:target,products:[target,a,b],save:()=>true,getSourcePhoto:async()=>{reads++;return new Blob(['photo']);}});root.querySelector('[data-category-copy]').click();await new Promise(r=>setTimeout(r,0));assert.equal(document.querySelectorAll('[data-category-source]').length,2);assert.equal(document.querySelector('[data-source-photo]').hidden,false);const wb=document.querySelector('[data-source-category=wb]');wb.value='88:';wb.dispatchEvent(new dom.window.Event('change'));await new Promise(r=>setTimeout(r,0));assert.equal(document.querySelectorAll('[data-category-source]').length,1);assert.equal(document.querySelector('[data-category-source]').dataset.categorySource,'b');const ozon=document.querySelector('[data-source-category=ozon]');ozon.value='22:23';ozon.dispatchEvent(new dom.window.Event('change'));assert.equal(document.querySelectorAll('[data-category-source]').length,0);assert.equal(reads,2);document.querySelector('dialog').close();dom.window.close();delete globalThis.document;});

test('dimension copy filters by categories, preserves missing dimensions and weights, and rolls back failed save',async()=>{
 const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;
 dom.window.HTMLDialogElement.prototype.showModal=function(){};dom.window.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new dom.window.Event('close'));};
 try{const target=sample(),before=structuredClone(target.measurements),source={...sample(),id:'dimensions',sku:'source',measurements:{packaged:{width:123,height:null,depth:0},product:{width:999},productWeight:999,packagingWeight:999}},root=document.querySelector('main');let fail=true,saves=0;root.innerHTML=productDetailsMarkup(target);mountProductDetails({root,product:target,products:[target,source],save:()=>{saves++;return !fail;}});
 root.querySelector('[data-measurement-copy=packaged]').click();assert.ok(document.querySelector('[data-source-category=wb]'));assert.ok(document.querySelector('[data-source-category=ozon]'));assert.match(document.querySelector('dialog').textContent,/123 мм/);document.querySelector('[data-category-source]').click();assert.deepEqual(target.measurements,before);document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(target.measurements,before);fail=false;document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(target.measurements,{...before,packaged:{width:123,height:50,depth:0}});assert.equal(root.querySelector('[data-measurement="packaged.width"]').value,'123');assert.equal(saves,2);
 root.querySelector('[data-measurement-copy=product]').click();document.querySelector('[data-category-source]').click();document.querySelector('[data-close]').click();assert.deepEqual(target.measurements.product,before.product);assert.equal(saves,2);
 }finally{dom.window.close();delete globalThis.document;}
});

test('marketplace codes copy together, preserve missing codes and roll back failed saving',async()=>{const dom=new JSDOM('<main></main>');globalThis.document=dom.window.document;dom.window.HTMLDialogElement.prototype.showModal=function(){};dom.window.HTMLDialogElement.prototype.close=function(){this.dispatchEvent(new dom.window.Event('close'));};try{const target={...sample(),marketplaceCodes:{wb:{tnved:'old',okpd2:'keep'}}},source={...sample(),id:'source',marketplaceCodes:{wb:{tnved:'0012345678'},ozon:{okpd2:'22.29'}}},root=document.querySelector('main');let fail=true;root.innerHTML=productDetailsMarkup(target);mountProductDetails({root,product:target,products:[target,source],save:()=>!fail});root.querySelector('[data-codes-copy]').click();document.querySelector('[data-category-source]').click();assert.equal(target.marketplaceCodes.wb.tnved,'old');document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.equal(target.marketplaceCodes.wb.tnved,'old');fail=false;document.querySelector('[data-source-apply]').click();await new Promise(r=>setTimeout(r,0));assert.deepEqual(target.marketplaceCodes,{wb:{tnved:'0012345678',okpd2:'keep'},ozon:{okpd2:'22.29'}});assert.equal(root.querySelector('[data-marketplace-code="wb.tnved"]').value,'0012345678');}finally{dom.window.close();delete globalThis.document;}});
test('marketplace codes survive both backup modes, are validated and stay out of cost templates',async()=>{for(const mode of ['full','costs']){const p={...sample(),marketplaceCodes:{wb:{tnved:'0012345678'},ozon:{tnved:'9999999999',okpd2:'22.29'}}},parsed=await parseFullBackup(await createFullBackup({schema:1,id:'source',products:[p]},[],{mode}));const restored=stageFullRestore(parsed,{localDatabase:{schema:1,id:'local',products:[{...blankProduct(),sku:'item'}]}}).database.products[0];assert.deepEqual(restored.marketplaceCodes,p.marketplaceCodes);assert.equal(createTemplate(p,'t').inputs.marketplaceCodes,undefined);assert.deepEqual(applyTemplate(p,createTemplate(sample(),'t')).marketplaceCodes,p.marketplaceCodes);assert.throws(()=>validateDB({schema:1,id:'db',products:[{...p,marketplaceCodes:{wb:{tnved:123}}}]}));}});
