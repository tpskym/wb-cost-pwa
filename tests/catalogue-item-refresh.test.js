import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {indexedDB} from 'fake-indexeddb';
import {blankProduct} from '../calc.js';

test('refresh from a different row reads just that article and leaves the active editor intact',async()=>{
 const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const {window}=dom;
 Object.assign(globalThis,{document:window.document,window,localStorage:window.localStorage,location:window.location,history:window.history,indexedDB});
 window.scrollTo=()=>{};
 const products=['red-2','red'].map(sku=>({...blankProduct(),sku,name:sku,description:'old'}));
 localStorage.setItem('workshop-db-v1',JSON.stringify({schema:1,id:crypto.randomUUID(),revision:0,updatedAt:new Date().toISOString(),products,templates:[]}));
 localStorage.setItem('workshop-marketplace-keys-v1',JSON.stringify({wbToken:'mock-wb',ozonClient:'mock-client',ozonKey:'mock-ozon'}));
 const calls=[];
 globalThis.fetch=async(url,options)=>{
  const body=JSON.parse(options.body),path=new URL(url).pathname;
  calls.push([path,body.settings?.filter.textSearch??body.filter?.offer_id]);
  if(path.endsWith('/cards/list'))return Response.json({cards:[{vendorCode:'red-2',description:'not requested'},{vendorCode:'red',description:'from WB'}]});
  if(path.endsWith('/product/list'))return Response.json({result:{items:[{offer_id:'red'}]}});
  if(path.endsWith('/info/attributes'))return Response.json({result:[{offer_id:'red',description:'from Ozon'},{offer_id:'red-2',description:'not requested'}]});
  return Response.json({result:[]});
 };
 localStorage.setItem('workshop-direct-v1','1'); // This scenario exercises the desktop fallback.
 const {flushDatabase}=await import('../app.js');
 const $=s=>document.querySelector(s),editor=$('#sku'),button=$('#product-list [data-catalogue-refresh="'+products[1].id+'"]');
 assert.equal(editor.value,'red-2');
 assert.equal($('.mobile-products [data-catalogue-refresh]').dataset.catalogueRefresh,products[0].id);
 button.click();
 assert.ok($('#catalogue-refresh').disabled);
 $('#catalogue-refresh').click();
 for(let i=0;i<100&&button.disabled;i++)await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(button.disabled,false);
 assert.equal($('#catalogue-refresh').disabled,false);
 assert.equal($('#sku'),editor);
 assert.equal(editor.value,'red-2');
 assert.deepEqual(calls,[
  ['/content/v2/get/cards/list','red'],['/v3/product/list',['red']],['/v4/product/info/attributes',['red']],['/v1/description-category/tree',undefined]
 ]);
 assert.match($('#catalogue-refresh-status').textContent,/red · WB · карточка найдена · Ozon · карточка найдена/);
 await flushDatabase();
 const {getFile}=await import('../attachments.js');
 const db=JSON.parse(await (await getFile('workshop-db-v1-main-database')).blob.text());
 assert.deepEqual(db.products.map(p=>p.description),['old','from Ozon']);
 assert.deepEqual(db.catalogueCards.wb.skus,['red']);
 assert.deepEqual(db.catalogueCards.ozon.skus,['red']);
});
