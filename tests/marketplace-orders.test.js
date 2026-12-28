import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {orderRequest,orderPeriod,normalizeWBFbs,normalizeWBReports,normalizeOzonPostings,loadOrderSource,mountMarketplaceOrders,mountProductOrdersReport} from '../marketplace-orders.js';
import {blankProduct,validateDB} from '../calc.js';
import {createFullBackup,parseFullBackup} from '../full-backup.js';
const from=new Date(Date.now()-5*86400000).toISOString().slice(0,10),to=new Date().toISOString().slice(0,10),period=()=>orderPeriod(from,to),date=()=>new Date(Date.now()-86400000).toISOString();
const posting=(status='delivered')=>({posting_number:'123-1',status,substatus:'posting_received',created_at:date(),products:[{offer_id:'AW',sku:44,name:'Подставка',quantity:2,price:{amount:'395.50',currency:'RUB'},is_marketplace_buyout:false}]});
test('orders network has a closed read-only allowlist and uses current Ozon APIs',async()=>{
 const credentials={wbToken:'wb-test',ozonKey:'oz-test',ozonClient:'client'};let calls=0;
 for(const [op,path] of [['ozonFbs','/v4/posting/fbs/list'],['ozonFbsGet','/v3/posting/fbs/get'],['ozonFbo','/v3/posting/fbo/list'],['ozonFboGet','/v2/posting/fbo/get'],['wbStatuses','/api/v3/orders/status'],['wbOrders','/api/v3/orders']])await orderRequest(op,credentials,{limit:100},async(url,options)=>{calls++;assert.equal(new URL(url).pathname,path);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.ok(['GET','POST'].includes(options.method));return Response.json({});});
 await assert.rejects(()=>orderRequest('cancel',credentials,{},()=>{calls++;}),/Недопустимая/);assert.equal(calls,6);await assert.rejects(()=>orderRequest('ozonFbs',{},{}),/API и доступы/);
});
test('order network errors distinguish an unavailable host from a response timeout',async()=>{
 const credentials={wbToken:'wb-test'};
 await assert.rejects(orderRequest('wbOrders',credentials,{},async()=>{throw new TypeError('Load failed');}),/marketplace-api\.wildberries\.ru/);
 await assert.rejects(orderRequest('wbOrders',credentials,{},async()=>({text:async()=>{throw new DOMException('Timeout','TimeoutError');}})),/WB не ответил за 45 секунд/);
});
test('Ozon preserves quantity object prices received and marketplace buyout as separate fields',()=>{
 const row=normalizeOzonPostings([posting()],'ozon-fbo')[0];assert.equal(row.price,395.5);assert.equal(row.quantity,2);assert.equal(row.status,'Доставлен');assert.equal(row.substatus,'Получен в ПВЗ');assert.equal(row.buyoutByMarketplace,false);assert.equal(row.rawStatus,'delivered / posting_received');assert.equal('payout' in row,false);assert.equal(normalizeOzonPostings([posting('new_status')],'ozon-fbo')[0].status,'Неизвестный статус: new_status');
});
test('WB assembly statuses do not infer delivery from missing status and prices are converted from kopecks',()=>{
 const rows=normalizeWBFbs([{id:1,price:39500,currencyCode:643},{id:2,price:100,currencyCode:643},{id:3,price:200,currencyCode:643}],[{id:1,supplierStatus:'confirm',wbStatus:'waiting'},{id:2,supplierStatus:'complete',wbStatus:'sold'}]);assert.equal(rows[0].price,395);assert.match(rows[0].status,/ожидает отгрузки/);assert.match(rows[1].status,/выкуплен/);assert.equal(rows[2].status,'Статус не получен');
});
test('WB report merges purchases returns and orders once and excludes seller-warehouse duplicates',()=>{
 const orders=[
  {srid:'a',supplierArticle:'AW',date:date(),finishedPrice:395,priceWithDisc:499,warehouseType:'Склад WB'},
  {srid:'b',date:date(),warehouseType:'Склад продавца'},
  {srid:'c',date:date(),finishedPrice:210,priceWithDisc:0,warehouseType:'Склад WB'}
 ];
 const sales=[{srid:'a',saleID:'S1',date:'2026-10-25T10:00:00',priceWithDisc:510},{srid:'a',saleID:'R1',date:'2026-10-26T10:00:00'}];
 const rows=normalizeWBReports(orders,sales);
 assert.deepEqual(rows.map(({orderId,price,sellerPrice})=>[orderId,price,sellerPrice]),[['a',395,510],['c',210,null]]);
 assert.equal(rows[0].status,'Возврат');
 assert.equal(rows[0].orderedAt,orders[0].date);
 assert.equal('payout' in rows[0],false);
});
test('new Ozon cursor pagination deduplicates products and rejects repeated cursors',async()=>{
 let calls=0;const rows=await loadOrderSource('ozon-fbs',period(),async(op,body)=>{assert.equal(op,'ozonFbs');assert.equal(body.limit,100);assert.deepEqual(body.with,{analytics_data:false,financial_data:false});calls++;return {postings:[posting()],cursor:'page-2',has_next:calls===1};},()=>{},async()=>{});assert.equal(rows.length,1);assert.equal(calls,2);await assert.rejects(()=>loadOrderSource('ozon-fbs',period(),async()=>({postings:[posting()],cursor:'same',has_next:true}),()=>{},async()=>{}),/курсор/);
});
test('WB FBS loads all pages and reads statuses in batches without writes',async()=>{
 const calls=[],rows=await loadOrderSource('wb-fbs',period(),async(op,body)=>{calls.push(op);if(op==='wbOrders')return body.next===0?{next:2,orders:[{id:9,article:'AW',createdAt:date(),price:39500,currencyCode:643}]}:{next:0,orders:[]};assert.deepEqual(body.orders,[9]);return {orders:[{id:9,supplierStatus:'confirm',wbStatus:'waiting'}]};},()=>{},async()=>{});assert.deepEqual(calls,['wbOrders','wbOrders','wbStatuses']);assert.equal(rows.length,1);
});
test('order snapshots migrate validate and round-trip in the full archive',async()=>{
 const db=validateDB({schema:1,id:'db',products:[blankProduct()]});assert.deepEqual(db.orderSnapshots,[]);db.orderSnapshots=[{source:'ozon-fbo',from,to,updatedAt:date(),rows:normalizeOzonPostings([posting()],'ozon-fbo')}];validateDB(db);const zip=await createFullBackup(db,[]),parsed=await parseFullBackup(zip.blob||zip);assert.deepEqual(parsed.database.orderSnapshots,db.orderSnapshots);assert.throws(()=>validateDB({...db,orderSnapshots:[{...db.orderSnapshots[0],rows:[{...db.orderSnapshots[0].rows[0],price:NaN}]}]}),/строка заказа/);
});
test('failed refresh retains the previous snapshot and never adds manual sales or renders executable markup',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),db={products:[],sales:[],orderSnapshots:[{source:'ozon-fbo',from,to,updatedAt:date(),rows:normalizeOzonPostings([{...posting(),products:[{...posting().products[0],name:'<script>alert(1)</script>'}]}],'ozon-fbo')}]};let saves=0;mountMarketplaceOrders({root,database:db,save:()=>saves++,requester:async()=>{throw Error('HTTP 403');}});const source=root.querySelector('#orders-source');source.value='ozon-fbo';source.oninput();await root.querySelector('#orders-refresh').onclick();assert.equal(db.orderSnapshots[0].rows.length,1);assert.equal(db.sales.length,0);assert.equal(saves,0);assert.match(root.querySelector('#orders-progress').textContent,/403/);assert.equal(root.querySelector('script'),null);assert.equal(root.querySelectorAll('tbody input').length,0);
});
test('all four schemes refresh independently and retain manual sales',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),database={products:[],sales:[{id:'manual'}],orderSnapshots:[]};let saves=0,opened=false;mountMarketplaceOrders({root,database,save:()=>saves++,onOpenApi:()=>opened=true,requester:async op=>op==='wbOrders'?{orders:[],next:0}:op.startsWith('wbReport')?[]:{postings:[posting()],has_next:false,cursor:''}});await root.querySelector('#orders-refresh').onclick();assert.equal(database.orderSnapshots.length,4);assert.equal(saves,4);assert.deepEqual(database.sales,[{id:'manual'}]);assert.equal(root.querySelectorAll('.stock-item-row').length,2);root.querySelector('#orders-open-keys').click();assert.equal(opened,true);
});
test('refresh resumes each scheme from its saved end date and uses the Moscow day at click time',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const at=(day)=>'2026-11-'+day+'T00:00:00.000+03:00';
 const wbOrder=(id,day)=>({id,article:'AW',createdAt:at(day),price:39500,currencyCode:643});
 const wbRows=normalizeWBFbs([wbOrder(9,'09'),wbOrder(10,'10')],[]);
 wbRows[1].imageUrl='https://example.test/aw.jpg';
 const fbwRows=normalizeWBReports([{srid:'old-fbw',date:at('08'),supplierArticle:'AW',warehouseType:'Склад WB'}],[]);
 const ozonPost=(order,day)=>({...posting(),posting_number:order,created_at:at(day)});
 const originalFbo={source:'ozon-fbo',from:'2026-10-25',to:'2026-11-08',rows:normalizeOzonPostings([ozonPost('keep','08')],'ozon-fbo')};
 const database={products:[],orderSnapshots:[
  {source:'wb-fbs',from:'2026-10-25',to:'2026-11-10',rows:wbRows,wbOrderIdsRefreshed:true},
  {source:'wb-fbw',from:'2026-10-25',to:'2026-11-09',rows:fbwRows},
  originalFbo
 ]};
 let now=new Date('2026-11-10T20:59:00Z');
 const requested=new Map();
 const dispose=mountMarketplaceOrders({
  root,database,save:()=>true,now:()=>now,
  requester:async(operation,body)=>{
   requested.set(operation,body);
   if(operation==='wbOrders')return {orders:[wbOrder(10,'10'),wbOrder(11,'11')],next:0};
   if(operation==='wbStatuses')return {orders:[{id:10,supplierStatus:'cancel',wbStatus:'canceled'}]};
   if(operation==='wbReportOrders')return [];
   if(operation==='wbReportSales')return [{srid:'old-fbw',saleID:'S1',date:at('11'),warehouseType:'Склад WB'}];
   if(operation==='ozonFbo'&&now.getUTCDate()===10)throw Error('HTTP 503');
   return {postings:[],has_next:false};
  }
 });
 const end=root.querySelector('#orders-to'),refresh=root.querySelector('#orders-refresh');
 root.querySelector('#orders-from').value='2026-10-20';
 assert.equal(end.value,'2026-11-10');
 now=new Date('2026-11-10T21:01:00Z');
 await refresh.onclick();
 const snapshot=source=>database.orderSnapshots.find(entry=>entry.source===source);
 assert.equal(end.value,'2026-11-11');
 assert.equal(requested.get('wbOrders').dateFrom,Date.parse(at('10'))/1000);
 assert.equal(requested.get('wbOrders').dateTo,Date.parse(at('12'))/1000-1);
 assert.equal(requested.get('wbReportOrders').dateFrom,'2026-11-09T00:00:00.000');
 assert.deepEqual(requested.get('ozonFbs').filter,{since:'2026-10-19T21:00:00.000Z',to:'2026-11-11T20:59:59.999Z'});
 assert.equal(requested.get('ozonFbo').filter.since,'2026-11-07T21:00:00.000Z');
 assert.equal(snapshot('ozon-fbo'),originalFbo);
 assert.equal(snapshot('ozon-fbs').to,'2026-11-11');
 assert.deepEqual(snapshot('wb-fbs').rows.map(({orderId})=>orderId),['9','10','11']);
 assert.equal(snapshot('wb-fbs').rows[0],wbRows[0]);
 assert.equal(snapshot('wb-fbs').rows[1].status,'Отменён');
 assert.equal(snapshot('wb-fbs').rows[1].imageUrl,'https://example.test/aw.jpg');
 assert.equal(snapshot('wb-fbs').from,'2026-10-25');
 assert.equal(snapshot('wb-fbw').rows[0].orderedAt,at('08'));
 assert.equal(snapshot('wb-fbw').rows[0].status,'Выкуплен');

 const source=root.querySelector('#orders-source');
 source.value='ozon-fbo';
 now=new Date('2026-11-11T21:01:00Z');
 await refresh.onclick();
 assert.equal(end.value,'2026-11-12');
 assert.equal(requested.get('ozonFbo').filter.since,'2026-11-07T21:00:00.000Z');
 assert.equal(snapshot('ozon-fbo').to,'2026-11-12');
 assert.deepEqual(snapshot('ozon-fbo').rows,originalFbo.rows);
 await refresh.onclick();
 assert.equal(requested.get('ozonFbo').filter.since,'2026-11-11T21:00:00.000Z');
 dispose();dom.window.close();
});

