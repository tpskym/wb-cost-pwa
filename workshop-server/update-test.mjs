import {androidPacket,androidUpdate,updateStore} from './update.mjs'
import {sender} from './build/server.mjs'
import {generateKeyPairSync,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
const tmp=fs.mkdtempSync(os.tmpdir()+'/workshop-updates-')
try{
 const store=()=>updateStore(tmp+'/main',tmp+'/backup','c'.repeat(64))
 const digest=createHash('sha256').update('ok').digest('hex')
 let v='1.4.38',now=1e9,broken=true,attempts=0,requests=0
 const get=async url=>{
  requests++
  assert.equal(url,'https://api.github.com/repos/tpskym/wb-cost-pwa/releases?per_page=100&page=1')
  const release={tag_name:'android-v'+v,draft:false,prerelease:false,published_at:'2026-12-28',
   body:'SHA-256 `'+digest+'`',assets:[{state:'uploaded',size:10,digest:'sha256:'+(broken?'a'.repeat(64):digest),
    name:'workshop-android-'+v+'.apk',browser_download_url:'https://github.com/tpskym/wb-cost-pwa/releases/download/android-v'+v+'/workshop-android-'+v+'.apk'}]}
  return Response.json([{...release,tag_name:'server-mac-v1.17'},{...release,tag_name:'0.2.593'},
   {...release,tag_name:'android-v9.0.0',draft:true},{...release,tag_name:'android-v8.0.0',prerelease:true},release])
 }
 let calls=[]
 const targets=['a','b'].map(id=>({id:id.repeat(64),async send(event,value){
  assert.equal(event,null);assert.equal(value,v);calls.push(id)
  if(id==='b'&&!attempts++)throw Error()
 }}))
 async function run(){
  const {state,save}=store()
  return androidUpdate(state,targets,save,get,now)
 }
 await assert.rejects(run,/package/);assert.deepEqual(calls,[])
 broken=false;await run();assert.equal(requests,1)
 now+=300000;assert.equal((await run()).failed,1)
 fs.rmSync(tmp+'/main',{recursive:true})
 now+=300000;assert.equal((await run()).accepted,1)
 fs.rmSync(tmp+'/backup',{recursive:true})
 now+=300000;await run();assert.deepEqual(calls,['a','b','b'])
 v='1.4.37';now+=300000;await run();assert.equal(calls.length,3)
 v='1.5.0';now+=300000;await run();assert.equal(calls.length,5)
 assert.throws(()=>androidPacket('a','1.02.3'))
 assert.throws(()=>androidPacket('a','0.2.592'))
 assert.equal(fs.readdirSync(tmp+'/main')[0].endsWith('.android-release'),true)
 let packet
 const service={private_key:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey}
 await sender({phone:{token:'example'},service},async(url,o)=>{
  if(url.includes('oauth2'))return Response.json({access_token:'dummy'})
  packet=JSON.parse(o.body);return Response.json({name:'ok'})
 })(null,v)
 assert.deepEqual(packet.message.data,{androidVersion:v})
 assert.equal(packet.message.android.notification.channel_id,'desktop_updates')
 assert.equal(packet.message.android.notification.tag,'android-update')
 assert.match(packet.message.notification.title,/Android 1\.5\.0/)
 console.log('Update package, throttle, restore, two phones, retry, rollback and FCM OK')
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
