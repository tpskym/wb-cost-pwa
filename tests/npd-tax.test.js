import assert from 'node:assert/strict';
import {test} from 'node:test';
import {zipSync,strToU8} from 'fflate';
import {JSDOM} from 'jsdom';
import {marketRequest} from '../marketplace-api.js';
import {mountNpdTaxes} from '../npd-tax.js';
import {loadOzonNpdDocument,loadWbNpdDocuments,loadWbNpdSales,matchWbBuyoutPaymentDates,npdAmounts,npdCents,npdMonth,
 parseOzonNpdSheet,parseWbBuyoutSheet,previousNpdMonth,readOzonNpdCsv,readWbBuyoutNotice,readWbBuyoutPayments,selectOzonNpdReport} from '../npd-tax-data.js';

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
const ozonCsv=[
 'row_number,item_sku,item_name,delivery_commission_amount,return_commission_amount,delivery_commission_total',
 '1,1001,"Товар, \"\"белый\"\"",1200.000000,52.050000,900.00',
 '2,1001,"Вариант\nтовара",460.200000,100.000000,400.00'
].join('\r\n');
const buyoutWorkbook=[['Уведомление о выкупе № 1001 от 30.11.2026'],
 ['№ п/п','Артикул','Наименование','Количество','Сумма выкупа, руб. (вкл. НДС)','Сумма НДС, руб.'],
 [1,'test','Товар',1,'127,68','—'],['Итого:',null,null,1,'127,68','—']];
const signedBuyout=zipSync({'Уведомление о выкупе.xlsx':strToU8('sheet'),
 'Уведомление о выкупе.xlsx.sig':strToU8('signature'),'mchd.zip':strToU8('other')});
const bankItem=({date='17.11.2026',amount='127.68',purpose='Оплата за выкупленный товар',inn='9714053621'}={})=>
 ['СекцияДокумент=Платежное поручение','Дата=15.11.2026',`ДатаПоступило=${date}`,`Сумма=${amount}`,
  `ПлательщикИНН=${inn}`,`НазначениеПлатежа=${purpose}`,'КонецДокумента'].join('\r\n');
const bankStatement=(...items)=>['1CClientBankExchange','ВерсияФормата=1.03','Кодировка=Windows',...items,'КонецФайла'].join('\r\n');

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

test('WB reads the buyout total from the signed ZIP and ignores quantity and VAT columns',async()=>{
 assert.equal(parseWbBuyoutSheet(buyoutWorkbook),12768);
 assert.deepEqual(await readWbBuyoutNotice({bytes:signedBuyout,extension:'zip'},async file=>{
  assert.equal(await file.text(),'sheet');
  return buyoutWorkbook;
 }),{amount:12768,number:'1001'});
 assert.throws(()=>parseWbBuyoutSheet([...buyoutWorkbook,['Итого',null,null,1,'13,20','—']]),/однозначно/);
 assert.throws(()=>parseWbBuyoutSheet([['Количество','Сумма НДС, руб.'],['Итого',127.68]]),/однозначно/);
});

test('WB statement reads the credited date and matches the buyout number or a unique amount',async()=>{
 const file=new Blob([bankStatement(
  bankItem({purpose:'Оплата по уведомлению о выкупе N 1001'}),
  bankItem({date:'20.11.2026',purpose:'Оплата по уведомлению о выкупе N 1002'}),
  bankItem({date:'22.11.2026',amount:'88.88'}),
  bankItem({date:'24.11.2026',amount:'99.99',purpose:'Перечисление по договору реализации'}),
  bankItem({date:'25.11.2026',amount:'99.99',inn:'1111111111'}),
  bankItem({date:'01.12.2026',amount:'99.99'}),
  bankItem({date:'',amount:'99.99'})
 )]);
 const payments=await readWbBuyoutPayments(file,november,'9714053621');
 assert.deepEqual(matchWbBuyoutPaymentDates([
  {amount:12768,number:'1001'},{amount:12768,number:'1002'},{amount:8888,number:''},{amount:9999,number:''}
 ],payments),['2026-11-17','2026-11-20','2026-11-22',null]);
 assert.deepEqual(matchWbBuyoutPaymentDates([{amount:8888},{amount:8888}],payments),[null,null]);
 assert.deepEqual(matchWbBuyoutPaymentDates([{amount:8888}], [...payments,{date:'2026-11-26',amount:8888,numbers:[]}]),[null]);
 await assert.rejects(readWbBuyoutPayments(new Blob(['другой файл']),november,'9714053621'),/формате 1С/);
});

