import {createHash} from 'node:crypto'
const base='https://tpskym.github.io/wb-cost-pwa/'
const version=/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/
function newer(a,b){
 if(!version.test(a)||!version.test(b))throw Error('version')
 const parts=b.split('.')
 for(const [i,n] of a.split('.').entries())if(n!==parts[i])return +n>+parts[i]
 return false
}
export function desktopPacket(token,v){
 if(typeof v!=='string'||!version.test(v))throw Error('version')
 return {message:{token,data:{desktopVersion:v},notification:{
  title:'Мастерская · обновление '+v,
  body:'Доступна новая версия для компьютера. Откройте Мастерскую на компьютере, когда будет удобно.'
 },android:{priority:'high',ttl:'86400s',collapse_key:'desktop-update',notification:{channel_id:'desktop_updates',tag:'desktop-update'}}}}
}
async function read(request,path,limit){
 const res=await request(base+path,{redirect:'error',signal:AbortSignal.timeout(6000),cache:'no-store'})
 if(!res.ok||!res.body)throw Error('unavailable')
 const chunks=[]
 let size=0
 for await(const part of res.body){
  if((size+=part.length)>limit)throw Error('size')
  chunks.push(part)
 }
 return Buffer.concat(chunks)
}
// Each phone advances only when FCM accepts its own notification.
export async function desktopUpdate(state,targets,save,request=fetch,now=Date.now()){
 if(now>=state.at&&now-state.at<300000)return
 state.at=now
 save()
 const html=(await read(request,'?release='+Math.floor(now/300000),262144)).toString()
 const m=html.match(/path:"(boot-([\d.]+)-([a-f0-9]{12}))",size:\d+,sha:"([a-f0-9]{64})",length:(\d+)/)
 if(!m||!m[4].startsWith(m[3])||!version.test(m[2]))throw Error('loader')
 const [,path,v,,digest,length]=m
 const previous=state.latest??'0.2.591'
 const fresh=newer(v,previous)
 if(!fresh&&v!==previous)return
 if(fresh){
  const bytes=await read(request,path+'/all.bin',8388608)
  if(bytes.length!==Number(length)||createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('package')
 }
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
 const files=[folder,backup].map(dir=>path.join(dir,account+'.desktop'))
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
