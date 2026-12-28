import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {generateKeyPairSync,randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
global.fetch=()=>{throw Error('Network disabled for fixtures')}
const {reportStore,archiveLive}=await import('./build/server.mjs')
const keys={wbToken:'synthetic',ozonClient:'42',ozonKey:'for-test'}
const service={project_id:'masterskaya-513511',client_email:'test@example.invalid',private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}
const dir=mkdtempSync(tmpdir()+'/store-'),root=dir+'/archive'
let unavailable=false,writes=0,damage=false
const db=new Map()
async function fetcher(url,opts){
 if(unavailable)return new Response('',{status:503})
 if(url.includes('oauth2.'))return Response.json({access_token:'test'})
 if(url.endsWith(':commit')){
  const batch=JSON.parse(opts.body).writes
  for(const row of batch){db.set(row.update.name,row.update);writes++}
  return Response.json({writeResults:batch.map(()=>({}))})
 }
 const doc=db.get(url.split('/v1/')[1])
 if(!doc)return new Response('',{status:404})
 return Response.json(damage?{}:{...doc,updateTime:'2026-01-01T00:00:00Z'})
}
try{
 const config={keys,service},store=reportStore(config,undefined,{root,fetcher})
 const name='catalog-ozon-prices'
 const row={sku:'demo-archive-private-marker',sample:randomBytes(800000).toString('base64')}
 await store.save(name,row)
 assert(writes>=3)
 assert(store.load(name).sample===row.sample)
 assert.equal(reportStore({...config,keys:{wbToken:'other'}},undefined,{root,fetcher}).load(name),null)
 const prior=readdirSync(root).find(x=>x.endsWith('.cache'))
 const old=readFileSync(root+'/'+prior)
 // Four-letter fragments occur by chance in megabytes of Base64.
 assert(!old.includes(row.sku))
 unavailable=true
 await assert.rejects(store.save(name,{sku:'queued'}))
 assert.deepEqual(readFileSync(root+'/'+prior),old)
 const restart=reportStore(config,undefined,{root,fetcher})
 assert.equal(restart.load(name).sku,'queued')
 unavailable=false;damage=true
 assert.equal((await restart.retry()).length,1)
 assert.deepEqual(readFileSync(root+'/'+prior),old)
 damage=false
 assert.deepEqual(await restart.retry(),[])
 assert.equal(readdirSync(root).filter(x=>x.endsWith('.pending')).length,0)
 console.log('PASS chunks, account separation, local first, verified retry after restart')
 const data={today:'2026-03-01',at:Date.now(),parts:{wbOrders:{rows:[]}},errors:{}}
 assert(await archiveLive(keys,data,service,{root,fetcher}))
 assert(!await archiveLive(keys,data,service,{root,fetcher}))
 assert(!await archiveLive(keys,{...data,errors:{wbOrders:429}},service,{root,fetcher}))
 const first='finance-wb-2024-01',later='finance-wb-2026-02'
 await store.save(first,{value:1})
 await store.save(later,{value:2})
 assert.equal(store.load(first),null)
 assert.equal(store.load(later).value,2)
 await assert.rejects(store.save(first,{value:3}))
 assert.equal(JSON.parse(readFileSync(dir+'/archive-status.json')).cloudLimit,1073741824)
 console.log('PASS archive deduplication, bounded monthly slots, old month cannot displace new one')
}finally{rmSync(dir,{recursive:true,force:true})}
