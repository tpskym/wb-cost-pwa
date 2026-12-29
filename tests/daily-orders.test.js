import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {recordCopyTime} from '../live-orders.js?v=0.2.587'
import {dailyRows,mountDailyOrders,wbDay} from '../daily-orders.js'

const date='2026-10-10',today='2026-10-11'
const keys={ozonClient:'fake',ozonKey:'test',wbToken:'test'}
const sale={saleID:'S1',srid:'r',date:'2026-10-09T21:15:00Z',supplierArticle:'A',finishedPrice:129,priceWithDisc:151}
const day=wbDay([sale,sale,{...sale,saleID:'R2'},{...sale,saleID:'S3',date:today+'T10:00:00'}],date)
const row={source:'wb-fbs',orderId:'123',wbRid:'r',sku:'A',quantity:1,price:150,orderedAt:'2026-10-09T21:00:00Z'}
const db={products:[{sku:'A',name:'Макет',skus:['333'],imageUrl:'https://example.org/a.png'}],orderSnapshots:[{source:row.source,from:date,to:date,rows:[row,{...row,orderedAt:today+'T00:00:00'}]}],wbBuyouts:{days:[day]}}
test('WB · продажа и заказ с разными ценами, полночь МСК, возврат, дубль',()=>{
 const {rows}=dailyRows(db,keys,date,today,'buyouts','wb',{},true)
 assert.equal(rows.length,1)
 assert.equal(rows[0].orderPrice,150)
 assert.equal(rows[0].price,129)
 assert.equal(rows[0].orderId,'123')
 assert.equal(rows[0].time,sale.date)
 assert.equal(dailyRows(db,keys,date,today,'orders','wb').rows.length,1)
})
test('Ozon · фото через SKU, сумма за две штуки и неизвестное количество',()=>{
 const item={sku:'333',quantity:2,paid:29900,sellerAmount:35000}
 const {rows}=dailyRows(db,keys,today,today,'buyouts','ozon',{ozon:{buyouts:[item,{...item,quantity:0}]}})
 assert.equal(rows[0].title,'Макет')
 assert.equal(rows[0].imageUrl,db.products[0].imageUrl)
 assert.equal(rows[0].price,149.5)
 assert.equal(rows[0].sellerPrice,175)
 assert.equal(rows[1].price,null)
})
test('Карточки, смена дня стрелками, вкладки без повторной загрузки, ошибка одной площадки',async()=>{
 const root=new JSDOM('<main/>').window.document.querySelector('main')
 let calls=0
 const stop=mountDailyOrders({root,database:{},getCredentials:()=>keys,mobile:true,read:async (s,d,db,scope)=>{
  recordCopyTime(scope,s,Date.now())
  calls++;if(s==='ozon')throw Error('unused')
  return day
 }})
 const find=s=>root.querySelector(s),buttons=root.querySelectorAll('.day-switch button')
 const input=find('input')
 input.value=date;input.oninput();buttons[1].click()
 await find('.day-load').onclick()
 assert.match(find('[role=status]').textContent,/Не обновлено: Ozon/)
 find('.day-card').click()
 assert.equal(find('.day-list details').open,true)
 assert.match(find('.day-list').textContent,/00:15 МСК/)
 assert.match(find('.day-list').textContent,/129 ₽/)
 find('.day-step button').click()
 assert.equal(input.value,'2026-10-09')
 assert.ok(!find('.day-card'))
 buttons[0].click();find('.day-step button:last-child').click()
 assert.equal(input.value,date)
 buttons[1].click()
 assert.ok(find('.day-card'))
 assert.equal(calls,2)
 stop()
})

