import {desktopDirect} from './relay.js?v=0.2.587';
// The document path is a read capability. It is independent of the AES key.
// Never persist the input credentials, derived key or cleartext in this cache.
const base='https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/';
const utf8=s=>new TextEncoder().encode(s);
const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',utf8(s)));
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
let enabled=false,required=false,current,epoch=0;
// A strict reader must never interpret an outage or first-use 403 as
// permission to fetch every source from the phone.
export function enableLive(options={}){
 if(!required&&options.required){required=true;resetLive();}
 enabled=true;
}
function unavailable(){
 if(!required)return null;
 throw Error('Нет данных Firebase. Проверьте соединение и совпадение ключей с сервером Mac.');
}
export function resetLive(){current=undefined;epoch++;}
export function peekLive(){return current?.data;}
async function identity(keys){
 if(globalThis.Android)return globalThis.Android.liveKey?.()||'';
 const fields=['wbToken','ozonClient','ozonKey'].map(k=>String(keys?.[k]||'').trim());
 if(!fields[0]&&!(fields[1]&&fields[2]))return '';
 return hex(await digest('workshop:live:v1\n'+fields.join('\n')));
}
async function unpack(raw,secret,id){
 const box=raw?.fields?.box?.stringValue;
 if(typeof box!=='string'||box.length>990000)throw Error();
 const bytes=Uint8Array.from(atob(box),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('raw',await digest('box:'+secret),'AES-GCM',false,['decrypt']);
 const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:utf8(id)},key,bytes.slice(12));
 const {unzipSync}=await import('./ozon-report-zip.js?v=0.2.422');
 const files=unzipSync(new Uint8Array(clear),{filter:f=>f.name==='data'&&f.originalSize<=12582912});
 const data=JSON.parse(new TextDecoder().decode(files.data));
 if(data?.version!==1||!Number.isSafeInteger(data.at)||data.at>Date.now()+300000||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.today)||!data.parts||
    !Object.values(data.parts).every(p=>Number.isSafeInteger(p.at)&&Array.isArray(p.rows)))throw Error();
 return data;
}
function saved(key){try{return localStorage.getItem(key);}catch{return null;}}
function remember(key,value){try{localStorage.setItem(key,value);}catch{}}
async function obtain(state,secret){
 const {id}=state,slot='workshop-live-v1-'+id;
 const stored=saved(slot);
 let data,raw;
 try{
  const response=await globalThis.fetch(base+id,{signal:AbortSignal.timeout(12000),redirect:'error',cache:'no-store',credentials:'omit'});
  if(!response.ok)throw Error();
  raw=await response.json();
  data=await unpack(raw,secret,id);
  if(current!==state||state.data?.at>data.at)throw Error();
  if(stored&&stored!=='linked'){
   try{
    const previous=await unpack(JSON.parse(stored),secret,id);
    if(previous.at>data.at){state.data=previous;throw Error();}
   }catch{if(state.data?.at>data.at)throw Error();}
  }
  state.linked=true;
  const compact={fields:{box:{stringValue:raw.fields.box.stringValue}}};
  remember(slot,JSON.stringify(compact));
  remember(slot+'-linked','1');
 }catch{
  if(current!==state)throw Error('Кабинет изменился');
  if(!state.data&&stored)try{state.data=await unpack(JSON.parse(stored),secret,id);}catch{}
  if(!state.data){
   if(!state.linked&&!stored&&!saved(slot+'-linked'))return unavailable();
   throw Error('Нет связи с сервером Мастерской. Последние данные недоступны.');
  }
  data={...state.data,offline:true};
 }
 if(current!==state)throw Error('Кабинет изменился');
 state.data=data;
 return data;
}
export async function readLive(credentials){
 if(!enabled||desktopDirect())return null;
 if(!globalThis.crypto?.subtle)return unavailable();
 const generation=epoch,secret=await identity(credentials);
 if(!/^[a-f0-9]{64}$/.test(secret)){current=undefined;return unavailable();}
 const id=hex(await digest('read:'+secret));
 if(generation!==epoch)throw Error('Данные сервера изменились. Обновите ещё раз.');
 if(current?.id!==id)current={id};
 const state=current;
 if(state.pending)return state.pending;
 if(state.until>Date.now())return state.data??unavailable();
 state.pending=obtain(state,secret).then(result=>{
  state.until=Date.now()+(result&&!result.offline?60000:30000);
  return result;
 }).finally(()=>{delete state.pending;});
 return state.pending;
}
