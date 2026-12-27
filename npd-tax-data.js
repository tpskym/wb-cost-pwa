import {dayKey, validDay} from './ozon-analytics.js?v=0.2.392';

export function npdMonth(month) {
 const from=month+'-01';
 if(!validDay(from)||from<'2019-01-01')throw Error('Выберите месяц в формате ГГГГ-ММ.');
 const [year,index]=month.split('-').map(Number);
 const to=new Date(Date.UTC(year,index,0)).toISOString().slice(0,10);
 return {from,to};
}

export function previousNpdMonth(now=new Date()) {
 const date=new Date(dayKey(now).slice(0,7)+'-01');
 date.setUTCDate(0);
 return date.toISOString().slice(0,7);
}

export function npdCents(value) {
 const text=String(value??'').trim().replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
 const parts=/^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(text);
 if(!parts)return null;
 const cents=Number(parts[2])*100+Number((parts[3]??'').padEnd(2,'0'));
 return Number.isSafeInteger(cents)?(parts[1]? -cents:cents):null;
}

export function npdAmounts(rows) {
 const lines=rows.map(({amount,previousReturns,reported,rate})=>{
  if(amount===null)return {base:null,toEnter:null,tax:null};
  const base=amount+previousReturns;
  return {base,toEnter:Math.max(0,base-reported),tax:base<0?null:Math.round(base*rate/100)};
 });
 return {lines,estimate:lines.some(line=>line.tax!==null)?
  lines.reduce((total,line)=>total+(line.tax??0),0):null};
}

const wbLimit=1000;
const docLimit=50;
function reportDay(value) {
 return typeof value==='string'?value.slice(0,10):'';
}

export async function loadWbNpdSales(period,call) {
 const reports=new Map();
 for(let offset=0;;offset+=wbLimit){
  const page=await call('wb','npdSalesReports',{dateFrom:period.from,dateTo:period.to,period:'daily',limit:wbLimit,offset});
  if(!Array.isArray(page))throw Error('WB вернул неизвестный формат списка отчётов.');
  const before=reports.size;
  for(const item of page){
   const from=reportDay(item.dateFrom),to=reportDay(item.dateTo);
   if(!validDay(from)||!validDay(to)||from!==to||from<period.from||to>period.to){
    throw Error('WB вернул отчёт за другой период. Сверьте даты в кабинете.');
   }
   if(!['1','2'].includes(String(item.reportType)))throw Error('WB вернул неизвестный тип отчёта. Сверьте его в кабинете.');
   const id=typeof item.reportId==='string'||Number.isSafeInteger(item.reportId)?String(item.reportId):'';
   if(!/^\d+$/.test(id))throw Error('Не удалось точно прочитать номер отчёта WB.');
   if(String(item.reportType)==='2'){
    reports.set(id,{id,from,to,type:2});
    continue;
   }
   const amount=npdCents(item.retailAmountSum);
   if(item.currency!=='RUB'||amount===null)throw Error('В отчёте WB данные о продажах не в рублях или сумма отсутствует.');
   reports.set(id,{id,from,to,type:1,amount});
  }
  if(page.length<wbLimit)break;
  if(reports.size===before)throw Error('WB повторил страницу отчётов.');
 }
 const primary=[...reports.values()].filter(item=>item.type===1);
 return {amount:primary.length?primary.reduce((total,item)=>total+item.amount,0):null,reports:[...reports.values()]};
}

export async function loadWbNpdDocuments(period,call,today) {
 const plusWeek=new Date(Date.parse(period.to)+7*86400000).toISOString().slice(0,10);
 const documents=new Map();
 for(let offset=0;;offset+=docLimit){
  const result=await call('wb','npdDocuments',{
   beginTime:period.from,endTime:plusWeek<today?plusWeek:today,limit:docLimit,offset
  });
  const page=result?.data?.documents;
  if(!Array.isArray(page))throw Error('WB вернул неизвестный формат списка документов.');
  const previous=documents.size;
  for(const item of page){
   if(typeof item.serviceName==='string'&&Array.isArray(item.extensions)&&typeof item.creationTime==='string'){
    documents.set(item.serviceName,item);
   }
  }
  if(page.length<docLimit)break;
  if(documents.size===previous)throw Error('WB повторил страницу документов.');
 }
 return [...documents.values()].filter(item=>isWbBuyoutNotice(item)||/отч[её]т.*реализац/iu.test(item.category??''));
}

