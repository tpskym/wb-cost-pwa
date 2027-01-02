import {exceptionCycle} from './exceptions.mjs'
import {androidPacket,androidUpdate,updateStore} from './update.mjs'
import {needsEmergency,startEmergency,observeFeed,eligibleOrder,beginRecovery,markSuccess,recoveryChannel,serverStatus} from './recovery.mjs'
export {recoveryPlan,protectHistory} from './catchup.mjs'
export {prepareOrders} from 'pwa/prepared-orders.js'
import {pacedFetch} from './rate.mjs'
import {fetchReturns,linkAccruals,returnIndex,upgradeWatch} from './returns.mjs'
import {ensureCoverage} from "./emergency.mjs"
export {accountArchive,scanCloud,reportNames,ensureCoverage,historyId} from "./emergency.mjs"
export {cloudLive} from "./archive.mjs"
import {hasArchive,cloudLive,archiveLive} from './archive.mjs'
export {prepareAnalytics} from 'pwa/prepared-analytics.js'
export {prepareFinance} from 'pwa/prepared-finance.js'
export {reportCoverage,readPrepared,archiveLive,prepareReports,reportStore} from './archive.mjs'
import {serveRelay} from './relay.mjs'
export {nextReports,reportCycle,relayBudget} from './relay.mjs'
import {publishLive} from './live.mjs'
export {publishLive}
import {liveWindow,nextStatistics} from './snapshot.mjs'
export {nextStatistics} from './snapshot.mjs'
import {reason,monitoredRead} from './diagnostics.mjs'
export {reason,monitoredRead,delay} from './diagnostics.mjs'
import {orderAlerts} from '../android/web/alerts.js'
import {buyoutCycle} from '../android/web/buyout-alerts.js'
import {loadOrderSource,orderRequest,orderPeriod,mergeOrderRows} from 'pwa/marketplace-orders.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {marketRequest,readAllWBCards} from 'pwa/marketplace-api.js'
import {mainPhoto} from 'pwa/marketplace-metrics.js'
import {dayKey,fetchAccrualDay,parseAccrualTypes} from 'pwa/ozon-analytics.js'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {randomBytes,createHash,sign,createCipheriv,createPrivateKey} from 'node:crypto'
import {pathToFileURL} from 'node:url'
const hash=s=>createHash('sha256').update(s).digest('hex')
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const json=JSON.stringify
const transport=global.fetch
global.fetch=(url,options={})=>transport(url,{...options,redirect:'error',signal:AbortSignal.any([options.signal,AbortSignal.timeout(30000)].filter(Boolean))})
export function validate({keys:k,service:s,phone:p}){
 if(k.type!=='workshop-api-credentials'||k.version!==1||!(k.wbToken||k.ozonClient&&k.ozonKey)||!!k.ozonClient!==!!k.ozonKey)throw Error('keys')
 let seller=k.wbToken?hash(k.wbToken):''
 try{seller=JSON.parse(Buffer.from(k.wbToken.split('.')[1],'base64url')).sid||seller}catch{}
 if(p.type!=='workshop-phone-v1'||!p.token||Buffer.from(p.key,'base64').length!==32||p.account!==hash(seller+'\0'+k.ozonClient))throw Error('phone')
 if(s.type!=='service_account'||!s.client_email||s.project_id!==p.project||!/^[a-z][a-z0-9-]{4,29}$/.test(s.project_id)||createPrivateKey(s.private_key).asymmetricKeyType!=='rsa')throw Error('project')
}
function cdn(address){
 const url=new URL(address)
 if(url.protocol!=='https:'||url.port||url.username||url.password||
   !/\.(?:ozone\.ru|wbbasket\.ru|wbstatic\.net|wb\.ru|wildberries\.ru)$/i.test(url.hostname))throw Error('photo')
 return url
}
export async function thumbnail(address,request=transport,helper=process.env.WORKSHOP_PREVIEW){
 if(!address||!helper)return
 const signal=AbortSignal.timeout(3500)
 let url=cdn(address)
 for(let redirects=0;redirects<=2;redirects++){
  const response=await request(url,{redirect:'manual',signal,credentials:'omit'})
  if([301,302,303,307,308].includes(response.status)){
   await response.body?.cancel()
   const next=response.headers.get('location')
   if(!next)return
   url=cdn(new URL(next,url));continue
  }
  if(!response.ok||!response.body){await response.body?.cancel();return}
  const chunks=[]
  let size=0
  for await(const part of response.body){
   size+=part.length
   if(size>4*1024*1024)return
   chunks.push(part)
  }
  const result=spawnSync(helper,['--preview'],{input:Buffer.concat(chunks),timeout:2000,maxBuffer:16384})
  if(result.status===0&&result.stdout.length>0&&result.stdout.length<=1340)return result.stdout.toString('base64')
  return
 }
}
// Only single-event fields belong in FCM, even when the source schema grows.
function noticeFields(row,fields){
 const out={}
 for(const key of fields){
  const value=row[key]
  if(value===null||typeof value==='string'||typeof value==='boolean'||Number.isFinite(value))out[key]=value
 }
 return out
}
export function packet(phone,event,observe=()=>{}){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(phone.key,'base64'),iv)
 const data={...noticeFields(event,['source','id','total','fromReport','orderedAt','dateLabel']),sent:Date.now(),positions:event.lines.length,units:event.lines.reduce((n,r)=>n+Number(r.quantity),0)}
 for(const n of [12,4,1]){
  data.lines=event.lines.slice(0,n).map(row=>{
   const line=noticeFields(row,['sku','name','price','currency','quantity'])
   line.name=String(line.name||line.sku||'').slice(0,100)
   if(typeof row.imageUrl==='string'&&row.imageUrl.length<=1024)line.imageUrl=row.imageUrl
   return line
  })
  if(Buffer.byteLength(json(data))<2700)break
 }
 if(Buffer.byteLength(json(data))>2800)delete data.lines[0]?.imageUrl
 if(Buffer.byteLength(json(data))>2800)throw Error('size')
 // Prefer the image over redundant URLs, without dropping any order lines.
 if(typeof event.preview==='string'&&event.preview.length>0&&event.preview.length<=1788){
  const copy=data.lines.map(line=>({...line}))
  for(let i=copy.length;i>=0;i--){
   if(i<copy.length)delete copy[i].imageUrl
   if(Buffer.byteLength(json({...data,lines:copy,preview:event.preview}))<=2800){
    data.lines=copy;data.preview=event.preview;break
   }
  }
 }
 observe(data.preview?'preview':data.lines.some(line=>line.imageUrl)?'link':'none')
 const box=Buffer.concat([iv,cipher.update(json(data)),cipher.final(),cipher.getAuthTag()]).toString('base64')
 return {message:{token:phone.token,android:{priority:'high',ttl:'3600s'},data:{box}}}
}
export function sender({phone,service:s},request=fetch){
 let token,expire=0
 return async (event,androidVersion)=>{
  const now=Math.floor(Date.now()/1000)
  if(now>=expire){
   const url='https://oauth2.googleapis.com/token'
   const jwt=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:s.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:url,iat:now,exp:now+3600})
   const assertion=jwt+'.'+sign('RSA-SHA256',Buffer.from(jwt),s.private_key).toString('base64url')
   const res=await request(url,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})})
   if(!res.ok)throw Object.assign(Error('oauth'),{status:res.status})
   if(!(token=(await res.json()).access_token))throw Error('oauth')
   expire=now+3300
  }
  let mode
  const res=await request('https://fcm.googleapis.com/v1/projects/'+s.project_id+'/messages:send',{method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:json(androidVersion?androidPacket(phone.token,androidVersion):event?packet(phone,event,value=>{mode=value}):{validate_only:true,message:{token:phone.token,data:{check:"validation"}}})})
  if(!res.ok){expire=0;throw Error('FCM '+res.status)}
  if(!(await res.json()).name)throw Error('FCM')
  return mode
 }
}
// Resolve display fields after the sale was identified. Never change its id,
// deduplication key, quantity or amount using a different order with the same SKU.
export async function resolveBuyoutProducts(events,db,sales,keys,api=marketRequest){
 if(!events.length)return
 const deadline=AbortSignal.timeout(7000)
 const call=(market,op,body)=>api(market,op,keys,body,(url,opts)=>fetch(url,{
  ...opts,signal:AbortSignal.any([deadline,opts.signal].filter(Boolean))
 }))
 const ozon=events.filter(e=>e.market==='ozon'&&e.item.sku&&!String(e.item.article||'').trim())
 const wb=events.filter(e=>e.market==='wb'&&!String(e.row.sku||'').trim())
 if(ozon.length){
  const ids=[...new Set(ozon.map(e=>String(e.item.sku)))]
  const cards=new Map(),history=new Map()
  function index(map,id,article,name,imageUrl){
   if(!id||!article)return
   const key=String(id)
   if(!map.has(key))map.set(key,new Map())
   map.get(key).set(String(article),{sku:String(article),name:name||String(article),imageUrl})
  }
  for(const snapshot of db.orderSnapshots){
   if(!snapshot.source.startsWith('ozon-'))continue
   for(const r of snapshot.rows)index(history,r.ozonSku,r.sku,r.name,r.imageUrl)
  }
  for(let i=0;i<ids.length;i+=100){
   if(deadline.aborted)break
   try{
    const response=await call('ozon','info',{sku:ids.slice(i,i+100),offer_id:[],product_id:[]})
    for(const card of response.items??response.result?.items??[]){
     const photo=mainPhoto(card.primary_image)||mainPhoto(card.images)
     for(const id of [card.sku,...(card.sources??[]).map(s=>s.sku)])
      index(cards,id,card.offer_id,card.name,photo)
    }
   }catch{ /* The report can still be displayed if catalogue access is unavailable. */ }
  }
  for(const {item,row} of ozon){
   const id=String(item.sku)
   const candidates=cards.get(id)??history.get(id)
   if(candidates?.size===1){
    const product=candidates.values().next().value
    if(row.sku && row.sku!==id && row.sku!==product.sku)continue
    row.sku=product.sku
    row.name=product.name
    row.imageUrl=product.imageUrl||row.imageUrl
   }else if(!row.sku||row.sku===id){
    // A numeric marketplace SKU must not select an unrelated numeric seller offer.
    row.sku='SKU Ozon '+id
    row.name=row.sku
   }
  }
 }
 if(wb.length){
  const bySale=new Map((sales||[]).map(s=>[String(s.saleID),s.nmId]))
  const ids=new Map(wb.map(e=>[e,bySale.get(e.sale)]))
  if(![...ids.values()].some(Boolean))return
  const cards=await readAllWBCards((op,body)=>call('wb',op,body)).catch(()=>[])
  for(const [event,id] of ids){
   if(!id)continue
   const card=cards.find(c=>String(c.nmID)===String(id))
   event.row.sku=card?.vendorCode||'Артикул WB '+id
   event.row.name=card?.title||event.row.sku
   event.row.imageUrl=mainPhoto(card?.photos)
  }
 }
}