test('WB buyout notices are shown separately and only selected payments replace the saved monthly amount',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root');
 const notices=['redeem-notification-1001','redeem-notification-1002'].map(serviceName=>({serviceName,
  name:'redeem-notification',category:'Уведомление о выкупе',creationTime:'2026-11-30',extensions:['zip']}));
 const requests=[];
 const mount=()=>mountNpdTaxes({root,databaseId:'test-buyouts',getCredentials:()=>({}),now,readWorkbook:async()=>buyoutWorkbook,
  request:async(_market,operation,_credentials,body)=>{
   if(operation==='npdDocument'){
    requests.push(body.serviceName);
    return {data:{document:Buffer.from(signedBuyout).toString('base64'),fileName:'buyout.zip'}};
   }
   return {npdSalesReports:[row(4)],npdDocuments:{data:{documents:notices}},npdRealizationList:{reports:[]}}[operation];
  }});
 const {window}=dom,copied=[];
 Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async text=>{copied.push(text);}}});
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 let dispose=mount();
 try{
  const field=root.querySelector('[data-npd-input="wbBuyouts.amount"]');
  field.value='99,01';field.oninput();
  const submit=()=>root.querySelector('form').onsubmit({preventDefault(){}});
  await submit();
  assert.equal(root.querySelector('[data-npd-document-panel]').open,true);
  assert.equal(root.querySelectorAll('[data-npd-wb-document]').length,notices.length);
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
  root.querySelectorAll('[data-npd-notice]')[1].click();
  root.querySelector('[data-npd-apply-buyouts]').click();
  assert.equal(field.value,'255,36');
  const openReceipt=()=>{
   root.querySelector('[data-npd-receipt="wbBuyouts"]').click();
   return root.querySelector('dialog');
  };
  let dialog=openReceipt();
  const dates=[...dialog.querySelectorAll('[data-npd-payment-date]')];
  assert.equal(dates.length,2);
  for(const [index,date] of dates.entries()){
   assert.equal(date.value,'');
   assert.equal(date.nextElementSibling.disabled,true);
   date.value=['2026-11-18','2026-11-26'][index];
   date.dispatchEvent(new window.Event('input',{bubbles:true}));
   await dialog.onclick({target:date.nextElementSibling});
  }
  assert.deepEqual(copied,['18.11.2026','26.11.2026']);
  dates[0].value='2026-12-01';
  dates[0].dispatchEvent(new window.Event('input',{bubbles:true}));
  assert.equal(dates[0].nextElementSibling.disabled,true);
  dispose();
  dispose=mount();
  dialog=openReceipt();
  assert.deepEqual([...dialog.querySelectorAll('[data-npd-payment-date]')].map(date=>date.value),['2026-11-18','2026-11-26']);
  assert.deepEqual([...dialog.querySelectorAll('.npd-receipt-payments button')].map(button=>button.dataset.npdCopy),
   ['127,68','18.11.2026','127,68','26.11.2026']);
  dialog.close();
  const reported=root.querySelector('[data-npd-input="wbBuyouts.reported"]');
  reported.value='127,68';reported.oninput();
  dialog=openReceipt();
  assert.match(dialog.textContent,/К внесению после сверки 127,68/);
  assert.deepEqual([...dialog.querySelectorAll('.npd-receipt-payments button')].map(button=>button.dataset.npdCopy),
   ['18.11.2026','26.11.2026']);
 }finally{dispose();dom.window.close();}
});