test('WB FBW refresh fills missing seller prices on legacy orders once and keeps them through incomplete API updates',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const order={srid:'wb-old',supplierArticle:'AW',date:'2026-12-01T10:00:00',finishedPrice:235,warehouseType:'Склад WB'};
 const [legacy]=normalizeWBReports([order],[]);
 delete legacy.sellerPrice;
 const database={products:[],orderSnapshots:[{source:'wb-fbw',from:'2026-12-01',to:'2026-12-06',rows:[legacy]}]};
 const requests=[];
 const dispose=mountMarketplaceOrders({root,database,save:()=>true,now:()=>new Date('2026-12-07T08:00:00Z'),
  requester:async(operation,body)=>{
   if(operation==='wbReportOrders'){requests.push(body.dateFrom);return [];}
   return [{...order,date:'2026-12-07T07:00:00',saleID:'S1',priceWithDisc:requests.length===1?305:0}];
  }
 });
 try{
  root.querySelector('#orders-source').value='wb-fbw';
  const refresh=root.querySelector('#orders-refresh');
  await refresh.onclick();
  assert.equal(legacy.sellerPrice,undefined);
  assert.deepEqual(database.orderSnapshots[0].rows.map(({orderedAt,price,sellerPrice})=>[orderedAt,price,sellerPrice]),[[order.date,235,305]]);
  await refresh.onclick();
  assert.deepEqual(requests,['2026-12-01T00:00:00.000','2026-12-07T00:00:00.000']);
  assert.equal(database.orderSnapshots[0].rows[0].sellerPrice,305);
 }finally{dispose();dom.window.close();}
});

test('WB FBS imports seller prices by rid and shares one statistics request with FBW',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const order=(id,rid,day)=>({id,rid,article:'AW',createdAt:day+'T10:00:00+03:00',convertedPrice:29940,convertedCurrencyCode:643});
 const older=order(19,'fbs-19','2026-12-01'),recent=order(20,'fbs-20','2026-12-07'),unmatched=order(21,'fbs-21','2026-12-07');
 const [legacy]=normalizeWBFbs([{...older,rid:undefined}],[{id:19,wbStatus:'sold'}]);
 const database={products:[],orderSnapshots:[
  {source:'wb-fbs',from:'2026-12-01',to:'2026-12-06',rows:[legacy]},
  {source:'wb-fbw',from:'2026-12-01',to:'2026-12-06',rows:[]}
 ]};
 let now=new Date('2026-12-07T08:00:00Z'),failStats=false;
 const requests=[];
 const dispose=mountMarketplaceOrders({root,database,save:()=>true,now:()=>now,requester:async(operation,body)=>{
  requests.push([operation,body]);
  if(operation==='wbOrders')return {orders:[older,recent,unmatched].filter(row=>Date.parse(row.createdAt)/1000>=body.dateFrom),next:0};
  if(operation==='wbStatuses')return {orders:body.orders.map(id=>({id,wbStatus:'sold'}))};
  if(operation==='wbReportOrders'){
   if(failStats)throw Error('HTTP 429');
   return [
    {srid:'fbs-19',warehouseType:'Склад продавца',date:older.createdAt,priceWithDisc:399.2},
    {srid:'fbs-20',warehouseType:'Склад продавца',date:recent.createdAt,priceWithDisc:379.2},
    {srid:'20',warehouseType:'Склад продавца',date:unmatched.createdAt,supplierArticle:'AW',priceWithDisc:999},
    {srid:'old-fbw',warehouseType:'Склад WB',date:older.createdAt,priceWithDisc:500},
    {srid:'updated-fbw',warehouseType:'Склад WB',date:older.createdAt,lastChangeDate:recent.createdAt,priceWithDisc:500},
    {srid:'current-fbw',warehouseType:'Склад WB',date:recent.createdAt,priceWithDisc:500}
   ];
  }
  if(operation==='wbReportSales')return [{srid:'old-fbw',warehouseType:'Склад WB',date:recent.createdAt,saleID:'S1'}];
  return {postings:[],has_next:false};
 }});
 const snapshot=source=>database.orderSnapshots.find(entry=>entry.source===source);
 try{
  const refresh=root.querySelector('#orders-refresh');
  await refresh.onclick();
  assert.equal(legacy.wbRid,undefined);
  assert.deepEqual(requests.filter(([op])=>op==='wbReportOrders').map(([,body])=>body.dateFrom),['2026-12-01T00:00:00.000']);
  assert.deepEqual(snapshot('wb-fbs').rows.map(({wbRid,price,sellerPrice})=>[wbRid,price,sellerPrice]),[
   ['fbs-19',299.4,399.2],['fbs-20',299.4,379.2],['fbs-21',299.4,undefined]
  ]);
  assert.deepEqual(snapshot('wb-fbw').rows.map(({orderId,orderedAt})=>[orderId,orderedAt]),[
   ['current-fbw',recent.createdAt],['old-fbw','']
  ]);
  root.querySelector('#orders-source').value='wb-fbs';
  failStats=true;
  now=new Date('2026-12-08T08:00:00Z');
  await refresh.onclick();
  assert.equal(snapshot('wb-fbs').to,'2026-12-08');
  assert.equal(snapshot('wb-fbs').wbSellerPricesThrough,'2026-12-07');
  assert.equal(snapshot('wb-fbs').rows[1].sellerPrice,379.2);
  assert.match(root.querySelector('#orders-progress').textContent,/цены продавца WB не обновлены/);
  failStats=false;
  now=new Date('2026-12-09T08:00:00Z');
  await refresh.onclick();
  assert.deepEqual(requests.filter(([op])=>op==='wbReportOrders').map(([,body])=>body.dateFrom),
   ['2026-12-01T00:00:00.000','2026-12-07T00:00:00.000','2026-12-07T00:00:00.000']);
  assert.equal(snapshot('wb-fbs').wbSellerPricesThrough,'2026-12-09');
 }finally{dispose();dom.window.close();}
});

