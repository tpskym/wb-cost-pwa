import assert from 'node:assert/strict';
import {test} from 'node:test';
import {zipSync,strToU8} from 'fflate';
import {JSDOM} from 'jsdom';
import {marketRequest} from '../marketplace-api.js';
import {mountNpdTaxes} from '../npd-tax.js';
import {loadOzonNpdDocument,loadWbNpdDocuments,loadWbNpdSales,loadWbNpdWeeklySales,npdAmounts,npdCents,npdMonth,
 parseOzonNpdSheet,parseWbBuyoutSheet,previousNpdMonth,readWbBuyoutNotice,reconcileWbNpdSales} from '../npd-tax-data.js';

const november=npdMonth('2026-11');
const now=()=>new Date('2026-12-02T10:00:00Z');
const row=(day,overrides={})=>({reportId:day,dateFrom:`2026-11-${String(day).padStart(2,'0')}`,
 dateTo:`2026-11-${String(day).padStart(2,'0')}`,currency:'RUB',reportType:1,retailAmountSum:'1024.23',forPaySum:'620',...overrides});
const workbook=[
 ['Реализация товаров за период с 01.11.2026 по 30.11.2026'],
 ['SKU','Реализовано','Возвращено клиентом'],
 [null,'Реализовано на сумму, руб.','Возвращено на сумму, руб.'],
 [6035112693,1200,-52.05],[6035112693,'460,20',-100],
 ['Итого',1660.20,-152.05]
];
const buyoutWorkbook=[['Уведомление о выкупе № 1001 от 30.11.2026'],
 ['№ п/п','Артикул','Наименование','Количество','Сумма выкупа, руб. (вкл. НДС)','Сумма НДС, руб.'],
 [1,'test','Товар',1,'127,68','—'],['Итого:',null,null,1,'127,68','—']];
const signedBuyout=zipSync({'Уведомление о выкупе.xlsx':strToU8('sheet'),
 'Уведомление о выкупе.xlsx.sig':strToU8('signature'),'mchd.zip':strToU8('other')});

test('NPD uses Moscow month boundaries, kopecks, and preserves taxes on already registered income',()=>{
 assert.equal(previousNpdMonth(new Date('2026-11-30T21:00:00Z')),'2026-11');
 assert.equal(previousNpdMonth(new Date('2026-11-30T20:59:59Z')),'2026-10');
 assert.deepEqual(npdMonth('2024-02'),{from:'2024-02-01',to:'2024-02-29'});
 assert.throws(()=>npdMonth('2026-13'));
 assert.equal(npdCents('1 234,50'),123450);
 assert.equal(npdCents('0.000'),0);
 assert.equal(npdCents('1.001'),null);
 assert.deepEqual(npdAmounts([
  {amount:100000,previousReturns:5000,reported:10000,rate:4},
  {amount:50000,previousReturns:0,reported:50000,rate:6},
  {amount:null,previousReturns:0,reported:0,rate:4}
 ]),{estimate:7200,lines:[{base:105000,toEnter:95000,tax:4200},{base:50000,toEnter:0,tax:3000},
  {base:null,toEnter:null,tax:null}]});
});

test('WB reads precise IDs and sums only main daily retail revenue',async()=>{
 const credentials={wbToken:'test-token'};
 const call=(market,operation,keys)=>marketRequest(market,operation,credentials,keys,async(url,options)=>{
  assert.equal(url,'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/list');
  assert.equal(options.headers.Authorization,credentials.wbToken);
  assert.equal(options.method,'POST');
  assert.deepEqual(JSON.parse(options.body),{dateFrom:november.from,dateTo:november.to,period:'daily',limit:1000,offset:0});
  const rows=[row(1,{reportId:'long-id'}),row(2,{retailAmountSum:'-20.12'}),row(3,{reportType:2,retailAmountSum:'8000'})];
  return new Response(JSON.stringify(rows).replace('"long-id"','9007199254740993'));
 });
 const result=await loadWbNpdSales(november,call);
 assert.equal(result.amount,100411);
 assert.equal(result.reports[0].id,'9007199254740993');
 const empty=await loadWbNpdSales(november,(market,operation,body)=>
  marketRequest(market,operation,credentials,body,async()=>new Response(null,{status:204})));
 assert.deepEqual(empty,{amount:null,reports:[]});
 await assert.rejects(loadWbNpdSales(november,async()=>[row(1,{dateTo:'2026-12-01'})]),/за другой период/);
});

test('WB documents include realization and buyouts by issue date and omit unrelated documents',async()=>{
 const docs=['redeem-notification','realization','other'].map((name,i)=>({name,serviceName:`report-${i}`,
  category:['Уведомление о выкупе','Отчёт о реализации','Счёт'][i],creationTime:'2026-12-02T09:00:00',extensions:['zip']}));
 const result=await loadWbNpdDocuments(november,(market,operation,body)=>marketRequest(market,operation,
  {wbToken:'test-token'},body,async(url,options)=>{
   const {origin,pathname,searchParams}=new URL(url);
   assert.equal(origin,'https://documents-api.wildberries.ru');
   assert.equal(pathname,'/api/v1/documents/list');
   assert.equal(searchParams.get('beginTime'),'2026-11-01');
   assert.equal(searchParams.get('endTime'),'2026-12-07');
   assert.equal(options.method,'GET');
   return new Response(JSON.stringify({data:{documents:docs}}));
  }),'2026-12-12');
 assert.deepEqual(result,docs.slice(0,2));
});