test('Ozon fetches the exact closing report, polls its status, and validates its download URL',async()=>{
 const calls=[];
 const call=async(market,op,body)=>{
  calls.push([market,op,body]);
  if(op==='npdRealizationList')return {reports:[{number:'partial',from:november.from,to:'2026-11-29'},
   {number:'closing',from:'2026-11-1',to:'2026-11-30'}]};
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

test('Ozon accepts a month and a day without leading zeros in the same report',async()=>{
 const september=npdMonth('2026-09'),diagnostic=[];
 const report=await selectOzonNpdReport(september,async(market,operation,query)=>{
  assert.deepEqual([market,operation,query],['ozon','npdRealizationList',september]);
  return {reports:[{number:'september',from:'2026-9-1',to:'2026-9-30'}]};
 },{diagnostic});
 assert.deepEqual(report,{number:'september',verifyPeriod:false});
 assert.equal(diagnostic.length,1);
 assert.equal(diagnostic[0].rows[0].entry.from,'2026-9-1');
 assert.equal(diagnostic[0].rows[0].from,'2026-09-01');
 assert.equal(diagnostic[0].rows[0].to,'2026-09-30');
});

test('Ozon requests only the selected month and requires workbook validation for an ambiguous end date',async()=>{
 const ranges=[];
 const report=await loadOzonNpdDocument(november,async(_market,operation,body)=>{
  if(operation==='npdRealizationList'){
   ranges.push(body);
   return {reports:[{number:42,from:'2026-10-31T21:00:00Z',to:'2026-11-30T21:00:00Z'}]};
  }
  if(operation==='npdRealizationCreate'){
   assert.equal(body.number,'42');
   return {code:'test-code'};
  }
  return {result:{status:'success',file:'https://ir.ozone.ru/closing.xlsx'}};
 });
 assert.deepEqual(ranges,[november]);
 assert.deepEqual(report,{number:'42',url:'https://ir.ozone.ru/closing.xlsx',verifyPeriod:true});
 await assert.rejects(loadOzonNpdDocument(november,async()=>({reports:[]})),/Seller API не вернул номера/);
 await assert.rejects(loadOzonNpdDocument(november,async()=>({reports:[{number:'1',...npdMonth('2026-10')}]})),
  /Seller API вернул список/);
});

test('Ozon diagnostics explain each rejected entry and record repeated numbers in the response',async()=>{
 const diagnostic=[];
 await assert.rejects(selectOzonNpdReport(november,async()=>({reports:[
  {number:'late-start',from:'2026-10-30',to:'2026-11-30'},
  {number:'monthly-document',from:'2026-11-01',to:'2026-11-29'},
  {report_number:'new-field',from:'2026-11-01',to:'2026-11-30'},
  {number:'bad-date',from:'2026-11-01',to:'30.11.2026'},
  {number:'impossible-date',from:'2026-11-31',to:'2026-12-01'},
  {number:'monthly-document',from:'2026-11-01',to:'2026-11-28'}
 ]}),{diagnostic}),/нет подходящего/);
 assert.deepEqual(diagnostic.map(query=>query.range),[november]);
 const [first]=diagnostic;
 assert.equal(first.rows.length,6);
 assert.match(first.rows[0].decision,/начала за пределами/);
 assert.match(first.rows[1].decision,/Номер повторился/);
 assert.equal(first.rows[2].entry.report_number,'new-field');
 assert.match(first.rows[2].decision,/поле number/);
 assert.equal(first.rows[3].entry.to,'30.11.2026');
 assert.match(first.rows[3].decision,/поле to/);
 assert.match(first.rows[4].decision,/поле from/);
 assert.match(first.rows[5].decision,/2026-11-30 или 2026-12-01/);
});

test('Ozon test mode shows the API records and reads only the report list',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root'),calls=[];
 const dispose=mountNpdTaxes({root,databaseId:'test-ozon-report-list',getCredentials:()=>({ozonKey:'private-ozon-key'}),now,
  request:async(market,operation,_credentials,body)=>{
   calls.push([market,operation,body]);
   return {reports:body.to===november.to?[
    {number:'A-42',from:'2026-11-1',to:'2026-11-30'},
    {number:'<img src=x>',from:'2026-11-02',to:'2026-11-15'},
    {number:'private-ozon-key',from:'2026-11-01',to:'invalid'}
   ]:[]};
  }});
 try{
  const amount=root.querySelector('[data-npd-input="ozonSales.amount"]');
  amount.value='123,45';amount.oninput();
  await root.querySelector('[data-npd-ozon-test]').onclick();
  const result=root.querySelector('[data-npd-ozon-test-result]');
  assert.deepEqual(calls,[['ozon','npdRealizationList',november]]);
  assert.equal(amount.value,'123,45');
  assert.match(result.textContent,/Для загрузки выбран отчёт № A-42/);
  assert.match(result.textContent,/"2026-11-1"/);
  assert.match(result.textContent,/Период для сравнения 2026-11-01 — 2026-11-30/);
  assert.match(result.textContent,/дата окончания/);
  assert.match(result.textContent,/<img src=x>/);
  assert.doesNotMatch(result.textContent,/private-ozon-key/);
  assert.equal(result.querySelector('img'),null);
  const month=root.querySelector('input[type="month"]');
  month.value='2026-12';month.onchange();
  await root.querySelector('[data-npd-ozon-test]').onclick();
  assert.deepEqual(calls,[['ozon','npdRealizationList',november],['ozon','npdRealizationList',npdMonth('2026-12')]]);
  assert.match(result.textContent,/Seller API не вернул номера/);
  assert.doesNotMatch(result.textContent,/A-42/);
 }finally{dispose();dom.window.close();}
});

test('Ozon supports two header rows, counts all SKU rows once, and rejects a different period',()=>{
 assert.deepEqual(parseOzonNpdSheet(workbook,november),{amount:150815,sales:166020,returns:15205});
 assert.throws(()=>parseOzonNpdSheet(workbook,npdMonth('2026-10'),{periodVerified:true}),/не совпадают/);
 assert.throws(()=>parseOzonNpdSheet(workbook.slice(1),november),/подтвердить даты/);
 assert.equal(parseOzonNpdSheet(workbook.slice(1),november,{periodVerified:true}).amount,150815);
 assert.equal(parseOzonNpdSheet([['Отчёт о реализации товара за ноябрь 2026 г.'],...workbook.slice(1)],november).amount,150815);
 assert.equal(parseOzonNpdSheet([['Реализация товаров с 1.9.2026 по 30.9.2026'],...workbook.slice(1)],npdMonth('2026-09')).amount,150815);
});

test('Ozon CSV matches the workbook totals and the workbook skips its numbered column legend',async()=>{
 const numbered=[
  workbook[0],
  ['№ п/п','Название товара','SKU','Реализовано','Возвращено клиентом'],
  [null,null,null,...workbook[2].slice(1)],
  [null,'1','2','3','4'],
  [1,'Товар',1001,1200,52.05],
  [2,'Вариант',1001,460.20,100],
  [null,null,null,1660.20,152.05]
 ];
 const totals=await readOzonNpdCsv(new Blob(['\ufeff',ozonCsv]),{periodVerified:true});
 assert.deepEqual(totals,{amount:150815,sales:166020,returns:15205});
 assert.deepEqual(parseOzonNpdSheet(numbered,november),totals);
 await assert.rejects(readOzonNpdCsv(new Blob([ozonCsv]),{periodVerified:false}),/подтвердить месяц отчёта CSV/);
 await assert.rejects(readOzonNpdCsv(new Blob([ozonCsv+'\n3,1001,Товар,99']),{periodVerified:true}),/неполная/);
 await assert.rejects(readOzonNpdCsv(new Blob([ozonCsv+'\n3,1001,"Товар,99']),{periodVerified:true}),/прочитать поля/);
});

test('Ozon tax refresh imports a Seller API CSV and preserves the amount on a damaged report',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root');
 let response=ozonCsv;
 const dispose=mountNpdTaxes({root,databaseId:'test-ozon-csv',getCredentials:()=>({}),now,
  fetcher:async()=>new Response(response,{headers:{'Content-Type':'application/octet-stream'}}),
  readWorkbook:async()=>assert.fail('The CSV must not be sent to the XLSX reader'),
  request:async(_market,operation)=>({
   npdSalesReports:[],npdDocuments:{data:{documents:[]}},
   npdRealizationList:{reports:[{number:'1',...november}]},npdRealizationCreate:{code:'1'},
   npdRealizationInfo:{result:{status:'success',file:'https://ir.ozone.ru/realization.csv'}}
  })[operation]});
 try{
  const submit=()=>root.querySelector('form').onsubmit({preventDefault(){}});
  const amount=root.querySelector('[data-npd-input="ozonSales.amount"]');
  await submit();
  assert.equal(amount.value,'1508,15');
  response=ozonCsv.replace('52.050000','unreadable');
  await submit();
  assert.equal(amount.value,'1508,15');
  assert.match(root.querySelector('[data-npd-status]').textContent,/некорректная строка товара/);
 }finally{dispose();dom.window.close();}
});

test('WB shows daily API amounts and Ozon imports a closed XLSX with an unpadded report date',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const root=dom.window.document.getElementById('root');
 const calls=[];
 let sheet=workbook;
 const dispose=mountNpdTaxes({root,databaseId:'test-boundary',getCredentials:()=>({}),now,readWorkbook:async()=>sheet,
  fetcher:async()=>new Response('spreadsheet'),request:async(_market,operation,_credentials,body)=>{
   if(operation==='npdSalesReports'){calls.push(body.period);return [row(3)];}
   if(operation==='npdRealizationList')return {reports:[{number:'1',from:'2026-11-1',to:november.to}]};
   return {npdDocuments:{data:{documents:[{serviceName:'weekly-report-1001',category:'Еженедельный отчёт реализации',
    creationTime:'2026-11-03',extensions:['zip']}]}},npdRealizationCreate:{code:'1'},
    npdRealizationInfo:{result:{status:'success',file:'https://ir.ozone.ru/closing.xlsx'}}}[operation];
  }});
 try{
  const submit=()=>root.querySelector('form').onsubmit({preventDefault(){}});
  await submit();
  assert.deepEqual(calls,['daily']);
  assert.match(root.querySelector('[data-npd-wb-sales]').textContent,/03\.11\.2026.*1\s024,23/s);
  assert.equal(root.querySelectorAll('.npd-document-amount').length,1);
  assert.equal(root.querySelector('[data-npd-input="ozonSales.amount"]').value,'1508,15');
  sheet=[['Реализация товаров за период с 16.11.2026 по 30.11.2026'],...workbook.slice(1)];
  await submit();
  assert.equal(root.querySelector('[data-npd-input="ozonSales.amount"]').value,'1508,15');
  assert.match(root.querySelector('[data-npd-status]').textContent,/Даты в XLSX не совпадают/);
 }finally{dispose();dom.window.close();}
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

test('NPD receipt card copies the remaining income and the fields for each buyer',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/'});
 const {window}=dom,root=window.document.getElementById('root'),copied=[];
 Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async text=>{copied.push(text);}}});
 const dispose=mountNpdTaxes({root,databaseId:'test-receipts',getCredentials:()=>({}),now});
 const receipt=id=>root.querySelector(`[data-npd-receipt="${id}"]`);
 const field=(name,value)=>{
  const input=root.querySelector(`[data-npd-input="${name}"]`);
  input.value=value;
  input.oninput();
 };
 const dialog=root.querySelector('dialog');
 dialog.showModal=()=>{dialog.open=true;};
 dialog.close=()=>{dialog.open=false;};
 const copyFields=async()=>{
  for(const button of dialog.querySelectorAll('[data-npd-copy]'))await dialog.onclick({target:button});
 };
 try{
  assert.equal(receipt('ozonSales').disabled,true);
  field('ozonSales.amount','11676,11');
  field('ozonSales.previousReturns','100');
  field('ozonSales.reported','500');
  receipt('ozonSales').click();
  assert.equal(dialog.open,true);
  assert.match(dialog.textContent,/Физическое лицо/);
  assert.equal(dialog.querySelector('a').href,'https://lknpd.nalog.ru/');
  await copyFields();
  assert.deepEqual(copied.splice(0),['11276,11','Продажа товаров собственного производства через Ozon за ноябрь 2026 г.','30.11.2026']);
  dialog.querySelector('[data-npd-receipt-close]').click();
  assert.equal(dialog.open,false);
  field('ozonSales.reported','11776,11');
  assert.equal(receipt('ozonSales').disabled,true);
  field('wbBuyouts.amount','127,68');
  receipt('wbBuyouts').click();
  assert.match(dialog.textContent,/Юридическое лицо или ИП/);
  assert.match(dialog.textContent,/Дата оплаты по выписке/);
  const date=dialog.querySelector('[data-npd-payment-date]');
  const file=dialog.querySelector('[data-npd-statement]');
  Object.defineProperty(file,'files',{value:[new Blob([bankStatement(bankItem())])]});
  await dialog.onchange({target:file});
  assert.equal(date.value,'2026-11-17');
  assert.match(dialog.querySelector('[data-npd-statement-status]').textContent,/Даты подставлены по выписке/);
  await copyFields();
  assert.deepEqual(copied,['127,68','17.11.2026','Выкуп товаров собственного производства Wildberries','9714053621','ООО «РВБ»']);
 }finally{dispose();window.close();}
});
