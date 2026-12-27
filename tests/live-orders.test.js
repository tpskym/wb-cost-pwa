import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,createCipheriv} from 'node:crypto';
import {zipSync} from 'fflate';
import {JSDOM} from 'jsdom';
import {enableLive,resetLive} from '../live-sync.js?v=0.2.586';
import {orderScope,readLiveOzonDay,liveEvidence,liveStatus} from '../live-orders.js?v=0.2.586';
import {orderRequest,orderPeriod,loadOrderSource,mountMarketplaceOrders} from '../marketplace-orders.js';
import {mountDailyOrders} from '../daily-orders.js';
import {collectBuyouts} from '../daily-finance.js';
import {dayKey} from '../ozon-analytics.js';

const keys={wbToken:'test-shop',ozonClient:'42',ozonKey:'test-ozon'};
const at=Date.now()-35000,day=n=>dayKey(new Date(Date.now()+n*86400000));
const today=day(0),from=day(-6),yesterday=day(-1);
const time=today+'T12:00:00';
const part=rows=>({at,from,to:today,rows});
const ozon={id:'ozon-fbs:1:ABC',source:'ozon-fbs',orderId:'1',sku:'ABC',name:'Box',orderedAt:time,eventAt:'',shipmentAt:'',quantity:1,price:455,currency:'RUB',status:'В доставке',substatus:'',rawStatus:'delivering'};
const report={srid:'R',date:time,priceWithDisc:232,finishedPrice:200,supplierArticle:'SKU',warehouseType:'Склад WB'};
const snapshot={version:1,from,today,at,parts:{
 wbOrders:part([{id:27,createdAt:time,article:'XZ',rid:'R1',price:34000,currencyCode:643}]),
 wbStatuses:part([{id:27,supplierStatus:'new',wbStatus:'waiting'}]),
 wbReportOrders:part([report,{...report,srid:'R1',warehouseType:'Склад продавца',priceWithDisc:370}]),
 wbReportSales:part([{...report,saleID:'S1'},{...report,saleID:'S2',date:yesterday+'T22:00:00Z'},{...report,saleID:'S3',date:yesterday+'T14:00:00',lastChangeDate:time}]),
 'wb-fbs':part([{id:'wb-fbs:27',imageUrl:'https://test.wb.ru/image.jpg'}]),
 'ozon-fbs':part([ozon]),'ozon-fbo':part([]),
 ozonDays:part([{date:today,updatedAt:new Date(at).toISOString(),buyouts:[],refunds:[],rows:[]}])
},errors:{}};

test('daily and incremental WB requests use different dates and share one snapshot',async()=>{
 let reads=0;
 const scope=orderScope(keys,{read:async()=>{reads++;return snapshot;}});
 const request=(op,body)=>orderRequest(op,scope,body,()=>assert.fail('unexpected marketplace request'));
 const sales=await request('wbReportSales',{dateFrom:today,flag:1});
 assert.deepEqual(sales.map(r=>r.saleID),['S1','S2']);
 assert.equal(collectBuyouts(sales,today,[today]).updatedAt,new Date(at).toISOString());
 const fresh={day:today,updatedAt:new Date(at+10000).toISOString(),items:[]};
 assert.equal(collectBuyouts(sales,today,[today],{days:[],preview:fresh}).days[0],fresh);
 const changes=await request('wbReportSales',{dateFrom:today+'T00:00:00.000',flag:0});
 assert.deepEqual(changes.map(r=>r.saleID),['S1','S2','S3']);
 const period={...orderPeriod(today,today),credentials:scope};
 const fbs=await loadOrderSource('wb-fbs',period,request,undefined,async()=>{});
 assert.equal(fbs[0].price,340);
 assert.match(fbs[0].status,/Заказан/);
 assert.equal(fbs[0].imageUrl,'https://test.wb.ru/image.jpg');
 assert.equal((await loadOrderSource('wb-fbw',period,request))[0].orderId,'R');
 const postings=await loadOrderSource('ozon-fbs',period,request);
 assert.equal(postings[0].sku,'ABC');
 postings[0].sku='edited';
 assert.equal(ozon.sku,'ABC');
 assert.deepEqual(await loadOrderSource('ozon-fbo',period,request),[]);
 assert.equal((await readLiveOzonDay(scope,today)).date,today);
 assert.equal(reads,1);
 assert.equal(liveEvidence(scope).at,at);
});

