import {desktopPacket,desktopUpdate,updateStore} from './update.mjs'
import {sender} from './build/server.mjs'
import {generateKeyPairSync,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
const tmp=fs.mkdtempSync(os.tmpdir()+'/workshop-updates-')
try{
 const store=()=>updateStore(tmp+'/main',tmp+'/backup','c'.repeat(64))
 const digest=createHash('sha256').update('ok').digest('hex')
 let v='0.2.592',now=1e9,broken=true,attempts=0,requests=0
 const get=async url=>{
  requests++
  assert.ok(url.startsWith('https://tpskym.github.io/wb-cost-pwa/'))
  return new Response(url.endsWith('all.bin')?(broken?'no':'ok'):'path:"boot-'+v+'-'+digest.slice(0,12)+'",size:4096,sha:"'+digest+'",length:2')
 }
 let calls=[]
 const targets=['a','b'].map(id=>({id:id.repeat(64),async send(event,value){
  assert.equal(event,null);assert.equal(value,v);calls.push(id)
  if(id==='b'&&!attempts++)throw Error()
 }}))
 async function run(){
  const {state,save}=store()
  return desktopUpdate(state,targets,save,get,now)
 }
 await assert.rejects(run,/package/);assert.deepEqual(calls,[])
 broken=false;await run();assert.equal(requests,2)
 now+=300000;assert.equal((await run()).failed,1)
 fs.rmSync(tmp+'/main',{recursive:true})
 now+=300000;assert.equal((await run()).accepted,1)
 fs.rmSync(tmp+'/backup',{recursive:true})
 now+=300000;await run();assert.deepEqual(calls,['a','b','b'])
 v='0.2.590';now+=300000;await run();assert.equal(calls.length,3)
 v='0.2.1000';now+=300000;await run();assert.equal(calls.length,5)
 assert.throws(()=>desktopPacket('a','1.02.3'))
 let packet
 const service={private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}
 await sender({phone:{token:'example'},service},async(url,o)=>{
  if(url.includes('oauth2'))return Response.json({access_token:'dummy'})
  packet=JSON.parse(o.body);return Response.json({name:'ok'})
 })(null,v)
 assert.deepEqual(packet.message.data,{desktopVersion:v})
 assert.equal(packet.message.android.notification.channel_id,'desktop_updates')
 console.log('Update package, throttle, restore, two phones, retry, rollback and FCM OK')
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
