import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {monthBefore,clusterOrdersPeriod,loadOzonClusterOrders,mountOzonClusterOrders,summarizeOzonClusters} from '../ozon-cluster-orders.js';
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
  planning:false,root,state,getCredentials:()=>({ozonClient:client,ozonKey:'demo-key'}),getProducts:()=>[{sku:'stand-white',id:'local-stand'}],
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

test('calendar month clamps at month end, including leap years and year changes',()=>{
 assert.equal(monthBefore('2026-12-21'),'2026-11-21');
 assert.equal(monthBefore('2027-01-01'),'2026-12-01');
 assert.equal(monthBefore('2027-03-31'),'2027-02-28');
 assert.equal(monthBefore('2028-03-31'),'2028-02-29');
 assert.equal(monthBefore('2028-05-31'),'2028-04-30');
});

test('desktop clusters refresh on every entry, sum individual shortages and filter only the shipping plan',async t=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.getElementById('root');
 const calls=[];
 let stockCalls=0,amount=5,now='2026-11-15T21:15:00Z',offline=false;
 const orders=(sku,count,cluster='Казань')=>Array.from({length:count},(_,i)=>posting(sku+i,sku+i,cluster,3,sku));
 const dispose=mountOzonClusterOrders({root,getProducts:()=>[{id:'tray-id',sku:'tray',name:'Лоток'}],now:()=>new Date(now),getCredentials:()=>({ozonClient:'123',ozonKey:'key'}),
  request:async(op,credentials,body)=>{
   calls.push({op,body});
   return {postings:op==='ozonFbs'?[...orders('tray',10),posting('another','tray0','Казань',1,'tray'),
    ...orders('single',1),...orders('excess',2),...orders('low',2),...orders('partial',3)]:[]};
  },
  loadStocks:async(_credentials,{photos})=>{
   stockCalls++;
   photos.set('low','https://cdn1.ozone.ru/low.jpg');
   if(offline)throw Error('Нет сети');
   return [stock('1','Казань','tray',3,'Лоток'),stock('1','Казань','tray',amount),stock('1','Казань','single',0),
    stock('1','Казань','excess',20),stock('1','Казань','low',0),stock('1','Казань','partial',1),stock('1','Казань','partial',null)];
  }});
 t.after(()=>{dispose();dom.window.close();});
 const settle=async()=>{await new Promise(r=>setImmediate(r));assert.equal(root.querySelector('[data-clusters-stop]').hidden,true);};
 const reopen=()=>root.dispatchEvent(new dom.window.Event('workshop:report-shown'));
 const fields=root.querySelector('form').elements;
 const row=sku=>[...root.querySelector('[data-copy-sku="'+sku+'"]').closest('tr').querySelectorAll('td')].map(e=>e.textContent);
 const plan=()=>root.querySelector('.cluster-plan');
 await settle();
 assert.deepEqual([fields.from.value,fields.to.value],['2026-10-16','2026-11-16']);
 assert.deepEqual(calls.map(c=>c.op),['ozonFbs','ozonFbo']);
 assert.equal(stockCalls,1);
 assert.deepEqual(calls[0].body.filter,{since:'2026-10-15T21:00:00.000Z',to:'2026-11-16T20:59:59.999Z'});
 assert.deepEqual(row('tray'),['10','8','2']);
 assert.deepEqual(row('excess'),['2','20','0']);
 assert.deepEqual(row('single'),['1','0','1']);
 assert.deepEqual(row('low'),['2','0','2']);
 assert.deepEqual(row('partial'),['3','1 + ?','—']);
 assert.equal(plan().querySelector('h3').textContent,'Казань');
 assert.deepEqual([...plan().querySelectorAll('[data-copy-sku]')].map(el=>el.dataset.copySku).sort(),['low','tray']);
 assert.equal(plan().querySelector('strong').textContent,'4 шт.');
 const shipmentRow=sku=>plan().querySelector('[data-copy-sku="'+sku+'"]').closest('tr');
 assert.deepEqual([...plan().querySelectorAll('thead th')].map(th=>th.textContent),['Товар','Заказы за месяц','Поставить']);
 assert.deepEqual([...shipmentRow('tray').querySelectorAll('td')].map(td=>td.textContent),['10','2 шт.']);
 assert.equal(shipmentRow('tray').querySelector('.table-product-image').dataset.storedPhotoProduct,'tray-id');
 assert.equal(shipmentRow('low').cells[1].textContent,'2');
 assert.equal(shipmentRow('low').querySelector('.table-product-image').dataset.marketplacePhotoUrl,'https://cdn1.ozone.ru/low.jpg');
 fields.from.value='2026-11-01';
 await root.querySelector('form').onsubmit(new dom.window.Event('submit'));
 assert.equal(plan().querySelector('thead th:nth-child(2)').textContent,'Заказы за период');
 assert.match(plan().textContent,/01.11.2026 — 16.11.2026/);
 now='2026-11-16T21:00:00Z';
 amount=7;
 reopen();
 assert.equal(plan(),null);
 await settle();
 assert.deepEqual([fields.from.value,fields.to.value],['2026-10-17','2026-11-17']);
 assert.deepEqual([stockCalls,calls.length],[3,6]);
 assert.deepEqual(row('tray'),['10','10','0']);
 assert.equal(plan().querySelector('strong').textContent,'2 шт.');
 fields.sku.value='single';fields.sku.dispatchEvent(new dom.window.Event('input'));
 assert.equal(plan().querySelector('tbody tr'),null);
 assert.equal(root.querySelector('tfoot .cluster-supply').textContent,'1');
 offline=true;
 reopen();await settle();
 assert.equal(plan(),null);
 assert.equal(root.querySelector('tfoot .cluster-supply').textContent,'—');
 assert.match(root.querySelector('[data-clusters-stocks-status]').textContent,/Нет сети/);
});

