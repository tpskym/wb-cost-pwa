import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {indexedDB} from 'fake-indexeddb';
import {blankProduct} from '../calc.js';
import {normalizePrice} from '../marketplace-prices.js';

const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const rate=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const updatedAt='2026-12-09T08:30:00Z';
const wb=(sku,id,sizes)=>({nmID:id,vendorCode:sku,discount:20,sizes,currencyIsoCode4217:'RUB'});
const ozon=(sku,id,minimum)=>({offer_id:sku,product_id:id,price:{price:380,marketing_seller_price:310,min_price:minimum,currency_code:'RUB'}});

function item(sku){
 const product={...blankProduct(),sku,name:'Товар '+sku,tax:6};
 for(const key of Object.keys(product.values))product.values[key]=0;
 Object.assign(product.values,{box:100,outer:20,capacity:2,yield:1,printerLife:1,labelCount:1,bubbleYield:1,volume:1,buyout:100});
 product.marketplaces={wb:{price:500,payout:null,tax:null},ozon:{price:380,payout:null,tax:null}};
 product.marketplaceLogistics={
  wb:{commission:25,commissionOverride:20,acquiring:3,delivery:12,deliveryOverride:10,buyout:100},
  ozon:{commissionFbo:15,commissionFbs:20,acquiring:5,fbo:10,fbs:20,buyout:100}
 };
 return product;
}

test('analytics uses the right seller prices and reports profit per unit and as a share of cost',async()=>{
 const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://tpskym.github.io/wb-cost-pwa/#analytics'});
 const {window}=dom,{document}=window;
 Object.assign(globalThis,{document,window,localStorage:window.localStorage,location:window.location,history:window.history,indexedDB});
 window.scrollTo=()=>{};
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 const products=[item('A1'),item('A2'),item('A3'),item('A4')];
 products[3].values=blankProduct().values;
 products[2].marketplaceLogistics.ozon.fbsToSortingCenter=0;
 products[2].marketplaceLogistics.ozon.fboInbound=0;
 Object.assign(products[2].values,{outer:15,capacity:20,outerLabels:2,labelPack:1.5,labelPrinter:50,labelLife:100});
 products[2].marketplaceCardPrices={
  wb:{sku:'A3',base:450,sale:360,differentSizePrices:false},ozon:{sku:'A3',sale:370,minimum:190}
 };
 const regular=wb('A1',42,[{price:500,discountedPrice:400,clubDiscountedPrice:350}]);
 const bySize=wb('A2',43,[{price:500,discountedPrice:400},{price:600,discountedPrice:480}]);
 const database={schema:1,id:'price-profit-tests',revision:0,updatedAt,products,templates:[],priceSnapshots:[
  {market:'wb',updatedAt,rows:[regular,bySize].map(item=>normalizePrice('wb',item))},
  {market:'ozon',updatedAt,rows:[ozon('A1',10,200),ozon('A2',11,0)].map(item=>normalizePrice('ozon',item))}
 ]};
 localStorage.setItem('workshop-db-v1',JSON.stringify(database));
 localStorage.setItem('workshop-marketplace-keys-v1',JSON.stringify({wbToken:'fixture-token',ozonClient:'42',ozonKey:'fixture-ozon'}));
 const originalFetch=globalThis.fetch;
 try{
 localStorage.setItem('workshop-direct-v1','1'); // This scenario exercises the desktop fallback.
  await import('../app.js');
  document.querySelector('[data-analytics-report="price-profit"]').click();
  const report=document.querySelector('[data-analytics-report-panel="price-profit"]');
  assert.equal(report.hidden,false);
  const row=sku=>[...report.querySelectorAll('tbody tr')].find(row=>row.querySelector('[data-copy-sku]')?.dataset.copySku===sku);
  const values=(sku,market)=>[...row(sku).querySelectorAll('td')[market].querySelectorAll('dd')].map(cell=>cell.textContent);
  assert.deepEqual(values('A1',0),[money.format(400),money.format(110),money.format(154),rate.format(1.4)]);
  assert.deepEqual(values('A1',1),[money.format(200),money.format(105),money.format(13),rate.format(13/105)]);
  assert.deepEqual(values('A2',0),['—',money.format(110),'—','—']);
  assert.deepEqual(values('A2',1),['—',money.format(105),'—','—']);
  assert.match(row('A2').textContent,/Цена зависит от размера/);
  assert.match(row('A2').textContent,/Минимальная цена не задана/);
  assert.equal(values('A3',0)[0],money.format(360));
  assert.deepEqual(values('A3',1),[money.format(190),money.format(100),money.format(11.10),rate.format(11.10/100)]);
  assert.deepEqual(values('A4',1),['—','—','—','—']);

  const scheme=report.querySelector('[data-price-report-scheme]');
  scheme.value='warehouse';
  scheme.dispatchEvent(new window.Event('change'));
  assert.deepEqual(values('A1',0),[money.format(400),money.format(110),money.format(142),rate.format(142/110)]);
  assert.deepEqual(values('A1',1),[money.format(200),money.format(117),money.format(21),rate.format(21/117)]);
  assert.deepEqual(values('A3',1),[money.format(190),money.format(100.95),money.format(29.65),rate.format(29.65/100.95)]);
  assert.deepEqual(values('A4',1),['—','—','—','—']);
  const picker=report.querySelector('[data-price-report-product]');
  assert.equal(picker.textContent.trim(),'Все товары');
  picker.click();
  let dialog=document.querySelector('dialog[open]');
  const search=dialog.querySelector('input[type="search"]');
  search.value='A1';
  search.dispatchEvent(new window.Event('input'));
  assert.equal(dialog.querySelector('input[value="A2"]').closest('label').hidden,true);
  dialog.querySelector('input[value="A1"]').click();
  dialog.querySelector('form').onsubmit({preventDefault(){}});
  assert.equal(document.activeElement,picker);
  assert.match(picker.textContent,/Товар A1/);
  assert.equal(report.querySelectorAll('tbody tr').length,1);

  const requests=[];
  globalThis.fetch=async (input,options)=>{
   const url=new URL(input);
   requests.push([url.pathname,options.method]);
   if(url.pathname==='/api/v2/list/goods/filter')return Response.json({data:{listGoods:[
    wb('A1',42,[{price:600,discountedPrice:480}])
   ]}});
   if(url.pathname==='/content/v2/get/cards/list')return Response.json({cards:[{nmID:42,title:'Товар A1'}]});
   return Response.json({message:'Нет ответа по ценам Ozon'},{status:503});
  };
  await report.querySelector('[data-price-report-refresh]').onclick();
  assert.deepEqual(requests,[
   ['/api/v2/list/goods/filter','GET'],['/content/v2/get/cards/list','POST'],['/v5/product/info/prices','POST']
  ]);
  assert.equal(values('A1',0)[0],money.format(480));
  assert.equal(values('A1',1)[0],money.format(200));
  assert.equal(report.querySelectorAll('tbody tr').length,1);
  assert.match(report.querySelector('[data-price-report-status]').textContent,/WB · обновлено цен: 1.*Нет ответа по ценам Ozon/);
  picker.click();
  dialog=document.querySelector('dialog[open]');
  assert.equal(dialog.querySelector('input:checked').value,'A1');
  dialog.querySelector('input[value=""]').click();
  dialog.querySelector('form').onsubmit({preventDefault(){}});
  assert.equal(picker.textContent.trim(),'Все товары');
  assert.equal(report.querySelectorAll('tbody tr').length,4);
 }finally{
  globalThis.fetch=originalFetch;
  dom.window.close();
 }
});
