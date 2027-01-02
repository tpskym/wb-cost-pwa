import {cycle,packet,validate,sender} from './build/server.mjs'
import {randomBytes,createDecipheriv,generateKeyPairSync,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const now=new Date(Date.now()-10000).toISOString()
const db={orderSnapshots:[],products:[{sku:'test',name:'Тест',imageUrl:'https://cdn1.ozone.ru/test.jpg'}],alertsSince:Date.now()-40000}
const keys={type:'workshop-api-credentials',version:1,wbToken:'fake',ozonClient:'42',ozonKey:'fake'}
const phone={project:'example-project',token:'fake',key:randomBytes(32).toString('base64'),type:'workshop-phone-v1',account:createHash('sha256').update(createHash('sha256').update('fake').digest('hex')+'\x0042').digest('hex')}
const service={project_id:phone.project,type:'service_account',client_email:'test@example.invalid',private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'})}
validate({phone,keys,service})
assert.throws(()=>validate({phone,keys:{...keys,ozonClient:'5'},service}))
let live=false,storage
const read=async op=>{
 const order={srid:'wb1',supplierArticle:'test',date:now,finishedPrice:250}
 switch(op){
 case 'wbOrders':return {orders:[],next:0}
 case 'wbReportSales':return live?[{...order,saleID:'S1'}]:[]
 case 'wbReportOrders':return live?[order]:[]
 case 'ozonFbo':return {postings:[],has_next:false}
 case 'ozonFbs':return {postings:live?[{posting_number:'o1',created_at:now,status:'awaiting_packaging',products:[{offer_id:'test',quantity:2,price:'249',name:'Тест'}]}]:[],has_next:false}
 default:throw Error(op)
 }
}
const api=async(market,op,keys,body)=>op==='accrualTypes'?{accrual_types:[]}:{accruals:live&&body.date===new Date(Date.now()+10800000).toISOString().slice(0,10)?[{date:body.date,accrual_id:'sale1',total_amount:{currency:'RUB',amount:'170'},posting:{posting_number:'o1',products:[{offer_id:'test',quantity:2,commission:{sale_price:{currency:'RUB',amount:'200'},sale_amount:{currency:'RUB',amount:'0'},commission:{currency:'RUB',amount:'-30'}}}]}}]:[],last_id:''}
const events=[]
const moscowDay=new Date(Date.now()+10800000).toISOString().slice(0,10)
let tick=Date.parse(moscowDay+'T07:00:00+03:00')
const nextPoll=()=>({now:tick+=600000})
const run=async(send=e=>events.push(e))=>cycle(storage?JSON.parse(storage):db,keys,s=>{storage=s;return true},send,read,api,undefined,nextPoll())
assert.deepEqual(await run(),{errors:[],sent:0})
live=true
assert.equal((await run(()=>{throw Error()})).sent,0)
assert.deepEqual(await run(),{sent:4,errors:[]})
assert.equal((await run()).sent,0)
assert.deepEqual(events.map(e=>e.source).sort(),['ozon-buyout','ozon-fbs','wb-buyout','wb-fbw'])
assert.equal(events.find(e=>e.source==='ozon-buyout').lines[0].price,249)
const payload={...events[0],lines:Array(30).fill(events[0].lines[0])}
const {message}=packet(phone,payload)
assert.ok(JSON.stringify(message.data).length<4096)
const bytes=Buffer.from(message.data.box,'base64')
const c=createDecipheriv('aes-256-gcm',Buffer.from(phone.key,'base64'),bytes.subarray(0,12))
c.setAuthTag(bytes.subarray(-16))
const restored=JSON.parse(Buffer.concat([c.update(bytes.subarray(12,-16)),c.final()]))
assert.equal(restored.units,30*payload.lines[0].quantity)
assert.equal(restored.positions,30)
let calls=0
const send=sender({phone,service},async(url,o)=>{calls++;return Response.json(url.includes('oauth2')?{access_token:'dummy'}:{name:'ok'})})
await send(events[0]);await send(events[1]);assert.equal(calls,3)
console.log('PASS · WB + Ozon · orders, buyouts, retry, dedup, account, encrypted payload, FCM mock')
import {spawnSync} from 'node:child_process'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
const installed=process.env.APP_PATH ? process.env.APP_PATH+'/Contents/Resources/server.mjs' : fileURLToPath(new URL('./build/server.mjs',import.meta.url))
const runInstalled=spawnSync('/opt/homebrew/bin/node',[installed,'check'],{input:JSON.stringify({keys,service,phone:{...phone,account:'wrong'}}),encoding:'utf8',env:{HOME:homedir(),PATH:'/usr/bin:/bin'}})
assert.equal(runInstalled.status,0)
assert.match(runInstalled.stdout,/Проверьте ключи/)
assert.equal(runInstalled.stderr,'')
console.log('PASS · сервер из сборки отклоняет несовпадающий кабинет до начала опроса')
import {reason,delay,monitoredRead} from './build/server.mjs'
assert.equal(reason(Error('API WB · HTTP 401. Sensitive text')),'HTTP 401 · проверьте ключ')
assert.equal(reason(Error('unknown sensitive text')),'ошибка обработки данных')
assert.equal(delay(new Headers({'retry-after':'90'})),90)
assert.equal(delay(new Headers({'X-Ratelimit-Retry':'3600'})),3600)
let snapshot,requests=0
const rejected=async(op,k,b,fetcher)=>{
 const r=await fetcher('https://example.invalid')
 throw Error('private data '+r.status)
}
const transport=async()=>{requests++;return new Response('private data',{status:429,headers:{'X-Ratelimit-Retry':'900'}})}
const first=monitoredRead(rejected,{},s=>snapshot=s,transport)
await assert.rejects(first('wbReportSales',keys,{}),e=>e.status===429)
const second=monitoredRead(rejected,JSON.parse(snapshot),()=>{},transport)
await assert.rejects(second('wbReportSales',keys,{}),e=>e.wait)
assert.equal(requests,1)
const statuses={}
const db2=JSON.parse(storage)
db2.salesAfter=Date.now()+900000
await cycle(db2,keys,()=>true,()=>{},read,api,(m,ok,message)=>statuses[m]={ok,message})
assert.equal(statuses.wb.ok,false);assert.equal(statuses.ozon.ok,true)
assert.match(statuses.wb.message,/429/);assert.equal(statuses.firebase,undefined)
let dry
await sender({phone,service},async(url,o)=>{if(url.includes('oauth2'))return Response.json({access_token:'dummy'});dry=JSON.parse(o.body);return Response.json({name:'ok'})})(null)
assert.equal(dry.validate_only,true);assert.equal(dry.message.token,phone.token)
console.log('PASS · redaction, 429 backoff across restart, WB/Ozon isolation, FCM validation')

const {thumbnail}=await import('./build/server.mjs')
const offline=async()=>{throw Error('offline')}
for(const address of ['http://cdn.ozone.ru/a','https://cdn.ozone.ru.invalid/a','https://a@cdn.wb.ru/p']){
 await assert.rejects(thumbnail(address,offline,'unused'),/photo/)
}
await assert.rejects(thumbnail('https://cdn.ozone.ru/product',async()=>Response.redirect('https://other.invalid/a'),'unused'),/photo/)
assert.equal(await thumbnail('https://a.wb.ru/1',async()=>new Response(new Uint8Array(4194305)),'unused'),undefined)
function restore(event){
 const bytes=Buffer.from(packet(phone,event).message.data.box,'base64')
 const cipher=createDecipheriv('aes-256-gcm',Buffer.from(phone.key,'base64'),bytes.subarray(0,12))
 cipher.setAuthTag(bytes.subarray(-16))
 return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]))
}
for(const event of events){
 const preview=Buffer.alloc(1340,42).toString('base64')
 const received=restore({...event,preview})
 assert.equal(received.preview,preview)
 assert.equal(received.lines[0].imageUrl,event.lines[0].imageUrl)
 assert.equal(received.source,event.source)
 assert.equal(restore({...event,preview:preview.repeat(3)}).preview,undefined)
}
if(process.env.WORKSHOP_PREVIEW){
 const fs=await import('node:fs')
 const sample=fs.readFileSync(process.env.TEST_PNG)
 const result=await thumbnail('https://cdn.ozone.ru/sample',async()=>new Response(sample))
 const jpg=Buffer.from(result,'base64')
 assert.ok(jpg.length<=1340 && jpg[0]===255 && jpg[1]===216)
 assert.equal(await thumbnail('https://a.wb.ru/1',async()=>new Response('invalid')),undefined)
 console.log('PASS · Swift JPEG',jpg.length)
}
console.log('PASS · encrypted WB/Ozon order and buyout previews, payload budget, CDN checks')

