import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {loadOzonFunnel,loadWbFunnel,loadWbFunnelReport,mountSalesFunnel} from '../sales-funnel.js';
import {marketRequest} from '../marketplace-api.js';

const filters={from:'2026-11-01',to:'2026-11-10',sku:'test-sku'};
const wbSelected={
 period:{start:filters.from,end:filters.to},openCount:50,cartCount:12,orderCount:8,buyoutCount:5,
 orderSum:2400,buyoutSum:1500,cancelCount:1,addToWishlist:3,shareOrderPercent:12.7,
 conversions:{addToCartPercent:24,cartToOrderPercent:67,buyoutPercent:83}
};
const wbEntry=(id,name='Подставка')=>({product:{nmId:id,title:name,vendorCode:`sku-${id}`,subjectName:'Товары для дома'},
 statistic:{selected:wbSelected,past:{period:{start:'2026-10-22',end:'2026-10-31'}},
  comparison:{openCountDynamic:25,cartCountDynamic:-20,conversions:{addToCartPercent:-3}}}});
const wbReport={data:{currency:'RUB',products:[wbEntry(42)]}};
const ozonRow=(id,metrics)=>({dimensions:[{id}],metrics});

test('funnel endpoints use their official read-only routes and seller credentials',async()=>{
 const credentials={wbToken:'test-wb',ozonKey:'test-ozon',ozonClient:'91'};
 for(const [market,operation,expected] of [
  ['wb','salesFunnel','https://seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products'],
  ['ozon','salesFunnel','https://api-seller.ozon.ru/v1/analytics/data'],
  ['ozon','sellerInfo','https://api-seller.ozon.ru/v1/seller/info']
 ]){
  await marketRequest(market,operation,credentials,{},async (url,request)=>{
   assert.equal(url,expected);
   assert.equal(request.method,'POST');
   assert.equal(request.redirect,'error');
   assert.equal(request.headers.Authorization,market==='wb'?'test-wb':undefined);
   assert.equal(request.headers['Api-Key'],market==='ozon'?'test-ozon':undefined);
   return Response.json({});
  });
 }
});

test('WB resolves the exact article and reports date-specific funnel totals',async()=>{
 const wb=await loadWbFunnel(filters,async (operation,body)=>{
  if(operation==='list'){
   assert.equal(body.settings.filter.textSearch,filters.sku);
   return {cards:[{vendorCode:'test-sku-other',nmID:43},{vendorCode:filters.sku,nmID:42}]};
  }
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.nmIds,[42]);
  assert.deepEqual(body.selectedPeriod,{start:filters.from,end:filters.to});
  return wbReport;
 });
 assert.deepEqual(wb.ids,['42']);
 assert.deepEqual(wb.totals,{
  opens:50,cart:12,wishlist:3,ordered:8,orderSum:2400,bought:5,buyoutSum:1500,cancelled:1,cancelSum:null,
  share:12.7,cartRate:24,orderRate:67,buyoutRate:83
 });
 const missing=await loadWbFunnel(filters,async operation=>operation==='list'?
  {cards:[{vendorCode:filters.sku,nmID:43}]}:wbReport);
 assert.equal(missing.totals,null);
});

test('WB combines buyouts and cancellations when computing the rate across listings',async()=>{
 const first=wbEntry(42),second=wbEntry(43);
 second.statistic.selected={...wbSelected,buyoutCount:1,cancelCount:5};
 const report=await loadWbFunnel(filters,async operation=>operation==='list'?
  {cards:[{vendorCode:filters.sku,nmID:42},{vendorCode:filters.sku,nmID:43}]}:
  {data:{currency:'RUB',products:[first,second]}});
 assert.equal(report.totals.ordered,16);
 assert.equal(report.totals.buyoutRate,50);
});

test('WB reads all funnel report pages with the immediately preceding period',async()=>{
 const requests=[],waits=[];
 const first=Array.from({length:1000},(_,i)=>wbEntry(i+1));
 const report=await loadWbFunnelReport(filters,async (operation,body)=>{
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.nmIds,[]);
  assert.deepEqual(body.pastPeriod,{start:'2026-10-22',end:'2026-10-31'});
  assert.deepEqual(body.orderBy,{field:'orderCount',mode:'desc'});
  requests.push(body.offset);
  return {data:{currency:'RUB',products:body.offset===0?first:[wbEntry(1001)]}};
 },{pause:async (_,ms)=>waits.push(ms)});
 assert.deepEqual(requests,[0,1000]);
 assert.deepEqual(waits,[20000]);
 assert.equal(report.rows.length,1001);
 assert.equal(report.rows.at(-1).sku,'sku-1001');
 assert.equal(report.rows.at(-1).comparison.cartCountDynamic,-20);
});