export function isWbBuyoutNotice(item) {
 return item.name==='redeem-notification'||/^уведомление\s+о\s+выкупе(?=$|[\s:№])/iu.test(item.category??'');
}

export async function downloadWbNpdDocument(record,call) {
 const extension=record.extensions.find(value=>value==='zip')??record.extensions[0];
 if(typeof extension!=='string')throw Error('У документа WB нет доступного формата.');
 const {data}=await call('wb','npdDocument',{serviceName:record.serviceName,extension});
 if(typeof data?.document!=='string'||!data.document)throw Error('WB не вернул файл документа.');
 return {bytes:Uint8Array.from(atob(data.document),letter=>letter.charCodeAt(0)),
  extension,name:data.fileName||'Документ WB.'+extension};
}

function documentUrl(file) {
 let url;
 try{url=new URL(file);}catch{return null;}
 return url.protocol==='https:'&&/(^|\.)(ozon|ozone)\.ru$/.test(url.hostname)&&
  !url.username&&!url.password?url.href:null;
}

function pause(ms,signal) {
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
 });
}

export async function selectOzonNpdReport(period,call,{diagnostic}={}) {
 const nextDay=new Date(Date.parse(period.to)+86400000).toISOString().slice(0,10);
 const reports=new Map();
 const query={range:period,rows:[]};
 diagnostic?.push(query);
 try{
  const response=await call('ozon','npdRealizationList',period);
  if(!Array.isArray(response?.reports)){
   query.fields=Object.keys(response??{});
   throw Error('Ozon вернул неизвестный формат списка отчётов.');
  }
  for(const entry of response.reports){
   const number=typeof entry?.number==='string'?entry.number.trim():Number.isSafeInteger(entry?.number)?String(entry.number):'';
   const from=ozonReportDay(entry?.from),to=ozonReportDay(entry?.to);
   const row={entry,number,from,to};
   query.rows.push(row);
   if(!number)row.decision='Пропущен: поле number пустое или имеет неподдерживаемый тип.';
   else if(!from||!to)row.decision=`Пропущен: дата в поле ${!from&&!to?'from и to':!from?'from':'to'} отсутствует или не распознана.`;
   else if(from>to)row.decision='Пропущен: начало периода позже окончания.';
   else{
    const previous=reports.get(number);
    if(previous)previous.decision='Номер повторился. Для выбора использована последняя запись.';
    reports.set(number,row);
   }
  }
 }catch(error){
  query.error=error.message;
  throw error;
 }
 const fullMonth=[...reports.values()].filter(report=>report.from===period.from&&report.to===period.to);
 const candidates=fullMonth.length?fullMonth:[...reports.values()].filter(report=>
  report.from>=period.from&&report.from<=period.to&&(report.to===period.to||report.to===nextDay));
 for(const row of reports.values()){
  if(candidates.includes(row))row.decision=candidates.length>1?
   'Подходит по датам. Найдено несколько подходящих номеров.' : fullMonth.length?
    'Выбран: даты совпадают с выбранным месяцем.' : 'Выбран для проверки периода внутри файла.';
  else if(row.from<period.from||row.from>period.to)row.decision='Пропущен: дата начала за пределами выбранного месяца.';
  else if(row.to!==period.to&&row.to!==nextDay)row.decision=`Пропущен: ожидалась дата окончания ${period.to} или ${nextDay}.`;
  else row.decision='Пропущен: приоритет у отчётов с точными границами месяца.';
 }
 if(candidates.length!==1){
  const reason=candidates.length?'В Seller API найдено несколько подходящих номеров за месяц.':query.rows.length?
   'Seller API вернул список, но в нём нет подходящего отчёта за выбранный месяц.':
   'Seller API не вернул номера отчётов за эти даты.';
  throw Error(`Ozon · ${reason} Закрывающий XLSX из кабинета можно импортировать в «Документах и импорте».`);
 }
 const [{number}]=candidates;
 return {number,verifyPeriod:!fullMonth.length};
}