const longUrl='https://cdn.ozone.ru/'+('x'.repeat(980))
const big={...events[0],lines:[{...events[0].lines[0],imageUrl:longUrl}],preview:Buffer.alloc(1340,7).toString('base64')}
assert.equal(restore(big).preview,big.preview)
assert.equal(restore({...big,preview:undefined}).lines[0].imageUrl,longUrl)

// Accrual without offer_id, posting number or any locally known order.
const {resolveBuyoutProducts}=await import('./build/server.mjs')
const skuOnlyDb={orderSnapshots:[],products:[],alertsSince:Date.now()}
const ozonKeys={ozonClient:'42',ozonKey:'fake'}
let sold=false,infoCalls=0
const delivered=[]
const mockApi=async(market,op,credentials,body)=>{
 assert.equal(market,'ozon')
 if(op==='accrualTypes')return {accrual_types:[]}
 if(op==='info'){
  infoCalls++
  assert.deepEqual(body.sku,['77881'])
  assert.deepEqual(body.offer_id,[])
  return {items:[
   {sku:999,offer_id:'77881',name:'Не тот товар',primary_image:['https://cdn1.ozone.ru/other.jpg']},
   {sku:555,sources:[{sku:77881}],offer_id:'MINT-7',name:'Подставка',primary_image:['https://cdn1.ozone.ru/mint.jpg']}
  ]}
 }
 assert.equal(op,'accrualDay')
 const date=new Date(Date.now()+10800000).toISOString().slice(0,10)
 const product={sku:77881,quantity:2,commission:{sale_price:{currency:'RUB',amount:'200'},commission:{currency:'RUB',amount:'-30'}}}
 return {accruals:sold&&body.date===date?[{date,accrual_id:'synthetic',total_amount:{currency:'RUB',amount:'170'},posting:{products:[product]}}]:[],last_id:''}
}
const runSku=()=>cycle(skuOnlyDb,ozonKeys,()=>true,e=>delivered.push(restore(e)),async()=>({postings:[],has_next:false}),mockApi)
assert.deepEqual(await runSku(),{sent:0,errors:[]})
sold=true
assert.deepEqual(await runSku(),{sent:1,errors:[]})
assert.deepEqual(await runSku(),{sent:0,errors:[]})
assert.equal(infoCalls,1)
const [resolved]=delivered[0].lines
assert.equal(resolved.sku,'MINT-7')
assert.equal(resolved.name,'Подставка')
assert.equal(resolved.imageUrl,'https://cdn1.ozone.ru/mint.jpg')
assert.equal(resolved.quantity,2)
assert.equal(resolved.price,100)
assert.equal(delivered[0].fromReport,true)
assert.equal(delivered[0].source,'ozon-buyout')
const fakeEvent=()=>({market:'ozon',item:{sku:'77881'},row:{sku:'77881',price:100}})
const history={orderSnapshots:[{source:'ozon-fbo',rows:[{sku:'MINT-7',ozonSku:'77881',name:'Подставка',price:300}]}]}
const fallback=fakeEvent()
await resolveBuyoutProducts([fallback],history,[],ozonKeys,offline)
assert.equal(fallback.row.sku,'MINT-7')
assert.equal(fallback.row.price,100)
history.orderSnapshots[0].rows.push({sku:'RED-5',ozonSku:'77881'})
const ambiguous=fakeEvent()
await resolveBuyoutProducts([ambiguous],history,[],ozonKeys,offline)
assert.equal(ambiguous.row.sku,'SKU Ozon 77881')
const wbMissing={market:'wb',sale:'S1',item:{},row:{sku:''}}
await resolveBuyoutProducts([wbMissing],{},[{saleID:'S1',nmId:42}],keys,async()=>({cards:[
 {nmID:42,vendorCode:'TEST-WB',title:'Тест',photos:[{big:'https://basket-01.wbbasket.ru/test.jpg'}]}
]}))
assert.equal(wbMissing.row.sku,'TEST-WB')
assert.equal(wbMissing.row.imageUrl,'https://basket-01.wbbasket.ru/test.jpg')
console.log('PASS · SKU only, matching by source, exact product, original amount, dedup, offline fallback, ambiguous history, WB nmId')

