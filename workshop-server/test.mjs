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
const run=async(send=e=>events.push(e))=>cycle(storage?JSON.parse(storage):db,keys,s=>{storage=s;return true},send,read,api)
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
const installed=new URL('./build/server.mjs',import.meta.url).pathname.replaceAll('%20',' ')
const runInstalled=spawnSync('/opt/homebrew/bin/node',[installed,'check'],{input:JSON.stringify({keys,service,phone:{...phone,account:'wrong'}}),encoding:'utf8',env:{HOME:homedir(),PATH:'/usr/bin:/bin'}})
assert.equal(runInstalled.status,0)
assert.match(runInstalled.stdout,/Проверьте ключи/)
assert.equal(runInstalled.stderr,'')
console.log('PASS · собранный сервер отклоняет несовпадающий кабинет до начала опроса')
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
