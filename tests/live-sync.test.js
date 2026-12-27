import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,createCipheriv} from 'node:crypto'
import {zipSync} from 'fflate'
import {readLive,enableLive,peekLive,resetLive} from '../live-sync.js'

const keys={wbToken:'synthetic-wb',ozonClient:'42',ozonKey:'synthetic-ozon'}
const sha=s=>createHash('sha256').update(s).digest()
const secret=sha('workshop:live:v1\nsynthetic-wb\n42\nsynthetic-ozon').toString('hex')
const id=sha('read:'+secret).toString('hex')
const now=Date.now(),today=new Date(now).toISOString().slice(0,10)
const data={version:1,at:now,from:today,today,parts:{wbOrders:{at:now,from:today,rows:[{sku:'demo-article'}]}}}
function box(snapshot){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',sha('box:'+secret),iv)
 cipher.setAAD(Buffer.from(id))
 const zip=zipSync({data:Buffer.from(JSON.stringify(snapshot))})
 return {fields:{box:{stringValue:Buffer.concat([iv,cipher.update(zip),cipher.final(),cipher.getAuthTag()]).toString('base64')}}}
}
const storage=new Map()
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}})
test('server disabled by default, unlinked direct mode and coalesced read for linked devices',async()=>{
 let calls=0
 globalThis.fetch=async()=>{calls++;return new Response(null,{status:403})}
 assert.equal(await readLive(keys),null)
 assert.equal(calls,0)
 enableLive()
 assert.equal(await readLive(keys),null)
 resetLive()
 globalThis.fetch=async(url,options)=>{
  calls++
  assert.equal(options.credentials,'omit')
  assert.equal(options.redirect,'error')
  assert.equal(options.headers,undefined)
  assert.equal(url,'https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/'+id)
  return Response.json(box(data))
 }
 const results=await Promise.all(Array.from({length:10},()=>readLive(keys)))
 assert.deepEqual(results[0],data)
 assert.equal(calls,2)
 assert.deepEqual(peekLive(),data)
 assert.doesNotMatch(JSON.stringify([...storage]),/demo-article|synthetic-/)
 globalThis.Android={liveKey:()=>secret}
 resetLive()
 assert.deepEqual(await readLive({}),data)
 delete globalThis.Android
})
test('saved snapshot survives outage, invalid response and older publication, never crosses accounts',async()=>{
 for(const bad of [null,{fields:{box:{stringValue:'broken'}}},box({...data,at:now-60000})]){
  resetLive()
  globalThis.fetch=async()=>bad?Response.json(bad):new Response(null,{status:503})
  assert.deepEqual(await readLive(keys),{...data,offline:true})
 }
 globalThis.fetch=async()=>new Response(null,{status:403})
 assert.equal(await readLive({...keys,ozonKey:'different'}),null)
 assert.equal(peekLive(),undefined)
 storage.delete('workshop-live-v1-'+id)
 await assert.rejects(readLive(keys),/Нет связи/)
})
test('required reader never returns the unlinked fallback, including after a push and on a new account',async()=>{
 storage.clear()
 resetLive()
 globalThis.fetch=async()=>new Response(null,{status:403})
 assert.equal(await readLive(keys),null)
 enableLive({required:true})
 // Neither the previous optional miss nor a second initialisation may disable strict mode.
 enableLive()
 await assert.rejects(readLive(keys),/Firebase/)
 globalThis.Android={liveKey:()=>''}
 await assert.rejects(readLive({}),/Firebase/)
 globalThis.Android={liveKey:()=>secret}
 globalThis.fetch=async()=>Response.json(box(data))
 assert.deepEqual(await readLive({}),data)
 resetLive()
 globalThis.fetch=async()=>{throw Error('offline')}
 assert.deepEqual(await readLive({}),{...data,offline:true})
 globalThis.Android={liveKey:()=>'a'.repeat(64)}
 await assert.rejects(readLive({}),/Firebase/)
 assert.equal(peekLive(),undefined)
 delete globalThis.Android
})