// Five recipients share polling. Pending delivery follows tokens even after slot changes.
{
 const {fanout,recipients}=await import('./build/server.mjs')
 const all=Array.from({length:6},(_,i)=>({...phone,token:'synthetic-device-'+i,key:randomBytes(32).toString('base64')}))
 const five=all.slice(0,5)
 const cfg=devices=>({keys,service,phone:{devices}})
 for(let n=1;n<=5;n++)assert.deepEqual(recipients(cfg(all.slice(0,n))),all.slice(0,n))
 for(const invalid of [[],all,[...five.slice(0,4),five[0]],[...five.slice(0,4),{...five[4],account:'wrong'}]]){
  assert.throws(()=>recipients(cfg(invalid)))
 }
 for(const [list,code] of [[five,0],[all,1]]){
  const res=spawnSync(process.execPath,['build/server.mjs','validate'],{input:JSON.stringify(cfg(list)),encoding:'utf8'})
  assert.equal(res.status,code)
 }
 let snapshot
 const write=s=>{snapshot=s;return true}
 const event={source:'ozon-fbs',id:'synthetic-five'}
 const data={orderOutbox:[{key:event.source+':'+event.id}]}
 const calls=[]
 const first=fanout(five,data,write,p=>async e=>{
  calls.push(p.token)
  if(e?.source!=='test'&&[five[1],five[4]].includes(p))throw Error('FCM 503')
 })
 await first.send({source:'test'},4)
 assert.deepEqual(calls,[five[4].token])
 await assert.rejects(first.send({source:'test'},5),/phone/)
 assert.equal(snapshot,undefined)
 calls.length=0
 assert.equal(await first.send(event),false)
 assert.deepEqual(calls,five.map(p=>p.token))
 first.prune()
 assert.ok(five.every(p=>!snapshot.includes(p.token)&&!snapshot.includes(p.key)))
 const restored=JSON.parse(snapshot)
 assert.equal(Object.values(restored.phonePending)[0].length,2)
 const retry=[]
 // Remove a failed recipient, add a new one and move the other failed recipient to slot 1.
 const next=fanout([five[4],five[0],five[2],five[3],all[5]],restored,write,p=>async()=>retry.push(p.token))
 assert.equal(await next.send(event),true)
 assert.deepEqual(retry,[five[4].token])
 restored.orderOutbox=[]
 next.prune()
 assert.deepEqual(JSON.parse(snapshot).phonePending,{})
 console.log('PASS · five phones, limits, target #5 and retries after restart, removal and replacement')
}