test('a failed save keeps the existing order coverage and resumes from it again',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const saved={source:'ozon-fbo',from:'2026-11-02',to:'2026-11-10',rows:[]};
 const database={products:[],orderSnapshots:[saved]};
 let fail=true;
 const requests=[];
 const dispose=mountMarketplaceOrders({
  root,database,now:()=>new Date('2026-11-11T10:00:00Z'),save:async()=>!fail,
  requester:async(operation,{filter})=>{requests.push([operation,filter.since]);return {postings:[],has_next:false};}
 });
 root.querySelector('#orders-source').value='ozon-fbo';
 await root.querySelector('#orders-refresh').onclick();
 assert.equal(database.orderSnapshots[0],saved);
 assert.match(root.querySelector('#orders-progress').textContent,/Не удалось сохранить заказы/);
 fail=false;
 await root.querySelector('#orders-refresh').onclick();
 assert.deepEqual(requests,[['ozonFbo','2026-11-09T21:00:00.000Z'],['ozonFbo','2026-11-09T21:00:00.000Z']]);
 assert.equal(database.orderSnapshots[0].to,'2026-11-11');
 dispose();dom.window.close();
});

test('product orders report splits marketplaces and weights per-unit profit across eligible orders',()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const line=(id,source,sku,quantity,price,details={})=>({
  id,source,orderId:id,sku,name:sku,quantity,price,currency:'RUB',status:'Доставлен',substatus:'',rawStatus:'delivered',
  orderedAt:'2026-12-04T08:00:00Z',...details
 });
 const database={products:[{sku:'A',name:'Подставка'}],orderSnapshots:[
  {source:'wb-fbw',from:'2026-11-25',to:'2026-12-07',rows:[
   line('wb-sold','wb-fbw',' A ',2,150,{orderedAt:'2026-11-30T21:15:00Z',status:'Выкуплен',rawStatus:'saleID=S1'}),
   line('wb-november','wb-fbw','A',12,150,{orderedAt:'2026-11-30T20:59:00Z'}),
   line('wb-return','wb-fbw','B',2,100,{status:'Возврат',rawStatus:'saleID=R1'}),
  ]},
  {source:'wb-fbs',from:'2026-11-25',to:'2026-12-07',rows:[
   line('wb-zero-profit','wb-fbs','A',1,110,{orderedAt:'2026-12-02T08:00:00Z'}),
  ]},
  {source:'ozon-fbo',from:'2026-11-25',to:'2026-12-07',rows:[
   line('ozon-sold','ozon-fbo','A',3,200),
   line('ozon-no-terms','ozon-fbo','C',1,100),
   line('ozon-no-price','ozon-fbo','D',1,null),
   line('ozon-unpaid','ozon-fbo','B',4,100,{status:'Доставляется',rawStatus:'delivering'}),
   line('ozon-cancelled','ozon-fbo','B',2,100,{status:'Отменён',rawStatus:'cancelled',substatus:'Получен в ПВЗ'}),
  ]}
 ]};
 const dispose=mountProductOrdersReport({
  root,database,now:()=>new Date('2026-12-07T08:00:00Z'),
  profitForRow:row=>row.sku.trim()==='A'?{cost:50,profit:row.price-110}:row.sku==='B'?{cost:25,profit:20}:row.sku==='C'?{cost:60}:null
 });
 try{
  const result=()=>root.querySelector('#product-orders-results');
  const rubles=value=>value.toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
  const metrics=selector=>[...result().querySelectorAll(selector+' td')].map(cell=>cell.firstChild.textContent);
  const wb='table[aria-label="Заказы по товарам · Wildberries"]';
  const ozon='table[aria-label="Заказы по товарам · Ozon"]';
  const overall='table[aria-label="Общий итог"]';
  const change=(selector,value)=>{
   const field=root.querySelector(selector);
   field.value=value;
   field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'?'change':'input'));
  };
  assert.equal(root.querySelector('#product-orders-from').value,'2026-12-01');
  assert.equal(root.querySelector('#product-orders-to').value,'2026-12-07');
  assert.equal(result().querySelector(wb+' tbody th strong').textContent,'Подставка');
  assert.equal(result().querySelector(ozon+' tbody tr:nth-child(2) th strong').textContent,'Подставка');
  const wbTotals=['3',rubles(410),rubles(150),rubles(80),rubles(80/3)];
  assert.deepEqual(metrics(wb+' tbody'),wbTotals);
  assert.deepEqual(metrics(wb+' tfoot'),wbTotals);
  assert.deepEqual(metrics(ozon+' tbody tr:nth-child(1)'),['4',rubles(400),rubles(100),rubles(80),rubles(20)]);
  assert.deepEqual(metrics(ozon+' tbody tr:nth-child(2)'),['3',rubles(600),rubles(150),rubles(270),rubles(90)]);
  assert.deepEqual(metrics(ozon+' tbody tr:nth-child(3)'),['1',rubles(100),rubles(60),'—','—']);
  assert.deepEqual(metrics(ozon+' tbody tr:nth-child(4)'),['1','—','—','—','—']);
  assert.deepEqual(metrics(ozon+' tfoot'),['9',rubles(1100),rubles(310),rubles(350),rubles(50)]);
  assert.deepEqual(metrics(overall+' tfoot'),['12',rubles(1510),rubles(460),rubles(430),rubles(43)]);
  assert.match(result().textContent,/Заказано 16 шт\. · Выкуплено 8 шт\. · Без подтверждённого выкупа 4 шт\. · Возвраты и отмены 4 шт\./);
  assert.match(result().querySelector(overall+' td:last-child').textContent,/По 4 из 6 поз\./);
  change('#product-orders-from','2026-12-04');
  change('#product-orders-query','подставка');
  assert.equal(result().querySelector(wb),null);
  assert.deepEqual(metrics(overall+' tfoot'),['3',rubles(600),rubles(150),rubles(270),rubles(90)]);
  change('#product-orders-source','wb-fbw');
  assert.match(result().textContent,/заказов для расчёта нет/);
  change('#product-orders-from','2026-12-01');
  assert.equal(result().querySelector(ozon),null);
  assert.equal(result().querySelector(overall),null);
  assert.deepEqual(metrics(wb+' tfoot'),['2',rubles(300),rubles(100),rubles(80),rubles(40)]);
  change('#product-orders-to','2026-12-08');
  assert.match(result().textContent,/по сегодня включительно/);
 }finally{dispose();dom.window.close();}
});

test('product orders refreshes WB seller prices in place and reads buyouts for missing prices',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const order=(id,rid,day='04')=>({id,rid,article:'AW',createdAt:'2026-12-'+day+'T08:00:00Z',price:29940,currencyCode:643});
 const [legacy,outside]=normalizeWBFbs([order(19,undefined),order(20,'outside','02')],[]);
 const [matched]=normalizeWBReports([{srid:'wb-warehouse',supplierArticle:'AW',date:'2026-12-04T08:00:00Z',finishedPrice:270}],[]);
 const ozon={source:'ozon-fbo',rows:normalizeOzonPostings([posting()],'ozon-fbo')};
 const database={products:[],orderSnapshots:[
  {source:'wb-fbs',from:'2026-11-25',to:'2026-12-07',rows:[legacy,outside]},
  {source:'wb-fbw',from:'2026-11-25',to:'2026-12-07',rows:[matched]},
  ozon
 ]};
 let saves=0;
 const calls=[];
 const dispose=mountProductOrdersReport({root,database,now:()=>new Date('2026-12-07T08:00:00Z'),
  profitForRow:row=>({cost:50,profit:Number.isFinite(row.sellerPrice)?row.sellerPrice-110:null}),
  save:()=>{saves++;return true;},requester:async(operation,body)=>{
   calls.push([operation,body]);
   if(operation==='wbOrders')return {orders:[order(19,'fbs-19')],next:0};
   if(operation==='wbReportOrders')return [{srid:'wb-warehouse',priceWithDisc:379.2},{srid:'outside',priceWithDisc:777}];
   return [{srid:'fbs-19',saleID:'R1',priceWithDisc:999},{srid:'fbs-19',saleID:'S1',priceWithDisc:399.2}];
  }
 });
 try{
  root.querySelector('#product-orders-from').value='2026-12-04';
  const refresh=root.querySelector('#product-orders-refresh-wb');
  await refresh.onclick();
  assert.deepEqual(calls.map(([op])=>op),['wbOrders','wbReportOrders','wbReportSales']);
  assert.equal(calls[1][1].dateFrom,'2026-12-04T00:00:00.000');
  assert.equal(saves,1);
  assert.deepEqual(database.orderSnapshots[0].rows,[{...legacy,wbRid:'fbs-19',sellerPrice:399.2},outside]);
  assert.deepEqual(database.orderSnapshots[1].rows,[{...matched,sellerPrice:379.2}]);
  assert.equal(database.orderSnapshots[2],ozon);
  assert.match(root.querySelector('#product-orders-refresh-status').textContent,/2 из 2/);
  assert.equal(root.querySelector('tfoot td:nth-last-child(2)').firstChild.textContent,
   (558.4).toLocaleString('ru-RU',{style:'currency',currency:'RUB'}));
  const source=root.querySelector('#product-orders-source');
  source.value='ozon-fbo';
  source.onchange();
  assert.equal(refresh.parentElement.hidden,true);
 }finally{dispose();dom.window.close();}
});

