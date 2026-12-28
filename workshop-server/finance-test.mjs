import assert from 'node:assert/strict'
import {prepareFinance,reportCoverage} from './build/server.mjs'
const keys={wbToken:'synthetic'}
const hour=3600000,clock=Date.now
const daily=(date,id)=>({dateFrom:date,dateTo:date,reportId:id,currency:'RUB',retailAmountSum:0,forPaySum:0,bankPaymentSum:0})
try{
 for(const today of ['2026-03-01','2026-12-28','2027-01-01','2028-03-01']){
  const start=Date.parse(today+'T00:01:00+03:00')
  const yesterday=new Date(Date.parse(today)-24*hour).toISOString().slice(0,10)
  const before=new Date(Date.parse(today)-48*hour).toISOString().slice(0,10)
  const name='finance-wb-'+yesterday.slice(0,7)
  const db={},reads=[]
  const load=k=>structuredClone(db[k]),save=(k,v)=>{db[k]=structuredClone(v)}
  let reply=[daily(before,1)]
  const call=async({op,body})=>{
   if(op==='npdDocuments')return {data:{documents:[]}}
   assert.equal(op,'npdSalesReports')
   if(!body.dateFrom.startsWith(yesterday.slice(0,7)))return []
   reads.push(body)
   if(reply instanceof Error)throw reply
   return reply
  }
  async function run(t){
   Date.now=()=>start+t*hour
   return prepareFinance({today,keys,call,load,save,previous:load('finance-index')})
  }
  await run(0)
  assert.equal((await reportCoverage(today,keys,load)).wbYesterday,false)
  const first=load(name)
  for(const t of [.25,.5,.75])await run(t)
  assert.equal(reads.length,1)
  reply=[]
  await run(1)
  assert.deepEqual(load(name),first)
  assert.equal(reads[1].dateFrom,yesterday)
  assert.equal(reads[1].dateTo,yesterday)
  reply=Object.assign(Error('limit'),{status:429})
  assert.deepEqual((await run(2)).errors,['wb-finance'])
  await run(2.5)
  assert.equal(reads.length,3)
  reply=[{...daily(yesterday,2),dateTo:today}]
  assert.deepEqual((await run(3)).errors,['wb-finance'])
  assert.deepEqual(load(name),first)
  reply=[daily(yesterday,2)]
  await run(4)
  assert.equal((await reportCoverage(today,keys,load)).wbYesterday,true)
  assert.equal(load(name).rows.length,2)
  for(let n=17;n<93;n++)await run(n/4)
  assert.equal(reads.length,5)
  const verified=load(name)
  for(const bad of [{...daily(before,1),bankPaymentSum:undefined},daily(yesterday,1),daily(today,5)]){
   reply=[bad,daily(yesterday,2)]
   if(bad.dateFrom===today&&today.slice(0,7)===yesterday.slice(0,7))bad.dateFrom=bad.dateTo='2020-01-01'
   save(name,{...verified,at:start-2*hour})
   save('finance-index',{cursor:0})
   assert.deepEqual((await run(0)).errors,['wb-finance'])
   assert.deepEqual(load(name).rows,verified.rows)
  }
 }
}finally{Date.now=clock}
const testDay='2026-04-04'
const coverage=await reportCoverage(testDay,{ozonClient:'synthetic'},k=>k==='orders-accrualDay-2026-03'?{
 days:{'2026-03-14':{rows:[],at:Date.parse('2026-03-16')}}}:null,
 ()=>[{date:testDay,buyouts:[],refunds:[{sku:'test',posting:'1',quantity:1,paid:40}]}])
assert.deepEqual(coverage,{ozonDays:2,reviewDays:1})
console.log('PASS · hourly WB, day/month/year boundaries, leap year, retries, zero, archive preservation and return diagnostics')
