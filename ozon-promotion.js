import {dateRange,dayKey,validDay} from './ozon-analytics.js?v=0.2.392';

const dayMs=86400000;
export const shiftDay=(day,days)=>new Date(Date.parse(day)+days*dayMs).toISOString().slice(0,10);
const skuId=value=>(typeof value!=='number'||Number.isSafeInteger(value))&&/^\d{1,20}$/.test(String(value??'').trim())?String(value).trim():'';
const noteTime=value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const promotionNoteLimit=1200;
export const queryTextLimit=200000;
export const sellerQueriesPerSku=15;

export function readQueryPhrases(text){
 if(text.length>queryTextLimit)throw Error('Список фраз слишком длинный.');
 const phrases=new Map();
 for(const line of text.split(/\r?\n/)){
  const phrase=line.trim();
  const normalized=phrase.toLocaleLowerCase('ru-RU');
  if(phrase&&!phrases.has(normalized))phrases.set(normalized,phrase);
 }
 if(!phrases.size)throw Error('Вставьте хотя бы одну поисковую фразу.');
 return [...phrases.values()];
}

function numberValue(value){
 const text=String(value??'').trim().replace(/[\s\u00a0\u202f₽]/g,'').replace(',','.');
 if(!/^\d+(?:\.\d+)?$/.test(text))return null;
 const result=Number(text);
 return Number.isFinite(result)?result:null;
}

const queryColumns={
 query:/^(?:поисковый )?запрос$/,
 searches:/^(?:сколько )?покупателей искало$/,
 views:/^(?:сколько )?покупателей увидело$/,
 position:/^позиция в поиске$/,
 orders:/^(?:заказано товаров(?: по запросам)?|заказы по запросу)$/,
 sales:/^заказано на сумму(?: по запросам)?$/
};
const queryMetricKeys=['searches','views','position','orders','sales'];
const stripRank=phrase=>phrase.replace(/^\d+\.\s+/,'');
const summaryPhrase=phrase=>/^(?:итого(?: и среднее)?|всего)$/i.test(phrase);
const copiedMetric=cell=>numberValue(String(cell??'').split(/\r?\n|\s*[+−-]\s*\d[\d,.]*\s*%/,1)[0]);

export function readPastedOzonQueries(text){
 if(text.length>queryTextLimit)throw Error('Список запросов слишком длинный.');
 const lines=text.split(/\r?\n/).map(line=>line.split('\t').map(cell=>cell.trim()));
 const headerAt=lines.findIndex(line=>line.some(cell=>queryColumns.query.test(headerKey(cell)))&&
  line.some(cell=>queryMetricKeys.some(key=>queryColumns[key].test(headerKey(cell)))));
 if(headerAt>=0){
  const header=lines[headerAt].map(headerKey);
  const columns=Object.fromEntries(Object.entries(queryColumns).map(([key,pattern])=>[key,headerIndex(header,pattern)]));
  const rows=new Map();
  for(const line of lines.slice(headerAt+1)){
   const query=stripRank(line[columns.query]||'');
   if(!query||summaryPhrase(query)||queryColumns.query.test(headerKey(query)))continue;
   const metrics=Object.fromEntries(queryMetricKeys.map(key=>[key,copiedMetric(line[columns[key]])]));
   rows.set(query.toLocaleLowerCase('ru-RU'),{query,...metrics});
  }
  if(!rows.size)throw Error('В скопированной таблице нет поисковых запросов.');
  return {phrases:[...rows.values()].map(row=>row.query),rows:[...rows.values()]};
 }
 if(lines.some(line=>line.length>1)){
  // A selection without headers still identifies queries. Column order can vary in Ozon Seller.
  const phrases=lines.map(line=>line.map(stripRank).find(cell=>/\p{L}/u.test(cell)&&!summaryPhrase(cell))).filter(Boolean);
  return {phrases:readQueryPhrases(phrases.join('\n'))};
 }
 const phrases=lines.map(([line])=>line).filter(Boolean);
 const numbered=phrases.flatMap((line,index)=>/^\d+\.\s*$/.test(line)?
  [phrases[index+1]]:/^\d+\.\s+\S/.test(line)?[stripRank(line)]:[]);
 return {phrases:readQueryPhrases((numbered.length?numbered:phrases).filter(Boolean).join('\n'))};
}