test('WB FBS refresh updates older saved statuses by ID and retains missing statuses and order details',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const order=(id,day)=>({id,article:'AW-'+id,createdAt:day+'T08:00:00Z',price:39500,currencyCode:643});
 const status=(id,supplierStatus='confirm',wbStatus='waiting')=>({id,supplierStatus,wbStatus});
 const first=order(101,'2026-12-04'),second=order(102,'2026-12-05'),missing=order(103,'2026-12-05');
 const archived=order(104,'2026-08-31'),closed=order(105,'2026-12-03'),overlap=order(106,'2026-12-06'),recent=order(107,'2026-12-07');
 const saved=normalizeWBFbs([first,second,missing,archived,closed,overlap],[
  status(101),status(102),status(103),status(104),status(105,'complete','sold'),status(106)
 ]);
 saved[0].imageUrl='https://example.test/aw.jpg';
 const database={products:[],orderSnapshots:[{source:'wb-fbs',from:'2026-08-31',to:'2026-12-06',rows:saved,wbOrderIdsRefreshed:true}]};
 const calls=[];
 const dispose=mountMarketplaceOrders({
  root,database,save:()=>true,now:()=>new Date('2026-12-07T09:00:00Z'),
  requester:async(operation,body)=>{
   calls.push([operation,body]);
   if(operation==='wbOrders')return {orders:[overlap,recent],next:0};
   assert.equal(operation,'wbStatuses');
   return {orders:body.orders.includes(107)?[status(106,'','waiting'),status(107,'new')]:
    [status(101,'confirm','sorted'),status(102,'complete')]};
  }
 });
 try{
  root.querySelector('#orders-source').value='wb-fbs';
  root.querySelector('#orders-source').oninput();
  await root.querySelector('#orders-refresh').onclick();
  assert.deepEqual(calls,[
   ['wbOrders',{dateFrom:Date.parse('2026-12-05T21:00:00Z')/1000,dateTo:Date.parse('2026-12-07T20:59:59Z')/1000,limit:1000,next:0}],
   ['wbStatuses',{orders:[106,107]}],['wbStatuses',{orders:[101,102,103,106]}]
  ]);
  const rows=database.orderSnapshots[0].rows;
  assert.deepEqual(rows[0],{...saved[0],status:'Отсортирован WB',rawStatus:'confirm / sorted'});
  assert.equal(rows[1].status,'В доставке');
  assert.equal(rows[2],saved[2]);
  assert.equal(rows[3],saved[3]);
  assert.equal(rows[4],saved[4]);
  assert.deepEqual(rows[5],saved[5]);
  const firstInTable=[...root.querySelectorAll('.stock-item-row')].find(row=>row.textContent.includes('AW-101'));
  assert.match(firstInTable.querySelector('.order-detail-cell').textContent,/^Отсортирован WB/);
  assert.match(root.querySelector('#orders-progress').textContent,/сверено статусов 2/);
  assert.match(root.querySelector('#orders-progress').textContent,/не удалось сверить статусы · заказов 2/);
  const awaiting=[...root.querySelectorAll('[data-status-market="wb"]')].find(input=>input.value==='На сборке · ожидает отгрузки');
  awaiting.click();
  assert.doesNotMatch(root.querySelector('#orders-table').textContent,/AW-101/);
 }finally{dispose();dom.window.close();}
});

test('FBS refresh checks older open Ozon postings and both graphs include the loaded empty day',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const post=(number,day,status='awaiting_deliver')=>({...posting(status),posting_number:number,
  created_at:`2026-12-${day}T08:00:00Z`,substatus:''});
 const older=post('older','01'),unknown=post('unknown','02'),recent=post('recent','03');
 const multiLine={...older,products:[...older.products,{...older.products[0],sku:45}]};
 const snapshot={source:'ozon-fbs',from:'2026-11-28',to:'2026-12-03',
  rows:normalizeOzonPostings([multiLine,unknown,recent],'ozon-fbs')};
 const database={products:[],orderSnapshots:[snapshot]},checked=[];
 let statusAvailable=false;
 const dispose=mountMarketplaceOrders({
  root,database,now:()=>new Date('2026-12-04T08:00:00Z'),save:()=>true,
  requester:async(operation,body)=>{
   if(operation==='ozonFbs'){
    assert.ok(['2026-12-02T21:00:00.000Z','2026-12-03T21:00:00.000Z'].includes(body.filter.since));
    return {postings:statusAvailable?[]:[recent,post('pack','03','awaiting_packaging')],has_next:false};
   }
   assert.equal(operation,'ozonFbsGet');
   checked.push(body.posting_number);
   if(body.posting_number==='unknown'&&!statusAvailable)throw Error('HTTP 503');
   if(body.posting_number==='recent')return {result:recent};
   if(body.posting_number==='pack')return {result:post('pack','03','awaiting_packaging')};
   return {result:post(body.posting_number,'01','delivering')};
  }
 });
 try{
  const $=selector=>root.querySelector(selector);
  $('#orders-source').value='ozon-fbs';
  $('#orders-source').oninput();
  const range=()=>$('#orders-chart-range').textContent;
  assert.match(range(),/03\.12\.2026$/);
  $('#orders-attention').click();
  await $('#orders-refresh').onclick();
  assert.deepEqual(checked,['older','unknown']);
  assert.match($('#orders-progress').textContent,/не удалось сверить статусы · отправлений 1/);
  assert.equal($('[data-attention-ozon]').textContent,'3');
  assert.equal($('[data-attention-ozon-ready]').textContent,'2');
  assert.equal(root.querySelectorAll('.stock-item-row').length,3);
  assert.match(range(),/04\.12\.2026$/);
  assert.match($('#orders-chart [data-chart-day]:last-child').dataset.chartLabel,/04\.12\.2026.*Всего: 0/);
  assert.match($('#orders-moving-chart [data-rolling-date]').textContent,/04\.12\.2026/);
  assert.ok(database.orderSnapshots[0].rows.filter(row=>row.orderId==='older')
   .every(row=>row.status==='Доставляется'&&row.orderedAt===older.created_at));
  statusAvailable=true;
  await $('#orders-refresh').onclick();
  assert.deepEqual(checked,['older','unknown','older','unknown','recent','pack']);
  assert.equal($('[data-attention-ozon]').textContent,'2');
  assert.equal($('[data-attention-ozon-ready]').textContent,'1');
  assert.equal(root.querySelectorAll('.stock-item-row').length,2);
 }finally{dispose();dom.window.close();}
});

test('FBO refresh confirms deliveries in the product orders summary',async()=>{
 const dom=new JSDOM('<div id="orders"></div><div id="report"></div>');
 const root=dom.window.document.querySelector('#orders'),report=dom.window.document.querySelector('#report');
 const shipment={...posting('delivering'),posting_number:'older-fbo',created_at:'2026-12-03T08:00:00Z',shipment_date:'2026-12-04T08:00:00Z',substatus:'posting_on_way_to_city'};
 const source='ozon-fbo',now=()=>new Date('2026-12-07T08:00:00Z');
 const database={products:[],orderSnapshots:[{source,from:'2026-12-01',to:'2026-12-06',rows:normalizeOzonPostings([shipment],source)}]};
 const before=mountProductOrdersReport({root:report,database,now});
 assert.match(report.textContent,/Выкуплено 0 шт\. · Без подтверждённого выкупа 2 шт\./);
 assert.equal(report.querySelector('tfoot td').textContent,'2');
 before();
 const calls=[];
 const dispose=mountMarketplaceOrders({root,database,now,save:()=>true,requester:async(operation,body)=>{
  calls.push([operation,body]);
  return operation==='ozonFbo'?{postings:[],has_next:false}:
   {result:{posting_number:'older-fbo',status:'delivered',substatus:'posting_received'}};
 }});
 try{
  root.querySelector('#orders-source').value=source;
  root.querySelector('#orders-source').oninput();
  await root.querySelector('#orders-refresh').onclick();
  assert.deepEqual(calls.map(([operation])=>operation),['ozonFbo','ozonFboGet']);
  assert.equal(calls[0][1].filter.since,'2026-12-05T21:00:00.000Z');
  assert.deepEqual(calls[1][1],{posting_number:'older-fbo'});
  const updated=database.orderSnapshots[0].rows[0];
  assert.equal(updated.status,'Доставлен');
  assert.equal(updated.shipmentAt,shipment.shipment_date);
  assert.equal(updated.orderedAt,shipment.created_at);
  const after=mountProductOrdersReport({root:report,database,now});
  assert.match(report.textContent,/Выкуплено 2 шт\. · Без подтверждённого выкупа 0 шт\./);
  assert.equal(report.querySelector('tfoot td').textContent,'2');
  after();
 }finally{dispose();dom.window.close();}
});

