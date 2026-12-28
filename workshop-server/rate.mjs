import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'

const minute=60000
export function retryDelay(headers,now=Date.now()){
 let max=0
 for(const name of ['Retry-After','X-RateLimit-Retry','X-RateLimit-Reset']){
  const raw=headers?.get(name)?.trim()
  if(!raw)continue
  let ms
  if(/^\d+(?:\.\d+)?$/.test(raw)){
   const n=Number(raw)
   ms=name==='X-RateLimit-Reset'&&n>=1e9?(n>=1e12?n:n*1000)-now:n*1000
  }else ms=Date.parse(raw)-now
  if(Number.isFinite(ms)&&ms>0&&now+ms<8.64e15)max=Math.max(max,Math.ceil(ms))
 }
 return max
}
const denied=(ms,status=429)=>Response.json({},{status,headers:{'Retry-After':String(Math.max(1,Math.ceil(ms/1000)))}})
function route(input){
 const {hostname,pathname}=new URL(input.url??input)
 if(!/^([a-z0-9-]+-api\.wildberries\.ru|api-(seller|performance)\.ozon\.ru)$/.test(hostname))return
 // URLs can contain identifiers. Only the digest of a normalized route is stored.
 const path=pathname.replace(/\/(?:[0-9]+|[0-9a-f-]{24,})(?=\/|$)/ig,'/:id')
 const stats=hostname==='statistics-api.wildberries.ru'
 const fast=stats||/^\/api\/v3\/orders|^\/v\d+\/posting\/fb[os]\/list$|^\/v1\/finance\/accrual\/by-day$/.test(path)
 return {name:hostname+path,fast,stats}
}

// The live process is short-lived. The archive process uses the same files.
// Hold a per-method lock across the request so a second reader sees its 429.
export function pacedFetch(account,transport,{root='rate',now=Date.now,pause=sleep}={}){
 fs.mkdirSync(root,{recursive:true,mode:0o700})
 return async(input,options={})=>{
  const id=route(input)
  if(!id)return transport(input,options)
  const file=root+'/'+createHash('sha256').update(account+'\0'+id.name).digest('hex')
  const lock=file+'.lock',signal=options.signal
  for(let n=0;;n++){
   signal?.throwIfAborted()
   try{fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});break}
   catch(e){
    if(e.code!=='EEXIST')throw e
    try{
     const pid=Number(fs.readFileSync(lock,'utf8'))
     if(pid>0)process.kill(pid,0)
     else if(now()-fs.statSync(lock).mtimeMs>120000)fs.unlinkSync(lock)
    }catch(error){
     if(error.code==='ESRCH')fs.rmSync(lock,{force:true})
     else if(error.code!=='ENOENT')throw error
    }
    if(n>=20)return denied(minute,503)
    await pause(100,undefined,{signal})
   }
  }
  try{
   const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
   const wait=state.until-now()
   if(wait>0){
    if(state.status||wait>1000)return denied(wait,state.status)
    await pause(wait,undefined,{signal})
   }
   function save(value){
    const temp=file+'.'+randomUUID()
    fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600})
    fs.renameSync(temp,file)
   }
   function fail(status,headers){
    const count=Math.min((state.count||0)+1,10)
    const base=status===429?(id.fast?10:30):status===401||status===403?60:id.fast?2:15
    const cap=id.fast&&base<60?60:360
    const wait=Math.max(Math.min(cap,base*2**(count-1))*minute,retryDelay(headers,now()))
    save({status,count,until:now()+wait})
   }
   let res
   try{res=await transport(input,options)}
   catch(error){fail(503);throw error}
   if([401,403,429].includes(res.status)||res.status>=500)fail(res.status,res.headers)
   else save({until:now()+(id.stats?61000:250)})
   return res
  }finally{fs.rmSync(lock,{force:true})}
 }
}
