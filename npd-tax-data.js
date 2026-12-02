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

export async function loadWbNpdSales(period,call,frequency='daily') {
 const weekly=frequency==='weekly';
 const start=weekly?new Date(Date.parse(period.from)-7*86400000).toISOString().slice(0,10):period.from;
 const reports=new Map();
 for(let offset=0;;offset+=wbLimit){
  const page=await call('wb','npdSalesReports',{dateFrom:start,dateTo:period.to,period:frequency,limit:wbLimit,offset});
  if(!Array.isArray(page))throw Error('WB вернул неизвестный формат списка отчётов.');
  const before=reports.size;
  for(const item of page){
   const from=reportDay(item.dateFrom),to=reportDay(item.dateTo);
   if(!validDay(from)||!validDay(to)||from>to||(!weekly&&(from!==to||from<period.from||to>period.to))){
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

export function reconcileWbNpdSales(daily,weekly,documents) {
 const reports=weekly.filter(report=>report.type===1);
 const byNumber=new Map(reports.map(report=>[report.id,{...report,counted:null}]));
 const remaining=[];
 for(const day of daily.filter(report=>report.type===1)){
  const covering=reports.filter(report=>report.from<=day.from&&day.to<=report.to);
  if(covering.length!==1){remaining.push(day);continue;}
  const report=byNumber.get(covering[0].id);
  report.counted=(report.counted??0)+day.amount;
 }
 const matches=new Map();
 const candidates=new Map();
 for(const item of documents){
  if(isWbBuyoutNotice(item))continue;
  const number=String(item.serviceName).match(/(?:^|[-_])(\d+)$/u)?.[1];
  if(byNumber.has(number)){
   if(!candidates.has(number))candidates.set(number,[]);
   candidates.get(number).push(item.serviceName);
  }
 }
 for(const [number,ids] of candidates)if(ids.length===1)matches.set(ids[0],byNumber.get(number));
 const matchedNumbers=new Set([...matches.values()].map(report=>report.id));
 return {matches,unmatched:[...byNumber.values()].filter(report=>!matchedNumbers.has(report.id)),remaining};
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

export async function loadWbNpdWeeklySales(period,call,{signal,wait=pause}={}) {
 try{return (await loadWbNpdSales(period,call,'weekly')).reports;}
 catch(error){
  if(error.status!==429)throw error;
  await wait(error.retryAfterMs??60000,signal);
  return (await loadWbNpdSales(period,call,'weekly')).reports;
 }
}

export async function loadOzonNpdDocument(period,call,{signal,wait=pause}={}) {
 const {reports}=await call('ozon','npdRealizationList',period);
 if(!Array.isArray(reports))throw Error('Ozon вернул неизвестный формат списка отчётов.');
 const matching=new Set(reports.filter(report=>reportDay(report.from)===period.from&&reportDay(report.to)===period.to)
  .map(report=>report.number).filter(number=>typeof number==='string'&&number.trim()));
 if(matching.size!==1)throw Error(matching.size?
  'За месяц найдено несколько отчётов. Выберите закрывающий XLSX в кабинете Ozon и импортируйте его.':
  'Закрывающий отчёт Ozon за весь месяц пока не найден.');
 const [number]=matching;
 const {code}=await call('ozon','npdRealizationCreate',{number});
 if(typeof code!=='string'||!code)throw Error('Ozon ещё не сформировал закрывающий отчёт.');
 for(let attempt=0;attempt<24;attempt++){
  if(attempt)await wait(2500,signal);
  const {result}=await call('ozon','npdRealizationInfo',{code});
  if(result?.status==='success'){
   const url=documentUrl(result.file);
   if(!url)throw Error('Ozon не вернул ссылку на отчёт.');
   return {number,url};
  }
  if(!['processing','waiting'].includes(result?.status))throw Error('Ozon не смог подготовить отчёт. Попробуйте импортировать XLSX из кабинета.');
 }
 throw Error('Ozon ещё подготавливает отчёт. Повторите загрузку позже.');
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
 if(extension==='xlsx')return parseWbBuyoutSheet(await readWorkbook(new Blob([bytes])));
 if(extension!=='zip')throw Error('Для уведомления WB нужен XLSX или ZIP с XLSX.');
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
 return parseWbBuyoutSheet(await readWorkbook(new Blob(workbooks)));
}

function workbookAmount(value) {
 if(value==null||/^(?:[-–—])?$/.test(String(value).trim()))return 0;
 const cents=npdCents(value);
 if(cents===null)throw Error('В отчёте Ozon есть сумма, которую не удалось прочитать.');
 return cents;
}

function reportDate(date) {
 return date.includes('.')?date.split('.').reverse().join('-'):date;
}

export function parseOzonNpdSheet(rows,period,{periodVerified=false}={}) {
 const header=rows.findIndex(row=>{
  const cells=row.map(workbookCell);
  return cells.some(text=>/^реализовано на сумму/.test(text))&&cells.some(text=>/^возвращено на сумму/.test(text));
 });
 if(header<0)throw Error('В XLSX нет колонок «Реализовано на сумму» и «Возвращено на сумму». Нужен закрывающий отчёт о реализации Ozon.');
 const dates=rows.slice(0,header).flat().filter(value=>typeof value==='string').join(' ')
  .match(/с\s+(\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})\s+по\s+(\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})/iu);
 if(dates&&(reportDate(dates[1])!==period.from||reportDate(dates[2])!==period.to)){
  throw Error('Даты в XLSX не совпадают с выбранным месяцем.');
 }
 if(!dates&&!periodVerified)throw Error('В XLSX не удалось подтвердить даты. Сверьте период и введите суммы из отчёта вручную.');
 const columns=rows[header].map(workbookCell);
 const salesColumn=columns.findIndex(text=>/^реализовано на сумму/.test(text));
 const returnsColumn=columns.findIndex(text=>/^возвращено на сумму/.test(text));
 let skuColumn=-1;
 for(let row=header;row>=Math.max(0,header-2)&&skuColumn<0;row--){
  skuColumn=rows[row].map(workbookCell).findIndex(text=>/^sku(?: ozon| товара)?$/.test(text));
 }
 if(skuColumn<0)throw Error('В отчёте Ozon не найден столбец SKU.');
 let sales=0,returns=0,count=0;
 for(const row of rows.slice(header+1)){
  if(!/^\d+$/.test(String(row[skuColumn]??'').trim()))continue;
  sales+=workbookAmount(row[salesColumn]);
  returns+=workbookAmount(row[returnsColumn]);
  count++;
 }
 if(!count)throw Error('В отчёте Ozon не найдены строки товаров. Сверьте сумму в закрывающем документе.');
 returns=Math.abs(returns);
 return {amount:sales-returns,sales,returns};
}