test('Детали ПК · WB и Ozon разделены, выкуп получает направление из заказа предыдущего дня только в текущем кабинете',async()=>{
 const dom=new JSDOM('<main/>'),root=dom.window.document.querySelector('main')
 let seller=keys
 const photo='https://example.invalid/mock.jpg'
 const purchase={sku:'O',article:'O',posting:'mock-post',time:today+'T14:15:00',quantity:1,paid:29900,imageUrl:photo}
 const old={source:'ozon-fbs',id:'fbs:1:0',orderId:'mock-post',sku:'O',origin:'Запад',destination:'Восток',orderedAt:date+'T13:15:00'}
 const database={products:[],orderSnapshots:[{source:'ozon-fbs',from:date,to:date,rows:[old]}],
  stockSnapshots:[{source:'ozon-fbs',rows:[{sku:'O',imageUrl:'https://example.invalid/previous-account.jpg'}]}]}
 const stop=mountDailyOrders({root,database,getCredentials:()=>seller,standalone:true,read:async (source,d,db,scope)=>{
  if(source==='wb')return {day:d,items:[{...purchase,article:'W',posting:'mock-rid',origin:'Тестовый склад',destination:'Тестовый край'}]}
  if(source==='ozon'){
   recordCopyTime(scope,'ozonDays',Date.now())
   return {date:d,buyouts:[seller===keys?purchase:{...purchase,imageUrl:''}]}
  }
  const item={...row,source,orderedAt:d+'T13:15:00',imageUrl:photo}
  if(source==='wb-fbs')return {rows:[{...item,sku:'W',wbRid:'mock-rid'}]}
  if(source==='wb-fbw')return {rows:[],routes:()=>({origin:'Тестовый склад',destination:'Тестовый край'})}
  return {rows:source==='ozon-fbs'?[{...item,sku:'O',orderId:'mock-post',origin:'Запад',destination:'Восток'}]:[]}
 }})
 const find=s=>root.querySelector(s),tabs=root.querySelectorAll('.day-switch button'),input=find('[type=date]')
 const headings=()=>[...root.querySelectorAll('.day-market')].map(e=>e.dataset.market)
 try{
  input.value=date;input.oninput()
  await find('.day-load').onclick()
  assert.deepEqual(headings(),['wb','ozon'])
  assert.match(find('.day-market').textContent,/Заказов 1 · Позиций 1/)
  assert.match(find('.day-route').textContent,/Склад · Тестовый склад → Регион · Тестовый край/)
  tabs[1].click();input.value=today;input.oninput()
  await find('.day-load').onclick()
  assert.deepEqual(headings(),['wb','ozon'])
  assert.match(find('.day-market[data-market=ozon]+details .day-route').textContent,/Кластер отгрузки · Запад → Кластер доставки · Восток/)
  find('select').value='ozon';find('select').onchange()
  assert.deepEqual(headings(),['ozon'])
  seller={...keys,ozonClient:'other'}
  find('select').onchange()
  assert.ok(!find('.day-card'))
  await find('.day-load').onclick()
  assert.ok(find('.day-card'))
  assert.ok(!find('.day-route'))
  assert.equal(find('.day-card [data-marketplace-photo-url]').dataset.marketplacePhotoUrl,'')
  tabs[0].click();input.value=date;input.oninput()
  assert.ok(!find('.day-card'))
  assert.equal(database.orderSnapshots[0].rows[0],old)
 }finally{stop();dom.window.close()}
})

test('Детали ПК · товар без вложения показывает фото из выкупа и открывает его крупно',async()=>{
 const {indexedDB}=await import('fake-indexeddb'),{installImagePreview}=await import('../image-preview.js')
 const oldDB=globalThis.indexedDB,oldFetch=globalThis.fetch
 const dom=new JSDOM('<main/>'),doc=dom.window.document,root=doc.querySelector('main')
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'))}
 installImagePreview(doc)
 globalThis.indexedDB=indexedDB
 const requests=[],url='https://example.invalid/fixture.webp'
 globalThis.fetch=async address=>{requests.push(address);return new Response(new Uint8Array([1,2]),{headers:{'Content-Type':'image/webp'}})}
 const database={id:crypto.randomUUID(),products:[{id:'p',sku:'A',skus:['333'],name:'Макет'}]}
 const stop=mountDailyOrders({root,database,getCredentials:()=>keys,standalone:true,read:async source=>{
  assert.equal(source,'ozon')
  return {date,buyouts:[{sku:'333',imageUrl:url,quantity:1,paid:20000}]}
 }})
 try{
  root.querySelector('.day-switch button:nth-child(2)').click()
  root.querySelector('select').value='ozon'
  await root.querySelector('.day-load').onclick()
  for(let i=0;i<150&&!root.querySelector('.day-card img');i++)await new Promise(resolve=>setTimeout(resolve,5))
  const img=root.querySelector('.day-card img')
  assert.ok(img)
  assert.match(img.src,/^blob:/)
  assert.deepEqual(requests,[url])
  img.click()
  assert.equal(doc.querySelector('.full-image-viewer img')?.src,img.src)
  assert.equal(root.querySelector('.day-list details').open,false)
  assert.equal(database.orderSnapshots,undefined)
 }finally{stop();dom.window.close();globalThis.fetch=oldFetch;globalThis.indexedDB=oldDB}
})

