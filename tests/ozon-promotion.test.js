import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {strToU8,zipSync} from 'fflate';
import {loadOzonPerformance,performanceRequest,savePerformanceCredentials} from '../ozon-performance.js';
import {handleOzonPerformance} from '../ozon-performance-extension/worker.js';
import {blankProduct,validateDB} from '../calc.js';
import {marketRequest} from '../marketplace-api.js';
import {campaignSnapshot,hiddenArchivedCampaigns,loadOzonQueries,loadRecentOzonQueries,parseOzonPerformanceRows,promotionDays,readPastedOzonQueries} from '../ozon-promotion.js';
import {mountOzonPromotion} from '../ozon-promotion-ui.js';

const article='stand-white';
const dates={from:'2026-11-19',to:'2026-11-21'};
const row=(date,sku,clicks,expense)=>[date,sku,100,clicks,expense,3,600];
const headers=['Дата','SKU','Показы','Клики','Расход, ₽, с НДС','Заказы','Продажи, ₽'];
const csv=(rows)=>[headers,...rows].map(row=>'"'+row.join(';')+'"').join('\r\n');
const uuid='0c159c60-ab92-46d9-9a6b-d225dbf5c7b1';
const access={id:'test@performance.ozon.ru',secret:'fake-secret'};
const cpc=(id)=>({id,title:'Подставки',paymentType:'CPC',advObjectType:'SKU',state:'CAMPAIGN_STATE_RUNNING'});

test('daily analytics remembers the start date and opens through the current Moscow day',()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const root=window.document.querySelector('main');
 const product={id:'stand',name:'Подставка',sku:article};
 let now=new Date('2026-11-23T20:00:00Z');
 const mount=state=>mountOzonPromotion({
  root,state,getProducts:()=>[product],getSelectedProductId:()=>product.id,
  getCredentials:()=>({}),getPromotion:()=>({products:[]}),now:()=>now
 });
 const update=(input,value)=>{
  input.value=value;
  input.dispatchEvent(new window.Event('input',{bubbles:true}));
 };
 let dispose=mount({tab:'daily'});
 let form=root.querySelector('[data-promotion-filters]');
 update(form.elements.from,'2026-11-17');
 update(form.elements.to,'2026-11-20');
 assert.equal(form.elements.to.value,'2026-11-20');
 dispose();

 now=new Date('2026-11-23T21:01:00Z');
 dispose=mount({tab:'daily'});
 form=root.querySelector('[data-promotion-filters]');
 assert.equal(form.elements.from.value,'2026-11-17');
 assert.equal(form.elements.to.value,'2026-11-24');
 update(form.elements.to,'2026-11-20');
 root.querySelector('[data-promotion-tab="queries"]').click();
 root.querySelector('[data-promotion-tab="daily"]').click();
 assert.equal(form.elements.from.value,'2026-11-17');
 assert.equal(form.elements.to.value,'2026-11-24');
 assert.equal(form.elements.to.max,'2026-11-24');
 dispose();window.close();
});

test('search queries use the exact Ozon SKU and display the actual reporting period in Moscow',async()=>{
 const credentials={ozonClient:'123',ozonKey:'fake-key'};
 const result=await loadOzonQueries(['444','445'],dates,(operation,body)=>marketRequest('ozon',operation,credentials,body,async(url,options)=>{
  assert.equal(url,'https://api-seller.ozon.ru/v1/analytics/product-queries/details');
  assert.equal(options.headers['Client-Id'],'123');
  assert.deepEqual(JSON.parse(options.body),{
   skus:['444','445'],page:0,page_size:100,limit_by_sku:15,date_from:'2026-11-19T00:00:00.000+03:00',
   date_to:'2026-11-21T23:59:59.999+03:00',sort_by:'BY_SEARCHES',sort_dir:'DESCENDING'
  });
  return Response.json({analytics_period:{date_from:'2026-11-18T21:00:00Z',date_to:'2026-11-21T20:59:59Z'},page_count:1,queries:[
   {sku:444,query:'подставка',unique_search_users:'12',unique_view_users:0},
   {sku:445,query:'подставка',unique_search_users:20,order_count:2,gmv:399,currency:'RUB'},
   {sku:555,query:'другой товар',unique_search_users:55}
  ]});
 }));
 assert.deepEqual(result.period,dates);
 assert.deepEqual(result.requestedPeriod,dates);
 assert.deepEqual(result.ids,['444','445']);
 assert.deepEqual(result.rows.map(row=>[row.sku,row.query,row.searches,row.views,row.currency]),
  [['445','подставка',20,null,'₽'],['444','подставка',12,0,'']]);
});

test('advertising statistics load a daily archive and distinguish zeros, missing metrics and missing days',async()=>{
 const requests=[],progress=[];
 const archive=zipSync({
  'reports/1000-statistics.csv':strToU8(csv([row('19.11.2026',444,0,0),row('20.11.2026',444,5,'25,00'),row('20.11.2026',555,20,35)])),
  'statistics.csv':strToU8('Кампания по продвижению товаров № 2000\n'+csv([row('20.11.2026',444,10,'37,50')]))
 });
 let checks=0;
 const report=await loadOzonPerformance(['444'],dates,access,async(operation,body,token)=>{
  requests.push(operation);
  if(operation==='token'){
   assert.deepEqual(body,access);
   return {access_token:'bearer'};
  }
  assert.equal(token,'bearer');
  if(operation==='campaigns')return {list:[{...cpc('1000'),paymentType:undefined},{...cpc('2000'),advObjectType:undefined},
   {...cpc('3000'),paymentType:'CPO'},{...cpc('4000'),state:'CAMPAIGN_STATE_ARCHIVED'}]};
  if(operation==='submit'){
   assert.deepEqual(body,{campaigns:['1000','2000'],dateFrom:dates.from,dateTo:dates.to});
   return {UUID:uuid};
  }
  assert.equal(body.uuid,uuid);
  if(operation==='status')return {state:checks++?'OK':'IN_PROGRESS'};
  assert.equal(operation,'report');
  return Buffer.from(archive).toString('base64');
 },{wait:async()=>{},onProgress:(i,total)=>progress.push([i,total])});
 assert.deepEqual(requests,['token','campaigns','submit','status','status','report']);
 assert.deepEqual(progress,[[1,1]]);
 assert.equal(report.archived,1);
 assert.deepEqual(report.lookup,{skus:['444'],listed:4,clickCampaigns:3,requested:2,productRows:4,matchedRows:3,unavailable:[]});
 const days=promotionDays(report.rows,dates.from,dates.to);
 assert.deepEqual(days.map(day=>day.metrics?.clicks??null),[0,15,null]);
 assert.deepEqual(days.map(day=>day.metrics?.expense??null),[0,62.5,null]);
 assert.equal(days[1].metrics.cart,null);
 assert.equal(promotionDays(report.rows,dates.from,dates.to,'2000')[1].metrics.clicks,10);
 const aggregate=[['Дата добавления',...headers.slice(1)],row('19.11.2026',444,5,25)];
 assert.throws(()=>parseOzonPerformanceRows(aggregate,{...dates,campaignId:'1000',ids:['444']}),/не совпали с запрошенным/);
});

test('an absent campaign CSV is retried separately without losing its neighbours',async()=>{
 const archive=zipSync({'1000.csv':strToU8(csv([row('20.11.2026',444,5,25)]))});
 const submissions=[];
 const report=await loadOzonPerformance(['444'],dates,access,async(operation,body)=>{
  if(operation==='token')return {access_token:'bearer'};
  if(operation==='campaigns')return {list:[cpc('1000'),cpc('51897894')]};
  if(operation==='submit'){submissions.push(body.campaigns);return {UUID:uuid};}
  if(operation==='status')return {state:'OK'};
  assert.equal(operation,'report');
  if(submissions.length===1)return Buffer.from(archive).toString('base64');
  throw Object.assign(Error('Отчёт недоступен'),{status:404});
 });
 assert.deepEqual(submissions,[['1000','51897894'],['51897894']]);
 assert.deepEqual(report.lookup.unavailable,['51897894']);
 assert.deepEqual(report.rows.map(row=>[row.campaignId,row.clicks]),[['1000',5]]);
});

test('recent Ozon days are fetched by SKU and combined with disjoint historical dates',async()=>{
 const period={from:'2026-11-21',to:'2026-11-23'},sku='6035112693';
 const requests=[];
 const report=await loadOzonPerformance([sku],period,access,async(operation,body)=>{
  requests.push(operation);
  if(operation==='token')return {access_token:'bearer'};
  if(operation==='campaigns')return {list:[cpc('51897894')]};
  if(operation==='recent'){
   assert.deepEqual(body,{campaignIds:['51897894'],dateFrom:'2026-11-22',dateTo:'2026-11-23'});
   return {rows:[
    {campaignId:'51897894',date:'2026-11-23',sku,views:'171',clicks:'10',expense:'68,55',toCart:'2',orders:'0',sales:'0'},
    {campaignId:'51897894',date:'2026-11-23',sku:'555',clicks:'900'},
    {campaignId:'777',date:'2026-11-23',sku,clicks:'800'}
   ]};
  }
  if(operation==='submit'){
   assert.deepEqual(body,{campaigns:['51897894'],dateFrom:'2026-11-21',dateTo:'2026-11-21'});
   return {UUID:uuid};
  }
  if(operation==='status')return {state:'OK'};
  assert.equal(operation,'report');
  return Buffer.from(csv([row('21.11.2026',sku,5,25)])).toString('base64');
 },{today:'2026-11-23'});
 assert.deepEqual(requests,['token','campaigns','recent','submit','status','report']);
 const days=promotionDays(report.rows,period.from,period.to);
 assert.deepEqual(days.map(day=>day.metrics?.clicks??null),[5,null,10]);
 const current=days[2].metrics;
 assert.deepEqual([current.views,current.cart,current.expense,current.orders,current.totalSales],[171,2,68.55,0,null]);
});

