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
      if(r.timeout){reject(new DOMException('Площадка не ответила','TimeoutError'));return}
      if(r.failed){reject(new Error('Ошибка подключения к площадке'));return}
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
  const prefix='https://api-performance.ozon.ru/api/client/'
  const endpoint={token:'token',campaigns:'campaign?advObjectType=SKU&pageSize=100&page='+body.page,
    recent:'statistics/products/sku',submit:'statistics',status:'statistics/'+body.uuid,report:'statistics/report?UUID='+body.uuid}[op]
  if(!endpoint)throw Error('Неизвестный метод')
  const payload=op==='recent'?body:op==='submit'?{...body,groupBy:'DATE'}:op==='token'?{}:null
  const response=await nativeFetch(prefix+endpoint,{method:payload?'POST':'GET',body:payload?JSON.stringify(payload):'',
    signal:AbortSignal.any([signal,AbortSignal.timeout(45000)].filter(Boolean))}).catch(e=>{
       signal?.throwIfAborted()
       if(e.name==='TimeoutError')throw e
       throw Object.assign(Error('Ozon Performance недоступен'),{code:'PERFORMANCE_NETWORK'})
    })
  if(!response.ok){
    const denied=[401,403].includes(response.status)
    throw Object.assign(Error(denied?'Проверьте доступ Ozon Performance в настройках':'Ozon Performance · HTTP '+response.status),
      {status:response.status,retryAfter:response.headers.get('Retry-After'),code:denied?'PERFORMANCE_ACCESS_DENIED':undefined})
  }
  return op==='report'?response.text():response.json()
}
