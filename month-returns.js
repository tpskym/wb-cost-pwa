import {orderRequest} from './marketplace-orders.js?v=0.2.596';
import {dayKey,validDay} from './ozon-analytics.js?v=0.2.542';

function payment(value){
 const text=String(value??'').trim();
 if(!/^-?\d+(?:\.\d+)?$/.test(text))return null;
 const paid=Math.round(Math.abs(Number(text))*100);
 return Number.isSafeInteger(paid)&&paid>0?paid:null;
}

// One WB saleID is one item. The refund affects cost and tax on the return
// date. Its cash component is already in the WB financial report.
export function matchReturns(rows,dates){
 if(!Array.isArray(rows)||rows.length>=80000)throw Error('Неполный отчёт выкупов WB.');
 const selected=new Set(dates),seen=new Map(),sales=new Map(),refunds=[];
 for(const row of rows){
  const id=String(row?.saleID??'').trim();
  if(!/^[SR].+/.test(id))throw Error('Не удалось определить тип операции WB.');
  const date=String(row.date??'');
  const time=Date.parse(date+(/(?:Z|[+-]\d\d:\d\d)$/i.test(date)?'':'+03:00'));
  if(!validDay(date.slice(0,10))||!Number.isFinite(time))throw Error('Не удалось определить дату операции WB.');
  const day=new Date(time+10800000).toISOString().slice(0,10);
  const article=String(row.supplierArticle??'').trim(),paid=payment(row.finishedPrice);
  const srid=String(row.srid??'').trim();
  const key=JSON.stringify([srid,article,paid]);
  if(seen.has(id)){
   const old=seen.get(id);
   if(old.key!==key||old.time!==time)throw Error('У WB расходятся данные по одной операции.');
   continue;
  }
  seen.set(id,{key,time});
  if(id.startsWith('R'))refunds.push({day,article,paid,key,time});
  else if(srid&&article&&paid!=null&&Number(row.finishedPrice)>0){
   if(!sales.has(key))sales.set(key,[]);
   sales.get(key).push(time);
  }
 }
 const result=[];
 for(const {day,article,paid,key,time} of refunds.sort((a,b)=>a.time-b.time)){
  const list=sales.get(key);
  const i=list?.findIndex(t=>t<=time)??-1;
  if(i>=0)list.splice(i,1);
  if(selected.has(day))result.push({day,article,quantity:1,paid,matched:i>=0});
 }
 return result;
}

export async function readReturns(keys,dates,signal,request=orderRequest){
 signal?.throwIfAborted();
 if(!keys?.wbToken)throw Error('Для проверки возвратов нужен доступ к WB.');
 const token=keys.wbToken,days=[...new Set(dates)].sort();
 if(!days.length||!days.every(validDay))throw Error('Проверьте даты возвратов WB.');
 const fetcher=(url,init)=>fetch(url,{...init,signal:AbortSignal.any([signal,init.signal].filter(Boolean))});
 const rows=await request('wbReportSales',keys,{dateFrom:days[0]+'T00:00:00.000',flag:0},fetcher,{dates:days,signal});
 signal?.throwIfAborted();
 if(keys.wbToken!==token)throw Error('Кабинет WB изменился.');
 if(!rows?.liveAt&&Date.parse(days[0])<Date.parse(dayKey(new Date()))-89*86400000)
  throw Error('Для проверки старых возвратов WB нужна архивная копия на сервере Mac.');
 return matchReturns(rows,days);
}
