import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {pacedFetch,retryDelay} from './rate.mjs'
import {prepareAnalytics,prepareFinance} from './build/server.mjs'
const root=fs.mkdtempSync(tmpdir()+'/pace-')
let time=Date.parse('2026-07-14T10:00:00Z')
const minute=60000
const opts={root,now:()=>time,pause:async ms=>{time+=ms}}
const hdr=new Headers({'Retry-After':new Date(time+40*minute).toUTCString(),'X-RateLimit-Retry':'60','X-RateLimit-Reset':String(time/1000+3600)})
assert.equal(retryDelay(hdr,time),3600000)
assert.equal(retryDelay(new Headers({'retry-after':'120'}),time),120000)
const oz='https://api-seller.ozon.ru/v1/analytics/data',wb='https://statistics-api.wildberries.ru/api/v1/supplier/orders'
let contacts=0,status=429
const net=async()=>{contacts++;return Response.json({},{status})}
const worker=()=>pacedFetch('one',net,opts)
try{
 await worker()(oz)
 for(let n=0;n<10;n++)assert.equal((await worker()(oz+'?id='+n)).status,429)
 assert.equal(contacts,1)
 time+=30*minute
 await worker()(oz)
 time+=59*minute
 await worker()(oz)
 assert.equal(contacts,2)
 status=200
 await worker()(wb)
 await worker()(wb)
 await worker()(oz.replace('analytics/data','returns/list'))
 await pacedFetch('two',net,opts)(oz)
 assert.equal(contacts,5)
 time+=minute
 await worker()(oz)
 await worker()(oz)
 assert.equal(contacts,7)
 await worker()('https://firestore.googleapis.com/x')
 await worker()('https://firestore.googleapis.com/x')
 assert.equal(contacts,9)
 const stats=wb.replace('/orders','/sales')
 let fired=0
 const mock=async()=>{fired++;return Response.json({},{status:429,headers:hdr})}
 const check=()=>pacedFetch('same',mock,{root,now:()=>Date.parse('2026-07-14T10:00:00Z')})(stats)
 await Promise.all([check(),check()])
 assert.equal(fired,1)
 const files=fs.readdirSync(root)
 assert.ok(files.every(f=>/^[a-f0-9]{64}$/.test(f)))
 for(const f of files)assert.ok(Object.keys(JSON.parse(fs.readFileSync(root+'/'+f))).every(k=>['status','count','until'].includes(k)))
 console.log('PASS · shared cooldown, Retry-After, restart, concurrency, pagination, account and Firebase isolation')
}finally{fs.rmSync(root,{recursive:true,force:true})}
const keys={ozonClient:'42',ozonKey:'synthetic'}
const store={},save=(k,v)=>{store[k]=v},load=k=>store[k]
let calls=0
const today='2026-07-14'
const previous={cursor:9}
const finance=call=>prepareFinance({keys,today,previous,call,save,load})
assert.deepEqual((await finance(()=>{calls++;return {reports:[]}})).errors,[])
assert.ok(store['finance-index'].absent['2025-10'])
assert.equal(store['finance-ozon-2025-10'],undefined)
await prepareFinance({keys,today,previous:{...store['finance-index'],cursor:9},call:()=>{calls++;throw Error()},save,load})
assert.equal(calls,1)
const failed=await prepareFinance({keys,today,previous:{cursor:4},call:()=>{throw Object.assign(Error(),{status:429})},save,load})
assert.equal(failed.errors.length,1)
assert.ok(!store['finance-index'].checked['2026-03'])
const createLimited=await prepareFinance({keys,today,previous:{cursor:4},call:({op})=>{
 if(op==='npdRealizationList')return {reports:[{number:'test',from:'2026-03-01',to:'2026-03-31'}]}
 assert.equal(op,'npdRealizationCreate')
 throw Object.assign(Error(),{status:429})
},save,load})
assert.equal(createLimited.errors.length,1)
assert.ok(!store['finance-index'].checked['2026-03'])
console.log('PASS · empty historical month is not a zero, failed reads stay eligible')
const products=Array.from({length:350},(_,i)=>({ozonSku:String(i+1)}))
const fetched=new Set()
let attempts=0
for(let d=0;d<2;d++){
 const today='2026-07-'+(14+d)
 for(let i=0;i<75;i++){
  const call=async ({op,body})=>{
   if(op==='sellerInfo')return {}
   if(op==='productQueries'&&++attempts%3){
    for(const id of body.skus)fetched.add(id)
    return {queries:[]}
   }
   throw Object.assign(Error(),{status:429})
  }
  await prepareAnalytics({keys,today,previous:load('analytics-index'),call,products,save,load})
 }
 assert.equal(load('analytics-queries').to,'2026-07-'+(13+d))
}
assert.equal(fetched.size,350)
console.log('PASS · rotating search batches keep current dates, all 350 SKUs reached across two windows')