test('extension sends credentials only to the documented Performance API operations',async()=>{
 const type='workshop-ozon-performance';
 const sender={url:'https://tpskym.github.io/wb-cost-pwa/#analytics',frameId:0};
 const denied=()=>assert.fail('No network request expected');
 assert.equal(await handleOzonPerformance({type,operation:'ping'}, {...sender,url:'https://tpskym.github.io/other/'},denied),undefined);
 assert.equal(await handleOzonPerformance({type,operation:'ping'}, {...sender,frameId:1},denied),undefined);
 assert.equal((await handleOzonPerformance({type,operation:'submit',token:'bearer',body:{campaigns:['https://invalid']}},sender,denied)).ok,false);
 const token=await handleOzonPerformance({type,operation:'token',body:access},sender,async(url,options)=>{
  assert.equal(url,'https://api-performance.ozon.ru/api/client/token');
  assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body),{client_id:access.id,client_secret:access.secret,grant_type:'client_credentials'});
  return Response.json({access_token:'bearer'});
 });
 assert.equal(token.data.access_token,'bearer');
 const submitted=await handleOzonPerformance({type,operation:'submit',token:'bearer',
  body:{campaigns:['1000'],dateFrom:dates.from,dateTo:dates.to}},sender,async(url,options)=>{
  assert.equal(url,'https://api-performance.ozon.ru/api/client/statistics');
  assert.equal(options.headers.Authorization,'Bearer bearer');
  assert.equal(JSON.parse(options.body).groupBy,'DATE');
  return Response.json({UUID:uuid});
 });
 assert.equal(submitted.data.UUID,uuid);
 assert.equal((await handleOzonPerformance({type,operation:'ping'},sender,denied)).data.version,2);
 const recentBody={campaignIds:['51897894'],dateFrom:'2026-11-23',dateTo:'2026-11-23'};
 const recent=await handleOzonPerformance({type,operation:'recent',token:'bearer',body:recentBody},sender,async(url,options)=>{
  assert.equal(url,'https://api-performance.ozon.ru/api/client/statistics/products/sku');
  assert.equal(options.headers.Authorization,'Bearer bearer');
  assert.deepEqual(JSON.parse(options.body),recentBody);
  return Response.json({rows:[]});
 });
 assert.deepEqual(recent.data,{rows:[]});
});

test('a failed last-day fetch probes Ozon without credentials and retries only the interrupted request',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const calls=[],probes=[],stages=[];
 const sender={url:'https://tpskym.github.io/wb-cost-pwa/',frameId:0};
 const window={
  fetch:async(...args)=>{probes.push(args);return new Response(null,{status:404});},
  chrome:{runtime:{sendMessage(_id,message,reply){
   calls.push(message.operation);
   handleOzonPerformance(message,sender,async()=>{
    if(message.operation==='token')return Response.json({access_token:'bearer'});
    if(message.operation==='campaigns')return Response.json({list:[cpc('1010')]});
    if(calls.length===3)throw new TypeError('Failed to fetch');
    return Response.json({rows:[{campaignId:'1010',date:dates.to,sku:'444',clicks:7}]});
   }).then(reply);
  }}}
 };
 const request=(...args)=>performanceRequest(window,...args);
 const load=loadOzonPerformance(['444'],{from:dates.to,to:dates.to},access,
  (op,body,token)=>request(op,body,token,undefined,stage=>stages.push(stage)),{today:dates.to,allowArchiveFallback:false});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(stages,['загрузка статистики по дням']);
 assert.deepEqual(calls,['token','campaigns','recent']);
 assert.equal(probes.length,1);
 const [[url,options]]=probes;
 assert.equal(url,'https://api-performance.ozon.ru/');
 assert.deepEqual([options.method,options.credentials,options.referrerPolicy,options.headers,options.body],
  ['HEAD','omit','no-referrer',undefined,undefined]);
 t.mock.timers.tick(1000);
 assert.equal((await load).rows[0].clicks,7);
 assert.deepEqual(calls,['token','campaigns','recent','recent']);
});

test('a persistent outage identifies the stage without creating an archive, and Stop cancels the retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const calls=[],controller=new AbortController();
 const window={fetch:async()=>{throw Error('offline');},chrome:{runtime:{sendMessage(_id,{operation},reply){
  calls.push(operation);
  if(operation==='token')return reply({ok:true,data:{access_token:'bearer'}});
  if(operation==='campaigns')return reply({ok:true,data:{list:[cpc('1010')]}});
  reply({ok:false,error:'Ozon Performance API не ответил. Повторите загрузку.'});
 }}}};
 const request=(op,body,token)=>performanceRequest(window,op,body,token,controller.signal);
 const load=loadOzonPerformance(['444'],{from:dates.to,to:dates.to},access,request,{today:dates.to});
 await new Promise(resolve=>setImmediate(resolve));
 t.mock.timers.tick(1000);
 await assert.rejects(load,/загрузка статистики по дням.*Проверка связи с Ozon из браузера/);
 assert.deepEqual(calls,['token','campaigns','recent','recent']);
 await assert.rejects(request('submit',{},'bearer'),/не подтвердил создание/);
 const cancelled=request('recent',{},'bearer');
 await new Promise(resolve=>setImmediate(resolve));
 controller.abort();
 await assert.rejects(cancelled,{name:'AbortError'});
 t.mock.timers.tick(60000);
 assert.deepEqual(calls.slice(4),['submit','recent']);
});

test('only transient gateway errors are retried, never rejected credentials or report limits',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 for(const status of [400,401,403,429,502,503,504]){
  let calls=0;
  const window={chrome:{runtime:{sendMessage(_id,_message,reply){calls++;reply({ok:false,status});}}}};
  const result=assert.rejects(performanceRequest(window,'token',access),{status});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(1000);
  await result;
  assert.equal(calls,status>=500?2:1);
 }
});

test('positive sales with a zero count stay unconfirmed when the second response is from a different period',async()=>{
 const result=await loadRecentOzonQueries(['444'],'2026-11-23',async(operation,body)=>{
  assert.equal(operation,'productQueries');
  const recheck=body.sort_by==='BY_GMV';
  return {
   analytics_period:{date_from:recheck?'2026-11-15':'2026-11-16',date_to:'2026-11-22'},
   page_count:1,queries:[
    {sku:444,query:'подставка для эпл вотч',order_count:recheck?1:0,gmv:236,currency:'RUB'},
    {sku:444,query:'часы',order_count:0,gmv:0,currency:'RUB'}
   ]
  };
 });
 assert.deepEqual(result.rows.map(row=>[row.orders,row.sales]),[[null,236],[0,0]]);
});

test('promotion UI loads and refreshes campaigns from Performance API and preserves a note',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const doc=window.document,root=doc.querySelector('main');
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.();};
 const p={...blankProduct(),id:'p1',sku:article,name:'Подставка'};
 const database={schema:1,id:'db',products:[p]};
 let values=[row('20.11.2026',444,8,24)];
 let failReport=false;
 const calls=[],state={filters:{productId:p.id,...dates}};
 const mount=()=>mountOzonPromotion({
  root,state,getProducts:()=>[p],getSelectedProductId:()=>p.id,hydrateProductImages:()=>{},
  getCredentials:()=>({ozonClient:'123',ozonKey:'fake'}),getPromotion:()=>database.ozonPromotion??{products:[]},
  savePromotion:next=>{database.ozonPromotion=next;validateDB(structuredClone(database));return true;},
  now:()=>new Date('2026-11-23T10:00:00Z'),
  requestPerformance:async(w,operation)=>{
   assert.equal(w,window);
   switch(operation){
   case 'ping':return {version:1};
   case 'token':return {access_token:'fake-token'};
   case 'campaigns':return {list:[cpc('1010')]};
   case 'submit':return {UUID:uuid};
   case 'status':return {state:failReport?'ERROR':'OK'};
   case 'report':return Buffer.from(csv(values)).toString('base64');
   default:assert.fail(operation);
   }
  },
  request:async(market,op,credentials,body)=>{
   assert.equal(market,'ozon');calls.push(op);
   if(op==='info'){
    assert.deepEqual(body.offer_id,[article]);
    return {items:[{offer_id:'other',sku:555},{offer_id:article,sources:[{sku:444}]}]};
   }
   assert.deepEqual(body.skus,['444']);
   return {queries:[{sku:444,query:'подставка <img>',unique_search_users:10}],page_count:1};
  }
 });
 let dispose=mount();
 await root.querySelector('[data-load-queries]').onclick();
 assert.match(root.querySelector('[data-query-results]').textContent,/подставка <img>/);
 assert.equal(root.querySelector('[data-query-results] img'),null);
 root.querySelector('[data-promotion-tab="daily"]').click();
 root.querySelector('[data-promotion-view="products"]').click();
 const addNote=root.querySelector('[data-promotion-note="2026-11-20"]');
 addNote.click();
 const form=doc.querySelector('dialog form');
 form.elements.text.value='Поднял ставку до 10 ₽';
 form.elements.time.value='13:40';
 await form.onsubmit({preventDefault(){}});
 assert.match(root.querySelector('[data-promotion-note="2026-11-20"]').textContent,/13:40 МСК.*Поднял ставку/);
 const credentialsForm=root.querySelector('[data-performance-credentials]');
 credentialsForm.elements.namedItem('id').value=access.id;
 credentialsForm.elements.namedItem('secret').value=access.secret;
 await credentialsForm.onsubmit({preventDefault(){}});
 values=[row('20.11.2026',444,10,36)];
 await root.querySelector('[data-load-performance]').onclick();
 assert.deepEqual(calls,['info','productQueries','info','info']);
 assert.equal(root.querySelector('input[type="file"]'),null);
 assert.match(root.querySelector('[data-daily-results]').textContent,/Ozon Performance API/);
 root.querySelector('[data-promotion-campaign]').click();
 assert.match(doc.querySelector('dialog .marketplace-profit-targets').textContent,/Подставки · № 1010/);
 doc.querySelector('dialog [data-close-campaigns]').click();
 assert.deepEqual(database.ozonPromotion.products[0].performance.rows.map(r=>[r.day,r.clicks,r.expense]),
  [['2026-11-20',10,36]]);
 assert.doesNotMatch(JSON.stringify(database),/fake-secret/);
 assert.equal(root.querySelector('.promotion-daily-table tbody tr:nth-child(2) td:nth-child(3)').textContent,'10');
 // The same campaign and date now refer to another SKU. Replace the old
 // allocation once while retaining the first product’s note.
 values=[row('20.11.2026',555,13,39)];
 await root.querySelector('[data-load-performance]').onclick();
 assert.match(root.querySelector('[data-daily-results]').textContent,/SKU Ozon 555/);
 assert.equal(root.querySelector('[data-promotion-status]').textContent,'Статистика Ozon обновлена.');
 const saved=database.ozonPromotion;
 assert.equal(saved.products.find(item=>item.id===p.id).performance.rows.length,0);
 assert.equal(saved.products.find(item=>item.id==='ozon-sku:555').performance.rows[0].clicks,13);
 assert.equal(root.querySelector('.promotion-summary-table tbody tr:nth-child(2) td:last-child').textContent,'13');
 failReport=true;
 await root.querySelector('[data-load-performance]').onclick();
 assert.match(root.querySelector('[data-promotion-status]').textContent,/Ozon не смог сформировать отчёт/);
 assert.equal(database.ozonPromotion,saved);
 assert.equal(root.querySelector('.promotion-summary-table tbody tr:nth-child(2) td:last-child').textContent,'13');
 dispose();
 dispose=mount();
 assert.equal(root.querySelector('[data-promotion-view="products"]').getAttribute('aria-selected'),'true');
 assert.match(root.querySelector('[data-promotion-note="2026-11-20"]').textContent,/Поднял ставку до 10 ₽/);
 dispose();window.close();
});