function analyticsDay(value){
 if(typeof value!=='string')return null;
 const text=value.trim().replace(/^(\d{2})\.(\d{2})\.(\d{4})$/,'$3-$2-$1');
 const match=text.match(/^(\d{4}-\d{2}-\d{2})(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/i);
 const date=match?.[1];
 if(!validDay(date)||date<'2022-01-01')return null;
 if(!match[2])return date;
 return Number.isFinite(Date.parse(text))?dayKey(new Date(text)):null;
}

export async function loadOzonQueries(ids,{from,to},request,{sortBy='BY_SEARCHES'}={}){
 const queries=new Map(),wanted=new Set(ids);
 const period={from:null,to:null};
 const pageSize=100,perSku=sellerQueriesPerSku;
 const maxPages=Math.ceil(ids.length*perSku/pageSize);
 for(let page=0;page<maxPages;page++){
  const result=await request('productQueries',{
   skus:ids, page, page_size:pageSize, limit_by_sku:perSku,
   date_from:from+'T00:00:00.000+03:00',
   ...(to?{date_to:to+'T23:59:59.999+03:00'}:{}),
   sort_by:sortBy,sort_dir:'DESCENDING'
  });
  if(!Array.isArray(result.queries))throw Error('Ozon вернул поисковые запросы в неожиданном формате.');
  const dates=result.analytics_period??result.analyticsPeriod;
  const actualFrom=analyticsDay(dates?.date_from??dates?.dateFrom),actualTo=analyticsDay(dates?.date_to??dates?.dateTo);
  if((actualFrom&&period.from&&actualFrom!==period.from)||(actualTo&&period.to&&actualTo!==period.to)){
   throw Error('Ozon вернул разные периоды на страницах отчёта.');
  }
  period.from??=actualFrom;
  period.to??=actualTo;
  if(period.from&&period.to&&period.from>period.to)throw Error('Ozon вернул некорректные даты отчёта.');
  for(const entry of result.queries){
   const sku=skuId(entry?.sku),query=typeof entry?.query==='string'?entry.query.trim():'';
   if(!wanted.has(sku)||!query)continue;
   const sales=numberValue(entry.gmv),count=numberValue(entry.order_count);
   const orders=Number.isSafeInteger(count)?count:null;
   queries.set(JSON.stringify([sku,query]),{
    sku,query,searches:numberValue(entry.unique_search_users),views:numberValue(entry.unique_view_users),
    position:numberValue(entry.position),orders:orders===0&&sales>0?null:orders,
    sales,currency:['RUB','RUR'].includes(entry.currency)?'₽':String(entry.currency??'')
   });
  }
  if(result.queries.length<pageSize||page+1>=Number(result.page_count))break;
 }
 const rows=[...queries.values()].sort((a,b)=>(b.searches??-1)-(a.searches??-1)||a.query.localeCompare(b.query,'ru'));
 return {period,requestedPeriod:{from,to},ids,rows};
}

export const recentQueryPeriod=today=>({from:shiftDay(today,-7),to:shiftDay(today,-1)});
const subscriptionError=error=>error.status===403&&/premium subscription|подписк[а-яё]*\s+premium/i.test(error.message);

export async function loadRecentOzonQueries(ids,today,request){
 let interval=recentQueryPeriod(today),result;
 try{result=await loadOzonQueries(ids,interval,request);}
 catch(error){
  if(!subscriptionError(error))throw error;
  // Give Ozon the start day and let the API choose its weekly interval.
  interval={from:interval.from};
  try{result=await loadOzonQueries(ids,interval,request);}
  catch(weeklyError){
   if(subscriptionError(weeklyError)||weeklyError.status===400)return null;
   throw weeklyError;
  }
 }
 const unresolved=result.rows.filter(row=>row.orders===null&&row.sales>0);
 if(!unresolved.length)return result;
 // Recheck positive sales in Ozon's report sorted by revenue. Keep the original
 // period, SKU and query together when recovering a count.
 const skus=[...new Set(unresolved.map(row=>row.sku))];
 const bySales=await loadOzonQueries(skus,interval,request,{sortBy:'BY_GMV'}).catch(()=>null);
 if(!bySales||bySales.period.from!==result.period.from||bySales.period.to!==result.period.to)return result;
 const byQuery=new Map(bySales.rows.map(row=>[JSON.stringify([row.sku,row.query]),row]));
 for(const row of unresolved){
  const match=byQuery.get(JSON.stringify([row.sku,row.query]));
  if(match?.orders>0&&match.sales===row.sales&&match.currency===row.currency)row.orders=match.orders;
 }
 return result;
}

const fields={
 views:/^показы(?: |$)/,clicks:/^клики(?: |$)/,cart:/^(?:в корзину|добавления? в корзину)(?: |$)/,
 expense:/^(?:расход(?:ы)?|затраты)(?: |$)/,orders:/^заказы(?: шт)?$/,
 sales:/^(?:продажи|выручка)(?: (?:₽|руб|р|с рекламы))*$/,
 modelOrders:/^заказы модел[ьи](?: шт)?$/,modelSales:/^(?:продажи с заказов модели|выручка с заказов модели|продажи модели)(?: |$)/,
 totalSales:/^(?:заказано на сумму|общие продажи)(?: |$)/
};
const fieldKeys=Object.keys(fields);
const archivedState='CAMPAIGN_STATE_ARCHIVED';

// The campaign list describes the day of the request, even for a historical export.
export function campaignSnapshot(previous,client,campaigns,today){
 const history=new Map(previous?.client===client?previous.campaigns.map(item=>[item.id,item]):[]);
 const listed=new Set(campaigns.map(item=>item.id));
 for(const [id,item] of history)if(!listed.has(id)&&item.state!==archivedState)history.delete(id);
 for(const {id,title,state,createdAt,archivedAt} of campaigns){
  const old=history.get(id);
  if(!state&&old)continue;
  const archived=state===archivedState;
  const outside=typeof state==='string'&&state&&!archived;
  history.set(id,{id,title:title||old?.title||'',state:typeof state==='string'?state:'',
   created:analyticsDay(createdAt)??old?.created??null,
   archived:archived?(analyticsDay(archivedAt)??old?.archived??null):null,
   firstOutsideArchive:old?.firstOutsideArchive??(outside?today:null),
   lastOutsideArchive:outside?today:old?.lastOutsideArchive??null});
 }
 return {client,campaigns:[...history.values()]};
}

export function hiddenArchivedCampaigns(campaigns,rows,{from,to}){
 const activity=new Set();
 for(const row of rows){
  if(row.day>=from&&row.day<=to&&fieldKeys.some(key=>row[key]>0))activity.add(row.campaignId);
 }
 const hidden=new Set();
 for(const {id,state,created,archived,firstOutsideArchive,lastOutsideArchive} of campaigns){
  if(state!==archivedState)continue;
  // An archive day can include hours before archival. Scheduled end dates
  // and generic modification timestamps are not archive dates.
  const outsideArchive=lastOutsideArchive>=from&&(created??firstOutsideArchive)<=to;
  if(created>to||(archived?archived<from:!outsideArchive&&!activity.has(id)))hidden.add(id);
 }
 return hidden;
}
const countFields=new Set(['views','clicks','cart','orders','modelOrders']);
const headerKey=value=>String(value??'').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/[^а-яa-z0-9₽]+/g,' ').trim();
const headerIndex=(headers,pattern)=>headers.findIndex(value=>pattern.test(value));
const datePattern=/\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4}/g;
const skuHeader=/^(?:sku(?: ozon| товара)?|ozon id|артикул ozon)$/;