// Two phones, including upgrade from a single legacy registration.
{
 const {fanout,recipients}=await import('./build/server.mjs')
 const other={...phone,token:'second',key:randomBytes(32).toString('base64')}
 const devices=[phone,other]
 const cfg=list=>({keys,service,phone:{devices:list}})
 assert.deepEqual(recipients({keys,service,phone}),[phone])
 assert.deepEqual(recipients(cfg(devices)),devices)
 for(const bad of [phone,{...other,project:'wrong'},{...other,account:'wrong'},{...other,key:'bad'}]){
  assert.throws(()=>recipients(cfg([phone,bad])))
 }
 for(const [list,code] of [[devices,0],[[phone,phone],1],[[phone,{...other,account:'wrong'}],1]]){
  const res=spawnSync(process.execPath,['build/server.mjs','validate'],{input:JSON.stringify(cfg(list)),encoding:'utf8'})
  assert.equal(res.status,code)
  assert.ok(!res.stdout.includes(phone.token))
 }
 const counts=[[],[]]
 let snapshot
 const write=s=>{snapshot=s;return true}
 const checkBoth=async bad=>{
  const data=snapshot?JSON.parse(snapshot):{orderSnapshots:[],products:db.products,alertsSince:Date.now()-40000}
  const group=fanout(devices,data,write,p=>async e=>{
   const i=devices.indexOf(p)
   if(bad===i)throw Error('FCM 404')
   const m=packet(p,e).message
   assert.equal(m.token,p.token)
   const buf=Buffer.from(m.data.box,'base64')
   const dec=createDecipheriv('aes-256-gcm',Buffer.from(p.key,'base64'),buf.subarray(0,12))
   dec.setAuthTag(buf.subarray(-16))
   const restored=JSON.parse(Buffer.concat([dec.update(buf.subarray(12,-16)),dec.final()]))
   assert.equal(restored.id,e.id)
   counts[i].push(e.source)
  })
  const result=await cycle(data,keys,write,group.send,read,api,undefined,nextPoll())
  group.prune()
  assert.ok(!snapshot.includes(other.key))
  return result
 }
 for(const bad of [0,1]){
  counts.forEach(a=>a.length=0);snapshot=null;live=false
  await checkBoth();live=true
  assert.equal((await checkBoth(bad)).sent,0)
  assert.equal(counts[bad].length,0)
  assert.equal(counts[1-bad].length,4)
  assert.equal(Object.keys(JSON.parse(snapshot).phonePending).length,4)
  assert.equal((await checkBoth()).sent,4)
  assert.equal((await checkBoth()).sent,0)
  for(const a of counts)assert.deepEqual(a.sort(),['ozon-buyout','ozon-fbs','wb-buyout','wb-fbw'])
  assert.deepEqual(JSON.parse(snapshot).phonePending,{})
 }
 let active=0,peak=0
 const probes=[]
 const mock=fanout(devices,{},()=>{throw Error('probe must not persist')},p=>async()=>{
  probes.push(p.token);active++;peak=Math.max(peak,active)
  await new Promise(resolve=>setTimeout(resolve,5));active--
 })
 await mock.send({source:'test'},1)
 assert.deepEqual(probes,[other.token])
 await mock.send({source:'test'})
 assert.equal(peak,2)
 await mock.send(null)
 assert.equal(probes.length,5)
 console.log('PASS · two phones, concurrent send, per-phone encryption, isolated failures and retries on restart, single/all tests, legacy and duplicate validation')
}

