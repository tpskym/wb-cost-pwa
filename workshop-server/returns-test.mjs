import assert from 'node:assert/strict'
import {fetchReturns,linkAccruals,returnIndex,upgradeWatch} from './returns.mjs'
import {cycle} from './build/server.mjs'
import {financeReports} from '../daily-finance.js'

const keys={ozonClient:'42',ozonKey:'synthetic'}
const posting='111111-001-1',other='111111-001-2'
const row={id:12,posting_number:posting,product:{sku:77,offer_id:'art',quantity:1},privateField:'omit'}
const page=(rows,more=false)=>({ok:true,json:async()=>({returns:rows,has_next:more})})
const ids=[]
const rows=await fetchReturns(keys,async(url,options)=>{
 assert.equal(url,'https://api-seller.ozon.ru/v1/returns/list')
 ids.push(JSON.parse(options.body).last_id)
 return ids.length===1?page([row],true):page([row,{...row,id:13}])
})
assert.deepEqual(ids,[0,12])
assert.equal(rows.length,2)
assert.ok(!JSON.stringify(rows).includes('omit'))
await assert.rejects(fetchReturns(keys,async()=>page([row],true)))
await assert.rejects(fetchReturns(keys,async()=>page([row,{...row,posting_number:other}])))
await assert.rejects(fetchReturns(keys,async()=>({ok:false,status:403})),{status:403})
const index=returnIndex(rows)
const sale='2025-02-01',refund='2025-02-03'
const money=amount=>({currency:'RUB',amount:String(amount)})
const line=(date,id,unit_number,q,amount)=>({date,accrual_id:id,unit_number,accrued_category:'POSTING',
 total_amount:money(amount),posting:{products:[{sku:77,quantity:q,commission:{sale_price:money(amount),sale_amount:money(amount)}}]}})
const good=line(sale,1,posting,2,200)
const conflict=structuredClone(good)
conflict.posting.posting_number=other
const service={...structuredClone(good),accrued_category:'ITEM'}
linkAccruals({accruals:[conflict,service]},index)
assert.equal(conflict.posting.posting_number,other)
assert.equal(service.posting.posting_number,undefined)
const db={orderSnapshots:[],products:[]}
const api=async(m,op,k,{date})=>op==='accrualTypes'?{accrual_types:[]}:{last_id:'',accruals:structuredClone(date===sale?[good,line(sale,2,other,1,100)]:date===refund?[line(refund,3,posting,1,-100),line(refund,3,posting,1,-100)]:[])}
let calls=0
const check=async(ms,registry)=>cycle(db,keys,()=>true,()=>assert.fail('push'),async()=>({postings:[],has_next:false}),api,undefined,{now:Date.parse('2025-02-04T10:00Z')+ms,registry})
const fetcher=async()=>{calls++;return rows}
await check(0,fetcher)
await check(120000,fetcher)
assert.equal(calls,1)
await check(610000,async()=>{throw Error('offline')})
assert.deepEqual(db.ozonReturns.rows,rows)
assert.ok(!JSON.stringify(db.live).includes('ozonReturns'))
const report=()=>financeReports(db,keys).ozon
const result=report()
assert.equal(result.get(sale).returned,1)
assert.equal(result.get(sale).buyouts[0].article,'art')
assert.equal(result.get(sale).buyouts[0].quantity,1)
assert.equal(result.get(sale).buyouts[1].quantity,1)
assert.equal(result.get(sale).buyoutRevenue,20000)
assert.equal(result.get(refund).priorReturns,1)
assert.equal(result.get(refund).total,-10000)
assert.equal(report().get(sale).returned,1)
const returned=db.ozonAnalytics.accounts[0].days.find(d=>d.date===refund).refunds
returned.push({...returned[0]},{...returned[0]})
assert.equal(report().get(sale).returned,2)
assert.equal(report().get(refund).unmatchedRefunds,1)
returned.splice(1)
returned[0].paid++
assert.equal(report().get(refund).unmatchedRefunds,1)
const old=JSON.stringify(['1',null,'77','']),key=JSON.stringify(['1',posting,'77','art'])
const watch={days:{['ozon:'+sale]:[[old,2]]},queue:[{sale:old,date:sale,market:'ozon',key:'pending'}]}
upgradeWatch(watch,db.ozonAnalytics.accounts[0].days)
assert.equal(new Map(watch.days['ozon:'+sale]).get(key),2)
assert.equal(watch.queue[0].sale,key)
assert.equal(watch.queue[0].key,'pending')
console.log('PASS · returns, cursor, dedup, partial reversal, cap, mismatch, date, old notifications and registry failure')
const {readPrepared}=await import('./build/server.mjs')
const prepared=await readPrepared({kind:'market',market:'ozon',op:'accrualDay',body:{date:sale,last_id:''}},keys,index,
 async()=>Response.json({last_id:'',accruals:[good]}))
assert.equal(prepared.accruals[0].posting.posting_number,posting)
assert.equal(prepared.accruals[0].posting.products[0].offer_id,'art')
for(const article of ['changed','','art']){
 upgradeWatch(watch,[{date:sale,buyouts:[{accrualId:'1',posting,sku:'77',article}]}])
 assert.equal(watch.queue[0].sale,JSON.stringify(['1',posting,'77',article]))
 assert.equal(watch.queue[0].key,'pending')
}
console.log('PASS · monthly report projection and renaming')
