import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createSale,saleAmounts,mountSales} from '../sales.js';
import {blankProduct,validateDB} from '../calc.js';
const makeSale=(extra={})=>({id:'sale',date:'2026-10-23',market:'wb',productId:'p',productName:'Подставка',sku:'SKU',quantity:2,unitPrice:395,payout:null,costPerUnit:77.14,...extra});
test('sales distinguish unknown payout from zero and calculate totals for the whole sale',()=>{
 assert.deepEqual(saleAmounts(makeSale()),{revenue:790,cost:154.28,difference:null,result:null});assert.deepEqual(saleAmounts(makeSale({payout:500})),{revenue:790,cost:154.28,difference:290,result:345.72});assert.equal(saleAmounts(makeSale({payout:0})).result,-154.28);assert.equal(saleAmounts(makeSale({payout:500,costPerUnit:null})).result,null);
});
test('sales migrate with old databases and retain product snapshots after product removal',()=>{
 const p=blankProduct(),db={schema:1,id:'db',products:[p],templates:[]};validateDB(db);assert.deepEqual(db.sales,[]);db.sales.push(makeSale({productId:'deleted'}));assert.equal(validateDB(db).sales[0].productName,'Подставка');assert.throws(()=>validateDB({...db,sales:[makeSale({payout:-1})]}),/продажи/);
});
test('sale records snapshot the product and reject malformed amounts',()=>{
 const p=blankProduct();p.name='Исходный товар';const sale=createSale(p,{date:'2026-10-23',market:'ozon',quantity:1,unitPrice:395});p.name='Новое имя';assert.equal(sale.productName,'Исходный товар');assert.equal(sale.payout,null);assert.equal(sale.costPerUnit,null);assert.throws(()=>createSale(p,{date:'2026-10-23',market:'wb',quantity:0,unitPrice:395}),/Количество/);assert.throws(()=>createSale(p,{date:'2026-10-23',market:'wb',quantity:1,unitPrice:NaN}),/сумму/);
});
test('sales workspace has no manual entry or payout editing and preserves historical sales read-only',()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),p=blankProduct(),database={products:[p],sales:[makeSale()]},before=structuredClone(database.sales);let saves=0;mountSales({root,database,selectedProductId:p.id,save:()=>saves++,toast:()=>{}});assert.equal(root.querySelector('#sale-form'),null);assert.equal(root.querySelector('[data-sale-payout]'),null);assert.equal(root.querySelector('[data-sale-delete]'),null);assert.equal(root.querySelectorAll('tbody input').length,0);assert.match(root.querySelector('.sales-journal').textContent,/только чтение/);assert.deepEqual(database.sales,before);assert.equal(saves,0);assert.ok(root.querySelector('#orders-refresh'));
});

test('sales print the exact WB or Ozon model independently of labels and retain bindings after filtering',async t=>{
 const {window}=new JSDOM('<main></main>'),root=window.document.querySelector('main');
 const products=['white','black','missing','duplicate','duplicate'].map((sku,id)=>({sku,id:String(id),name:'Подставка'}));
 products[2].labelPdf={data:'data:application/pdf;base64,JVBERi0='};
 const snapshot=(source,skus)=>({source,rows:skus.map((sku,i)=>({
  source,sku,id:source+i,orderId:source+i,name:sku,status:'Доставлен',rawStatus:'delivered',substatus:'',
  orderedAt:new Date(Date.now()-86400000).toISOString(),quantity:1,price:200,currency:'RUB'
 }))});
 const database={products,sales:[],orderSnapshots:[snapshot('wb-fbs',['white','missing','unknown']),snapshot('ozon-fbs',['black','white','duplicate'])]};
 const before=structuredClone(database),checks=[],opened=[];
 let saves=0;
 const dispose=mountSales({root,database,save:()=>saves++,
  hasModel:async product=>{checks.push(product.sku);return product.sku!=='missing';},
  onOpenModel:product=>opened.push(product.id)
 });
 t.after(()=>{dispose();window.close();});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 await settle();
 const model=sku=>root.querySelector('[data-order-model-sku="'+sku+'"]');
 assert.equal(root.querySelector('[data-order-label-sku="white"]').disabled,true);
 assert.equal(root.querySelector('[data-order-label-sku="missing"]').disabled,false);
 for(const sku of ['missing','unknown','duplicate'])assert.ok(model(sku).disabled);
 assert.equal(root.querySelectorAll('[data-order-model-sku="white"]:enabled').length,2);
 model('white').querySelector('svg').dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
 const input=root.querySelector('#orders-query');
 input.value='black';
 input.dispatchEvent(new window.Event('input'));
 await settle();
 assert.equal(model('white'),null);
 model('black').click();
 await settle();
 assert.deepEqual(opened,['0','1']);
 assert.deepEqual(checks.sort(),['black','missing','white']);
 assert.equal(saves,0);
 assert.deepEqual(database,before);
});

test('preparation tracks one printer per item across redraws and rolls back a failed save',async t=>{
 const {window}=new JSDOM('<main></main>'),root=window.document.querySelector('main');
 const snapshot=(source,skus)=>({source,rows:skus.map(sku=>({
  source,sku,id:source+sku,orderId:'123',name:sku,status:'Доставлен',rawStatus:'delivered',substatus:'',
  orderedAt:new Date().toISOString(),quantity:1,price:200,currency:'RUB'
 }))});
 const database={products:[],workshopPrinters:[{id:'p1',brand:'Bambu Lab',name:'A1',status:'active'},{id:'p2',brand:'X',name:'Pro',status:'repair'},{id:'p3',brand:'Old',name:'Archive',status:'archived'}],expenses:[{categoryId:'printer',printerNumber:'02',printerModel:'A1'}],
  orderSnapshots:[snapshot('wb-fbs',['one','two']),snapshot('ozon-fbs',['other'])]};
 const fields=()=>[...root.querySelectorAll('[data-order-print]')];
 let ok=true;
 const mount=db=>mountSales({root,mode:'prepare',database:db,save:()=>ok});
 const stop=mount(database);
 t.after(()=>window.close());
 assert.equal(root.querySelector('.orders-analytics'),null);
 assert.ok(root.querySelector('#orders-attention'));
 assert.equal(fields().length,3);
 const change=async value=>{const el=fields()[0];el.value=value;await el.onchange();};
 assert.deepEqual([...fields()[0].options].map(option=>option.value),['','printing','printer:p1','done']);
 await change('printer:p1');
 assert.deepEqual(fields().map(el=>el.dataset.stage),['printing','idle','idle']);
 stop();
 const dispose=mount(JSON.parse(JSON.stringify(database)));
 assert.equal(fields()[0].value,'printer:p1');
 assert.equal(fields()[1].value,'');
 await change('done');
 assert.equal(fields()[0].nextElementSibling.textContent,'Bambu Lab · A1');
 ok=false;
 await change('');
 assert.equal(fields()[0].value,'done');
 ok=true;
 await change('');
 assert.equal(fields()[0].value,'');
 dispose();
});

test('analytics has both trends and totals without the preparation table',t=>{
 const {window}=new JSDOM('<main></main>'),root=window.document.querySelector('main');
 const stop=mountSales({root,mode:'report',database:{products:[],orderSnapshots:[]}});
 t.after(()=>{stop();window.close();});
 for(const id of ['orders-statistics','order-trend-title','buyout-title','orders-refresh'])assert.ok(root.querySelector('#'+id),id);
 for(const id of ['orders-attention','orders-table','orders-query'])assert.equal(root.querySelector('#'+id),null);
 root.querySelector('#orders-source').oninput();
});