test('supplies are not offset by excess stock in another cluster or guessed for unknown products',()=>{
 const rows=[stock('1','Тверь','item',99),stock('2','Москва','item',0),stock('3','Казань','alt',10)];
 const entries=['Москва','Казань','Москва','Казань',''].map((cluster,i)=>({source:'ozon-fbs',orderNumber:String(i),cluster,products:[{sku:'item'},{sku:'unknown'}]}));
 const data=summarizeOzonClusters(entries,rows,{queriedSkus:new Set(['item','alt'])});
 for(const section of data.sections){
  const supply=sku=>section.products.find(p=>p.sku===sku)?.supply;
  if(section.name==='Тверь'){assert.equal(supply('item'),0);continue;}
  assert.equal(supply('unknown'),null);
  assert.equal(supply('item'),section.unnamed?null:2);
 }
 const complete=summarizeOzonClusters(entries.slice(0,4),rows,{sku:'item',queriedSkus:new Set(['item'])});
 assert.equal(complete.supply,4);
});

test('reopening a busy report replaces the old request and never mixes results across dates',async t=>{
 const dom=new JSDOM('<div></div>'),root=dom.window.document.querySelector('div');
 let now='2026-11-16T12:00:00Z',runs=0;
 const dispose=mountOzonClusterOrders({
  root,now:()=>new Date(now),getCredentials:()=>({ozonClient:'123',ozonKey:'demo'}),
  request:async()=>({postings:[posting('p','n','Тверь',1)]}),
  loadStocks:async(_credentials,{signal})=>{
   if(++runs===1)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
   return [stock('1','Тверь','stand-white',signal.aborted?50:0)];
  }
 });
 t.after(()=>{dispose();dom.window.close();});
 now='2026-11-17T12:00:00Z';
 root.dispatchEvent(new dom.window.Event('workshop:report-shown'));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(runs,2);
 assert.equal(root.querySelector('[name=from]').value,'2026-10-17');
 assert.equal(root.querySelector('[name=to]').value,'2026-11-17');
 assert.deepEqual([...root.querySelectorAll('tfoot td')].map(e=>e.textContent),['1','0','1']);
});