test('opening Ozon promotion refreshes from the last saved day and keeps historical days and campaigns',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const root=window.document.querySelector('main');
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 const product={...blankProduct(),id:'stand',sku:article,name:'Подставка'};
 const earlier={from:'2026-11-21',to:'2026-11-27'};
 const stored=(campaignId,values)=>parseOzonPerformanceRows([headers,...values],{
  ...earlier,campaignId,ids:['444']
 }).rows;
 const database={schema:1,id:'db',products:[product],ozonPromotion:{products:[{
  id:product.id,rows:stored('1010',[row('25.11.2026',444,12,30)]),
  notes:[{day:'2026-11-23',text:'Поднял ставку',time:'17:00'}],
  performance:{...earlier,client:access.id,archived:0,campaigns:[
   {id:'1010',title:'Текущая кампания'},{id:'2020',title:'Предыдущая кампания'}
  ],rows:[
   ...stored('1010',[row('21.11.2026',444,3,10),row('23.11.2026',444,8,24),row('27.11.2026',444,5,19)]),
   ...stored('2020',[row('24.11.2026',444,4,20)])
  ]}
 }]}};
 savePerformanceCredentials(window,access);
 const requests=[];
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{productId:product.id,from:'2026-11-23'}},getProducts:()=>[product],
  getSelectedProductId:()=>product.id,getCredentials:()=>({}),
  getPromotion:()=>database.ozonPromotion,
  savePromotion:next=>{database.ozonPromotion=next;validateDB(structuredClone(database));return true;},
  now:()=>new Date('2026-11-28T10:00:00Z'),
  request:async()=>({items:[{offer_id:article,sku:444}]}),
  requestPerformance:async(_window,operation,body)=>{
   if(operation==='submit'||operation==='recent')requests.push([operation,body]);
   if(operation==='ping')return {version:2};
   if(operation==='token')return {access_token:'bearer'};
   if(operation==='campaigns')return {list:[{...cpc('1010'),title:''}]};
   if(operation==='submit')return {UUID:uuid};
   if(operation==='status')return {state:'ERROR'};
   assert.equal(operation,'recent');
   return {rows:[
    {campaignId:'1010',date:'2026-11-27',sku:444,clicks:0,expense:22},
    {campaignId:'1010',date:'2026-11-28',sku:444,clicks:10,expense:60.46}
   ]};
  }
 });
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests,[['recent',{campaignIds:['1010'],dateFrom:'2026-11-27',dateTo:'2026-11-28'}]]);
 const saved=database.ozonPromotion.products[0];
 assert.equal(saved.performance.from,'2026-11-21');
 assert.equal(saved.performance.to,'2026-11-28');
 assert.deepEqual(saved.performance.rows.map(item=>[item.day,item.clicks,item.expense,item.sales]),[
  ['2026-11-21',3,10,600],
  ['2026-11-23',8,24,600],
  ['2026-11-27',0,22,600],
  ['2026-11-24',4,20,600],
  ['2026-11-28',10,60.46,null]
 ]);
 assert.equal(saved.rows.length,1);
 root.querySelector('[data-promotion-campaign]').click();
 const modal=window.document.querySelector('dialog');
 assert.deepEqual([...modal.querySelectorAll('label span')].map(label=>label.textContent),
  ['Текущая кампания · № 1010','Предыдущая кампания · № 2020']);
 modal.close();
 assert.match(root.querySelector('[data-promotion-note="2026-11-23"]').textContent,/Поднял ставку/);
 const clicks=root.querySelector('.promotion-daily-table tbody tr:nth-child(2)');
 assert.deepEqual([...clicks.querySelectorAll('td')].map(cell=>cell.textContent),['8','4','12','—','0','10','34']);
 dispose();window.close();
});

test('the daily report refreshes only the last saved date on open and catches up after Moscow midnight',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/',pretendToBeVisual:true});
 const root=window.document.querySelector('main');
 const product={id:'stand',sku:article,name:'Подставка'};
 const earlier={from:'2026-11-22',to:'2026-11-30'};
 const day=(date,clicks)=>({campaignId:'1010',date,sku:444,clicks});
 const {rows}=parseOzonPerformanceRows([headers,row('22.11.2026',444,4,10),row('30.11.2026',444,9,20)],{
  ...earlier,campaignId:'1010',ids:['444']
 });
 let data={products:[{id:product.id,rows:[],notes:[],performance:{...earlier,rows,client:access.id,
  archived:0,campaigns:[{id:'1010',title:'Подставки'}]}}]};
 let now=new Date('2026-11-30T20:59:00Z'),newDayAvailable=false;
 const requests=[];
 savePerformanceCredentials(window,access);
 const mount=()=>mountOzonPromotion({
  root,state:{tab:'daily',filters:{productId:product.id,from:earlier.from}},
  getProducts:()=>[product],getSelectedProductId:()=>product.id,getCredentials:()=>({}),
  getPromotion:()=>data,savePromotion:next=>{data=next;return true;},now:()=>now,
  request:async()=>({items:[{offer_id:article,sku:444}]}),
  requestPerformance:async(_window,operation,body)=>{
   if(operation==='ping')return {version:2};
   if(operation==='token')return {access_token:'bearer'};
   if(operation==='campaigns')return {list:[cpc('1010')]};
   requests.push([operation,body.dateFrom,body.dateTo]);
   assert.equal(operation,'recent');
   return {rows:[day('2026-11-30',10),...(newDayAvailable?[day('2026-12-01',6)]:[])]
    .filter(row=>row.date>=body.dateFrom&&row.date<=body.dateTo)};
  }
 });
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 let dispose=mount();
 await settle();
 assert.deepEqual(requests,[['recent','2026-11-30','2026-11-30']]);
 now=new Date('2026-11-30T21:01:00Z');
 window.dispatchEvent(new window.Event('focus'));
 await settle();
 assert.equal(root.querySelector('[name="to"]').value,'2026-12-01');
 assert.equal(root.querySelector('[name="from"]').value,earlier.from);
 assert.deepEqual(requests.at(-1),['recent','2026-11-30','2026-12-01']);
 assert.equal(data.products[0].performance.to,'2026-12-01');
 assert.equal(data.products[0].performance.rows.at(-1).day,'2026-11-30');

 dispose();
 newDayAvailable=true;
 dispose=mount();
 await settle();
 assert.deepEqual(requests[2],['recent','2026-11-30','2026-12-01']);
 assert.deepEqual(data.products[0].performance.rows.map(({day,clicks})=>[day,clicks]),[
  ['2026-11-22',4],['2026-11-30',10],['2026-12-01',6]
 ]);
 dispose();
 dispose=mount();
 await settle();
 assert.deepEqual(requests[3],['recent','2026-12-01','2026-12-01']);
 dispose();window.close();
});

test('waking after midnight skips archives for stale SKUs and never falls back to one on a failed live read',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/',pretendToBeVisual:true});
 const root=window.document.querySelector('main');
 const products=[{id:'one',sku:'active'},{id:'two',sku:'inactive'}];
 let now=new Date('2026-12-13T20:45:00Z'),fail=false;
 const requests=[];
 const from='2026-12-01',to='2026-12-13';
 let data={products:products.map(({id},index)=>({id,rows:[],notes:[],performance:{
  from,to,client:access.id,archived:0,campaigns:[cpc('1010')],
  rows:parseOzonPerformanceRows([headers,row(index?'02.12.2026':'13.12.2026',444,6,9)],
   {from,to,campaignId:'1010',ids:['444']}).rows
 }}))};
 savePerformanceCredentials(window,access);
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{from}},getProducts:()=>products,getSelectedProductId:()=>'one',
  getCredentials:()=>({}),getPromotion:()=>data,savePromotion:next=>{data=next;},now:()=>now,
  request:async()=>({items:[{offer_id:'active',sku:444},{offer_id:'inactive',sku:555}]}),
  requestPerformance:async(_window,op,body)=>{
   if(op==='ping')return {version:2};
   if(op==='token')return {access_token:'test'};
   if(op==='campaigns')return {list:[cpc('1010')]};
   requests.push([op,body.dateFrom,body.dateTo]);
   if(fail)throw Error('Нет ответа Ozon');
   return {rows:[{date:body.dateTo,sku:444,campaignId:'1010',clicks:7}]};
  }
 });
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 await settle();
 assert.deepEqual(requests,[['recent',to,to]]);
 now=new Date('2026-12-14T06:00:00Z');
 window.dispatchEvent(new window.Event('focus'));
 window.document.dispatchEvent(new window.Event('visibilitychange'));
 await settle();
 assert.deepEqual(requests.slice(1),[['recent',to,'2026-12-14']]);
 assert.equal(data.products[0].performance.rows.at(-1).day,'2026-12-14');
 assert.equal(data.products[1].performance.rows[0].day,'2026-12-02');
 assert.equal(root.querySelector('[name="from"]').value,from);
 const saved=data;
 fail=true;
 await root.querySelector('[data-refresh-performance-last]').onclick();
 assert.deepEqual(requests.slice(2),[['recent','2026-12-14','2026-12-14']]);
 assert.equal(data,saved);
 assert.match(root.querySelector('[data-promotion-status]').textContent,/Нет ответа Ozon/);
 dispose();window.close();
});

