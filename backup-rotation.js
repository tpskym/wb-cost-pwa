import {sha256} from './backup-sha256.js?v=0.2.581';

const day=86400000;
function calendar(value){
 const local=new Date(Date.parse(value)+3*3600000);
 if(!Number.isFinite(+local))throw Error('Не удалось определить дату копии. История сохранена.');
 const date=Math.floor(+local/day);
 return {date,monday:date-(local.getUTCDay()+6)%7,month:local.getUTCFullYear()*12+local.getUTCMonth()};
}

// One newest snapshot per completed Moscow period. A snapshot can cover several periods.
export function retainedHistory(latest,history,now){
 const today=calendar(now),buckets=new Set(),seen=new Set(),keep=new Set();
 const records=[latest,...history].map(item=>({item,...calendar(item.date)}));
 records.sort((a,b)=>Date.parse(b.item.date)-Date.parse(a.item.date));
 for(const {item,date,monday,month} of records){
  if(!item.content||date>today.date)throw Error('Не удалось сверить историю. Проверьте даты архивов.');
  const slots=[];
  if(date<today.date&&date>=today.date-3)slots.push('d'+date);
  if(monday<today.monday&&monday>=today.monday-14)slots.push('w'+monday);
  if(month===today.month-1)slots.push('m'+month);
  if(slots.some(key=>!buckets.has(key))&&item!==latest&&item.content!==latest.content&&!seen.has(item.content)){
   keep.add(item);
   seen.add(item.content);
  }
  slots.forEach(key=>buckets.add(key));
 }
 return keep;
}

export function rotationSummary(latest,history,{unchanged=false,warning=''}={}){
 const when=new Date(latest.date).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'});
 const size=(latest.size/1048576).toLocaleString('ru-RU',{maximumFractionDigits:2});
 const amount=latest.size<10486?latest.size+' Б':size+' МиБ';
 return [(unchanged?'Без изменений. ':'')+'Последняя копия — '+when+' МСК · '+amount+'.',
  warning?'Точное количество копий не подтверждено.':'Сохранено копий — '+(1+history.length)+' из 7.',warning].filter(Boolean).join(' ');
}

async function digest(blob,signal,progress){
 const hash=sha256.create(),chunk=2**21;
 for(let pos=0;pos<blob.size;pos+=chunk){
  signal?.throwIfAborted();
  const bytes=new Uint8Array(await blob.slice(pos,pos+chunk).arrayBuffer());
  hash.update(bytes);
  progress(bytes.length);
 }
 signal?.throwIfAborted();
 return Array.from(hash.digest(),b=>b.toString(16).padStart(2,'0')).join('');
}

// Compare the exported data and attachments, ignoring the ZIP creation time and
// changes to the local database revision unrelated to models or costs.
export async function rotationInfo(zip,snapshot,{signal,onProgress=()=>{},modelCount=0}={}){
 let payload;
 if(snapshot){
  const {updatedAt,revision,...data}=snapshot.database;
  payload=new Blob([JSON.stringify([data,snapshot.files]),...snapshot.blobs]);
 }
 const total=zip.size+(payload?.size||0);
 let done=0;
 const progress=n=>onProgress({stage:'Проверяем содержимое и контрольную сумму ZIP',done:done+=n,total,unit:'bytes'});
 const content=payload?await digest(payload,signal,progress):undefined;
 const sha256=await digest(zip,signal,progress);
 return {content,sha256,modelCount,now:new Date().toISOString()};
}
