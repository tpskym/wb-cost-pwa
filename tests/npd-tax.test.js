import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {marketRequest} from '../marketplace-api.js';
import {mountNpdTaxes} from '../npd-tax.js';
import {loadOzonNpdDocument,loadWbNpdDocuments,loadWbNpdSales,npdAmounts,npdCents,npdMonth,
 parseOzonNpdSheet,previousNpdMonth} from '../npd-tax-data.js';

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