test('a suspended automatic request expires on focus and refreshes the new day only once',async t=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/',pretendToBeVisual:true});
 const root=window.document.querySelector('main');
 const requests=[];
 savePerformanceCredentials(window,access);
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:Date.parse('2026-12-13T20:55:00Z')});
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{from:'2026-12-01'}},getProducts:()=>[{id:'test',sku:article}],
  getSelectedProductId:()=>'test',getCredentials:()=>({}),getPromotion:()=>({products:[]}),
  request:async()=>({items:[{offer_id:article,sku:444}]}),
  requestPerformance:async(_window,op,body)=>{
   if(op==='ping')return {version:2};
   if(op==='token')return {access_token:'test'};
   if(op==='campaigns')return {list:[cpc('1010')]};
   requests.push([op,body.dateFrom,body.dateTo]);
   if(op==='submit')return new Promise(()=>{});
   return {rows:[]};
  }
 });
 t.after(()=>{dispose();window.close();});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(requests.at(-1)[0],'submit');
 assert.match(root.querySelector('[data-promotion-status]').textContent,/архив Ozon.*часть 2 из 2/);
 t.mock.timers.setTime(Date.parse('2026-12-14T06:00:00Z'));
 window.dispatchEvent(new window.Event('focus'));
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requests.slice(2),[['recent','2026-12-13','2026-12-14']]);
 assert.equal(root.querySelector('[name="to"]').value,'2026-12-14');
 assert.equal(root.querySelector('[data-load-performance]').disabled,false);
});

test('daily refresh controls request only the chosen date and keep saved data on empty responses',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const scrollWidth=1130,clientWidth=390,rightEdge=scrollWidth-clientWidth;
 Object.defineProperties(window.HTMLElement.prototype,{
  scrollWidth:{get:()=>scrollWidth},clientWidth:{get:()=>clientWidth}
 });
 const root=window.document.querySelector('main');
 const product={...blankProduct(),id:'stand',sku:article,name:'Подставка'};
 const period={from:'2026-11-23',to:'2026-11-30'};
 const notes=[{day:period.from,time:'17:00',text:'Поднял ставку'}];
 const {rows}=parseOzonPerformanceRows([headers,
  row('23.11.2026',444,8,24),row('29.11.2026',444,12,30),row('30.11.2026',444,10,29)
 ],{...period,campaignId:'1010',ids:['444']});
 const database={schema:1,id:'db',products:[product],ozonPromotion:{products:[{
  id:product.id,rows:[],notes,performance:{...period,lastRequest:period,client:access.id,
   archived:0,campaigns:[{id:'1010',title:'Подставки'}],rows}
 }]}};
 const requested=[];
 let empty=false;
 savePerformanceCredentials(window,access);
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{productId:product.id,from:period.from}},getProducts:()=>[product],
  getSelectedProductId:()=>product.id,getCredentials:()=>({}),getPromotion:()=>database.ozonPromotion,
  savePromotion:next=>{validateDB(structuredClone({...database,ozonPromotion:next}));database.ozonPromotion=next;return true;},
  now:()=>new Date('2026-11-30T10:00:00Z'),
  request:async()=>({items:[{offer_id:article,sku:444}]}),
  requestPerformance:async(_window,operation,body)=>{
   switch(operation){
   case 'ping':return {version:2};
   case 'token':return {access_token:'bearer'};
   case 'campaigns':return {list:[empty?{...cpc('1010'),state:'CAMPAIGN_STATE_INACTIVE'}:cpc('1010')]};
   case 'submit':requested.push([operation,body]);return {UUID:uuid};
   case 'status':return {state:'OK'};
   case 'report':return Buffer.from(csv([row('23.11.2026',444,0,22)])).toString('base64');
   case 'recent':requested.push([operation,body]);return {rows:empty?[]:[
    {campaignId:'1010',date:'2026-11-29',sku:444,clicks:20,expense:40}
   ]};
   default:assert.fail(operation);
   }
  }
 });
 const results=root.querySelector('[data-daily-results]');
 const view=id=>root.querySelector(`[data-promotion-view="${id}"]`);
 const visiblePanels=()=>[...results.querySelectorAll('[role="tabpanel"]:not([hidden])')].map(panel=>panel.id);
 assert.deepEqual(visiblePanels(),['promotion-view-panel-summary']);
 assert.equal(results.querySelector('.promotion-summary-scroll').scrollLeft,rightEdge);
 view('summary').focus();
 view('summary').dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowRight'}));
 assert.deepEqual(visiblePanels(),['promotion-view-panel-campaigns']);
 assert.equal(window.document.activeElement,view('campaigns'));
 assert.equal(view('summary').tabIndex,-1);
 assert.equal(view('campaigns').tabIndex,0);
 assert.equal(requested.length,0);
 for(const [table,scroll] of [['summary','summary'],['campaigns','breakdown'],['products','daily']]){
  view(table).click();
  assert.deepEqual(visiblePanels(),['promotion-view-panel-'+table]);
  const dayButton=()=>results.querySelector(`[data-promotion-table="${table}"] [data-refresh-performance-day="2026-11-23"]`);
  assert.equal(results.querySelectorAll(`[data-promotion-table="${table}"] [data-refresh-performance-day]`).length,8);
  dayButton().focus();
  const scrollRegion=()=>results.querySelector(`.promotion-${scroll}-scroll`);
  assert.equal(scrollRegion().scrollLeft,rightEdge);
  scrollRegion().scrollLeft=175;
  scrollRegion().scrollTop=85;
  const loading=results.onclick({target:dayButton()});
  assert.ok([...results.querySelectorAll('[data-refresh-performance-day]')].every(button=>button.disabled));
  await loading;
  assert.equal(window.document.activeElement,dayButton());
  assert.equal(scrollRegion().scrollLeft,rightEdge);
  assert.equal(scrollRegion().scrollTop,85);
 }
 view('summary').click();
 assert.equal(results.querySelector('.promotion-summary-scroll').scrollLeft,rightEdge);
 view('summary').dispatchEvent(new window.KeyboardEvent('keydown',{key:'End'}));
 assert.deepEqual(visiblePanels(),['promotion-view-panel-products']);
 const productScroll=results.querySelector('.promotion-daily-scroll');
 assert.equal(productScroll.scrollLeft,rightEdge);
 productScroll.scrollLeft=200;
 view('products').click();
 assert.equal(productScroll.scrollLeft,rightEdge);
 assert.equal(productScroll.scrollTop,85);
 const form=root.querySelector('[data-promotion-filters]');
 assert.equal(form.elements.from.value,period.from);
 assert.equal(form.elements.to.value,period.to);
 const last=root.querySelector('[data-refresh-performance-last]');
 form.elements.to.value='2026-11-29';
 form.elements.to.dispatchEvent(new window.Event('input',{bubbles:true}));
 await last.onclick();
 assert.deepEqual(visiblePanels(),['promotion-view-panel-products']);
 assert.deepEqual(requested,[
  ...Array.from({length:3},()=>['submit',{campaigns:['1010'],dateFrom:'2026-11-23',dateTo:'2026-11-23'}]),
  ['recent',{campaignIds:['1010'],dateFrom:'2026-11-29',dateTo:'2026-11-29'}]
 ]);
 assert.equal(form.elements.to.value,'2026-11-29');
 const saved=database.ozonPromotion.products[0];
 assert.deepEqual(saved.notes,notes);
 assert.deepEqual(saved.performance.lastRequest,period);
 assert.deepEqual(saved.performance.rows.map(({day,clicks})=>[day,clicks]),[
  ['2026-11-23',0],['2026-11-29',20],['2026-11-30',10]
 ]);
 empty=true;
 await last.onclick();
 assert.equal(database.ozonPromotion.products[0],saved);
 assert.match(results.querySelector('.promotion-breakdown-table').textContent,/Подставки/);
 assert.ok(results.querySelector('.promotion-summary-table'));
 assert.match(root.querySelector('[data-promotion-status]').textContent,/29\.11\.2026.*статистика сохранена/);
 dispose();window.close();
});

test('a stalled second part times out, Stop releases the report and late replies cannot overwrite a retry',async t=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const root=window.document.querySelector('main'),find=selector=>root.querySelector(selector);
 const product={id:'stand',name:'Подставка',sku:article};
 const saved={products:[{id:product.id,rows:[],notes:[{day:dates.from,time:'10:00',text:'Заметка'}]}]};
 let data=saved,attempt=0,releaseFirst,releaseSecond;
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 savePerformanceCredentials(window,access);
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:Date.parse('2026-11-21T12:00:00Z')});
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{from:dates.from}},getProducts:()=>[product],getSelectedProductId:()=>product.id,
  getCredentials:()=>({}),getPromotion:()=>data,savePromotion:next=>{data=next;},
  request:async()=>({items:[{offer_id:article,sku:444}]}),
  requestPerformance:async(_window,operation)=>{
   switch(operation){
   case 'ping':
    if(++attempt===2)return new Promise(()=>{});
    return {version:2};
   case 'token':return {access_token:'test'};
   case 'campaigns':return {list:[cpc('1010')]};
   case 'recent':
    if(attempt===1)await new Promise(resolve=>{releaseFirst=resolve;});
    return {rows:[{campaignId:'1010',date:dates.to,sku:444,clicks:10,expense:25}]};
   case 'submit':return {UUID:uuid};
   case 'status':return {state:'OK'};
   case 'report':return new Promise(resolve=>{releaseSecond=resolve;});
   default:assert.fail(operation);
   }
  }
 });
 t.after(()=>{dispose();window.close();});
 const load=find('[data-load-performance]'),last=find('[data-refresh-performance-last]');
 const stop=find('[data-stop-performance]'),status=find('[data-promotion-status]');
 await flush();
 assert.match(status.textContent,/часть 1 из 2/);
 t.mock.timers.tick(45000);
 releaseFirst();
 await flush();
 assert.match(status.textContent,/часть 2 из 2/);
 assert.equal(find('[data-performance-timer]').textContent,'До остановки 60 с');
 t.mock.timers.tick(59000);
 assert.ok(load.disabled&&last.disabled&&!stop.closest('[hidden]'));
 t.mock.timers.tick(1000);
 await flush();
 assert.match(status.textContent,/часть 2 из 2.*60 с/);
 assert.ok(!load.disabled&&!last.disabled&&stop.closest('[hidden]'));
 assert.equal(data,saved);
 const stalled=load.onclick();
 stop.click();
 await stalled;
 assert.match(status.textContent,/Загрузка остановлена/);
 assert.equal(data,saved);
 assert.equal(find('[name="from"]').disabled,false);
 await last.onclick();
 assert.equal(data.products[0].performance.rows[0].clicks,10);
 assert.deepEqual(data.products[0].notes,saved.products[0].notes);
 const latest=data,success=status.textContent;
 releaseSecond(Buffer.from(csv([row('19.11.2026',444,99,36)])).toString('base64'));
 t.mock.timers.tick(61000);
 await flush();
 assert.equal(data,latest);
 assert.equal(status.textContent,success);
});

