const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {JSDOM}=require(fs.existsSync('../daily-finance.js')?'jsdom':'../../wb-cost-pwa/node_modules/jsdom')
const assets='app/src/main/assets/'
const script=fs.readFileSync(assets+'reports.js','utf8')
function day(n=0){
  return new Date(Date.now()+10800000+n*86400000).toISOString().slice(0,10)
}
const keys={wbToken:'fake.'+Buffer.from(JSON.stringify({sid:'12345678-1234-4123-a123-123456789012'})).toString('base64url')+'.local',ozonClient:'987',ozonKey:'placeholder',adsId:'123'}
const row=(source,i,n=0)=>({id:source+i,source,orderId:String(i),sku:'article',name:'Товар',status:'Доставлен',orderedAt:day(n)+'T00:00:00+03:00',price:300,quantity:1,currency:'RUB'})
function base(){
  return {products:[{id:'article:article',sku:'article',name:'Товар',skus:['333']}],catalogueStamp:Date.now(),
    orderSnapshots:['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo'].map(source=>({source,from:day(-47),to:day(),updatedAt:new Date().toISOString(),rows:[]}))}
}
test('APP-048 · новый пуш опережает старый GET при занятом экране и завершает свой токен',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  const done=[]
  let release,events=0
  w.addEventListener('workshop-live-refresh',()=>events++)
  w.document.querySelector('#orders-refresh').disabled=true
  w.Android.finished=(started,delay,token)=>done.push([token,delay])
  const first=new Promise(resolve=>{
   w.Android.request=(id,url,method)=>{
    assert.equal(method,'GET')
    assert.match(url,/^https:\/\/firestore\.googleapis\.com\//)
    if(!release){release=()=>w.answer(id,{failed:true});resolve()}
    else setTimeout(()=>w.answer(id,{status:200,body:JSON.stringify(x.response)}),1)
   }
  })
  const push=token=>w.mobile.sync(true,false,'live',true,token)
  const older=push('p1')
  await first
  await push('p2')
  assert.deepEqual(done,[['p2',0]])
  assert.equal(events,2)
  assert.equal(a.data.all.today,2)
  assert.equal(a.data.buyouts.today,1)
  release()
  await older
  assert.deepEqual(done,[['p2',0],['p1',0]])
  assert.ok(!a.data.all.failed&&!a.data.buyouts.failed)
  assert.equal(a.data.all.stamp,x.at)
  assert.equal(w.document.querySelector('#orders-refresh').disabled,true)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('APP-048 · после пуша заказам и выкупам нужен новый общий GET, при отказе видны время и причина',async()=>{
 const x=liveFixture()
 let online=true
 const a=open(x.db,()=>online?x.response:null,x.bridge),w=a.w
 try{
  const done=[]
  w.Android.finished=(started,delay,token)=>done.push([token,delay])
  const tap=scope=>w.mobile.sync(true,false,scope,true,scope)
  await w.mobile.sync(true,false,'live',true,'push')
  online=false
  await Promise.all([tap('sales'),tap('buyouts')])
  assert.equal(a.requests.length,2)
  for(const d of [a.data.all,a.data.buyouts]){
   assert.ok(d.failed)
   assert.match(d.reason,/Нет связи · .*\d\d:\d\d/)
   assert.equal(d.stamp,x.at)
  }
  assert.deepEqual(done.sort(),[['buyouts',65],['push',0],['sales',65]])
  online=true
  await Promise.all([tap('sales'),tap('buyouts')])
  assert.equal(a.requests.length,3)
  assert.equal(a.data.all.today,2)
  assert.equal(a.data.buyouts.today,1)
  assert.ok(!a.data.all.failed&&!a.data.buyouts.failed)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('APP-048 · совмещённый виджет обновляет заказы даже сразу после пуша',async()=>{
 const x=liveFixture(),a=open(x.db,url=>url.pathname.endsWith(x.id)?x.response:null,x.bridge),w=a.w
 try{
  await w.mobile.sync(true,false,'live',true,'push')
  await w.mobile.sync(true,false,'combined')
  assert.equal(a.requests.filter(url=>url.endsWith(x.id)).length,2)
  assert.ok(a.requests.every(url=>url.startsWith('https://firestore.googleapis.com/')))
  assert.equal(a.data.combined.orderBars.at(-1),2)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('APP-048 · более новый документ со старыми частями сохраняет время показанных данных',async()=>{
 for(const all of [false,true]){
  const first=liveFixture()
  const second=liveFixture({},parts=>{
   for(const [name,part] of Object.entries(parts)){
    if(!all&&name!=='wbReportSales')continue
    part.at-=all?3600000:300000
    if(name.startsWith('wb'))part.rows=[]
    if(name==='ozonDays')for(const d of part.rows)d.updatedAt=new Date(part.at).toISOString()
   }
  },first)
  const replies=[first.response,second.response]
  const a=open(first.db,()=>replies.shift(),first.bridge),w=a.w
  try{
   await w.mobile.sync(true,false,'live',true,'first')
   await w.mobile.sync(true,false,'live',true,'second')
   assert.equal(a.data.all.today,2)
   assert.equal(a.data.buyouts.today,1)
   assert.equal(a.data.buyouts.stamp,first.at)
   assert.match(a.data.buyouts.reason,/Старая копия · .*\d\d:\d\d/)
   if(all)for(const d of [a.data.wb,a.data.ozon,a.data.created,a.data.all]){
    assert.equal(d.stamp,first.at)
    assert.match(d.reason,/Старая копия/)
   }
   assert.equal(a.requests.length,2)
   assert.deepEqual(a.errors,[])
  }finally{w.close()}
 }
})
test('APP-048 · первая загрузка с разным временем выкупов показывает время более раннего отчёта',async()=>{
 const x=liveFixture({},parts=>{parts.wbReportSales.at-=3600000})
 const a=open(x.db,()=>x.response,x.bridge)
 try{
  await a.w.mobile.sync(true,false,'live',true,'first')
  assert.equal(a.data.buyouts.stamp,x.at-3600000)
  assert.match(a.data.buyouts.reason,/Задержка/)
  assert.equal(a.data.all.stamp,x.at)
 }finally{a.w.close()}
})
test('APP-048 · неожиданно пустой день WB или Ozon сохраняет числа и показывает предупреждение',async()=>{
 for(const market of ['WB','Ozon']){
  const first=liveFixture({},parts=>{
   parts.ozonDays.rows[0].buyouts=[{sku:'article',quantity:1,amount:15000}]
  })
  const second=liveFixture({},parts=>{
   if(market==='WB'){
    parts.wbReportSales.rows=[]
    parts.ozonDays.rows[0].buyouts=[{sku:'article',quantity:1,amount:15000}]
   }
  },first)
  const replies=[first.response,second.response]
  const a=open(first.db,()=>replies.shift(),first.bridge),w=a.w
  try{
   await w.mobile.sync(true,false,'live',true,'first')
   assert.equal(a.data.buyouts.today,2)
   await w.mobile.sync(true,false,'buyouts',true,'second')
   assert.equal(a.data.buyouts.today,2)
   assert.equal(a.data.buyouts.stamp,first.at)
   assert.equal(a.data.buyouts.partial,true)
   assert.ok(a.data.buyouts.reason.startsWith(market+' · не обновлено · '),a.data.buyouts.reason)
   assert.deepEqual(a.errors,[])
  }finally{w.close()}
 }
})
// Legacy reporting fixtures emulate the Performance service without Android or Firebase.
async function mockPerformance(op,body,signal){
  if(op==='ping')return {version:2}
  const prefix='https://api-performance.ozon.ru/api/client/'
  const endpoint={token:'token',campaigns:'campaign?advObjectType=SKU&pageSize=100&page='+body.page,
    recent:'statistics/products/sku',submit:'statistics',status:'statistics/'+body.uuid,report:'statistics/report?UUID='+body.uuid}[op]
  if(!endpoint)throw Error('Неизвестный метод')
  const payload=op==='recent'?body:op==='submit'?{...body,groupBy:'DATE'}:op==='token'?{}:null
  const response=await this.fetch(prefix+endpoint,{method:payload?'POST':'GET',body:payload?JSON.stringify(payload):'',
    signal:AbortSignal.any([signal,AbortSignal.timeout(45000)].filter(Boolean))}).catch(e=>{
       signal?.throwIfAborted()
       if(e.name==='TimeoutError')throw e
       throw Object.assign(Error('Ozon Performance недоступен'),{code:'PERFORMANCE_NETWORK'})
    })
  if(!response.ok){
    const denied=[401,403].includes(response.status)
    throw Object.assign(Error(denied?'Проверьте доступ Ozon Performance в настройках':'Ozon Performance · HTTP '+response.status),
      {status:response.status,retryAfter:response.headers.get('Retry-After'),code:denied?'PERFORMANCE_ACCESS_DENIED':undefined})
  }
  return op==='report'?response.text():response.json()
}

function open(db,reply,bridge={},source=script){
  const dom=new JSDOM(fs.readFileSync(assets+'index.html','utf8'),{url:bridge.liveKey||bridge.nativeOrigin?'https://appassets.androidplatform.net/index.html':'https://mock.invalid/index.html',runScripts:'outside-only',pretendToBeVisual:true})
  const w=dom.window,errors=[],requests=[]
  let widget,stored
  Object.assign(w,{Response,TextDecoder,TextEncoder,AbortSignal,AbortController,structuredClone,scrollTo(){},CSS:{escape:String},
    Android:{...bridge,config:()=>JSON.stringify(keys),read:()=>JSON.stringify(db),save:json=>{stored=JSON.parse(json);return true},
      scheduleHistory:bridge.scheduleHistory??(()=>{}),historyDone(id,delay){w.lastDelay=delay},allSales(){w.mobile.show(0)},snapshot:json=>widget=JSON.parse(json),cancel(){},finished(){},settings(){},selected(){},
      request(id,url,method,raw){requests.push(url);const body=reply?.(new URL(url),raw&&JSON.parse(raw),method)
        setTimeout(()=>w.answer(id,body?.__native??(body?{status:200,body:JSON.stringify(body)}:{failed:true})),0)}}})
  if(bridge.liveKey)Object.defineProperty(w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle})
  w.addEventListener('error',e=>errors.push(e.message))
  w.eval(source)
  if(!bridge.liveKey&&!bridge.nativeOrigin)w.adsRequest=mockPerformance.bind(w)
  return {w,errors,requests,get data(){return widget},get db(){return stored}}
}
test('Сводки и дни · 48 дней, 4 схемы, один заказ с двумя позициями',()=>{
 const db=base()
 const [wb,other,oz]=db.orderSnapshots
 for(let i=0;i<77;i++)wb.rows.push(row(wb.source,i,-5-i%43))
 wb.rows.push({...wb.rows[0],id:'second-item'})
 for(let i=0;i<122;i++)oz.rows.push(row(oz.source,i,-5-i%43))
 for(let i=0;i<31;i++)oz.rows.push(row(oz.source,200+i,i<4?0:-1-i%4))
 const a=open(db)
 try{
   assert.equal(a.data.wb.avg,1.6);assert.equal(a.data.ozon.avg,3.19)
   assert.equal(a.data.all.total,230);assert.equal(a.data.all.avg,4.79);assert.equal(a.data.all.today,4)
   assert.equal(a.data.all.rolling,6.2);assert.equal(a.data.all.bars.length,14)
   assert.equal(a.data.all.rank,1+a.data.all.bars.filter(n=>n>4).length+
    Array.from({length:34},(_,i)=>[...wb.rows.slice(0,77),...oz.rows].filter(r=>r.orderedAt.startsWith(day(i-47))).length).filter(n=>n>4).length)
   assert.doesNotMatch(a.w.document.body.textContent,/Печать модели|Открыть этикетку|Расчётная прибыль/)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Шесть отчётов аналитики запускаются без компьютера',async()=>{
 const a=open(base())
 try{
  for(const name of ['accruals','price-profit','product-orders','clusters','funnel','promotion']){
    a.w.mobile.show(1,name)
    const panel=a.w.document.querySelector('[data-analytics-report-panel="'+name+'"]')
    assert.ok(!panel.hidden && panel.textContent.trim().length>20,name)
    assert.doesNotMatch(panel.textContent,/Расчётная прибыль|Прибыль на шт|Установите расширение/)
  }
  await new Promise(resolve=>setTimeout(resolve,80))
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Синхронизация · Ozon продолжает работу при сбое WB, реклама без привязки к каталогу, повтор не дублирует',async()=>{
 const db=base();db.orderSnapshots[1].rows.push(row('wb-fbw',8,-1))
 const reply=(url,body)=>{
  const path=url.pathname
  if(path.endsWith('/token'))return {access_token:'native'}
  if(path.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'},{id:'2',paymentType:'CPC'}]}
  if(path.endsWith('/products/sku'))return {rows:[{campaignId:'1',sku:'333',views:50,toCart:3,orders:2,modelOrders:0,expense:10,sales:100,totalSales:120},
   {campaignId:'2',sku:'999',views:40,toCart:2,orders:1,modelOrders:3,expense:20,sales:400,modelSales:600,totalSales:1500}]}
  if(path.includes('/posting/'))return {postings:path.includes('/fbs/')?[{posting_number:'321',status:'delivered',created_at:new Date(Date.now()-10000).toISOString(),
    products:[{offer_id:'article',name:'Товар',price:'300',quantity:1}]}]:[],has_next:false}
 }
 const a=open(db,reply)
 try{
  await a.w.mobile.sync()
  assert.equal(a.data.wb.total,1)
  assert.equal(a.data.ozon.total,1)
  assert.equal(a.data.ads.views,90)
  assert.equal(a.data.ads.cart,5);assert.equal(a.data.ads.modelOrders,3)
  assert.equal(a.data.ads.orders,3);assert.equal(a.data.ads.ratio,2.73) // 30 ₽ / 1100 ₽
  await a.w.mobile.sync()
  assert.equal(a.data.all.total,2)
  assert.equal(a.data.ads.views,90)
  assert.equal(a.db.orderSnapshots.length,4)
  assert.equal(a.db.ozonPromotion.products.length,2)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Пустой ответ за сегодня не переносит предыдущие показы в виджет',async()=>{
 let empty=false
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/token'))return {access_token:'native'}
   if(url.pathname.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'}]}
   if(url.pathname.endsWith('/products/sku'))return {rows:empty?[]:[{campaignId:'1',sku:'333',views:50}]}
 })
 try{
   await a.w.mobile.sync()
   assert.equal(a.data.ads.views,50)
   empty=true
   await a.w.mobile.sync()
   assert.ok(!a.data.ads.views)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Виджет «Заказы сегодня» и список используют общую дату создания МСК',()=>{
 const db=base()
 const wb=row('wb-fbs',1),oz=row('ozon-fbs',1)
 db.orderSnapshots[0].rows.push({...wb,orderedAt:day(-1)+'T21:00:00Z'},{...row('wb-fbs',2),orderedAt:day(-1)+'T20:59:59Z'})
 db.orderSnapshots[2].rows.push(oz,{...oz,id:'more',sku:'two',name:'Вторая позиция'}, {...row('ozon-fbs',2),dateLabel:'Начало обработки'})
 const a=open(db)
 try{
   assert.equal(a.data.created.total,2)
   assert.equal(a.data.created.wb,1);assert.equal(a.data.created.ozon,1)
   a.w.mobile.show(0,'today')
   const box=a.w.document.querySelector('.today-list')
   assert.equal(box.querySelectorAll('article').length,2)
   assert.equal(box.querySelectorAll('.today-item').length,3)
   assert.match(box.textContent,/Wildberries/);assert.match(box.textContent,/Ozon/);assert.match(box.textContent,/Вторая позиция/)
   box.querySelector('button').click()
   assert.ok(box.hidden)
   assert.equal(a.w.document.querySelectorAll('#orders-chart .h-order').length,14)
   assert.equal(a.w.document.querySelectorAll('#orders-chart [aria-current=date] .has-total').length,1)
   assert.equal(a.w.document.querySelectorAll('#orders-chart svg,[data-chart-type]').length,0)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Догрузка заказов переживает перезапуск, паузу и временную ошибку',async()=>{
 const a=open(base())
 let b
 try{
  const d=a.w.document
  d.querySelector('#orders-source').value='ozon-fbs'
  d.querySelector('#orders-from').value=day(-10)
  d.querySelector('[data-queue-history=sales]').click()
  assert.equal(a.db?.history?.parts.length,2,d.querySelector('#notice').textContent)
  await a.w.mobile.historyStep('fail')
  assert.ok(a.w.lastDelay>=60)
  assert.equal(a.db.history.done,0)
  const toggle=d.querySelector('.history-job button')
  toggle.click();assert.equal(a.db.history.paused,true)
  toggle.click()
  b=open(a.db,url=>url.pathname.includes('/posting/')?{postings:[],has_next:false}:null)
  await b.w.mobile.historyStep('retry')
  assert.equal(b.db.history.done,7,JSON.stringify(b.db.history))
  await b.w.mobile.historyStep('last')
  assert.equal(b.db.history.done,11);assert.equal(b.w.lastDelay,0)
  assert.deepEqual([...a.errors,...b.errors],[])
 }finally{a.w.close();b?.w.close()}
})
test('Реклама по дням, кампаниям и товарам, фокус после перерисовки',async()=>{
 const a=open(base(),url=>{
  if(url.pathname.endsWith('/token'))return {access_token:'native'}
  if(url.pathname.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'}]}
  if(url.pathname.endsWith('/products/sku'))return {rows:[{campaignId:'1',sku:'333',views:50,toCart:3,orders:2,expense:10,sales:100,totalSales:120}]}
 })
 try{
  await a.w.mobile.sync()
  a.w.mobile.show(1,'promotion')
  await new Promise(resolve=>setTimeout(resolve,80))
  const d=a.w.document
  function checkOrder(view){
    const cards=Array.from(d.querySelectorAll('[data-promotion-table="'+view+'"] > article'))
    const dates=cards.slice(0,-1).map(card=>card.querySelector('time')?.dateTime)
    assert.ok(dates.length>1,view)
    assert.equal(dates[0],day())
    assert.deepEqual(dates,[...dates].sort().reverse())
    assert.equal(cards.filter(card=>card.classList.contains('report-total')).length,1)
    assert.equal(cards.at(-1).dataset.key,view+'-total')
    assert.match(cards.at(-1).querySelector('header').textContent,/Итого/)
  }
  for(const view of ['summary','products']){
    d.querySelector('[data-promotion-view="'+view+'"]').click()
    const card=d.querySelector('[data-key="'+view+'-'+day()+'"]')
    assert.ok(card,view+' '+d.querySelector('[data-analytics-report-panel=promotion]').textContent.slice(-180))
    checkOrder(view)
    assert.match(card.textContent,/50/)
    assert.equal(d.querySelectorAll('table[data-promotion-table]').length,0)
  }
  assert.ok(d.querySelector('.promotion-cart-day .cart-column'))
  assert.equal(d.querySelector('.promotion-cart-plot svg'),null)
  const sel='[data-key="products-'+day()+'"] [data-refresh-performance-day]'
  for(let i=0;i<100&&d.querySelector(sel)?.disabled;i++)await new Promise(r=>setTimeout(r,25))
  const previous=d.querySelector(sel)
  previous.click()
  assert.equal(d.querySelector(sel).closest('article').querySelector('.refresh-result').dataset.state,'loading')
  for(let i=0;i<100&&(previous.isConnected||d.querySelector(sel)?.disabled);i++)await new Promise(r=>setTimeout(r,25))
  assert.ok(!previous.isConnected)
  checkOrder('products')
  const result=d.querySelector(sel).closest('article').querySelector('.refresh-result')
  assert.equal(result,null)
  assert.equal(d.querySelector(sel).getAttribute('aria-busy'),'false')
  assert.equal(d.querySelector('[data-promotion-status]').textContent,'')
  assert.equal(d.querySelector('[data-promotion-status]').hidden,true)
  assert.ok(d.activeElement===d.querySelector(sel),d.activeElement.tagName)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Архив рекламы продолжает скачивать запрошенный отчёт без повторного создания',async()=>{
 const db=base(),date=day(-9),uuid='0c159c60-ab92-46d9-9a6b-d225dbf5c7b1'
 db.history={kind:'ads',from:date,to:date,done:0,total:1,parts:[{source:'ads',from:date,to:date,days:1}]}
 let submits=0,online=false
 const reply=url=>{
   const path=url.pathname
   if(path.endsWith('/token'))return {access_token:'native'}
   if(path.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'}]}
   if(path.endsWith('/statistics')){submits++;return {UUID:uuid}}
   if(path.endsWith(uuid))return {state:'OK'}
   if(path.endsWith('/report')&&online){
    const csv='"Дата;SKU;Показы;Клики;Расход, ₽, с НДС;Заказы;Продажи, ₽"\r\n"'+date.split('-').reverse().join('.')+';333;100;4;50;3;600"'
    return {__native:{status:200,body:Buffer.from(csv).toString('base64')}}
   }
 }
 const a=open(db,reply)
 let b
 try{
  await a.w.mobile.historyStep('archive')
  assert.equal(submits,1)
  assert.equal(a.db.history.done,0)
  assert.equal(Object.values(a.db.history.parts[0].tickets)[0],uuid)
  online=true
  b=open(a.db,reply)
  await b.w.mobile.historyStep('resume')
  assert.equal(submits,1)
  assert.equal(b.db.history.done,1,JSON.stringify(b.db.history))
  assert.equal(b.db.ozonPromotion.products[0].performance.rows[0].day,date)
  assert.ok(!b.data.ads.views)
 }finally{a.w.close();b?.w.close()}
})
test('Начисления открываются карточками и ставятся в очередь за выбранный период',()=>{
 const a=open(base())
 try{
  a.w.mobile.show(1,'accruals')
  const d=a.w.document,form=d.querySelector('.ozon-analytics form')
  form.elements.from.value=day(-2);form.elements.to.value=day()
  form.querySelector('[data-queue-history=money]').click()
  assert.equal(a.db.history.total,6)
  assert.equal(a.db.history.parts.length,4)
  assert.ok(d.querySelector('.analytics-table-scroll .money-list .report-card'))
  assert.equal(d.querySelector('.accrual-plot'),null)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Оперативная реклама без даты загружается по одному дню после архива',async()=>{
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/token'))return {access_token:'native'}
   if(url.pathname.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'}]}
   if(url.pathname.endsWith('/products/sku'))return {rows:[{campaignId:'1',sku:'333',views:77}]}
 })
 try{
   a.w.mobile.show(1,'promotion')
   const d=a.w.document,form=d.querySelector('[data-promotion-filters]')
   form.elements.from.value=day(-1);form.elements.to.value=day()
   d.querySelector('[data-queue-history=ads]').click()
   assert.deepEqual(a.db.history.parts.map(p=>p.days),[1,1])
   for(let i=0;i<100&&d.querySelector('[data-load-performance]').disabled;i++)await new Promise(r=>setTimeout(r,25))
   await a.w.mobile.historyStep('yesterday')
   await a.w.mobile.historyStep('today')
   assert.equal(a.db.history.done,2)
   assert.equal(a.data.ads.views,77)
   assert.equal(a.db.ozonPromotion.products[0].performance.rows.length,2)
 }finally{a.w.close()}
})

test('При обновлении начислений каждое число сохраняет собственную позицию и раскрытые разделы',()=>{
 const a=open(base())
 try{
  const d=a.w.document,root=d.createElement('div'),table=d.createElement('table')
  d.body.append(root);root.append(table)
  const draw=amount=>{
    table.innerHTML='<thead><tr><th>Название</th><th>19.12.2026<small>WB</small></th><th>20.12.2026<small>WB</small></th><th>Всего за период<small>WB</small></th></tr></thead>'+
    '<tbody><tr><th><button data-analytics-group="sales">Продажи</button></th><td>'+amount+'</td><td>12</td><td>42</td></tr>'+
    '<tr data-analytics-detail="sales"><th>К выплате</th><td>5</td><td>4</td><td>9</td></tr></tbody>'
    a.w.accrualCards(table)
  }
  draw(30)
  const sel='[data-key="money-19.12.2026"] details'
  assert.equal(new Set([...root.querySelectorAll('article')].map(c=>c.dataset.key)).size,3)
  root.querySelector(sel).open=true
  draw(37)
  assert.ok(root.querySelector(sel).open)
  assert.equal(root.querySelectorAll('details[open]').length,1)
 }finally{a.w.close()}
})
test('Остановка из уведомления прерывает запрос, сохраняет дни и защищает от устаревшей кнопки',async()=>{
 const notices=[]
 let cancelled=0,stopped=''
 const bridge={historyNotice(...args){notices.push(args)},historyStopped:id=>id===stopped,cancelHistory:()=>cancelled++,historyNotificationsEnabled:()=>true}
 const reply=url=>url.pathname.includes('/posting/')?{postings:[],has_next:false}:null
 const a=open(base(),reply,bridge)
 let b
 try{
  const d=a.w.document
  d.querySelector('#orders-source').value='ozon-fbs'
  d.querySelector('#orders-from').value=day(-9)
  d.querySelector('[data-queue-history=sales]').click()
  const id=a.db.history.id
  assert.deepEqual(notices.at(-1).slice(0,4),[id,'sales',0,10])
  assert.equal(notices.at(-1)[5],true)
  await a.w.mobile.historyStep('one')
  assert.equal(notices.at(-1)[2],7)
  const persisted=a.db
  const p=a.w.mobile.historyStep('two')
  stopped=id
  a.w.mobile.pauseHistory(id)
  await p
  assert.equal(notices.at(-1)[0],'')
  assert.equal(a.db.history.paused,true);assert.equal(cancelled,1)
  assert.equal(a.db.history.done,7)
  b=open(persisted,reply,bridge)
  assert.equal(b.db.history.paused,true)
  b.w.document.querySelector('.history-job button').click()
  assert.notEqual(b.db.history.id,id)
  b.w.mobile.pauseHistory(id)
  assert.equal(b.db.history.paused,false)
  await b.w.mobile.historyStep('three')
  assert.equal(b.db.history.done,10)
  assert.equal(b.w.document.querySelector('.history-job').hidden,true)
  assert.equal(notices.at(-1)[0],'')
  assert.deepEqual([...a.errors,...b.errors],[])
 }finally{a.w.close();b?.w.close()}
})
test('Ozon без статистики или с ошибкой не даёт ложного подтверждения обновления дня',async()=>{
 let result='ok'
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/token'))return result==='error'?{__native:{status:403,body:'{}'}}:{access_token:'native'}
   if(url.pathname.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'}]}
   if(url.pathname.endsWith('/products/sku'))return {rows:result==='empty'?[]:[{campaignId:'1',sku:'333',views:77}]}
 })
 try{
   await a.w.mobile.sync()
   a.w.mobile.show(1,'promotion')
   const d=a.w.document,sel='[data-key="summary-'+day()+'"]'
   const idle=async()=>{
     for(let i=0;i<120&&d.querySelector('[data-load-performance]').disabled;i++)await new Promise(r=>setTimeout(r,25))
   }
   await idle()
   for(result of ['empty','error']){
     d.querySelector(sel+' [data-refresh-performance-day]').click()
     await idle()
     const outcome=d.querySelector(sel+' .refresh-result')
     assert.equal(outcome.dataset.state,result,outcome.textContent)
     assert.equal(d.querySelector('[data-promotion-status]').dataset.state,result)
     assert.match(d.querySelector(sel).textContent,/77/)
   }
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Очередь идёт вперёд, при обновлении сохраняет прогресс и заявки Ozon',async()=>{
 const a=open(base())
 let b
 try{
  const d=a.w.document
  d.querySelector('#orders-from').value=day(-16)
  d.querySelector('[data-queue-history=sales]').click()
  const dates=a.db.history.parts.map(p=>p.from)
  assert.equal(dates[0],day(-16))
  assert.deepEqual(dates,dates.slice().sort())
  const db=base()
  db.history={id:'old',kind:'ads',from:day(-12),to:day(),total:13,done:5,paused:true,attempts:5,
    parts:[{source:'ads',from:day(),to:day(),days:1},{source:'ads',from:day(-12),to:day(-6),days:7,tickets:{report:'abc'}}]}
  b=open(db)
  assert.equal(b.db.history.done,5)
  assert.equal(b.db.history.parts[0].tickets.report,'abc')
  assert.equal(b.db.history.paused,true)
  assert.equal(b.db.history.attempts,0)
  a.w.mobile.show(1,'promotion')
  d.querySelector('.history-job footer button:last-child').click()
  const form=d.querySelector('[data-promotion-filters]')
  form.elements.from.value=day(-12)
  form.elements.to.value=day()
  d.querySelector('[data-queue-history=ads]').click()
  assert.deepEqual(a.db.history.parts.map(p=>[p.from,p.to]),[[-12,-6],[-5,-2],[-1,-1],[0,0]].map(pair=>pair.map(day)))
 }finally{a.w.close();b?.w.close()}
})
test('Таймаут соединения делит задание, сохраняя первую дату',async()=>{
 const a=open(base(),()=>({__native:{failed:true,timeout:true}}))
 try{
  const d=a.w.document
  d.querySelector('#orders-from').value=day(-6)
  d.querySelector('#orders-source').value='ozon-fbs'
  d.querySelector('[data-queue-history=sales]').click()
  await a.w.mobile.historyStep('timeout')
  assert.deepEqual(a.db.history.parts.map(p=>[p.from,p.days]),[[day(-6),4],[day(-2),3]])
  assert.equal(a.db.history.done,0)
 }finally{a.w.close()}
})
test('Уведомления о заказах двух площадок, сумма по позициям, фото и защита от дублей',async()=>{
 const db=base(),messages=[]
 db.alertsSince=Date.now()-60000
 db.products[0].imageUrl='https://cdn1.ozone.ru/p.jpg'
 const bridge={ordersEnabled:()=>true,orderNotice:s=>messages.push(JSON.parse(s))}
 const reply=url=>{
  const stamp=new Date(Date.now()-10000).toISOString()
  if(url.pathname.endsWith('/api/v3/orders'))return {orders:[{id:819,article:'article',createdAt:stamp,price:25500,currencyCode:643}],next:0}
  if(url.pathname.endsWith('/orders/status'))return {orders:[{id:819,supplierStatus:'new',wbStatus:'waiting'}]}
  if(url.pathname.includes('/posting/'))return {postings:url.pathname.includes('/fbs/')?[{posting_number:'999',created_at:stamp,status:'awaiting_packaging',
    products:[{offer_id:'article',name:'Товар',price:'12.45',quantity:2},{offer_id:'другой',price:'100',name:'Ещё',quantity:1}]},
    {posting_number:'старый',created_at:day(-1)+'T10:00:00+03:00',products:[{offer_id:'old',price:'111',quantity:1}]}]:[],has_next:false}
 }
 const a=open(db,reply,bridge)
 let b
 try{
  await a.w.mobile.sync()
  const oz=messages.find(m=>m.source==='ozon-fbs')
  assert.equal(oz.total,'124,9 ₽')
  assert.equal(oz.lines.length,2)
  assert.equal(oz.lines[0].quantity,2)
  assert.equal(oz.lines[0].imageUrl,db.products[0].imageUrl)
  assert.equal(oz.lines[1].sku,'другой')
  assert.equal(messages.find(m=>m.source==='wb-fbs')?.total,'255 ₽',JSON.stringify(messages))
  assert.equal(messages.length,2)
  await a.w.mobile.sync()
  b=open(a.db,reply,bridge)
  await b.w.mobile.sync()
  assert.equal(messages.length,2)
 }finally{a.w.close();b?.w.close()}
})
test('Начальная синхронизация не уведомляет о старых заказах, фильтр внимания переключается',async()=>{
 const messages=[]
 const a=open(base(),url=>url.pathname.includes('/posting/')?{postings:[{posting_number:'123',created_at:new Date(Date.now()-15000).toISOString(),
    status:'awaiting_packaging',products:[{offer_id:'article',price:'250',quantity:1}]}],has_next:false}:null,
   {ordersEnabled:()=>true,orderNotice:s=>messages.push(s)})
 try{
   await a.w.mobile.sync()
   assert.equal(messages.length,0)
   const button=a.w.document.querySelector('#orders-attention')
   button.click();assert.equal(button.getAttribute('aria-pressed'),'true')
   assert.equal(a.w.document.querySelector('[data-action-only]').checked,true)
   button.click();assert.equal(button.getAttribute('aria-pressed'),'false')
 }finally{a.w.close()}
})
test('Фоновая проверка не теряется во время догрузки продаж и сразу сохраняет дату наблюдения',async()=>{
 const a=open(base(),url=>url.pathname.includes('/posting/')?{postings:[],has_next:false}:null)
 try{
  assert.ok(a.db.alertsSince>0)
  const d=a.w.document
  d.querySelector('#orders-source').value='ozon-fbs'
  d.querySelector('#orders-from').value=day(-9)
  d.querySelector('[data-queue-history=sales]').click()
  const step=a.w.mobile.historyStep('archive')
  await Promise.all([step,a.w.mobile.sync()])
  assert.equal(a.db.history.done,7)
  assert.equal(a.requests.filter(url=>url.includes('/posting/fbs/list')).length,2)
  assert.equal(a.requests.filter(url=>url.includes('/posting/fbo/list')).length,1)
 }finally{a.w.close()}
})

test('Продажи показывают только ошибки схем и очищают их после успешного запроса',async()=>{
 const a=open(base(),url=>url.pathname.includes('/posting/')?{postings:[],has_next:false}:null)
 try{
   const d=a.w.document,button=d.querySelector('#orders-refresh'),status=d.querySelector('#orders-progress')
   d.querySelector('#orders-source').value='all'
   await button.onclick()
   assert.match(status.textContent,/WB/)
   assert.doesNotMatch(status.textContent,/загружено|Ozon/i)
   d.querySelector('#orders-source').value='ozon-fbs'
   const refreshing=button.onclick()
   assert.ok(button.disabled&&status.textContent)
   await refreshing
   assert.equal(status.textContent,'')
   assert.equal(button.disabled,false)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Начисления WB без ошибок не оставляют блок последней операции',async()=>{
 const a=open(base(),()=>({__native:{status:204,body:''}}))
 try{
   a.w.mobile.show(1,'accruals')
   const d=a.w.document,form=d.querySelector('.ozon-analytics form')
   d.querySelector('[data-analytics-market="wb"]').click()
   form.elements.from.value=day(-1);form.elements.to.value=day()
   await form.onsubmit({preventDefault(){}})
   assert.ok(a.requests.length)
   assert.equal(d.querySelector('.ozon-analytics .analytics-status').textContent,'')
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Кампании · день → 17 показателей → кампании, без итогов, без повторных запросов, скролл и фильтры сохранены',async()=>{
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/token'))return {access_token:'native'}
   if(url.pathname.endsWith('/campaign'))return {list:[{id:'1',title:'Первая',paymentType:'CPC'},{id:'2',title:'Вторая',paymentType:'CPC'}]}
   if(url.pathname.endsWith('/products/sku'))return {rows:[{campaignId:'1',sku:'333',views:50,toCart:0},{campaignId:'2',sku:'999',views:40,toCart:2}]}
 })
 try{
   await a.w.mobile.sync()
   a.w.mobile.show(1,'promotion')
   const d=a.w.document
   await new Promise(resolve=>setTimeout(resolve,80))
   for(let i=0;i<120&&d.querySelector('[data-load-performance]').disabled;i++)await new Promise(r=>setTimeout(r,25))
   d.querySelector('[data-promotion-view=campaigns]').click()
   const {w}=a
   w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
   w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.()}
   let y=514
   Object.defineProperty(w,'scrollY',{get:()=>y})
   w.scrollTo=options=>{y=options.top}
   const buttons=()=>[...d.querySelectorAll('[data-campaign-metric]')]
   const days=()=>[...d.querySelectorAll('[data-campaign-day]')]
   assert.equal(buttons().length,0)
   assert.ok(days().length>1)
   assert.deepEqual(days().map(b=>b.dataset.campaignDay),days().map((_,i)=>day(-i)))
   assert.doesNotMatch(d.querySelector('[data-promotion-table=campaigns]').textContent,/Итого/)
   const requests=a.requests.length
   days()[0].click()
   const modal=d.querySelector('dialog.campaign-detail[open]')
   assert.equal(buttons().length,17)
   for(const button of buttons()){
     const label=button.dataset.campaignMetric
     modal.scrollTop=232
     button.click()
     assert.equal(modal.querySelector('h2').textContent,label)
     const sections=[...modal.querySelectorAll('.metric-date')]
     assert.equal(sections.length,1)
     assert.equal(sections[0].dataset.date,day())
     if(label==='Показы'||label==='Добавили в корзину'){
       assert.deepEqual([...sections[0].querySelectorAll('.report-value span')].map(n=>n.textContent),['Первая','Вторая'])
       assert.deepEqual([...sections[0].querySelectorAll('.report-value b')].map(n=>n.textContent),label==='Показы'?['50','40']:['0','2'])
     }
     modal.scrollTop=650
     y=0
     modal.querySelector('[data-campaign-back]').click()
     assert.equal(modal.scrollTop,232)
     assert.equal(d.activeElement,button)
   }
   modal.querySelector('[data-campaign-back]').click()
   assert.equal(y,514)
   assert.equal(d.activeElement,days()[0])
   assert.equal(d.querySelector('.campaign-detail'),null)
   days()[1].click()
   buttons()[0].click()
   assert.equal(d.querySelector('.metric-date').dataset.date,day(-1))
   assert.match(d.querySelector('.metric-date').textContent,/Нет данных/)
   for(let i=0;i<2;i++)d.querySelector('dialog.campaign-detail').dispatchEvent(new w.Event('cancel',{cancelable:true}))
   assert.equal(d.activeElement,days()[1])
   assert.equal(a.requests.length,requests)
   assert.equal(d.querySelectorAll('.fortnight .cart-rows').length,1)
   assert.equal(d.querySelectorAll('.fortnight .promotion-cart-day').length,14)
   assert.equal(d.querySelectorAll('.fortnight .promotion-cart-day time')[0].dateTime,day())
   assert.equal(d.querySelector('.fortnight .cart-rows .promotion-cart-day:first-child .promotion-chart-value').textContent,'2')
   assert.equal(d.querySelectorAll('.fortnight .missing').length,13)
   const picker=d.querySelector('[data-promotion-campaign]')
   picker.click()
   d.querySelector('input[name=campaign][value="1"]').checked=true
   d.querySelector('dialog.promotion-campaign-dialog [type=submit]').click()
   const period=()=>[...d.querySelectorAll('[data-analytics-report-panel=promotion] [type=date]')].map(n=>n.value)
   const dates=period()
   days()[0].click()
   const current=buttons().find(b=>b.dataset.campaignMetric==='Показы')
   current.click()
   assert.equal(d.querySelector('.metric-date .report-value span').textContent,'Первая')
   assert.equal(d.querySelectorAll('.metric-date .report-value').length,1)
   d.querySelector('[data-campaign-back]').click()
   assert.equal(d.activeElement,current)
   d.querySelector('[data-campaign-back]').click()
   assert.deepEqual(period(),dates)
   assert.match(picker.textContent,/Первая/)
   assert.equal(d.querySelector('[data-promotion-view=campaigns]').getAttribute('aria-selected'),'true')
   assert.equal(d.activeElement,days()[0])
   assert.ok(d.querySelector('[data-campaign-actions] [data-refresh-performance-day]'))
   assert.equal(a.requests.length,requests)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Повторное нажатие во время догрузки открывает задание без лишнего сообщения',async()=>{
 const a=open(base(),url=>url.pathname.includes('/posting/')?{postings:[],has_next:false}:null)
 try{
   const d=a.w.document,job=d.querySelector('.history-job')
   let scrolls=0
   job.scrollIntoView=()=>scrolls++
   d.querySelector('#orders-source').value='ozon-fbs'
   d.querySelector('#orders-from').value=day(-2)
   const start=d.querySelector('[data-queue-history=sales]')
   start.click()
   const operation=a.w.mobile.historyStep('one')
   start.click()
   await d.querySelector('#orders-refresh').onclick()
   assert.equal(scrolls,3)
   await operation
   assert.equal(job.hidden,true)
   assert.equal(d.querySelector('#orders-progress').textContent,'')
   assert.equal(d.querySelector('#notice').hidden,true)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Виджет не теряет сегодняшний заказ Ozon при вчерашнем отчёте WB и лимите',async()=>{
 const db=base()
 const old=new Date(Date.now()-600000).toISOString()
 db.orderSnapshots[1].to=day(-1)
 for(const s of db.orderSnapshots)s.updatedAt=old
 const delays=[]
 const a=open(db,url=>{
   if(url.pathname.endsWith('/api/v3/orders'))return {orders:[],next:0}
   if(url.pathname.includes('/api/v1/supplier/'))return {__native:{status:429,retry:'90',body:'private text'}}
   if(url.pathname.includes('/posting/'))return {postings:url.pathname.includes('/fbs/')?[{posting_number:'999',created_at:day()+'T00:00:00+03:00',status:'delivered',products:[{offer_id:'article',price:'12',quantity:1}]}]:[],has_next:false}
   if(url.pathname.endsWith('/token'))return {__native:{status:403,body:'private text'}}
 })
 a.w.Android.finished=(_,delay)=>delays.push(delay)
 try{
   const before=Date.now()
   await a.w.mobile.sync()
   for(const v of [a.data.created,a.data.all,a.data.wb]){
     assert.equal(v.day,day());assert.ok(v.stamp>=before);assert.equal(v.partial,true)
     assert.equal(v.failed,false);assert.equal(v.reason,'WB · лимит')
   }
   assert.equal(a.data.created.total,1);assert.equal(a.data.all.today,1)
   assert.equal(a.data.all.bars.at(-1),1)
   assert.equal(a.data.ozon.partial,false)
   assert.equal(a.data.ads.reason,'Ozon · нет доступа')
   assert.equal(a.data.ads.failed,true)
   assert.doesNotMatch(JSON.stringify(a.data),/private text/)
   assert.deepEqual(delays,[90])
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Отказ всех схем сохраняет снимок, успешная проверка очищает ошибку, повтор WB ограничен минутой',async()=>{
 const db=base()
 db.orderSnapshots[2].rows.push(row('ozon-fbs',1))
 let fail=true
 const a=open(db,url=>{
   if(url.pathname.endsWith('/api/v3/orders'))return {orders:[],next:0}
   if(url.pathname.includes('/api/v1/supplier/'))return []
   if(url.pathname.includes('/posting/'))return fail?{__native:{status:401,body:'denied'}}:{postings:[],has_next:false}
 })
 try{
   await a.w.mobile.sync()
   assert.equal(a.data.ozon.failed,true);assert.equal(a.data.ozon.reason,'Ozon · нет доступа')
   assert.equal(a.data.all.reason,'Ozon · нет доступа');assert.equal(a.data.all.failed,false)
   assert.equal(a.data.created.total,1);assert.equal(a.data.wb.partial,false)
   fail=false
   await a.w.mobile.sync()
   assert.equal(a.data.ozon.reason,undefined);assert.equal(a.data.ozon.partial,false)
   assert.equal(a.data.wb.reason,'WB · лимит')
   assert.equal(a.data.created.reason,'WB · лимит')
   assert.equal(a.requests.filter(u=>u.includes('/api/v1/supplier/orders')).length,1)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Повторная кнопка не укорачивает Retry-After сервера WB',async()=>{
 let reads=0,delay
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/api/v3/orders'))return {orders:[],next:0}
   if(url.pathname.endsWith('/supplier/orders'))return ++reads===1?{__native:{status:429,retry:'120',body:'limited'}}:[]
   if(url.pathname.endsWith('/supplier/sales'))return []
   if(url.pathname.includes('/posting/'))return {postings:[],has_next:false}
 })
 a.w.Android.finished=(_,seconds)=>{delay=seconds}
 try{
   const t=Date.now()
   a.w.Date.now=()=>t
   await a.w.mobile.sync()
   assert.equal(delay,120)
   a.w.Date.now=()=>t+1000
   await a.w.mobile.sync()
   assert.equal(delay,119)
   a.w.Date.now=()=>t+66000
   await a.w.mobile.sync()
   assert.equal(reads,1)
   assert.equal(a.data.wb.reason,'WB · лимит')
   a.w.Date.now=()=>t+120000
   await a.w.mobile.sync()
   assert.equal(reads,2)
   assert.equal(a.data.wb.partial,false)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

function funnelReply(url,body){
 if(url.pathname.endsWith('/seller/info'))return {subscription:{type:'PREMIUM_PLUS'}}
 if(url.pathname.endsWith('/sales-funnel/products'))return {data:{products:[
    {product:{nmId:12},statistic:{selected:{cartCount:2}}},
    {product:{nmId:13},statistic:{selected:{cartCount:3}}}
 ]}}
 if(url.pathname.endsWith('/products/history'))return [12,13].map((nmId,k)=>({product:{nmId},
    history:Array.from({length:7},(_,i)=>({date:day(i-6),cartCount:i*(k+1)}))}))
 if(url.pathname.endsWith('/analytics/data'))return {result:{data:Array.from({length:7},(_,i)=>({
    dimensions:[{id:day(-i)}],metrics:[6-i]
 }))}}
 if(url.pathname.endsWith('/api/v3/orders'))return {orders:[],next:0}
 if(url.pathname.includes('/api/v1/supplier/'))return []
 if(url.pathname.includes('/posting/'))return {postings:[],has_next:false}
}
test('Две диаграммы за одинаковые 7 дней, обе площадки, включая нули и недельную сумму',async()=>{
 const db=base()
 db.orderSnapshots[0].rows.push(row('wb-fbs',1),row('wb-fbs',2,-1))
 db.orderSnapshots[2].rows.push(row('ozon-fbs',1))
 let payload
 const a=open(db,(url,body)=>{
  if(url.pathname.endsWith('/analytics/data'))payload=body
  return funnelReply(url,body)
 },{cartWidgets:()=>true})
 try{
  await a.w.mobile.sync()
  assert.deepEqual(payload.metrics,['hits_tocart'])
  assert.deepEqual(payload.dimension,['day'])
  assert.deepEqual(a.data.cart.bars,[0,4,8,12,16,20,24])
  assert.equal(a.data.cart.avg,12)
  assert.equal(a.data.cart.total,84)
  assert.equal(a.data.cart.partial,false)
  assert.deepEqual(a.data.combined.orderBars,[0,0,0,0,0,1,2])
  assert.deepEqual(a.data.combined.dates,[day(-6),day(-5),day(-4),day(-3),day(-2),day(-1),day()])
  await a.w.mobile.sync()
  assert.equal(a.requests.filter(s=>s.endsWith('/products/history')).length,1)
  assert.equal(a.data.cart.today,11)
  assert.equal(a.data.cart.yesterday,20)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Корзина не подставляет рекламу или нули за отсутствующую площадку и сохраняет кэш',async()=>{
 let denied=true
 const a=open(base(),(url,body)=>denied&&url.pathname.endsWith('/analytics/data')?
  {__native:{status:403,body:'{}'}}:funnelReply(url,body),{cartWidgets:()=>true})
 try{
   await a.w.mobile.sync()
   assert.equal(a.data.cart.reason,'Ozon · нет доступа')
   assert.equal(a.data.cart.today,null)
   assert.equal(a.data.cart.total,null)
   assert.deepEqual(a.data.combined.orderBars,[0,0,0,0,0,0,0])
   denied=false
   await a.w.mobile.sync()
   assert.equal(a.data.cart.today,11)
   assert.equal(a.data.cart.partial,false)
   denied=true
   await a.w.mobile.sync()
   assert.equal(a.data.cart.today,11)
   assert.equal(a.data.cart.partial,true)
   assert.equal(a.data.cart.reason,'Ozon · нет доступа')
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Без новых виджетов нет дополнительных обращений к воронке',async()=>{
 const a=open(base(),funnelReply,{cartWidgets:()=>false})
 try{
  await a.w.mobile.sync()
  assert.equal(a.requests.filter(s=>/analytics\/data|sales-funnel/.test(s)).length,0)
 }finally{a.w.close()}
})
test('Недостающий товар WB оставляет прочерк, нулевой день остаётся нулём. Переход к недельным данным',async()=>{
 const a=open(base(),(url,body)=>{
  const reply=funnelReply(url,body)
  if(url.pathname.endsWith('/products/history'))reply[1].history.pop()
  return reply
 },{cartWidgets:()=>true})
 try{
   await a.w.mobile.sync()
   assert.equal(a.data.cart.partial,true)
   assert.equal(a.data.cart.today,null);assert.equal(a.data.cart.bars[0],0)
   assert.equal(a.data.cart.total,null);assert.equal(a.db.cartWeek.wb.weeklyStamp,0)
   a.w.mobile.show(0,'week')
   const section=a.w.document.querySelector('.week-list')
   assert.equal(section.hidden,false)
   assert.equal(section.querySelectorAll('article').length,7)
   assert.match(section.querySelector('article').textContent,/Сегодня.*Заказы0.*корзину—/)
   section.querySelector('button').click()
   assert.equal(section.hidden,true)
   assert.equal(a.w.document.querySelector('#sales-workspace').hidden,false)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Если Ozon не вернул сегодня, метка времени и последнее известное число сохраняются',async()=>{
 let omit=false
 const a=open(base(),(url,body)=>{
   const reply=funnelReply(url,body)
   if(omit&&url.pathname.endsWith('/analytics/data'))reply.result.data.shift()
   return reply
 },{cartWidgets:()=>true})
 try{
   await a.w.mobile.sync()
   const stamp=a.db.cartWeek.ozon.stamp
   omit=true
   await a.w.mobile.sync()
   assert.equal(a.db.cartWeek.ozon.stamp,stamp)
   assert.equal(a.data.cart.reason,'Ozon · нет данных')
   assert.equal(a.data.cart.today,11)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('181 карточка WB загружается по дням в пределах таймаута, без повторного подсчёта истории',async()=>{
 const a=open(base(),(url,body)=>{
   if(url.pathname.endsWith('/sales-funnel/products'))return {data:{products:Array.from({length:181},(_,i)=>({
     product:{nmId:i+1},statistic:{selected:{cartCount:1}}}))}}
   return funnelReply(url,body)
 },{cartWidgets:()=>true})
 try{
   const schedule=a.w.setTimeout
   let waited=0
   a.w.setTimeout=(fn,t,...args)=>{if(t===20000){waited+=t;return schedule(fn,0,...args)}return schedule(fn,t,...args)}
   await a.w.mobile.sync()
   assert.ok(waited<=140000)
   assert.equal(a.data.cart.today,187)
   assert.equal(a.data.cart.total,1288)
   assert.equal(a.data.cart.partial,false)
   assert.equal(a.requests.filter(s=>s.endsWith('/products/history')).length,0)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('1001 товар WB — после сбоя на второй странице продолжаем с прерванного дня',async()=>{
 const requested=[]
 let fail=true
 const a=open(base(),(url,body)=>{
   if(!url.pathname.endsWith('/sales-funnel/products'))return funnelReply(url,body)
   const {selectedPeriod:{start,end},offset}=body
   if(start===end)requested.push([start,offset])
   if(fail&&start===end&&start===day(-3)&&offset===1000)return {__native:{status:503,body:'{}'}}
   return {data:{products:Array.from({length:offset?1:1000},(_,i)=>({
     product:{nmId:offset+i+1},statistic:{selected:{cartCount:1}}}))}}
 },{cartWidgets:()=>true})
 try{
   const schedule=a.w.setTimeout
   a.w.setTimeout=(fn,t,...args)=>schedule(fn,t===20000?0:t,...args)
   await a.w.mobile.sync()
   assert.equal(a.data.cart.partial,true)
   assert.equal(a.data.cart.bars[3],null)
   assert.equal(a.data.cart.bars[4],1005)
   fail=false
   requested.length=0
   await a.w.mobile.sync()
   assert.deepEqual(requested.filter(r=>!r[1]).map(r=>r[0]),[0,-3,-4,-5,-6].map(day))
   assert.equal(a.data.cart.total,7028)
   assert.equal(a.data.cart.partial,false)
   assert.equal(a.db.cartWeek.wb.resume,undefined)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Фон без виджетов и без экрана продаж проверяет четыре схемы, фото берёт с нужной площадки',async()=>{
 const db=base(),messages=[],checks=[]
 db.alertsSince=Date.now()-60000
 const small='https://basket-01.wbbasket.ru/vol1/246.webp'
 const oz='https://cdn1.ozone.ru/p.jpg'
 Object.assign(db.products[0],{imageUrl:oz,photos:{wb:[small],ozon:[oz]}})
 const a=open(db,(url,body)=>{
   if(url.pathname.endsWith('/api/v3/orders'))return {orders:[{id:15,article:'article',createdAt:new Date(Date.now()-10000).toISOString(),
     price:19900,currencyCode:643}],next:0}
   if(url.pathname.endsWith('/orders/status'))return {orders:[{id:15,supplierStatus:'new',wbStatus:'waiting'}]}
   return funnelReply(url,body)
 },{inBackground:()=>true,ordersOnly:()=>true,orderCheck:(...args)=>checks.push(args),
   ordersEnabled:()=>true,orderNotice:s=>messages.push(JSON.parse(s))})
 try{
  a.w.document.querySelector('#orders-refresh').onclick=()=>assert.fail('кнопка использована')
  await a.w.mobile.sync(true)
  assert.deepEqual(checks,[[4,4,'']])
  assert.equal(messages.length,1)
  assert.equal(messages[0].lines[0].imageUrl,small)
  assert.equal(messages[0].total,'199 ₽')
  assert.equal(a.requests.some(url=>url.includes('performance.ozon')),false)
  assert.deepEqual(a.db.orderOutbox,[])
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Прерванная отправка с фото повторяется после перезапуска только до подтверждения Android',async()=>{
 const db=base(),messages=[]
 db.alertsSince=Date.now()-60000
 db.products[0].imageUrl='https://cdn1.ozone.ru/test.jpg'
 const stamp=new Date(Date.now()-10000).toISOString()
 const reply=(url,body)=>url.pathname.includes('/posting/fbs/list')?{postings:[{
    posting_number:'waiting',created_at:stamp,status:'awaiting_packaging',
    products:[{offer_id:'article',price:'12.45',quantity:2}]}],has_next:false}:funnelReply(url,body)
 const bridge={inBackground:()=>true,ordersOnly:()=>true,ordersEnabled:()=>true,noticeAck:()=>true,
    orderNotice:s=>messages.push(JSON.parse(s))}
 const a=open(db,reply,bridge)
 let b,c
 try{
  await a.w.mobile.sync(true)
  await a.w.mobile.sync(true)
  assert.equal(messages.length,1)
  assert.equal(a.db.orderOutbox.length,1)
  const copy=a.db
  a.w.close()
  b=open(copy,reply,bridge)
  await b.w.mobile.sync(true)
  assert.equal(messages.length,2)
  b.w.mobile.delivered('ozon-fbs:waiting',true)
  assert.deepEqual(b.db.orderOutbox,[])
  c=open(b.db,reply,bridge)
  await c.w.mobile.sync(true)
  assert.equal(messages.length,2)
 }finally{a.w.close();b?.w.close();c?.w.close()}
})
test('Очередь проверяет отмену до повтора, фоновый WB обновляет давние заказы, при возврате продажи перерисованы',async()=>{
 const db=base(),messages=[]
 db.orderSnapshots[1].rows.push({...row('wb-fbw','old',-4),id:'wb-fbw:old',status:'Заказан',rawStatus:'order'})
 db.orderSnapshots[2].rows.push({...row('ozon-fbs','stopped'),id:'ozon-fbs:stopped:article',status:'В работе'})
 db.orderOutbox=[{key:'ozon-fbs:stopped',source:'ozon-fbs',id:'stopped'}]
 const a=open(db,(url,body)=>{
  if(url.pathname.includes('/posting/fbs/list'))return {postings:[{posting_number:'stopped',created_at:day()+'T00:00:00+03:00',status:'cancelled',
    products:[{offer_id:'article',price:'12.45',quantity:1}]}],has_next:false}
  if(url.pathname.includes('/supplier/orders'))return [{srid:'old',date:day(-4)+'T12:00:00',isCancel:true,cancelDate:day()+'T00:00:01',
    supplierArticle:'article',finishedPrice:250}]
  return funnelReply(url,body)
 },{inBackground:()=>true,ordersOnly:()=>true,ordersEnabled:()=>true,orderNotice:s=>messages.push(s)})
 try{
   let draws=0
   a.w.document.querySelector('#sales-workspace').mobileDraw=()=>draws++
   await a.w.mobile.sync(true)
   assert.deepEqual(messages,[])
   assert.deepEqual(a.db.orderOutbox,[])
   assert.equal(a.db.orderSnapshots.find(s=>s.source==='wb-fbw').rows[0].status,'Отменён')
   assert.equal(draws,0)
   a.w.mobile.resumeOrders()
   a.w.mobile.resumeOrders()
   assert.equal(draws,1)
 }finally{a.w.close()}
})
test('Архив за прошлые даты не подтверждает неподтверждённое сегодняшнее отправление той же схемы',async()=>{
 const db=base(),messages=[]
 db.orderSnapshots[2].rows.push({...row('ozon-fbs','stopped'),id:'ozon-fbs:stopped:article',status:'В работе'})
 db.orderOutbox=[{key:'ozon-fbs:stopped',source:'ozon-fbs',id:'stopped'}]
 const a=open(db,funnelReply,{ordersEnabled:()=>true,orderNotice:s=>messages.push(s)})
 try{
   const d=a.w.document
   d.querySelector('#orders-from').value=day(-9)
   d.querySelector('#orders-source').value='ozon-fbs'
   d.querySelector('[data-queue-history=sales]').click()
   await a.w.mobile.historyStep('archive')
   assert.equal(a.db.history.done,7)
   assert.deepEqual(messages,[])
   assert.equal(a.db.orderOutbox.length,1)
 }finally{a.w.close()}
})
function adsCartReply(url,body){
 if(url.pathname.endsWith('/seller/info'))return {subscription:{type:'PREMIUM'}}
 if(url.pathname.endsWith('/token'))return {access_token:'native'}
 if(url.pathname.endsWith('/campaign'))return {list:[{id:'1',advObjectType:'SKU',paymentType:'CPC'},{id:'2',paymentType:'CPC'}]}
 if(url.pathname.endsWith('/products/sku'))return {rows:[
    {campaignId:'1',sku:'333',views:50,toCart:3,orders:2,expense:10,sales:100,totalSales:120},
    {campaignId:'2',sku:'999',views:40,toCart:2,orders:1,expense:20,sales:400,modelSales:600,totalSales:1500}]}
 return funnelReply(url,body)
}
function savedAds(){
 const db=base()
 db.ozonPromotion={products:[{id:'old',notes:[],rows:[],performance:{client:'123',from:day(-6),to:day(-2),campaigns:[],
    rows:Array.from({length:5},(_,i)=>({day:day(i-6),campaignId:'2',cart:i,views:10,orders:1,expense:2}))}}]}
 return db
}
test('Корзина без Premium Plus — WB плюс график Performance с компьютера, вчера догружается отдельно',async()=>{
 const a=open(savedAds(),adsCartReply,{cartWidgets:()=>true})
 try{
  await a.w.mobile.sync()
  assert.equal(a.requests.some(url=>url.includes('/analytics/data')),false)
  assert.equal(a.data.cart.campaignMode,true)
  assert.deepEqual(a.data.cart.bars,[0,4,8,12,16,20,23])
  assert.equal(a.data.cart.today,18+a.data.ads.cart)
  assert.equal(a.data.combined.today,23)
  assert.equal(a.data.cart.partial,false)
  a.w.mobile.show(0,'week')
  assert.match(a.w.document.querySelector('.week-list').textContent,/рекламные кампании Ozon/)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
for(const content of ['{"message":"deprecated metrics"}','Bad Request'])
test('HTTP 400 Ozon Seller переключает неделю на Performance без смешивания с воронкой и повторов 400 '+content,async()=>{
 const db=savedAds()
 db.cartWeek={ozon:{days:{[day()]:999,[day(-1)]:100},stamp:Date.now()}}
 const a=open(db,(url,body)=>{
  if(url.pathname.endsWith('/seller/info'))return {subscription:{type:'PREMIUM_PLUS'}}
  if(url.pathname.endsWith('/analytics/data'))return {__native:{status:400,body:content}}
  return adsCartReply(url,body)
 },{cartWidgets:()=>true})
 try{
  await a.w.mobile.sync()
  assert.equal(a.data.cart.today,23)
  assert.equal(a.data.cart.yesterday,20)
  assert.equal(a.data.cart.partial,false)
  await a.w.mobile.sync()
  assert.equal(a.requests.filter(url=>url.includes('/analytics/data')).length,1)
  assert.equal(a.data.cart.today,10)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Вчерашняя корзина пересчитывается после полуночи даже при наличии предварительной строки',async()=>{
 const db=savedAds()
 db.ozonPromotion.products[0].performance.rows.push({day:day(-1),campaignId:'2',cart:1,views:10,orders:1,expense:2})
 const a=open(db,adsCartReply,{cartWidgets:()=>true})
 try{
  await a.w.mobile.sync()
  assert.equal(a.data.cart.yesterday,20)
  assert.equal(a.db.cartArchive.yesterday,true)
  const first=a.requests.filter(url=>url.includes('/products/sku')).length
  await a.w.mobile.sync()
  assert.equal(a.requests.filter(url=>url.includes('/products/sku')).length,first*1.5)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Корзина после частичной выгрузки CSV сохраняет предупреждение и догружает только недостающую кампанию',async()=>{
 const submitted=[]
 const reply=(url,body)=>{
  const path=url.pathname
  if(path.endsWith('/campaign'))return {list:[
   {id:'1',paymentType:'CPC',state:'CAMPAIGN_STATE_RUNNING'},
   {id:'2',paymentType:'CPC',state:'CAMPAIGN_STATE_ARCHIVED'}
  ]}
  if(path.endsWith('/statistics')){
   const id=body.campaigns[0]
   submitted.push(id)
   if(id==='2'&&submitted.length===2)return {__native:{status:503,body:'{}'}}
   return {UUID:'00000000-ab92-46d9-9a6b-d225dbf5c7b'+id}
  }
  if(path.includes('/statistics/0000'))return {state:'OK'}
  if(path.endsWith('/report')){
   const id=url.searchParams.get('UUID').slice(-1)
   const lines=['Дата;SKU;Показы;Клики;Расход, ₽, с НДС;В корзину']
   for(let i=-6;i<=-2;i++)lines.push(day(i).split('-').reverse().join('.')+';333;100;4;50;'+id)
   return {__native:{status:200,body:Buffer.from(lines.join('\r\n')).toString('base64')}}
  }
  if(path.endsWith('/sales-funnel/products'))return {data:{products:[
   {product:{nmId:12},statistic:{selected:{cartCount:3}}}
  ]}}
  if(path.endsWith('/products/history'))return [{product:{nmId:12},
   history:Array.from({length:7},(_,i)=>({date:day(i-6),cartCount:3}))}]
  return adsCartReply(url,body)
 }
 const a=open(base(),reply,{cartWidgets:()=>true,inBackground:()=>true})
 try{
  await a.w.mobile.sync(true)
  assert.deepEqual(a.data.cart.bars,[4,4,4,4,4,8,8])
  assert.equal(a.data.cart.partial,true)
  assert.deepEqual(a.db.cartArchive.part.remaining,['2'])
  const attempt=a.db.cartArchive.attempt
  a.w.Date.now=()=>attempt+15*60000
  await a.w.mobile.sync(true)
  assert.deepEqual(submitted,['1','2'])
  assert.equal(a.data.cart.partial,true)
  a.w.Date.now=()=>attempt+31*60000
  await a.w.mobile.sync(true)
  assert.deepEqual(submitted,['1','2','2'])
  assert.deepEqual(a.data.cart.bars,[6,6,6,6,6,8,8])
  assert.equal(a.data.cart.total,46)
  assert.equal(a.data.cart.partial,false)
  assert.equal(a.db.cartArchive.part,undefined)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Панель Android переключает ровно один из восьми отчётов и сохраняет введённые даты',async()=>{
 const a=open(base())
 try{
  const {w}=a,d=w.document
  const picker=fs.readFileSync('app/src/main/java/ru/tpskym/workshop/ReportPicker.kt','utf8')
  const ids=Array.from(picker.matchAll(/ReportOption\("([\w-]+)"/g),match=>match[1])
  w.mobile.show(1,'accruals')
  assert.equal(ids.length,8)
  assert.deepEqual(ids.filter(id=>id!=='finance'&&id!=='profit'),Array.from(d.querySelectorAll('[data-analytics-report]'),b=>b.dataset.analyticsReport))
  assert.equal(d.querySelector('[data-analytics-report-picker]'),null)
  const date=d.querySelector('[data-analytics-report-panel=accruals] input[type=date]')
  date.value=day(-12)
  for(const id of [...ids,'accruals']){
    w.mobile.show(1,id)
    assert.equal(d.querySelector('.finance-history').hidden,id!=='finance')
    assert.equal(d.querySelector('.profit-page').hidden,id!=='profit')
    assert.equal(d.querySelector('#analytics-workspace').hidden,id==='finance'||id==='profit')
    if(id==='finance'||id==='profit')continue
    const shown=d.querySelectorAll('[data-analytics-report-panel]:not([hidden])')
    assert.equal(shown.length,1)
    assert.equal(shown[0].dataset.analyticsReportPanel,id)
  }
  await new Promise(resolve=>setTimeout(resolve,80))
  assert.equal(d.querySelector('[data-analytics-report-panel=accruals] input[type=date]').value,day(-12))
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Возврат к запросам сохраняет вкладку, прямой вход из виджета открывает дневной отчёт',async()=>{
 const a=open(base())
 try{
  const {w}=a
  w.mobile.show(1,'promotion')
  const tab=name=>w.document.querySelector('[data-promotion-tab="'+name+'"]')
  tab('queries').click()
  w.mobile.show(1,'clusters')
  w.mobile.show(1,'promotion')
  assert.equal(tab('queries').getAttribute('aria-pressed'),'true')
  w.mobile.show(1,'promotion',true)
  assert.equal(tab('daily').getAttribute('aria-pressed'),'true')
  await new Promise(resolve=>setTimeout(resolve,80))
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Продажи начинаются с диаграммы, затем средние, месяц, год и всё время, включая повторную отрисовку',async()=>{
 const db=base()
 db.orderSnapshots[0].rows.push(row('wb-fbs',1))
 db.orderSnapshots[2].rows.push(row('ozon-fbs',2))
 const a=open(db)
 try{
  const d=a.w.document,root=d.querySelector('#sales-workspace')
  function check(){
    const nodes=root.querySelectorAll('.orders-period-toolbar,#orders-chart,.orders-average,.orders-period-stats>div,.orders-stats-note,.mobile-toolbar,#orders-attention,#orders-table')
    assert.deepEqual(Array.from(nodes,n=>n.parentElement.matches('.orders-period-stats')?
      n.firstElementChild.textContent:n.id||n.classList[0]),[
      'orders-period-toolbar','orders-chart','orders-average','В этом месяце','В этом году','Всего в базе',
      'orders-stats-note','mobile-toolbar','orders-attention','orders-table'
    ])
    assert.equal(root.querySelectorAll('#orders-refresh').length,1)
  }
  check()
  const source=d.querySelector('#orders-source')
  source.value='wb-fbs'
  source.dispatchEvent(new a.w.Event('input',{bubbles:true}))
  assert.equal(d.querySelector('#orders-chart .bar-head b').textContent,'1 шт.')
  check()
  a.w.mobile.show(1,'accruals')
  a.w.mobile.show(0)
  check()
  await new Promise(resolve=>setTimeout(resolve,80))
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('История показывает оба статуса, открывает конкретное отправление и даёт вернуться к заказам',()=>{
 const db=base(),id='same:5<&'
 db.orderSnapshots[0].rows.push({...row('wb-fbs',id),name:'Товар WB',status:'Отменён'})
 db.orderSnapshots[2].rows.push({...row('ozon-fbs',id),name:'Товар Ozon'})
 const notices=['wb-fbs','ozon-fbs'].map((source,i)=>({id,source,sequence:2-i,sentAt:Date.now(),read:false,total:'300 ₽',
   lines:[{sku:'article',name:'Сохранено '+source,quantity:1}]}))
 const find=k=>notices.find(o=>o.source+':'+o.id===k)
 const a=open(db,null,{
   inboxPage:(before,filter)=>JSON.stringify(notices.filter(o=>filter==='all'||o.read===(filter==='read'))),
   savedOrder:k=>JSON.stringify(find(k)??null),
   markNotice:(k,read)=>{const entry=find(k);if(entry)entry.read=read;return !!entry},
   openOrder:k=>a.w.mobile.show(0,'order:'+k),orders:()=>a.w.mobile.show(0,'orders')
 })
 try{
   const {w}=a,d=w.document
   const cards=()=>d.querySelectorAll('.inbox-notice')
   w.mobile.show(0,'inbox')
   assert.equal(cards().length,2)
   assert.equal(cards()[0].dataset.read,'false')
   cards()[0].click()
   const text=d.querySelector('.order-view').textContent
   assert.match(text,/Отменён/)
   assert.match(text,/Товар WB/)
   assert.ok(!text.includes('Товар Ozon')&&text.includes(id))
   assert.deepEqual(notices.map(e=>e.read),[true,false])
   const toggle=d.querySelector('.notice-toggle')
   toggle.click();assert.equal(notices[0].read,false)
   toggle.click();assert.equal(notices[0].read,true)
   w.mobile.show(0,'inbox')
   const filter=i=>d.querySelectorAll('.notice-filters button')[i].click()
   filter(1);assert.equal(cards().length,1);assert.match(cards()[0].textContent,/Ozon/)
   filter(2);assert.equal(cards().length,1);assert.match(cards()[0].textContent,/Wildberries/)
   d.querySelector('.order-pages .queue-button').click()
   assert.equal(d.querySelector('.orders-analytics').hidden,true)
   d.querySelectorAll('#orders-table [data-open-order]')[1].click()
   assert.match(d.querySelector('.order-view').textContent,/Товар Ozon/)
   assert.equal(notices[1].read,true)
   w.mobile.show(0)
   assert.equal(d.querySelector('.orders-analytics').hidden,false)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Смахнутое уведомление открывает сохранённый заказ даже вне выгрузки; история листается',()=>{
 const notices=Array.from({length:27},(_,i)=>({source:'ozon-fbs',id:String(i),sequence:27-i,read:false,
  sentAt:Date.now(),lines:[{sku:'S',name:'Товар '+i,status:'В пути',quantity:2}],total:'498 ₽'}))
 const a=open(base(),null,{
   inboxPage:before=>JSON.stringify(notices.filter(n=>!before||n.sequence<before).slice(0,26)),
   savedOrder:k=>JSON.stringify(notices.find(n=>'ozon-fbs:'+n.id===k)??null),
   markNotice:()=>true,openOrder:k=>a.w.mobile.show(0,'order:'+k)
 })
 try{
   const d=a.w.document
   a.w.mobile.show(0,'inbox')
   assert.equal(d.querySelectorAll('.inbox-notice').length,25)
   d.querySelector('.order-pages > button:last-child').click()
   assert.equal(d.querySelectorAll('.inbox-notice').length,27)
   d.querySelector('.inbox-notice:last-child').click()
   const text=d.querySelector('.order-view').textContent
   assert.match(text,/Сохранённые данные/);assert.match(text,/Товар 26/);assert.match(text,/498 ₽/)
   a.w.mobile.show(0,'order:ozon-fbs:unknown')
   assert.match(d.querySelector('.order-pages').textContent,/Заказ не найден/)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Продажи открывают заказ без уведомления, когда WebView вернул undefined',()=>{
 const db=base(),id='022-001-1',sku='demo_long_product_for_copy_check_10_20_blue'
 db.orderSnapshots[2].rows.push({...row('ozon-fbs',id),sku,name:'Шаблон для профильной трубы 15 × 25 мм'})
 let copied
 const a=open(db,null,{
   copySku:value=>{copied=value;return true},
   savedOrder:()=>undefined,markNotice:()=>false,
   openOrder:key=>a.w.mobile.show(0,'order:'+key),orders:()=>a.w.mobile.show(0,'orders')
 })
 try{
   const {w}=a,d=w.document
   w.mobile.show(0)
   const button=d.querySelector('#orders-table [data-open-order]')
   assert.equal(button.parentElement.querySelector('[data-copy-sku]').dataset.copySku,sku)
   button.parentElement.querySelector('[data-copy-sku]').click()
   assert.equal(copied,sku)
   assert.equal(button.closest('.table-product-copy'),null)
   button.click()
   const card=d.querySelector('.order-view')
   assert.match(card.textContent,/Шаблон для профильной трубы/)
   assert.ok(card.textContent.includes(sku)&&card.textContent.includes(id))
   assert.equal(d.querySelector('.notice-toggle'),null)
   d.querySelector('.order-pages .queue-button').click()
   assert.equal(d.querySelector('.order-pages').hidden,true)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

function pickerSession(){
  const db=base()
  db.products.push({id:'article:fox',sku:'fox',name:'Брелок <Лиса>',variantNote:'Белая',productGroup:'Лес',imageUrl:'https://example.org/fox.jpg',skus:['334']})
  const a=open(db), w=a.w
  w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
  w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'))}
  return a
}
for(const [kind,selector] of [['price-profit','price-report-product'],['funnel','funnel-product'],['clusters','clusters-pick-sku'],['promotion','promotion-product']]){
  test('Выбор касанием без ввода · '+kind,async()=>{
    const a=pickerSession(),w=a.w,d=w.document
    try{
      w.mobile.show(1,kind)
      if(kind==='promotion')d.querySelector('[data-promotion-tab=queries]').click()
      const trigger=d.querySelector('[data-'+selector+']')
      for(let i=0;i<50&&trigger.disabled;i++)await new Promise(r=>setTimeout(r,10))
      assert.equal(trigger.disabled,false)
      trigger.click()
      const sheet=d.querySelector('.product-sheet[open]')
      assert.ok(sheet)
      assert.ok(sheet.querySelector('input').hidden)
      const rows=[...sheet.querySelectorAll('.product-option')]
      assert.equal(rows.length,kind==='promotion'?2:3)
      const fox=rows.find(e=>e.textContent.includes('fox'))
      assert.equal(fox.querySelector('img').src,'https://example.org/fox.jpg')
      assert.equal(fox.querySelector('strong').textContent,'Брелок <Лиса>')
      fox.click()
      assert.equal(d.querySelector('.product-sheet'),null)
      assert.match(trigger.textContent,/fox/)
      if(kind==='clusters')assert.equal(d.querySelector('[name=sku]').value,'fox')
      assert.deepEqual(a.errors,[])
      await new Promise(r=>setTimeout(r,50))
    }finally{w.close()}
  })
}
test('Поиск товара только по кнопке, закрытие сохраняет выбор, сброс одним нажатием',()=>{
  const a=pickerSession(),w=a.w,d=w.document
  try{
    w.mobile.show(1,'price-profit')
    const trigger=d.querySelector('[data-price-report-product]')
    trigger.click()
    const input=d.querySelector('.product-sheet input')
    d.querySelector('.product-sheet [aria-label=Поиск]').click()
    assert.equal(d.activeElement,input)
    input.value='ЛЕС белая'
    input.dispatchEvent(new w.Event('input'))
    const rows=d.querySelectorAll('.product-option:not([hidden])')
    assert.equal(rows.length,1)
    rows[0].click()
    trigger.click()
    assert.match(d.querySelector('.product-option[aria-current]').textContent,/fox/)
    d.querySelector('.product-sheet [aria-label=Закрыть]').click()
    assert.match(trigger.textContent,/fox/)
    trigger.click()
    d.querySelector('.product-option').click()
    assert.equal(trigger.textContent,'Все товары')
    assert.deepEqual(a.errors,[])
  }finally{w.close()}
})
test('Восемь показателей Ozon за сегодня · одинаковый ДРР в сводке и виджете',async()=>{
 const rows=[
   {campaignId:'1',sku:'333',views:1000,clicks:70,expense:300,sales:4000,orders:8,toCart:30,modelOrders:3,modelSales:800},
   {campaignId:'2',sku:'999',views:284,clicks:19,expense:120.5,sales:200,orders:1,toCart:5,modelOrders:0,totalSales:200}
 ]
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/token'))return {access_token:'native'}
   if(url.pathname.endsWith('/campaign'))return {list:rows.map(r=>({id:r.campaignId,advObjectType:'SKU',paymentType:'CPC'}))}
   if(url.pathname.endsWith('/products/sku'))return {rows}
 })
 try{
   await a.w.mobile.sync()
   const fields=['views','clicks','expense','sales','cart','orders','modelOrders','ratio']
   assert.deepEqual(fields.map(k=>a.data.ads[k]),[1284,89,420.5,4200,35,9,3,8.41])
   assert.equal(a.data.ads.day,day())
   a.w.mobile.show(1,'promotion')
   await new Promise(resolve=>setTimeout(resolve,80))
   const card=a.w.document.querySelector('[data-key="summary-'+day()+'"]')
   const cells=[...card.querySelectorAll('.report-grid:first-child .report-value')].slice(0,8)
   const values=Object.fromEntries(cells.map(e=>[e.firstChild.textContent,e.lastChild.textContent.replace(/\s/g,'')]))
   assert.deepEqual(values,{'Показы':'1284','Клики':'89','Расход с НДС':'420,5₽','Продажи из рекламы':'4200₽',
     'Добавили в корзину':'35','Заказы из рекламы':'9','Заказы других вариантов':'3','ДРР':'8,41%'})
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('ДРР · нулевые и неполные продажи, старые записи и явная сумма Ozon',()=>{
 for(const [extra,ratio] of [[{sales:0,orders:0},null],[{sales:200,modelOrders:1,modelSales:null},null],
    [{sales:200,modelOrders:0},5],[{sales:200,modelSales:300},2],[{sales:200,totalSales:400},5],[{totalSales:400},null],
    [{sales:200,expense:0},0],[{sales:200,expense:null},null],[{sales:200,day:day(-1)},null],[{sales:200,modelSales:500,skus:["1","2"]},null]]){
   const db=base()
   db.adsStamp=Date.now()
   db.ozonPromotion={products:[{id:'sample',rows:[],performance:{rows:[{day:day(),expense:10,campaignId:'1',...extra}]}}]}
   const a=open(db)
   try{assert.equal(a.data.ads.ratio,ratio,JSON.stringify(extra))}finally{a.w.close()}
 }
})
test('ДРР не занижается при отсутствии расхода в одной кампании',()=>{
  const db=base()
  db.adsStamp=Date.now()
  db.ozonPromotion={products:[{id:'sample',rows:[],performance:{rows:[
    {day:day(),campaignId:'1',expense:10,sales:50,totalSales:50},
    {day:day(),campaignId:'2',expense:null,sales:2000,totalSales:2000}
  ]}}]}
  const a=open(db)
  try{assert.equal(a.data.ads.ratio,null)}finally{a.w.close()}
})

const costExport=(items=[{article:'article',costKop:1249,ozonSkus:['333']}])=>JSON.stringify({format:'workshop-costs-v1',items})
function financeReply(url){
 const path=url.pathname
 if(path.endsWith('/sales-reports/list')){
   const report={currency:'RUB',dateFrom:day(-1),dateTo:day(-1),retailAmountSum:'100',forPaySum:'90',bankPaymentSum:'85',deliveryServiceSum:5,reportId:1}
   return [report,report,{...report,reportId:2,retailAmountSum:0,forPaySum:0,bankPaymentSum:2,deliveryServiceSum:-2}]
 }
 if(path.endsWith('/accrual/types'))return {accrual_types:[]}
 if(path.endsWith('/accrual/by-day')){
   const rub=amount=>({currency:'RUB',amount:String(amount)})
   const sold={date:day(-1),accrual_id:'a',total_amount:rub(170),posting:{products:[{sku:333,quantity:2,
     commission:{sale_price:rub(200),sale_amount:rub(0),commission:rub(-30)}}]}}
   const refund={date:day(-1),accrual_id:'b',total_amount:rub(-85),posting:{products:[{sku:333,quantity:1,
     commission:{sale_price:rub(100),sale_amount:rub(-100),commission:rub(15)}}]}}
   const fee=(id,v)=>({date:day(-1),accrual_id:id,total_amount:rub(v),non_item_fee:{type_id:3,accrued:rub(v)}})
   const adjustment=(id,v)=>({date:day(-1),accrual_id:id,total_amount:rub(v)})
   return {accruals:[sold,sold,refund,fee('c',-1.25),fee('d',2),adjustment('e',100),adjustment('f',-20)],last_id:''}
 }
 if(path.endsWith('/supplier/sales')){
   const sale={saleID:'S1',supplierArticle:'article',finishedPrice:100,date:day(-1)+'T08:30:00',srid:'old',warehouseType:'Склад продавца'}
   return [sale,sale,{...sale,saleID:'R1'},{...sale,saleID:'S3',date:day(-1)+'T21:00:00Z'},{...sale,saleID:'S2',date:day(-2)+'T20:59:59Z'}]
 }
 if(path.endsWith('/supplier/orders'))return []
}
test('Финансы · WB и Ozon, знаки до группировки, продажи вместо заказов, себестоимость по штукам',async()=>{
 const asked={}
 const a=open(base(),(url,body)=>{
   if(url.pathname.endsWith('/sales-reports/list'))asked.wb=[body.dateFrom,body.dateTo]
   if(url.pathname.endsWith('/accrual/by-day'))asked.ozon=body.date
   if(url.pathname.endsWith('/supplier/sales'))asked.sales=url.searchParams.get('dateFrom')
   return financeReply(url)
 },{financeWidgets:()=>true,inBackground:()=>true})
 try{
  await a.w.mobile.sync(true)
  const f=a.data.finance
  assert.equal(f.day,day(-1))
  assert.equal(a.data.created.day,day())
  assert.deepEqual(asked,{wb:[day(-1)+'T00:00:00+03:00',day(-1)+'T23:59:59+03:00'],ozon:day(-1),sales:day(-1)+'T00:00:00.000'})
  assert.equal(f.net,null)
  assert.equal(f.tax,800)
  assert.match(f.refundNote,/1 шт/)
  assert.deepEqual([f.wbCredit,f.wbHeld,f.ozonCredit,f.ozonHeld],[10200,1500,31700,15125],JSON.stringify(f))
  assert.equal(f.cost,null)
  assert.equal(f.costLabel,'Нет себестоимости · 2 шт.')
  assert.equal(a.requests.filter(url=>url.includes('/supplier/sales')).length,1)
  assert.equal(a.w.mobile.costList(costExport())[0],1)
  assert.ok(!a.db.unitCosts)
  assert.equal(a.w.mobile.costList(costExport(),true)[0],1)
  assert.equal(a.data.finance.cost,2498)
  assert.equal(a.data.finance.partial,false)
  assert.equal(a.data.finance.net,21977)
  assert.equal(a.w.mobile.costList(costExport([{article:'article',costKop:900}]),true)[0],1)
  assert.equal(a.data.finance.cost,1800)
  assert.equal(a.data.finance.net,22675)
  a.w.mobile.costList(costExport([{article:'article',costKop:15000}]),true)
  assert.equal(a.data.finance.net,-5525)
  a.w.mobile.costList(costExport([{article:'article',costKop:12237}]),true)
  assert.equal(a.data.finance.net,1)
  a.w.recordSales([{saleID:'S6',supplierArticle:'article',finishedPrice:100.25,date:day(-1)+'T00:10:00'}],{dateFrom:day(-1)+'T00:00:00.000'})
  assert.equal(a.data.finance.net,0)
  a.w.mobile.show(1,'accruals',true)
  const form=a.w.document.querySelector('.ozon-analytics form')
  assert.equal(form.elements.from.value,day(-1))
  assert.equal(form.elements.to.value,day(-1))
  assert.equal(form.elements.to.max,day())
  assert.equal(a.w.document.querySelector('[data-analytics-market="all"]').getAttribute('aria-pressed'),'true')
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Себестоимость · повреждённый или чужой формат, дубли и ошибка записи не меняют список',()=>{
 const a=open(base())
 try{
  const input=a.w.mobile.costList
  assert.equal(input(costExport(),true)[0],1)
  const row={article:'Набор',costKop:1}
  for(const s of ['{','{"wbToken":"no"}',costExport([]),costExport([row,row]),costExport([{...row,costKop:-7}]),costExport([{...row,ozonSkus:['bad']}])]){
    assert.equal(input(s,true)[0],0)
  }
  a.w.Android.save=()=>false
  assert.equal(input(costExport([row]),true)[0],-1)
  assert.equal(a.db.unitCosts.items[0].costKop,1249)
  assert.equal(input(null)[0],1)
 }finally{a.w.close()}
})
test('Финансы · нет ежедневного отчёта WB, позавчерашние данные скрыты, цена Ozon по SKU из файла',async()=>{
 const db=base()
 db.products=[]
 db.wbBuyouts={day:day(-2),items:[{article:'article',quantity:7}]}
 const a=open(db,url=>url.pathname.endsWith('/sales-reports/list')?[]:financeReply(url),{financeWidgets:()=>true,inBackground:()=>true})
 try{
   assert.equal(a.data.finance.cost,null)
   a.w.mobile.costList(costExport(),true)
   await a.w.mobile.sync(true)
   assert.equal(a.data.finance.wbCredit,null)
   assert.equal(a.data.finance.wbHeld,null)
   assert.equal(a.data.finance.net,null)
   assert.equal(a.data.finance.cost,2498)
   assert.equal(a.data.finance.reason,'WB · нет отчёта')
   assert.equal(a.data.finance.partial,true)
 }finally{a.w.close()}
})
test('Финансы · ошибка Ozon сохраняет суммы WB без ложного нуля себестоимости',async()=>{
 const a=open(base(),url=>url.pathname.includes('/accrual/')?null:financeReply(url),{financeWidgets:()=>true,inBackground:()=>true})
 try{
   a.w.mobile.costList(costExport(),true)
   await a.w.mobile.sync(true)
   assert.equal(a.data.finance.cost,null)
   assert.equal(a.data.finance.wbCredit,10200)
   assert.equal(a.data.finance.ozonHeld,null)
   assert.equal(a.data.finance.net,null)
   assert.match(a.data.finance.reason,/Ozon/)
 }finally{a.w.close()}
})

test('Финансы · начало вчерашних суток по Москве и защита от короткого обновления заказов',async()=>{
 const a=open(base(),financeReply,{financeWidgets:()=>true,inBackground:()=>true})
 try{
  a.w.mobile.costList(costExport(),true)
  await a.w.mobile.sync(true)
  const sale={saleID:'S4',supplierArticle:'article',finishedPrice:100,date:day(-2)+'T21:00:00Z'}
  a.w.recordSales([sale],{dateFrom:day(-1)+'T00:00:00.000'})
  assert.equal(a.data.finance.net,21977)
  a.w.recordSales([],{dateFrom:day()+'T00:00:00.000'})
  assert.equal(a.data.finance.net,21977)
  a.w.recordSales([],{dateFrom:day(-1)+'T00:00:00.000'})
  assert.equal(a.data.finance.net,23626)
  assert.equal(a.data.finance.tax,400)
 }finally{a.w.close()}
})

function monthsReply(url,body){
 if(url.pathname.endsWith('/sales-reports/list')){
   const rows=[]
   for(let ms=Date.parse(body.dateFrom);ms<=Date.parse(body.dateTo);ms+=86400000){
     const day=new Date(ms+10800000).toISOString().slice(0,10)
     rows.push({currency:'RUB',dateFrom:day,dateTo:day,reportId:rows.length+1,retailAmountSum:'100',forPaySum:'90',bankPaymentSum:'85',deliveryServiceSum:5})
   }
   return rows
 }
 if(url.pathname.endsWith('/accrual/by-day')){
   const result=financeReply(url)
   result.accruals.forEach(a=>a.date=body.date)
   return result
 }
 if(url.pathname.endsWith('/supplier/sales')){
   const first=url.searchParams.get('dateFrom').slice(0,10)
   const sale={saleID:'S77',date:first+'T00:01:00',supplierArticle:'article',finishedPrice:100}
   return [sale,sale,{...sale,saleID:'R8'},{...sale,saleID:'S8',date:day()+'T01:02:00'}]
 }
 return financeReply(url)
}
const bothMonths={financeWidgets:()=>true,inBackground:()=>true}
async function loadMonth(a,previous=true,stopAfter=75){
 a.w.mobile.show(1,'finance')
 const button=a.w.document.querySelector('[data-month="'+(previous?1:0)+'"]')
 if(button.hidden){assert.ok(!previous&&day().endsWith('-01'));return}
 assert.equal(button.disabled,false)
 button.click()
 assert.equal(a.db?.history?.kind,'finance',a.w.document.querySelector('#notice').textContent)
 for(let i=0;i<stopAfter&&a.db.history.parts.length;i++){
   await a.w.mobile.historyStep('finance'+i)
   if(a.w.lastDelay>10)break
 }
}
async function loadBoth(a){
 await loadMonth(a)
 if(!day().endsWith('-01')){
   // Model a second session after the WB rate interval.
   const b=open(a.db,monthsReply,bothMonths)
   try{await loadMonth(b,false);return b.db}finally{b.w.close()}
 }
 return a.db
}
test('Два месяца · общие запросы, суммы в копейках, отдельное накопление, пересчёт цен и открытие',async()=>{
 const a=open(base(),monthsReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   const loaded=await loadBoth(a)
   const restored=open(loaded,monthsReply,bothMonths)
   const {financePrevious:prev,financeCurrent:cur,finance}=restored.data
   restored.w.close()
   const first=day().slice(0,7)+'-01'
   assert.equal(cur.from,first)
   assert.equal(cur.to,day(-1))
   assert.equal(cur.rows.length,Number(day().slice(-2))-1)
   assert.equal(prev.to,day(-cur.rows.length-1))
   assert.equal(prev.rows.length,Number(prev.to.slice(-2)))
   assert.equal(prev.covered,prev.rows.length,JSON.stringify(prev))
   assert.equal(cur.covered,cur.rows.length)
   const amount=8500+16575-400-1249
   assert.equal(prev.rows[0].net,amount-1249-400)
   assert.equal(prev.rows[1].running,amount*2-1249-400)
   assert.equal(prev.subtotal,amount*prev.rows.length-1249-400)
   if(cur.rows.length){
     assert.equal(cur.rows[0].running,amount-1249-400)
     assert.equal(cur.subtotal,amount*cur.rows.length-1249-400)
   }
   assert.equal(finance.net,(cur.rows.at(-1)??prev.rows.at(-1)).net)
   assert.equal(a.requests.filter(u=>u.includes('/accrual/types')).length,1)
   assert.equal(a.requests.filter(u=>u.includes('/supplier/sales')).length,1)
   assert.equal(a.requests.filter(u=>u.includes('/accrual/by-day')).length,prev.covered)
   a.w.recordSales([],{dateFrom:day(-1)+'T00:00:00.000'})
   assert.equal(a.data.financePrevious.rows[0].net,amount-1249-400)
   a.w.mobile.costList(costExport([{article:'article',costKop:15000}]),true)
   assert.equal(a.data.financePrevious.rows[1].running,2*(8500+16575-400)-3*15000-400)
   for(const [month,range] of [[2,prev],[1,cur]]){
     if(!range.rows.length)continue
     a.w.mobile.show(1,'accruals',true,month)
     const form=a.w.document.querySelector('.ozon-analytics form')
     assert.equal(form.elements.from.value,range.from)
     assert.equal(form.elements.to.value,range.to)
   }
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Месячный итог · пропущенный отчёт не считается нулём, при повторе догружается пробел',async()=>{
 const a=open(base(),(url,body)=>{
   const result=monthsReply(url,body)
   if(url.pathname.endsWith('/sales-reports/list') && result.length>24)result.splice(1,1)
   return result
 },bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await loadMonth(a)
   const prev=a.data.financePrevious
   assert.equal(prev.rows[1].net,null)
   assert.equal(prev.rows[2].running,null)
   assert.equal(prev.rows[2].net,23426)
   assert.equal(prev.covered,prev.rows.length-1)
   const b=open(a.db,monthsReply,bothMonths)
   try{
     await loadMonth(b)
     assert.equal(b.data.financePrevious.covered,prev.rows.length)
     assert.equal(b.data.financePrevious.rows[2].running,23426*3-1249-400)
     assert.equal(b.requests.filter(u=>u.includes('/accrual/by-day')).length,0)
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('История Ozon · отказ за один день оставляет остальные даты, повтор и полная сверка по кнопке',async()=>{
 const first=day().slice(0,7)+'-01'
 const prev=new Date(Date.parse(first)-86400000).toISOString().slice(0,7)
 const bad=prev+'-02'
 const a=open(base(),(url,body)=>url.pathname.endsWith('/accrual/by-day')&&body.date===bad?
    {__native:{status:400,body:'{}'}}:monthsReply(url,body),bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await loadMonth(a)
   const prevMonth=a.data.financePrevious
   assert.equal(prevMonth.covered,prevMonth.rows.length-1)
   assert.equal(prevMonth.rows[1].net,null)
   assert.equal(prevMonth.rows[2].net,23426)
   assert.equal(prevMonth.rows[2].running,null)
   assert.equal(a.db.history.parts.length,1)
   assert.equal(a.db.history.parts[0].from,bad)
   assert.equal(a.w.lastDelay,60)
   const b=open(a.db,monthsReply,bothMonths)
   try{
     await b.w.mobile.historyStep('resume')
     assert.equal(b.data.financePrevious.covered,prevMonth.rows.length)
     assert.equal(b.requests.filter(u=>u.includes('/accrual/by-day')).length,1)
     const c=open(b.db,monthsReply,bothMonths)
     try{
       await loadMonth(c)
       assert.equal(c.requests.filter(u=>u.includes('/accrual/by-day')).length,prevMonth.rows.length)
     }finally{c.w.close()}
   }finally{b.w.close()}
 }finally{a.w.close()}
})

test('WB · пополнения исключаются из вчерашнего и месячных итогов, списания остаются',async()=>{
 const a=open(base(),(url,body)=>{
   const data=monthsReply(url,body)
   if(!url.pathname.endsWith('/sales-reports/list'))return data
   return data.flatMap(r=>[
     {...r,forPaySum:'98.43',deliveryServiceSum:0,deductionSum:'-4105.84',bankPaymentSum:'4204.27'},
     {...r,reportId:r.reportId+100,retailAmountSum:0,forPaySum:0,deliveryServiceSum:0,penaltySum:-25,bankPaymentSum:25},
     {...r,reportId:r.reportId+200,retailAmountSum:0,forPaySum:0,deliveryServiceSum:0,penaltySum:10,bankPaymentSum:-10}
   ])
 },bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await loadMonth(a)
   const prev=a.data.financePrevious
   const finance=prev.rows[1]

   const amount=9843-1000+16575-400-1249
   assert.equal(finance.net,amount)
   assert.equal(prev.subtotal,amount*prev.rows.length-1249-400)

   const b=open(a.db,monthsReply,bothMonths)
   try{
     const active=b.w.mobile.sync(true)
     const requested=b.w.mobile.sync(true,false,true)
     await Promise.all([active,requested])
     assert.equal(b.requests.filter(u=>u.includes('/accrual/by-day')).length,1)
     assert.equal(b.requests.filter(u=>u.includes('/supplier/sales')).length,1)
     assert.equal(b.data.financePrevious.rows[1].net,amount)
     assert.equal(b.data.financePrevious.reason,'')
     assert.equal(b.data.finance.reason,'')
     assert.deepEqual(b.errors,[])
   }finally{b.w.close()}
 }finally{a.w.close()}
})

test('Налог 4% · цены выкупов до комиссии, без пополнений, баллов, возвратов и повторного умножения на количество',async()=>{
 const a=open(base(),url=>{
   const data=financeReply(url)
   if(url.pathname.endsWith('/supplier/sales')){
     for(const r of data)Object.assign(r,{finishedPrice:'105.14',priceWithDisc:299,totalPrice:400,forPay:40})
   }
   if(url.pathname.endsWith('/accrual/by-day')){
     const c=data.accruals[0].posting.products[0].commission
     c.bonus={currency:'RUB',amount:'20'}
     c.coinvestment={currency:'RUB',amount:'10'}
   }
   return data
 },bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await a.w.mobile.sync(true)
   // WB 105.14 + Ozon 170 for two units after loyalty, rounded once.
   assert.equal(a.data.finance.tax,1101)
   assert.equal(a.data.finance.net,21528-1101)
   const saved=a.db
   const prior=saved.wbBuyouts.days.find(d=>d.day===day(-1))
   delete prior.items[0].paid
   const b=open(saved,financeReply,bothMonths)
   try{
     assert.equal(b.data.finance.tax,null)
     assert.equal(b.data.finance.net,null)
     assert.equal(b.data.finance.reason,'Нет цены выкупа')
     assert.equal((b.data.financeCurrent.rows.at(-1)??b.data.financePrevious.rows.at(-1)).running,null)
     await b.w.mobile.sync(true)
     assert.equal(b.data.finance.tax,800)
     assert.equal(b.data.finance.net,21977)
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('Налог 4% · без выкупов налог равен нулю, при пропуске цены нет ложного итога',async()=>{
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/supplier/sales'))return []
   if(url.pathname.endsWith('/accrual/by-day'))return {accruals:[],last_id:''}
   return financeReply(url)
 },{financeWidgets:()=>true,inBackground:()=>true})
 try{
   await a.w.mobile.sync(true)
   assert.equal(a.data.finance.tax,0)
   assert.equal(a.data.finance.net,8700)
   const sale={saleID:'S77',date:day(-1)+'T12:15:00',supplierArticle:'article'}
   a.w.mobile.costList(costExport(),true)
   a.w.recordSales([sale],{dateFrom:day(-1)+'T00:00:00.000'})
   assert.equal(a.data.finance.tax,null)
   assert.equal(a.data.finance.net,null)
   a.w.recordSales([{...sale,finishedPrice:299.99}],{dateFrom:day(-1)+'T00:00:00.000'})
   assert.equal(a.data.finance.tax,1200)
   assert.equal(a.data.finance.net,8700-1200-1249)
 }finally{a.w.close()}
})
test('Ozon · подтверждённая нулевая оплата при полной компенсации баллами',async()=>{
 const a=open(base(),url=>{
   if(url.pathname.endsWith('/supplier/sales'))return []
   const data=financeReply(url)
   if(url.pathname.endsWith('/accrual/by-day')){
     data.accruals[0].posting.products[0].commission.bonus={currency:'RUB',amount:'200'}
   }
   return data
 },{financeWidgets:()=>true,inBackground:()=>true})
 try{
   a.w.mobile.costList(costExport(),true)
   await a.w.mobile.sync(true)
   assert.equal(a.data.finance.tax,0)
   assert.equal(a.data.finance.cost,2498)
   assert.equal(a.data.finance.net,22777)
   const saved=a.db
   delete saved.ozonAnalytics.accounts[0].days[0].buyoutRevenue
   const b=open(saved,financeReply,bothMonths)
   try{
     assert.equal(b.data.finance.tax,null)
     assert.equal(b.data.finance.net,null)
   }finally{b.w.close()}
 }finally{a.w.close()}
})

test('Финансы виджетов · кнопка виджета запрашивает только вчера, сохраняет историю, не трогает рекламу и заказы',async()=>{
 const a=open(base(),monthsReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await loadMonth(a)
   const calls=[]
   const b=open(a.db,(url,body)=>{
     calls.push([url.pathname,body,url.searchParams.get('dateFrom')])
     return monthsReply(url,body)
   },bothMonths)
   try{
     b.w.mobile.show(1,'finance')
     assert.equal(b.requests.length,0)
     assert.equal(b.w.document.querySelector('[data-month="1"]').textContent,'Обновить месяц')
     const first=b.data.financePrevious.rows[0]
     assert.ok(first.net!=null)
     await b.w.mobile.sync(true,false,true)
     assert.equal(calls.length,day().endsWith('-01')?3:4,JSON.stringify(calls))
     const wb=calls.find(([p])=>p.endsWith('/sales-reports/list'))[1]
     assert.equal(wb.dateFrom.slice(0,10),day(-1))
     assert.equal(wb.dateTo.slice(0,10),day(-1))
     assert.equal(calls.find(([p])=>p.endsWith('/accrual/by-day'))[1].date,day(-1))
     if(!day().endsWith('-01'))assert.equal(calls.find(([p])=>p.endsWith('/supplier/sales'))[2].slice(0,10),day(-1))
     assert.deepEqual(b.data.financePrevious.rows[0],first)
     assert.equal(b.data.financePrevious.covered,b.data.financePrevious.rows.length)
     assert.deepEqual(b.errors,[])
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('Финансы виджетов · пауза, перезапуск, пропуск загруженных дат, отмена сохраняет результат',async()=>{
 const a=open(base(),monthsReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await loadMonth(a,true,5)
   const first=a.data.financePrevious.rows[0]
   assert.ok(first.net!=null)
   a.w.document.querySelector('.history-job button').click()
   assert.equal(a.db.history.paused,true)
   const b=open(a.db,monthsReply,bothMonths)
   try{
     b.w.mobile.show(1,'finance')
     assert.equal(b.w.document.querySelector('[data-month="1"]').disabled,true)
     b.w.document.querySelector('.history-job button').click()
     await b.w.mobile.historyStep('resume')
     b.w.document.querySelector('.history-job footer button:last-child').click()
     assert.equal(b.db.history,undefined)
     assert.equal(b.data.financePrevious.covered,4)
     assert.equal(b.w.document.querySelector('[data-month="1"]').textContent,'Догрузить пропуски')
     await loadMonth(b)
     assert.deepEqual(b.data.financePrevious.rows[0],first)
     assert.equal(b.data.financePrevious.covered,b.data.financePrevious.rows.length)
     assert.equal(b.requests.filter(u=>u.includes('/supplier/sales')||u.includes('/sales-reports/list')).length,0)
     assert.equal(b.requests.filter(u=>u.includes('/accrual/by-day')).length,b.data.financePrevious.rows.length-3)
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('Финансы виджетов · переход из уведомлений, обновление во время задания и 429 без потери данных',async()=>{
 const a=open(base(),(url,body)=>{
   if(url.pathname.endsWith('/accrual/by-day')&&body.date!==day(-1))
     return {__native:{status:429,retry:'240',body:'{}'}}
   return monthsReply(url,body)
 },bothMonths)
 try{
   a.w.Android.inboxPage=()=>'[]'
   a.w.mobile.show(0,'inbox')
   const d=a.w.document
   a.w.mobile.show(1,'finance')
   assert.equal(d.querySelector('.order-pages').hidden,true)
   d.querySelector('[data-month="1"]').click()
   const task=a.w.mobile.historyStep('wb')
   const refresh=a.w.mobile.sync(true,false,true)
   await Promise.all([task,refresh])
   assert.equal(a.data.finance.wbCredit,10000)
   assert.equal(a.data.finance.ozonCredit,31700)
   assert.equal(a.requests.filter(u=>u.includes('/sales-reports/list')).length,2)
   assert.equal(a.db.history.parts[0].source,'wb-buyouts')
   await a.w.mobile.historyStep('defer')
   assert.equal(a.db.history.parts[0].source,'ozon')
   await a.w.mobile.historyStep('limited')
   assert.ok(a.w.lastDelay>=240)
   assert.equal(a.db.history.parts[0].source,'ozon')
   assert.equal(a.data.finance.wbCredit,10000)
 }finally{a.w.close()}
})
test('Вчера · предварительный Ozon не учитывается после полуночи, восстановление из локальной базы',async()=>{
 const a=open(base(),financeReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await a.w.mobile.sync(true)
   const saved=a.db
   saved.ozonAnalytics.accounts[0].days[0].updatedAt=day(-1)+'T23:59:59+03:00'
   const b=open(saved,financeReply,bothMonths)
   try{
     assert.equal(b.data.finance.net,null)
     const month=b.data.financeCurrent.rows.length?b.data.financeCurrent:b.data.financePrevious
     assert.equal(month.rows.at(-1).net,null)
     assert.equal(month.covered,0)
     await b.w.mobile.sync(true,false,true)
     assert.equal(b.data.finance.net,21977)
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('Финансы · дата остаётся общей для всех источников при переходе через полночь',async()=>{
 const a=open(base(),financeReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   const NativeDate=a.w.Date
   const now=NativeDate.now()
   const task=a.w.mobile.sync(true,false,true)
   a.w.Date=class extends NativeDate{
     constructor(...args){super(...(args.length?args:[now+86400000]))}
     static now(){return now+86400000}
   }
   await task
   assert.equal(a.db.wbBuyouts.day,day(-1))
   assert.equal(a.db.wbBuyouts.days[0].items.length,1)
   assert.equal(a.data.finance.net,null)
 }finally{a.w.close()}
})

test('Прибыль по дням · карточки из локальных данных, отрицательный результат и связь с итогом виджета',async()=>{
 const a=open(base(),monthsReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   await loadMonth(a)
   const b=open(a.db,undefined,bothMonths)
   try{
     const d=b.w.document
     b.w.mobile.show(1,'profit',true,2)
     if(!day().endsWith('-01'))d.querySelector('.profit-nav button').click()
     const cards=d.querySelectorAll('[data-profit-day]')
     const month=b.data.financePrevious
     assert.equal(cards.length,month.rows.length)
     assert.equal(cards[0].dataset.profitDay,month.to)
     assert.equal(cards[0].querySelectorAll('section b').length,4)
     assert.equal(cards[0].querySelectorAll('dl dd').length,4)
     assert.equal(cards[0].querySelector('.profit-out dd').textContent.replace(/\s/g,''),'234,26₽')
     assert.equal(d.querySelector('.profit-banner strong').textContent.replace(/\s/g,''),(month.subtotal/100).toFixed(2).replace('.',',')+'₽')
     b.w.mobile.costList(costExport([{article:'article',costKop:15000}]),true)
     assert.match(d.querySelector('.profit-out.loss').textContent,/Убыток/)
     b.w.mobile.show(1,'finance')
     assert.equal(d.querySelector('.profit-page').hidden,true)
     assert.equal(b.requests.length,0)
     assert.deepEqual(b.errors,[])
   }finally{b.w.close()}
 }finally{a.w.close()}
})

test('Кнопка виджета · только нужные источники, без каталога и без общего опроса',async()=>{
 const endpoints={
  wb:['/api/v3/orders','/api/v1/supplier/orders'],
  ozon:['/v4/posting/fbs/list','/v3/posting/fbo/list'],
  cart:['/seller/info','/analytics/data','/sales-funnel/products','/products/history'],
  ads:['/token','/campaign','/products/sku'],
  finance:['/sales-reports/list','/supplier/sales','/accrual/types','/accrual/by-day']
 }
 endpoints.sales=[...endpoints.wb,...endpoints.ozon]
 endpoints.today=endpoints.sales
 endpoints.combined=[...endpoints.sales,...endpoints.cart]
 endpoints.previous=day().endsWith('-01')?endpoints.finance:[]
 endpoints.current=day().endsWith('-01')?[]:endpoints.finance
 for(const [scope,allowed] of Object.entries(endpoints)){
  const db=base()
  delete db.catalogueStamp
  const a=open(db,(url,body)=>funnelReply(url,body)??adsCartReply(url,body)??monthsReply(url,body),
   {financeWidgets:()=>true,cartWidgets:()=>true,scopedRefresh:()=>true,inBackground:()=>false})
  try{
   await a.w.mobile.sync(true,false,scope)
   const paths=a.requests.map(url=>new URL(url).pathname)
   assert.equal(paths.some(path=>!allowed.some(s=>path.endsWith(s))),false,scope+' '+paths)
   for(const suffix of allowed)assert.ok(paths.some(path=>path.endsWith(suffix)),scope+' '+suffix+' '+paths)
   assert.deepEqual(a.errors,[])
  }finally{a.w.close()}
 }
})
test('Кнопка виджета · общий источник запрашивается один раз и чужой лимит не вызывает повтор',async()=>{
 let delay=-1
 const a=open(base(),funnelReply)
 a.w.Android.finished=(start,seconds)=>delay=seconds
 try{
  a.w.widgetResult('ads',Object.assign(Error('limit'),{status:429,retryAfter:160}))
  await a.w.mobile.sync(true,false,'wb')
  assert.equal(delay,0)
  await a.w.mobile.sync(true,false,'sales')
  assert.equal(a.requests.filter(u=>u.includes('wildberries.ru')).length,2)
  assert.equal(a.requests.filter(u=>u.includes('ozon.ru')).length,2)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Прибыль · перезапуск, догрузка только пропусков Ozon и отдельное обновление вчера',async()=>{
 const a=open(base(),monthsReply,bothMonths)
 try{
   a.w.mobile.costList(costExport(),true)
   const db=await loadBoth(a)
   const days=db.ozonAnalytics.accounts[0].days
   const missing=days.splice(2,1)[0].date
   const b=open(db,monthsReply,bothMonths)
   try{
    b.w.mobile.show(1,'profit')
    const d=b.w.document
    assert.equal(b.requests.length,0)
    assert.equal(d.querySelectorAll('.profit-banner .market-summary b').length,2)
    assert.equal(d.querySelectorAll('.profit-days article:first-child .market-net strong').length,2)
    d.querySelector('[data-profit-since]').click()
    assert.deepEqual(JSON.parse(JSON.stringify(b.db.history.parts)),[{source:'ozon',from:missing,to:missing,days:1}])
    await b.w.mobile.historyStep('partial')
    assert.ok(b.requests.every(u=>u.includes('ozon.ru')))
    assert.equal(b.requests.filter(u=>u.includes('/accrual/by-day')).length,1)
    assert.equal(d.querySelector('[data-profit-since]').disabled,true)
    d.querySelector('[data-profit-yesterday]').click()
    assert.equal(b.db.history.parts.length,3)
    assert.ok(b.db.history.parts.every(p=>p.from===day(-1)&&p.to===day(-1)))
    assert.deepEqual(b.errors,[])
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('Сегодня · короткая загрузка не закрывает старый пробел истории',async()=>{
 const db=base()
 for(const snapshot of db.orderSnapshots)snapshot.to=day(-9)
 const a=open(db,funnelReply,{cartWidgets:()=>true})
 try{
  await a.w.mobile.sync(true,false,'today')
  assert.ok(a.db.orderSnapshots.every(s=>s.resumeFrom===day(-9)&&s.from===day()))
  const b=open(a.db,funnelReply,{cartWidgets:()=>true})
  try{
    await b.w.mobile.sync(true,false,'combined')
    assert.ok(b.db.orderSnapshots.every(s=>s.from===day(-6)))
    const c=open(b.db,funnelReply)
    try{
      await c.w.mobile.sync(true,false,'sales')
      assert.ok(c.db.orderSnapshots.every(s=>s.from===day(-47)&&s.to===day()&&!s.resumeFrom))
    }finally{c.w.close()}
  }finally{b.w.close()}
 }finally{a.w.close()}
})

test('Возврат Ozon · старая история предупреждает на виджетах, догрузка восстанавливает одну штуку',async()=>{
 const a=open(base(),financeReply,bothMonths)
 try{
  a.w.mobile.costList(costExport(),true)
  await a.w.mobile.sync(true)
  const saved=a.db
  const sold=saved.ozonAnalytics.accounts[0].days.find(d=>d.date===day(-1))
  assert.equal(sold.refunds.length,1)
  delete sold.refunds
  const b=open(saved,financeReply,bothMonths)
  try{
   assert.equal(b.data.finance.reason,'Проверьте возвраты Ozon')
   assert.equal(b.data.finance.partial,true)
   assert.equal(b.data.finance.net,20328)
   const month=b.data.financeCurrent.rows.length?b.data.financeCurrent:b.data.financePrevious
   assert.equal(month.partial,true)
   b.w.mobile.show(1,'profit')
   const d=b.w.document
   assert.match(d.querySelector('.profit-banner').textContent,/предварительный/)
   assert.match(d.querySelector('.profit-days').textContent,/Догрузить пропуски/)
   d.querySelector('[data-profit-yesterday]').click()
   while(b.db.history?.parts.length)await b.w.mobile.historyStep('partial')
   assert.equal(b.data.finance.net,21977)
   assert.equal(b.data.finance.partial,false)
   assert.equal(b.data.finance.tax,800)
   assert.deepEqual(b.errors,[])
  }finally{b.w.close()}
 }finally{a.w.close()}
})

test('Фоновый опрос сохраняет новый заказ со склада WB, даже если отдельно недоступны выкупы',async()=>{
 const db=base(),messages=[],checks=[]
 db.alertsSince=Date.now()-60000
 db.products[0].imageUrl='https://basket-01.wbbasket.ru/vol1/246.webp'
 const a=open(db,(url,body)=>{
   if(url.pathname.endsWith('/supplier/orders'))return [{srid:'demo-new',warehouseType:'Склад WB',
     supplierArticle:'article',date:new Date(Date.now()-10000).toISOString(),finishedPrice:190}]
   if(url.pathname.endsWith('/supplier/sales'))return {__native:{status:429,retry:'90',body:'{}'}}
   return funnelReply(url,body)
 },{inBackground:()=>true,ordersOnly:()=>true,ordersEnabled:()=>true,
    orderNotice:s=>messages.push(JSON.parse(s)),orderCheck:(...args)=>checks.push(args)})
 try{
   await a.w.mobile.sync(true)
   assert.deepEqual(messages.map(x=>x.id),['demo-new'])
   assert.equal(a.db.orderSnapshots.find(s=>s.source==='wb-fbw').rows[0].orderId,'demo-new')
   assert.deepEqual(checks,[[4,4,'']])
   assert.equal(a.db.wbBuyouts,undefined)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Фон с виджетом · ошибка выкупов WB не теряет заказ, причину сбоя Ozon видно без текста API',async()=>{
 const db=base(),messages=[],checks=[]
 db.alertsSince=Date.now()-60000
 db.products[0].imageUrl='https://basket-01.wbbasket.ru/vol1/246.webp'
 const a=open(db,(url,body)=>{
   if(url.pathname.endsWith('/supplier/orders'))return [{srid:'demo-new',warehouseType:'Склад WB',
     supplierArticle:'article',date:new Date(Date.now()-10000).toISOString(),finishedPrice:190}]
   if(url.pathname.endsWith('/supplier/sales'))return {__native:{status:429,retry:'90',body:'{}'}}
   if(url.pathname.endsWith('/fbo/list'))return {__native:{status:403,body:'sensitive server text'}}
   return funnelReply(url,body)??monthsReply(url,body)
 },{...bothMonths,ordersEnabled:()=>true,orderNotice:s=>messages.push(JSON.parse(s)),orderCheck:(...args)=>checks.push(args)})
 try{
   await a.w.mobile.sync(true)
   assert.deepEqual(messages.map(x=>x.id),['demo-new'])
   assert.deepEqual(checks,[[3,4,'Ozon FBO · нет доступа']])
   assert.equal(a.db.wbBuyouts,undefined)
   assert.equal(a.requests.filter(u=>u.includes('/supplier/sales')).length,1)
   assert.equal(a.db.orderSnapshots.find(s=>s.source==='wb-fbw').wbSellerPricesRefreshed,undefined)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Выкупы · за неделю только продажи WB и начисления Ozon, штуки, повторы, отмены и нулевой день',async()=>{
 const asked=[]
 const a=open(base(),(url,body)=>{
   asked.push([url.pathname,body?.date])
   if(url.pathname.endsWith('/supplier/sales'))assert.equal(url.searchParams.get('dateFrom').slice(0,10),day(-6))
   if(url.pathname.endsWith('/accrual/by-day')&&body.date===day(-2))return {accruals:[],last_id:''}
   return monthsReply(url,body)
 },{buyoutWidgets:()=>true,inBackground:()=>true})
 try{
   await a.w.mobile.sync(true,false,'buyouts')
   assert.equal(asked.filter(([p])=>p.endsWith('/supplier/sales')).length,1)
   assert.equal(asked.filter(([p])=>p.endsWith('/accrual/by-day')).length,7)
   assert.equal(asked.filter(([p])=>p.endsWith('/accrual/types')).length,1)
   assert.ok(asked.every(([p])=>/supplier\/sales|accrual\//.test(p)))
   assert.deepEqual(a.data.buyouts.bars,[2,1,1,1,0,1,2])
   assert.equal(a.data.buyouts.total,8)
   assert.equal(a.data.buyouts.avg,1.14)
   assert.equal(a.data.buyouts.day,day())
   assert.equal(a.data.buyouts.today,2)
   assert.equal(a.data.buyouts.rank,1)
   assert.equal(a.data.buyouts.rolling,1)
   assert.ok(!a.db.wbBuyouts.days.some(d=>d.day===day()))
   assert.equal(a.db.wbBuyouts.preview.day,day())
   const doc=a.w.document,chart=doc.querySelector('#buyout-chart')
   assert.ok(chart.previousElementSibling.matches('.orders-chart-grid'))
   const rows=chart.querySelectorAll('.h-order')
   assert.equal(rows.length,7)
   assert.equal(rows[0].querySelector('time').textContent,day().slice(5).split('-').reverse().join('.'))
   assert.equal(rows[0].querySelector('b').textContent,'2')
   assert.equal(rows[2].querySelector('b').textContent,'0')
   assert.equal(rows[0].getAttribute('aria-current'),'date')
   assert.equal(rows[2].querySelector('.has-total').style.width,'0%')
   assert.equal(rows[0].querySelector('.h-average').textContent,'1')
   const buttons=chart.querySelectorAll('button')
   buttons[0].click()
   assert.equal(chart.querySelector('.bar-head b').textContent,'—')
   assert.equal(chart.querySelector('[aria-current=date]'),null)
   buttons[2].click()
   assert.equal(chart.querySelector('.bar-head b').textContent,'8 шт.')
   buttons[1].click()
   assert.deepEqual(a.db.history.parts.map(p=>p.source),['wb-buyouts','ozon','ozon','ozon','ozon'])
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Выкупы · пропуски и незакрытый день не равны нулю, известна только часть площадок',()=>{
 const db=base(),updatedAt=new Date().toISOString()
 db.wbBuyouts={days:[{day:day(-1),updatedAt,items:[]},{day:day(-2),updatedAt,items:[{quantity:1}]}]}
 db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[
   {date:day(-1),updatedAt:day(-1)+'T10:00:00+03:00',buyouts:[],rows:[]},
   {date:day(-2),updatedAt,buyouts:[{quantity:3}],rows:[]}]}]}
 const a=open(db)
 try{
   assert.deepEqual(a.data.buyouts.bars,[null,null,null,null,4,null,null])
   assert.equal(a.data.buyouts.total,4)
   assert.equal(a.data.buyouts.partial,true)
   assert.equal(a.data.buyouts.rolling,null)
   assert.equal(a.data.buyouts.rank,null)
   const row=a.w.document.querySelectorAll('#buyout-chart .h-order')[1]
   assert.equal(row.querySelector('span.wb').textContent,'0')
   assert.equal(row.querySelector('span.oz').textContent,'—')
   assert.equal(row.querySelector('.has-total'),null)
   assert.equal(row.querySelector('b').textContent,'—')
 }finally{a.w.close()}
})
test('Среднее заказов · 168 и 169 за 48 дней, несколько позиций, явная формула, общие даты с запоздалым WB',()=>{
 const db=base(),orders=db.orderSnapshots[0]
 for(let i=0;i<168;i++)orders.rows.push(row(orders.source,i,-1-i%47))
 orders.rows.push({...orders.rows[0],id:'additional-item'})
 const a=open(db)
 try{
   assert.equal(a.data.all.avg,3.5)
   assert.equal(a.data.all.total,168)
   assert.match(a.w.document.querySelector('.orders-average-total').textContent,/168 заказов ÷ 48 дн/)
 }finally{a.w.close()}
 orders.rows.push(row(orders.source,900))
 const b=open(db)
 try{
   assert.equal(b.data.all.avg,3.52)
   assert.match(b.w.document.querySelector('.orders-average-total strong').textContent,/3,52/)
 }finally{b.w.close()}
 db.orderSnapshots[1].to=day(-1)
 const c=open(db)
 try{
   assert.equal(c.data.all.avg,3.57)
   assert.equal(c.data.all.days,47)
   assert.equal(c.data.all.total,168)
   assert.equal(c.data.all.today,1)
   assert.equal(c.data.all.rank,null)
   assert.match(c.w.document.querySelector('.orders-average-total strong').textContent,/3,57/)
 }finally{c.w.close()}
})
test('Выкупы · обновление сегодня, продажа без цены, повторный запрос не вызывает ложный лимит WB',async()=>{
 const a=open(base(),(url,body)=>{
   if(url.pathname.endsWith('/supplier/sales'))return [{saleID:'S77',date:day()+'T00:01:00',supplierArticle:'article'}]
   return monthsReply(url,body)??funnelReply(url,body)
 },{buyoutWidgets:()=>true,inBackground:()=>true})
 try{
   await a.w.mobile.sync(true)
   assert.equal(a.data.buyouts.reason,'Догрузить историю')
   assert.equal(a.data.buyouts.today,2)
   assert.equal(a.data.buyouts.avg,1.14)
   assert.equal(a.requests.filter(u=>u.includes('/supplier/sales')).length,1)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Выкупы · сегодняшние данные не переходят в закрытые дни при смене даты и не меняют вчерашнюю прибыль',async()=>{
 const a=open(base(),monthsReply,{buyoutWidgets:()=>true,inBackground:()=>true})
 try{
   await a.w.mobile.sync(true,false,'buyouts')
   const db=a.db
   const wb=db.wbBuyouts
   assert.equal(wb.days.length,6)
   wb.days=wb.days.filter(d=>d.day!==day(-1))
   wb.preview.day=day(-1)
   const b=open(db,monthsReply,{inBackground:()=>true})
   try{
     assert.equal(b.data.buyouts.bars.at(-2),null)
     assert.equal(b.data.finance.cost,null)
     assert.match(b.data.finance.costLabel,/Ждём выкупы · WB/)
     assert.equal(b.data.buyouts.today,null)
   }finally{b.w.close()}
 }finally{a.w.close()}
})
test('Выкупы · неудавшаяся дата Ozon восстанавливается очередью и снимает предупреждение',async()=>{
 let fail=true
 const a=open(base(),(url,body)=>{
   if(fail&&url.pathname.endsWith('/accrual/by-day')&&body.date===day(-3))
     return {__native:{status:403,body:'{}'}}
   return monthsReply(url,body)
 },{buyoutWidgets:()=>true,inBackground:()=>true})
 try{
   await a.w.mobile.sync(true,false,'buyouts')
   assert.match(a.data.buyouts.reason,/нет доступа/)
   fail=false
   a.w.document.querySelector('#buyout-chart .queue-button').click()
   // Only simulate the wait needed by the shared WB endpoint, if it is in the queue.
   const now=a.w.Date.now
   try{
     a.w.Date.now=()=>now()+62000
     for(let i=0;i<18&&a.db.history.parts.length;i++)await a.w.mobile.historyStep('partial')
   }finally{a.w.Date.now=now}
   assert.equal(a.db.history.parts.length,0)
   assert.equal(a.data.buyouts.reason,'Догрузить историю')
   assert.equal(a.data.buyouts.total,14)
   assert.equal(a.data.buyouts.days,11)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Выкупы · ответ за сегодня, начатый до московской полуночи, не закрывает вчерашний день',async()=>{
 const a=open(base(),monthsReply,{buyoutWidgets:()=>true,inBackground:()=>true})
 try{
   const RealDate=a.w.Date
   const before=Date.parse(day()+'T23:59:58+03:00')
   let clock=before
   a.w.Date=class extends RealDate{
     constructor(...args){super(...(args.length?args:[clock]))}
     static now(){return clock}
   }
   const answer=a.w.answer
   a.w.answer=(...args)=>{clock=before+4000;answer(...args)}
   const delays=[]
   a.w.Android.finished=(_,delay)=>delays.push(delay)
   await a.w.mobile.sync(true,false,'buyouts')
   assert.equal(a.data.buyouts.day,day(1))
   assert.equal(a.data.buyouts.bars.at(-2),null)
   assert.ok(!a.db?.wbBuyouts?.days?.some(d=>d.day===day()))
   assert.ok(!a.db?.ozonAnalytics?.accounts?.[0]?.days?.some(d=>d.date===day()))
   assert.ok(delays[0]>=61)
 }finally{a.w.close()}
})
test('Выкупы · история шире недели, частичная дата, загрузка только недостающих дней',async()=>{
 const db=base(),updatedAt=new Date().toISOString()
 db.orderSnapshots.forEach(s=>s.from=day(-9))
 const wb=i=>({day:day(-i),updatedAt,items:[{quantity:i===8?12:2}]})
 const oz=i=>({date:day(-i),updatedAt,buyouts:[{quantity:i===0?6:3}],rows:[],refunds:[]})
 db.wbBuyouts={days:[1,2,3,4,5,6,8].map(wb),preview:wb(0)}
 db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[0,1,2,3,4,5,6,9].map(oz)}]}
 const a=open(db,monthsReply)
 try{
   assert.equal(a.data.buyouts.bars.reduce((n,x)=>n+x),38)
   assert.equal(a.data.buyouts.total,53)
   assert.equal(a.data.buyouts.days,7)
   assert.equal(a.data.buyouts.partial,true)
   const btn=a.w.document.querySelector('.buyout-history')
   assert.match(btn.textContent,/3 дн/)
   btn.click()
   const parts=a.db.history.parts
   assert.deepEqual(parts[0].dates,[day(-9),day(-7)])
   assert.deepEqual(parts.slice(1).map(p=>p.from),[day(-8),day(-7)])
   for(let i=0;i<8&&a.db.history.parts.length;i++)await a.w.mobile.historyStep('partial')
   assert.equal(a.db.history.parts.length,0)
   assert.equal(a.data.buyouts.days,10)
   assert.ok(a.data.buyouts.total>53)
   assert.equal(a.data.buyouts.avg,a.data.buyouts.total/10)
   assert.equal(a.data.buyouts.rank,2)
   assert.equal(btn.hidden,true)
   assert.equal(a.data.buyouts.bars.reduce((n,x)=>n+x),38)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Выкупы · при возобновлении очереди WB загружаются оставшиеся дни, доступны все 90 дат',async()=>{
 const db=base(),dates=Array.from({length:91},(_,i)=>day(i-90))
 db.history={id:'fixture',kind:'finance',order:'asc',from:day(-90),to:day(),total:91,done:0,
   parts:[{source:'wb-buyouts',dates,days:91,from:day(-90),to:day()}]}
 let calls=0
 const a=open(db,(url,body)=>{
  if(url.pathname.endsWith('/supplier/sales')){
   calls++
   assert.equal(url.searchParams.get('dateFrom').slice(0,10),day(-89))
   return [{saleID:'S77',date:day(-89)+'T01:00:00',supplierArticle:'article'}]
  }
  return monthsReply(url,body)
 })
 try{
   await a.w.mobile.historyStep('fixture')
   assert.equal(calls,1)
   assert.equal(a.db.history.parts.length,0)
   assert.match(a.db.history.note,/пропущено дат — 1/)
   const panel=a.w.document.querySelector('.history-job')
   assert.equal(panel.hidden,false)
   assert.match(panel.textContent,/пропущено дат — 1/)
   panel.querySelector('button').click()
   assert.equal(panel.hidden,true)
   assert.equal(a.db.wbBuyouts.days.length,89)
   assert.equal(a.data.buyouts.total,1)
   const chart=a.w.document.querySelector('#buyout-chart')
   for(let i=0;i<12;i++)chart.querySelector('button').click()
   assert.equal(chart.querySelectorAll('.h-order').length,6)
   assert.equal(chart.querySelector('.h-order:last-of-type span.wb').textContent,'1')
   assert.equal(chart.querySelector('button').disabled,true)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Прочитать все сохраняет фильтр, охватывает все страницы и не скрывает новые уведомления',()=>{
 const notices=Array.from({length:31},(_,i)=>({source:'wb-fbs',id:String(i),sequence:31-i,read:i<25,
   sentAt:Date.now(),lines:[{sku:'S',quantity:1}],total:'100 ₽'}))
 let ok=false
 const a=open(base(),null,{
   inboxPage:(before,filter)=>JSON.stringify(notices.filter(n=>(!before||n.sequence<before)&&(filter==='all'||n.read===(filter==='read'))).slice(0,26)),
   unreadCount:()=>notices.filter(n=>!n.read).length,
   markAllRead:()=>{if(ok)notices.forEach(n=>n.read=true);return ok}
 })
 try{
   const d=a.w.document,mark=()=>d.querySelector('.notice-actions button:last-child')
   const filter=i=>d.querySelectorAll('.notice-filters button')[i].click()
   a.w.mobile.show(0,'inbox')
   assert.equal(mark().hidden,false)
   mark().click()
   assert.equal(d.querySelector('.notice-error').hidden,false)
   assert.equal(notices.filter(n=>!n.read).length,6)
   filter(1)
   ok=true
   mark().click()
   assert.equal(mark().hidden,true)
   assert.match(d.querySelector('.order-pages').textContent,/Нет непрочитанных/)
   assert.ok(notices.every(n=>n.read))
   notices.unshift({...notices[0],sequence:32,id:'new',read:false})
   filter(1)
   assert.equal(mark().hidden,false)
   assert.equal(d.querySelectorAll('.inbox-notice').length,1)
   filter(2)
   assert.equal(d.querySelectorAll('.inbox-notice').length,25)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Переходы · повтор отчёта, быстрый переход и отключение движения',()=>{
 const {w}=open(base())
 try{
   let starts=0,cancels=0
   w.matchMedia=()=>({matches:true})
   w.document.body.animate=()=>{starts++;return {cancel(){cancels++}}}
   w.mobile.show(0)
   const initial=starts
   w.mobile.show(1,'profit')
   w.mobile.show(1,'profit')
   assert.equal(starts,initial+1)
   w.mobile.show(0,'today')
   assert.equal(starts,initial+2)
   assert.ok(cancels>=1)
   w.document.documentElement.classList.add('motion-off')
   w.mobile.show(1,'finance')
   w.document.documentElement.classList.remove('motion-off')
   w.matchMedia=()=>({matches:false})
   w.mobile.show(0)
   assert.equal(starts,initial+2)
 }finally{w.close()}
})

test('Аналитика Android · дополнительные команды и фильтры сохраняются при смене отчёта',async()=>{
 const {w,errors}=open(base())
 try{
  const d=w.document,show=id=>w.mobile.show(1,id)
  show('accruals')
  const form=d.querySelector('#analytics-refresh').form
  const toggle=form.querySelector('.report-more-toggle')
  const commands=d.getElementById(toggle.getAttribute('aria-controls'))
  assert.ok(commands.hidden)
  form.elements.from.value=day(-2)
  toggle.click()
  assert.equal(commands.hidden,false)
  assert.equal(commands.querySelector('[data-queue-history=money]').form,form)
  commands.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  assert.equal(toggle.getAttribute('aria-expanded'),'false')
  d.querySelector('[data-analytics-mode=weeks]').click()
  show('clusters')
  assert.equal(d.querySelector('[data-clusters-stocks]').form,d.querySelector('#ozon-clusters-refresh').form)
  show('funnel')
  assert.ok(d.querySelector('[data-funnel-market]').closest('.report-switch'))
  show('promotion')
  const ads=d.querySelector('[data-promotion-section=daily]')
  ads.querySelector('.report-more-toggle').click()
  for(const key of ['data-promotion-month','data-refresh-performance-last','data-queue-history','data-toggle-archived']){
   assert.ok(ads.querySelector('.report-commands:not([hidden]) ['+key+']'))
  }
  show('accruals')
  assert.equal(form.elements.from.value,day(-2))
  assert.equal(d.querySelector('[data-analytics-mode=weeks]').getAttribute('aria-pressed'),'true')
  assert.equal(form.querySelectorAll('.report-more-toggle').length,1)
  for(let i=0;i<100&&d.querySelector('[data-funnel-stop]:not([hidden]),[data-load-performance]:disabled');i++)
   await new Promise(resolve=>setTimeout(resolve,10))
  assert.equal(d.querySelector('[data-funnel-stop]:not([hidden]),[data-load-performance]:disabled'),null)
  assert.deepEqual(errors,[])
 }finally{w.close()}
})

test('Выкупы без виджетов · старт без истории, фото и цены заказа, независимость, перезапуск, повторное включение',async()=>{
 const db=base(),messages=[]
 const wb='https://basket-01.wbbasket.ru/vol1/246.webp',ozon='https://cdn1.ozone.ru/p.jpg'
 Object.assign(db.products[0],{photos:{wb:[wb],ozon:[ozon]}})
 let epoch=1,count=1
 const bridge={inBackground:()=>true,ordersOnly:()=>true,ordersEnabled:()=>false,orderEpoch:()=>0,
   buyoutEpoch:()=>epoch,orderNotice:s=>messages.push(JSON.parse(s)),noticeAck:()=>true}
 const reply=(url,body)=>{
   const path=url.pathname
   const created=day()+'T00:00:00+03:00'
   if(path.endsWith('/api/v3/orders'))return {orders:[{id:15,rid:'wb2',article:'article',createdAt:created,price:19900,currencyCode:643}],next:0}
   if(path.endsWith('/orders/status'))return {orders:[{id:15,supplierStatus:'new',wbStatus:'waiting'}]}
   if(path.endsWith('/posting/fbs/list'))return {postings:[{posting_number:'o2',created_at:created,status:'delivered',
     products:[{offer_id:'article',sku:333,price:'249',quantity:2}]}],has_next:false}
   if(path.endsWith('/supplier/sales'))return Array.from({length:count},(_,i)=>({saleID:'S'+(i+1),srid:'wb'+(i+1),
     supplierArticle:'article',date:day()+'T00:00:00',finishedPrice:129,warehouseType:'Склад продавца'}))
   if(path.endsWith('/accrual/types'))return {accrual_types:[]}
   if(path.endsWith('/accrual/by-day')){
     const rub=amount=>({currency:'RUB',amount:String(amount)})
     return {last_id:'',accruals:Array.from({length:body.date===day()?count:0},(_,i)=>({
       date:body.date,accrual_id:'sale'+i,total_amount:rub(170),posting:{posting_number:'o'+(i+1),
         products:[{sku:333,quantity:i===3?3:2,commission:{sale_price:rub(200),sale_amount:rub(0),commission:rub(-30)}}]}}))}
   }
   return funnelReply(url,body)
 }
 let a=open(db,reply,bridge),clock=Date.parse(day()+'T12:00:00+03:00')
 const poll=()=>{
   clock+=900000
   a.w.Date.now=()=>clock
   return a.w.mobile.sync(true)
 }
 try{
   await poll()
   assert.equal(messages.length,0)
   count=2
   await poll()
   assert.equal(messages.length,2)
   for(const [source,price,image] of [['wb-buyout','199 ₽',wb],['ozon-buyout','498 ₽',ozon]]){
     const event=messages.find(e=>e.source===source)
     assert.equal(event.total,price)
     assert.equal(event.fromReport,false)
     assert.equal(event.lines[0].name,'Товар')
     assert.equal(event.lines[0].sku,'article')
     assert.equal(event.lines[0].imageUrl,image)
   }
   assert.equal(a.db.buyoutWatch.queue.length,2)
   a.w.close()
   a=open(a.db,reply,bridge)
   await poll()
   assert.equal(messages.length,4)
   for(const event of messages.slice(2))a.w.mobile.delivered(event.source+':'+event.id,true)
   await poll()
   assert.equal(messages.length,4)
   epoch=0;count=3
   await poll()
   epoch=Date.now()
   await poll()
   assert.equal(messages.length,4)
   count=4
   await poll()
   assert.equal(messages.length,6)
   assert.ok(messages.slice(-2).every(e=>e.fromReport))
   assert.equal(messages.slice(-2).find(e=>e.source==='ozon-buyout').total,'200 ₽')
   count=3
   await poll()
   assert.equal(messages.length,6)
   assert.equal(a.db.buyoutWatch.queue.length,0)
   count=4
   await poll()
   assert.equal(messages.length,6)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Детали · второй пункт, отдельная форма и возврат к выбранной дате',()=>{
 const a=open(base()),w=a.w,d=w.document
 try{
  const area=d.querySelector('#ledger-workspace'),sales=d.querySelector('#sales-workspace')
  for(const name of [undefined,'orders']){
   w.mobile.show(0,name)
   assert.ok(area.hidden&&!sales.hidden&&!sales.querySelector('.day-ledger'))
  }
  w.mobile.show(3,'profit')
  assert.ok(!area.hidden&&sales.hidden&&d.querySelector('#analytics-workspace').hidden)
  assert.equal(area.querySelector('.day-ledger').tagName,'SECTION')
  area.querySelector('.day-switch button:nth-child(2)').click()
  area.querySelector('.day-step button').click()
  w.mobile.show(0,'orders')
  assert.ok(area.hidden&&!sales.hidden)
  w.mobile.show(3)
  assert.equal(area.querySelector('[type=date]').value,day(-1))
  assert.equal(area.querySelector('.day-switch [aria-pressed=true]').textContent,'Выкупы')
  assert.equal(d.querySelectorAll('.day-ledger').length,1)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали и список заказов · схема из каждого из четырёх источников',()=>{
 const db=base()
 db.orderSnapshots.forEach((s,i)=>s.rows.push(row(s.source,i+1)))
 const a=open(db),w=a.w,d=w.document
 try{
  for(const [tab,selector] of [[3,'.day-card'],[0,'#orders-table']]){
   w.mobile.show(tab,'orders')
   const badges=[...d.querySelectorAll(selector+' .order-scheme')].map(e=>e.textContent).sort()
   assert.deepEqual(badges,['Ozon · FBO','Ozon · FBS','WB · FBS','WB · FBW'])
  }
 }finally{w.close()}
})

test('Фото заказа · масштаб, перемещение, двойное касание и закрытие при переходе',()=>{
 const db=base()
 db.products[0].imageUrl='https://cdn1.ozone.ru/test.jpg'
 db.orderSnapshots[0].rows.push(row('wb-fbs',1))
 const a=open(db),w=a.w,d=w.document
 try{
  w.mobile.show(3)
  const photo=d.querySelector('.day-card img'),dialog=d.querySelector('.order-photo')
  const stage=dialog.firstChild,img=stage.firstChild
  dialog.showModal=()=>dialog.open=true
  dialog.close=()=>dialog.open=false
  stage.setPointerCapture=()=>{}
  Object.defineProperties(photo,{naturalWidth:{value:300},naturalHeight:{value:400}})
  for(const node of [img,stage])Object.defineProperties(node,{clientWidth:{value:300},clientHeight:{value:400},offsetWidth:{value:300},offsetHeight:{value:400}})
  stage.getBoundingClientRect=()=>({left:0,top:0,width:300,height:400})
  photo.click()
  assert.ok(dialog.open&&!photo.closest('details').open)
  const touch=(action,id,x,t)=>stage['onpointer'+action]({pointerId:id,clientX:x,clientY:200,timeStamp:t})
  touch('down',1,100,0);touch('down',2,200,1)
  touch('move',2,300,30)
  assert.match(img.style.transform,/scale\(2\)/)
  touch('up',2,300,40);touch('move',1,400,50)
  assert.match(img.style.transform,/translate\(150px/)
  touch('up',1,400,60)
  for(const t of [100,250]){touch('down',1,150,t);touch('up',1,150,t+20)}
  assert.match(img.style.transform,/scale\(1\)/)
  w.mobile.show(0,'orders')
  assert.ok(!dialog.open)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

function liveFixture(errors={},setup=()=>{},previous){
 const {createHash,createCipheriv,randomBytes}=require('node:crypto')
 const {zipSync}=require(fs.existsSync('../daily-finance.js')?'fflate':'../../wb-cost-pwa/node_modules/fflate')
 const at=previous?previous.at+180:Date.now()-40000,sec=previous?.bridge.liveKey()??randomBytes(32).toString('hex')
 const hash=value=>createHash('sha256').update(value).digest()
 const id=hash('read:'+sec).toString('hex'),iv=randomBytes(12)
 const box=createCipheriv('aes-256-gcm',hash('box:'+sec),iv)
 box.setAAD(Buffer.from(id))
 const parts={},add=(name,rows=[])=>parts[name]={from:day(-6),to:day(),at,rows}
 add('wbOrders',[{id:39,article:'demo',createdAt:day()+'T00:00:00+03:00',price:33700,currencyCode:643}])
 add('wbStatuses',[{id:39,supplierStatus:'new',wbStatus:'waiting'}])
 add('wbReportOrders')
 add('wbReportSales',[{saleID:'S77',date:day()+'T00:00:00',supplierArticle:'article',finishedPrice:100}])
 add('ozon-fbs',[row('ozon-fbs',1)])
 add('ozon-fbo')
 add('ozonDays',Array.from({length:7},(_,i)=>({date:day(-i),updatedAt:new Date(at).toISOString(),buyouts:[],refunds:[],items:[]})))
 setup(parts,at)
 const payload=Buffer.from(JSON.stringify({version:1,at,today:day(),from:day(-6),parts,errors}))
 const data=Buffer.concat([iv,box.update(zipSync({data:payload})),box.final(),box.getAuthTag()]).toString('base64')
 const response={fields:{box:{stringValue:data}}}
 const bridge={liveKey:()=>sec,inBackground:()=>true,scopedRefresh:()=>true}
 const db=base()
 db.orderSnapshots=[]
 return {bridge,db,response,at,id}
}
test('Сервер Mac · виджеты делят один снимок, ручная проверка получает свежий только из Firebase',async()=>{
 const {bridge,db,response,at,id}=liveFixture()
 const a=open(db,url=>url.hostname==='firestore.googleapis.com'?response:null,bridge)
 try{
   await a.w.mobile.sync(true,false,'sales')
   assert.equal(a.data.wb.today,1)
   assert.equal(a.data.ozon.today,1)
   assert.equal(a.data.all.stamp,at)
   assert.equal(a.data.all.live,true)
   assert.equal(a.db.orderSnapshots.length,4)
   assert.ok(a.db.orderSnapshots.every(s=>s.from===day(-6)))
   await a.w.mobile.sync(true,false,'buyouts')
   assert.equal(a.db.wbBuyouts.preview.items.length,1)
   assert.equal(a.db.ozonAnalytics.accounts[0].days.length,7)
   await a.w.document.querySelector('#orders-refresh').onclick()
   assert.match(a.w.document.querySelector('#orders-progress').textContent,/Сервер Mac/)
   assert.deepEqual(a.requests,Array(2).fill('https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/'+id))
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Сервер Mac · потеря связи после пуша оставляет данные и не запускает WB напрямую',async()=>{
 const {bridge,db,response,at}=liveFixture()
 let first=true
 const a=open(db,()=>{if(first){first=false;return response}},bridge)
 try{
   await a.w.mobile.sync(true,false,'sales')
   a.w.mobile.invalidateLive()
   await a.w.document.querySelector('#orders-refresh').onclick()
   assert.equal(a.data.all.stamp,at)
   assert.equal(a.data.all.today,2)
   assert.ok(a.data.all.reason.includes('Нет связи'))
   assert.equal(a.requests.length,2)
   assert.ok(a.requests.every(url=>url.includes('firestore.googleapis.com')))
   assert.match(a.w.document.querySelector('#orders-progress').textContent,/нет связи/)
   assert.doesNotMatch(a.w.document.body.textContent,/напрямую с площадок/)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Сервер Mac · 429 не открывает прямой режим ни в заказах, ни в деталях',async()=>{
 const {bridge,db,response}=liveFixture({wbReportOrders:429})
 const a=open(db,url=>url.hostname==='firestore.googleapis.com'?response:null,bridge)
 try{
   const root=a.w.document
   await root.querySelector('#orders-refresh').onclick()
   assert.match(a.data.wb.reason,/Лимит WB/)
   assert.match(root.querySelector('#orders-progress').textContent,/лимит запросов/)
   assert.equal(a.requests.length,1)
   assert.doesNotMatch(root.body.textContent,/напрямую с площадок/)
   await a.w.mobile.sync(true,false,'today')
   assert.ok(a.requests.every(url=>url.includes('firestore.googleapis.com')))
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Пуш · один запрос к Firestore на серию, новые выкупы и заказы без рекламы и истории',async()=>{
 const {bridge,db,response}=liveFixture()
 const a=open(db,url=>url.hostname==='firestore.googleapis.com'?response:null,bridge)
 try{
   await Promise.all(['live','live','live'].map(scope=>a.w.mobile.sync(true,false,scope)))
   assert.equal(a.data.all.today,2)
   assert.equal(a.db.wbBuyouts.preview.items.length,1)
   assert.equal(a.db.ozonAnalytics.accounts[0].days.length,7)
   assert.equal(a.requests.length,1)
   await a.w.mobile.sync(true,false,'live')
   assert.equal(a.requests.length,2)
   assert.ok(a.requests.every(url=>url.includes('firestore.googleapis.com')))
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Пуш · нет доступа при первом запуске, пропал мост или нет сети — без запроса к площадкам',async()=>{
 const {bridge}=liveFixture()
 for(const env of [bridge,{...bridge,liveKey:undefined,nativeOrigin:true}]){
   const db=base()
   db.orderSnapshots[0].rows.push(row('wb-fbs',123))
   const a=open(db,()=>({__native:{status:403,body:'{}'}}),env)
   try{
     await a.w.mobile.sync(true,false,'live')
     await a.w.mobile.sync(true,false,'buyouts')
     await a.w.document.querySelector('#orders-refresh').onclick()
     assert.ok(a.requests.every(url=>url.includes('firestore.googleapis.com')))
     assert.equal(a.data.wb.today,1)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
test('Пуш · при холодном старте история и каталог ждут открытия приложения',async()=>{
 const {bridge,db,response}=liveFixture()
 const date=day(-25)
 let background=true,count=0
 db.history={id:'fixture',kind:'ads',order:'asc',from:date,to:date,done:0,total:1,parts:[{source:'ads',from:date,to:date,days:1}]}
 delete db.catalogueStamp
 const a=open(db,()=>response,{...bridge,inBackground:()=>background,scheduleHistory:()=>count++})
 try{
   await a.w.mobile.sync(true,false,'live')
   a.w.mobile.refreshHistoryNotice()
   assert.equal(count,0)
   assert.equal(a.requests.length,1)
   background=false
   a.w.mobile.refreshHistoryNotice()
   a.w.mobile.refreshHistoryNotice()
   assert.equal(count,1)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
function preparedFixture(bridge,entries,at=Date.now()){
 const {createHash,createCipheriv,randomBytes}=require('node:crypto')
 const {zipSync}=require(fs.existsSync('../daily-finance.js')?'fflate':'../../wb-cost-pwa/node_modules/fflate')
 const hash=value=>createHash('sha256').update(value).digest()
 const secret=bridge.liveKey()
 const boxes=new Map()
 for(const [name,data] of Object.entries(entries)){
   const slot=name.replace(/-(\d{4})-(\d\d)$/,(_,y,m)=>'-slot-'+((Number(y)*12+Number(m))%25))
   const id=hash('prepared:'+secret+':'+slot).toString('hex')
   const iv=randomBytes(12),box=createCipheriv('aes-256-gcm',hash('box:'+secret),iv)
   box.setAAD(Buffer.from(id))
   const payload=Buffer.from(JSON.stringify({v:1,name,data,at}))
   const stringValue=Buffer.concat([iv,box.update(zipSync({data:payload})),box.final(),box.getAuthTag()]).toString('base64')
   boxes.set(id,{fields:{box:{stringValue}}})
 }
 return (url,body,method)=>{
   assert.equal(url.host,'firestore.googleapis.com')
   assert.equal(method,'GET')
   assert.equal(body,'')
   return boxes.get(url.pathname.split('/').pop())??{__native:{status:403,body:'{}'}}
 }
}
test('Firebase только GET · рекламные кампании и клики без локальных ключей Performance',async()=>{
 const {bridge,db}=liveFixture()
 const account='demo',list=[{id:'45',title:'Пример'}],rows=[{campaignId:'45',clicks:19,orders:2}]
 const entries={'analytics-index':{account,campaigns:list},
  ['analytics-ads-'+day().slice(0,7)]:{[day()]:{account,byCampaign:{45:rows}}}}
 const a=open(db,preparedFixture(bridge,entries),bridge)
 try{
   a.w.localStorage.setItem('workshop-direct-v1','1')
   const [token,campaigns]=await Promise.all([a.w.adsRequest('token',{client_secret:'unused'}),a.w.adsRequest('campaigns',a.w.JSON.parse('{"page":1}'))])
   assert.equal(token.access_token,'native-session')
   assert.deepEqual(campaigns.list,list)
   assert.deepEqual((await a.w.adsRequest('recent',a.w.JSON.parse(JSON.stringify({campaignIds:['45'],dateFrom:day(),dateTo:day()})))).rows,rows)
   assert.equal(a.requests.length,2)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Firebase только GET · история Ozon за старый день, пропуски не затирают значения',async()=>{
 const date=day(-24)
 for(const missing of [false,true]){
   const {bridge,db}=liveFixture()
   const entries={'orders-accrualTypes':{accrual_types:[]},['orders-accrualDay-'+date.slice(0,7)]:{days:missing?{}:{
    [date]:{rows:[{date,accrual_id:'1',total_amount:{amount:'12',currency:'RUB'}}]}}}}
   db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[{date,total:555}]}]}
   db.history={id:'fixture',kind:'money',order:'asc',from:date,to:date,done:0,total:1,parts:[{source:'ozon',from:date,to:date,days:1}]}
   const a=open(db,preparedFixture(bridge,entries),bridge)
   try{
     await a.w.mobile.historyStep('fixture')
     assert.equal(a.db.ozonAnalytics.accounts[0].days[0].total,missing?555:1200)
     assert.equal(a.requests.length,2)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})

test('Виджет заказов · нет среднего до пятого дня и рейтинга при неполном наборе схем',()=>{
 for(const short of [true,false]){
   const db=base()
   if(short)for(const s of db.orderSnapshots)s.from=day()
   else db.orderSnapshots.pop()
   db.orderSnapshots[0].rows.push(row('wb-fbs',1))
   const a=open(db)
   try{
     assert.equal(a.data.all.rolling,null)
     assert.equal(a.data.all.rank,null)
     assert.equal(a.data.all.partial,true)
     assert.equal(a.data.all.days,short?1:0)
     assert.equal(a.data.all.avg,short?1:null)
     assert.equal(a.data.combined.orderBars.at(-1),short?1:null)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
function returnFixture(age,posted=true){
 const sale=day(-age),refund=day(-1)
 const item={sku:'333',article:'article',quantity:1,paid:13500}
 const linked={...item,...(posted?{posting:'test-shipment'}:{})}
 const fixture=liveFixture({},(parts,at)=>{
   for(const d of parts.ozonDays.rows){
     d.buyoutRevenue=d.date===sale?item.paid:0
     if(d.date===sale)d.buyouts=[linked]
     if(d.date===refund)d.refunds=[linked]
   }
 })
 const previous={date:sale,updatedAt:new Date(fixture.at-120000).toISOString(),buyoutRevenue:item.paid,buyouts:[item],refunds:[]}
 fixture.db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[previous]},
    {clientId:'other',days:[{...previous,buyouts:[]}]}]}
 const reply=url=>url.host==='firestore.googleapis.com'&&url.pathname.endsWith(fixture.id)?fixture.response:null
 return {...fixture,sale,refund,reply}
}
test('Возврат Ozon · виджет и запуск МП заменяют закрытый день, учитывают один раз и не трогают другой кабинет',async()=>{
 for(const foreground of [true,false]){
   const {bridge,db,reply,sale}=returnFixture(3)
   if(foreground){
     db.orderSnapshots=base().orderSnapshots
     bridge.scopedRefresh=bridge.inBackground=()=>false
   }
   const a=open(db,reply,bridge)
   try{
     if(foreground)await new Promise(resolve=>{a.w.Android.finished=resolve})
     else await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.data.buyouts.bars.at(-4),0)
     assert.doesNotMatch(a.data.buyouts.reason,/возвраты/)
     await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.data.buyouts.bars.at(-4),0)
     assert.equal(a.db.ozonAnalytics.accounts.find(x=>x.clientId===keys.ozonClient).days.find(d=>d.date===sale).buyouts[0].posting,'test-shipment')
     assert.equal(a.db.ozonAnalytics.accounts.find(x=>x.clientId==='other').days[0].buyouts.length,0)
     assert.equal(a.requests.length,1)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
test('Возврат Ozon · старый выкуп из месяца только по posting, пропуск или другая отправка оставляет предупреждение',async()=>{
 for(const mode of ['matched','missing','other','unposted']){
   const {bridge,db,reply,sale,at}=returnFixture(33,mode!=='unposted')
   const money={amount:'135',currency:'RUB'}
   const rows=[{date:sale,accrual_id:'1',total_amount:money,posting:{posting_number:mode==='other'?'another':'test-shipment',
     products:[{sku:'333',quantity:1,offer_id:'article',commission:{sale_price:money}}]}}]
   const monthly=preparedFixture(bridge,{'orders-accrualTypes':{accrual_types:[]},
     ['orders-accrualDay-'+sale.slice(0,7)]:{days:mode==='missing'?{}:{[sale]:{at,rows}}}})
   const a=open(db,(url,body,method)=>reply(url)??monthly(url,body,method),bridge)
   try{
     await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.data.buyouts.total,mode==='matched'?1:2)
     assert.equal(a.data.buyouts.reason,mode==='matched'?'Догрузить историю':'Сверить возврат '+day(-1).slice(5).split('-').reverse().join('.'))
     const calls=a.requests.length
     assert.ok(mode==='unposted'?calls===1:calls<=6)
     await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.requests.length,calls)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
test('Виджет рекламы · показывается время отчёта Firebase и признак устаревания',async()=>{
 const {bridge,db}=liveFixture()
 const account='demo',campaigns=[{id:'45',title:'Пример',advObjectType:'SKU',paymentType:'CPC'}]
 const rows=[{campaignId:'45',date:day(),sku:'333',clicks:19,orders:2,views:190,expense:25,sales:250,totalSales:250,toCart:8,modelOrders:0}]
 const entries={'analytics-index':{account,campaigns},
   ['analytics-ads-'+day().slice(0,7)]:{[day()]:{account,byCampaign:{45:rows}}}}
 const at=Date.now()-8*3600000
 const a=open(db,preparedFixture(bridge,entries,at),bridge)
 try{
   await a.w.mobile.sync(true,false,'ads')
   assert.equal(a.data.ads.stamp,at)
   assert.equal(a.data.ads.clicks,19)
   assert.equal(a.data.ads.ratio,10)
   assert.equal(a.data.ads.partial,true)
   assert.match(a.data.ads.reason,/старые данные/)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Возврат Ozon · восстановление старого дня возврата без номера и продажи из другого месяца',async()=>{
 for(const mode of ['linked','empty','stale']){
   const {bridge,db,response,id,at}=liveFixture()
   const sale=day(-55),refund=day(-12),item={sku:'333',article:'article',quantity:1,paid:13500}
   const previous={buyouts:[],refunds:[],updatedAt:new Date(at-60000).toISOString(),buyoutRevenue:0}
   db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[
    {...previous,date:sale,buyoutRevenue:13500,buyouts:[item]},{...previous,date:refund,refunds:[item]}]}]}
   const entries={'orders-accrualTypes':{accrual_types:[]}}
   for(const date of [sale,refund]){
     const money={amount:date===refund?'-135':'135',currency:'RUB'}
     const rows=[{date,accrual_id:'fixture-'+date,total_amount:money,posting:{posting_number:'test-shipment',
       products:[{sku:'333',quantity:1,offer_id:'article',commission:{sale_price:money}}]}}]
     entries['orders-accrualDay-'+date.slice(0,7)]={days:{[date]:{at:mode==='stale'?at-120000:at,rows:mode==='empty'?[]:rows}}}
   }
   const monthly=preparedFixture(bridge,entries)
   const a=open(db,(url,body,method)=>url.pathname.endsWith(id)?response:monthly(url,body,method),bridge)
   try{
     await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.data.buyouts.total,mode!=='empty'?1:2)
     const d=a.db.ozonAnalytics.accounts[0].days.find(d=>d.date===refund)
     assert.equal(d.refunds.length,1)
     assert.equal(d.refunds[0].posting,mode!=='empty'?'test-shipment':undefined)
     if(mode==='stale')assert.equal(d.updatedAt,previous.updatedAt)
     if(mode==='linked')assert.equal(d.refunds[0].accrualId,'fixture-'+refund)
     const calls=a.requests.length
     assert.ok(mode!=='empty'?calls<=6:calls<=3)
     await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.requests.length,calls)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})

test('Сверка недели · новая дата телефона не мешает восстановлению, несовместимые и неоднозначные строки не соединяем',async()=>{
 for(const mode of ['exact','different','article','quantity','paid','duplicate','known','remoteDuplicate']){
   const item={sku:'333',article:'article',quantity:1,paid:13500}
   const sale=day(-3),refund=day(-1)
   const {bridge,db,response,id,at}=liveFixture({},parts=>{
     for(const d of parts.ozonDays.rows){
       d.buyoutRevenue=d.date===sale?item.paid:0
       if(d.date===sale)d.buyouts=[{...item,posting:'P'}]
       if(d.date===refund)d.refunds=[{...item,posting:'P',accrualId:'R'}]
       if(d.date===refund&&mode==='remoteDuplicate')d.refunds.push({...item,posting:'Q',accrualId:'Q'})
     }
   })
   const old={...item,...({different:{accrualId:'X'},article:{article:'other'},quantity:{quantity:2},paid:{paid:13499},known:{posting:'Q'}}[mode]||{})}
   const updatedAt=new Date(at+18000).toISOString()
   db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[
     {date:sale,updatedAt,buyouts:[item],refunds:[],buyoutRevenue:item.paid,total:9042},
     {date:refund,updatedAt,buyouts:[],refunds:mode==='duplicate'?[old,old]:[old],buyoutRevenue:0,total:-9901}
   ]}]}
   const a=open(db,url=>url.pathname.endsWith(id)?response:null,bridge)
   try{
     await a.w.mobile.sync(true,false,'buyouts')
     await a.w.mobile.sync(true,false,'buyouts')
     const records=a.db.ozonAnalytics.accounts[0].days
     const stored=records.find(d=>d.date===refund)
     assert.equal(stored.total,-9901)
     assert.equal(stored.updatedAt,updatedAt)
     assert.equal(stored.refunds[0].posting,mode==='exact'?'P':old.posting,mode)
     assert.equal(records.find(d=>d.date===sale).buyouts[0].posting,'P')
     assert.equal(a.data.buyouts.bars.at(-4),mode==='exact'?0:1,mode)
     if(mode==='exact'){
       assert.doesNotMatch(a.data.buyouts.reason,/возврат/)
       assert.equal(a.requests.length,1)
     }else assert.match(a.data.buyouts.reason,/Сверить возврат/)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
test('Сверка архива · выкуп за неделю восстановлен, старый возврат не скрывается',async()=>{
 for(const age of [21,95]){
   const {bridge,db,reply}=returnFixture(3)
   const date=day(-age),short=date.slice(5).split('-').reverse().join('.')
   db.ozonAnalytics.accounts[0].days.push({date,updatedAt:new Date().toISOString(),buyouts:[],refunds:[{sku:'222',quantity:1,paid:50}],buyoutRevenue:0})
   const a=open(db,reply,bridge)
   try{
     await a.w.mobile.sync(true,false,'buyouts')
     assert.equal(a.data.buyouts.bars.at(-4),0)
     assert.equal(a.data.buyouts.reason,'Архив · возврат '+short)
     assert.ok(a.data.buyouts.partial)
     assert.ok(a.w.document.querySelector('#buyout-chart').textContent.includes(short))
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
test('Отчёт WB · отсутствие в Firebase с датой, недоступная сеть и реальный ноль различаются',async()=>{
 for(const mode of ['absent','empty','network','zero']){
   const {bridge,db,id,response}=liveFixture({},parts=>parts.ozonDays.rows.forEach(d=>Object.assign(d,{credited:0,held:0,total:0,rows:[]})))
   const date=day(-1)
   const reports=mode==='absent'?{}:{['finance-wb-'+date.slice(0,7)]:{
     from:date,to:date,rows:mode==='zero'?[{dateFrom:date,dateTo:date,reportId:'1',currency:'RUB',retailAmountSum:0,forPaySum:0,bankPaymentSum:0}]:[]}}
   const monthly=preparedFixture(bridge,reports)
   bridge.financeWidgets=()=>true
   const a=open(db,(url,body,method)=>url.pathname.endsWith(id)?response:mode==='network'?null:monthly(url,body,method),bridge)
   try{
     await a.w.mobile.sync(true,false,'finance')
     assert.equal(a.data.finance.wbCredit,mode==='zero'?0:null)
     a.w.mobile.show(1,'profit')
     const text=a.w.document.querySelector('.profit-days').textContent
     const note='В Firebase нет отчёта WB за '+date.split('-').reverse().join('.')
     if(['absent','empty'].includes(mode)){
       assert.equal(a.data.finance.reason,'WB · нет отчёта')
       assert.ok(text.includes(note),mode)
     }else{
       assert.ok(!text.includes(note))
       if(mode==='network')assert.equal(a.data.finance.reason,'WB · нет ответа')
     }
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})
test('Архив Ozon · время из месячного документа сохранено, дата чтения телефона не подменяет его',async()=>{
 const {bridge,db}=liveFixture()
 const date=day(-24),at=Date.now()-3*86400000
 const entries={'orders-accrualTypes':{accrual_types:[]},['orders-accrualDay-'+date.slice(0,7)]:{days:{
   [date]:{at,rows:[{date,accrual_id:'1',total_amount:{amount:'12',currency:'RUB'}}]}}}}
 db.history={id:'fixture',kind:'money',order:'asc',from:date,to:date,done:0,total:1,parts:[{source:'ozon',from:date,to:date,days:1}]}
 const a=open(db,preparedFixture(bridge,entries),bridge)
 try{
   await a.w.mobile.historyStep('fixture')
   assert.equal(a.db.ozonAnalytics.accounts[0].days[0].updatedAt,new Date(at).toISOString())
   assert.equal(a.requests.length,2)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Корзина · 14 горизонтальных полос с последней выбранной даты вниз, ноль, пропуск, крупные значения и единая шкала',()=>{
 const a=open(base())
 try{
   const root=a.w.document.createElement('div')
   const map=new Map([[-17,100],[-15,25],[-14,0],[-8,8000],[-2,4000],[0,9000]].map(([i,cart])=>[day(i),{totals:{cart}}]))
   root.innerHTML=a.w.promotionCart(day(-2),map)
   const days=[...root.querySelectorAll('.promotion-cart-day')]
   assert.deepEqual(days.map(d=>d.querySelector('time').dateTime),Array.from({length:14},(_,i)=>day(-2-i)))
   assert.equal(days[12].querySelector('.promotion-chart-value').textContent,'0')
   assert.equal(days[11].querySelector('.promotion-chart-value').textContent,'—')
   assert.equal(days[6].querySelector('.cart-column').style.getPropertyValue('--cart-share'),'100%')
   assert.equal(days[0].querySelector('.cart-column').style.getPropertyValue('--cart-share'),'50%')
   assert.equal(root.querySelector('strong').textContent.replace(/\s/g,''),'12025')
   assert.match(root.textContent,/4 из 14 дн/)
   root.innerHTML=a.w.promotionCart(day(),new Map())
   assert.equal(root.querySelectorAll('.missing').length,14)
   assert.equal(root.querySelector('strong').textContent,'—')
 }finally{a.w.close()}
})

test('Сервер Mac · старая версия, задержка источника и автономная копия',async()=>{
  const {markLiveWidgets}=await import('../web/live-widgets.js')
  const now=Date.parse('2026-12-28T00:05:00+03:00')
  const data={wb:{day:'2026-12-28',stamp:now}}
  const part={at:now-600000,from:'2026-12-26',to:'2026-12-27'}
  const parts={wbOrders:part,wbStatuses:part,wbReportOrders:part}
  markLiveWidgets(data,keys,{at:now,offline:true,parts},now)
  assert.deepEqual(data.server,{at:now,wb:0,ozon:0,offline:true})
  assert.equal(data.wb.live,undefined)
  assert.deepEqual(Object.keys(data.server),['at','wb','ozon','offline'])
})
test('Сервер Mac · 30 дней, незавершённые дни, отдельные проверки и допустимые поля',async()=>{
  const {serverSummary}=await import('../web/live-widgets.js')
  const now=Date.parse('2026-12-31T12:00:00+03:00')
  const recovery={from:'2026-12-01',to:'2026-12-30',total:30,done:28,complete:true,truncated:true}
  const server={at:now-5000,wb:now-10000,ozon:0,recovery,extra:'demo'}
  const summary=()=>serverSummary({at:now,server},now)
  assert.deepEqual(summary(),{at:server.at,wb:server.wb,ozon:0,offline:false,recovery:{...recovery,complete:false}})
  recovery.done=30
  assert.deepEqual(summary().recovery,recovery)
  recovery.done=31
  assert.equal(summary().recovery,undefined)
  recovery.done=1
  recovery.to='2026-12-31'
  assert.equal(summary().recovery,undefined)
  recovery.to='2026-02-30'
  assert.equal(summary().recovery,undefined)
  server.wb=now+600000
  assert.equal(summary().wb,0)
})

function funnelFixture(reply){
 const a=open(base(),reply)
 const {w}=a
 let pos=705
 Object.defineProperty(w,'scrollY',{get:()=>pos})
 w.scrollTo=options=>{pos=options?.top??0}
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.()}
 w.mobile.show(1,'funnel')
 return {...a,d:w.document,root:w.document.querySelector('[data-funnel-results]')}
}
test('Воронка WB · товары, группы, фото, копирование, окно и возврат без повторной загрузки',async()=>{
 const {w,d,root,errors,requests}=funnelFixture((url,body)=>{
  if(url.pathname.endsWith('/sales-funnel/products'))return {data:{products:Array.from({length:42},(_,i)=>({
   product:{nmId:i+10,vendorCode:'test-'+i,title:i<2?'Группа':'Название '+i,subjectName:'Категория'},
   statistic:{selected:{cartCount:3,orderCount:i}}
  }))}}
  return funnelReply(url,body)
 })
 try{
  for(let i=0;i<60&&!root.querySelector('.funnel-list');i++)await new Promise(r=>setTimeout(r,10))
  assert.equal(root.querySelectorAll('.funnel-list').length,1)
  assert.equal(root.querySelectorAll('.funnel-group').length,2)
  assert.equal(root.querySelectorAll('.funnel-group[open]').length,0)
  assert.equal(root.querySelectorAll('.funnel-list [data-copy-sku]').length,40)
  assert.equal(root.querySelectorAll('.funnel-list .table-product-image').length,40)
  const group=root.querySelector('.funnel-group')
  group.open=true
  const button=group.querySelector('[data-funnel-open]')
  const count=requests.length
  w.scrollTo({top:385})
  button.click()
  const dialog=d.querySelector('dialog.funnel-detail')
  assert.match(dialog.textContent,/test-0/)
  assert.match(dialog.textContent,/Добавили в корзину3/)
  dialog.querySelector('[data-funnel-back]').click()
  assert.equal(d.activeElement,button)
  assert.equal(w.scrollY,385)
  assert.equal(root.querySelectorAll('.funnel-group[open]').length,1)
  assert.equal(requests.length,count)
  root.querySelector('[data-wb-funnel-page="1"]').click()
  await new Promise(r=>setTimeout(r,5))
  assert.equal(root.querySelectorAll('.funnel-list [data-funnel-open]').length,2)
  assert.match(root.querySelector('.funnel-list').textContent,/test-41/)
  assert.deepEqual(errors,[])
 }finally{w.close()}
})

test('Воронка по дням · итоги, нули, пропуски, показатели, сворачивание и позиция',async()=>{
 const {w,d,root,errors}=funnelFixture(funnelReply)
 try{
  await new Promise(r=>setTimeout(r,80))
  root.hidden=false
  const rows=Array.from({length:15},(_,i)=>'<tr><th scope="row">'+String(i+1).padStart(2,'0')+'.11.2026</th><td>'+i+'</td><td>—</td></tr>').join('')
  root.innerHTML='<div class="analytics-cluster-results"><table class="daily-funnel-table"><thead><tr><th>Дата</th><th>Открыли карточку</th><th>Заказали, шт.</th></tr></thead><tbody>'+rows+'</tbody><tfoot><tr><th>Итого по загруженным дням</th><td>105</td><td>—</td></tr></tfoot></table></div>'
  await new Promise(r=>setTimeout(r,5))
  const groups=root.querySelectorAll('.funnel-group')
  assert.equal(groups.length,4)
  assert.equal(root.querySelectorAll('[open]').length,0)
  root.querySelector('[data-funnel-expand]').click()
  assert.equal(root.querySelectorAll('[open]').length,4)
  const button=groups[1].querySelector('button')
  assert.match(button.textContent,/15.11.2026/)
  button.click()
  assert.match(d.querySelector('.funnel-detail').textContent,/Открыли карточку14Заказали, шт.—/)
  d.querySelector('.funnel-detail').close()
  assert.equal(d.activeElement,button)
  w.scrollTo({top:987})
  groups[0].querySelector('button').click()
  const dialog=d.querySelector('.funnel-detail')
  assert.equal(dialog.querySelectorAll('.report-value').length,16)
  assert.equal(dialog.querySelector('.report-value:last-child b').textContent,'0')
  w.scrollTo({top:5})
  dialog.querySelector('[data-funnel-back]').click()
  assert.equal(w.scrollY,987)
  assert.equal(root.querySelectorAll('[open]').length,4)
  root.querySelector('[data-funnel-collapse]').click()
  assert.equal(root.querySelectorAll('[open]').length,0)
  assert.deepEqual(errors,[])
 }finally{w.close()}
})

test('Воронка · каталог не сбрасывает позицию, обновление блокирует открытие прежних значений',async()=>{
 const {w,d,root,errors}=funnelFixture(funnelReply)
 try{
   for(let i=0;i<80&&!root.querySelector('.funnel-list');i++)await new Promise(r=>setTimeout(r,10))
   root.querySelector('[data-funnel-expand]').click()
   const b=root.querySelector('[data-funnel-open]')
   w.scrollTo({top:516})
   b.click()
   await w.mobile.catalogue()
   d.querySelector('[data-funnel-back]').click()
   await new Promise(r=>setTimeout(r,1100))
   assert.ok(b.isConnected)
   assert.equal(d.activeElement,b)
   assert.equal(w.scrollY,516)
   assert.ok(root.querySelector('.funnel-group[open]'))
   d.querySelector('.funnel-controls button[type=submit]').click()
   b.click()
   assert.equal(d.querySelector('dialog.funnel-detail'),null)
   await new Promise(r=>setTimeout(r,70))
   w.mobile.show(1,'accruals')
   assert.equal(d.querySelector('dialog.funnel-detail'),null)
   assert.deepEqual(errors,[])
 }finally{w.close()}
})

test('Сервер Mac · восстановление после утраты базы до 60 дней, включая границу года',async()=>{
  const {serverSummary}=await import('../web/live-widgets.js')
  const now=Date.parse('2027-01-30T00:02:00+03:00')
  const recovery={from:'2026-12-01',to:'2027-01-29',total:60,done:42,complete:false,truncated:true}
  const summary=()=>serverSummary({at:now,offline:true,server:{at:now,wb:now,ozon:0,recovery}},now)
  assert.deepEqual(summary().recovery,recovery)
  assert.equal(summary().offline,true)
  recovery.done=60
  recovery.complete=true
  recovery.truncated=false
  assert.deepEqual(summary().recovery,recovery)
  recovery.from='2026-11-30'
  assert.equal(summary().recovery,undefined)
  recovery.total=61
  assert.equal(summary().recovery,undefined)
  recovery.from='2026-12-30'
  recovery.total=recovery.done=31
  assert.deepEqual(summary().recovery,recovery)
})

test('Android · воронка Ozon из двух месяцев, пропуски и ошибки без запросов к продавцу',async()=>{
 const source=script.replace(/\}\)\(\);\s*$/,'window.testFunnel={analyticsRead,loadOzonFunnel,dailyReportMarkup};})();')
 const a=open(base(),undefined,{},source)
 try{
  const {analyticsRead,loadOzonFunnel,dailyReportMarkup}=a.w.testFunnel
  const getCalls=[]
  const report=(count,revenue)=>({metrics:['revenue','ordered_units'],rows:[{sku:'101',values:[revenue,count]}]})
  const archive={
   'analytics-ozon-2026-12':{'2026-12-30':report(2,450)},
   'analytics-ozon-2027-01':{'2027-01-02':report(0,0),'2027-01-03':report(1,270)}
  }
  const get=async name=>{getCalls.push(name);return archive[name]??null}
  const filters={from:'2026-12-30',to:'2027-01-03'}
  const read=(body,fetch=get)=>analyticsRead({kind:'market',market:'ozon',op:'salesFunnel',body},fetch)
  const call=async(op,body)=>op==='sellerInfo'?{}:read(body)
  const data=await loadOzonFunnel(filters,call)
  assert.deepEqual(getCalls,Object.keys(archive))
  assert.deepEqual([...data.missingDates],['2026-12-31','2027-01-01'])
  assert.deepEqual(Array.from(data.days,d=>d.totals&&d.totals.ordered),[2,null,null,0,1])
  assert.equal(data.totals.ordered,3)
  assert.equal(data.totals.orderSum,720)
  const html=dailyReportMarkup(data,filters,'ozon')
  assert.match(html,/Нет данных за 31.12.2026, 01.01.2027/)
  assert.match(html,/Итого по загруженным дням/)
  const body={date_from:filters.from,date_to:filters.to,dimension:['day'],metrics:['ordered_units','revenue']}
  await assert.rejects(read({...body,metrics:['hits_tocart']}),/ещё не подготовил/)
  await assert.rejects(read(body,async()=>null),/пока нет воронки Ozon/)
  await assert.rejects(read(body,async()=>{throw Error('Ошибка Firebase')}),/Ошибка Firebase/)
  await assert.rejects(read({...body,metrics:[...body.metrics,'hits_tocart']}),e=>e.status===403)
  delete archive['analytics-ozon-2026-12']
  assert.deepEqual([...(await read(body)).result.missingDates],['2026-12-30','2026-12-31','2027-01-01'])
  archive['analytics-ozon-2027-01']['2027-01-01']={}
  await assert.rejects(read(body),/Повреждены/)
  assert.deepEqual(a.requests,[])
 }finally{a.w.close()}
})

test('Ручные выкупы · один свежий GET при занятой аналитике, без поиска возвратов в архиве',async()=>{
 const {bridge,db,response,id,at}=liveFixture({},parts=>{
   parts.ozonDays.rows[0].buyouts=[{sku:'333',quantity:2,paid:13500}]
 })
 const old={date:day(-24),updatedAt:new Date(at).toISOString(),buyouts:[],refunds:[{sku:'333',quantity:1,paid:13500}]}
 db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[old]}]}
 const a=open(db,url=>url.pathname.endsWith(id)?response:null,bridge)
 try{
   const finished=[]
   a.w.Android.finished=(start,delay,token)=>finished.push(token)
   const busy=a.w.document.createElement('button')
   busy.id='analytics-refresh';busy.disabled=true
   a.w.document.body.prepend(busy)
   const tap=token=>a.w.mobile.sync(true,false,'buyouts',true,token)
   await Promise.all([tap('manual-buyouts-1'),tap('manual-buyouts-2')])
   assert.equal(a.requests.length,1)
   assert.equal(a.data.buyouts.today,3)
   assert.equal(a.data.buyouts.stamp,at)
   assert.ok(a.db.ozonAnalytics.accounts[0].days.some(d=>d.date===old.date&&d.refunds.length))
   assert.match(a.data.buyouts.reason,/Архив/)
   await tap('manual-buyouts-3')
   assert.deepEqual(finished.sort(),['manual-buyouts-1','manual-buyouts-2','manual-buyouts-3'])
   assert.deepEqual(a.requests,Array(2).fill('https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/'+id))
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Ручные выкупы · сбой сети, записи и смена кабинета сохраняют последний снимок',async()=>{
 for(const mode of ['offline','storage','account']){
   const {bridge,db,response}=liveFixture()
   const a=open(db,()=>{
     if(mode==='account')a.w.Android.liveKey=()=>''
     return mode==='offline'?null:response
   },bridge)
   try{
     let done,saves=0
     a.w.Android.finished=(start,delay,token)=>done=token
     a.w.Android.save=()=>{saves++;return false}
     const old=a.data
     await a.w.mobile.sync(true,false,'buyouts',true)
     assert.equal(done,'manual-buyouts')
     assert.equal(saves,mode==='storage'?1:0)
     assert.equal(a.data.buyouts.today,old.buyouts.today)
     if(mode==='account')assert.equal(a.data,old)
     else assert.equal(a.data.buyouts.failed,true)
     assert.equal(a.requests.length,1)
     assert.deepEqual(a.errors,[])
   }finally{a.w.close()}
 }
})

test('FBW · заказы и выкупы из одной сводки с разницей 18 с после виджета',async()=>{
 const {bridge,db,response,at}=liveFixture({},(parts,t)=>{
   parts.wbReportSales.at=t-18000
   parts.wbOrders.at=parts.wbStatuses.at=t-9000
   parts['ozon-fbo'].at=t-70000
 })
 const a=open(db,()=>response,bridge)
 try{
  await a.w.mobile.sync(true,false,'sales')
  const fbw=()=>a.db.orderSnapshots.find(s=>s.source==='wb-fbw')
  assert.equal(Date.parse(fbw().updatedAt),at)
  await a.w.document.querySelector('#orders-refresh').onclick()
  const status=a.w.document.querySelector('#orders-progress')
  assert.doesNotMatch(status.textContent,/более свеж|более новые/)
  assert.equal(status.dataset.feed,'ready',status.textContent)
  const time=t=>new Date(t+10800000).toISOString().slice(11,16)
  for(const [label,t] of [['WB FBS',at-9000],['FBW',at],['Выкупы',at-18000],['Ozon FBS',at],['FBO',at-70000]])
   assert.ok(status.textContent.includes(label+' '+time(t))||status.textContent.includes(label+' '+new Date(t+10800000).toISOString().slice(8,10)+'.'+new Date(t+10800000).toISOString().slice(5,7)+' '+time(t)),status.textContent)
  assert.equal(Date.parse(fbw().updatedAt),at)
  assert.equal(fbw().sourceTimes.wbReportSales,at-18000)
  assert.equal(a.requests.length,2)
  assert.ok(a.requests.every(url=>url.includes('firestore.googleapis.com')))
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('FBW · сравнение только одноимённых отчётов, старые версии, отсутствие отката',async()=>{
 const {orderTimes}=await import('../web/order-times.js')
 const stored={updatedAt:new Date(100000).toISOString()}
 const clock=(orders,sales)=>orderTimes('wb-fbw',stored,{times:{wbReportOrders:orders,...sales&&{wbReportSales:sales}}})
 assert.equal(clock(100000,82000).older,false)
 assert.equal(clock(99000,120000).older,true)
 stored.sourceTimes=clock(100000,82000).sourceTimes
 assert.equal(clock(110000,81000).older,true)
 assert.equal(clock(110000,83000).older,false)
 assert.equal(clock(110000).sourceTimes.wbReportSales,82000)
 assert.equal(orderTimes('wb-fbs',stored,{times:{'wb-fbs':99000}}).older,true)
})
require('./fbs-archive.cjs')({test,assert,day,row,base,open,liveFixture,preparedFixture})
test('FBS · исторический статус старее локального, свежесть текущего дня не меняется',async()=>{
 for(const partial of [false,true]){
 const {bridge,at}=liveFixture()
 const db=base(),old=day(-12),fbs=db.orderSnapshots[0]
 fbs.updatedAt=new Date(at-60000).toISOString()
 fbs.sourceTimes={wbOrders:at-60000,wbStatuses:at-60000}
 fbs.rows=[{...row('wb-fbs',125,-12),id:'wb-fbs:125',status:'Выкуплен',rawStatus:'complete / sold',wbStatusAt:at+500}]
 const entry={order:{id:125,createdAt:old+'T00:00:00+03:00',currencyCode:643},state:{id:125,wbStatus:'waiting',supplierStatus:'complete'}}
 if(partial){
  fbs.rows[0].wbStatusAt=at-500
  delete entry.state.wbStatus
 }
 const reply=preparedFixture(bridge,{['orders-wbOrders-'+old.slice(0,7)]:{from:old,to:old,rows:[entry]}},at)
 db.history={kind:'sales',id:'fixture',order:'asc',done:0,total:1,paused:false,from:old,to:old,parts:[{source:'wb-fbs',from:old,to:old,days:1}]}
 const a=open(db,reply,bridge)
 try{
  await a.w.mobile.historyStep('fixture')
  const s=a.db.orderSnapshots.find(o=>o.source==='wb-fbs')
  assert.equal(s.rows[0].rawStatus,'complete / sold')
  assert.equal(s.rows[0].wbStatusAt,partial?at-500:at+500)
  assert.equal(Date.parse(s.updatedAt),at-60000)
  assert.equal(s.sourceTimes.wbStatuses,at-60000)
  assert.equal(a.requests.length,1)
  assert.equal(a.db.history.done,1)
 }finally{a.w.close()}
 }
})
for(const staleTail of [false,true])test('FBW · смешанный архив и '+(staleTail?'устаревшая сводка':'задержка записи на миллисекунду'),async()=>{
 const {bridge,response,id,at}=liveFixture({},(parts,t)=>{parts.wbReportSales.at=t-18000;parts['wb-fbw']={rows:[],from:day(-6),to:day(),at:staleTail?t-300000:t+1}})
 const db=base(),old=day(-12),to=day(),fbs=db.orderSnapshots[1]
 fbs.updatedAt=new Date(at-60000).toISOString();fbs.wbSellerPricesRefreshed=true
 const doc={from:old,to,rows:[]},entries={'orders-index':{today:to}}
 for(const date of [old,day(-7)])for(const feed of ['wbReportOrders','wbReportSales'])entries['orders-'+feed+'-'+date.slice(0,7)]=doc
 const reply=preparedFixture(bridge,entries,at)
 db.history={kind:'sales',id:'fixture',order:'asc',done:0,total:13,paused:false,from:old,to,parts:[{source:'wb-fbw',from:old,to,days:13}]}
 if(staleTail)fbs.from=to
 const a=open(db,(url,b,m)=>url.pathname.endsWith(id)?response:reply(url,b,m),bridge)
 try{

 await a.w.mobile.historyStep('fixture')
 if(staleTail){
   assert.equal(a.db.history.done,0)
   assert.equal(a.db.history.parts.length,1)
   assert.match(a.db.history.note,/готовится/)
   return
 }
 assert.equal(a.db.history.done,13)
 assert.equal(a.db.orderSnapshots.find(s=>s.source==='wb-fbw').sourceTimes.wbReportOrders,at)
 a.w.document.querySelector('#orders-source').value='wb-fbw'
 await a.w.document.querySelector('#orders-refresh').onclick()
 assert.doesNotMatch(a.w.document.querySelector('#orders-progress').textContent,/более новые/)
 }finally{a.w.close()}
})

test('Заказы · схема, количество и цена сверху, API и дата в открытом заказе',()=>{
 const db=base()
 db.orderSnapshots.forEach((s,i)=>s.rows.push({...row(s.source,i+1),quantity:2,
  rawStatus:i===3?'':'ok <code>',price:i===3?null:159.5,
  shipmentAt:i===1?day()+'T13:00:00+03:00':i===2?'0001-01-01T00:00:00Z':i===0?'invalid':null,eventAt:i===2?day()+'T12:00:00+03:00':null}))
 const a=open(db,undefined,{markNotice:()=>true,savedOrder:()=>null}),w=a.w,d=w.document
 try{
  w.mobile.show(0,'orders')
  const rows=d.querySelectorAll('#orders-table .stock-item-row')
  assert.equal(rows.length,4)
  for(const card of rows){
   const top=card.querySelector('.stock-product-cell').firstElementChild
   assert.ok(top.matches('.order-topline'))
   assert.ok(top.querySelector('.order-scheme'))
   assert.match(top.textContent,/2 шт\./)
   assert.equal(card.querySelectorAll('td.stock-number,td.order-event-cell').length,0)
   const id=Number(card.querySelector('.order-id-cell').textContent.trim())
   assert.equal(card.querySelector('.order-state,.order-state-label,.order-api-status,.order-detail-cell'),null)
   assert.equal(top.querySelector('b').textContent,id===4?'—':'159,5 ₽ / шт.')
   w.mobile.show(0,'order:'+card.querySelector('[data-open-order]').dataset.openOrder)
   const view=d.querySelector('.order-view')
   const state=view.querySelector('details.order-technical')
   if(id===4)assert.equal(state,null)
   else{
    assert.equal(state.open,false)
    state.querySelector('summary').click()
    assert.equal(state.open,true)
    assert.equal(state.querySelector('.order-api-status').textContent,'ok <code>')
    assert.equal(state.querySelector('code'),null)
   }
   if(id===1||id===4)assert.equal(view.querySelector('.order-event-cell'),null)
   else assert.ok(view.querySelector('.order-event-cell').textContent.includes(id===2?'Отгрузка':'Событие'))
   w.mobile.show(0,'orders')
  }
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали · возвраты и отмены по дням, фильтры, маркировка и возврат из заказов',()=>{
 const db=base()
 const add=(i,id,status,rawStatus,substatus='')=>db.orderSnapshots[i].rows.push({...row(db.orderSnapshots[i].source,id),status,rawStatus,substatus})
 for(let i=100;i<154;i++)add(0,i,'Заказан · ожидает сборки','new / waiting')
 add(0,1,'Отменён покупателем','declined_by_client')
 add(1,2,'Возврат','saleID=R2')
 add(2,3,'Отменён','cancelled / posting_returned_to_warehouse','Возвращён на склад')
 add(3,4,'Не принят','')
 add(2,5,'Отменён','cancelled')
 add(2,6,'Доставлен','delivered')
 const a=open(db),w=a.w,d=w.document
 try{
  w.mobile.show(0,'orders')
  const ids=()=>Array.from(d.querySelectorAll('#orders-table [data-open-order]'),b=>b.dataset.openOrder).sort()
  assert.equal(d.querySelector('[data-order-view],.order-views,#orders-table .order-outcome'),null)
  assert.equal(ids().length,50)
  d.querySelector('#orders-attention').click()
  assert.equal(d.querySelector('#orders-attention').getAttribute('aria-pressed'),'true')
  w.mobile.show(3)
  const area=d.querySelector('#ledger-workspace'),find=s=>area.querySelector(s)
  const tabs=area.querySelectorAll('.day-switch button')
  assert.deepEqual(Array.from(tabs,b=>b.textContent),['Заказы','Выкупы','Возвраты и отмены'])
  tabs[2].click()
  const labels=()=>Array.from(area.querySelectorAll('.day-card .sale-outcome'),b=>b.textContent).sort()
  assert.deepEqual(labels(),['Возврат','Возврат','Отмена','Отмена','Отмена'])
  assert.deepEqual(Array.from(area.querySelectorAll('.day-market'),h=>h.dataset.market),['wb','ozon'])
  assert.equal(area.querySelectorAll('.day-card').length,5)
  const market=find('select'),input=find('[type=search]')
  market.value='ozon';market.dispatchEvent(new w.Event('change'))
  assert.deepEqual(labels(),['Возврат','Отмена','Отмена'])
  input.value='3';input.dispatchEvent(new w.Event('input'))
  assert.deepEqual(labels(),['Возврат'])
  assert.match(find('.day-list').textContent,/Возвращён на склад/)
  find('.day-step button').click()
  assert.deepEqual(labels(),[])
  w.mobile.show(0,'orders')
  assert.equal(d.querySelector('#orders-attention').getAttribute('aria-pressed'),'true')
  w.mobile.show(3)
  assert.equal(tabs[2].getAttribute('aria-pressed'),'true')
  assert.equal(market.value,'ozon')
  assert.equal(input.value,'3')
  assert.equal(find('[type=date]').value,day(-1))
  find('.day-step button:last-child').click()
  assert.deepEqual(labels(),['Возврат'])
  tabs[1].click()
  assert.deepEqual(labels(),[])
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Продвижение · при нажатии сохраняет карточки до ответа, позволяет остановить до чтения Firebase',async()=>{
 const {db,bridge}=liveFixture()
 db.ozonPromotion={products:[{id:'article:article',notes:[],rows:[],performance:{
  client:'123',from:day(),to:day(),campaigns:[],rows:[{day:day(),campaignId:'45',views:77,clicks:5}]
 }}]}
 const a=open(db,undefined,bridge)
 const {w}=a,d=w.document
 try{
  w.mobile.show(1,'promotion')
  const load=d.querySelector('[data-load-performance]'),status=d.querySelector('[data-promotion-status]')
  const card=d.querySelector('[data-key="summary-'+day()+'"]')
  assert.match(card.textContent,/77/)
  assert.equal(d.querySelectorAll('[data-promotion-table]').length,1)
  let draws=0
  const render=w.promotionCards
  w.promotionCards=(...args)=>{draws++;render(...args)}
  const pending=load.onclick()
  load.click()
  assert.equal(draws,0)
  assert.equal(card.isConnected,true)
  assert.equal(load.disabled,true)
  assert.equal(status.hidden,false)
  assert.equal(status.dataset.state,'loading')
  assert.match(status.textContent,/Firebase/)
  assert.equal(d.querySelector('[data-performance-wait]').hidden,false)
  d.querySelector('[data-stop-performance]').click()
  await pending
  assert.equal(load.disabled,false)
  assert.equal(a.requests.length,0)
  assert.match(d.querySelector('[data-key="summary-'+day()+'"]').textContent,/77/)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Продвижение · вход, переключение и возврат без сети, ручной тайм-аут Firebase и повтор',async()=>{
 const {db,bridge}=liveFixture()
 const account='demo',list=[{id:'45',title:'Пример',advObjectType:'SKU',paymentType:'CPC'}]
 const records={'analytics-index':{account,campaigns:list},
  ['analytics-ads-'+day().slice(0,7)]:{[day()]:{account,byCampaign:{45:[{campaignId:'45',sku:'333',clicks:19,views:70}]}}}}
 const a=open(db,preparedFixture(bridge,records),bridge)
 const {w}=a,d=w.document,wait=ms=>new Promise(r=>setTimeout(r,ms))
 const native=w.Android.request,requests=[]
 w.Android.request=(id,url,method)=>requests.push([id,url,method])
 class FastSignal extends AbortSignal{
   static timeout(ms){return AbortSignal.timeout(ms===25000?65:ms)}
 }
 w.AbortSignal=FastSignal
 try{
  w.mobile.show(1,'promotion')
  await wait(60)
  const last=d.querySelector('[data-refresh-performance-last]'),button=d.querySelector('[data-load-performance]')
  const status=d.querySelector('[data-promotion-status]')
  assert.equal(button.disabled,false)
  assert.equal(requests.length,0)
  d.querySelector('[data-promotion-tab=queries]').click()
  await wait(25)
  w.mobile.show(0,'orders')
  w.mobile.show(1,'promotion',true)
  await wait(25)
  assert.equal(requests.length,0)
  await last.onclick()
  assert.ok(requests.length>0&&requests.every(([,url,m])=>m==='GET'&&new URL(url).hostname==='firestore.googleapis.com'))
  assert.match(status.textContent,/Firebase не ответил вовремя/)
  assert.doesNotMatch(status.textContent,/signal|timeout|aborted/i)
  assert.equal(button.disabled,false)
  assert.equal(d.querySelector('[data-performance-wait]').hidden,true)
  w.Android.request=native
  w.AbortSignal=AbortSignal
  await last.onclick()
  assert.equal(button.disabled,false)
  assert.ok(d.querySelector('[data-key="summary-'+day()+'"]'),status.textContent)
  const before=a.requests.length
  w.mobile.show(0,'orders')
  w.mobile.show(1,'promotion')
  await wait(60)
  assert.equal(a.requests.length,before)
  assert.ok(d.querySelector('[data-key="summary-'+day()+'"]'))
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Направление · WB и Ozon из Firebase, список, карточка, заказы и выкупы по дням',async()=>{
 const {db,bridge,response}=liveFixture({},parts=>{
  Object.assign(parts.wbOrders.rows[0],{regionName:'Тестовый край',rid:'demo-rid'})
  parts.wbReportSales.rows[0].regionName='Тестовая область'
  Object.assign(parts['ozon-fbs'].rows[0],{destination:'Тестовый кластер',ozonSku:'333'})
  parts.ozonDays.rows[0].buyouts=[{posting:'1',article:'article',sku:'333',quantity:1,paid:30000}]
 })
 const a=open(db,()=>response,{...bridge,markNotice:()=>true,savedOrder:()=>null})
 const {w}=a,d=w.document
 try{
  await w.mobile.sync(true,false,'sales')
  await w.mobile.sync(true,false,'buyouts')
  w.mobile.show(0,'orders')
  const labels=selector=>Array.from(d.querySelectorAll(selector+' .order-destination'),e=>e.textContent).sort()
  const expected=['Кластер · Тестовый кластер','Регион · Тестовый край']
  assert.ok(labels('#orders-table').includes(expected[1]))
  w.mobile.show(0,'order:ozon-fbs:1')
  assert.deepEqual(labels('.order-view'),[expected[0]])
  w.mobile.show(3)
  assert.deepEqual(labels('.day-card'),expected)
  d.querySelector('.day-switch button:nth-child(2)').click()
  assert.deepEqual(labels('.day-card'),[expected[0],'Регион · Тестовая область'])
  assert.ok(a.requests.every(url=>new URL(url).hostname==='firestore.googleapis.com'))
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Направление · точное совпадение, отсутствие данных, смена RID и разные схемы',async()=>{
 const {linkedOrder,carryPlace,locationLabel}=await import('../web/destination.js')
 const wb={...row('wb-fbs',1),wbRid:'rid',destination:'Тестовый край'}
 const oz={...row('ozon-fbo',1),ozonSku:'77',destination:'Север'}
 const order=(m,posting,sku,rows=[wb,oz])=>linkedOrder(rows,m,{posting,sku},'article')
 assert.equal(order('wb','rid'),wb)
 assert.equal(order('wb','1'),undefined)
 assert.equal(order('ozon','1','77'),oz)
 assert.equal(order('ozon','1','78'),undefined)
 assert.equal(order('ozon','1','77',[oz,{...oz,source:'ozon-fbs'}]),undefined)
 assert.equal(order('ozon','','77'),undefined)
 assert.equal(carryPlace({...wb,destination:''},wb,{}).destination,wb.destination)
 assert.ok(!carryPlace({...wb,destination:'',wbRid:'another'},wb,{}).destination)
 for(const destination of ['','—','<script>','ул. Тестовая, д. 2','нет данных',null,{}])assert.equal(locationLabel({...oz,destination}),'')
})

test('Направление · продажа WB не меняет регион заказа и не подставляет чужой регион',async()=>{
 const {db,bridge,response}=liveFixture({},parts=>{
  const record={date:day()+'T08:00:00',warehouseType:'Склад WB',finishedPrice:250,supplierArticle:'article'}
  parts.wbReportOrders.rows=['one','two','three','four'].map(srid=>({...record,srid,regionName:srid==='one'?'Север':''}))
  parts.wbReportSales.rows=['one','two','three','four','four'].map((srid,i)=>({...record,srid,saleID:'S'+i,
   regionName:i===4?'Запад':'Юг',supplierArticle:srid==='two'?'another':'article'}))
 })
 const a=open(db,()=>response,bridge),d=a.w.document
 try{
  a.w.mobile.show(0,'orders')
  d.querySelector('#orders-source').value='wb-fbw'
  d.querySelector('#orders-from').value=day()
  await d.querySelector('#orders-refresh').onclick()
  const labels=Array.from(d.querySelectorAll('#orders-table .order-destination'),el=>el.textContent)
  assert.deepEqual(labels.sort(),['Регион · Север','Регион · Юг'])
  assert.equal(d.querySelector('[data-open-order="wb-fbw:two"]').closest('tr').querySelector('.order-destination'),null)
  assert.equal(d.querySelector('[data-open-order="wb-fbw:four"]').closest('tr').querySelector('.order-destination'),null)
  assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})

test('Направление · ручная загрузка заказа и выкупа из архива без общей истории',async()=>{
 const {db,bridge}=liveFixture(),date=day(-12),month=date.slice(0,7),stamp=date+'T08:00:00+03:00'
 const posting={posting_number:'test-p',created_at:stamp,status:'delivered',products:[{sku:181,offer_id:'demo',quantity:1,price:'100'}],financial_data:{cluster_to:'Тест север'}}
 const entries={'orders-index':{today:day()},['orders-ozonFbo-'+month]:{from:date,to:date,rows:[posting]},['orders-ozonFbs-'+month]:{from:date,to:date,rows:[]},'orders-accrualTypes':{accrual_types:[]}}
 const money={currency:'RUB',amount:'100'},zero={currency:'RUB',amount:'0'}
 const product={offer_id:'demo',sku:181,quantity:1,commission:{sale_price:money,sale_amount:zero,commission:zero}}
 entries['orders-accrualDay-'+month]={days:{[date]:{at:Date.now(),rows:[{date,accrual_id:'buy',total_amount:money,posting:{posting_number:'test-p',products:[product]}}]}}}
 const a=open(db,preparedFixture(bridge,entries),bridge),w=a.w,d=w.document
 try{
  w.mobile.show(3)
  d.querySelector('.day-ledger input[type=date]').value=date
  d.querySelector('.day-ledger select').value='ozon'
  const load=d.querySelector('.day-load')
  await load.onclick()
  assert.equal(d.querySelector('.day-card .order-destination')?.textContent,'Кластер · Тест север')
  d.querySelector('.day-switch button:nth-child(2)').click()
  await load.onclick()
  assert.equal(d.querySelector('.day-card .order-destination')?.textContent,'Кластер · Тест север')
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Направление · WB FBS регион из той же сводки над товаром, явный пропуск у Ozon',async()=>{
 const {db,bridge,response}=liveFixture({},parts=>{
  parts.wbOrders.rows[0].rid='demo-rid'
  parts.wbReportOrders.rows.push({srid:'demo-rid',supplierArticle:'demo',regionName:'Тестовый край',
   date:day()+'T00:00:00',warehouseType:'Склад продавца'})
 })
 const a=open(db,()=>response,{...bridge,markNotice:()=>true,savedOrder:()=>null})
 const {w}=a,d=w.document
 try{
  await w.mobile.sync(true,false,'sales')
  w.mobile.show(0,'orders')
  const wb=d.querySelector('#orders-table [data-market="wb"] .order-topline + .order-destination')
  assert.equal(wb?.textContent,'Регион · Тестовый край')
  assert.ok(wb.nextElementSibling.matches('.table-product-with-photo'))
  assert.equal(d.querySelector('#orders-table [data-market="ozon"] .order-topline + .order-destination-missing')?.textContent,'Кластер · нет данных')
  assert.ok(a.requests.every(url=>new URL(url).hostname==='firestore.googleapis.com'))
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Направление · в другом кабинете, при конфликте, без RID и при чужом товаре регион не переносится',async()=>{
 const {fillRegions}=await import('../web/destination.js')
 const r={srid:'abc',supplierArticle:'demo',regionName:'Тестовая область'}
 const get=rows=>fillRegions([{rid:'abc',article:'demo'}],{wbReportOrders:{rows}})[0].regionName
 assert.equal(get([r]),r.regionName)
 for(const rows of [[],[r,{...r,regionName:'Другой край'}],[{...r,srid:''}],[{...r,supplierArticle:'other'}],[{...r,regionName:'ул. Тестовая'}]])assert.equal(get(rows),undefined)
})

test('Выкупы после пуша · во время загрузки общий GET, после завершения новый GET',async()=>{
 const {bridge,db,response,at}=liveFixture({},parts=>{
   parts.ozonDays.rows[0].buyouts=[{sku:'333',quantity:2,paid:13500}]
 })
 const a=open(db,()=>response,bridge)
 try{
   const done=[],w=a.w
   w.Android.finished=(start,delay,token)=>done.push(token)
   const tap=token=>w.mobile.sync(true,false,'buyouts',true,token)
   await Promise.all([w.mobile.sync(true,false,'live'),tap('manual-buyouts-a')])
   assert.equal(a.requests.length,1)
   await tap('manual-buyouts-b')
   assert.equal(a.requests.length,2)
   assert.equal(a.data.buyouts.today,3)
   assert.equal(a.data.buyouts.stamp,at)
   assert.deepEqual(done.sort(),['live','manual-buyouts-a','manual-buyouts-b'])
   await w.mobile.sync(true,false,'live')
   assert.equal(a.requests.length,3)
   w.mobile.invalidateLive()
   await tap('manual-buyouts-c')
   assert.equal(a.requests.length,4)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Выкупы после пуша · сбой не кешируется как успешное обновление',async()=>{
 const {bridge,db,response}=liveFixture()
 let online=false
 const a=open(db,()=>online?response:null,bridge)
 try{
   await a.w.mobile.sync(true,false,'live')
   online=true
   await a.w.mobile.sync(true,false,'buyouts',true,'manual-buyouts-r')
   assert.equal(a.data.buyouts.today,1)
   assert.equal(a.requests.length,2)
   assert.deepEqual(a.errors,[])
 }finally{a.w.close()}
})
test('Выкупы после пуша · запоздалый ответ ручной загрузки не затирает успех и не держит индикатор',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  let release,n=0
  const done=[]
  w.Android.finished=(st,delay,token)=>done.push([token,delay])
  const first=new Promise(resolve=>{
    w.Android.request=(id,url,method)=>{
      assert.equal(method,'GET')
      const reply=()=>w.answer(id,{status:200,body:JSON.stringify(x.response)})
      if(++n===1){release=reply;resolve()}else setTimeout(reply,5)
    }
  })
  const tap=w.mobile.sync(true,false,'buyouts',true,'tap')
  await first
  await w.mobile.sync(true,false,'live')
  const stopped=done.some(([token])=>token==='tap')
  release()
  await tap
  await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(a.data.buyouts.today,1)
  assert.equal(a.data.buyouts.reason,'')
  assert.deepEqual(done.sort(),[['live',0],['tap',0]])
  assert.ok(stopped)
  assert.equal(n,2)
 }finally{w.close()}
})

test('Заказы по дням · ручное обновление при занятой форме сохраняет историю, только Firebase',async()=>{
 const x=liveFixture(),db=base()
 for(const s of db.orderSnapshots){
   s.updatedAt=new Date(x.at-60000).toISOString()
   s.rows=[row(s.source,'old',-33)]
 }
 const a=open(db,()=>x.response,x.bridge),w=a.w
 try{
  const done=[]
  w.Android.finished=(st,delay,token)=>done.push([token,delay])
  const button=w.document.querySelector('#orders-refresh')
  button.disabled=true
  await Promise.all(['sales','wb','ozon','today'].map(scope=>w.mobile.sync(true,false,scope,true,'manual-orders-'+scope)))
  assert.equal(button.disabled,true)
  assert.equal(a.requests.length,1)
  assert.match(a.requests[0],/^https:\/\/firestore\.googleapis\.com\/.+\/live\//)
  assert.equal(a.data.all.today,2)
  assert.equal(a.data.all.days,48)
  assert.equal(a.data.all.bars.length,14)
  assert.equal(a.data.all.stamp,x.at)
  assert.ok(a.db.orderSnapshots.every(s=>s.rows.some(r=>r.orderId==='old')))
  assert.deepEqual(done.sort(),['ozon','sales','today','wb'].map(scope=>['manual-orders-'+scope,0]))
  await w.mobile.sync(true,false,'sales',true,'manual-orders-again')
  assert.equal(a.requests.length,2)
  assert.equal(a.data.all.today,2)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('Заказы по дням · тап делит активный GET пуша, после завершения читает заново',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  const done=[]
  w.Android.finished=(st,delay,token)=>done.push([token,delay])
  const tap=token=>w.mobile.sync(true,false,'sales',true,token)
  await Promise.all([w.mobile.sync(true,false,'live'),tap('manual-orders-1')])
  assert.equal(a.requests.length,1)
  await tap('manual-orders-2')
  assert.equal(a.data.all.today,2)
  assert.equal(a.requests.length,2)
  assert.deepEqual(done.sort(),[['live',0],['manual-orders-1',0],['manual-orders-2',0]])
  await w.mobile.sync(true,false,'live')
  assert.equal(a.requests.length,3)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('Заказы по дням · более новый пуш завершает ручное обновление до ответа старого GET',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  let release,n=0
  const done=[]
  w.Android.finished=(st,delay,token)=>done.push([token,delay])
  const first=new Promise(resolve=>{
    w.Android.request=(id,url,method)=>{
      assert.equal(method,'GET')
      assert.match(url,/^https:\/\/firestore\.googleapis\.com\//)
      const reply=()=>w.answer(id,{status:200,body:JSON.stringify(x.response)})
      if(++n===1){release=reply;resolve()}else setTimeout(reply,5)
    }
  })
  const tap=w.mobile.sync(true,false,'sales',true,'manual-orders-old')
  await first
  await w.mobile.sync(true,false,'live')
  const stopped=done.some(([token])=>token==='manual-orders-old')
  release()
  await tap
  await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(a.data.all.today,2)
  assert.equal(a.data.all.stamp,x.at)
  assert.deepEqual(done.sort(),[['live',0],['manual-orders-old',0]])
  assert.ok(stopped)
  assert.equal(n,2)
 }finally{w.close()}
})
test('Заказы по дням · потеря связи сохраняет снимок, повтор читает только выбранную площадку',async()=>{
 const x=liveFixture()
 let online=true
 const a=open(x.db,()=>online?x.response:null,x.bridge),w=a.w
 try{
  const done=[]
  w.Android.finished=(st,delay,token)=>done.push([token,delay])
  const tap=token=>w.mobile.sync(true,false,'wb',true,token)
  await tap('a')
  assert.equal(a.data.wb.today,1)
  assert.equal(a.db.orderSnapshots.length,2)
  online=false
  await tap('b')
  assert.equal(a.data.wb.today,1)
  assert.equal(a.data.wb.failed,true)
  online=true
  await tap('c')
  assert.equal(a.data.wb.today,1)
  assert.ok(!a.data.wb.failed)
  assert.deepEqual(done,[['a',0],['b',65],['c',0]])
  assert.equal(a.requests.length,3)
  assert.ok(a.requests.every(url=>url.includes('firestore.googleapis.com')))
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('Заказы по дням · смена кабинета во время GET отменяет сохранение и снимает ожидание',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  const done=[]
  w.Android.finished=(st,delay,token)=>done.push(token)
  w.Android.request=(id,url,method)=>{
   assert.equal(method,'GET')
   w.Android.liveKey=()=>''.padEnd(64,'f')
   setTimeout(()=>w.answer(id,{status:200,body:JSON.stringify(x.response)}),5)
  }
  await w.mobile.sync(true,false,'sales',true,'manual-orders-account')
  assert.equal(a.db.orderSnapshots.length,0)
  assert.deepEqual(done,['manual-orders-account'])
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('Заказы по дням · просроченный запрос не снимает нативный таймаут как успех и не пишет данные',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  const done=[],timer=new AbortController()
  w.AbortSignal=class extends AbortSignal{
    static timeout(ms){return ms===17000?timer.signal:AbortSignal.timeout(ms)}
  }
  w.Android.finished=(st,delay,token)=>done.push(token)
  let release
  w.Android.request=id=>{
    release=()=>w.answer(id,{status:200,body:JSON.stringify(x.response)})
    timer.abort()
  }
  await w.mobile.sync(true,false,'sales',true,'manual-orders-timeout')
  assert.deepEqual(done,[])
  release()
  await new Promise(resolve=>setTimeout(resolve,35))
  assert.equal(a.db.orderSnapshots.length,0)
  assert.deepEqual(done,[])
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
test('Заказы по дням · ошибка нового пуша видна на момент завершения предыдущего нажатия',async()=>{
 const x=liveFixture(),a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  let release,error
  w.Android.finished=(st,delay,token)=>{if(token==='manual-orders-push')error=[delay,a.data.all.failed]}
  const first=new Promise(resolve=>{
    w.Android.request=id=>{
      if(!release){release=()=>w.answer(id,{status:200,body:JSON.stringify(x.response)});resolve()}
      else setTimeout(()=>w.answer(id,{failed:true}),1)
    }
  })
  const tap=w.mobile.sync(true,false,'sales',true,'manual-orders-push')
  await first
  await w.mobile.sync(true,false,'live')
  release()
  await tap
  assert.deepEqual(error,[65,true])
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали · WB и Ozon из одного снимка Firebase, поздний возврат без дублирования',async()=>{
 const {db,bridge,response}=liveFixture({},parts=>{
  const product={warehouseType:'Склад WB',finishedPrice:250,supplierArticle:'article',srid:'demo'}
  parts.wbReportOrders.rows=[{...product,date:day(-1)+'T12:00:00'}]
  parts.wbReportSales.rows=[{...product,date:day()+'T08:00:00',saleID:'R8'}]
  Object.assign(parts['ozon-fbs'].rows[0],{status:'Отменён',rawStatus:'cancelled',destination:'Север'})
 })
 const a=open(db,url=>url.hostname==='firestore.googleapis.com'?response:null,bridge)
 const {w}=a,d=w.document
 try{
  w.mobile.show(3)
  const find=s=>d.querySelector('#ledger-workspace '+s)
  find('.day-switch button:last-child').click()
  assert.equal(a.requests.length,0)
  const load=find('.day-load')
  await load.onclick()
  assert.equal(find('[data-outcome=cancel]')?.textContent,'Отмена')
  assert.equal(find('[data-outcome=return]')?.textContent,'Возврат')
  assert.equal(a.requests.length,1)
  find('.day-step button').click()
  await load.onclick()
  assert.equal(find('[data-outcome=return]')?.textContent,'Возврат')
  assert.equal(find('[data-outcome=cancel]'),null)
  const requests=a.requests.length
  find('.day-step button:last-child').click()
  assert.equal(find('[data-outcome=return]'),null)
  assert.equal(find('[data-outcome=cancel]')?.textContent,'Отмена')
  assert.equal(a.requests.length,requests)
  assert.ok(a.requests.every(url=>url.startsWith('https://firestore.googleapis.com/')))
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали · при входе, нажатии и пуше свежий GET, фильтры остаются, скрытый экран не запрашивает',async()=>{
 const x=liveFixture()
 let online=true
 const a=open(x.db,()=>online?x.response:null,x.bridge),w=a.w
 const find=s=>w.document.querySelector('#ledger-workspace '+s)
 const ready=async()=>{
  for(let i=0;i<200&&find('.day-load').disabled;i++)await new Promise(r=>setTimeout(r,10))
  assert.equal(find('.day-load').disabled,false)
 }
 try{
  w.mobile.show(3)
  await ready()
  assert.equal(a.requests.length,1)
  assert.match(find('.day-list').textContent,/demo/)
  find('.day-switch button:nth-child(2)').click()
  const market=find('select'),search=find('[type=search]')
  market.value='wb';market.dispatchEvent(new w.Event('change'))
  search.value='article';search.dispatchEvent(new w.Event('input'))
  await ready()
  assert.equal(find('.day-list').querySelectorAll('.day-card').length,1)
  const count=a.requests.length
  online=false
  await find('.day-load').onclick()
  assert.equal(a.requests.length,count+1)
  assert.match(find('[role=status]').textContent,/нет связи/i)
  assert.match(find('[role=status]').textContent,/WB /)
  assert.ok(find('.day-card'))
  online=true
  await w.mobile.sync(true,false,'live')
  await ready()
  assert.equal(a.requests.length,count+2)
  assert.doesNotMatch(find('[role=status]').textContent,/нет связи/i)
  assert.equal(market.value,'wb')
  assert.equal(search.value,'article')
  assert.equal(find('.day-switch [aria-pressed=true]').textContent,'Выкупы')
  find('.day-step button').click()
  await ready()
  const after=a.requests.length
  w.mobile.show(0,'orders')
  w.dispatchEvent(new w.Event('workshop-live-refresh'))
  await new Promise(r=>setTimeout(r,25))
  assert.equal(a.requests.length,after)
  w.mobile.show(3)
  await ready()
  assert.equal(a.requests.length,after+1)
  assert.equal(find('[type=date]').value,day(-1))
  assert.equal(search.value,'article')
  assert.ok(a.requests.every(url=>url.startsWith('https://firestore.googleapis.com/')))
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали · старая часть WB не затирает более свежий сохранённый день',async()=>{
 const x=liveFixture({},parts=>{parts.wbReportSales.at-=10*3600000})
 x.db.wbBuyouts={preview:{day:day(),updatedAt:new Date().toISOString(),items:[]}}
 const a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  w.mobile.show(3)
  w.document.querySelector('.day-switch button:nth-child(2)').click()
  await w.document.querySelector('.day-load').onclick()
  assert.match(w.document.querySelector('.day-ledger [role=status]').textContent,/Не обновлено: WB/)
  assert.equal(w.document.querySelector('.day-card'),null)
  assert.equal(a.requests.length,1)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали · пустая замена Ozon не стирает сохранённые выкупы',async()=>{
 const x=liveFixture()
 x.db.ozonAnalytics={accounts:[{clientId:keys.ozonClient,days:[{date:day(),updatedAt:new Date(x.at-60000).toISOString(),
  buyouts:[{sku:'article',quantity:1,amount:15000}],refunds:[],items:[]}]}]}
 const a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  w.mobile.show(3)
  w.document.querySelector('.day-switch button:nth-child(2)').click()
  await w.document.querySelector('.day-load').onclick()
  assert.match(w.document.querySelector('.day-ledger [role=status]').textContent,/Не обновлено: Ozon/)
  assert.equal(w.document.querySelectorAll('.day-card').length,2)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Детали · пустая замена WB не стирает сохранённые выкупы',async()=>{
 const x=liveFixture({},p=>{p.wbReportSales.rows=[]})
 x.db.wbBuyouts={preview:{day:day(),updatedAt:new Date(x.at-60000).toISOString(),
  items:[{article:'kept',time:day()+'T01:00:00+03:00',quantity:1,amount:15000}]}}
 const a=open(x.db,()=>x.response,x.bridge),w=a.w
 try{
  w.mobile.show(3)
  w.document.querySelector('.day-switch button:nth-child(2)').click()
  await w.document.querySelector('.day-load').onclick()
  assert.match(w.document.querySelector('.day-ledger [role=status]').textContent,/Не обновлено: WB/)
  assert.match(w.document.querySelector('.day-card').textContent,/kept/)
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})

test('Пуш отмены или возврата открывает нужный день и площадку в Деталях, не оставляет старый фильтр',async()=>{
 const x=liveFixture({},parts=>Object.assign(parts['ozon-fbs'].rows[0],{status:'Отменён',rawStatus:'cancelled'}))
 const a=open(x.db,()=>x.response,x.bridge),w=a.w
 const find=s=>w.document.querySelector('.day-ledger '+s)
 try{
  w.mobile.show(3,'returns:'+day(-1)+':wb')
  await find('.day-load').onclick()
  assert.equal(find('[type=date]').value,day(-1))
  assert.equal(find('select').value,'wb')
  assert.equal(find('.day-switch [aria-pressed=true]').textContent,'Возвраты и отмены')
  find('[type=search]').value='неподходящий'
  w.mobile.show(3,'returns:'+day()+':ozon')
  await find('.day-load').onclick()
  assert.equal(find('[type=search]').value,'')
  assert.equal(find('select').value,'ozon')
  assert.equal(find('[data-outcome=cancel]').textContent,'Отмена')
  w.mobile.show(3,'returns')
  assert.equal(find('[type=date]').value,day())
  assert.equal(find('select').value,'all')
  assert.deepEqual(a.errors,[])
 }finally{w.close()}
})
