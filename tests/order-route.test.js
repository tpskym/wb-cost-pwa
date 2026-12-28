import test from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {wbRoutes,routeText,matchingOrder,carryRoute,routeName} from '../order-route.js'
import {normalizeWBFbs,normalizeWBReports,normalizeOzonPostings,mountMarketplaceOrders,orderPeriod,loadOrderSource} from '../marketplace-orders.js'
import {collectBuyouts} from '../daily-finance.js'
import {ordersRead} from '../prepared-orders.js'

const date='2026-03-02',now=Date.parse(date+'T12:00:00Z'),time=date+'T09:00:00+03:00'
const wb={srid:'demo-rid',supplierArticle:'demo',warehouseName:'Тестовый склад',regionName:'Тестовый край',date:time}
const fbs={id:7,article:'demo',rid:'demo-rid',createdAt:time,price:16000,currencyCode:643}
const posting={posting_number:'test-p',created_at:time,status:'delivered',products:[{sku:17,offer_id:'demo',quantity:1,price:'120'}],
 financial_data:{cluster_from:'Тестовый юг',cluster_to:'Тестовый север',privateField:'omit-sensitive-fixture'}}
const route='Кластер отгрузки · Тестовый юг → Кластер доставки · Тестовый север'

test('Направления ПК · Ozon FBO и FBS запрашивают кластер с первой страницей и сохраняют только нужные поля',async()=>{
 for(const source of ['ozon-fbs','ozon-fbo']){
  const period={...orderPeriod(date,date,now),credentials:{}}
  let count=0
  const [row]=await loadOrderSource(source,period,async(op,body)=>{
   count++
   assert.equal(body.with.financial_data,true)
   return {postings:[posting],has_next:false}
  })
  assert.equal(count,1)
  assert.equal(routeText(row),route)
  assert.doesNotMatch(JSON.stringify(row),/omit-sensitive/)
  const [empty]=normalizeOzonPostings([{...posting,financial_data:{}}],source)
  assert.equal(routeText(carryRoute(empty,row,empty)),route)
  assert.equal(routeText(carryRoute(empty,row,{...empty,ozonSku:'other'})),'')
 }
})
test('Направления ПК · WB FBW, выкуп и FBS разделяют склад и регион, проверяют RID и товар',()=>{
 const sale={...wb,saleID:'S-demo'}
 const [order]=normalizeWBReports([wb],[sale])
 const [item]=collectBuyouts([sale],date,[date]).days[0].items
 const text='Склад · Тестовый склад → Регион · Тестовый край'
 assert.equal(routeText(order),text)
 assert.equal(routeText({...item,m:'wb'}),text)
 const [assembly]=normalizeWBFbs([fbs],[])
 assert.equal(routeText({...assembly,...wbRoutes([wb])(assembly)}),text)
 for(const other of [{...wb,srid:'wrong'},{...wb,supplierArticle:'wrong'},{...wb,srid:''}]){
  assert.deepEqual(wbRoutes([other])(assembly),{})
 }
 assert.deepEqual(wbRoutes([wb,{...wb,regionName:'Другой край'}])(assembly),{})
 assert.equal(matchingOrder([assembly],'wb',item,'demo'),assembly)
 assert.equal(matchingOrder([assembly],'wb',{...item,posting:'7'},'demo'),undefined)
 assert.equal(routeText(normalizeWBReports([{...wb,regionName:undefined}], [sale])[0]),text)
})
test('Направления ПК · точная связь выкупа с заказом, две копии, конфликт, отсутствие номера',()=>{
 const [order]=normalizeOzonPostings([posting],'ozon-fbs')
 const item={posting:'test-p',sku:'17'}
 assert.equal(routeText(matchingOrder([{...order,destination:''},order],'ozon',item,'demo')),route)
 for(const invalid of [{...item,sku:'18'},{...item,article:'wrong'},{...item,posting:''}]){
  assert.equal(matchingOrder([order],'ozon',invalid,'demo'),undefined)
 }
 assert.equal(matchingOrder([order,{...order,id:'other'}],'ozon',item,'demo'),undefined)
 assert.equal(matchingOrder([order],'wb',item,'demo'),undefined)
 for(const invalid of ['<img>','ул. Тестовая, дом 1','нет данных','user@example.org','123456 Город','не указан','—',{}])assert.equal(routeName(invalid),'')
})
test('Направления ПК · готовая история сохраняет ранее переданные поля, не подставляет кластер отправления',async()=>{
 const doc=rows=>({from:date,to:date,rows})
 const request=async(op,body,rows)=>ordersRead({kind:'order',op,body},async()=>doc(rows))
 const filter={since:time,to:time}
 const {postings}=await request('ozonFbo',{filter},[{...posting,financial_data:{cluster_to:'Север'}}])
 assert.equal(routeText(normalizeOzonPostings(postings,'ozon-fbo')[0]),'Кластер доставки · Север')
 const rows=await request('wbReportOrders',{dateFrom:date,flag:1},[wb])
 assert.equal(normalizeWBReports(rows,[])[0].destination,wb.regionName)
})
test('Направления ПК · сохранённый заказ FBS получает регион при сверке цен без повторного чтения',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root')
 const database={products:[],orderSnapshots:[]}
 let count=0
 const dispose=mountMarketplaceOrders({root,mode:'prepare',database,now:()=>new Date(now),save:()=>true,requester:async(op)=>{
  if(op==='wbOrders')return {orders:[fbs],next:0}
  if(op==='wbStatuses')return {orders:[{id:7,wbStatus:'sold'}]}
  if(op==='wbReportOrders'){count++;return [wb]}
  throw Error('Unexpected request')
 }})
 try{
  root.querySelector('#orders-source').value='wb-fbs'
  await root.querySelector('#orders-refresh').onclick()
  assert.equal(count,1)
  const [row]=database.orderSnapshots[0].rows
  assert.equal(row.destination,wb.regionName)
  assert.equal(row.origin,wb.warehouseName)
 }finally{dispose();dom.window.close()}
})