test('daily Ozon statistics total the displayed dates in all three tables',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const {document:doc}=window,root=doc.querySelector('main');
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 const products=[
  {...blankProduct(),id:'two',name:'Двойка',sku:'two-white'},
  {...blankProduct(),id:'three',name:'Тройка',sku:'three-white'},
  {...blankProduct(),id:'other',name:'Без карточки',sku:'other'}
 ];
 const from='2026-11-28',to='2026-11-30';
 const past=parseOzonPerformanceRows([[...headers,'Добавления в корзину'],
  row('28.11.2026',444,4,10),[...row('29.11.2026',444,9,15),0]],{
  ids:['444'],campaignId:'1010',from,to
 }).rows;
 let data={products:[
  {id:'two',notes:[{day:to,text:'Заметка двойки',time:''}],rows:[],
   performance:{from,to:'2026-11-29',client:access.id,archived:0,rows:past,campaigns:[{id:'1010',title:'Общая'}]}},
  {id:'other',rows:[],notes:[{day:'2026-11-27',text:'Заметка без статистики',time:''}]}
 ]};
 const archive=Buffer.from(zipSync({
  '1010-statistics.csv':strToU8(csv([row('28.11.2026',444,4,10),row('28.11.2026',555,2,10)])),
  '2020-statistics.csv':strToU8(csv([row('28.11.2026',555,0,0)])),
  '3030-statistics.csv':strToU8(csv([])),
  '4040-statistics.csv':strToU8(csv([]))
 })).toString('base64');
 const requests=[],offers=[];
 let newCampaignRows=[];
 const metric=(campaignId,sku,clicks,toCart,expense=10,orders=0)=>({campaignId,date:to,sku,clicks,toCart,views:100,expense,orders});
 savePerformanceCredentials(window,access);
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{productId:'two',from}},getProducts:()=>products,
  getSelectedProductId:()=>products[0].id,getCredentials:()=>({}),getPromotion:()=>data,
  savePromotion:next=>{validateDB(structuredClone({schema:1,id:'db',products,ozonPromotion:next}));data=next;return true;},
  now:()=>new Date('2026-11-30T10:00:00Z'),
  request:async(_market,operation,_access,body)=>{
   assert.equal(operation,'info');offers.push(body.offer_id);
   return {items:[
    {offer_id:'two-white',sku:444,sources:[{sku:446}]},{offer_id:'three-white',sku:555}
   ]};
  },
  requestPerformance:async(_window,operation,body)=>{
   if(operation==='ping')return {version:2};
   if(operation==='token')return {access_token:'bearer'};
   if(operation==='campaigns')return {list:[{...cpc('1010'),title:'Общая',state:'CAMPAIGN_STATE_INACTIVE'},{...cpc('2020'),title:'Только тройка'},
    {...cpc('3030'),title:'Новая кампания'},{...cpc('4040'),title:''}]};
   if(operation==='status')return {state:'OK'};
   if(operation==='report')return archive;
   requests.push([operation,body.dateFrom,body.dateTo]);
   if(operation==='submit')return {UUID:uuid};
   assert.equal(operation,'recent');
   return {rows:[metric('1010',444,5,2),metric('1010',446,7,1),metric('1010',555,20,3),
    metric('2020',555,7,4),metric('4040',444,0,1,0),...newCampaignRows]};
  }
 });
 await new Promise(resolve=>setImmediate(resolve));
 const campaign=root.querySelector('[data-promotion-campaign]');
 const productPicker=root.querySelector('[data-promotion-product]');
 const sections=()=>[...root.querySelectorAll('[data-promotion-rows]')].map(group=>group.dataset.promotionRows);
 const sectionLabels=selector=>[...root.querySelectorAll(`.promotion-product-row ${selector}`)].map(label=>label.textContent);
 const summaryRow=label=>[...root.querySelectorAll('.promotion-summary-table th[scope="row"]')]
  .find(cell=>cell.textContent===label).parentElement;
 const summaryTotal=label=>summaryRow(label).lastElementChild.textContent;
 const summaryValue=label=>summaryRow(label).lastElementChild.previousElementSibling.textContent;
 const chart=root.querySelector('[data-promotion-cart-chart]');
 const chartValues=()=>[...chart.querySelectorAll('.promotion-chart-value')].map(point=>point.textContent);
 const breakdown=label=>[...root.querySelectorAll('.promotion-breakdown-table tbody')]
  .find(body=>body.querySelector('th[scope="rowgroup"]').textContent===label);
 const campaignTotals=label=>[...breakdown(label).rows].map(row=>[
  row.querySelector('th[scope="row"]').textContent,row.querySelector('.promotion-period-total').textContent
 ]);
 const openCampaigns=()=>{
  campaign.click();
  return doc.querySelector('dialog');
 };
 const selectCampaigns=(...ids)=>{
  const modal=openCampaigns();
  for(const input of modal.querySelectorAll('input[name="campaign"]'))input.checked=ids.includes(input.value);
  modal.querySelector('form').onsubmit({preventDefault(){}});
 };
 const stored=id=>data.products.find(product=>product.id===id);
 assert.deepEqual(offers,[['two-white','three-white','other']]);
 assert.deepEqual(requests,[['recent','2026-11-29',to]]);
 assert.deepEqual(stored('two').performance.rows.map(row=>row.clicks),[4,9,12,0]);
 assert.deepEqual(stored('three').performance.rows.map(row=>row.clicks),[20,7]);
 requests.length=0;
 await root.querySelector('[data-load-performance]').onclick();
 assert.equal(root.querySelector('[data-promotion-status]').textContent,'Статистика Ozon обновлена.');
 assert.match(root.querySelector('[data-catalogue-check]').textContent,/other · В сохранённой статистике нет связанных кампаний/);
 assert.deepEqual(requests,[['recent','2026-11-29',to],['submit',from,from]]);
 assert.deepEqual(sections(),['two','three']);
 assert.deepEqual(sectionLabels('strong'),['Двойка · two-white','Тройка · three-white']);
 assert.deepEqual(sectionLabels('small'),['Кампании · Общая · № 1010, Без названия · № 4040','Кампании · Общая · № 1010, Только тройка · № 2020']);
 assert.deepEqual([...root.querySelectorAll('[data-daily-results] table')],
  ['.promotion-summary-table','.promotion-breakdown-table','.promotion-daily-table'].map(selector=>root.querySelector(selector)));
 assert.deepEqual([...root.querySelectorAll('[data-promotion-table] thead th:last-child')].map(cell=>cell.textContent),['Итого','Итого','Итого']);
 assert.equal(summaryValue('Показы'),'500');
 assert.equal(summaryValue('Клики'),'39');
 assert.equal(summaryValue('Добавили в корзину'),'11');
 assert.equal(chart.nextElementSibling.getAttribute('role'),'tablist');
 assert.deepEqual([...chart.children].map(section=>section.dataset.cartSeries),['cart']);
 assert.equal(chart.querySelectorAll('svg path').length,1);
 assert.ok([...chart.querySelectorAll('.promotion-chart-axis span')].every(tick=>tick.textContent.endsWith('шт.')));
 assert.deepEqual(chartValues(),['—','0 шт.','11 шт.']);
 assert.equal(chart.querySelector('.promotion-chart-total strong').textContent,summaryTotal('Добавили в корзину')+' шт.');
 assert.doesNotMatch(chart.textContent,/Положили в корзину на сумму|₽/);
 assert.equal(summaryValue('CTR'),'5,89 %');
 assert.equal(summaryValue('Цена добавления в корзину'),'2,5 ₽');
 assert.equal(summaryValue('Цена заказа'),'—');
 assert.equal(summaryTotal('Клики'),'54');
 assert.equal(summaryTotal('CTR'),'5,46 %');
 assert.equal(summaryTotal('Общий ДРР'),'—');
 assert.equal(breakdown('Клики').querySelector('th[scope="rowgroup"]').rowSpan,4);
 assert.deepEqual(campaignTotals('Клики'),[['Общая','47'],['Только тройка','7'],['Новая кампания','—'],['Без названия','0']]);
 assert.deepEqual(campaignTotals('CTR'),[['Общая','7,56 %'],['Только тройка','3,5 %'],['Новая кампания','—'],['Без названия','0 %']]);
 assert.deepEqual([...breakdown('Клики').rows[1].querySelectorAll('td')].map(cell=>cell.textContent),['0','—','7','7']);
 assert.equal(productPicker.parentElement.hidden,true);
 const campaigns=openCampaigns();
 assert.deepEqual([...campaigns.querySelectorAll('input[name="campaign"]')].map(input=>input.value),['1010','2020','3030','4040']);
 campaigns.close();
 assert.deepEqual(stored('two').performance.rows.map(row=>row.clicks),[4,9,12,0]);
 assert.deepEqual(stored('three').performance.rows.map(row=>row.clicks),[20,7,2,0]);
 root.querySelector('[data-promotion-view="products"]').click();
 const note=root.querySelector('[data-promotion-rows="three"] [data-promotion-note="2026-11-30"]');
 await root.querySelector('[data-daily-results]').onclick({target:note});
 const form=doc.querySelector('dialog form');
 form.elements.text.value='Заметка тройки';
 await form.onsubmit({preventDefault(){}});
 assert.equal(stored('two').notes[0].text,'Заметка двойки');
 assert.equal(stored('three').notes[0].text,'Заметка тройки');
 selectCampaigns('3030');
 assert.match(root.querySelector('[data-daily-results]').textContent,/По выбранным кампаниям нет данных/);
 assert.deepEqual(campaignTotals('Клики'),[['Новая кампания','—']]);
 assert.deepEqual([...breakdown('Клики').rows[0].querySelectorAll('td')].map(cell=>cell.textContent),['—','—','—','—']);
 selectCampaigns('1010');
 assert.deepEqual(sections(),['two','three']);
 assert.deepEqual(sectionLabels('strong'),['Двойка · two-white','Тройка · three-white']);
 assert.deepEqual(sectionLabels('small'),['Кампания · Общая · № 1010','Кампания · Общая · № 1010']);
 assert.deepEqual(campaignTotals('Клики'),[['Общая','47']]);
 assert.equal(summaryValue('Клики'),'39');
 assert.deepEqual(chartValues(),['—','0 шт.','11 шт.']);
 selectCampaigns('2020');
 assert.deepEqual(sections(),['three']);
 assert.deepEqual(sectionLabels('strong'),['Тройка · three-white']);
 assert.deepEqual(sectionLabels('small'),['Кампания · Только тройка · № 2020']);
 assert.equal(summaryValue('Клики'),'39');
 assert.deepEqual(campaignTotals('Клики'),[['Только тройка','7']]);
 selectCampaigns('1010','2020');
 assert.equal(campaign.textContent.trim(),'Выбрано 2');
 assert.deepEqual(sections(),['two','three']);
 assert.deepEqual(sectionLabels('small'),['Кампания · Общая · № 1010','Кампании · Общая · № 1010, Только тройка · № 2020']);
 const productBlock=root.querySelector('[data-promotion-rows="three"]');
 const productTotal=label=>[...productBlock.querySelectorAll('th[scope="row"]')].find(cell=>cell.textContent===label)
  .parentElement.querySelector('.promotion-period-total').textContent;
 assert.equal(productBlock.querySelector('th[scope="rowgroup"]').colSpan,5);
 assert.equal(productBlock.querySelector('.promotion-notes-row').cells.length,5);
 assert.equal(productTotal('Клики'),'29');
 assert.equal(productTotal('CTR'),'7,25 %');
 const selected=openCampaigns();
 assert.deepEqual([...selected.querySelectorAll('input:checked')].map(input=>input.value),['1010','2020']);
 selected.querySelector('[data-all-campaigns]').click();
 assert.deepEqual(sections(),['two','three']);
 const dates=root.querySelector('[data-promotion-filters]').elements;
 const showDay=day=>{
  dates.from.value=dates.to.value=day;
  dates.to.dispatchEvent(new window.Event('input',{bubbles:true}));
 };
 showDay(to);
 assert.deepEqual(chartValues(),['11 шт.']);
 assert.equal(summaryTotal('Клики'),'39');
 assert.equal(summaryTotal('CTR'),'5,89 %');
 showDay('2026-11-27');
 assert.deepEqual(sections(),['other']);
 assert.match(root.querySelector('[data-promotion-rows="other"]').textContent,/Заметка без статистики/);
 assert.doesNotMatch(root.querySelector('[data-promotion-rows="other"]').textContent,/Показы/);
 showDay('2026-11-26');
 assert.match(chart.textContent,/нет данных о добавлениях в корзину/);
 assert.deepEqual(sections(),[]);
 assert.equal(root.querySelector('.promotion-summary-table'),null);
 assert.deepEqual(campaignTotals('Клики'),[['Только тройка','—'],['Новая кампания','—'],['Без названия','—']]);
 assert.match(root.querySelector('[data-daily-results]').textContent,/Нет статистики и заметок за выбранный период/);
 assert.ok(root.querySelector('[data-refresh-performance-day="2026-11-26"]'));
 assert.equal(stored('other').notes[0].text,'Заметка без статистики');
 assert.equal(offers.length,2);
 showDay(to);
 root.dispatchEvent(new window.Event('workshop:report-shown'));
 assert.deepEqual(chartValues(),['11 шт.']);
 selectCampaigns('3030');
 newCampaignRows=[metric('3030',555,6,2,10,1)];
 await root.querySelector('[data-refresh-performance-last]').onclick();
 assert.deepEqual(chartValues(),['13 шт.']);
 assert.deepEqual(campaignTotals('Клики'),[['Новая кампания','6']]);
 assert.deepEqual(sections(),['three']);
 root.querySelector('[data-promotion-tab="queries"]').click();
 assert.equal(productPicker.parentElement.hidden,false);
 assert.equal(productPicker.textContent,'Двойка · two-white');
 dispose();window.close();
});

