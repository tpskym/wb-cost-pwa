import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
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
 const stop=mountDailyOrders({root,database:{},getCredentials:()=>keys,mobile:true,read:async s=>{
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
 assert.equal(find('.day-card'),null)
 buttons[0].click();find('.day-step button:last-child').click()
 assert.equal(input.value,date)
 buttons[1].click()
 assert.ok(find('.day-card'))
 assert.equal(calls,2)
 stop()
})