test('orders appear before slower hosts respond, and cancelled loads retain old snapshots',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const old={source:'wb-fbs',rows:[{source:'wb-fbs',orderId:'old',sku:'AW',status:'Доставлен'}]};
 const database={products:[],orderSnapshots:[old]},waiting=[];
 const dispose=mountMarketplaceOrders({
  root,database,save:()=>true,
  requester:async operation=>operation.startsWith('ozon')?{postings:[posting()],has_next:false}:
   new Promise((resolve,reject)=>waiting.push(()=>reject(Error('Сеть недоступна'))))
 });
 const refresh=root.querySelector('#orders-refresh'),result=refresh.onclick();
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(waiting.length,2);
 assert.deepEqual(database.orderSnapshots.map(snapshot=>snapshot.source),['wb-fbs','ozon-fbs','ozon-fbo']);
 const progress=root.querySelector('.table-results #orders-progress');
 assert.match(progress.textContent,/Ozon · FBO · загружено 1/);
 dispose();
 waiting.forEach(fail=>fail());
 await result;
 assert.equal(database.orderSnapshots[0],old);
 dom.window.close();
});

test('loading orders releases refresh while card photos are still pending',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const database={products:[],orderSnapshots:[]};
 let respondWithPhotos,saves=0;
 const previousFetch=globalThis.fetch;
 globalThis.fetch=async url=>{
  const path=new URL(url).pathname;
  if(path==='/v3/product/info/list')return new Promise(resolve=>{respondWithPhotos=resolve;});
  assert.equal(path,'/v3/posting/fbo/list');
  return Response.json({postings:[posting()],has_next:false});
 };
 const dispose=mountMarketplaceOrders({root,database,getCredentials:()=>({ozonClient:'demo',ozonKey:'demo-key'}),save:()=>{saves++;}});
 try{
  root.querySelector('#orders-source').value='ozon-fbo';
  const refresh=root.querySelector('#orders-refresh'),result=refresh.onclick();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(refresh.disabled,false);
  assert.equal(saves,1);
  assert.equal(database.orderSnapshots[0].rows.length,1);
  assert.equal(typeof respondWithPhotos,'function');
  await result;
  respondWithPhotos(Response.json({items:[{offer_id:'AW',primary_image:'https://example.test/aw.jpg'}]}));
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(database.orderSnapshots[0].rows[0].imageUrl,'https://example.test/aw.jpg');
  assert.equal(saves,2);
 }finally{dispose();globalThis.fetch=previousFetch;dom.window.close();}
});
test('WB cursor larger than JavaScript safe integer is read and sent without rounding',async()=>{
 const exact='946674000000000001',response=await orderRequest('wbOrders',{wbToken:'cursor-test'}, {},async()=>new Response('{"next":'+exact+',"orders":[{"id":1}]}'));assert.equal(response.next,exact);let calls=0;await loadOrderSource('wb-fbs',period(),async(op,body)=>{if(op==='wbStatuses')return {orders:[{id:1,supplierStatus:'new',wbStatus:'waiting'}]};calls++;if(calls===1)return {...response,orders:[{id:1,article:'AW',createdAt:date()}]};assert.equal(body.next,exact);return {orders:[],next:'0'};},()=>{},async()=>{});assert.equal(calls,2);
});
test('one order table retains marketplace and status groups with SKU foremost and API details collapsed',async()=>{const {sortOrderRows,renderOrderTables}=await import('../marketplace-orders.js'),rows=[...normalizeOzonPostings([posting('delivered')],'ozon-fbo'),...normalizeOzonPostings([{...posting('awaiting_deliver'),posting_number:'124-1',substatus:'posting_transferring_to_delivery'}],'ozon-fbs'),...normalizeWBFbs([{id:9,article:'WB-SKU',createdAt:date(),price:39500,currencyCode:643}],[{id:9,supplierStatus:'new',wbStatus:'waiting'}])],before=structuredClone(rows),sorted=sortOrderRows(rows),dom=new JSDOM(renderOrderTables(sorted,[{sku:'AW',name:'<script>demo</script>'}])),doc=dom.window.document;assert.deepEqual(rows,before);assert.equal(sorted[0].source,'wb-fbs');assert.equal(doc.querySelectorAll('.order-market').length,1);assert.equal(doc.querySelectorAll('[data-market="ozon"] .order-status-group').length,2);assert.match(doc.querySelector('[data-market="ozon"] .stock-group-heading').textContent,/Ожидает отгрузки/);assert.equal(doc.querySelector('thead th').textContent,'Артикул / товар');assert.equal(doc.querySelector('.stock-sku').textContent,'WB-SKU');assert.equal(doc.querySelectorAll('.stock-item-row').length,3);assert.equal(doc.querySelector('script'),null);assert.equal(doc.querySelector('.order-api-status').open,false);assert.equal(doc.querySelectorAll('table').length,1);assert.equal(doc.querySelectorAll('.stock-table-scroll').length,1);assert.match(doc.querySelector('[data-market="ozon"]').textContent,/395,5 ₽/);});
test('multiple status selections are independent for WB and Ozon and include detailed stages',()=>{const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');const row=(source,status,id,substatus='')=>({source,status,substatus,id,orderId:id,sku:id,name:id,orderedAt:date(),quantity:1,price:100,currency:'RUB',rawStatus:status});const database={products:[],orderSnapshots:[{source:'wb-fbs',updatedAt:date(),rows:[row('wb-fbs','Доставлен','w1'),row('wb-fbs','Доставляется','w2'),row('wb-fbs','Отменён','w3')]},{source:'ozon-fbs',updatedAt:date(),rows:[row('ozon-fbs','Доставлен','o1'),row('ozon-fbs','Доставляется','o2','Ожидает получения в ПВЗ'),row('ozon-fbs','Отменён','o3')]}]};mountMarketplaceOrders({root,database,save:()=>{}});const select=(market,status)=>{const input=[...root.querySelectorAll('[data-status-market]')].find(e=>e.dataset.statusMarket===market&&e.value===status);input.checked=true;input.dispatchEvent(new dom.window.Event('change'));};const count=()=>root.querySelectorAll('.stock-item-row').length;assert.equal(count(),6);select('wb','Доставлен');assert.equal(count(),4);select('wb','Доставляется');assert.equal(count(),5);select('ozon','Ожидает получения в ПВЗ');assert.equal(count(),3);assert.equal(root.querySelectorAll('[data-status-market="wb"]:checked').length,2);root.querySelector('[data-status-reset]').click();assert.equal(count(),6);});

test('seller action preset includes assembly and shipment statuses only for seller fulfilment',async()=>{const {requiresSellerAction}=await import('../marketplace-orders.js');for(const status of ['Заказан · ожидает сборки','На сборке · ожидает отгрузки','Ожидает сборки','Ожидает отгрузки'])assert.equal(requiresSellerAction({source:'wb-fbs',status}),true);for(const status of ['Доставлен','В доставке','Отменён','Получен покупателем / выкуплен'])assert.equal(requiresSellerAction({source:'ozon-fbs',status}),false);assert.equal(requiresSellerAction({source:'ozon-fbo',status:'Ожидает отгрузки'}),false);});

test('daily orders count orders once, fill empty days and use Moscow dates',async()=>{const {dailyOrderCounts}=await import('../marketplace-orders.js');const row={source:'wb-fbs',orderId:'1',orderedAt:'2026-10-27T22:00:00Z'};assert.deepEqual(dailyOrderCounts([row,{...row,sku:'second'},{source:'ozon-fbs',orderId:'2',orderedAt:'2026-10-30T09:00:00Z'}]),[{day:'2026-10-28',wb:1,ozon:0},{day:'2026-10-29',wb:0,ozon:0},{day:'2026-10-30',wb:0,ozon:1}]);});

test('action switch checks both marketplace lists, excludes completed orders and resets',()=>{const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),row=(source,status,id)=>({source,status,substatus:'',id,orderId:id,sku:id,name:id,orderedAt:date(),quantity:1,price:100,currency:'RUB'}),database={products:[],orderSnapshots:[{source:'wb-fbs',rows:[row('wb-fbs','На сборке · ожидает отгрузки','w1'),row('wb-fbs','Доставлен','w2')]},{source:'ozon-fbs',rows:[row('ozon-fbs','Ожидает отгрузки','o1'),row('ozon-fbs','Доставлен','o2')]}]};mountMarketplaceOrders({root,database,save:()=>{}});let input=root.querySelector('[data-action-only]');input.checked=true;input.dispatchEvent(new dom.window.Event('change'));assert.equal(root.querySelectorAll('.stock-item-row').length,2);assert.equal(root.querySelectorAll('[data-status-market]:checked').length,2);assert.equal(root.querySelectorAll('#orders-chart svg').length,1);root.querySelector('[data-status-reset]').click();assert.equal(root.querySelectorAll('.stock-item-row').length,4);assert.equal(root.querySelector('[data-action-only]').checked,false);});

test('order averages use every day of the shared loaded period and count each order once',()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const makeOrders=(source,count,orderedAt)=>Array.from({length:count},(_,index)=>({
  source,orderId:String(index),id:source+index,sku:'SKU',name:'Товар',orderedAt,status:'Доставлен',quantity:1,price:100,currency:'RUB'
 }));
 const wb=makeOrders('wb-fbs',35,'2026-10-10T00:00:00+03:00');
 const ozon=makeOrders('ozon-fbo',64,'2026-10-15T20:00:00Z');
 const database={products:[],orderSnapshots:[
  {source:'wb-fbs',from:'2026-10-01',to:'2026-10-25',rows:[...wb,{...wb[0],id:'second line',sku:'SECOND'}]},
  {source:'ozon-fbo',from:'2026-10-01',to:'2026-10-25',rows:ozon}
 ]};
 mountMarketplaceOrders({root,database,save:()=>{}});
 const metrics=()=>[...root.querySelectorAll('.orders-chart-metrics strong')].map(node=>node.textContent);
 const summary=()=>root.querySelector('.orders-chart-metrics').textContent;
 assert.deepEqual(metrics(),['4 / день','1,4 / день','2,6 / день']);
 assert.match(summary(),/01\.10\.2026 — 25\.10\.2026 · 25 дней/);
 assert.match(summary(),/Включая дни без заказов/);
 assert.match(summary(),/35 за этот период/);
 assert.match(summary(),/64 за этот период/);
 assert.equal(root.querySelector('.orders-last-day time').dateTime,'2026-10-25');
 assert.equal(root.querySelector('.orders-last-day b').textContent,'0 заказов');
 assert.equal(root.querySelector('.orders-last-day small').textContent,'3-е место из 25');
 const source=root.querySelector('#orders-source');
 const choose=value=>{source.value=value;source.oninput();};

 database.orderSnapshots[1].from='2026-10-11';
 database.orderSnapshots[1].to='2026-10-18';
 choose('all');
 assert.deepEqual(metrics(),['8 / день','0 / день','8 / день']);
 assert.match(summary(),/11\.10\.2026 — 18\.10\.2026 · 8 дней/);
 choose('wb-fbs');
 assert.deepEqual(metrics(),['1,4 / день','1,4 / день','0 / день']);

 database.orderSnapshots[1].from='2026-10-26';
 database.orderSnapshots[1].to='2026-10-31';
 database.orderSnapshots[1].rows=[];
 choose('all');
 assert.deepEqual(metrics(),['—','—','—']);
 assert.match(summary(),/нет общих дат/);
 assert.equal(root.querySelector('.orders-last-day'),null);
 choose('ozon-fbo');
 assert.deepEqual(metrics(),['0 / день','0 / день','0 / день']);
 assert.match(summary(),/26\.10\.2026 — 31\.10\.2026 · 6 дней/);
 dom.window.close();
});