test('WB matches weekly documents by report number and apportions the daily amounts only once',()=>{
 const weekly=[{id:'100',from:'2026-10-26',to:'2026-10-31',type:1,amount:90000},
  {id:'101',from:'2026-11-01',to:'2026-11-04',type:1,amount:10001},
  {id:'102',from:'2026-11-04',to:'2026-11-08',type:1,amount:20002},
  {id:'103',from:'2026-11-01',to:'2026-11-04',type:2}];
 const daily=[{id:'11',from:'2026-11-01',to:'2026-11-01',type:1,amount:8100},
  {id:'14',from:'2026-11-04',to:'2026-11-04',type:1,amount:4200},
  {id:'18',from:'2026-11-08',to:'2026-11-08',type:1,amount:0}];
 const docs=['100','101','102'].map(id=>({serviceName:`weekly-report-${id}`,creationTime:'2026-11-03'}));
 docs.push({serviceName:'redeem-notification-101',name:'redeem-notification'});
 const result=reconcileWbNpdSales(daily,weekly,docs);
 assert.deepEqual([...result.matches.values()].map(item=>item.counted),[null,8100,0]);
 assert.deepEqual(result.unmatched,[]);
 assert.deepEqual(result.remaining,[daily[1]]);
 assert.equal(reconcileWbNpdSales(daily,weekly,[...docs,{serviceName:'second-copy-101'}]).matches.has('weekly-report-101'),false);
});

test('WB weekly reconciliation requests bordering reports and retries once after the rate limit',async()=>{
 let calls=0;
 const reports=await loadWbNpdWeeklySales(november,async(market,operation,query)=>{
  assert.deepEqual([market,operation,query],['wb','npdSalesReports',{
   dateFrom:'2026-10-25',dateTo:'2026-11-30',period:'weekly',limit:1000,offset:0}]);
  if(calls++===0)throw Object.assign(Error('limited'),{status:429,retryAfterMs:2000});
  return [row(100,{dateFrom:'2026-10-26',dateTo:'2026-10-31'})];
 },{wait:async delay=>assert.equal(delay,2000)});
 assert.equal(calls,2);
 assert.deepEqual(reports,[{id:'100',from:'2026-10-26',to:'2026-10-31',type:1,amount:102423}]);
});

test('WB document rows show counted sums and exclude a neighboring month without changing the amount in the tax form',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root');
 const dispose=mountNpdTaxes({root,databaseId:'test-reconciliation',getCredentials:()=>({}),now,
  request:async(_market,operation,_credentials,body)=>{
   if(operation==='npdSalesReports')return body.period==='daily'?[row(1)]:[
    row(100,{dateFrom:'2026-10-26',dateTo:'2026-10-31',retailAmountSum:'400'}),
    row(101,{dateFrom:'2026-11-01',dateTo:'2026-11-01'})];
   if(operation==='npdDocuments')return {data:{documents:['100','101'].map(id=>({serviceName:`weekly-report-${id}`,
    category:'Еженедельный отчёт реализации',creationTime:'2026-11-03',extensions:['zip']}))}};
   return {reports:[]};
  }});
 try{
  await root.querySelector('form').onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  const amounts=[...root.querySelectorAll('.npd-document-amount')].map(element=>element.textContent);
  assert.match(amounts[0],/400,00.*за пределами месяца/);
  assert.match(amounts[1],/В расчёте 1\s024,23/);
  assert.equal(root.querySelector('[data-npd-input="wbSales.amount"]').value,'1024,23');
 }finally{dispose();dom.window.close();}
});

test('WB reads the buyout total from the signed ZIP and ignores quantity and VAT columns',async()=>{
 assert.equal(parseWbBuyoutSheet(buyoutWorkbook),12768);
 assert.equal(await readWbBuyoutNotice({bytes:signedBuyout,extension:'zip'},async file=>{
  assert.equal(await file.text(),'sheet');
  return buyoutWorkbook;
 }),12768);
 assert.throws(()=>parseWbBuyoutSheet([...buyoutWorkbook,['Итого',null,null,1,'13,20','—']]),/однозначно/);
 assert.throws(()=>parseWbBuyoutSheet([['Количество','Сумма НДС, руб.'],['Итого',127.68]]),/однозначно/);
});