test('search queries load for the selected product over the last week without a date selection or retry button',async()=>{
 const {window}=new JSDOM('<main></main>');
 const root=window.document.querySelector('main');
 const product={...blankProduct(),id:'stand',name:'Подставка',sku:article};
 const state={filters:{productId:product.id,from:'2026-11-10',to:'2026-11-23'}};
 const database={schema:1,id:'db',products:[product]};
 const requested=[];
 let allowWeek=true;
 const mount=()=>mountOzonPromotion({
  root,state,getProducts:()=>[product],getSelectedProductId:()=>product.id,hydrateProductImages:()=>{},
  getCredentials:()=>({ozonClient:'123',ozonKey:'fake'}),
  getPromotion:()=>database.ozonPromotion??{products:[]},
  savePromotion:next=>{database.ozonPromotion=next;validateDB(structuredClone(database));return true;},
  now:()=>new Date('2026-11-23T10:00:00Z'),
  request:async(market,operation,credentials,body)=>{
   if(operation==='info'){
    assert.deepEqual(body.offer_id,[article]);
    return {items:[{offer_id:article,sku:444},{offer_id:'other',sku:445}]};
   }
   assert.deepEqual(body.skus,['444']);
   requested.push([body.date_from.slice(0,10),body.date_to?.slice(0,10),body.sort_by]);
   if(allowWeek&&!body.date_to)return {queries:[{
    sku:444,query:'подставка для часов',unique_search_users:128,order_count:body.sort_by==='BY_GMV'?'1':0,gmv:236,currency:'RUB'
   }],page_count:1,analytics_period:{date_from:'16.11.2026',date_to:'0001-01-01T00:00:00Z'}};
   throw Object.assign(Error('API OZON: 403 · Analytics for the specified period is available starting from the premium subscription'),{status:403});
  }
 });
 let dispose=mount();
 const $=selector=>root.querySelector(selector);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(requested,[
  ['2026-11-16','2026-11-22','BY_SEARCHES'],['2026-11-16',undefined,'BY_SEARCHES'],['2026-11-16',undefined,'BY_GMV']
 ]);
 assert.equal($('[data-promotion-dates]').hidden,true);
 assert.equal($('[data-query-access-note]').hidden,true);
 const results=$('[data-query-results]');
 assert.match(results.textContent,/Запрос в Seller API с 16\.11\.2026\. В ответе Ozon указал только начало 16\.11\.2026 · SKU Ozon 444/);
 assert.doesNotMatch(results.textContent,/22\.11\.2026/);
 assert.deepEqual([...results.querySelectorAll('thead th')].map(column=>column.textContent),
  ['Запрос','Покупателей искало','Заказы по запросу','Заказано на сумму']);
 assert.match(results.textContent,/подставка для часов1281236 ₽/);
 root.querySelector('[data-promotion-tab="daily"]').click();
 assert.equal($('[data-promotion-dates]').hidden,false);
 assert.equal($('[data-promotion-filters]').elements.from.value,'2026-11-10');
 root.querySelector('[data-promotion-tab="queries"]').click();
 assert.equal(requested.length,3);

 allowWeek=false;
 await $('[data-load-queries]').onclick();
 assert.equal(requested.length,5);
 assert.equal($('[data-query-access-note]').hidden,false);
 assert.equal($('[data-query-open-seller]').hidden,false);
 assert.equal($('[data-manual-queries]').open,false);
 const manualForm=$('[data-manual-query-form]');
 manualForm.elements.phrases.value=' Подставка для часов\nподставка для часов\nДержатель <img>';
 await manualForm.onsubmit({preventDefault(){}});
 assert.deepEqual(database.ozonPromotion.products[0].queryLists,[{
  from:'2026-11-16',to:'2026-11-22',phrases:['Подставка для часов','Держатель <img>']
 }]);
 assert.equal($('[data-manual-query-results] img'),null);
 dispose();
 dispose=mount();
 assert.equal($('[data-manual-query-results] li').textContent,'Подставка для часов');
 dispose();window.close();
});

test('search queries accept more than a hundred rows copied from Ozon and merge additional pages',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const root=window.document.querySelector('main');
 const product={...blankProduct(),id:'stand',name:'Подставка',sku:article};
 const database={schema:1,id:'db',products:[product]};
 const mount=()=>mountOzonPromotion({
  root,state:{},getProducts:()=>[product],getSelectedProductId:()=>product.id,
  getCredentials:()=>({ozonClient:'123',ozonKey:'fake'}),
  getPromotion:()=>database.ozonPromotion??{products:[]},
  savePromotion:next=>{database.ozonPromotion=next;validateDB(structuredClone(database));return true;},
  now:()=>new Date('2026-11-23T10:00:00Z'),
  request:async(_market,operation)=>operation==='info'?{items:[{offer_id:article,sku:444}]}:{
   page_count:1,queries:Array.from({length:15},(_,index)=>({
    sku:444,query:'Из API '+index,unique_search_users:30
   }))
  }
 });
 let dispose=mount();
 const $=selector=>root.querySelector(selector);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('[data-manual-queries]').hidden,false);
 assert.match($('[data-query-results]').textContent,/Строк из API 15 \(до 15 на SKU\)/);

 const form=$('[data-manual-query-form]'),input=form.elements.phrases;
 const heading=['Запрос','Сколько покупателей искало','Заказано товаров по запросам','Заказано на сумму по запросам'];
 const first=Array.from({length:70},(_,index)=>['Фраза '+(index+1),'1 200 +12%',index===0?'1':'0',index===0?'236 ₽':'0 ₽']);
 const html='<table>'+[heading,['Итого и среднее','2 400','1','236 ₽'],...first].map(row=>
  '<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</table>';
 let intercepted=false;
 input.onpaste({clipboardData:{getData:type=>type==='text/html'?html:''},preventDefault(){intercepted=true;}});
 assert.equal(intercepted,true);
 await form.onsubmit({preventDefault(){}});
 assert.equal($('[data-manual-query-results]').querySelectorAll('tbody tr').length,70);

 const second=Array.from({length:60},(_,index)=>['Фраза '+(index+66),'250','0','0 ₽']);
 input.value=[heading,...second].map(line=>line.join('\t')).join('\n');
 await form.onsubmit({preventDefault(){}});
 const results=$('[data-manual-query-results]');
 assert.equal(results.querySelectorAll('tbody tr').length,125);
 assert.match(results.textContent,/Запросов 125/);
 assert.match(results.querySelector('tbody tr').textContent,/Фраза 11\s2001236 ₽/);
 assert.match(results.querySelector('tbody tr:last-child').textContent,/Фраза 12525000 ₽/);
 assert.equal($('[data-query-results] details').open,false);
 dispose();

 dispose=mount();
 assert.equal($('[data-manual-query-results]').querySelectorAll('tbody tr').length,125);
 dispose();window.close();
 assert.deepEqual(readPastedOzonQueries('1.\nподставка для часов\n160\n2. зарядка apple watch\n12'),
  {phrases:['подставка для часов','зарядка apple watch']});
});

