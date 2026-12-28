import {readLive} from './live-sync.js?v=0.2.587';
// All remote reports are prepared by the Mac. Clients perform exact GETs only.
import {validateRead} from './relay-policy.js?v=0.2.587'
import {ordersRead} from './prepared-orders.js?v=0.2.587'
import {analyticsRead} from './prepared-analytics.js?v=0.2.587'
import {catalogRead} from './prepared-catalog.js?v=0.2.587'
import {financeRead} from './prepared-finance.js?v=0.2.587'
const base='https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/'
const utf=s=>new TextEncoder().encode(s)
const hex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('')
const sha=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',utf(s)))
const hash=async s=>hex(await sha(s))
const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
let provider,mobile=false,warnedAt=0
const running=new Map()
const setting='workshop-direct-v1'
export function enableRelay(getKeys,options={}){
 mobile=mobile||!!options.mobile
 provider=getKeys
}
export function desktopDirect(){
 if(mobile||globalThis.Android)return false
 try{return localStorage.getItem(setting)==='1'}catch{return false}
}
export function setDesktopDirect(value){
 if(mobile||globalThis.Android)throw Error('Режим недоступен')
 if(value)localStorage.setItem(setting,'1')
 else localStorage.removeItem(setting)
}
export function relayEnabled(){return !!provider&&!desktopDirect()}
async function identity(k=provider()){
 const source=mobile?globalThis.Android?.liveKey?.():k?.wbToken||k?.ozonClient&&k?.ozonKey?
  await hash('workshop:live:v1\n'+[k.wbToken,k.ozonClient,k.ozonKey].map(x=>String(x||'').trim()).join('\n')):''
 if(!/^[a-f0-9]{64}$/.test(source))throw Error('Проверьте доступы WB и Ozon для подключения к серверу.')
 return source
}
async function open(box,key,id,zip=false){
 const raw=bytes(box)
 const data=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:utf(id)},key,raw.slice(12)))
 if(!zip)return JSON.parse(new TextDecoder().decode(data))
 const {unzipSync}=await import('./ozon-report-zip.js?v=0.2.422')
 const file=unzipSync(data,{filter:f=>f.name==='data'&&f.originalSize<=33554432}).data
 return JSON.parse(new TextDecoder().decode(file))
}
const cache=new Map()
const missing=()=>Object.assign(Error('Сервер Mac ещё не подготовил этот отчёт за выбранный период. Проверьте время загрузки и доступы на Mac.'),{code:'REPORT_MISSING'})
export function reportSlot(name){
 if(!/^[a-zA-Z0-9._:-]{1,128}$/.test(name))throw Error('Недопустимый отчёт')
 return name.replace(/-(\d{4})-(\d\d)$/,(_,y,m)=>'-slot-'+((Number(y)*12+Number(m))%25))
}
async function raw(id,signal=AbortSignal.timeout(25000)){
 const res=await fetch(base+'live/'+id,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal})
 if([403,404].includes(res.status))return null
 if(!res.ok)throw Object.assign(Error(res.status===429?'Достигнут лимит Firebase. Повторите позже.':'Не удалось прочитать отчёт Firebase.'),{status:res.status})
 const box=(await res.json())?.fields?.box?.stringValue
 if(typeof box!=='string'||box.length>990000)throw Error('Неверный формат отчёта.')
 return box
}
async function download(secret,name,label,id,observe,signal){
 const read=await raw(id,signal)
 if(read===null)return null
 const key=await crypto.subtle.importKey('raw',await sha('box:'+secret),'AES-GCM',false,['decrypt'])
 let entry=await open(read,key,id,true)
 if(entry.name!==name)return null
 if(Number.isInteger(entry.chunks)&&entry.chunks>=1&&entry.chunks<=8&&[0,1].includes(entry.bank)){
  const parts=await Promise.all(Array.from({length:entry.chunks},async(_,i)=>raw(await hash(label+':'+entry.bank+':'+i),signal)))
  if(parts.includes(null))throw missing()
  const data=await open(parts.join(''),key,id,true)
  if(data.at!==entry.at)throw Error('Отчёт обновился во время загрузки. Повторите чтение.')
  entry=data
 }
 if(entry.name!==name||entry.v!==1||!Number.isSafeInteger(entry.at)||entry.at>Date.now()+300000||entry.data===undefined)throw missing()
 const now=Date.now()
 const currentMonth=new Date(now+10800000).toISOString().slice(0,7)
 const historical=/-\d{4}-\d{2}$/.test(name)&&!name.endsWith(currentMonth)
 const threshold=/^catalog-.*(stocks|prices|pricesAll|warehouseFbs|warehouseFbo|warehouseReport)$/.test(name)?2:30
 if(!historical&&now-entry.at>threshold*3600000&&now-warnedAt>60000&&globalThis.window?.CustomEvent){
  warnedAt=now
  window.dispatchEvent(new window.CustomEvent('workshop:stale',{detail:entry.at}))
 }
 observe?.(entry.at)
 return entry.data
}
async function getReport(secret,name){
 const label='prepared:'+secret+':'+reportSlot(name),id=await hash(label)
 const k=id+'-'+name,entry=cache.get(k)
 if(entry&&entry.until>Date.now())return entry.value
 if(!running.has(k))running.set(k,download(secret,name,label,id).then(value=>{
  if(cache.size>=14)cache.delete(cache.keys().next().value)
  cache.set(k,{value,until:Date.now()+(value===null?15000:120000)})
  return value
 }).finally(()=>running.delete(k)))
 return running.get(k)
}
export async function relayRead(req,signal){
 signal?.throwIfAborted()
 if(!relayEnabled())throw Error('Нет подключения к серверу.')
 validateRead(req)
 const secret=await identity()
 const get=async name=>{signal?.throwIfAborted();return getReport(secret,name)}
 get.live=()=>readLive(provider())
 for(const provider of [ordersRead,financeRead,analyticsRead,catalogRead]){
  const data=await provider(req,get)
  if(data===undefined)continue
  signal?.throwIfAborted()
  if(!relayEnabled()||secret!==await identity())throw Error('Подключение изменилось. Обновите ещё раз.')
  if(data===null)throw missing()
  return structuredClone(data)
 }
 throw missing()
}