test('funnel automatically loads and groups WB listings without a selection and retains the report after a failed refresh',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const entries=Array.from({length:41},(_,i)=>wbEntry(i+1,[0,2].includes(i)?'<Подставка>':`Товар ${i+1}`));
 const state={filters:{...filters,productId:''}};
 let fail=false,completeDateChange;
 const dateChange=new Promise(resolve=>{completeDateChange=resolve;});
 const requests=[];
 const dispose=mountSalesFunnel({
  root,state,getCredentials:()=>({wbToken:'test-wb'}),
  getProducts:()=>[{id:'sku-1',sku:'sku-1',name:'<Подставка>'},{id:'sku-3',sku:'sku-3',name:'<Подставка>'}],
  now:()=>new Date('2026-11-20T12:00:00Z'),
  request:async(market,operation,credentials,body)=>{
   assert.equal(market,'wb');
   assert.equal(operation,'salesFunnel');
   assert.deepEqual(body.nmIds,[]);
   requests.push(body.selectedPeriod);
   if(fail)throw Error('WB временно недоступен');
   if(body.selectedPeriod.start==='2026-11-02')completeDateChange();
   if(body.selectedPeriod.start!==filters.from)return {data:{currency:'RUB',products:[]}};
   return {data:{currency:'RUB',products:entries}};
  }
 });
 const form=root.querySelector('form');
 const report=root.querySelector('[data-wb-funnel-results]');
 assert.equal(root.querySelector('#funnel-product-name').textContent,'Все товары WB');
 await new Promise(setImmediate);
 assert.deepEqual(requests,[{start:filters.from,end:filters.to}]);
 assert.equal(report.hidden,false);
 assert.match(report.textContent,/22\.10\.2026 — 31\.10\.2026/);
 assert.equal(report.querySelectorAll('tbody th[scope="row"]').length,40);
 assert.equal(report.querySelector('th[scope="rowgroup"]').textContent,'<Подставка>');
 assert.deepEqual([...report.querySelector('tbody').querySelectorAll('[data-copy-sku]')].map(button=>button.dataset.copySku),['sku-1','sku-3']);
 const firstRow=report.querySelector('th[scope="row"]').closest('tr');
 assert.match(firstRow.textContent,/12,7 %/);
 assert.match(firstRow.textContent,/\+25 %/);
 assert.match(firstRow.textContent,/-3 п\. п\./);
 assert.ok(report.querySelector('[data-copy-sku="sku-1"]'));
 report.querySelector('[data-wb-funnel-page="1"]').click();
 assert.equal(report.querySelectorAll('tbody tr').length,1);
 assert.match(report.querySelector('tbody tr').textContent,/sku-41/);
 fail=true;
 await form.onsubmit({preventDefault(){}});
 assert.match(root.querySelector('.analytics-status').textContent,/временно недоступен/);
 assert.match(report.querySelector('tbody tr').textContent,/sku-41/);
 fail=false;
 form.elements.from.value='2026-11-02';form.onchange();
 assert.equal(report.hidden,true);
 await dateChange;
 await new Promise(setImmediate);
 assert.equal(report.hidden,false);
 assert.equal(requests.at(-1).start,'2026-11-02');
 assert.match(report.textContent,/02\.11\.2026 — 10\.11\.2026/);
 dispose();
 dom.window.close();
});

test('Ozon uses every matching SKU once and does not substitute unreported values',async()=>{
 const ozon=await loadOzonFunnel(filters,async (operation,body)=>{
  if(operation==='sellerInfo')return {subscription:{type:'PREMIUM_PRO'}};
  if(operation==='info')return {items:[{offer_id:filters.sku,sources:[{sku:111},{sku:222},{sku:222}]}]};
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.dimension,['sku']);
  assert.deepEqual(body.metrics,['ordered_units','hits_view_search','hits_view_pdp','hits_tocart','delivered_units','returns']);
  return {result:{data:[ozonRow('111',[7,60,22,6,5,0]),ozonRow('222',[3,40,12,null,2,1]),ozonRow('333',[99,999,999,999,99,99])]}};
 });
 assert.deepEqual(ozon.ids,['111','222']);
 assert.deepEqual(ozon.totals,{ordered:10,impressions:100,opens:34,cart:null,delivered:7,returned:1});
 assert.ok(!('bought' in ozon.totals));
});

test('Ozon without a qualifying subscription requests only basic counts',async()=>{
 const basic=await loadOzonFunnel(filters,async (operation,body)=>{
  if(operation==='sellerInfo')return {subscription:{type:'PREMIUM'}};
  if(operation==='info')return {items:[{offer_id:filters.sku,sources:[{sku:111}]}]};
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.filters,[{key:'sku',op:'EQ',value:'111'}]);
  assert.deepEqual(body.metrics,['ordered_units']);
  return {result:{data:[ozonRow('111',[0])]}};
 });
 assert.deepEqual(basic.totals,{ordered:0});
 assert.match(basic.note,/Premium Plus/);
});

