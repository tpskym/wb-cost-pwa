import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import {blankProduct,createTemplate,applyTemplate} from '../calc.js';
import {publishProductCardText} from '../product-card-text.js';

const description='Новое описание\n\n<текст>';
const sku='demo_stand_white';
const wbCard={
 vendorCode:sku,nmID:123,title:'Подставка WB',description:'Старое описание',
 sizes:[{chrtID:456,techSize:'0',skus:['1234567890123']}],gtin:'04607009520001',
 characteristics:[{id:789,value:['белый']}],
 documents:{items:[{id:'doc-1',type:1,number:'1234',verdict:{status:'approved'}}],excludeDocuments:false}
};

async function waitFor(get){
 for(let attempt=0;attempt<100;attempt++){
  const found=get();
  if(found)return found;
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 assert.fail('Ожидаемое состояние интерфейса не появилось');
}

test('cost editor sends only the confirmed field to the selected card',async()=>{
 const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://example.test/'});
 const {window}=dom,{document,localStorage}=window;
 Object.assign(globalThis,{window,document,localStorage,location:window.location,history:window.history,indexedDB:new IDBFactory()});
 window.scrollTo=()=>{};
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 const product={...blankProduct(),sku,description,hashtags:'#подставка #белая'};
 localStorage.setItem('workshop-db-v1',JSON.stringify({schema:1,id:crypto.randomUUID(),products:[product]}));
 localStorage.setItem('workshop-marketplace-keys-v1',JSON.stringify({wbToken:'mock-wb',ozonClient:'mock-client',ozonKey:'mock-ozon'}));
 const previousFetch=globalThis.fetch;
 const writes=[];
 let wbReads=0;
 globalThis.fetch=async(url,options)=>{
  const path=new URL(url).pathname;
  const body=JSON.parse(options.body);
  if(path==='/content/v2/get/cards/list'){
   assert.equal(body.settings.filter.textSearch,sku);
   wbReads++;
   return Response.json({cards:[{...wbCard,vendorCode:sku+'_other'},{...wbCard,brand:'Бренд '+wbReads}]});
  }
  if(path==='/v4/product/info/attributes'){
   assert.deepEqual(body.filter.offer_id,[sku]);
   return Response.json({result:[{offer_id:sku,id:42,name:'Подставка Ozon',description_category_id:33,type_id:55}]});
  }
  if(path==='/v1/description-category/attribute'){
   assert.deepEqual(body,{description_category_id:33,type_id:55,language:'DEFAULT'});
   return Response.json({result:[{id:333,name:'Хештеги',is_collection:true,max_value_count:10}]});
  }
  writes.push({path,body});
  if(path==='/content/v2/cards/update')return Response.json({error:false,additionalErrors:{}});
  if(path==='/v1/product/attributes/update')return Response.json({task_id:99});
  assert.fail('Неожиданный запрос '+path);
 };
 try{
 localStorage.setItem('workshop-direct-v1','1'); // This scenario exercises the desktop fallback.
  await import('../app.js');
  const click=(field,market)=>document.querySelector(`[data-card-text-field="${field}"] [data-publish-card-text="${market}"]`).click();
  const dialog=()=>waitFor(()=>document.querySelector('dialog.app-confirm[open]'));
  click('description','wb');
  let prompt=await dialog();
  assert.match(prompt.textContent,/Подставка WB/);
  assert.ok(prompt.textContent.includes(sku));
  assert.equal(prompt.querySelector('pre').textContent,description);
  assert.equal(writes.length,0);
  assert.equal(document.activeElement.textContent,'Отмена');
  prompt.querySelector('button').click();
  await waitFor(()=>!document.querySelector('[data-publish-card-text="wb"]').disabled);
  assert.equal(writes.length,0);

  click('description','wb');
  prompt=await dialog();
  prompt.querySelector('.confirm-accept').click();
  await waitFor(()=>document.querySelector('[data-card-text-status]').textContent.includes('на обработку'));
  const {documents,...rest}=wbCard;
  assert.deepEqual(writes[0],{path:'/content/v2/cards/update',body:[{
   ...rest,brand:'Бренд 3',description,
   documents:{items:[{id:'doc-1',type:1,number:'1234'}],excludeDocuments:false}
  }]});

  for(const [field,id,values] of [
   ['description',4191,[{value:description}]],['hashtags',333,[{value:'#подставка'},{value:'#белая'}]],
  ]){
   const before=writes.length;
   click(field,'ozon');
   prompt=await dialog();
   assert.match(prompt.textContent,/Подставка Ozon/);
   assert.equal(writes.length,before);
   prompt.querySelector('.confirm-accept').click();
   const status=document.querySelector(`[data-card-text-field="${field}"] [data-card-text-status]`);
   await waitFor(()=>status.textContent.includes('задача № 99'));
   assert.deepEqual(writes[before],{path:'/v1/product/attributes/update',body:{items:[{offer_id:sku,attributes:[{id,complex_id:0,values}]}]}});
  }
  assert.equal(writes.length,3);
 }finally{
  globalThis.fetch=previousFetch;
  dom.window.close();
 }
});

test('changed WB description after confirmation is not overwritten',async()=>{
 let reads=0;
 await assert.rejects(publishProductCardText({
  market:'wb',field:'description',sku,text:description,confirm:()=>true,
  request:async operation=>{
   assert.equal(operation,'list');
   return {cards:[{...wbCard,description:'Описание '+(++reads)}]};
  }
 }),/описание изменились/);
});

test('hashtags without a valid target or within an unsupported category cannot be sent',async()=>{
 const params={market:'ozon',field:'hashtags',sku,text:'#подставка #белая',confirm:()=>assert.fail('Запрос невозможно подтвердить')};
 await assert.rejects(publishProductCardText({...params,text:'#с дефисом',request:()=>assert.fail('Некорректные хештеги не должны запрашивать карточку')}),/должен начинаться/);
 await assert.rejects(publishProductCardText({...params,request:async operation=>{
  if(operation==='details')return {result:[{offer_id:sku,description_category_id:33,type_id:55}]};
  assert.equal(operation,'attributes');
  return {result:[{id:333,name:'Хештеги',is_collection:true,max_value_count:1}]};
 }}),/принимает до 1/);
});

test('hashtags are saved per product and excluded from cost templates',()=>{
 const product={...blankProduct(),hashtags:'#товар'},source={...blankProduct(),hashtags:'#другой_товар'};
 const template=createTemplate(source,'Себестоимость');
 assert.equal(template.inputs.hashtags,undefined);
 assert.equal(applyTemplate(product,template).hashtags,product.hashtags);
});

test('Ozon scalar hashtag attribute and batch readback isolate exact SKUs',async()=>{
 const {compareTags}=await import('../product-card-text.js');
 const products=['A','B'].map(sku=>({sku,hashtags:'#лес #дом'}));
 const request=async op=>op==='attributes'?{result:[{id:23171,name:'#Хештеги',is_collection:false,max_value_count:1}]}:
 {result:products.map(({sku})=>({offer_id:sku,description_category_id:1,type_id:2,attributes:sku==='A'?[{id:23171,values:[{value:'#дом #лес'}]}]:[]}))};
 assert.deepEqual(await compareTags(products,'A B B',request),{total:2,changes:[{offer_id:'B',attributes:[{id:23171,complex_id:0,values:[{value:'#лес #дом'}]}]}]});
 await assert.rejects(compareTags(products,'C',request),/артикул/);
});