let desktopHandler
export function setDesktopHandler(fn){desktopHandler=fn}
export function desktopFirst(){return !!desktopHandler&&!mobile&&!globalThis.Android&&!relayEnabled()}
export function readPrepared(req,auth,context={}){
 if(desktopFirst())return desktopHandler(req,auth,context)
}
// Separate from the mobile provider. Only dated desktop reports use this reader.
const recent=new Map()
export async function desktopReader(keys){
 if(mobile||globalThis.Android||relayEnabled())throw Error('Недоступно')
 const secret=await identity(keys)
 return async name=>{
  const label='prepared:'+secret+':'+reportSlot(name)
  const id=await hash(label),cacheKey=id+name
  const previous=recent.get(cacheKey)
  if(previous?.until>Date.now())return previous.promise
  if(recent.size>=16)recent.delete(recent.keys().next().value)
  const entry={until:Date.now()+30000}
  let at
  entry.promise=download(secret,name,label,id,stamp=>{at=stamp},AbortSignal.timeout(3500)).then(data=>{
   if(!data)entry.until=Date.now()+4000
   return {data,at}
  },error=>{entry.until=Date.now()+4000;throw error})
  recent.set(cacheKey,entry)
  return entry.promise
 }
}

const changed=new Map()
export function noteMarketChange(market){
 if(!desktopFirst())return
 const now=Date.now()
 changed.set(market,now)
 try{localStorage.setItem('workshop-last-change-'+market,String(now))}catch{}
}
export function lastMarketChange(market){
 let stamp=changed.get(market)||0
 try{stamp=Math.max(stamp,Number(localStorage.getItem('workshop-last-change-'+market))||0)}catch{}
 return stamp
}
