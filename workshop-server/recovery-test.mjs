import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {beginRecovery,markSuccess,recoveryChannel,serverStatus} from './recovery.mjs'
const now=Date.parse('2027-01-15T00:01:00+03:00'),day=86400000
const state=n=>({live:{at:now-n*day},alertsSince:now-50*day,orderSnapshots:[{rows:[]}],
 orderOutbox:[{key:'old'}],buyoutWatch:{days:{},queue:[{}]}})
test('no startup backfill for fresh install or expected night interval',()=>{
 const db={}
 beginRecovery(db,now)
 db.orderOutbox=[{key:'test'}]
 beginRecovery(db,now+1200000)
 assert.equal(serverStatus(db).recovery,undefined)
 assert.equal(db.orderOutbox.length,1)
})
for(const n of [14,30,45])test(n+' days across year boundary with a 30-day cap',()=>{
 const db=state(n)
 beginRecovery(db,now)
 const r=serverStatus(db).recovery
 assert.deepEqual(r,{from:n===14?'2027-01-01':'2026-12-16',to:'2027-01-14',total:Math.min(n,30),done:0,complete:false,truncated:n>30})
 assert.equal(db.alertsSince,now)
 assert.equal(db.orderOutbox.length,0)
 assert.equal(db.buyoutWatch,undefined)
 assert.equal(db.orderSnapshots.length,1)
 assert.equal(JSON.stringify(r).includes(db.recovery.id),false)
})
test('receipt survives restart, rejects other account, invalid dates and duplicate confirmations',t=>{
 const dir=mkdtempSync(join(tmpdir(),'recovery-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'a.json'),channel=recoveryChannel(file),other=recoveryChannel(join(dir,'b.json'))
 const db=state(14)
 beginRecovery(db,now)
 writeFileSync(file,JSON.stringify(db))
 const {id}=channel.recovery()
 const first={id,days:['2027-01-10','2027-01-10','bad','2027-01-15']}
 other.progress(first)
 assert.equal(other.receipt(),null)
 channel.progress(first)
 channel.progress({id:'obsolete',days:['2027-01-08']})
 const reboot=structuredClone(db)
 beginRecovery(reboot,now+60000,recoveryChannel(file).receipt())
 assert.equal(serverStatus(reboot).recovery.done,1)
 const dates=Array.from({length:14},(_,i)=>'2027-01-'+String(i+1).padStart(2,'0'))
 channel.progress({id,days:dates.filter(d=>d!==first.days[0])})
 beginRecovery(reboot,now+120000,channel.receipt())
 assert.equal(serverStatus(reboot).recovery.complete,true)
 writeFileSync(file,JSON.stringify(reboot))
 assert.equal(channel.recovery(),null)
})
test('second interruption extends unfinished range and rejects old worker',()=>{
 const db=state(14)
 beginRecovery(db,now)
 const id=db.recovery.id
 beginRecovery(db,now+2*day,{id,days:['2027-01-06']})
 assert.notEqual(db.recovery.id,id)
 beginRecovery(db,now+2*day+30000,{id,days:['2027-01-07']})
 const r=serverStatus(db).recovery
 assert.equal(r.total,16)
 assert.equal(r.done,1)
})
test('market outage can end while the Mac itself stayed online',()=>{
 const db={serverClock:{at:now-120000,wb:now-8*day,ozon:now-120000}}
 beginRecovery(db,now)
 markSuccess(db,'ozon',now)
 assert.equal(serverStatus(db).recovery,undefined)
 assert.equal(serverStatus(db).wb,now-8*day)
 markSuccess(db,'wb',now)
 assert.equal(serverStatus(db).recovery.total,8)
 assert.equal(serverStatus(db).wb,now)
})
import {observeFeed,eligibleOrder} from './recovery.mjs'
test('a late WB statistics response cannot replay old orders or mute active feeds',()=>{
 const db={serverClock:{at:now-120000,wb:now-14*day,ozon:now-120000},feedClocks:{'wb-fbs':now-120000},
  buyoutWatch:{days:{'wb:old':[],'ozon:old':[]},queue:[{market:'wb'},{market:'ozon'}]}}
 beginRecovery(db,now)
 for(const name of ['wb-fbs','wb-fbw','ozon-fbo','wb-buyout'])observeFeed(db,name,now)
 const old={orderedAt:new Date(now-2*day).toISOString()}
 assert.equal(eligibleOrder(db,'wb-fbw',old),false)
 assert.equal(eligibleOrder(db,'wb-fbw',{orderedAt:new Date(now-1000).toISOString()}),true)
 assert.equal(eligibleOrder(db,'wb-fbs',old),true)
 assert.equal(eligibleOrder(db,'ozon-fbo',old),true)
 assert.deepEqual(db.buyoutWatch,{days:{'ozon:old':[]},queue:[{market:'ozon'}]})
})