test('Детали ПК · сохранённый день и готовый отчёт Firebase без фото не запрашивают площадки',async()=>{
 const dom=new JSDOM('<main/>'),root=dom.window.document.querySelector('main')
 const previous=globalThis.fetch,requests=[]
 globalThis.fetch=async address=>{requests.push(address);throw Error('Запросы к площадкам не ожидаются')}
 const database={products:[{id:'p',sku:'A'}],ozonAnalytics:{accounts:[{clientId:keys.ozonClient,days:[{date,buyouts:[{article:'A',paid:19000,quantity:1}]}]}]}}
 let reads=0
 const stop=mountDailyOrders({root,database,getCredentials:()=>keys,standalone:true,read:async(source,d,db,scope)=>{
  reads++
  recordCopyTime(scope,'wbReportSales',Date.now())
  return day
 }})
 try{
  const input=root.querySelector('input[type=date]'),market=root.querySelector('select')
  input.value=date;input.oninput()
  root.querySelector('.day-switch button:nth-child(2)').click()
  assert.match(root.querySelector('.day-card').textContent,/Нет фото/)
  assert.equal(reads,0)
  market.value='wb';market.onchange()
  await root.querySelector('.day-load').onclick()
  assert.equal(reads,1)
  assert.match(root.querySelector('.day-card').textContent,/Нет фото/)
  assert.deepEqual(requests,[])
 }finally{stop();dom.window.close();globalThis.fetch=previous}
})

test('Детали ПК · снимки заказов и остатков с владельцем используются только в своём кабинете',()=>{
 const source='ozon-fbs',owner='ozon:fake',sku='O',posting='mock-post'
 const imageUrl='https://example.invalid/saved.jpg'
 const data={products:[],orderSnapshots:[{source,owner,from:date,to:date,rows:[
  {source,id:'fbs:1:0',orderId:posting,sku,origin:'Запад',destination:'Восток',orderedAt:date+'T13:15:00'}
 ]}],stockSnapshots:[{source,owner,rows:[{sku,imageUrl}]}]}
 const live={ozon:{date:today,buyouts:[{article:sku,posting,time:today+'T14:15:00',quantity:1,paid:29900}]}}
 const get=credentials=>dailyRows(data,credentials,today,today,'buyouts','ozon',live).rows[0]
 assert.equal(get(keys).origin,'Запад')
 assert.equal(get(keys).imageUrl,imageUrl)
 const foreign=get({...keys,ozonClient:'other'})
 assert.ok(!foreign.origin&&!foreign.destination&&!foreign.imageUrl)
})