test('Направления ПК · готовая история Firebase, сегодняшние заказы напрямую, смена кабинета',async t=>{
 const {makeDesktopHandler}=await import('../desktop-copy.js')
 const {setDesktopHandler}=await import('../relay.js?v=0.2.587')
 const {orderRequest}=await import('../marketplace-orders.js')
 const at=Date.now(),day=n=>new Date(at+10800000+n*86400000).toISOString().slice(0,10)
 const yesterday=day(-1),today=day(0),month=yesterday.slice(0,7)
 const keys={wbToken:'synthetic-wb',ozonClient:'42',ozonKey:'synthetic-ozon'}
 const range=rows=>({from:yesterday,to:yesterday,rows})
 const docs={
  'orders-index':{wbReportOrders:at,wbOrders:at,ozonFbo:{[month]:at}},
  ['orders-ozonFbo-'+month]:range([{...posting,created_at:yesterday+'T09:00:00+03:00',financial_data:{cluster_to:'Тестовый север'}}]),
  ['orders-wbReportOrders-'+month]:range([{...wb,date:yesterday+'T09:00:00+03:00'}]),
  ['orders-wbOrders-'+month]:range([{order:{...fbs,createdAt:yesterday+'T09:00:00+03:00',regionName:'Тестовый край'},state:{id:fbs.id,wbStatus:'sold'}}])
 }
 let current=keys,switchAccount=false
 const reads=[],direct=[]
 setDesktopHandler(makeDesktopHandler({credentials:()=>current,reader:()=>async name=>{
  reads.push(name)
  if(switchAccount)current={...keys,ozonClient:'other'}
  return {at,data:docs[name]}
 }}))
 t.after(()=>setDesktopHandler(null))
 const request=(op,body)=>orderRequest(op,keys,body,async(url,options)=>{
  direct.push(op)
  return Response.json({postings:[{...posting,created_at:new Date(at).toISOString()}],has_next:false})
 })
 const rows=(source,d)=>loadOrderSource(source,{...orderPeriod(d,d,at),credentials:keys},request)
 assert.equal(routeText((await rows('ozon-fbo',yesterday))[0]),'Кластер доставки · Тестовый север')
 const wbHistory=await request('wbReportOrders',{dateFrom:yesterday,flag:1})
 assert.equal(normalizeWBReports(wbHistory,[])[0].destination,wb.regionName)
 assert.equal((await rows('wb-fbs',yesterday))[0].destination,wb.regionName)
 assert.deepEqual(direct,[])
 assert.ok(reads.includes('orders-ozonFbo-'+month))
 reads.length=0
 assert.equal(routeText((await rows('ozon-fbo',today))[0]),route)
 assert.deepEqual(reads,[])
 assert.deepEqual(direct,['ozonFbo'])
 switchAccount=true
 await assert.rejects(rows('ozon-fbo',yesterday),/Кабинет изменился/)
 assert.deepEqual(direct,['ozonFbo'])
})

