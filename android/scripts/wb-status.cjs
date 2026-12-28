// Mobile only. An order may remain open long after it leaves the live week.
// Ask only for its own month, through the same verified GET/cache as other reports.
module.exports=(name,s,change)=>{
  if(name==='relay.js'){
    s=change(s,' observe?.(entry.at)',` if(name.startsWith('orders-wbOrders-')&&entry.data&&Array.isArray(entry.data?.rows)){
  wbArchiveTimes.set(entry.data,entry.at)
  for(const item of entry.data.rows){
   if(!item?.order?.id)continue
   const status=item.state
   if(String(item.order.id)!==String(status?.id)||typeof status?.wbStatus!=='string'||!status.wbStatus.trim()||
      typeof status?.supplierStatus!=='string'||!status.supplierStatus.trim()){
    // The exact month was read. An unknown state keeps the local status and
    // prevents a second request scanning unrelated monthly reports.
    item.state={id:item.order.id}
   }else status.wbStatusAt=entry.at
  }
 }
$&`)
    s+=`
const wbArchiveTimes=new WeakMap()
export async function wbStatusMonth(month,account,signal){
 if(!mobile||!/^\\d{4}-\\d{2}$/.test(month)||account!==await identity())throw missing()
 signal.throwIfAborted()
 const doc=await getReport(account,'orders-wbOrders-'+month)
 signal.throwIfAborted()
 const at=wbArchiveTimes.get(doc)
 if(account!==await identity()||!Array.isArray(doc?.rows)||!at||Date.now()-at>30*3600000)throw missing()
 return {doc,at}
}
`
  }
  if(name==='prepared-orders.js'){
    s=change(s,'if(wb)return {orders:selected.map(r=>r.order),next:0}', 'if(wb)return {orders:selected.map(r=>r.order),preparedStates:selected.map(r=>r.state).filter(Boolean),next:0}')
  }
  if(name==='marketplace-orders.js'){
    s=change(s,"return {status:status||'Статус не получен'", "return {...(state?.wbStatusAt?{wbStatusAt:state.wbStatusAt}:{}),status:status||'Статус не получен'")
    s=change(s,'import {relayEnabled,relayRead,','import {wbStatusMonth,relayEnabled,relayRead,')
    // A row's server timestamp belongs to that status, not to the unrelated
    // order that happened to be the newest in a later refresh.
    s=change(s,' if(period.credentials)applyLivePhotos(period.credentials,source,rows);',`$&
 if(source==='wb-fbs'&&period.credentials&&relayEnabled()){
  const at=liveEvidence(period.credentials,['wbStatuses','wb-fbs']).at;
  if(at)for(const row of rows)if(row.rawStatus!=='unknown'&&orderTimestamp(row.orderedAt)>=weekStart)row.wbStatusAt=at;
 }`)
    s=change(s,"   if(row.rawStatus==='unknown'){",`   if(row.rawStatus==='unknown'||old.wbStatusAt>(row.wbStatusAt??0)){
    if(old.wbStatusAt)row.wbStatusAt=old.wbStatusAt;`)
    s=change(s,'async function refreshOpenWBOrders(saved,received,earliest,request,progress,signal){',
      'async function refreshOpenWBOrders(saved,received,earliest,request,progress,signal,credentials,account){')
    s=change(s,'review=await refreshOpenWBOrders(savedRows,rows,earliest,request,reviewProgress,signal);',
      'review=await refreshOpenWBOrders(savedRows,rows,earliest,request,reviewProgress,signal,credentials,wbAccount);')
    s=change(s,'const clickedAt=now(),to=dayKey(clickedAt),firstFrom=',`const wbAccount=globalThis.Android?.liveKey?.();
  $&`)
    s=change(s," if(pending.length)progress('Сверяем статусы сохранённых заказов WB · FBS…');",`$&
 if(pending.length&&relayEnabled()){
  const check=()=>{
   signal.throwIfAborted();
   if(!account||globalThis.Android?.liveKey?.()!==account)throw Error('Кабинет изменился. Обновите заказы ещё раз.');
  };
  check();
  // Never widen a missing status into a scan of all orders or a direct seller call.
  let live;
  try{live=await readLiveWB('wbStatuses',credentials,{orders:pending})}catch{}
  check();
  const liveAt=liveEvidence(credentials,['wbStatuses']).at;
  const wanted=new Set(pending.map(String));
  const open=new Map(saved.filter(row=>wanted.has(row.orderId)).map(row=>[row.orderId,row]));
  for(const entry of live?.orders??[]){
   const state=wbFbsOrderState(entry),id=String(entry.id);
   if(wanted.has(id)&&liveAt>=(open.get(id).wbStatusAt||0)&&state.rawStatus!=='unknown'){
    states.set(id,{...state,wbStatusAt:liveAt});wanted.delete(id)
   }
  }
  const months=new Map();
  for(const row of open.values()){
   if(!wanted.has(row.orderId))continue;
   const t=orderTimestamp(row.orderedAt);
   if(!Number.isFinite(t)||t>Date.now()+300000)continue;
   const date=dayKey(new Date(t)),month=date.slice(0,7);
   if(!months.has(month))months.set(month,new Map());
   months.get(month).set(row.orderId,{row,date});
  }
  let unavailable=false;
  await Promise.all([...months].map(async([month,rows])=>{
   try{
    const {doc,at}=await wbStatusMonth(month,account,signal);
    if(!validDay(doc.from)||!validDay(doc.to))throw Error();
    for(const entry of doc.rows){
     const id=String(entry?.order?.id),match=rows.get(id),state=entry?.state;
     if(!match||String(state?.id)!==id||typeof state.supplierStatus!=='string'||!state.supplierStatus.trim()||
        typeof state.wbStatus!=='string'||!state.wbStatus.trim())continue;
     const {row,date}=match;
     const created=orderTimestamp(entry.order.createdAt);
     if(!Number.isFinite(created)||created>at||dayKey(new Date(created))!==date||
        date<doc.from||date>doc.to||at<(row.wbStatusAt||0))continue;
     const next=wbFbsOrderState(state);
     if(next.rawStatus==='unknown')continue;
     states.set(id,{...next,wbStatusAt:at});
    }
   }catch{unavailable=true}
  }));
  check();
  return {states,failed:pending.length-states.size,archive:true,unavailable};
 }`)
    s=change(s,'const reviewNote=review?.failed?',`const reviewNote=review?.archive&&review.failed?
       ' · '+(review.unavailable?'архив недоступен':'нет статуса в архиве')+' · заказов '+review.failed:
       review?.failed?`)
  }
  return s
}
