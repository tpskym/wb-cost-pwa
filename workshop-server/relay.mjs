import fs from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {prepareReports} from './archive.mjs'

const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'})
const limits={reads:4500,writes:4000,bytes:80*1024*1024}
const block={reads:60,writes:12,bytes:1024*1024}
const quotaError=()=>Object.assign(Error('quota'),{code:'budget'})
// Reserve small blocks on disk before use. A restart can overcount, never
// reset the daily allowance. These count scheduled report activity, not the whole project.
export function relayBudget(file,now=Date.now){
 let date,spent,reserved
 return (key,amount=1)=>{
  const day=clock.format(now())
  if(day!==date){
   const old=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null
   reserved=old?.date===day?old:{date:day,reads:0,writes:0,bytes:0}
   spent={...reserved}
   date=day
  }
  const next=spent[key]+amount
  if(!Number.isSafeInteger(next)||next>limits[key])throw quotaError()
  if(next>reserved[key]){
   const fresh={...reserved,[key]:Math.min(limits[key],Math.ceil(next/block[key])*block[key])}
   fs.writeFileSync(file+'.tmp',JSON.stringify(fresh),{mode:0o600})
   fs.renameSync(file+'.tmp',file)
   reserved=fresh
  }
  spent[key]=next
 }
}

export function nextReports(time){
 // Moscow time, independent of the laptop's current time zone.
 const local=time+10800000
 const midnight=Math.floor(local/86400000)*86400000-10800000
 const morning=midnight+7*3600000
 return time<morning?Math.min(morning,time+3600000):Math.min(midnight+86400000,time+900000)
}
export async function reportCycle(config,budget,prepare=prepareReports){
 try{
  const result=await prepare(config,budget)
  if(result?.scanning)return 'scanning'
  if(config.keys?.ozonClient&&(!config.keys.adsId||!config.keys.adsSecret))return result?.errors?.length?'partialAds':'performance'
  return result===false||result?.partial||result?.errors?.length?'partial':'ready'
 }catch(e){
  return e?.code==='budget'?'budget':e?.status===403?'denied':e?.status===429?'limited':'offline'
 }
}
export async function serveRelay(config){
 const budget=relayBudget('relay-budget.json')
 const parent=process.ppid
 if(parent<=1)return
 setInterval(()=>{if(process.ppid!==parent)process.exit(0)},3000).unref()
 for(;;){
  const next=nextReports(Date.now())
  process.stdout.write('busy\n')
  const result=await reportCycle(config,budget)
  process.stdout.write(result+'\n')
  await delay(Math.max(60000,next-Date.now()))
 }
}
