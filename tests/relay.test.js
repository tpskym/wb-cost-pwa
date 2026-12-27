import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createCipheriv,randomBytes} from 'node:crypto'
import {zipSync} from 'fflate'
import {enableRelay,relayRead,setDesktopDirect,desktopDirect,reportSlot} from '../relay.js?v=0.2.587'
import {marketRequest,uploadWBPhoto} from '../marketplace-api.js'
const key={wbToken:'synthetic',ozonClient:'42',ozonKey:'example'}
const sha=s=>createHash('sha256').update(s).digest()
const secret=sha('workshop:live:v1\nsynthetic\n42\nexample').toString('hex')
const idFor=name=>sha('prepared:'+secret+':'+name).toString('hex')
function sealed(id,entry){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',sha('box:'+secret),iv)
 c.setAAD(Buffer.from(id))
 return Buffer.concat([iv,c.update(zipSync({data:Buffer.from(JSON.stringify(entry))})),c.final(),c.getAuthTag()]).toString('base64')
}
test('only the desktop can opt in to direct reads, Firebase never receives a write or seller credentials',async t=>{
 const store=new Map()
 global.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
 enableRelay(()=>key)
 const name='catalog-wb-pricesAll',id=idFor(name),at=Date.now(),fields=new Map()
 const entry={v:1,name,at,data:{rows:[{nmID:77}]}}
 const box=sealed(id,entry)
 fields.set(id,sealed(id,{v:1,name,at,chunks:2,bank:0}))
 fields.set(idFor(name+':0:0'),box.slice(0,81))
 fields.set(idFor(name+':0:1'),box.slice(81))
 let gets=0,direct=0
 t.mock.method(global,'fetch',async(url,o)=>{
  assert.match(url,/^https:\/\/firestore\.googleapis\.com\/v1\/projects\/masterskaya-513511\/databases\/\(default\)\/documents\/live\/[a-f0-9]{64}$/)
  assert.equal(o.method,'GET');assert(!o.headers&&!o.body)
  gets++
  const value=fields.get(url.split('/').pop())
  return value?Response.json({fields:{box:{stringValue:value}}}):new Response('',{status:403})
 })
 const api=async()=>{direct++;return Response.json({data:{listGoods:[]}})}
 const read=()=>marketRequest('wb','pricesAll',key,{offset:0},api)
 assert.equal((await read()).data.listGoods[0].nmID,77)
 assert.equal(gets,3)
 await assert.rejects(marketRequest('wb','list',key,{},api),/Сервер/)
 await assert.rejects(marketRequest('wb','setPrice',key,{},api),/изменения/)
 await assert.rejects(uploadWBPhoto(key,1,1,{},api),/изменения/)
 assert.equal(direct,0)
 setDesktopDirect(true)
 await read()
 assert.equal(direct,1)
 global.Android={liveKey:()=>secret}
 enableRelay(()=>({}),{mobile:true})
 assert(!desktopDirect())
 assert.throws(()=>setDesktopDirect(true))
 await read()
 assert.equal(direct,1)
 assert.equal(reportSlot('orders-wb-2026-02'),reportSlot('orders-wb-2024-01'))
})
