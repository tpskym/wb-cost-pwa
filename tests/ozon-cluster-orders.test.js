import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {clusterOrdersPeriod,loadOzonClusterOrders,mountOzonClusterOrders,summarizeOzonClusters} from '../ozon-cluster-orders.js';
import {installSkuCopy} from '../sku-copy.js';

const today='2026-11-16';
const period=clusterOrdersPeriod('2026-11-01',today,today);
const posting=(number,order,cluster,quantity,offer='stand-white')=>({
 posting_number:number,order_number:order,in_process_at:'2026-11-05T08:00:00Z',
 financial_data:{cluster_to:cluster},products:[{offer_id:offer,quantity}]
});
const stock=(clusterId,clusterName,sku,available,name=sku)=>({clusterId,clusterName,sku,name,available});

test('cluster orders read all requested Ozon pages and count split orders once per destination',async()=>{
 const root=posting('10-1-1','10-1','Москва, МО и Дальние регионы',2);
 const part=posting('10-1-2','10-1','Москва, МО и Дальние регионы',1);
 const unrelated=posting('11-1-1','11-1','Тверь',7,'stand-black');
 const old={...posting('12-1-1','12-1','Казань',1),in_process_at:'2026-10-31T20:59:00Z'};
 const calls=[];
 const data=[
  {postings:[root,part,old],cursor:'next',has_next:true},
  {postings:[part,posting('20-1-1','20-1','',1)],has_next:false},
  {postings:[posting('10-1-3','10-1','Казань',3),unrelated],has_next:false}
 ];
 const rows=await loadOzonClusterOrders(period,'all',async(operation,body)=>{calls.push({operation,body});return data.shift();},{pause:async()=>{}});
 assert.deepEqual(calls.map(call=>[call.operation,call.body.cursor]),[['ozonFbs',''],['ozonFbs','next'],['ozonFbo','']]);
 assert.ok(calls.every(call=>call.body.with.financial_data===true));
 assert.equal(calls[0].body.filter.since,'2026-10-31T21:00:00.000Z');
 assert.throws(()=>clusterOrdersPeriod('2026-11-31',today,today),/корректный период/);
 const stockRows=[
  stock('1','Москва,  МО и дальние регионы','stand-white',5),
  stock('1','Москва,  МО и дальние регионы','stand-white',2),
  stock('1','Москва,  МО и дальние регионы','stand-white',null),
  stock('1','Москва,  МО и дальние регионы','stand-green',3),
  stock('2','Казань','stand-white',0)
 ];
 const report=summarizeOzonClusters(rows,stockRows,{sku:'stand-white'});
 assert.equal(report.orders,2);
 assert.equal(report.available,7);
 assert.equal(report.partial,true);
 assert.deepEqual(report.sections.map(section=>[section.name,section.orders,section.available,section.partial,section.products[0].orders]),[
  ['Казань',1,0,false,1],
  ['Москва,  МО и дальние регионы',1,7,true,1],
  ['Кластер доставки не указан',1,null,false,1]
 ]);
 const fbo=summarizeOzonClusters(rows,stockRows,{sku:'stand-white',scheme:'fbo'});
 assert.equal(fbo.orders,1);
 assert.equal(fbo.sections.find(section=>section.available===7).orders,0);
 const moscow=summarizeOzonClusters(rows,stockRows).sections.find(section=>section.available===10);
 assert.deepEqual(moscow.products.map(product=>[product.sku,product.orders,product.available]),[
  ['stand-green',0,3],['stand-white',1,7]
 ]);
});