test('WB buyout notices are shown separately and only selected payments replace the saved monthly amount',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root');
 const notices=['redeem-notification-1001','redeem-notification-1002'].map(serviceName=>({serviceName,
  name:'redeem-notification',category:'Уведомление о выкупе',creationTime:'2026-11-30',extensions:['zip']}));
 const requests=[];
 const dispose=mountNpdTaxes({root,databaseId:'test-buyouts',getCredentials:()=>({}),now,readWorkbook:async()=>buyoutWorkbook,
  request:async(_market,operation,_credentials,body)=>{
   if(operation==='npdDocument'){
    requests.push(body.serviceName);
    return {data:{document:Buffer.from(signedBuyout).toString('base64'),fileName:'buyout.zip'}};
   }
   return {npdSalesReports:[row(4)],npdDocuments:{data:{documents:notices}},npdRealizationList:{reports:[]}}[operation];
  }});
 try{
  const field=root.querySelector('[data-npd-input="wbBuyouts.amount"]');
  field.value='99,01';field.oninput();
  const submit=()=>root.querySelector('form').onsubmit({preventDefault(){}});
  await submit();
  assert.deepEqual(requests,notices.map(notice=>notice.serviceName));
  assert.match(root.querySelector('[data-npd-buyouts]').textContent,/127,68/);
  assert.equal(field.value,'99,01');
  const first=root.querySelector('[data-npd-notice]'),apply=root.querySelector('[data-npd-apply-buyouts]');
  assert.equal(apply.disabled,true);
  first.click();
  apply.click();
  assert.equal(field.value,'127,68');
  assert.match(root.querySelector('[data-npd-result] tbody tr:nth-child(2)').textContent,/127,68/);
  await submit();
  assert.equal(requests.length,2);
  assert.equal(field.value,'127,68');
 }finally{dispose();dom.window.close();}
});

test('Ozon fetches the exact closing report, polls its status, and validates its download URL',async()=>{
 const calls=[];
 const call=async(market,op,body)=>{
  calls.push([market,op,body]);
  if(op==='npdRealizationList')return {reports:[{number:'partial',from:november.from,to:'2026-11-29'},
   {number:'closing',...november}]};
  if(op==='npdRealizationCreate')return {code:'test-code'};
  if(calls.length===3)return {result:{status:'processing'}};
  return {result:{status:'success',file:'https://ir.ozone.ru/closing.xlsx'}};
 };
 assert.deepEqual(await loadOzonNpdDocument(november,call,{wait:async()=>{}}),
  {number:'closing',url:'https://ir.ozone.ru/closing.xlsx'});
 assert.deepEqual(calls,[['ozon','npdRealizationList',november],['ozon','npdRealizationCreate',{number:'closing'}],
  ['ozon','npdRealizationInfo',{code:'test-code'}],['ozon','npdRealizationInfo',{code:'test-code'}]]);
 await assert.rejects(loadOzonNpdDocument(november,async(market,op,body)=>op==='npdRealizationInfo'?
  {result:{status:'success',file:'https://ozon.ru.example.com/closing.xlsx'}}:call(market,op,body)),/не вернул ссылку/);
});

test('Ozon supports two header rows, counts all SKU rows once, and rejects a different period',()=>{
 assert.deepEqual(parseOzonNpdSheet(workbook,november),{amount:150815,sales:166020,returns:15205});
 assert.throws(()=>parseOzonNpdSheet(workbook,npdMonth('2026-10'),{periodVerified:true}),/не совпадают/);
 assert.throws(()=>parseOzonNpdSheet(workbook.slice(1),november),/подтвердить даты/);
 assert.equal(parseOzonNpdSheet(workbook.slice(1),november,{periodVerified:true}).amount,150815);
});

test('NPD screen loads month documents and keeps saved amounts after a failed refresh or changing months',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root');
 let unavailable=false;
 const dispose=mountNpdTaxes({root,databaseId:'test',getCredentials:()=>({}),now,readWorkbook:async()=>workbook,
  fetcher:async()=>new Response('spreadsheet'),request:async(_market,operation)=>{
   if(unavailable)throw Error('Тестовая ошибка');
   return {npdSalesReports:[row(4)],npdDocuments:{data:{documents:[]}},
    npdRealizationList:{reports:[{number:'1',...november}]},npdRealizationCreate:{code:'1'},
    npdRealizationInfo:{result:{status:'success',file:'https://ir.ozone.ru/closing.xlsx'}}}[operation];
  }});
 try{
  const form=root.querySelector('form'),month=form.elements.month,submit=()=>form.onsubmit({preventDefault(){}});
  const field=name=>root.querySelector(`[data-npd-input="${name}"]`);
  assert.equal(month.value,'2026-11');
  await submit();
  assert.equal(field('wbSales.amount').value,'1024,23');
  assert.equal(field('ozonSales.amount').value,'1508,15');
  assert.match(root.querySelector('[data-npd-result]').textContent,/30\.11\.2026/);
  const reported=field('wbSales.reported');
  reported.value='1000';
  reported.oninput();
  assert.match(root.querySelector('[data-npd-result]').textContent,/24,23/);
  unavailable=true;
  await submit();
  assert.equal(field('wbSales.amount').value,'1024,23');
  assert.match(root.querySelector('[data-npd-status]').textContent,/Тестовая ошибка/);
  month.value='2026-10';month.onchange();
  assert.equal(field('wbSales.amount').value,'');
  month.value='2026-11';month.onchange();
  assert.equal(field('wbSales.amount').value,'1024,23');
  assert.equal(reported.value,'1000');
 }finally{dispose();dom.window.close();}
});