function dayFromCell(value){
 const text=String(value??'').trim();
 const day=analyticsDay(text);
 if(day)return day;
 const dates=text.match(datePattern)?.map(analyticsDay);
 return dates?.length&&dates[0]&&dates.every(date=>date===dates[0])?dates[0]:null;
}

// Resolve each SKU before aggregation. Total order value is a different
// metric and must never stand in for revenue attributed to the campaign.
function attributedSales(row){
 if(row.attributedSales!==undefined)return row.attributedSales;
 if(row.skus?.length>1)return null; // older grouped reports may contain partial amounts
 const direct=row.sales??(row.orders===0?0:null);
 const variants=row.modelSales??(row.modelOrders>0?null:0);
 return direct==null||variants==null?null:direct+variants;
}
export function adRatio(metrics,field='attributedSales'){
 return metrics?.expense!=null&&metrics[field]>0?metrics.expense/metrics[field]*100:null;
}
export function periodRatio(entries,field='attributedSales'){
 let expense=0,sales=0;
 for(const entry of entries){
  if(!entry)continue;
  if(entry.expense==null||entry[field]==null)return null;
  expense+=entry.expense;
  sales+=entry[field];
 }
 return sales>0?expense/sales*100:null;
}
function sumMetrics(entries,availableOnly=false){
 return Object.fromEntries([...fieldKeys,'attributedSales'].map(key=>{
  const values=entries.map(row=>key==='attributedSales'?attributedSales(row):row[key]).filter(value=>value!=null);
  const strict=['expense','attributedSales','sales','totalSales'].includes(key);
  return [key,values.length&&((availableOnly&&!strict)||values.length===entries.length)?
   values.reduce((sum,value)=>sum+value,0):null];
 }));
}