test('cluster report refreshes current stock on date changes and retains each source after a failed refresh',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const dialogType=dom.window.HTMLDialogElement;
 dialogType.prototype.showModal=function(){this.open=true;};
 dialogType.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
 const copied=[];
 const disposeCopy=installSkuCopy(dom.window.document,{writeClipboard:async sku=>copied.push(sku)});
 const state={};
 let client='123',calls=0,stockCalls=0,orderFailed=false,stockFailed=false,stockQuantity=5;
 const options={
  root,state,getCredentials:()=>({ozonClient:client,ozonKey:'demo-key'}),getProducts:()=>[{sku:'stand-white',id:'local-stand'}],
  now:()=>new Date('2026-11-16T12:00:00Z'),
  request:async operation=>{
   calls++;
   if(orderFailed)throw Error('Ozon временно недоступен.');
   return {postings:[operation==='ozonFbs'?posting('1-1-1','1-1','Тверь',1):
    posting('2-1-1','2-1','<Казань>',3,'stand-black')],has_next:false};
  },
  loadStocks:async()=>{
   stockCalls++;
   if(stockFailed)throw Error('Остатки временно недоступны.');
   return [stock('1','<Казань>','stand-black',stockQuantity,'Подставка'),stock('2','Самара','stand-green',4)];
  },
 };
 const dispose=mountOzonClusterOrders(options);
 const form=root.querySelector('form'),fields=form.elements;
 const loadOrders=()=>form.onsubmit(new dom.window.Event('submit',{cancelable:true}));
 const loadStocks=()=>root.querySelector('[data-clusters-stocks]').onclick();
 const totals=()=>[...root.querySelectorAll('tfoot td')].map(cell=>cell.textContent);
 await loadOrders();
 const table=root.querySelector('table');
 assert.equal(calls,2);
 assert.equal(stockCalls,1);
 assert.deepEqual(totals(),['2','9']);
 assert.equal(table.querySelector('tbody tr th').textContent,'<Казань>');
 assert.match(table.querySelector('tbody').textContent,/Подставка/);
 assert.match(table.textContent,/Самара/);
 assert.doesNotMatch(table.innerHTML,/<Казань>/);

 fields.scheme.value='fbo';fields.scheme.dispatchEvent(new dom.window.Event('change'));
 root.querySelector('[data-clusters-pick-sku]').click();
 const picker=dom.window.document.querySelector('dialog');
 assert.ok(picker.querySelector('[data-stored-photo-product="local-stand"]'));
 assert.ok(picker.querySelector('[data-stored-photo-sku="stand-black"]'));
 const search=picker.querySelector('input[type="search"]');
 search.value='Подставка';search.dispatchEvent(new dom.window.Event('input'));
 assert.deepEqual([...picker.querySelectorAll('label:not([hidden]) input[type="radio"]')].map(input=>input.value),['stand-black']);
 picker.querySelector('input[value="stand-black"]').click();
 picker.querySelector('form').onsubmit(new dom.window.Event('submit',{cancelable:true}));
 assert.equal(fields.sku.value,'stand-black');
 assert.equal(picker.isConnected,false);
 assert.deepEqual(totals(),['1','5']);
 const copy=root.querySelector('[data-copy-sku="stand-black"]');
 assert.equal(copy.getAttribute('aria-label'),'Скопировать артикул stand-black');
 copy.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
 await Promise.resolve();
 assert.deepEqual(copied,['stand-black']);
 assert.match(copy.textContent,/Скопировано/);
 assert.equal(calls,2);
 fields.from.value='2026-11-17';await fields.from.onchange();
 assert.equal(stockCalls,1);
 stockQuantity=6;
 fields.from.value='2026-11-06';const autoRefresh=fields.from.onchange();
 assert.deepEqual(totals(),['—','5']);
 assert.equal(stockCalls,2);
 assert.equal(fields.to.disabled,false);
 fields.to.value='2026-11-15';await fields.to.onchange();
 await autoRefresh;
 assert.deepEqual(totals(),['—','6']);
 assert.equal(calls,2);
 await loadOrders();
 assert.deepEqual(totals(),['0','6']);
 assert.equal(stockCalls,2);
 stockQuantity=7;
 await loadStocks();
 assert.equal(calls,3);
 assert.deepEqual(totals(),['0','7']);
 stockFailed=true;
 await loadStocks();
 assert.match(root.querySelector('[data-clusters-stocks-status]').textContent,/временно недоступны/);
 assert.deepEqual(totals(),['0','7']);
 orderFailed=true;
 await loadOrders();
 assert.match(root.querySelector('[data-clusters-orders-status]').textContent,/временно недоступен/);
 assert.deepEqual(totals(),['0','7']);
 assert.match(root.querySelector('tbody').textContent,/<Казань>/);
 dispose();
 client='456';
 const disposeNew=mountOzonClusterOrders(options);
 assert.equal(root.querySelector('table'),null);
 assert.equal(root.querySelector('[name="sku"]').value,'stand-black');
 disposeNew();
 disposeCopy();
 dom.window.close();
});

test('stopping a cluster report aborts before publishing a partial result',async()=>{
 const controller=new AbortController();
 await assert.rejects(loadOzonClusterOrders(period,'all',async()=>{
  controller.abort();
  return {postings:[posting('1-1-1','1-1','Тверь',1)],has_next:false};
 },{signal:controller.signal}),{name:'AbortError'});
});