test('sales ranks the final day of the average period by combined unique order count',()=>{
 const dom=new JSDOM('<div id="root"></div>');
 const root=dom.window.document.querySelector('#root');
 const makeOrders=(source,count,orderedAt)=>Array.from({length:count},(_,index)=>({
  source,orderId:orderedAt+':'+index,id:source+orderedAt+':'+index,sku:'SKU',name:'Товар',orderedAt,
  status:'Доставлен',quantity:1,price:100,currency:'RUB'
 }));
 const period={from:'2026-11-26',to:'2026-11-30'};
 const lastWB=makeOrders('wb-fbs',2,'2026-11-30T10:00:00+03:00');
 const database={products:[],orderSnapshots:[
  {source:'wb-fbs',...period,rows:[
   ...makeOrders('wb-fbs',5,'2026-11-26T10:00:00+03:00'),
   ...makeOrders('wb-fbs',4,'2026-11-27T10:00:00+03:00'),
   ...makeOrders('wb-fbs',3,'2026-11-29T10:00:00+03:00'),
   ...lastWB,{...lastWB[0],id:'second line',sku:'SECOND'}
  ]},
  {source:'ozon-fbo',...period,rows:makeOrders('ozon-fbo',1,'2026-11-29T21:00:00Z')}
 ]};
 const dispose=mountMarketplaceOrders({root,database,save:()=>{}});
 const result=()=>[...root.querySelectorAll('.chart-main-metric .orders-last-day > *')].map(node=>node.textContent);
 assert.deepEqual(result(),['30.11.2026','3 заказа','3-е место из 5']);
 const source=root.querySelector('#orders-source');
 source.value='wb-fbs';
 source.oninput();
 assert.deepEqual(result(),['30.11.2026','2 заказа','4-е место из 5']);
 dispose();dom.window.close();
});

test('daily chart supports bars and line views with average summary',async()=>{const {renderDailyOrders}=await import('../marketplace-orders.js'),rows=[{source:'wb-fbs',orderId:'1',orderedAt:date()}],bars=new JSDOM(renderDailyOrders(rows)).window.document,lines=new JSDOM(renderDailyOrders(rows,'lines')).window.document;assert.ok(bars.querySelector('svg rect'));assert.equal(lines.querySelectorAll('svg [data-chart-line]').length,2);assert.equal(lines.querySelectorAll('svg [data-chart-bar]').length,0);assert.equal(lines.querySelector('[data-chart-type=lines]').getAttribute('aria-pressed'),'true');assert.match(lines.querySelector('.orders-average').textContent,/Включая дни без заказов/);});

test('chart uses distinct integer ticks and fills a wide container',async()=>{const {renderDailyOrders}=await import('../marketplace-orders.js'),doc=new JSDOM(renderDailyOrders([{source:'wb-fbs',orderId:'a',orderedAt:date()}],'lines',1400)).window.document;assert.equal(doc.querySelector('svg').getAttribute('viewBox'),'0 0 1400 260');assert.deepEqual([...doc.querySelectorAll('.chart-axis text')].map(e=>e.textContent),['0','1']);assert.ok(doc.querySelector('[data-chart-day][tabindex="0"]'));});

test('order statistics deduplicate product rows and subtract full returns and cancellations by order date',async()=>{const {orderPeriodStatistics}=await import('../marketplace-orders.js'),base={source:'wb-fbs',orderedAt:'2026-10-29T12:00:00Z'},rows=[{...base,orderId:'1',status:'Доставлен'},{...base,orderId:'1',status:'Возврат'},{...base,orderId:'2',status:'Возврат'},{...base,orderId:'3',status:'Отменён'},{...base,orderId:'4',orderedAt:'2026-09-01T12:00:00Z',status:'Доставлен'},{...base,orderId:'5',orderedAt:'2025-01-01T12:00:00Z',status:'Доставлен'}],stats=orderPeriodStatistics(rows,new Date('2026-10-30T12:00:00Z'));assert.deepEqual(stats.map(s=>[s.key,s.total,s.returns,s.cancelled,s.net]),[['month',3,1,1,1],['year',4,1,1,2],['all',5,1,1,3]]);});

test('smooth chart curves pass through samples without overshooting nonnegative data',async()=>{const {smoothOrderPath}=await import('../marketplace-orders.js'),points=[[0,0],[10,40],[20,0],[30,0],[40,20]],path=smoothOrderPath(points),curves=[...path.matchAll(/C ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+)/g)];assert.equal(curves.length,4);curves.forEach((curve,i)=>{const y0=points[i][1],y1=Number(curve[2]),y2=Number(curve[4]),y3=Number(curve[6]);assert.equal(y3,points[i+1][1]);for(let sample=0;sample<=20;sample++){const t=sample/20,y=(1-t)**3*y0+3*(1-t)**2*t*y1+3*(1-t)*t*t*y2+t**3*y3;assert.ok(y>=Math.min(y0,y3)-1e-8&&y<=Math.max(y0,y3)+1e-8);}});});
test('reference style bars have rounded silhouettes gradients and total badges',async()=>{const {renderDailyOrders}=await import('../marketplace-orders.js'),rows=[{source:'wb-fbs',orderId:'a',orderedAt:'2026-10-29T12:00:00Z'},{source:'ozon-fbs',orderId:'b',orderedAt:'2026-10-29T12:00:00Z'}],doc=new JSDOM(renderDailyOrders(rows)).window.document;assert.equal(doc.querySelector('.chart-bar-value').textContent,'2');assert.match(doc.querySelector('.chart-bar-shell').getAttribute('d'),/ Q /);assert.ok(doc.querySelector('#orders-bar-ozon'));assert.ok(doc.querySelector('#orders-bar-wb'));assert.equal(doc.querySelectorAll('[data-chart-bar]').length,2);assert.ok(doc.querySelector('.chart-bar-badge'));});

test('five day moving average uses trailing calendar days including zero days',async()=>{const {rollingOrders5Days}=await import('../marketplace-orders.js'),rows=[{source:'wb-fbs',orderId:'a',orderedAt:'2026-10-24T12:00:00Z'},...Array.from({length:4},(_,i)=>({source:'ozon-fbs',orderId:String(i),orderedAt:'2026-10-29T12:00:00Z'}))],days=rollingOrders5Days(rows);assert.equal(days[0].average,.2);assert.equal(days.find(d=>d.day==='2026-10-28').average,.2);assert.equal(days.at(-1).average,.8);assert.deepEqual(rollingOrders5Days([]),[]);});

test('diagram grouping keeps history and displays a window of at most fourteen periods',async()=>{
 const {orderChartPeriods,rollingChartPeriods,chartVisiblePeriods}=await import('../marketplace-orders.js');
 const rows=Array.from({length:100},(_,index)=>({source:'wb-fbs',orderId:String(index),orderedAt:new Date(Date.UTC(2026,0,1+index,12)).toISOString()}));
 const days=orderChartPeriods(rows),weeks=orderChartPeriods(rows,'weeks'),months=orderChartPeriods(rows,'months');
 assert.equal(days.length,100);
 assert.equal(weeks.length,15);
 assert.equal(months.length,4);
 assert.equal(months.reduce((count,day)=>count+day.wb,0),100);
 assert.ok(weeks.every(day=>new Date(day.day+'T12:00:00Z').getUTCDay()===1));
 assert.deepEqual(rollingChartPeriods(rows,'weeks').map(day=>day.periodDay),weeks.map(day=>day.day));
 assert.deepEqual(chartVisiblePeriods(days),days.slice(86));
 assert.deepEqual(chartVisiblePeriods(days,0),days.slice(0,14));
});

