import assert from 'node:assert/strict'
import {locationLabel,wbDestinations,assignLiveDestinations} from './destination.mjs'
global.fetch=()=>{throw Error('Network disabled for fixtures')}
const {cycle,prepareOrders,readPrepared}=await import('./build/server.mjs')
const now=Date.now(),today=new Date(now+10800000).toISOString().slice(0,10)
const month=today.slice(0,7),stamp=today+'T00:00:00+03:00'
const keys={wbToken:'synthetic',ozonClient:'42',ozonKey:'synthetic'}
const privateData={address:'PRIVATE',phone:'PRIVATE',customer:'PRIVATE'}
const wb={date:stamp,srid:'a',regionName:'Примерская область',supplierArticle:'aa',warehouseType:'Склад продавца',...privateData}
const fbw={...wb,srid:'b',regionName:'Тестовый край',warehouseType:'Склад WB'}
const posting={posting_number:'test-p',created_at:stamp,status:'delivered',products:[{sku:181,offer_id:'demo',quantity:1,price:'100'}],
 financial_data:{cluster_to:'Север',cluster_from:'PRIVATE',...privateData},analytics_data:privateData,...privateData}
const calls=[]
async function read(op,keys,body){
 calls.push(op)
 switch(op){
 case 'wbOrders':return {orders:[{id:7,article:'aa',rid:'a',createdAt:stamp,...privateData},{id:8,article:'aa',rid:'other',createdAt:stamp}],next:0}
 case 'wbStatuses':return {orders:[7,8].map(id=>({id,supplierStatus:'new',wbStatus:'waiting'}))}
 case 'wbReportSales':return [{...wb,saleID:'S1'},{...fbw,saleID:'S2'}]
 case 'wbReportOrders':return [wb,fbw]
 case 'ozonFbo':case 'ozonFbs':
  assert.equal(body.with.financial_data,true)
  assert.equal(body.with.analytics_data,false)
  return {postings:op==='ozonFbs'?[posting]:[{...posting,posting_number:'test-q',financial_data:{cluster_to:'Юг'}}],has_next:false}
 case 'accrualTypes':return {accrual_types:[]}
 case 'accrualDay':return {accruals:body.date===today?[{date:today,accrual_id:'buy',total_amount:{currency:'RUB',amount:'100'},
  posting:{posting_number:'test-p',products:[{offer_id:'demo',sku:181,quantity:1,commission:{sale_price:{currency:'RUB',amount:'100'},sale_amount:{currency:'RUB',amount:'0'},commission:{currency:'RUB',amount:'0'}}}]}}]:[],last_id:''}
 default:throw Error(op)
 }
}
const db={orderSnapshots:[],products:[],alertsSince:now}
const run=async(at,loader=read)=>cycle(db,keys,()=>true,()=>{},loader,(_m,op,k,b)=>read(op,k,b),()=>{},{now:at})
assert.deepEqual((await run(now)).errors,[])
const part=db.live.parts
const first=id=>part[id].rows[0]
assert.equal(first('wbOrders').regionName,wb.regionName)
assert.equal(first('wbReportOrders').regionName,wb.regionName)
assert.equal(first('wbReportSales').regionName,wb.regionName)
assert.equal(first('wb-fbs').destination,wb.regionName)
assert.equal(part['wb-fbs'].rows[1].destination,undefined)
assert.equal(first('wb-fbw').destination,fbw.regionName)
assert.equal(first('ozon-fbs').destination,'Север')
assert.equal(first('ozon-fbo').destination,'Юг')
assert.equal(first('ozon-fbs').ozonSku,'181')
assert.equal(part.ozonDays.rows.find(d=>d.date===today).buyouts[0].destination,'Север')
assert.doesNotMatch(JSON.stringify(db.live),/PRIVATE|financial_data|analytics_data|cluster_from/)
for(const op of ['wbOrders','wbStatuses','wbReportSales','wbReportOrders','ozonFbs','ozonFbo'])assert.equal(calls.filter(s=>s===op).length,1)
calls.length=0
db.statsNext=now+600000
await run(now+120000,(op,k,b)=>{if(op==='ozonFbs')throw Error('offline');return read(op,k,b)})
assert.equal(first('ozon-fbs').destination,'Север')
assert.equal(first('wb-fbs').destination,wb.regionName)
assert.ok(!calls.includes('wbReportSales')&&!calls.includes('wbReportOrders'))
console.log('PASS · four order sources, buyouts, WB statistics pause, permission list and offline retention')

for(const x of [undefined,42,'',{},'—','00000','ул. Примерная 1','+70000000000','<x>','user@example.invalid'])assert.equal(locationLabel(x),undefined)
assert.equal(wbDestinations([[wb,{...wb,regionName:'Юг'}]])('a','aa'),undefined)
assert.equal(wbDestinations([[wb]])('a','bb'),undefined)
for(const other of [{orderId:'x'},{ozonSku:'182'},{sku:'xx'},{}]){
 const line={posting:'o',sku:'181',article:'demo',...(other.orderId?{}:{destination:'Старое значение'})}
 const row={orderId:'o',ozonSku:'181',sku:'demo',destination:'Север',...other}
 const parts={ozonDays:{rows:[{buyouts:[line]}]}}
 assignLiveDestinations(parts,[{source:'ozon-fbs',rows:Object.keys(other).length?[row]:[row,{...row,destination:'Юг'}]}])
 assert.equal(line.destination,undefined)
}
console.log('PASS · wrong product or posting, ambiguity and invalid labels')

const docs=new Map()
const call=req=>read(req.op,keys,req.body)
const {errors}=await prepareOrders({keys,today,call,now,previous:{},save:(key,data)=>docs.set(key,structuredClone(data)),load:key=>structuredClone(docs.get(key))})
assert.deepEqual(errors,[])
const archived=op=>docs.get('orders-'+op+'-'+month).rows[0]
assert.equal(archived('wbOrders').order.regionName,wb.regionName)
assert.equal(archived('wbReportSales').regionName,wb.regionName)
assert.equal(archived('wbReportOrders').regionName,wb.regionName)
assert.deepEqual(archived('ozonFbs').financial_data,{cluster_to:'Север'})
assert.deepEqual(archived('ozonFbo').financial_data,{cluster_to:'Юг'})
assert.doesNotMatch(JSON.stringify([...docs]),/PRIVATE|cluster_from|analytics_data/)
const actual=await readPrepared({kind:'order',market:'wb',op:'wbReportOrders',body:{dateFrom:stamp,flag:0}},keys,null,async()=>Response.json([wb]))
assert.equal(actual[0].regionName,wb.regionName)
assert.doesNotMatch(JSON.stringify(actual),/PRIVATE/)
console.log('PASS · month archive, regional field survives server transport')