// The old single phone record is still valid. Only opaque recipient ids go to disk.
export function recipients(config){
 const list=config.phone?.devices??[config.phone]
 if(!Array.isArray(list)||!list.length||list.length>5)throw Error('phone')
 const seen=new Set()
 for(const phone of list){
  validate({...config,phone})
  if(typeof phone.token!=='string'||!phone.token.trim()||seen.has(phone.token))throw Error('phone')
  seen.add(phone.token)
 }
 return list
}
export function fanout(phones,db,save,deliver){
 const targets=phones.map((p,index)=>({id:hash(p.token),index,send:deliver(p),ok:true,count:0}))
 const pending=db.phonePending??={}
 const persist=()=>{if(save(json(db))===false)throw Error('storage')}
 const send=async(event,selected=null)=>{
  const key=event&&event.source!=='test'?hash(event.source+':'+event.id):null
  const active=targets.filter(t=>selected===null||selected===t.index)
  if(!active.length)throw Error('phone')
  if(key&&!pending[key]){pending[key]=active.map(t=>t.id);persist()}
  const wanted=active.filter(t=>!key||pending[key].includes(t.id))
  const jobs=wanted.map(async t=>{
   if(!t.ok)return
   try{
    t.mode=await t.send(event)
    t.count++
   }catch(e){t.ok=false;t.error=reason(e);return}
   if(key){
    pending[key]=pending[key].filter(id=>id!==t.id)
    persist()
   }
  })
  const results=await Promise.allSettled(jobs)
  if(results.some(r=>r.status==='rejected'))throw Error('storage')
  return wanted.every(t=>t.ok)
 }
 // Retain a completed marker until the source queue has committed the removal.
 function prune(){
  const live=new Set([...(db.orderOutbox??[]),...(db.buyoutWatch?.queue??[]),...(db.exceptionWatch?.queue??[])].map(o=>hash(o.key)))
  for(const key of Object.keys(pending))if(!live.has(key))delete pending[key]
  persist()
 }
 return {send,targets,prune}
}