{
 const {nextStatistics,publishLive}=await import('./build/server.mjs')
 const stamp=t=>Date.parse(moscowDay+'T'+t+':00+03:00')
 assert.equal(nextStatistics(stamp('06:55')),stamp('07:00'))
 assert.equal(nextStatistics(stamp('00:10')),stamp('00:30'))
 assert.equal(nextStatistics(stamp('07:00')),stamp('07:10'))
 let data={orderSnapshots:[],products:[],alertsSince:Date.now()+3600000}
 let current,previous,stats=0,fbw=0,fbs=0,oz=0,blocked=false
 const raw=async(op,k,b)=>{
  const report={srid:'r',supplierArticle:'synthetic',date:moscowDay+'T01:00:00',lastChangeDate:moscowDay+'T02:00:00',priceWithDisc:133,finishedPrice:129,
   customer:'discard_me',phone:'discard_me',address:{value:'discard_me'}}
  switch(op){
  case 'wbReportSales':
   assert.equal(b.flag,0)
   assert.equal(b.dateFrom,new Date(Date.parse(moscowDay)-6*86400000).toISOString().slice(0,10)+'T00:00:00')
   stats++
   if(blocked)throw Object.assign(Error('discard_me'),{status:429,retryAfterMs:900000})
   return [{...report,saleID:'S00'}]
  case 'wbReportOrders':
   fbw++
   assert.equal(b.flag,0)
   assert.equal(b.dateFrom.slice(0,10),new Date(Date.parse(moscowDay)-6*86400000).toISOString().slice(0,10))
   return [report]
  case 'wbOrders':
   fbs++
   return {orders:[{id:3,price:20000,currencyCode:643,createdAt:moscowDay+'T03:00:00Z',article:'synthetic',rid:'fbs',name:'discard_me',address:'discard_me'}]}
  case 'wbStatuses':return {orders:[{id:3,supplierStatus:'new',wbStatus:'waiting',phone:'discard_me'}]}
  case 'ozonFbo':return {postings:[],has_next:false}
  case 'ozonFbs':
   oz++
   return {postings:[{posting_number:'o1',customer:'discard_me',created_at:moscowDay+'T01:00:00Z',status:'cancelled',products:[{offer_id:'a',price:'23',quantity:1},{offer_id:'b',price:'3',quantity:2}]}],has_next:false}
  default:throw Error(op)
  }
 }
 const notes=[]
 const poll=async t=>{
  data=structuredClone(data)
  return cycle(data,keys,()=>true,()=>{},raw,api,(...entry)=>notes.push(entry),{now:stamp(t),publish:async s=>{
   current=structuredClone(s)
   return {bytes:444}
  }})
 }
 await poll('07:00')
 assert.equal(current.parts.ozonDays.rows.length,7)
 assert.deepEqual(current.parts.wbStatuses.rows,[{id:3,supplierStatus:'new',wbStatus:'waiting'}])
 assert.equal(current.parts.wbReportSales.rows[0].priceWithDisc,133)
 assert.equal(current.parts.wbOrders.rows[0].rid,'fbs')
 assert.ok(!JSON.stringify(current).includes('discard_me'))
 assert.ok(notes.some(([key,ok,msg])=>key==='live'&&ok&&msg.includes('444')))
 assert.equal(current.parts['ozon-fbs'].rows.length,2)
 assert.equal(current.parts['ozon-fbs'].rows.reduce((total,row)=>total+row.quantity*row.price,0),29)
 previous=current
 for(const t of ['07:02','07:04','07:06','07:08'])await poll(t)
 assert.deepEqual([fbs,oz,stats,fbw],[5,5,1,1])
 assert.deepEqual(current.parts.wbReportSales,previous.parts.wbReportSales)
 blocked=true
 await poll('07:10')
 assert.deepEqual([fbs,oz,stats,fbw],[6,6,2,2])
 assert.equal(current.errors.wbReportSales,429)
 assert.deepEqual(current.parts.wbReportSales,previous.parts.wbReportSales)
 assert.ok(!JSON.stringify(notes).includes('discard_me'))
 await poll('07:20')
 assert.deepEqual([fbs,oz,stats,fbw],[7,7,2,3])
 assert.equal(current.errors.wbReportSales,429)
 let savedDoc
 const upload=async(url,settings)=>{
  if(url.includes('oauth2'))return Response.json({access_token:'synthetic'})
  if(url.endsWith(':commit')){
   savedDoc=JSON.parse(settings.body).writes[0].update
   assert.ok(!JSON.stringify(savedDoc).includes('synthetic'))
   return Response.json({writeResults:[{}]})
  }
  assert.ok(url.endsWith(savedDoc.name))
  assert.equal(settings.headers?.Authorization,undefined)
  return Response.json(savedDoc)
 }
 const releaseService={...service,project_id:'masterskaya-513511'}
 const result=await publishLive(keys,current,releaseService,upload)
 assert.equal(result.bytes,savedDoc.fields.box.stringValue.length)
 assert.ok(result.bytes>40)
 assert.ok(events.every(e=>!('summary' in e)&&!('summary' in restore(e))))
 console.log('PASS · live 7 days, redaction, 2/10/20 min, per-operation 429, prior snapshot, bundled zip + Firestore write/read mock')
}
{
 const effect=restore({...big,summary:{unused:'x'.repeat(3200)}})
 assert.equal(effect.summary,undefined)
 assert.equal(effect.preview,big.preview)
 assert.deepEqual(effect.lines,restore({...big,summary:undefined}).lines)
 // A failed cloud update leaves delivery available to both phones.
 const state={orderSnapshots:[],products:db.products,alertsSince:Date.now()-40000}
 const seen=[]
 const notes=[]
 const failingPoll=()=>cycle(state,keys,()=>true,e=>seen.push(restore(e)),read,api,(...args)=>notes.push(args),{
  ...nextPoll(),publish:async()=>{throw Object.assign(Error('discard_me'),{status:403})}
 })
 live=false
 await failingPoll()
 live=true
 assert.deepEqual(await failingPoll(),{sent:4,errors:['Данные']})
 assert.equal(seen.length,4)
 assert.ok(seen.every(e=>!('summary' in e)))
 assert.ok(!JSON.stringify(notes).includes('discard_me'))
 assert.ok(notes.some(([id,ok,label])=>id==='live'&&!ok&&label.includes('HTTP 403')))
 console.log('PASS · oversized summary cannot evict images, cloud failure does not suppress notifications')
}
for(const original of events){
 const preview=Buffer.alloc(64,7).toString('base64')
 const event={...original,preview}
 const extra={summary:{days:[1]},snapshot:'discard_me',unexpected:'discard_me',epoch:7}
 const dirty={...event,...extra,lines:event.lines.map(line=>({...line,...extra}))}
 const before=structuredClone(dirty)
 const {sent,...actual}=restore(dirty)
 const {sent:earlier,...expected}=restore(event)
 assert.deepEqual(actual,expected)
 assert.deepEqual(dirty,before)
 assert.equal(actual.preview,preview)
 assert.ok(Object.keys(actual).every(k=>['source','id','total','fromReport','orderedAt','dateLabel','positions','units','lines','preview'].includes(k)))
 assert.ok(actual.lines.every(line=>Object.keys(line).every(k=>['sku','name','price','currency','quantity','imageUrl'].includes(k))))
 const malformed=restore({...dirty,total:extra,preview:extra,lines:[{...dirty.lines[0],imageUrl:extra,price:extra}]})
 assert.ok(!JSON.stringify(malformed).includes('discard_me'))
 dirty.lines[0].sku='changed'
 dirty.lines[0].price=321
 const changed=restore(dirty)
 assert.equal(changed.lines[0].sku,'changed')
 assert.equal(changed.lines[0].price,321)
}
console.log('PASS · event-only encrypted notices, field allowlist, preview and line changes')
