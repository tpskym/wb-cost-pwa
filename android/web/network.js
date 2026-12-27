import {relayRead,relayEnabled} from 'pwa/relay.js'
const pending=new Map()
// Do not consume a new WB interval when an earlier 429 still blocks this endpoint.
const allowedAt=new Map()
function delaySeconds(header){
  const seconds=Number(header)
  if(Number.isFinite(seconds))return Math.max(0,Math.ceil(seconds))
  return Math.max(0,Math.ceil((Date.parse(header)-Date.now())/1000))||0
}
let serial=0
window.answer=(id,result)=>pending.get(id)?.(result)
// WebView may suspend JS timers while hidden. Keep API pacing on the Android
// handler, just like network callbacks, without blocking the main thread.
export function orderPause(ms){
  if(relayEnabled())return Promise.resolve()
  if(!Android.orderPause)return new Promise(resolve=>setTimeout(resolve,ms))
  return new Promise(resolve=>{
    const id=++serial
    pending.set(id,()=>{pending.delete(id);resolve()})
    Android.orderPause(id,ms)
  })
}
export function nativeFetch(url,{method='GET',body='',signal}={}){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const {hostname,pathname}=new URL(url)
    if((location.origin==='https://appassets.androidplatform.net'||Android.liveKey)&&(hostname!=='firestore.googleapis.com'||method!=='GET'||body)){
      reject(new Error('Для обновления нужны данные Firebase'))
      return
    }
    const endpoint=hostname+pathname
    const wait=Math.ceil(((allowedAt.get(endpoint)||0)-Date.now())/1000)
    if(wait>0){
      resolve(new Response(JSON.stringify({message:'Повтор через '+wait+' с'}),{status:429,headers:{'Retry-After':String(wait)}}))
      return
    }
    if(hostname==='statistics-api.wildberries.ru'&&['/api/v1/supplier/orders','/api/v1/supplier/sales'].includes(pathname))
      allowedAt.set(endpoint,Date.now()+61000)
    const id=++serial
    function abort(){
      pending.delete(id)
      Android.cancel(id)
      reject(signal.reason)
    }
    signal?.addEventListener('abort',abort,{once:true})
    pending.set(id,r=>{
      pending.delete(id)
      signal?.removeEventListener('abort',abort)
      if(r.timeout){reject(new DOMException('Сервер не ответил','TimeoutError'));return}
      if(r.failed){reject(new Error('Ошибка подключения к серверу'));return}
      if(r.status===429){
        const seconds=delaySeconds(r.retry)
        if(seconds)allowedAt.set(endpoint,Math.max(allowedAt.get(endpoint)||0,Date.now()+seconds*1000))
        r.retry=String(seconds)
      }
      resolve(new Response([204,205,304].includes(r.status)?null:r.body,{status:r.status,headers:{'Retry-After':r.retry||''}}))
    })
    Android.request(id,String(url),method,body??'')
  })
}
export async function adsRequest(op,body,signal){
  if(op==='ping')return {version:2}
  if(!['token','campaigns','recent','submit','status','report'].includes(op))throw Error('Неизвестный метод')
  signal?.throwIfAborted()
  try{
    // Do not forward even placeholder Performance credentials to Firestore.
    const value=await relayRead({kind:'performance',market:'ozon',op,body:op==='token'?{}:body},signal)
    signal?.throwIfAborted()
    return value
  }catch(error){
    signal?.throwIfAborted()
    if([401,403].includes(error.status))
      throw Object.assign(Error('Проверьте доступ Ozon Performance на сервере Mac'),{code:'PERFORMANCE_ACCESS_DENIED',status:error.status})
    throw error
  }
}