test('sales scrolls both charts through loaded history and preserves five-day averages',()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const view=dom.window,frames=new Map();
 let nextFrame=0;
 view.requestAnimationFrame=callback=>{frames.set(++nextFrame,callback);return nextFrame;};
 view.cancelAnimationFrame=id=>frames.delete(id);
 const advance=time=>{
  for(const [id,callback] of [...frames]){
   frames.delete(id);
   callback(time);
  }
 };
 const rows=Array.from({length:40},(_,index)=>({
  source:'wb-fbs',orderId:String(index),sku:'a',name:'Товар',
  orderedAt:new Date(Date.UTC(2026,0,1+index,12)).toISOString(),status:'Доставлен',quantity:1
 }));
 mountMarketplaceOrders({root,database:{products:[],orderSnapshots:[{source:'wb-fbs',rows}]},save:()=>{}});
 const earlier=root.querySelector('#orders-chart-earlier'),later=root.querySelector('#orders-chart-later');
 const slider=root.querySelector('#orders-chart-position');
 const tracks=[...root.querySelectorAll('[data-chart-track]')];
 const chartPosition=track=>Number(track.getAttribute('transform').split(/[ (]/)[1])/-Number(track.dataset.step);
 const checkWindow=(from,to,latest)=>{
  assert.equal(root.querySelector('#orders-chart-range').textContent,from+' — '+to);
  const days=root.querySelectorAll('#orders-chart [data-chart-day]');
  assert.equal(days.length,14);
  assert.ok(days[0].dataset.chartLabel.startsWith(from));
  assert.ok(days[13].dataset.chartLabel.startsWith(to));
  assert.match(root.querySelector('#orders-moving-chart .rolling-latest').textContent,new RegExp('на '+to.replaceAll('.','[.]')));
  assert.equal(root.querySelector('#orders-moving-chart [data-chart-point]:not([aria-hidden]) .rolling-point-number').textContent,latest);
  assert.equal(slider.getAttribute('aria-valuetext'),from+' — '+to);
 };
 checkWindow('27.01.2026','09.02.2026','1');
 assert.equal(later.disabled,true);
 const began=view.performance.now();
 earlier.click();
 advance(began+80);
 for(const track of tracks)assert.ok(chartPosition(track)>25&&chartPosition(track)<26);
 advance(began+200);
 checkWindow('26.01.2026','08.02.2026','1');
 slider.value='7.25';
 slider.dispatchEvent(new dom.window.Event('input'));
 assert.deepEqual([...root.querySelectorAll('[data-chart-track]')],tracks);
 for(const track of tracks)assert.ok(Math.abs(chartPosition(track)-7.25)<.001);
 slider.value='0';
 slider.dispatchEvent(new dom.window.Event('input'));
 checkWindow('01.01.2026','14.01.2026','0,2');
 assert.equal(earlier.disabled,true);
 later.click();
 advance(view.performance.now()+200);
 checkWindow('02.01.2026','15.01.2026','0,4');
 root.querySelector('[data-chart-period=weeks]').click();
 assert.equal(slider.parentElement.hidden,true);
 assert.ok(root.querySelectorAll('#orders-chart [data-chart-day]').length<14);
 assert.match(root.querySelector('#orders-moving-chart .rolling-latest').textContent,/09[.]02[.]2026/);
 root.querySelector('[data-chart-period=days]').click();
 checkWindow('27.01.2026','09.02.2026','1');
 dom.window.close();
});

test('period switch controls both adjacent diagrams and shows gradient values plus WB counts',async()=>{const {renderDailyOrders,renderRollingOrders5Days}=await import('../marketplace-orders.js'),rows=Array.from({length:40},(_,i)=>({source:i%2?'ozon-fbs':'wb-fbs',orderId:String(i),sku:'a',name:'a',orderedAt:new Date(Date.UTC(2026,8,15+i,12)).toISOString(),status:'Доставлен',quantity:1})),dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');mountMarketplaceOrders({root,database:{products:[],orderSnapshots:[{source:'wb-fbs',rows}]},save:()=>{}});assert.equal(root.querySelectorAll('.orders-chart-grid>section').length,2);assert.equal(root.querySelectorAll('[data-chart-day]').length,14);root.querySelector('[data-chart-period=weeks]').click();assert.ok(root.querySelectorAll('[data-chart-day]').length<14);assert.equal(root.querySelector('[data-chart-period=weeks]').getAttribute('aria-pressed'),'true');assert.match(root.querySelector('#orders-moving-chart').textContent,/на конец периода/);const bars=new JSDOM(renderDailyOrders(rows,'bars',600,'weeks')).window.document,rolling=new JSDOM(renderRollingOrders5Days(rows,600)).window.document;assert.ok(bars.querySelector('.chart-wb-count text'));assert.equal(rolling.querySelectorAll('.rolling-point-number').length,14);assert.equal(rolling.querySelector('.rolling-value-badge').getAttribute('fill'),'url(#rolling-value-badge)');});

test('both marketplace lines have numeric gradient badges with separated equal values',async()=>{const {renderDailyOrders}=await import('../marketplace-orders.js'),rows=[{source:'wb-fbs',orderId:'w',orderedAt:'2026-10-29T12:00:00Z'},{source:'ozon-fbs',orderId:'o',orderedAt:'2026-10-29T12:00:00Z'}],doc=new JSDOM(renderDailyOrders(rows,'lines')).window.document,wb=doc.querySelector('[data-line-value=wb]'),oz=doc.querySelector('[data-line-value=ozon]');assert.equal(wb.querySelector('text').textContent,'1');assert.equal(oz.querySelector('text').textContent,'1');assert.equal(wb.querySelector('.orders-line-badge').getAttribute('fill'),'url(#orders-line-badge-wb)');assert.ok(Math.abs(Number(wb.querySelector('.orders-line-badge').getAttribute('cy'))-Number(oz.querySelector('.orders-line-badge').getAttribute('cy')))>=24);});
test('narrow charts shrink all fourteen periods without clipping early points or changing moving averages',async()=>{const {chartVisiblePeriods,renderDailyOrders,renderRollingOrders5Days,rollingOrders5Days}=await import('../marketplace-orders.js'),rows=Array.from({length:40},(_,i)=>({source:'wb-fbs',orderId:String(i),orderedAt:new Date(Date.UTC(2026,8,1+i,12)).toISOString()}));assert.deepEqual(chartVisiblePeriods([1,2,3,4,5,6]),[1,2,3,4,5,6]);for(const period of ['days','weeks','months'])for(const width of [200,280,360,720]){const daily=new JSDOM(renderDailyOrders(rows,'lines',width,period,false)).window.document,rolling=new JSDOM(renderRollingOrders5Days(rows,width,period)).window.document;for(const doc of [daily,rolling]){const svg=doc.querySelector('svg');assert.ok(Number(svg.getAttribute('viewBox').split(' ')[2])>=width);assert.ok(Number(svg.dataset.visiblePeriods)<=14);assert.equal(svg.style.height,'auto');assert.equal(svg.style.minWidth,'0');}if(period==='days'){assert.equal(Number(daily.querySelector('svg').dataset.visiblePeriods),14);assert.equal(Number(rolling.querySelector('svg').dataset.visiblePeriods),14);assert.equal(daily.querySelectorAll('[data-chart-day]').length,Number(daily.querySelector('svg').dataset.visiblePeriods));assert.ok(rolling.body.textContent.includes(String(rollingOrders5Days(rows).at(-1).average)));}}});
test('attention count deduplicates orders across item rows and is visible without activating the status filter',async()=>{const {orderActionCounts}=await import('../marketplace-orders.js');const rows=[{source:'ozon-fbs',orderId:'one',id:'item1',status:'Ожидает отгрузки'},{source:'ozon-fbs',orderId:'one',id:'item2',status:'Ожидает отгрузки'},{source:'wb-fbs',orderId:'two',status:'Заказан · ожидает сборки'},{source:'wb-fbs',orderId:'three',status:'Получен покупателем / выкуплен'}].map((row,i)=>({...row,id:row.id||String(i),sku:'sku-'+i,name:'Товар',orderedAt:date(),eventAt:date(),shipmentAt:'',quantity:1,price:100,currency:'RUB',substatus:'',rawStatus:''}));assert.deepEqual(orderActionCounts(rows),{orders:2,wb:1,ozon:1,positions:3});const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main');mountMarketplaceOrders({root,database:{products:[],orderSnapshots:[{source:'wb-fbs',rows:rows.filter(row=>row.source==='wb-fbs')},{source:'ozon-fbs',rows:rows.filter(row=>row.source==='ozon-fbs')}]},save:()=>{}});assert.equal(root.querySelector('[data-attention-count]').textContent,'2');assert.equal(root.querySelector('[data-action-count]').textContent,'2');assert.equal(root.querySelector('[data-action-only]').checked,false);
 const toggle=root.querySelector('#orders-attention');
 const sidebar=()=>root.querySelector('[data-action-only]');
 const table=root.querySelector('#orders-table');
 toggle.focus();
 toggle.click();
 assert.equal(toggle.getAttribute('aria-pressed'),'true');
 assert.equal(sidebar().checked,true);
 assert.equal(dom.window.document.activeElement,toggle);
 assert.doesNotMatch(table.textContent,/sku-3/);
 toggle.click();
 assert.equal(toggle.getAttribute('aria-pressed'),'false');
 assert.equal(sidebar().checked,false);
 assert.match(table.textContent,/sku-3/);
 sidebar().focus();
 sidebar().click();
 assert.equal(toggle.getAttribute('aria-pressed'),'true');
 assert.equal(dom.window.document.activeElement,sidebar());
 root.querySelector('[data-status-reset]').click();
 assert.equal(toggle.getAttribute('aria-pressed'),'false');
 assert.equal(sidebar().checked,false);
 const source=root.querySelector('#orders-source');source.value='wb-fbs';source.dispatchEvent(new dom.window.Event('input'));assert.equal(root.querySelector('[data-attention-count]').textContent,'1');});

test('sales rows open only their saved article label without API requests or changing orders',async()=>{const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),row=(sku,id)=>({source:'wb-fbs',status:'Заказан · ожидает сборки',substatus:'',rawStatus:'new',id,orderId:id,sku,name:sku,orderedAt:date(),quantity:1,price:100,currency:'RUB'}),database={products:[{sku:'first',labelPdf:{data:'data:application/pdf;base64,JVBERi0='}},{sku:'second'}],orderSnapshots:[{source:'wb-fbs',rows:[row('first','a'),row('second','b')]}]},before=structuredClone(database);let opened='',saves=0;mountMarketplaceOrders({root,database,save:()=>saves++,onOpenLabel:sku=>{opened=sku;}});const first=root.querySelector('[data-order-label-sku="first"]'),missing=root.querySelector('[data-order-label-sku="second"]');assert.equal(first.textContent,'Открыть этикетку');assert.equal(first.disabled,false);assert.equal(missing.disabled,true);assert.equal(missing.textContent,'Нет этикетки');first.click();await Promise.resolve();assert.equal(opened,'first');missing.click();await Promise.resolve();assert.equal(opened,'first');assert.equal(saves,0);assert.deepEqual(database,before);dom.window.close();});

test('Продажи · при лимите FBW нет повторного напоминания, после паузы загружается только FBW',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const day=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
 const old={source:'wb-fbw',updatedAt:new Date(Date.now()-3600000).toISOString(),from:day,to:day,rows:[]};
 const database={products:[],orderSnapshots:[old]};
 const calls=[];
 let limited=true;
 const dispose=mountMarketplaceOrders({root,mode:'prepare',database,save:()=>true,requester:async op=>{
  calls.push(op);
  if(op==='wbReportOrders'&&limited)throw Object.assign(Error('Лимит WB'),{status:429,retryAfterMs:400});
  if(op.startsWith('wbReport'))return [];
  if(op==='wbOrders')return {orders:[],next:0};
  if(op==='ozonFbo')return {postings:[],has_next:false};
  return {postings:[],has_next:false};
 }});
 try{
  const $=s=>root.querySelector(s),alert=$('.table-freshness-alert');
  assert.equal(alert.hidden,false);
  await $('.freshness-refresh').onclick();
  assert.equal(database.orderSnapshots.find(s=>s.source==='wb-fbw'),old);
  assert.equal(alert.hidden,true,$('#orders-progress').textContent);
  const retry=$('.orders-limits button');
  assert.equal(retry.disabled,true);
  assert.match($('.orders-limits').textContent,/WB · FBW.*Лимит WB до .*МСК.*сохранённые/);
  const filter=$('#orders-source');
  filter.value='wb-fbs';filter.oninput();
  assert.equal($('.orders-limits').hidden,true);
  filter.value='all';filter.oninput();
  assert.equal($('.orders-limits').hidden,false);
  calls.length=0;
  await retry.onclick();
  assert.deepEqual(calls,[]);
  limited=false;
  await new Promise(resolve=>setTimeout(resolve,450));
  assert.equal(retry.disabled,false);
  await retry.onclick();
  assert.deepEqual(calls,['wbReportOrders','wbReportSales']);
  assert.equal($('.orders-limits').hidden,true);
  assert.equal(alert.hidden,true);
  assert.notEqual(database.orderSnapshots.find(s=>s.source==='wb-fbw'),old);
 }finally{dispose();dom.window.close();}
});