test('Снимки ПК · идентификаторы продавцов, старая копия и смена кабинета',async()=>{
 const {orderOwner,ownedSnapshots}=await import('../order-route.js')
 const sid='12345678-1234-4234-8234-123456789012'
 const keys={wbToken:'demo.'+btoa(JSON.stringify({sid}))+'.demo',ozonClient:'42',ozonKey:'synthetic-key'}
 assert.equal(orderOwner('wb-fbw',keys),'wb:'+sid)
 assert.equal(orderOwner('ozon',keys),'ozon:42')
 assert.equal(orderOwner('wb',{wbToken:'synthetic'}),'')
 const legacy={source:'ozon-fbs'}
 const db={orderSnapshots:[legacy,{source:'ozon-fbo',owner:'ozon:42'},{source:'wb-fbs',owner:'wb:'+sid}]}
 assert.deepEqual(ownedSnapshots(db,keys),db.orderSnapshots)
 assert.deepEqual(ownedSnapshots(db,{...keys,ozonClient:'43'}),db.orderSnapshots.slice(2))
 assert.deepEqual(ownedSnapshots(db,{}),[])
 assert.deepEqual(ownedSnapshots(db,keys),db.orderSnapshots)
})

test('Снимки ПК · при смене кабинета не переносится история, ответ предыдущего кабинета отброшен',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root')
 const database={products:[],orderSnapshots:[]}
 let client='42',during=false
 const dispose=mountMarketplaceOrders({root,mode:'prepare',database,now:()=>new Date(now),save:()=>true,
  getCredentials:()=>({ozonClient:client,ozonKey:'synthetic'}),
  fetcher:async()=>{throw Error('No external requests')},
  requester:async op=>{
   assert.equal(op,'ozonFbo')
   const current=client
   if(during)client='44'
   return {postings:[{...posting,posting_number:'test-'+current}],has_next:false}
  }})
 try{
  root.querySelector('#orders-source').value='ozon-fbo'
  const refresh=()=>root.querySelector('#orders-refresh').onclick()
  await refresh()
  const first=database.orderSnapshots[0]
  assert.equal(first.owner,'ozon:42')
  first.rows[0].imageUrl='https://example.invalid/synthetic.jpg'
  client='43'
  await refresh()
  const next=database.orderSnapshots[0]
  assert.equal(next.owner,'ozon:43')
  assert.deepEqual(next.rows.map(r=>r.orderId),['test-43'])
  assert.ok(!next.rows[0].imageUrl)
  during=true
  await refresh()
  assert.equal(database.orderSnapshots[0],next)
 }finally{dispose();dom.window.close()}
})