export function parseOzonPerformanceRows(report,options){
 const headerRow=report.findIndex(row=>{
  const headers=row.map(headerKey);
  return headers.some(key=>skuHeader.test(key))&&
   headers.some(key=>fields.views.test(key)||fields.clicks.test(key))&&headers.some(key=>fields.expense.test(key));
 });
 if(headerRow<0)throw Error('Ozon вернул неизвестный формат статистики «Оплата за клик».');
 const headers=report[headerRow].map(headerKey);
 const columns=Object.fromEntries(fieldKeys.map(key=>[key,headerIndex(headers,fields[key])]));
 columns.sku=headerIndex(headers,skuHeader);
 columns.date=headerIndex(headers,/^(?:дата|день|период|дата статистики|дата отчета|date)$/);
 return collectPerformanceRows(report.slice(headerRow+1),options,(row,key)=>row[columns[key]]);
}

export function parseOzonRecentPerformanceRows(report,options){
 return collectPerformanceRows(report,options,(row,key)=>row?.[key==='cart'?'toCart':key]);
}

// A campaign export has no local SKU filter. Keep each SKU until the optional
// Seller API lookup is available so that changing a campaign's product is safe.
function collectPerformanceRows(report,{ids,campaignId,from,to},read){
 const wanted=ids===null?null:new Set(ids),groups=new Map();
 let productRows=0,matchedRows=0;
 for(const row of report){
  const sku=skuId(read(row,'sku'));
  if(!sku)continue;
  productRows++;
  if(wanted&&!wanted.has(sku))continue;
  matchedRows++;
  const date=read(row,'date');
  const day=date==null&&from===to?from:dayFromCell(date);
  if(!day||day<from||day>to)throw Error('Даты в отчёте Ozon не совпали с запрошенным периодом.');
  const metrics=Object.fromEntries(fieldKeys.map(key=>{
   const value=numberValue(read(row,key));
   return [key,countFields.has(key)&&!Number.isSafeInteger(value)?null:value];
  }));
  if(!Object.values(metrics).some(value=>value!==null))continue;
  const key=wanted?day:day+'/'+sku;
  if(!groups.has(key))groups.set(key,{day,sku,entries:[]});
  groups.get(key).entries.push(metrics);
 }
 const rows=[...groups.values()].map(({day,sku,entries})=>({
  ...(!wanted?{sku}:{}),campaignId,day,...sumMetrics(entries)
 }));
 return {productRows,matchedRows,rows};
}

export function groupCampaignProducts(report,targets){
 const bySku=new Map(),groups=new Map();
 for(const target of targets)for(const sku of target.skus){
  // Duplicate articles in the local catalogue must not multiply ad spend.
  if(!bySku.has(sku))bySku.set(sku,target);
 }
 for(const row of report.rows){
  const {sku,day,campaignId}=row;
  const {id,skus}=bySku.get(sku)??{id:'ozon-sku:'+sku,skus:[sku]};
  if(!groups.has(id))groups.set(id,{skus,days:new Map(),campaignIds:new Set(),count:0});
  const group=groups.get(id),key=campaignId+'/'+day;
  group.campaignIds.add(campaignId);
  group.count++;
  if(!group.days.has(key))group.days.set(key,[]);
  group.days.get(key).push(row);
 }
 const reports=new Map();
 for(const [id,group] of groups){
  const rows=[...group.days.values()].map(entries=>({
   campaignId:entries[0].campaignId,day:entries[0].day,skus:entries.map(row=>row.sku),...sumMetrics(entries,true)
  }));
  reports.set(id,{from:report.from,to:report.to,client:report.client,archived:report.archived,rows,
   campaigns:report.campaigns.filter(c=>group.campaignIds.has(c.id)),
   lookup:{...report.lookup,skus:group.skus,matchedRows:group.count}});
 }
 return reports;
}

export function promotionDays(rows,from,to,campaign=''){
 const grouped=new Map();
 for(const row of rows){
  if(row.day<from||row.day>to||campaign&&row.campaignId!==campaign)continue;
  if(!grouped.has(row.day))grouped.set(row.day,[]);
  grouped.get(row.day).push(row);
 }
 return dateRange(from,to).map(day=>{
  const entries=grouped.get(day);
  return {day,metrics:entries?sumMetrics(entries):null};
 });
}

export function promotionSummaryDays(rows){
 const days=new Map();
 for(const row of rows){
  if(!days.has(row.day))days.set(row.day,new Map());
  const campaigns=days.get(row.day);
  if(!campaigns.has(row.campaignId))campaigns.set(row.campaignId,[]);
  campaigns.get(row.campaignId).push(row);
 }
 return new Map([...days].map(([day,campaigns])=>{
  const groups=[...campaigns.values()];
  return [day,{
   totals:sumMetrics(groups.flat(),true),
   campaigns:new Map([...campaigns].map(([id,entries])=>[id,sumMetrics(entries,true)]))
  }];
 }));
}