test('Продажи · общая кнопка во время лимита не повторяет статистику через цены FBS',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const calls=[],database={products:[],orderSnapshots:[]};
 const dispose=mountMarketplaceOrders({root,mode:'prepare',database,save:()=>true,requester:async op=>{
  calls.push(op);
  if(op==='wbOrders')return {orders:[{id:19,article:'demo',rid:'demo-id',createdAt:new Date(Date.now()-1000).toISOString(),convertedPrice:30000,convertedCurrencyCode:643}],next:0};
  if(op==='wbStatuses')return {orders:[{id:19,wbStatus:'sold'}]};
  if(op==='wbReportOrders')throw Object.assign(Error('Лимит WB'),{status:429,retryAfter:180});
  return {postings:[],has_next:false};
 }});
 try{
  const load=root.querySelector('#orders-refresh');
  await load.onclick();
  assert.equal(calls.filter(op=>op==='wbReportOrders').length,1);
  calls.length=0;
  await load.onclick();
  assert.ok(calls.includes('wbOrders'));
  assert.ok(!calls.includes('wbReportOrders'));
  assert.equal(root.querySelector('.orders-limits button').disabled,true);
  assert.equal(root.querySelector('.table-freshness-alert').hidden,true);
 }finally{dispose();dom.window.close()}
});
test('WB · при 429 статистика заказов ждёт локальную минуту и более длинное ограничение площадки',async()=>{
 for(const seconds of [5,180]){
  let count=0;
  const read=()=>orderRequest('wbReportOrders',{wbToken:'demo-'+seconds},{},async()=>{
   count++;
   return new Response('',{status:429,headers:{'X-Ratelimit-Retry':String(seconds),'Retry-After':'4'}});
  });
  const expected=Math.max(seconds,61)*1000;
  await assert.rejects(read(),err=>err.status===429&&err.retryAfterMs===expected);
  await assert.rejects(read(),err=>err.status===429&&err.retryAfterMs>expected-2000);
  assert.equal(count,1);
 }
});

test('Подготовка заказов · фильтр по площадке и общий список возвратов и отмен с разными метками',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const make=(source,id,status,substatus='',rawStatus='')=>({source,id,orderId:id,sku:'demo',name:'Тест',quantity:1,price:200,currency:'RUB',orderedAt:date(),status,substatus,rawStatus,shipmentAt:'',eventAt:''});
 const rows=[
  {...make('wb-fbw','1','Продан','','saleID=R22'),origin:'Склад тест',destination:'Тестовый край'},
  make('wb-fbs','2','Отменён'),
  {...make('ozon-fbs','3','Отменён','posting_returned_to_warehouse','cancelled'),origin:'Запад',destination:'Восток'},
  make('ozon-fbo','4','В пути','Отменено'),
  make('wb-fbs','5','Заказан · ожидает сборки')
 ];
 const database={products:[],orderSnapshots:[...new Set(rows.map(r=>r.source))].map(source=>({source,from,to,updatedAt:date(),rows:rows.filter(r=>r.source===source)}))};
 const calls=[];
 const dispose=mountMarketplaceOrders({root,mode:'prepare',database,save:()=>true,requester:async op=>{calls.push(op);return {postings:[],has_next:false}}});
 try{
  const $=s=>root.querySelector(s),buttons=k=>$('[data-sales-view="'+k+'"]');
  const count=s=>root.querySelectorAll(s).length;
  buttons('exceptions').click();
  assert.equal(count('.stock-item-row'),4);
  assert.equal(count('[data-outcome=return]'),2);
  assert.equal(count('[data-outcome=cancel]'),2);
  assert.equal(count('.stock-market-group'),2);
  assert.match($('.sale-route').textContent,/Склад тест.*Тестовый край/);
  buttons('ozon').click();
  assert.equal(count('.stock-item-row'),2);
  assert.equal(count('.stock-market-group[data-market=wb]'),0);
  assert.equal(count('#orders-sync-status p'),2);
  assert.match($('.sale-route').textContent,/Кластер отгрузки · Запад.*Кластер доставки · Восток/);
  assert.equal(buttons('exceptions').getAttribute('aria-pressed'),'true');
  assert.equal($('#orders-source').value,'ozon');
  buttons('wb').click();
  $('#orders-attention').click();
  assert.equal(count('.stock-item-row'),1);
  assert.equal(count('.sale-outcome'),0);
  assert.equal(buttons('exceptions').getAttribute('aria-pressed'),'false');
  buttons('orders').click();
  assert.equal(count('.stock-item-row'),3);
  assert.equal(count('[data-order-print]'),3);
  buttons('all').click();
  assert.equal(count('.stock-item-row'),5);
  assert.deepEqual(calls,[]);
  buttons('ozon').click();
  await $('#orders-refresh').onclick();
  assert.ok(calls.includes('ozonFbo')&&calls.includes('ozonFbs'));
  assert.ok(!calls.some(op=>op.startsWith('wb')));
 }finally{dispose();dom.window.close()}
});