export async function cycle(db,keys,save,send,read=orderRequest,api=marketRequest,report=()=>{},{now=Date.now(),publish,registry,receipt}={}){
 read=monitoredRead(read,db,save)
 const events=[],errors=[]
 global.Android={save,orderEpoch:()=>1,ordersEnabled:()=>true,buyoutEpoch:()=>1,noticeAck:()=>true,orderNotice:s=>events.push(JSON.parse(s))}
 const today=dayKey(new Date(now)),until=shiftDay(today,-35)
 beginRecovery(db,now,receipt)
 if(db.recovery&&!db.recovery.finished)save(json(db))
 const live=liveWindow(db,today),from=live.from
 db.live=live.snapshot([])
 const queueFrom=shiftDay(from,-1)
 const statsDue=!(db.statsNext>now+1000&&db.statsNext<=now+1200000)
 if(keys.wbToken&&statsDue)db.statsNext=nextStatistics(now)
 const exceptions=exceptionCycle(db,now)
 const alerts=orderAlerts(db,keys),watch=buyoutCycle(db,keys,today,1)
 const issues={wb:[],ozon:[]}
 const check=async(label,ids,fn)=>{
  try{await fn()}catch(e){
   live.fail(ids,e)
   const market=/wb/i.test(label)?'wb':'ozon'
   const wait=e.after?' · повтор не раньше '+new Date(e.after).toLocaleTimeString('ru-RU'):''
   const msg=label+' · '+(e.wait?'пауза после HTTP 429':reason(e))+wait
   errors.push(msg);issues[market].push(msg)
  }
 }
 let sales
 if(keys.wbToken&&statsDue)await check('Выкупы WB',['wbReportSales','wb-fbw'],async()=>{
  sales=await read('wbReportSales',keys,{dateFrom:from+'T00:00:00',flag:0})
  observeFeed(db,'wb-buyout',now)
  watch.wb(sales)
  exceptions.reports.set('wb',sales)
  live.commit('wbReportSales',sales)
 })
 if(keys.wbToken&&!statsDue){
  for(const [op,label] of [['wbReportSales','Выкупы WB'],['wbReportOrders','WB-FBW']]){
   const after=op==='wbReportSales'?db.salesAfter:db.wbAfter?.[op]
   if(after>now||op in live.errors)await check(label,[op],async()=>{
    throw Object.assign(Error(),{wait:after>now,after,status:after>now?429:live.errors[op]})
   })
  }
 }
 for(const source of ['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo']){
  if(!(source.startsWith('wb')?keys.wbToken:keys.ozonClient))continue
  if(source==='wb-fbw'&&!statsDue)continue
  const raw=source==='wb-fbs'?{wbOrders:[],wbStatuses:[]}:source==='wb-fbw'?{wbReportOrders:[]}:{}
  await check(source.toUpperCase(),[source,...Object.keys(raw)],async()=>{
   const old=db.orderSnapshots.find(s=>s.source===source)?.rows||[]
   const rows=await loadOrderSource(source,orderPeriod(from,today),async(op,body)=>{
    // Keep signed report prices in the live document. An orphan R row
    // becomes an order line in normalizeWBReports and needs a unit price.
    if(op==='wbReportSales')return (sales??live.parts.wbReportSales?.rows??[]).map(sale=>
     /^R/.test(sale?.saleID)&&sale.finishedPrice<0?{...sale,finishedPrice:Math.abs(sale.finishedPrice)}:sale)
    const data=await read(op,keys,body)
    if(op==='wbReportOrders')raw[op]=data
    else if(op in raw&&Array.isArray(data?.orders))raw[op].push(...data.orders)
    return data
   })
   for(const [op,data] of Object.entries(raw))live.commit(op,data)
   if(source!=='wb-fbw'||sales)live.commit(source,rows)
   const {merged}=mergeOrderRows(old.filter(r=>(r.orderedAt||r.eventAt||'').slice(0,10)>=until),rows,new Map())
   db.orderSnapshots=[...db.orderSnapshots.filter(s=>s.source!==source),{source,rows:merged}]
   observeFeed(db,source,now)
   exceptions.orders.set(source,rows)
   alerts.prepare()
   db.orderOutbox=db.orderOutbox.filter(o=>o.source!==source||merged.some(r=>r.orderId===o.id&&eligibleOrder(db,source,r)&&(r.orderedAt||'').slice(0,10)>=queueFrom))
   save(json(db));alerts.saved({source,rows})
  })
 }
 if(keys.ozonClient)await check('Выкупы Ozon',['ozonDays'],async()=>{
  if(registry&&!(db.returnsNext>now&&db.returnsNext<=now+1200000)){
   db.returnsNext=now+600000
   await check('Реестр возвратов Ozon',[],async()=>{
    db.ozonReturns={at:now,rows:await registry(keys)}
   })
  }
  const index=returnIndex(db.ozonReturns?.rows)
  const call=async(op,body)=>{
   const data=await api('ozon',op,keys,body)
   return op==='accrualDay'?linkAccruals(data,index):data
  }
  let types
  if(db.feeTypes?.day!==today)await check('Справочник Ozon',[],async()=>{
   types=parseAccrualTypes(await call('accrualTypes',{}))
   db.feeTypes={day:today,rows:[...types]}
  })
  types??=new Map(db.feeTypes?.rows??[])
  if(!db.feeTypes)throw Error('format')
  delete live.errors.ozonDays
  // Refresh yesterday hourly after closing it. Today remains on the push clock.
  for(let offset=0;offset<7;offset++){
   const date=shiftDay(today,-offset)
   const cached=live.days.get(date)
   const ready=cached?.shipmentVersion===1&&!cached.refunds?.some(r=>!r.accrualId)
   if(offset===1&&ready&&Date.parse(cached.updatedAt)>=Date.parse(today+'T00:00:00+03:00')&&now-Date.parse(cached.updatedAt)<3600000)continue
   if(offset>1&&ready&&Date.parse(cached.updatedAt)>=Date.parse(date+'T00:00:00+03:00')+86400000)continue
   await check('Ozon '+date,['ozonDays'],async()=>{
    live.saveDay({...await fetchAccrualDay(date,call,types,{signal:AbortSignal.timeout(90000)}),shipmentVersion:1})
    if(date===today)observeFeed(db,'ozon-buyout',now)
    exceptions.reports.set(date,live.days.get(date).refunds)
    watch.ozon(date)
   })
   if(live.errors.ozonDays===429)break
  }
  upgradeWatch(db.buyoutWatch,live.days.values())
  db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[...live.days.values()]}]}
 })
 for(const m of ['wb','ozon']){
  if(!(m==='wb'?keys.wbToken:keys.ozonClient))continue
  if(!issues[m].length&&(m!=='wb'||statsDue))markSuccess(db,m,now)
  const sales=m==='wb'&&db.salesOK?' · выкупы '+new Date(db.salesOK).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}):''
  const note=m==='wb'&&!statsDue?'FBS проверены · статистика по расписанию'+sales:'Заказы и выкупы проверены'
  report(m,!issues[m].length,issues[m].join(' / ')+(issues[m].length?sales:'')||note)
 }
 const buyouts=watch.finish()
 const queued=exceptions.finish()
 if(queued.length&&save(json(db))===false)throw Error('storage')
 const missing=queued.filter(e=>e.lookup&&!e.lines[0].sku).map(e=>({...e.lookup,row:e.lines[0]}))
 await resolveBuyoutProducts([...buyouts,...missing],db,sales,keys,api)
 alerts.buyouts(buyouts)
 const batches=new Map()
 for(const {source,id,lines} of queued){
  if(!batches.has(source))batches.set(source,new Map())
  batches.get(source).set(id,lines)
 }
 await Promise.allSettled([...batches].map(([source,orders])=>alerts.exceptions(source,orders,1)))
 await alerts.drain()
 db.live=live.snapshot(events)
 db.live.server=serverStatus(db)
 const progress=db.live.server.recovery
 if(progress)report('archive',true,'Восстановление · заказы и финансы · '+progress.done+' из '+progress.total+' дн.'+(progress.truncated?' · только последние 30 дней':''))
 save(json(db))
 if(publish)try{
  const result=await publish(db.live)
  report('live',true,'Опубликовано и проверено · '+Number(result.bytes)+' байт')
 }catch(e){
  report('live',false,'Не удалось обновить общие данные · '+reason(e))
  errors.push('Данные')
 }
 let sent=0,partial=false
 for(const event of events){
  try{
   if(await send(event)===false){
    partial=true
    if(!errors.includes('Firebase'))errors.push('Firebase')
    continue
   }
  }catch(e){report('firebase',false,reason(e)+' · принято '+sent+' из '+events.length);errors.push('Firebase');break}
  const key=event.source+':'+event.id
  if(queued.some(e=>e.key===key)){
   db.exceptionWatch.queue=db.exceptionWatch.queue.filter(e=>e.key!==key)
   if(save(json(db))===false)throw Error('storage')
  }else alerts.delivered(key,true)
  sent++
 }
 if(sent&&sent===events.length)report('firebase',true,'Принято уведомлений · '+sent)
 if(sent<events.length&&partial)report('firebase',false,'Принято всеми · '+sent+' из '+events.length)
 return {sent,errors}
}
const results=[]
const report=(service,ok,message)=>results.push({service,ok,message})
async function run(){
 process.umask(0o077)
 let input=''
 for await(const part of process.stdin)input+=part
 const config=JSON.parse(input)
 if(process.argv[2]==='validate'){process.exitCode=1;recipients(config);process.exitCode=0;return}
 let phones
 try{phones=recipients(config)}catch{report('server',false,'Проверьте ключи, проект и кабинет телефонов');return}
 globalThis.fetch=pacedFetch(phones[0].account,globalThis.fetch)
 if(process.argv[2]==='relay'){
  const statsNext=()=>{
   try{return Number(JSON.parse(fs.readFileSync(phones[0].account+'.json','utf8')).statsNext)||0}
   catch{return 0}
  }
  const returns=()=>{
   try{return JSON.parse(fs.readFileSync(phones[0].account+'.json','utf8')).ozonReturns?.rows}
   catch{return []}
  }
  const week=()=>{
   const state=JSON.parse(fs.readFileSync(phones[0].account+'.json','utf8'))
   return state.verifiedAt&&state.verifiedAt===state.live?.at?state.live.parts?.ozonDays?.rows||[]:[]
  }
  await serveRelay({...recoveryChannel(phones[0].account+'.json'),keys:config.keys,service:config.service,statsNext,returns,week})
  return
 }
 const sample=process.argv[2]==='test'
 const file=phones[0].account+'.json'
 const save=s=>{
  try{fs.writeFileSync(file+'.tmp',s,{mode:0o600});fs.renameSync(file+'.tmp',file);return true}
  catch{throw Error('storage')}
 }
 let db=sample?{}:null
 if(!sample&&fs.existsSync(file)){
  const content=fs.readFileSync(file,'utf8')
  try{db=JSON.parse(content)}catch{}
  if(!Array.isArray(db?.orderSnapshots)){
   fs.renameSync(file,file+'.damaged-'+Date.now())
   db=null
  }
 }
 db??={alertsSince:Date.now(),orderSnapshots:[],products:[]}
 const group=fanout(phones,db,save,phone=>sender({phone,service:config.service}))
 const previews=new Map()
 let embedded=0,linked=0
 const send=async event=>{
  const address=event.lines?.[0]?.imageUrl
  if(address&&!previews.has(address))previews.set(address,await thumbnail(address).catch(()=>undefined))
  const preview=previews.get(address)
  const ok=await group.send({...event,preview})
  if(ok){if(preview)embedded++;else if(address)linked++}
  return ok
 }
 let sent=0
 if(sample){
  await group.send({source:'test',id:randomBytes(8).toString('hex'),lines:[{sku:'TEST',name:'Связь с Mac',quantity:1,price:0,currency:'RUB'}],total:'Тест'},config.selected??null)
 }else{
  const fresh=needsEmergency(db)
  const lostArchive=!db.recovery?.emergency&&!hasArchive(config.keys)
  if(fresh||lostArchive){
   startEmergency(db,Date.now())
   db.protectLive=true
  }
  save(json(db))
  let remote,published
  const guarded=db.protectLive||db.recovery?.emergency&&!db.recovery.finished
  if(guarded){
   db.protectLive=true
   try{
    remote=await cloudLive(config.keys,config.service)
    if(!db.live&&remote.data){
     const {version,at,from,today,parts,errors}=remote.data
     db.live={version,at,from,today,parts:structuredClone(parts),errors:{...errors}}
     save(json(db))
    }
   }catch{report('archive',false,'Не удалось проверить Firebase. Общая копия сохранена.')}
  }
  const publish=async snapshot=>{
   if(guarded){
    if(!remote)throw Error('unverified head')
    ensureCoverage(remote.data,snapshot)
    if(!remote.data&&Object.keys(snapshot.errors).length)throw Error('incomplete first snapshot')
   }
   const result=await publishLive(config.keys,snapshot,config.service,fetch,remote?.condition)
   delete db.protectLive
   db.verifiedAt=snapshot.at
   save(json(db))
   published=snapshot
   return result
  }
  ;({sent}=await cycle(db,config.keys,save,send,orderRequest,marketRequest,report,{publish,registry:fetchReturns,receipt:recoveryChannel(file).receipt()}))
  // Keep the archival step independent of delivery and live verification.
  if(published)await archiveLive(config.keys,published,config.service).catch(()=>report('archive',false,'Не удалось обновить суточный архив'))
  group.prune()
  try{
   const store=updateStore('.','../WorkshopUpdates',phones[0].account)
   const updated=await androidUpdate(store.state,group.targets,store.save)
   if(updated)report('server',!updated.failed,'Android '+updated.version+' · принято Firebase: '+updated.accepted+' · осталось: '+updated.failed)
  }catch{report('server',false,'Не удалось проверить обновление Android. Повторим позже.')}
  if(!results.some(r=>r.service==='firebase')&&config.verify)await group.send(null)
 }
 const checked=group.targets.filter(t=>t.count||!t.ok)
 if(checked.length){
  const summary=checked.map(t=>'№'+(t.index+1)+' '+(t.ok?'ОК':t.error)).join(' · ')
  const ok=checked.every(t=>t.ok)
  const delivery=results.find(r=>r.service==='firebase')
  if(delivery){
   if(ok)delivery.message+=' · миниатюр '+embedded+' · только ссылок '+linked+' · без фото '+(sent-embedded-linked)
   delivery.message+=' · '+summary
  }else report('firebase',ok,(sample?'Тест Firebase':'Проверка API без отправки')+' · '+summary)
  for(const t of checked)report('phone'+t.index,t.ok,t.ok?(sample?'Тест принят':sent||!ok?'Принято · '+t.count:'API доступен'):t.error)
 }
 const failed=results.find(r=>r.service==='live'&&!r.ok)
 if(failed){
  const firebase=results.find(r=>r.service==='firebase')
  if(firebase){firebase.ok=false;firebase.message+=' · '+failed.message}
  else report('firebase',false,failed.message)
 }
 return sent

}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 run().catch(e=>{report('server',false,reason(e))}).then(sent=>console.log(json({results,sent:sent??0})))