test('funnel uses the chosen catalogue product and keeps resolved IDs when analytics fails',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const dialogPrototype=dom.window.HTMLDialogElement.prototype;
 dialogPrototype.showModal=function(){this.open=true;};
 dialogPrototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
 const products=[
  {id:'first',sku:'other-sku',name:'Другой товар',productGroup:'Органайзеры'},
  {id:'selected',sku:filters.sku,name:'Шаблон',variantNote:'Чёрный',productGroup:'Шаблоны'},
  {id:'no-sku',sku:' ',name:'Без артикула'}
 ];
 let requestCount=0;
 const dispose=mountSalesFunnel({
  root,getCredentials:()=>({wbToken:'test-wb',ozonClient:'91',ozonKey:'test-ozon'}),onOpenApi:()=>{},
  state:{filters:{...filters,productId:products[1].id}},getProducts:()=>products,
  now:()=>new Date('2026-11-20T12:00:00Z'),
  request:async (market,operation,_credentials,body)=>{
   requestCount++;
   if(operation==='list'){
    assert.equal(body.settings.filter.textSearch,filters.sku);
    return {cards:[{vendorCode:filters.sku,nmID:42}]};
   }
   if(market==='wb'&&body.nmIds.length===0)return wbReport;
   if(market==='wb')throw Error('HTTP 403 <test-wb>');
   if(operation==='sellerInfo')return {subscription:{type:'PREMIUM_PLUS'}};
   if(operation==='info'){
    assert.deepEqual(body.offer_id,[filters.sku]);
    return {items:[{offer_id:filters.sku,sources:[{sku:111}]}]};
   }
   assert.deepEqual(body.filters,[{key:'sku',op:'EQ',value:'111'}]);
   return {result:{data:[ozonRow('111',[13,140,39,20,9,0])]}};
  }
 });
 const form=root.querySelector('form');
 const picker=form.querySelector('[data-funnel-product]');
 assert.equal(picker.textContent,'Шаблон · Чёрный · test-sku');
 assert.equal(form.querySelector('select,input[name="wbId"],input[name="ozonIds"]'),null);
 picker.click();
 let dialog=dom.window.document.querySelector('dialog[open]');
 assert.deepEqual([...dialog.querySelectorAll('legend')].map(item=>item.textContent),['Органайзеры · 1','Шаблоны · 1']);
 assert.equal(dialog.querySelector('input:checked').value,'selected');
 const search=dialog.querySelector('input[type=search]');
 search.value='ДРУГОЙ other-sku';
 search.dispatchEvent(new dom.window.Event('input'));
 assert.equal(dialog.querySelector('fieldset[hidden] legend').textContent,'Шаблоны · 1');
 dialog.querySelector('input[value=first]').click();
 dialog.querySelector('button[type=button]').click();
 assert.equal(picker.textContent,'Шаблон · Чёрный · test-sku');
 assert.equal(dom.window.document.activeElement,picker);
 assert.equal(requestCount,0);
 await form.onsubmit({preventDefault(){}});
 assert.match(root.querySelector('[data-funnel-status=wb]').textContent,/403 <\[скрыто\]>/);
 assert.match(root.querySelector('[data-funnel-status=ozon]').textContent,/Доставленные товары/);
 assert.match(root.querySelector('[data-funnel-ids=wb]').textContent,/42/);
 assert.match(root.querySelector('[data-funnel-ids=ozon]').textContent,/111/);
 const ordered=[...root.querySelectorAll('tbody tr')].find(row=>row.querySelector('th').textContent==='Заказали, шт.');
 assert.deepEqual([...ordered.querySelectorAll('td')].map(cell=>cell.textContent),['—','13']);
 assert.equal(form.querySelector('button[type=submit]').disabled,false);
 picker.click();
 dialog=dom.window.document.querySelector('dialog[open]');
 dialog.querySelector('input[value=first]').click();
 dialog.querySelector('button[type=submit]').click();
 assert.equal(picker.textContent,'Другой товар · other-sku');
 assert.equal(root.querySelector('table'),null);
 picker.click();
 dialog=dom.window.document.querySelector('dialog[open]');
 assert.equal(dialog.querySelector('input:checked').value,'first');
 dialog.querySelector('input[value=""]').click();
 dialog.querySelector('button[type="submit"]').click();
 await new Promise(setImmediate);
 assert.equal(picker.textContent,'Все товары WB');
 assert.equal(root.querySelector('[data-wb-funnel-results]').hidden,false);
 assert.equal(root.querySelector('[data-funnel-results]').textContent,'');
 picker.click();
 dispose();
 assert.equal(dom.window.document.querySelector('dialog'),null);
 dom.window.close();
});
