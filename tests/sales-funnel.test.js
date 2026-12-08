import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {loadOzonFunnel,loadWbFunnel,loadWbFunnelReport,loadWbDailyFunnel,mountSalesFunnel} from '../sales-funnel.js';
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
const ozonRow=(day,metrics,sku)=>({dimensions:sku?[{id:sku},{id:day}]:[{id:day}],metrics});
const clicksColumn=report=>[...report.querySelectorAll('thead th')].findIndex(cell=>cell.textContent==='Кликов на заказ');

test('funnel endpoints use their official read-only routes and seller credentials',async()=>{
 const credentials={wbToken:'test-wb',ozonKey:'test-ozon',ozonClient:'91'};
 for(const [market,operation,expected] of [
  ['wb','salesFunnel','https://seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products'],
  ['wb','salesFunnelHistory','https://seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products/history'],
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
 const report=await loadWbFunnelReport({...filters,sku:''},async (operation,body)=>{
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
 entries.at(-1).statistic.selected={...wbSelected,orderCount:0};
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
 const report=root.querySelector('[data-funnel-results]');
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
 assert.equal(firstRow.cells[clicksColumn(report)].textContent,'6,25');
 assert.ok(report.querySelector('[data-copy-sku="sku-1"]'));
 report.querySelector('[data-wb-funnel-page="1"]').click();
 assert.equal(report.querySelectorAll('tbody tr').length,1);
 assert.match(report.querySelector('tbody tr').textContent,/sku-41/);
 assert.equal(report.querySelector('tbody tr').cells[clicksColumn(report)].textContent,'—');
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

test('WB combines recent history with earlier daily statistics and calculates the period total',async()=>{
 const requests=[];
 const report=await loadWbDailyFunnel({from:'2026-11-01',to:'2026-11-03',firstHistoryDay:'2026-11-02'},async(operation,body)=>{
  requests.push(operation);
  if(operation==='salesFunnelHistory'){
   assert.deepEqual(body.nmIds,[42]);
   assert.deepEqual(body.selectedPeriod,{start:'2026-11-02',end:'2026-11-03'});
   return [{product:{nmId:42},currency:'RUB',history:[
    {date:'2026-11-02',openCount:10,cartCount:2,orderCount:1,orderSum:300,buyoutCount:1,buyoutSum:300,addToWishlistCount:1},
    {date:'2026-11-03',openCount:40,cartCount:4,orderCount:3,orderSum:900,buyoutCount:2,buyoutSum:600,addToWishlistCount:2}
   ]}];
  }
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.selectedPeriod,{start:'2026-11-01',end:'2026-11-01'});
  const product=wbEntry(42);
  product.statistic.selected={...wbSelected,period:body.selectedPeriod};
  return {data:{currency:'RUB',products:[product]}};
 },{summary:{rows:[{id:'42'}],currency:'RUB'}});
 assert.deepEqual(requests,['salesFunnelHistory','salesFunnel']);
 assert.deepEqual(report.days.map(day=>day.totals.ordered),[8,1,3]);
 assert.equal(report.totals.orderSum,3600);
 assert.equal(report.totals.wishlist,6);
 assert.equal(report.totals.cartRate,18);
 assert.equal(report.totals.cancelled,null);
});

test('Ozon groups multiple matching SKUs by day without inserting missing values',async()=>{
 const ozon=await loadOzonFunnel(filters,async (operation,body)=>{
  if(operation==='sellerInfo')return {subscription:{type:'PREMIUM_PRO'}};
  if(operation==='info')return {items:[{offer_id:filters.sku,sources:[{sku:111},{sku:222},{sku:222}]}]};
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.dimension,['sku','day']);
  assert.deepEqual(body.metrics,['ordered_units','revenue','hits_view_search','hits_view_pdp','hits_tocart','delivered_units','returns','cancellations']);
  return {result:{data:[
   ozonRow('2026-11-01',[7,2100,60,22,6,5,0,1],'111'),ozonRow('2026-11-01',[3,900,40,12,null,2,1,0],'222'),
   ozonRow('2026-11-02',[1,350,10,3,2,1,0,0],'222'),ozonRow('2026-11-01',[99,999,999,999,999,99,99,99],'333')
  ]}};
 });
 assert.deepEqual(ozon.ids,['111','222']);
 assert.equal(ozon.days[0].totals.ordered,10);
 assert.equal(ozon.days[1].totals.ordered,1);
 assert.equal(ozon.days[2].totals,null);
 assert.deepEqual(ozon.totals,{ordered:11,orderSum:3350,impressions:110,opens:37,cart:null,delivered:8,returned:1,cancelled:1});
});

test('Ozon uses basic daily metrics for the whole assortment without a qualifying subscription',async()=>{
 const basic=await loadOzonFunnel({...filters,sku:''},async (operation,body)=>{
  if(operation==='sellerInfo')return {subscription:{type:'PREMIUM'}};
  assert.equal(operation,'salesFunnel');
  assert.deepEqual(body.filters,[]);
  assert.deepEqual(body.dimension,['day']);
  assert.deepEqual(body.metrics,['ordered_units','revenue']);
  return {result:{data:[ozonRow('2026-11-01',[0,0])]}};
 });
 assert.deepEqual(basic.totals,{ordered:0,orderSum:0});
 assert.deepEqual(basic.ids,[]);
});

test('funnel switches between product and daily WB data and the separate Ozon tab',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const dialogPrototype=dom.window.HTMLDialogElement.prototype;
 dialogPrototype.showModal=function(){this.open=true;};
 dialogPrototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
 const products=[
  {id:'first',sku:'other-sku',name:'Другой товар',productGroup:'Органайзеры'},
  {id:'selected',sku:filters.sku,name:'Шаблон',variantNote:'Чёрный',productGroup:'Шаблоны'}
 ];
 const requests=[];
 const dates={start:'2026-11-09',end:'2026-11-10'};
 const previousDates={start:'2026-11-07',end:'2026-11-08'};
 const product=wbEntry(42);
 product.product.vendorCode=filters.sku;
 product.statistic.selected={...wbSelected,period:dates};
 product.statistic.past={period:previousDates};
 const otherProduct=wbEntry(43);
 otherProduct.statistic.selected={...wbSelected,period:dates};
 const settled=()=>new Promise(setImmediate);
 const dispose=mountSalesFunnel({
  root,getCredentials:()=>({wbToken:'test-wb',ozonClient:'91',ozonKey:'test-ozon'}),onOpenApi:()=>{},
  state:{filters:{from:dates.start,to:dates.end,productId:'selected'}},getProducts:()=>products,
  now:()=>new Date('2026-11-10T12:00:00Z'),
  request:async(market,operation,_credentials,body)=>{
   requests.push([market,operation]);
   if(operation==='list'){
    return {cards:[{vendorCode:filters.sku,nmID:42},{vendorCode:'test-sku-other',nmID:43}]};
   }
   if(operation==='salesFunnelHistory'){
    assert.deepEqual(body.nmIds,[42]);
    return [{product:{nmId:42},currency:'RUB',history:[
     {date:dates.start,openCount:10,cartCount:2,orderCount:1,orderSum:300,buyoutCount:1},
     {date:dates.end,openCount:40,cartCount:4,orderCount:3,orderSum:900,buyoutCount:2}
    ]}];
   }
   if(market==='wb'){
    assert.deepEqual(body.nmIds,requests.filter(([platform,op])=>platform==='wb'&&op==='salesFunnel').length===1?[42]:[]);
    assert.deepEqual(body.pastPeriod,previousDates);
    return {data:{currency:'RUB',products:[product,otherProduct]}};
   }
   if(operation==='sellerInfo')return {subscription:{type:'PREMIUM'}};
   if(operation==='info')return {items:[{offer_id:filters.sku,sources:[{sku:111}]}]};
   assert.deepEqual(body.filters,[{key:'sku',op:'EQ',value:'111'}]);
   return {result:{data:[ozonRow(dates.start,[13,140], '111'),ozonRow(dates.end,[2,22], '111')]}};
  }
 });
 const picker=root.querySelector('[data-funnel-product]'),result=root.querySelector('[data-funnel-results]');
 const selectedTab=()=>root.querySelector('[role="tab"][aria-selected="true"]').textContent;
 await settled();
 assert.equal(selectedTab(),'WB');
 assert.match(result.textContent,/Этапы воронки продаж WB/);
 assert.match(result.textContent,/Сравнение с 07\.11\.2026 — 08\.11\.2026/);
 const selectedRows=result.querySelectorAll('tbody tr');
 assert.equal(selectedRows.length,1);
 assert.match(selectedRows[0].textContent,/test-sku/);
 assert.equal(selectedRows[0].cells[clicksColumn(result)].textContent,'6,25');
 assert.match(selectedRows[0].textContent,/\+25 %/);
 assert.equal(requests.some(([market])=>market==='ozon'),false);
 root.querySelector('[data-funnel-view="days"]').click();
 await settled();
 assert.match(result.textContent,/Воронка WB по дням/);
 assert.match(result.querySelector('tfoot').textContent,/Итого за период/);
 assert.match(result.querySelector('tfoot').textContent,/1\s200/);
 assert.deepEqual([...result.querySelectorAll('tbody tr')].map(row=>row.cells[clicksColumn(result)].textContent),['10','13,333']);
 assert.equal(result.querySelector('tfoot tr').cells[clicksColumn(result)].textContent,'12,5');
 root.querySelector('[data-funnel-market="ozon"]').click();
 await settled();
 assert.equal(selectedTab(),'Ozon');
 assert.equal(root.querySelector('[data-funnel-wb-views]').hidden,true);
 assert.match(result.textContent,/Воронка Ozon по дням/);
 assert.deepEqual([...result.querySelectorAll('tfoot td')].map(cell=>cell.textContent),['15','—','162 ₽']);
 assert.ok(!result.textContent.includes('WB'));
 const count=requests.length;
 root.querySelector('[data-funnel-market="wb"]').click();
 assert.equal(requests.length,count);
 assert.match(result.textContent,/Воронка WB по дням/);
 root.querySelector('[data-funnel-view="products"]').click();
 picker.click();
 const dialog=dom.window.document.querySelector('dialog[open]');
 assert.equal(dialog.querySelector('input:checked').value,'selected');
 dialog.querySelector('input[value=""]').click();
 dialog.querySelector('button[type="submit"]').click();
 await settled();
 assert.equal(picker.textContent,'Все товары WB');
 assert.match(result.textContent,/Этапы воронки продаж WB/);
 assert.equal(result.querySelectorAll('tbody th[scope="row"]').length,2);
 picker.click();
 dispose();
 assert.equal(dom.window.document.querySelector('dialog'),null);
 dom.window.close();
});