test('CPC loads without a catalogue, keeps archived and replaced SKUs and survives Seller API failures',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const root=window.document.querySelector('main');
 const from='2026-12-15',to='2026-12-17';
 let data={products:[]},products=[],lookup='offline';
 const calls=[];
 savePerformanceCredentials(window,access);
 const mount=()=>mountOzonPromotion({
  root,state:{tab:'daily',filters:{from}},getProducts:()=>products,getSelectedProductId:()=>products[0]?.id,
  getCredentials:()=>({}),getPromotion:()=>data,savePromotion:next=>{
   validateDB(structuredClone({schema:1,id:'db',products:[blankProduct()],ozonPromotion:next}));
   data=next;
  },now:()=>new Date('2026-12-17T10:00:00Z'),
  request:async()=>{
   calls.push('info');
   if(lookup==='offline')throw Error('Seller unavailable');
   if(lookup==='missing')return {items:[]};
   return {items:[{offer_id:article,sku:222}]};
  },
  requestPerformance:async(_w,operation,body)=>{
   if(operation==='ping')return {version:2};
   if(operation==='token')return {access_token:'bearer'};
   if(operation==='campaigns')return {list:[cpc('1010'),{...cpc('2020'),state:'CAMPAIGN_STATE_ARCHIVED',title:'Архив'},
    {...cpc('3030'),paymentType:'CPO'}]};
   if(operation==='status')return {state:'OK'};
   if(operation==='submit'){
    calls.push(body.campaigns.join());
    return {UUID:uuid};
   }
   if(operation==='report'){
    const past=calls.at(-1)==='1010'?row('15.12.2026',111,7,21):row('15.12.2026',333,5,15);
    return Buffer.from(csv([past])).toString('base64');
   }
   assert.equal(operation,'recent');
   return {rows:body.campaignIds.includes('1010')?[{campaignId:'1010',date:to,sku:222,clicks:6,toCart:3}]:[]};
  }
 });
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 const clicks=()=>root.querySelector('.promotion-summary-table tbody tr:nth-child(2) td:last-child')?.textContent;
 let dispose=mount();
 await settle();
 assert.deepEqual(calls,['1010','2020']);
 assert.equal(root.querySelector('[data-load-performance]').disabled,false);
 assert.equal(root.querySelector('[data-promotion-view="products"]').closest('[role=tablist]').hidden,false);
 assert.equal(clicks(),'18');
 assert.match(root.querySelector('[data-campaign-skus]').textContent,/111 · 15.12.2026.*222 · 17.12.2026/s);
 assert.doesNotMatch(root.querySelector('.promotion-breakdown-table').textContent,/Архив/);
 root.querySelector('[data-toggle-archived]').click();
 assert.match(root.querySelector('.promotion-breakdown-table').textContent,/Архив/);
 assert.equal(clicks(),'18');
 assert.equal(root.querySelector('.promotion-chart-total strong').textContent,'3 шт.');
 dispose();
 products=[{id:'one',sku:article},{id:'two',sku:article}];
 dispose=mount();
 await settle();
 assert.equal(clicks(),'18');
 assert.match(root.querySelector('[data-daily-results]').textContent,/Не удалось сверить/);
 lookup='missing';
 await root.querySelector('[data-load-performance]').onclick();
 assert.equal(clicks(),'18');
 assert.match(root.querySelector('[data-catalogue-check]').textContent,/stand-white/);
 lookup='ok';
 await root.querySelector('[data-load-performance]').onclick();
 assert.equal(clicks(),'18');
 assert.equal(root.querySelectorAll('[data-promotion-rows]').length,2);
 root.querySelector('[data-toggle-archived]').click();
 assert.equal(root.querySelectorAll('[data-promotion-rows]').length,3);
 assert.equal(root.querySelector('[data-catalogue-check]'),null);
 assert.equal(data.products.find(item=>item.id==='one').performance.rows[0].clicks,6);
 assert.equal(data.products.find(item=>item.id==='ozon-sku:222').performance.rows.length,0);
 dispose();window.close();
});

test('a replaced product remains identifiable in pre-SKU history and archive quota preserves all live batches',async()=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const root=window.document.querySelector('main');
 const products=[{id:'one',sku:'first-organizer'},{id:'two',sku:'second-organizer'}];
 const from='2026-12-07',to='2026-12-17';
 const {rows}=parseOzonPerformanceRows([headers,row('07.12.2026',111,1,1.71)],{
  from,to,campaignId:'1010',ids:['111']
 });
 let data={products:[{id:'one',rows:[],notes:[],performance:{
  from,to,client:access.id,archived:0,campaigns:[cpc('1010')],rows
 }}]};
 const calls=[];
 savePerformanceCredentials(window,access);
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{from}},getProducts:()=>products,getSelectedProductId:()=>'two',
  getCredentials:()=>({}),getPromotion:()=>data,savePromotion:next=>{data=next;},
  now:()=>new Date('2026-12-17T10:00:00Z'),
  request:async()=>({items:[{offer_id:'second-organizer',sku:222}]}),
  requestPerformance:async(_w,operation,body)=>{
   if(operation==='ping')return {version:2};
   if(operation==='token')return {access_token:'bearer'};
   if(operation==='campaigns')return {list:[cpc('1010'),{...cpc('2020'),state:'CAMPAIGN_STATE_ARCHIVED'}]};
   calls.push(operation);
   if(operation==='submit')throw Object.assign(Error('quota'),{status:429});
   return {rows:[{campaignId:body.campaignIds[0],date:to,sku:222,clicks:6}]};
  }
 });
 await new Promise(resolve=>setImmediate(resolve));
 calls.length=0;
 await root.querySelector('[data-load-performance]').onclick();
 assert.deepEqual(calls,['recent','recent','submit']);
 assert.match(root.querySelector('[data-promotion-status]').textContent,/частично.*лимит/);
 assert.match(root.querySelector('[data-campaign-skus]').textContent,/first-organizer · сохранено без SKU · 07.12.2026.*second-organizer · SKU 222 · 17.12.2026/s);
 assert.match(root.querySelector('[data-catalogue-check]').textContent,/first-organizer.*1010/);
 assert.equal(root.querySelector('.promotion-summary-table tbody tr:nth-child(2) td:last-child').textContent,'13');
 dispose();window.close();
});

test('observed non-archive status keeps a zero day visible only for the same account',()=>{
 const first=campaignSnapshot(null,access.id,[cpc('1234')],dates.from);
 const previous=campaignSnapshot(first,access.id,[cpc('1234')],'2026-11-20');
 const list=[{...cpc('1234'),state:'CAMPAIGN_STATE_ARCHIVED'}];
 const snapshot=campaignSnapshot(previous,access.id,list,dates.to);
 const hidden=(history,from)=>hiddenArchivedCampaigns(history.campaigns,[],{from,to:dates.to}).has('1234');
 assert.equal(hidden(snapshot,dates.from),false);
 assert.equal(hiddenArchivedCampaigns(snapshot.campaigns,[],{from:dates.from,to:dates.from}).size,0);
 assert.equal(hidden(snapshot,dates.to),true);
 assert.equal(hidden(campaignSnapshot(previous,'other',list,dates.to),dates.from),true);
 assert.equal(hidden(campaignSnapshot(snapshot,access.id,[cpc('1234')],dates.to),dates.to),false);
});

test('archived campaigns follow the selected Moscow days in both breakdowns and picker, including offline',async t=>{
 const {window}=new JSDOM('<main></main>',{url:'https://tpskym.github.io/wb-cost-pwa/'});
 const doc=window.document,root=doc.querySelector('main');
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose();};
 const from='2026-12-16',to='2026-12-17';
 let data={products:[]},offline=false;
 const archived=(id,title,archivedAt)=>({...cpc(id),title,state:'CAMPAIGN_STATE_ARCHIVED',archivedAt});
 const mount=()=>mountOzonPromotion({
  root,state:{tab:'daily',dailyView:'products',filters:{from}},getProducts:()=>[],getSelectedProductId:()=>null,
  getCredentials:()=>({}),getPromotion:()=>data,savePromotion:next=>{
   validateDB(structuredClone({schema:1,id:'db',products:[blankProduct()],ozonPromotion:next}));
   data=structuredClone(next);
  },now:()=>new Date('2026-12-17T10:00:00Z'),
  requestPerformance:async(_window,op,body)=>{
   if(offline)throw Error('offline');
   if(op==='ping')return {version:2};
   if(op==='token')return {access_token:'test'};
   if(op==='campaigns')return {list:[
    cpc('1000'),archived('2000','Старая','2026-12-15'),
    archived('3000','Вчера','2026-12-15T22:00:00Z'),archived('4000','С показами'),
    {...cpc('5000'),title:'Пауза',state:'CAMPAIGN_STATE_INACTIVE'}
   ]};
   assert.equal(op,'recent');
   return {rows:body.campaignIds.flatMap(campaignId=>[from,to].map(date=>({
    date,campaignId,sku:campaignId,views:campaignId==='4000'&&date===from?12:0
   })))};
  }
 });
 savePerformanceCredentials(window,access);
 let dispose=mount();
 t.after(()=>{dispose();window.close();});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 await settle();
 const picker=root.querySelector('[data-promotion-campaign]');
 const toggle=()=>root.querySelector('[data-toggle-archived]');
 const changeTo=value=>{
  const input=root.querySelector('[name="to"]');
  input.value=value;
  input.dispatchEvent(new window.Event('input',{bubbles:true}));
 };
 const changeFrom=value=>{
  const input=root.querySelector('[name="from"]');
  input.value=value;
  input.dispatchEvent(new window.Event('input',{bubbles:true}));
 };
 const check=(ids)=>{
  assert.deepEqual([...root.querySelectorAll('[data-promotion-rows]')].map(el=>el.dataset.promotionRows.split(':')[1]).sort(),ids);
  const names=[...root.querySelectorAll('.promotion-breakdown-table tbody:first-of-type .promotion-breakdown-campaign')].map(el=>el.textContent);
  picker.click();
  const choices=[...doc.querySelectorAll('dialog input[name="campaign"]')];
  assert.deepEqual(choices.map(el=>el.value),ids);
  assert.deepEqual(names,choices.map(el=>el.parentElement.textContent.trim().split(' · №')[0]));
  doc.querySelector('dialog').close();
 };
 assert.equal(data.products.length,5);
 check(['1000','5000']);
 assert.equal(toggle().textContent,'Показать архивные · 2');
 toggle().click();
 check(['1000','3000','4000','5000']);
 assert.equal(toggle().textContent,'Скрыть архивные · 2');
 toggle().click();
 check(['1000','5000']);
 changeTo(from);
 check(['1000','3000','4000','5000']);
 picker.click();
 doc.querySelector('dialog input[value="3000"]').checked=true;
 doc.querySelector('dialog form').onsubmit({preventDefault(){}});
 checkSelected('Вчера');
 changeTo(to);
 changeFrom(to);
 assert.equal(picker.textContent.trim(),'Все кампании');
 check(['1000','5000']);
 changeFrom(from);
 check(['1000','5000']);
 changeTo(from);
 checkSelected('Вчера');
 function checkSelected(title){
  assert.match(picker.textContent,new RegExp(title));
  assert.equal(root.querySelectorAll('[data-promotion-rows]').length,1);
  assert.ok(root.querySelector('.promotion-breakdown-table').textContent.includes(title));
 }
 dispose();
 offline=true;
 dispose=mount();
 await settle();
 changeFrom(to);
 assert.equal(root.querySelectorAll('[data-promotion-rows]').length,2);
 assert.doesNotMatch(root.querySelector('[data-daily-results]').textContent,/Старая|Вчера|С показами/);
 changeFrom(from);
 assert.equal(root.querySelectorAll('[data-promotion-rows]').length,2);
 changeTo(from);
 assert.equal(root.querySelectorAll('[data-promotion-rows]').length,4);
 assert.equal(data.products.length,5);
});

