// One refresh uses one immutable server snapshot. Neither the scope nor the
// credentials are stored in the user's database, and a manual bypass is local
// to this one action (never shared with another screen or a widget).
import {readPrepared,desktopFirst} from './relay.js?v=0.2.587';
import {readLive} from './live-sync.js?v=0.2.587';
import {dayKey,validDay} from './ozon-analytics.js?v=0.2.542';

const scopes=new WeakMap();
export function orderScope(credentials,{direct=false,read=readLive}={}){
 const keys={...credentials};
 scopes.set(keys,{read,direct,used:new Set()});
 return keys;
}
function inWeek(from){
 const today=dayKey(new Date());
 return validDay(from)&&from<=today&&Date.parse(today)-Date.parse(from)<=6*86400000;
}
function stamp(value){
 return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(value)?value:value+'+03:00');
}
function failure(snapshot,name){
 return snapshot.errors?.[name]||snapshot.errors?.[name.startsWith('wb')?'wb':'ozon'];
}
const stale=at=>!Number.isFinite(at)||Date.now()-at>27*60000;
export function liveStatus(snapshot,partNames=Object.keys(snapshot?.parts||{})){
 if(!snapshot)return '';
 const times=partNames.map(name=>snapshot.parts?.[name]?.at).filter(Number.isFinite);
 const at=times.length?Math.min(...times):snapshot.at;
 const time=Number.isFinite(at)?new Date(at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
 const limited=partNames.some(name=>Number(failure(snapshot,name))===429);
 const failed=partNames.some(name=>failure(snapshot,name));
 return ['Сервер Mac',time&&'данные на '+time+' МСК',limited?'лимит запросов':failed?'часть источников недоступна':'',
  snapshot.offline?'нет связи, показана сохранённая копия':stale(at)?'данные устарели':''].filter(Boolean).join(' · ');
}
// Only a validated desktop report can add a timestamp to this refresh.
export function recordCopyTime(keys,name,at){
 const scope=scopes.get(keys);
 if(!scope||!Number.isSafeInteger(at))return;
 const times=scope.copyTimes??=new Map();
 times.set(name,Math.min(times.get(name)??at,at));
}
export function liveEvidence(keys,names){
 const scope=scopes.get(keys);
 if(scope?.copyTimes){
  const times=[...scope.copyTimes].filter(([name])=>!names||names.includes(name)).map(([,at])=>at);
  if(times.length){
   const at=Math.min(...times);
   return {at,notice:'Копия Firebase · '+new Date(at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК',bypass:false};
  }
 }
 const used=[...(scope?.used||[])].filter(name=>!names||names.includes(name));
 const snapshot=scope?.snapshot;
 if(!used.length)return {notice:'',bypass:!!scope?.failed};
 const at=Math.min(...used.map(name=>snapshot.parts[name].at));
 return {at,notice:liveStatus(snapshot,used),
  bypass:!!(scope.failed||snapshot.offline||stale(at)||used.some(name=>failure(snapshot,name)))};
}
export async function serverAvailable(keys){
 const scope=scopes.get(keys);
 if(!scope||scope.direct)return false;
 try{return !!await(scope.pending??=scope.read(keys));}
 catch{scope.failed=true;return true;} // Linked but unreachable. Keep direct access opt-in.
}
async function livePart(keys,name,from,to){
 if(!keys||!inWeek(from))return null;
 const scope=scopes.get(keys);
 if(scope?.direct)return null;
 try{
  const snapshot=scope?await(scope.pending??=scope.read(keys)):await readLive(keys);
  if(!snapshot)return null;
  const part=snapshot.parts?.[name];
  if(snapshot.version!==1||!part||!Array.isArray(part.rows)||!Number.isFinite(part.at)||
    !validDay(part.from)||!validDay(part.to)||part.from>from||part.to<to)
   throw Error('Нет полного периода на сервере Mac. '+liveStatus(snapshot,[name]));
  if(scope){scope.snapshot=snapshot;scope.used.add(name);}
  return part;
 }catch(error){
  if(scope)scope.failed=true;
  throw error;
 }
}

export async function readLiveOzonDay(keys,date){
 if(desktopFirst())return await readPrepared({kind:'market',market:'ozon',op:'accrualDay',body:{date,last_id:''}},keys,{summarize:true})??null;
 const part=await livePart(keys,'ozonDays',date,date);
 if(!part)return null;
 const day=part.rows.find(item=>item.date===date);
 if(!day)throw Error('На сервере Mac нет данных Ozon за этот день.');
 return Object.defineProperty(structuredClone(day),'liveAt',{value:part.at});
}
export async function readLivePostings(keys,source,period){
 const part=await livePart(keys,source,dayKey(new Date(period.start)),dayKey(new Date(period.end)));
 if(!part)return null;
 if(part.rows.some(row=>row.source!==source))throw Error('Неверная схема заказов на сервере Mac.');
 return structuredClone(part.rows);
}

export function applyLivePhotos(keys,source,rows){
 const cached=scopes.get(keys)?.snapshot?.parts?.[source];
 if(!cached)return;
 const urls=new Map(cached.rows.filter(r=>r.imageUrl).map(r=>[r.id,r.imageUrl]));
 for(const row of rows)if(!row.imageUrl&&urls.has(row.id))row.imageUrl=urls.get(row.id);
}
export async function readLiveWB(operation,keys,body){
 if(operation==='wbReportOrders'||operation==='wbReportSales'){
  const date=String(body.dateFrom||'').slice(0,10),byDay=Number(body.flag)===1;
  const part=await livePart(keys,operation,date,byDay?date:dayKey(new Date()));
  if(!part)return null;
  const start=stamp(body.dateFrom.length===10?date+'T00:00:00':body.dateFrom);
  const rows=part.rows.filter(row=>{
   const time=stamp(byDay?row.date:row.lastChangeDate||row.date);
   if(!Number.isFinite(time))throw Error('Не удалось определить дату записи WB на сервере Mac.');
   return byDay?dayKey(new Date(time))===date:time>=start;
  });
  return Object.defineProperty(structuredClone(rows),'liveAt',{value:part.at});
 }
 if(operation==='wbOrders'&&Number.isFinite(body.dateFrom)&&Number.isFinite(body.dateTo)&&!body.next){
  const from=body.dateFrom*1000,end=body.dateTo*1000+999;
  const part=await livePart(keys,operation,dayKey(new Date(from)),dayKey(new Date(end)));
  if(!part)return null;
  const orders=part.rows.filter(row=>{
   const time=stamp(row.createdAt);
   if(!Number.isFinite(time))throw Error('Не удалось определить дату заказа WB на сервере Mac.');
   return time>=from&&time<=end;
  });
  return {orders:structuredClone(orders),next:0};
 }
 if(operation==='wbStatuses'&&Array.isArray(body.orders)){
  const scope=scopes.get(keys);
  if(scope&&!scope.used.has('wbOrders'))return null;
  const today=dayKey(new Date());
  const part=await livePart(keys,operation,today,today);
  if(!part)return null;
  const ids=new Set(body.orders.map(String));
  return {orders:structuredClone(part.rows.filter(row=>ids.has(String(row.id))))};
 }
 return null;
}

// Refresh states for previously known postings within the server's window.
// Older history stays intact until a deliberate direct refresh.
export function livePostingStates(keys,source){
 const scope=scopes.get(keys);
 if(!scope?.used.has(source))return null;
 const states=new Map();
 for(const {orderId,status,substatus,rawStatus,shipmentAt} of scope.snapshot.parts[source].rows){
  states.set(orderId,{status,substatus,rawStatus,...(shipmentAt?{shipmentAt}:{})});
 }
 return {states};
}
