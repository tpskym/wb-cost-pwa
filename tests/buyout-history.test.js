import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {buyoutHistory} from '../buyout-history.js'
import {mountBuyouts} from '../buyout-report.js'
import {mountSales} from '../sales.js'
import {wbSalesLoader} from '../profit-report.js'

const sid='39400000-0000-4000-8000-000000000001'
const keys={wbToken:'x.'+Buffer.from(JSON.stringify({sid})).toString('base64url')+'.x',ozonClient:'007',ozonKey:'example'}
const now=()=>new Date('2026-03-10T12:00Z')
const day=i=>new Date(+now()-86400000*i).toISOString().slice(0,10)
const wb=(i,n)=>({day:day(i),items:[{quantity:n}],updatedAt:now().toISOString()})
const oz=(i,n)=>({date:day(i),buyouts:[{quantity:n}],updatedAt:now().toISOString()})
const dom=()=>new JSDOM('<main></main>').window.document.querySelector('main')
const tick=()=>new Promise(resolve=>setImmediate(resolve))

test('Выкупы · итог не ограничен ни неделей, ни сроком повторной загрузки, возврат вычитается в день продажи',()=>{
 const old={...oz(110,3),buyoutRevenue:300}
 Object.assign(old.buyouts[0],{posting:'test',article:'x',paid:300})
 const refund={posting:'test',article:'x',quantity:1,paid:100}
 const db={ozonAnalytics:{accounts:[{clientId:keys.ozonClient,days:[old,{...oz(1,2),refunds:[refund]},oz(0,5)]}]}}
 const report=buyoutHistory(db,{ozonKey:'test',ozonClient:keys.ozonClient},day(0))
 assert.equal(report.summary.total,9)
 assert.equal(report.summary.covered,3)
 assert.equal(report.summary.avg,3)
 assert.equal(report.summary.rank,1)
 assert.equal(report.summary.rolling,null)
 assert.equal(report.summary.partial,true)
 assert.equal(report.history.length,90)
 assert.equal(report.days[0].total,2)
 assert.equal(old.buyouts[0].quantity,3)
})

test('Продажи · график виден у заказов, история и неделя различаются, данные продавцов изолированы',()=>{
 const root=dom()
 const database={products:[],orderSnapshots:[],wbBuyouts:{[sid]:{days:[wb(8,50),wb(1,1)]},other:{days:[wb(1,800)]}}}
 const dispose=mountSales({root,database,getCredentials:()=>({wbToken:keys.wbToken}),buyouts:{now}})
 const chart=root.querySelector('.order-trend + .sales-buyouts')
 assert.ok(chart)
 assert.equal(chart.querySelectorAll('time').length,7)
 assert.equal(chart.querySelectorAll('dd')[3].textContent,'51')
 assert.equal(chart.querySelector('time').dateTime,day(0))
 chart.querySelector('[data-back]').click()
 assert.equal(chart.querySelector('time').dateTime,day(7))
 assert.equal(chart.querySelector('time').parentNode.nextElementSibling.querySelector('strong').textContent,'50')
 assert.equal(chart.querySelectorAll('dd')[3].textContent,'51')
 dispose()
})

test('Догрузка · раздельные пропуски, обновление за сегодня не закрывает день WB, нули входят в среднее',async()=>{
 const root=dom(),calls=[]
 const database={orderSnapshots:[{source:'wb-fbs',from:day(6)}],wbBuyouts:{[sid]:{days:[1,2,3,4,5,6].map(i=>wb(i,1))}},
  ozonAnalytics:{accounts:[{clientId:keys.ozonClient,days:[0,1,2,3,4,6].map(i=>oz(i,1))}]}}
 const stop=mountBuyouts({root,database,now,getCredentials:()=>keys,
  readSales:async(op,k,filter)=>{calls.push(filter.dateFrom.slice(0,10));return []},
  request:async(m,op,creds,body)=>{
   if(op==='accrualTypes')return {accrual_types:[]}
   calls.push(body.date)
   return {accruals:[],last_id:''}
  },
  commitBuyouts:async(id,data)=>{database.wbBuyouts[id]=data;return true},
  commitDay:async(id,d)=>{database.ozonAnalytics.accounts[0].days.push(d);return true}})
 root.querySelector('[data-fill]').click()
 await tick()
 assert.deepEqual(calls,[day(0),day(5)])
 assert.equal(database.wbBuyouts[sid].preview.day,day(0))
 assert.equal(database.wbBuyouts[sid].days.length,6)
 assert.equal(root.querySelector('[data-fill]').disabled,true)
 assert.deepEqual([...root.querySelectorAll('dd')].map(e=>e.textContent),['1','6 / 7','1,71','12','1,8'])
 stop()
})

test('Смена даты · не превращать частичную загрузку за сегодня в закрытые выкупы',async()=>{
 let time=now(),saved=false
 const loader=wbSalesLoader({database:{},getCredentials:()=>keys,draw:()=>{},now:()=>time,
  readSales:async()=>{time=new Date(+time+86400000);return []},commitBuyouts:async()=>{saved=true}})
 await assert.rejects(loader([day(0)],keys,new AbortController().signal,()=>{}),/Сменился день/)
 assert.equal(saved,false)
})
test('Заказы · новый день сверху, один заказ на две строки, навигация, периоды и обычные графики',()=>{
 const root=dom()
 const order=(i,orderId,source='wb-fbs')=>({source,orderId,id:orderId,orderedAt:day(i)+'T10:00:00+03:00',sku:'demo',status:'Заказан',quantity:1,price:100})
 const database={products:[],orderSnapshots:[
  {source:'wb-fbs',from:day(14),to:day(0),rows:[order(0,'a'),order(0,'a'),order(1,'b'),order(10,'c')]},
  {source:'ozon-fbo',from:day(14),to:day(0),rows:[order(0,'a','ozon-fbo')]}]}
 const stop=mountSales({root,database,buyouts:{now}})
 const chart=root.querySelector('.order-trend')
 const cell=q=>chart.querySelector(q)
 assert.deepEqual([...chart.querySelectorAll('.buyout-stats dd')].map(e=>e.textContent),['2','1 / 15','0,27','4','0,6'])
 assert.equal(cell('time').dateTime,day(0))
 assert.equal(cell('time').parentNode.querySelector('strong').textContent,'2')
 assert.equal(cell('time').parentNode.querySelector('.buyout-wb').textContent,'1')
 cell('[data-back]').click()
 assert.equal(cell('time').dateTime,day(7))
 cell('[data-period=weeks]').click()
 assert.equal(cell('time').dateTime,'2026-03-09')
 cell('[data-period=months]').click()
 assert.equal(cell('time').dateTime,'2026-03-01')
 assert.equal(cell('time').parentNode.querySelector('strong').textContent,'3')
 cell('[data-period=days]').click()
 assert.equal(cell('time').dateTime,day(0))
 cell('summary').click()
 assert.ok(cell('details').open)
 assert.ok(cell('#orders-moving-chart'))
 assert.equal(root.querySelector('#orders-source').value,'all')
 root.querySelector('#orders-source').value='wb-fbs'
 root.querySelector('#orders-source').dispatchEvent(new root.ownerDocument.defaultView.Event('input'))
 assert.equal(cell('time').parentNode.querySelector('strong').textContent,'1')
 assert.equal(cell('.buyout-oz'),null)
 stop()
})
