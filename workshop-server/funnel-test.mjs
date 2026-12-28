import assert from 'node:assert/strict'
global.fetch=()=>{throw Error('offline')}
const {prepareAnalytics}=await import('./build/server.mjs')
const today='2026-12-28',yesterday='2026-12-27'
const month='analytics-ozon-2026-12'
const db=new Map([
 ['analytics-index',{infoDate:today,ozon:{[yesterday]:yesterday},ozPage:true}],
 ['analytics-ozon-stage',{from:'2026-12-22',to:today,rows:[{}]}],
 [month,{[yesterday]:{metrics:['ordered_units','revenue'],rows:[]}}]
])
const load=name=>structuredClone(db.get(name))
const save=(name,data)=>db.set(name,structuredClone(data))
async function pass(date,offset=0,count=1,error=0){
 const calls=[]
 const call=async ({op,body})=>{
  if(op!=='salesFunnel')throw Error('unexpected')
  calls.push(body)
  if(error)throw Object.assign(Error('limited'),{status:error})
  return {result:{data:Array.from({length:count},(_,i)=>({dimensions:[{id:String(i+offset+1)},{id:date}],metrics:[1,5]}))}}
 }
 const r=await prepareAnalytics({keys:{ozonClient:'fake',ozonKey:'fake'},today,previous:load('analytics-index'),load,save,call,products:[]})
 assert.equal(calls.length,1)
 assert.equal(calls[0].date_from,date)
 assert.equal(calls[0].date_to,date)
 assert.equal(calls[0].offset,offset)
 assert.equal(r.failures.some(f=>f.name==='ozon'),!!error)
}
await pass(today,0,1,429)
assert(!load(month)[today])
await pass(today)
assert.equal(load(month)[today].rows.length,1)
assert.ok(load(month)[yesterday])
await pass('2026-12-26',0,1000)
assert(!load(month)['2026-12-26'])
await pass('2026-12-26',1000)
assert.equal(load(month)['2026-12-26'].rows.length,1001)
await pass(today)
console.log('PASS isolated today, stale weekly pagination, one call, 429, completed pages only')