export async function loadOzonNpdDocument(period,call,{signal,wait=pause}={}) {
 const {number,verifyPeriod}=await selectOzonNpdReport(period,call);
 const {code}=await call('ozon','npdRealizationCreate',{number});
 if(typeof code!=='string'||!code)throw Error('Ozon ещё не сформировал закрывающий отчёт.');
 for(let attempt=0;attempt<24;attempt++){
  if(attempt)await wait(2500,signal);
  const {result}=await call('ozon','npdRealizationInfo',{code});
  if(result?.status==='success'){
   if(result.fileBase64)return {number,fileBase64:result.fileBase64,verifyPeriod};
   const url=documentUrl(result.file);
   if(!url)throw Error('Ozon не вернул ссылку на отчёт.');
   return verifyPeriod?{number,url,verifyPeriod}:{number,url};
  }
  if(!['processing','waiting'].includes(result?.status))throw Error('Ozon не смог подготовить отчёт. Попробуйте импортировать XLSX из кабинета.');
 }
 throw Error('Ozon ещё подготавливает отчёт. Повторите загрузку позже.');
}

function ozonReportDay(value) {
 if(typeof value!=='string')return null;
 const parts=/^(\d{4})-(\d{1,2})-(\d{1,2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/iu.exec(value.trim());
 if(!parts)return null;
 const [,year,month,day,time]=parts;
 const date=`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
 if(!validDay(date))return null;
 if(time&&/(?:Z|[+-]\d{2}:\d{2})$/iu.test(time)){
  const timestamp=new Date(date+time);
  return Number.isFinite(timestamp.getTime())?dayKey(timestamp):null;
 }
 return date;
}

function workbookCell(value) {
 return String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
}

export function parseWbBuyoutSheet(rows) {
 const totals=[];
 let amountColumn=-1;
 for(const row of rows){
  const cells=row.map(workbookCell);
  const column=cells.findIndex(text=>/^(?:сумма выкупа|стоимость товара с ндс)(?:$|\s*,?\s*(?:руб|₽))/u.test(text));
  if(column>=0)amountColumn=column;
  if(amountColumn>=0&&cells.slice(0,amountColumn).some(text=>/^итого\s*:?$/u.test(text))){
   const amount=npdCents(row[amountColumn]);
   if(amount!==null&&amount>=0)totals.push(amount);
  }
 }
 if(totals.length!==1)throw Error('Не удалось однозначно прочитать «Итого» в столбце суммы выкупа.');
 return totals[0];
}

export async function readWbBuyoutNotice({bytes,extension},readWorkbook) {
 const maxSize=30*1024*1024;
 if(bytes.length>maxSize)throw Error('Файл уведомления WB больше 30 МБ.');
 let workbook=bytes;
 if(extension==='zip'){
  const {unzipSync}=await import('./ozon-report-zip.js?v=0.2.422');
  let size=0;
  const files=unzipSync(bytes,{filter:file=>{
   if(!/\.xlsx$/iu.test(file.name))return false;
   size+=file.originalSize;
   if(size>maxSize)throw Error('Распакованный файл уведомления WB больше 30 МБ.');
   return true;
  }});
  const workbooks=Object.values(files);
  if(workbooks.length!==1)throw Error('В архиве уведомления WB должен быть один XLSX.');
  [workbook]=workbooks;
 }else if(extension!=='xlsx')throw Error('Для уведомления WB нужен XLSX или ZIP с XLSX.');
 const rows=await readWorkbook(new Blob([workbook]));
 const heading=workbookCell(rows.slice(0,12).flat().join(' '));
 const number=/уведомление\s+о\s+выкупе(?:\s+товар(?:а|ов))?(?:\s+от\s+\d{1,2}\.\d{1,2}\.\d{4})?\s*(?:№|номер|n)\s*(\d+)/iu.exec(heading)?.[1];
 return {amount:parseWbBuyoutSheet(rows),number};
}

export async function readWbBuyoutPayments(file,{from,to},payerInn) {
 if(file.size>10*1024*1024)throw Error('Выписка больше 10 МБ. Выгрузите её за выбранный месяц.');
 const bytes=await file.arrayBuffer();
 let text;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{
  const dosHeader=new TextDecoder('ibm866').decode(bytes.slice(0,512));
  const encoding=/^Кодировка=DOS\s*$/mu.test(dosHeader)?'ibm866':'windows-1251';
  text=new TextDecoder(encoding).decode(bytes);
 }
 const lines=text.trim().split(/\r\n|\n|\r/u);
 if(lines[0]!=='1CClientBankExchange'||lines.at(-1)!=='КонецФайла'){
  throw Error('Выберите банковскую выписку в формате 1С (.txt).');
 }
 const payments=[];
 let document=null;
 for(const line of lines){
  if(line.startsWith('СекцияДокумент=')){
   if(document)throw Error('В выписке не закончена запись о платеже.');
   document=new Map();
  }else if(line==='КонецДокумента'&&document){
   const date=reportDate(document.get('ДатаПоступило')??'');
   const amount=npdCents(document.get('Сумма'));
   const purpose=workbookCell(document.get('НазначениеПлатежа')??Array.from({length:6},(_,index)=>
    document.get(`НазначениеПлатежа${index+1}`)??'').join(' '));
   if(document.get('ПлательщикИНН')===payerInn&&date&&date>=from&&date<=to&&amount>0&&/(?:^|[^\p{L}])выкуп\p{L}*/u.test(purpose)){
    const numbers=[...purpose.matchAll(/уведомлен\p{L}*\s+(?:о\s+выкупе(?:\s+товар(?:а|ов))?\s+)?(?:№|n(?:o|°)?\.?)\s*(\d+)/giu)].map(match=>match[1]);
    payments.push({date,amount,numbers});
   }
   document=null;
  }else if(document){
   const separator=line.indexOf('=');
   if(separator>0)document.set(line.slice(0,separator),line.slice(separator+1).trim());
  }
 }
 if(document)throw Error('В выписке не закончена запись о платеже.');
 return payments;
}

export function matchWbBuyoutPaymentDates(receipts,payments) {
 const counts=new Map();
 for(const {amount} of receipts)counts.set(amount,(counts.get(amount)??0)+1);
 const candidates=receipts.map(({amount,number})=>payments.filter(payment=>
  payment.amount===amount&&(payment.numbers.length?
   payment.numbers.length===1&&payment.numbers[0]===number:counts.get(amount)===1)));
 return candidates.map(matches=>matches.length===1&&candidates.filter(set=>set.includes(matches[0])).length===1?
  matches[0].date:null);
}

function workbookAmount(value) {
 if(value==null||/^(?:[-–—])?$/.test(String(value).trim()))return 0;
 const cents=npdCents(value);
 if(cents===null)throw Error('В отчёте Ozon есть сумма, которую не удалось прочитать.');
 return cents;
}

function ozonRealizationTotals(rows,salesColumn,returnsColumn) {
 if(!rows.length)throw Error('В отчёте Ozon не найдены строки товаров. Сверьте сумму в закрывающем документе.');
 let sales=0,returns=0;
 for(const row of rows){
  sales+=workbookAmount(row[salesColumn]);
  returns+=workbookAmount(row[returnsColumn]);
 }
 if(!Number.isSafeInteger(sales)||!Number.isSafeInteger(returns)||!Number.isSafeInteger(sales-Math.abs(returns))){
  throw Error('Итоговая сумма в отчёте Ozon выходит за допустимые пределы.');
 }
 returns=Math.abs(returns);
 return {amount:sales-returns,sales,returns};
}

export async function readOzonNpdCsv(file,{periodVerified}) {
 const prefix=await file.slice(0,512).text();
 if(!/^(?:"row_number"|row_number),/u.test(prefix))return null;
 if(!periodVerified)throw Error('По списку Seller API не удалось подтвердить месяц отчёта CSV. Импортируйте закрывающий XLSX из кабинета.');
 const source=await file.text();
 const cell=/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n?|\n|$)/y;
 const rows=[];
 let row=[];
 for(let offset=0;offset<source.length||row.length;){
  cell.lastIndex=offset;
  const field=cell.exec(source);
  if(!field)throw Error('Не удалось прочитать поля отчёта CSV Ozon.');
  row.push(field[1]===undefined?field[2]:field[1].replaceAll('""','"'));
  offset=cell.lastIndex;
  if(field[3]===',')continue;
  if(row.length>1||row[0]!=='')rows.push(row);
  row=[];
 }
 const [columns,...data]=rows;
 // Match the merchandise amounts in XLSX. The *_total columns are Ozon's net settlements.
 const skuColumn=columns.indexOf('item_sku');
 const salesColumn=columns.indexOf('delivery_commission_amount');
 const returnsColumn=columns.indexOf('return_commission_amount');
 if([skuColumn,salesColumn,returnsColumn].some(column=>column<0)||new Set(columns).size!==columns.length){
  throw Error('В CSV Ozon не найдены однозначные колонки SKU, суммы реализации и суммы возврата.');
 }
 if(data.some(row=>row.length!==columns.length||!/^\d+$/u.test(row[skuColumn])||
  npdCents(row[salesColumn])===null||npdCents(row[returnsColumn])===null)){
  throw Error('В отчёте CSV Ozon есть неполная или некорректная строка товара.');
 }
 return ozonRealizationTotals(data,salesColumn,returnsColumn);
}

function reportDate(date) {
 return ozonReportDay(date.includes('.')?date.split('.').reverse().join('-'):date);
}

const monthNames=[/январ[ья]/u,/феврал[ья]/u,/март[а]?/u,/апрел[ья]/u,/ма[йя]/u,/июн[ья]/u,/июл[ья]/u,
 /август[а]?/u,/сентябр[ья]/u,/октябр[ья]/u,/ноябр[ья]/u,/декабр[ья]/u];

function ozonWorkbookPeriod(rows) {
 const text=rows.flat().filter(value=>typeof value==='string').join(' ');
 const dates=text.match(/(?:с\s+)?(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{1,2}-\d{1,2})\s*(?:по|[–—])\s*(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{1,2}-\d{1,2})/iu);
 if(dates)return {from:reportDate(dates[1]),to:reportDate(dates[2])};
 const month=workbookCell(text).match(/реализац[а-я]+\s+(?:товар[а-я]*\s+)?за\s+([а-я]+)\s+(\d{4})/u);
 if(!month)return null;
 const index=monthNames.findIndex(name=>name.test(month[1]));
 return index<0?null:npdMonth(`${month[2]}-${String(index+1).padStart(2,'0')}`);
}

export function parseOzonNpdSheet(rows,period,{periodVerified=false}={}) {
 const header=rows.findIndex(row=>{
  const cells=row.map(workbookCell);
  return cells.some(text=>/^реализовано на сумму/.test(text))&&cells.some(text=>/^возвращено на сумму/.test(text));
 });
 if(header<0)throw Error('В XLSX нет колонок «Реализовано на сумму» и «Возвращено на сумму». Нужен закрывающий отчёт о реализации Ozon.');
 const dates=ozonWorkbookPeriod(rows.slice(0,header));
 if(dates&&(dates.from!==period.from||dates.to!==period.to)){
  throw Error('Даты в XLSX не совпадают с выбранным месяцем.');
 }
 if(!dates&&!periodVerified)throw Error('В XLSX не удалось подтвердить даты. Сверьте период и введите суммы из отчёта вручную.');
 const columns=rows[header].map(workbookCell);
 const salesColumn=columns.findIndex(text=>/^реализовано на сумму/.test(text));
 const returnsColumn=columns.findIndex(text=>/^возвращено на сумму/.test(text));
 let skuColumn=-1,numberColumn=-1;
 for(let row=header;row>=Math.max(0,header-2)&&skuColumn<0;row--){
  const labels=rows[row].map(workbookCell);
  skuColumn=labels.findIndex(text=>/^sku(?: ozon| товара)?$/.test(text));
  if(skuColumn>=0)numberColumn=labels.indexOf('№ п/п');
 }
 if(skuColumn<0)throw Error('В отчёте Ozon не найден столбец SKU.');
 const products=rows.slice(header+1).filter(row=>/^\d+$/u.test(String(row[skuColumn]??'').trim())&&
  (numberColumn<0||/^[1-9]\d*$/u.test(String(row[numberColumn]??'').trim())));
 return ozonRealizationTotals(products,salesColumn,returnsColumn);
}
