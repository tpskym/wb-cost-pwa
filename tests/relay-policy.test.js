import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {isWrite,validateRead} from '../relay-policy.js'
import {executeRead} from '../relay-execute.js'
import {summarizeAccruals} from '../ozon-analytics.js'

const keys={wbToken:'synthetic-wb',ozonClient:'12345',ozonKey:'synthetic-seller',adsId:'1234',adsSecret:'synthetic-performance'}
const read=(kind,market,op,body={})=>({kind,market,op,body})
const order=(market,op,body)=>read('order',market,op,body)
const market=(market,op,body)=>read('market',market,op,body)
const ads=(op,body)=>read('performance','ozon',op,body)
const json=(data,status=200)=>new Response(JSON.stringify(data),{status})
const fixture=data=>async()=>json(data)
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('each marketplace operation is explicitly classified, writes never sent to the read adapter',async()=>{
 const code=source('marketplace-api.js')
 const lines=code.slice(code.indexOf('const OPERATIONS={'),code.indexOf('export function redact'))
 const classified=[]
 for(const m of ['wb','ozon']){
  const line=lines.match(new RegExp(m+':\\{([^}]+)\\}'))[1]
  for(const [,op] of line.matchAll(/(\w+):\['(?:GET|POST|PUT|DELETE|PATCH)'/g)){
   const req=market(m,op)
   if(isWrite('market',m,op)){
    assert.throws(()=>validateRead(req))
    await assert.rejects(executeRead(req,keys,async()=>assert.fail()),{status:400})
   }else assert.equal(validateRead(req),req)
   classified.push(m+'/'+op)
  }
 }
 assert.equal(classified.length,54)
 assert.equal(isWrite('market','ozon','pictures'),false)
 assert.equal(isWrite('market','wb','pictures'),true)
 assert.equal(isWrite('market','ozon','importPictures'),true)
 assert.equal(isWrite('market','wb','barcodes'),true)
 assert.equal(isWrite('order','wb','create'),false)
 assert.equal(isWrite('market','wb','madeUp'),false)
 const orders=[...source('marketplace-orders.js').matchAll(/(\w+):\['(wb|ozon)','(?:GET|POST)','https:/g)]
 assert.equal(orders.length,8)
 for(const [,op,m] of orders)validateRead(order(m,op))
})

test('request rejects injected URLs, secrets, other operation groups and prototype keys before fetch',async()=>{
 let calls=0
 const fetcher=async()=>{calls++;return json({})}
 for(const req of [
  market('toString','list'),market('ozon','constructor'),read('__proto__','wb','list'),read('market','wb','updateAttributes'),
  market('wb','list',{settings:{filter:{link:'https://example.invalid'}}}),market('wb','list',{settings:{wbToken:'x'}}),
  read('wbAnalytics','ozon','npdSalesReports'),order('wb','ozonFbo'),order('ozon','ozonFbs',{with:{customer:true}}),
  order('wb','wbOrders',{params:{}}),ads('report',{uuid:'../token'}),ads('status',{uuid:'7'}),ads('token',{secret:'x'}),
  ads('submit',{campaigns:['9'],dateFrom:'2026-02-30',dateTo:'2026-03-01'}),
  ads('campaigns',{page:0}),ads('campaigns',{page:2,path:'/all'}),ads('submit',{campaigns:['9'],dateFrom:'2026-01-01',dateTo:'2026-12-01'}),
  {...market('wb','list'),headers:{}},market('wb','list',JSON.parse('{"__proto__":{"bad":1}}'))
 ])await assert.rejects(executeRead(req,keys,fetcher),{status:400})
 assert.equal(calls,0)
})

test('WB/Ozon order projection keeps cursors, product and cluster fields, strips buyer contacts and addresses',async()=>{
 const privateRow={phone:'sensitive',customer:{name:'sensitive'},address:'sensitive',buyer_email:'sensitive',destination:'sensitive'}
 const item={sku:3,offer_id:'toy',name:'Test',price:{amount:'100',currency:'RUB'},quantity:1}
 const row={...privateRow,posting_number:'123-4',order_number:'123',products:[{...item,...privateRow}],
  financial_data:{cluster_to:'North',...privateRow}}
 let calls=0
 const result=await executeRead(order('ozon','ozonFbs',{limit:100,with:{financial_data:true,analytics_data:false}}),keys,async(url,params)=>{
  calls++
  assert.equal(url,'https://api-seller.ozon.ru/v4/posting/fbs/list')
  assert.equal(params.headers['Api-Key'],keys.ozonKey)
  assert.equal(params.redirect,'error')
  return json({postings:[row],has_next:true,cursor:'page',...privateRow})
 })
 assert.equal(calls,1)
 assert.deepEqual(result,{cursor:'page',has_next:true,postings:[{posting_number:'123-4',order_number:'123',
   products:[item],financial_data:{cluster_to:'North'}}]})
 const wb=await executeRead(order('wb','wbOrders',{dateFrom:100,dateTo:200,next:0,limit:1000}),keys,
  async()=>new Response('{"next":9223372036854775807,"orders":[{"id":7,"article":"toy","address":"sensitive","user":"sensitive"}]}'))
 assert.deepEqual(wb,{next:'9223372036854775807',orders:[{id:7,article:'toy'}]})
 const report=await executeRead(order('wb','wbReportSales',{dateFrom:'2026-01-01',flag:1}),keys,fixture([{saleID:'A',forPay:1,srid:'a',...privateRow}]))
 assert.deepEqual(report,[{saleID:'A',forPay:1,srid:'a'}])
})

test('catalog reads retain marketplace CDN, discard third-party links and do not echo private keys',async()=>{
 const base='https://cdn1.ozone.ru/p/1.jpeg'
 const req=market('ozon','info',{offer_id:['test']})
 const product={name:'test',photo:base,email:'private',token:'private',primary_image:'https://example.invalid/x',buyerName:'private'}
 const read=await executeRead(req,keys,fixture({items:[product]}))
 assert.deepEqual(read,{items:[{name:'test',photo:base}]})
 await assert.rejects(executeRead(req,keys,fixture({items:[{name:keys.adsSecret}]})),{status:502})
 await assert.rejects(executeRead(req,keys,async()=>json({message:keys.adsSecret},403)),e=>e.status===403&&!e.message.includes(keys.adsSecret))
})

test('financial reporting retains WB int64, normalizes no content, handles rate limits',async()=>{
 for(const kind of ['market','wbAnalytics']){
  const req=read(kind,'wb','npdSalesReports',{dateFrom:'2026-01-01'})
  const result=await executeRead(req,keys,async()=>new Response('[{"reportId":9223372036854775807,"deliveryServiceSum":10,"phone":"sensitive"}]'))
  assert.deepEqual(result,[{reportId:'9223372036854775807',deliveryServiceSum:10}])
  assert.deepEqual(await executeRead(req,keys,async()=>new Response(null,{status:204})),[])
  await assert.rejects(executeRead(req,keys,async()=>new Response('{}',{status:429,headers:{'Retry-After':'70'}})),{status:429,retryAfterMs:70000})
 }
})
test('Ozon accrual projection preserves original accounting',async()=>{
 const date='2026-01-01',money=amount=>({amount,currency:'RUB'}),fee={type_id:7,accrued:money(-1)}
 const entry={date,accrual_id:'A',total_amount:money(96),customer:{name:'sensitive'},
  posting:{posting_number:'1',address:'sensitive',products:[{offer_id:'X',sku:'77',quantity:1,
   commission:{sale_price:money(100),commission:money(-1)},delivery:{services:[fee]}}]},
  item_fees:{fees:[{fees:[fee]}]},non_item_fee:fee}
 const result=await executeRead(market('ozon','accrualDay',{date,last_id:''}),keys,fixture({accruals:[entry],last_id:''}))
 assert.doesNotMatch(JSON.stringify(result),/sensitive/)
 const summarize=rows=>summarizeAccruals(date,rows,new Map(),'now')
 assert.deepEqual(summarize(result.accruals),summarize([entry]))
})

test('only Mac handles Performance credentials, data operations and report content',async()=>{
 const calls=[],uuid='12345678-0000-0000-0000-123456789abc'
 const send=async(url,init)=>{
  calls.push(url)
  assert.equal(init.redirect,'error')
  if(url.endsWith('/token')){
   assert.equal(JSON.parse(init.body).client_secret,keys.adsSecret)
   return json({access_token:'synthetic-bearer',expires_in:3600})
  }
  assert.equal(init.headers.Authorization,'Bearer synthetic-bearer')
  if(url.includes('campaign?'))return json({list:[{id:'4',title:'Test',email:'sensitive'}]})
  if(url.endsWith('/statistics/products/sku'))return json({rows:[{sku:1,campaignId:'4',toCart:2,orders:1,clicks:20,phone:'sensitive'}]})
  if(url.endsWith('/statistics')){
   assert.equal(JSON.parse(init.body).groupBy,'DATE')
   return json({UUID:uuid})
  }
  if(url.endsWith('/statistics/'+uuid))return json({state:'OK',link:'sensitive'})
  if(url.endsWith('/statistics/report?UUID='+uuid))return new Response('CSV')
  throw Error('unexpected endpoint')
 }
 const ask=(op,body)=>executeRead(ads(op,body),keys,send)
 await assert.rejects(executeRead(ads('token'),{},send),{status:403,code:'PERFORMANCE_ACCESS_DENIED'})
 assert.deepEqual(await ask('ping'),{version:2})
 assert.equal(calls.length,0)
 const period={dateFrom:'2026-03-01',dateTo:'2026-03-02'}
 assert.deepEqual(await ask('token'),{access_token:'native-session'})
 assert.deepEqual(await ask('campaigns',{page:1}),{list:[{id:'4',title:'Test'}]})
 assert.deepEqual(await ask('recent',{campaignIds:['4'],...period}),{rows:[{sku:1,campaignId:'4',toCart:2,orders:1,clicks:20}]})
 assert.deepEqual(await ask('submit',{campaigns:['4'],...period}),{UUID:uuid})
 assert.deepEqual(await ask('status',{uuid}),{state:'OK'})
 assert.equal(await ask('report',{uuid}),btoa('CSV'))
 assert.equal(calls.filter(url=>url.endsWith('/token')).length,1)
 await executeRead(ads('token'),{...keys,adsId:'different'},send)
 assert.equal(calls.filter(url=>url.endsWith('/token')).length,2)
})

test('signed tax report never leaves Mac as a URL and external hosts cannot receive keys',async()=>{
 const req=market('ozon','npdRealizationInfo',{code:'1234'})
 let calls=0
 for(const file of ['http://ozon.ru/test','https://ozon.ru.example.invalid/','https://user@ozon.ru/','https://ozon.ru:8080/']){
  await assert.rejects(executeRead(req,keys,async()=>{calls++;return json({result:{status:'success',file}})}))
 }
 assert.equal(calls,4)
 const result=await executeRead(req,keys,async(url,opts)=>{
  if(url==='https://static.ozon.ru/report'){
   assert.equal(opts.redirect,'error')
   assert.equal(opts.headers,undefined)
   return new Response('test content')
  }
  return json({result:{status:'success',file:'https://static.ozon.ru/report'}})
 })
 assert.deepEqual(result,{result:{status:'success',fileBase64:btoa('test content')}})
})