test('ДРР · доля от сумм включает варианты, архив и день без продаж, отдельно все заказы',async()=>{
 const {adRatio,periodRatio,promotionSummaryDays}=await import('../ozon-promotion.js')
 const rows=[
  {day:dates.from,campaignId:'1',expense:10,sales:100,modelSales:0,totalSales:200},
  {day:dates.from,campaignId:'2',expense:40,sales:0,modelSales:400,totalSales:800},
  {day:dates.to,campaignId:'1',expense:50,sales:0,orders:0,modelOrders:0,totalSales:0}
 ]
 const days=[...promotionSummaryDays(rows).values()]
 const totals=days.map(r=>r.totals)
 assert.equal(adRatio(totals[0]),10)
 assert.equal(adRatio(totals[1]),null)
 assert.equal(periodRatio(totals),20)
 assert.equal(periodRatio(totals,'sales'),100)
 assert.equal(periodRatio(totals,'totalSales'),10)
 assert.equal(periodRatio(days.map(day=>day.campaigns.get('1'))),60)
 assert.equal(periodRatio(promotionDays(rows,dates.from,dates.to).map(d=>d.metrics)),20)
 rows[1].modelSales=null
 rows[1].modelOrders=2
 assert.equal(adRatio(promotionSummaryDays(rows).get(dates.from).totals),null)
})

import {setPerformanceRecovery} from '../ozon-promotion-ui.js'
import {makePerformanceRecovery} from '../desktop-copy.js'

const cpcTime=Date.parse('2026-12-28T12:00Z')
const cpcToday='2026-12-28',cpcYesterday='2026-12-27'
async function cpcDocuments(){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('analytics-account:'+access.id))
 const account=Array.from(new Uint8Array(hash)).join('-')
 const campaigns=[cpc('1010')]
 const index={account,campaigns,campaignDate:cpcToday,refreshAds:cpcTime-1000,failures:[]}
 const daily=(date,clicks=17)=>({account,byCampaign:{1010:[{date,campaignId:'1010',sku:'444',clicks,expense:25}]}})
 const days={[cpcYesterday]:daily(cpcYesterday),[cpcToday]:daily(cpcToday,99)}
 const calls=[]
 const reader=()=>async name=>{
  calls.push(name)
  assert.ok(['analytics-index','analytics-ads-2026-12'].includes(name))
  return {at:cpcTime,data:name==='analytics-index'?index:days}
 }
 return {index,days,daily,calls,reader}
}

test('CPC · complete closed dates skip both APIs, today goes directly to Ozon, 429 keeps the copy',async t=>{
 const {window}=new JSDOM('<main></main>',{url:'https://example.invalid/'})
 const root=window.document.querySelector('main'),find=s=>root.querySelector(s)
 const product={id:'stand',name:'Подставка',sku:article}
 let data={products:[]},asked=0,mode='limit',seller=0
 const api=[]
 const {days,daily,reader,calls}=await cpcDocuments()
 days['2026-12-25']=daily('2026-12-25')
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 savePerformanceCredentials(window,access)
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:cpcTime})
 setPerformanceRecovery(makePerformanceRecovery({confirm:()=>{asked++},reader}))
 t.after(()=>setPerformanceRecovery(null))
 const dispose=mountOzonPromotion({
  root,state:{tab:'daily',filters:{from:'2026-12-25'}},getProducts:()=>[product],getSelectedProductId:()=>product.id,
  getCredentials:()=>({ozonClient:'42',ozonKey:'synthetic'}),getPromotion:()=>data,savePromotion:next=>{data=next},
  request:async()=>{seller++;return {items:[{offer_id:article,sku:444}]}},
  requestPerformance:async(_w,op,body)=>{
   api.push({op,body})
   if(op==='ping')return {version:2}
   if(op==='token')return {access_token:'test'}
   if(op==='campaigns')return {list:[cpc('1010')]}
   if(op==='recent')return {rows:[{campaignId:'1010',date:cpcToday,sku:444,clicks:10,expense:20}]}
   if(op==='submit'){
    if(mode==='timeout')return new Promise(()=>{})
    throw Object.assign(Error('quota'),{status:429})
   }
   assert.fail(op)
  }
 })
 t.after(()=>{dispose();window.close()})
 const status=find('[data-promotion-status]'),load=find('[data-load-performance]')
 await flush()
 for(let i=0;i<100&&load.disabled;i++)await flush()
 assert.equal(asked,0)
 assert.equal(calls.length,2,status.textContent)
 assert.match(status.textContent,/Firebase.*Частичные данные.*2026-12-26.*лимит/)
 assert.deepEqual(api.filter(a=>['recent','submit'].includes(a.op)).map(({body})=>[body.dateFrom,body.dateTo]),
  [[cpcToday,cpcToday],['2026-12-26','2026-12-26']])
 const clicks=()=>Object.fromEntries(data.products.flatMap(p=>p.performance.rows.map(r=>[r.day,r.clicks])))
 assert.deepEqual(clicks(),{'2026-12-25':17,[cpcYesterday]:17,[cpcToday]:10})
 mode='timeout'
 api.length=0
 const manual=load.onclick()
 for(let i=0;i<100&&!api.some(a=>a.op==='submit');i++)await flush()
 assert.equal(api.at(-1)?.op,'submit')
 t.mock.timers.tick(60000)
 await manual
 assert.match(status.textContent,/Частичные данные.*2026-12-26/)
 assert.equal(calls.length,4)
 const form=find('[data-promotion-filters]').elements
 form.to.value=cpcYesterday
 form.to.dispatchEvent(new window.Event('input',{bubbles:true}))
 api.length=seller=0
 days['2026-12-26']=daily('2026-12-26',0)
 days[cpcYesterday]=daily(cpcYesterday,1000)
 await load.onclick()
 assert.equal(api.length+seller,0)
 assert.deepEqual(clicks(),{'2026-12-25':17,'2026-12-26':0,[cpcYesterday]:17,[cpcToday]:10})
 assert.equal(calls.length,6)
 const saved=data
 const stop=load.onclick()
 find('[data-stop-performance]').click()
 await stop
 assert.equal(data,saved)
 assert.equal(asked,0)
 setPerformanceRecovery(makePerformanceRecovery({reader:()=>async name=>{
  const doc=await reader()(name)
  if(name.startsWith('analytics-ads-'))savePerformanceCredentials(window,{...access,id:'changed'})
  return doc
 }}))
 await load.onclick()
 assert.match(status.textContent,/Кабинет изменился/)
 assert.equal(api.length+seller,0)
 assert.equal(data,saved)
})

test('CPC · only complete campaigns and closed days of the same account qualify',async t=>{
 t.mock.timers.enable({apis:['Date'],now:cpcTime})
 const {index,days,daily,reader,calls}=await cpcDocuments()
 const load=makePerformanceRecovery({reader})
 const options={period:{from:cpcYesterday,to:cpcToday},today:cpcToday,client:access.id,verify:()=>{},progress:()=>{}}
 await assert.rejects(load({...options,client:'other'}),/другой кабинет/)
 assert.deepEqual(calls,['analytics-index'])
 assert.deepEqual([...(await load(options)).covered],[cpcYesterday])
 index.failures=[{name:'performance',status:429}]
 assert.equal(await load(options),null)
 index.failures=[]
 index.campaigns.push({...cpc('1020'),state:'CAMPAIGN_STATE_FINISHED',toDate:'2026-12-26'})
 assert.equal((await load(options)).rows[0].clicks,17)
 index.campaigns[1].state='CAMPAIGN_STATE_ARCHIVED'
 assert.equal(await load(options),null)
 index.campaigns.pop()
 for(const bad of [{date:cpcToday},{campaignId:'1020'},{sku:''},{clicks:-1},{clicks:null,expense:null}]){
  days[cpcYesterday]=daily(cpcYesterday)
  Object.assign(days[cpcYesterday].byCampaign[1010][0],bad)
  assert.equal(await load(options),null)
 }
 days[cpcYesterday]=daily(cpcYesterday,0)
 assert.equal((await load(options)).rows[0].clicks,0)
 const stale=makePerformanceRecovery({reader:()=>async name=>({...await reader()(name),at:cpcTime-86400000})})
 assert.equal(await stale(options),null)
})

test('CPC · distinct gaps stay separate across contiguous covered days even on v1',async()=>{
 const submits=[]
 const result=await loadOzonPerformance(null,{from:'2026-12-21',to:'2026-12-27'},access,async(op,body)=>{
  if(op==='token')return {access_token:'test'}
  if(op==='campaigns')return {list:[cpc('1010')]}
  if(op==='submit'){submits.push([body.dateFrom,body.dateTo]);throw Object.assign(Error('error'),{status:502})}
  assert.fail(op)
 },{covered:new Set(['2026-12-22','2026-12-23','2026-12-26'])}).catch(e=>e)
 assert.equal(result.status,502)
 assert.deepEqual(submits,[['2026-12-21','2026-12-21'],['2026-12-24','2026-12-25'],[cpcYesterday,cpcYesterday]])
})