test('missing period and failed link cannot silently turn into direct requests or empty data',async()=>{
 const invoke=async read=>{
  const scope=orderScope(keys,{read});
  await assert.rejects(orderRequest('wbReportSales',scope,{dateFrom:today,flag:1},()=>assert.fail('bypass')),/Нет полного периода|связи/);
  assert.ok(liveEvidence(scope).bypass);
 };
 await invoke(async()=>({...snapshot,parts:{}}));
 await invoke(async()=>({...snapshot,parts:{wbReportSales:{...snapshot.parts.wbReportSales,to:yesterday}}}));
 await invoke(async()=>{throw Error('нет связи');});
 assert.match(liveStatus({...snapshot,errors:{wbReportSales:429}}),/лимит/);
 assert.match(liveStatus({...snapshot,offline:true}),/нет связи/);
});

test('historical, unlinked and one-off direct reads keep marketplace transport',async()=>{
 let requests=0;
 const direct=async()=>{requests++;return Response.json([{srid:'legacy'}]);};
 const reader=()=>assert.fail('unexpected cloud access');
 await orderRequest('wbReportOrders',orderScope(keys,{read:reader}),{dateFrom:day(-7),flag:1},direct);
 await orderRequest('wbReportSales',orderScope(keys,{direct:true,read:reader}),{dateFrom:today,flag:1},direct);
 await orderRequest('wbOrders',orderScope(keys,{read:async()=>null}),{dateFrom:Date.now()/1000,dateTo:Date.now()/1000},direct);
 assert.equal(requests,3);
});

function seal(data){
 const sha=s=>createHash('sha256').update(s).digest();
 const secret=sha(['workshop:live:v1',keys.wbToken,keys.ozonClient,keys.ozonKey].join('\n')).toString('hex');
 const id=sha('read:'+secret).toString('hex'),iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',sha('box:'+secret),iv);
 cipher.setAAD(Buffer.from(id));
 const zipped=zipSync({data:Buffer.from(JSON.stringify(data))});
 return {fields:{box:{stringValue:Buffer.concat([iv,cipher.update(zipped),cipher.final(),cipher.getAuthTag()]).toString('base64')}}};
}
test('first refresh, repeated refresh and day ledger use one encrypted document without contacting either marketplace',async t=>{
 const dom=new JSDOM('<div id="sales"></div><div id="ledger"></div>');
 const doc=dom.window.document,root=doc.querySelector('#sales'),ledger=doc.querySelector('#ledger');
 const database={products:[],orderSnapshots:[]};
 const config={database,getCredentials:()=>keys};
 const dispose=mountMarketplaceOrders({...config,root,save:()=>true});
 const close=mountDailyOrders({...config,root:ledger,standalone:true});
 t.after(()=>{dispose();close();dom.window.close();resetLive();});
 const requests=[];
 enableLive();
 t.mock.method(globalThis,'fetch',async url=>{
  requests.push(new URL(url).hostname);
  assert.equal(new URL(url).hostname,'firestore.googleapis.com');
  return Response.json(seal({...snapshot,errors:{wbReportSales:429}}));
 });
 for(let i=0;i<2;i++)await root.querySelector('#orders-refresh').onclick();
 assert.deepEqual(requests,['firestore.googleapis.com']);
 assert.equal(database.orderSnapshots.length,4,root.querySelector('#orders-progress').textContent);
 assert.ok(database.orderSnapshots.every(s=>s.updatedAt===new Date(at).toISOString()&&s.from===from));
 assert.equal(database.orderSnapshots.find(s=>s.source==='wb-fbs').rows[0].sellerPrice,370);
 assert.match(root.querySelector('#orders-progress').textContent,/Сервер Mac.*лимит/);
 assert.ok(!root.querySelector('#orders-progress + button').hidden);
 await ledger.querySelector('.day-load').onclick();
 assert.match(ledger.textContent,/Сервер Mac/);
 ledger.querySelectorAll('.day-switch button')[1].click();
 await ledger.querySelector('.day-load').onclick();
 assert.match(ledger.textContent,/Сервер Mac.*лимит/);
 assert.equal(ledger.querySelectorAll('.day-card').length,2);
 assert.deepEqual(requests,['firestore.googleapis.com']);
});