test('ПК · возвраты и отмены рядом с выкупами, приоритет возврата, дата, поиск и площадка',async()=>{
 const dom=new JSDOM('<div></div>'),root=dom.window.document.querySelector('div')
 const samples=[
  ['wb-fbw','Продан','','saleID=R22'],['wb-fbs','Отменён'],
  ['ozon-fbs','Отменён','posting_returned_to_warehouse','cancelled'],
  ['ozon-fbo','В пути','Отменено'],['wb-fbs','Заказан']
 ].map(([source,status,substatus='',rawStatus=''],i)=>({...row,source,status,substatus,rawStatus,orderId:String(i),sku:'demo'+i,currency:'RUB'}))
 const database={products:[],orderSnapshots:[...new Set(samples.map(r=>r.source))].map(source=>({source,from:date,to:date,rows:samples.filter(r=>r.source===source)}))}
 const calls=[]
 const stop=mountDailyOrders({root,database,getCredentials:()=>keys,standalone:true,read:async(source,d,db,k,signal,kind)=>{
  calls.push([source,d,kind]);return {rows:samples.filter(r=>r.source===source)}
 }})
 try{
  const find=s=>root.querySelector(s),count=s=>root.querySelectorAll(s).length
  const input=find('[type=date]'),tabs=root.querySelectorAll('.day-switch button')
  input.value=date;input.oninput()
  assert.equal(count('.day-card'),5)
  assert.equal(tabs[2].textContent,'Возвраты и отмены')
  tabs[2].click()
  assert.equal(count('.day-card'),4)
  assert.equal(count('[data-outcome=return]'),2)
  assert.equal(count('[data-outcome=cancel]'),2)
  assert.equal(count('.day-market'),2)
  assert.equal(input.value,date)
  assert.doesNotMatch(find('.day-list').textContent,/Выкуплен/)
  const market=find('select'),search=find('[type=search]')
  market.value='ozon';market.onchange()
  assert.equal(count('.day-card'),2)
  search.value='demo2';search.oninput()
  assert.equal(count('.day-card'),1)
  assert.equal(find('.sale-outcome').textContent,'Возврат')
  assert.deepEqual(calls,[])
  await find('.day-load').onclick()
  assert.deepEqual(calls.sort(),[['ozon-fbo',date,'exceptions'],['ozon-fbs',date,'exceptions']])
  find('.day-step button').click()
  assert.equal(count('.day-card'),0)
  tabs[0].click()
  assert.equal(count('.sale-outcome'),0)
 }finally{stop();dom.window.close()}
})

test('WB · обычные заказы не затирают возвраты и не подменяют отдельный отчёт',()=>{
 const source='wb-fbw'
 const order={...row,source,status:'Заказан'}
 const returned={...order,status:'Возврат',eventAt:today+'T15:00:00'}
 const live={[source]:{rows:[order]}}
 const view=database=>dailyRows(database,keys,date,today,'exceptions','wb',live)
 assert.ok(view({}).missing.includes('WB · возвраты'))
 live.wbExceptions={rows:[returned]}
 assert.equal(view({}).rows[0].outcome,'return')
 assert.equal(dailyRows({},keys,date,today,'orders','wb',live).rows[0].status,'Заказан')
 live.wbExceptions={rows:[order]}
 assert.equal(view({orderSnapshots:[{source,from:date,to:today,rows:[returned]}]}).rows[0].outcome,'return')
})

test('WB · известная дата заказа исключает повтор возврата в день события, FBS получает маршрут',()=>{
 const order={...row,source:'wb-fbw',status:'Заказан'}
 const event={...order,orderedAt:'',eventAt:today+'T15:00:00',status:'Возврат'}
 const first={'wb-fbw':{rows:[order]}}
 const second={'wb-fbw':{rows:[],routes:()=>({destination:'Регион'})},wbExceptions:{rows:[event],routes:()=>({origin:'Склад'})},'wb-fbs':{rows:[{...row,orderedAt:today+'T12:00:00',status:'Отменён'}]}}
 const view=(d,live)=>dailyRows({},keys,d,today,'exceptions','wb',live).rows
 assert.equal(view(today,second).length,2)
 const current=view(today,{...second,history:[first]})
 assert.equal(current.length,1)
 assert.equal(current[0].origin,'Склад')
 assert.equal(current[0].destination,'Регион')
 assert.equal(view(date,{...first,history:[second]})[0].outcome,'return')
})

test('desktop ledger resolves numeric Ozon buyouts to a stored photo without a matching order',async()=>{
 const {blankProduct}=await import('../calc.js')
 const {ledgerProducts}=await import('../cost-report.js')
 const p={...blankProduct(),sku:'demo',listingDrafts:{ozon:{mode:'update',loadedId:'demo',productURL:'https://www.ozon.ru/product/3355/'}}}
 const database={products:[p]}
 database.products=ledgerProducts(database)
 const {rows}=dailyRows(database,keys,today,today,'buyouts','ozon',{ozon:{buyouts:[{sku:'3355',quantity:1,paid:18000}]}})
 assert.equal(rows[0].product?.id,p.id)
 assert.equal(rows[0].sku,'demo')
})
