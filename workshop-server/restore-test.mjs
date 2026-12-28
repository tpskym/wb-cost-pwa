import assert from 'node:assert/strict'
import {generateKeyPairSync,randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {guardReport} from './restore.mjs'

global.fetch=()=>{throw Error('Network disabled for fixtures')}
const {reportStore}=await import('./build/server.mjs')
const config={keys:{wbToken:'synthetic-demo'},
 service:{project_id:'masterskaya-513511',client_email:'test@example.invalid',
 private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}}
const dir=mkdtempSync(tmpdir()+'/restore-')
const cloud=new Map()
let now=Date.parse('2026-03-01'),seq=0,commits=0,reads=0,fail=0,race=false,drop=false
const version=()=>new Date(1700000000000+ ++seq).toISOString()
const fetcher=async(url,options)=>{
 if(url.includes('oauth2.'))return Response.json({access_token:'test'})
 if(url.endsWith(':commit')){
  const {writes}=JSON.parse(options.body),head=writes.at(-1),pre=head.currentDocument
  assert.ok(pre)
  const old=cloud.get(head.update.name)
  if(race){old.updateTime=version();race=false}
  if(old?pre.updateTime!==old.updateTime:pre.exists!==false)return new Response('',{status:409})
  for(const {update} of writes)cloud.set(update.name,{...update,updateTime:version()})
  commits++
  if(drop){drop=false;throw Error('connection lost')}
  return Response.json({writeResults:writes.map(()=>({}))})
 }
 reads++
 if(fail)return new Response('',{status:fail})
 const doc=cloud.get(url.split('/v1/')[1])
 return doc?Response.json(doc):new Response('',{status:404})
}
const charged={reads:0,bytes:0,writes:0}
const store=(folder,c=config,budget=(k,n)=>charged[k]+=n)=>reportStore(c,budget,{root:dir+'/'+folder+'/archive',fetcher,now:()=>now++})
const name='orders-ozonFbs-2026-02'
const values={from:'2026-02-01',to:'2026-02-28',rows:[{posting_number:'demo1'},{posting_number:'demo2'}],payload:randomBytes(790000).toString('base64')}
const copy=()=>JSON.stringify([...cloud].sort(([a],[b])=>a.localeCompare(b)))
try{
 const original=store('original')
 assert.equal(await original.restore(name),'absent')
 await original.save(name,values)
 assert.ok(cloud.size>=3)
 assert.equal(commits,1)
 const initial=copy()
 const clean=store('clean')
 assert.equal(await clean.restore(name),'restored')
 assert.deepEqual(clean.verified(name),values)
 assert.equal(charged.reads,reads)
 assert(charged.bytes>=values.payload.length)
 const previous=reads
 assert.equal(await clean.restore(name),'local')
 assert.equal(reads,previous)
 assert.equal(await store('clean',{...config,keys:{wbToken:'different'}}).restore(name),'absent')
 assert.equal(copy(),initial)
 await assert.rejects(store('budget',config,()=>{throw Object.assign(Error('quota'),{code:'budget'})}).restore(name),/quota/)
 console.log('PASS · exact report, atomic chunks, cache, budget, account boundary')

 const chunk=cloud.keys().next().value,record=cloud.get(chunk)
 cloud.delete(chunk)
 await assert.rejects(store('broken').restore(name))
 assert.equal(store('broken').verified(name),null)
 cloud.set(chunk,{...record,fields:{box:{stringValue:'broken'}}})
 await assert.rejects(store('broken').restore(name))
 assert.equal(store('broken').verified(name),null)
 cloud.set(chunk,record)
 fail=403
 const denied=store('denied')
 await assert.rejects(denied.restore(name),{status:403})
 await assert.rejects(denied.save(name,values))
 assert.equal(copy(),initial)
 fail=0
 assert.deepEqual(await denied.retry(),[])
 assert.deepEqual(denied.verified(name),values)
 const before=copy()
 const blank=store('blank')
 await assert.rejects(blank.save(name,{...values,rows:values.rows.slice(1)}),/incomplete/)
 assert.equal(copy(),before)
 assert.deepEqual(blank.verified(name),values)
 assert(readdirSync(dir+'/blank/archive').some(p=>p.endsWith('.conflict')))
 await assert.rejects(blank.save(name,{...values,from:'2026-02-02'}),/incomplete/)
 console.log('PASS · no write on damaged chunks, 403, stale or incomplete replacement')

 const content=()=>[...cloud.values()].map(x=>x.fields.box.stringValue)
 const v1=content()
 race=true
 await assert.rejects(blank.save(name,values))
 assert.deepEqual(content(),v1)
 assert.deepEqual(await blank.retry(),[])
 const prior=commits
 drop=true
 await assert.rejects(blank.save(name,values))
 assert.equal(commits,prior+1)
 assert.deepEqual(await store('blank').retry(),[])
 assert.equal(commits,prior+1)
 console.log('PASS · CAS rejects concurrent update, commit acknowledgement loss is idempotent')

 const protect=(name,data,after)=>assert.throws(()=>guardReport({name,data,at:1},{name,data:after,at:now}),/incomplete/)
 protect('orders-index',{today:'2026-03-01',ozonFbo:{'2026-02':15}},{today:'2026-03-01'})
 protect('analytics-index',{wb:{'2026-02-21':'2026-02-22'}},{wb:{}})
 protect('orders-accrualDay-2026-02',{days:{'2026-02-01':{rows:[],at:1}}},{days:{}})
 protect('finance-wb-2026-02',{rows:[{reportId:1}]},{rows:[]})
 protect('finance-docs-2026-02',{files:{demo:'ok'}},{files:{}})
 protect('analytics-ozon-2026-02',{'2026-02-02':{rows:[{sku:'a'}]}},{'2026-02-02':{rows:[{sku:'b'}]}})
 console.log('PASS · index and partition completeness')
}finally{rmSync(dir,{recursive:true,force:true})}
