const repo='tpskym/wb-cost-pwa'
const base='https://api.github.com/repos/'+repo+'/releases?per_page=100&page='
const version=/^[1-9]\d{0,4}(?:\.(?:0|[1-9]\d?)){2}$/
function newer(a,b){
 if(!version.test(a)||!version.test(b))throw Error('version')
 const parts=b.split('.')
 for(const [i,n] of a.split('.').entries())if(n!==parts[i])return +n>+parts[i]
 return false
}
// Keep the channel already registered as «Обновления Мастерской» on installed phones.
export function androidPacket(token,v){
 if(typeof v!=='string'||!version.test(v))throw Error('version')
 return {message:{token,data:{androidVersion:v},notification:{
  title:'Мастерская · Android '+v,
  body:'Доступно обновление приложения. Нажмите, чтобы открыть Мастерскую и проверить версию.'
 },android:{priority:'high',ttl:'86400s',collapse_key:'android-update',notification:{channel_id:'desktop_updates',tag:'android-update'}}}}
}
async function read(request,path,limit){
 const res=await request(base+path,{redirect:'error',signal:AbortSignal.timeout(10000),cache:'no-store'})
 if(!res.ok||!res.body)throw Error('unavailable')
 const chunks=[]
 let size=0
 for await(const part of res.body){
  if((size+=part.length)>limit)throw Error('size')
  chunks.push(part)
 }
 return Buffer.concat(chunks)
}
// Releases are not ordered by publication date. Match the Android client's
// numeric version, exact official APK URL and digest, not GitHub's latest tag.
export async function publishedAndroid(request=fetch){
 let best
 for(let page=1;page<=3;page++){
  const list=JSON.parse((await read(request,page,4*1024*1024)).toString())
  if(!Array.isArray(list))throw Error('releases')
  for(const entry of list){
   if(entry?.draft!==false||entry.prerelease!==false||!entry.published_at)continue
   const tag=entry.tag_name
   if(typeof tag!=='string'||!tag.startsWith('android-v'))continue
   const v=tag.slice(9)
   if(!version.test(v)||best&&!newer(v,best))continue
   best=v
  }
  if(best){
   const entry=list.find(r=>r.tag_name==='android-v'+best)
   const file='workshop-android-'+best+'.apk'
   const url='https://github.com/'+repo+'/releases/download/android-v'+best+'/'+file
   const asset=entry.assets?.find(a=>a.name===file&&a.browser_download_url===url)
   if(asset?.state!=='uploaded'||!(asset.size>0)||!/^sha256:[a-f0-9]{64}$/.test(asset.digest)
      ||!entry.body?.includes('SHA-256 `'+asset.digest.slice(7)+'`'))throw Error('package')
   return best
  }
  if(list.length<100)break
 }
 throw Error('no Android release')
}
// Each phone advances only when FCM accepts its own notification.
export async function androidUpdate(state,targets,save,request=fetch,now=Date.now()){
 if(now>=state.at&&now-state.at<300000)return
 state.at=now
 save()
 const v=await publishedAndroid(request)
 const previous=state.latest??'1.4.37'
 const fresh=newer(v,previous)
 if(!fresh&&v!==previous)return
 const pending=new Set(state.pending??[])
 state.latest=v
 state.pending=targets.filter(t=>fresh||pending.has(t.id)).map(t=>t.id)
 save()
 if(!state.pending.length)return
 let accepted=0
 await Promise.all(targets.filter(t=>state.pending.includes(t.id)).map(async t=>{
  try{await t.send(null,v)}catch{return}
  state.pending=state.pending.filter(id=>id!==t.id)
  save()
  accepted++
 }))
 return {version:v,accepted,failed:state.pending.length}
}

import fs from 'node:fs'
import path from 'node:path'
export function updateStore(folder,backup,account){
 if(!/^[a-f0-9]{64}$/.test(account))throw Error('account')
 const files=[folder,backup].map(dir=>path.join(dir,account+'.android-release'))
 const copies=[]
 for(const file of files){
  if(!fs.existsSync(file))continue
  try{
   const value=JSON.parse(fs.readFileSync(file,'utf8'))
   if(Number.isSafeInteger(value.seq)&&(!value.latest||version.test(value.latest))&&
      (!value.pending||Array.isArray(value.pending)&&value.pending.every(id=>/^[a-f0-9]{64}$/.test(id))))copies.push(value)
  }catch{}
 }
 if(!copies.length&&files.some(f=>fs.existsSync(f)))throw Error('invalid state')
 const state=copies.sort((a,b)=>b.seq-a.seq)[0]??{seq:0}
 function save(){
  state.seq++
  let wrote=false
  for(const file of files)try{
   fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
   fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600})
   fs.renameSync(file+'.tmp',file)
   wrote=true
  }catch{}
  if(!wrote)throw Error('storage')
 }
 if(copies.length===1)save()
 return {state,save}
}