export function validateOzonPromotion(state){
 if(state===undefined)return;
 const invalid=()=>{throw Error('Повреждены данные отчёта «Поиск и продвижение Ozon».');};
 if(!state||!Array.isArray(state.products))invalid();
 const history=state.campaignHistory;
 if(history!==undefined&&(!history||typeof history.client!=='string'||!history.client||
  !Array.isArray(history.campaigns)||history.campaigns.some(item=>!item||typeof item.id!=='string'||!skuId(item.id)||
   typeof item.state!=='string'||typeof item.title!=='string'||
   [item.created,item.archived,item.firstOutsideArchive,item.lastOutsideArchive].some(day=>day!==null&&!validDay(day)))))invalid();
 const ids=new Set();
 for(const product of state.products){
  if(!product||typeof product.id!=='string'||!product.id||ids.has(product.id)||
   !Array.isArray(product.notes)||!Array.isArray(product.rows))invalid();
  ids.add(product.id);
  if(product.queryLists!==undefined){
   if(!Array.isArray(product.queryLists))invalid();
   const periods=new Set();
   for(const list of product.queryLists){
    if(!list||!validDay(list.from)||!validDay(list.to)||list.from>list.to||
     !Array.isArray(list.phrases)||!list.phrases.length||list.phrases.some(phrase=>typeof phrase!=='string'||!phrase.trim()||/[\r\n]/.test(phrase))||
     list.phrases.join('\n').length>queryTextLimit)invalid();
    const key=list.from+'/'+list.to;
    if(periods.has(key))invalid();
    periods.add(key);
    if(list.rows!==undefined){
     const phrases=new Set(list.phrases.map(phrase=>phrase.toLocaleLowerCase('ru-RU')));
     const seen=new Set();
     if(!Array.isArray(list.rows)||!list.rows.length)invalid();
     for(const row of list.rows){
      const query=typeof row?.query==='string'?row.query.toLocaleLowerCase('ru-RU'):'';
      if(!phrases.has(query)||seen.has(query)||
       !queryMetricKeys.every(name=>row[name]===null||Number.isFinite(row[name])&&row[name]>=0))invalid();
      seen.add(query);
     }
    }
   }
  }
  const days=new Set();
  for(const note of product.notes){
   if(!note||!validDay(note.day)||days.has(note.day)||typeof note.text!=='string'||!note.text.trim()||
    note.text.length>promotionNoteLimit||!(note.time===''||typeof note.time==='string'&&noteTime(note.time)))invalid();
   days.add(note.day);
  }
  validateRows(product.rows);
  if(product.performance!==undefined){
   const report=product.performance;
   if(!report||!validDay(report.from)||!validDay(report.to)||report.from>report.to||
    typeof report.client!=='string'||!report.client||!Array.isArray(report.rows)||!Array.isArray(report.campaigns)||
    !Number.isSafeInteger(report.archived)||report.archived<0||
    report.campaigns.some(c=>!c||typeof c.id!=='string'||!skuId(c.id)||typeof c.title!=='string'))invalid();
   if(report.lookup!==undefined){
    const lookup=report.lookup;
    if(!lookup||!Array.isArray(lookup.skus)||!lookup.skus.length||lookup.skus.some(sku=>typeof sku!=='string'||!skuId(sku))||
     ['listed','clickCampaigns','requested','productRows','matchedRows'].some(key=>!Number.isSafeInteger(lookup[key])||lookup[key]<0))invalid();
    if(lookup.unavailable!==undefined&&(!Array.isArray(lookup.unavailable)||
     lookup.unavailable.some(id=>typeof id!=='string'||!skuId(id))))invalid();
   }
   validateRows(report.rows,report);
  }
 }
 function validateRows(rows,period){
  const campaignDays=new Set();
  for(const row of rows){
   if(!row||row.attributedSales!=null&&(!Number.isFinite(row.attributedSales)||row.attributedSales<0)||
      typeof row.campaignId!=='string'||!skuId(row.campaignId)||!validDay(row.day)||
    (period&&(row.day<period.from||row.day>period.to))||
    !fieldKeys.every(key=>row[key]===null||Number.isFinite(row[key])&&row[key]>=0))invalid();
   const key=JSON.stringify([row.campaignId,row.day]);
   if(campaignDays.has(key))invalid();
   campaignDays.add(key);
  }
 }
}
