import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareFinance,financeRead} from '../prepared-finance.js'
test('daily finance preserves the previous month on January 1st and reports incomplete ranges',async t=>{
 const today='2027-01-01',rows=new Map(),seen=[]
 t.mock.method(Date,'now',()=>Date.parse(today+'T12:00Z'))
 const get=k=>rows.get(k)
 const prepare=()=>prepareFinance({today,keys:{wbToken:'fake'},load:get,save:(k,v)=>rows.set(k,v),previous:get('finance-index'),call:async({op,body})=>{
  if(op==='npdDocuments')return {data:{documents:[]}}
  seen.push(body.dateFrom)
  return [{reportId:'9007199254740993000',dateFrom:'2026-12-31',dateTo:'2026-12-31'}]
 }})
 await prepare()
 await prepare()
 assert.equal(seen.filter(x=>x==='2026-12-01').length,1)
 const req={market:'wb',op:'npdSalesReports',body:{dateFrom:'2026-12-31',dateTo:'2026-12-31'}}
 assert.equal((await financeRead(req,get))[0].reportId,'9007199254740993000')
 await assert.rejects(financeRead({...req,body:{...req.body,dateTo:today}},get),/не подготовил/)
})
