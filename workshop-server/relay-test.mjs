import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
global.fetch=()=>{throw Error('Network disabled for fixtures')}
const {nextReports,reportCycle,relayBudget}=await import('./build/server.mjs')
const moscow=t=>Date.parse('2026-12-'+t+':00+03:00')
for(const [start,end] of [
 ['27T06:25','27T07:00'],['27T00:00','27T01:00'],['27T07:00','27T07:15'],
 ['27T23:57','28T00:00'],['27T23:00','27T23:15']
])assert.equal(nextReports(moscow(start)),moscow(end))
console.log('PASS · scheduled reports, day 15 minutes, night hourly, midnight and 07:00 Moscow')
let tick=Date.now()
const dir=mkdtempSync(tmpdir()+'/reports-')
try{
 const file=dir+'/budget.json'
 const budget=relayBudget(file,()=>tick)
 budget('writes',4000)
 budget('reads',4500)
 budget('bytes',80*1024*1024)
 for(const op of ['writes','reads','bytes'])assert.throws(()=>relayBudget(file,()=>tick)(op),/quota/)
 assert.equal(await reportCycle({},budget,async (_,limit)=>limit('reads')),'budget')
 tick+=86400000
 budget('reads')
}finally{rmSync(dir,{recursive:true,force:true})}
console.log('PASS · daily limits survive restart and reset by Pacific date')
const config={keys:{wbToken:'synthetic'}},run=prepare=>reportCycle(config,()=>{},prepare)
assert.equal(await run(async c=>{assert.equal(c,config)}),'ready')
assert.equal(await run(async()=>({partial:true})),'partial')
for(const [status,label] of [[429,'limited'],[403,'denied'],[500,'offline']])
 assert.equal(await run(async()=>{throw Object.assign(Error('unknown'),{status})}),label)
console.log('PASS · report cycle, partial response, quota and denial redact error text')

assert.equal(await reportCycle({keys:{ozonClient:'42'}},()=>{},async()=>({errors:[]})),'performance')
assert.equal(await reportCycle({keys:{ozonClient:'42',adsId:'fake',adsSecret:'fake'}},()=>{},async()=>({errors:['orders']})),'partial')
console.log('PASS · missing Performance shown independently of marketplace secrets')
