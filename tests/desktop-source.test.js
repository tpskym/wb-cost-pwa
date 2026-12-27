import test from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'
import {marketRequest} from '../marketplace-api.js?v=0.2.392'
import {orderRequest} from '../marketplace-orders.js?v=0.2.587'
import {relayEnabled} from '../relay.js?v=0.2.587'
import {readLive} from '../live-sync.js?v=0.2.587'

test('desktop always uses the seller APIs for orders, prices and publishing, regardless of earlier settings',async t=>{
 const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://example.invalid/#api'})
 const {window}=dom
 Object.assign(globalThis,{window,document:window.document,location:window.location,history:window.history,localStorage:window.localStorage,indexedDB})
 window.scrollTo=()=>{}
 t.after(()=>dom.window.close())
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const {hostname,pathname}=new URL(url)
  requests.push([hostname,pathname,options?.method])
  return Response.json({orders:[],postings:[],data:{listGoods:[]},result:[]})
 })
 const keys={wbToken:'synthetic-wb',ozonClient:'42',ozonKey:'synthetic-ozon'}
 await import('../app.js')
 assert.ok(document.querySelector('#api-status'))
 assert.equal(document.querySelector('[data-change-market-source]'),null)
 for(const setting of [null,'0','1']){
  if(setting!==null)localStorage.setItem('workshop-direct-v1',setting)
  assert.equal(relayEnabled(),false)
  assert.equal(await readLive(keys),null)
  requests.length=0
  const to=Math.floor(Date.now()/1000)
  await orderRequest('wbOrders',keys,{dateFrom:to-60,dateTo:to,limit:10,next:0})
  await orderRequest('ozonFbs',keys,{limit:10})
  await marketRequest('wb','pricesAll',keys,{offset:0})
  await marketRequest('ozon','setPrice',keys,{prices:[]})
  await marketRequest('wb','setPrice',keys,{data:[]})
  await marketRequest('ozon','create',keys,{items:[]})
  assert.deepEqual(requests.map(r=>r[0]),['marketplace-api.wildberries.ru','api-seller.ozon.ru','discounts-prices-api.wildberries.ru','api-seller.ozon.ru','discounts-prices-api.wildberries.ru','api-seller.ozon.ru'])
  assert.deepEqual(requests.slice(3).map(r=>r[2]),['POST','POST','POST'])
 }
})