test('after a long break a normal refresh does not claim missing dates or fetch history until explicitly requested',async t=>{
 const dom=new JSDOM('<div id="sales"></div>'),root=dom.window.document.querySelector('#sales');
 const first=day(-24),last=day(-16);
 const database={products:[],orderSnapshots:[{source:'ozon-fbo',from:first,to:last,updatedAt:last+'T14:00:00Z',rows:[]}]};
 const dispose=mountMarketplaceOrders({root,database,getCredentials:()=>keys,save:()=>true});
 t.after(()=>{dispose();dom.window.close();resetLive();});
 enableLive();
 const requests=[];
 t.mock.method(globalThis,'fetch',async url=>{
  const {hostname}=new URL(url);
  requests.push(hostname);
  if(hostname==='firestore.googleapis.com')return Response.json(seal(snapshot));
  return Response.json({postings:[],cursor:'',has_next:false});
 });
 root.querySelector('#orders-source').value='ozon-fbo';
 const refresh=root.querySelector('#orders-refresh');
 for(let i=0;i<2;i++)await refresh.onclick();
 assert.deepEqual(requests,['firestore.googleapis.com']);
 assert.equal(database.orderSnapshots[0].resumeFrom,last);
 assert.equal(database.orderSnapshots[0].from,from);
 const bypass=root.querySelector('#orders-progress + button');
 assert.equal(bypass.hidden,false);
 await bypass.onclick();
 assert.deepEqual(requests,['firestore.googleapis.com','api-seller.ozon.ru']);
 assert.equal(database.orderSnapshots[0].from,first);
 assert.equal(database.orderSnapshots[0].resumeFrom,undefined);
 assert.ok(bypass.hidden);
 const fresh=database.orderSnapshots[0];
 await refresh.onclick();
 assert.equal(database.orderSnapshots[0],fresh);
 assert.match(root.querySelector('#orders-progress').textContent,/более свежие/);
 assert.equal(requests.length,2);
});

test('first phone refresh on a missing Firestore document cannot leak into direct marketplace requests',async t=>{
 const oldFetch=globalThis.fetch;
 const oldAndroid=globalThis.Android;
 t.after(()=>{globalThis.fetch=oldFetch;globalThis.Android=oldAndroid;});
 let reads=0,unexpected=0;
 globalThis.Android={liveKey:()=>'b'.repeat(64)};
 globalThis.fetch=async url=>{
  if(new URL(url).hostname==='firestore.googleapis.com')reads++;else unexpected++;
  return new Response(null,{status:403});
 };
 enableLive({required:true});
 const credentials=orderScope(keys);
 const direct=async()=>{unexpected++;throw Error('unexpected marketplace request');};
 for(const op of ['wbReportOrders','wbReportSales']){
  await assert.rejects(orderRequest(op,credentials,{dateFrom:today,flag:1},direct),/Firebase/);
 }
 await assert.rejects(readLiveOzonDay(credentials,today),/Firebase/);
 assert.equal(unexpected,0);
 assert.equal(reads,1);
});
