import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {profitReport,collectBuyouts,financeUpdates,financeCoverage} from '../daily-finance.js';
import {mountDailyProfit} from '../profit-report.js';
import {orderRequest} from '../marketplace-orders.js';
import {blankProduct} from '../calc.js';
import {costItems} from '../cost-report.js';

const sid='39400000-0000-4000-8000-000000000001';
const keys={wbToken:'x.'+Buffer.from(JSON.stringify({sid})).toString('base64url')+'.x',ozonClient:'007',ozonKey:'example'};
const date='2026-11-01',next='2026-11-02',updatedAt='2026-11-03T00:00:00Z';
const sale={saleID:'S1',supplierArticle:'A',date:'2026-10-31T21:00:00Z',finishedPrice:100};
const ozon={date,updatedAt,credited:5500,held:1000,total:4500,buyoutRevenue:5000,buyouts:[{article:'A',quantity:2}]};
test('Дневная прибыль · пополнение WB, количество, налог, пропуск, убыток и один кабинет',()=>{
 const wb={date,credited:450000,held:10000,total:440000,rows:[{group:'deductions',label:'Штрафы',amount:430000}],sellerPayments:{'Штрафы':440000}};
 const db={wbAnalytics:{accounts:{[sid]:[wb]}},wbBuyouts:collectBuyouts([sale,sale,{...sale,saleID:'R1'}],date,[date]),
  ozonAnalytics:{accounts:[{clientId:'007',days:[ozon]}]},unitCosts:{items:[{article:'A',costKop:2000}]}};
 const {rows,totals,covered}=profitReport(db,keys,[date,next]);
 assert.equal(covered,1);
 assert.equal(rows[0].net,null);
 assert.deepEqual(totals,{wbCredit:10000,wbHeld:10000,ozonCredit:5500,ozonHeld:1000,gross:4500,cost:6000,tax:600,wbNet:-2400,ozonNet:300,net:-2100});
 assert.equal(profitReport(db,{...keys,wbToken:''},[date]).totals.net,300);
 db.unitCosts.items=[];
 const missing=profitReport(db,keys,[date]);
 assert.equal(missing.totals.net,null);
 assert.equal(missing.rows[0].gross,4500);
 assert.equal(missing.rows[0].tax,600);
 assert.equal(missing.rows[0].cost,null);
});

test('ПК · загрузка всех источников, пропуски без лишних запросов, локальный расчёт и новый день',async()=>{
 const root=new JSDOM('<main/>').window.document.querySelector('main');
 const product=blankProduct();product.sku='A';Object.assign(product.values,{yield:1,grams:20,kgPrice:1000,box:4.25});
 const database={products:[product]},calls=[];
 const cost=costItems(database).items[0].costKop;
 let today=updatedAt;
 const dispose=mountDailyProfit({root,database,getCredentials:()=>keys,now:()=>new Date(today),
  getWbState:()=>database.wbAnalytics,getState:()=>database.ozonAnalytics,
  requestWb:async()=>{calls.push('finance');return [{dateFrom:date,dateTo:date,currency:'RUB',reportId:1,retailAmountSum:'100',forPaySum:'95',bankPaymentSum:'95'}];},
  readSales:async()=>{calls.push('sales');return [sale];},
  request:async(market,op,creds,body)=>{
   calls.push(op);if(op==='accrualTypes')return {accrual_types:[]};
   return {last_id:'',accruals:body.date===date?[{date,accrual_id:'1',posting:{products:[{offer_id:'A',quantity:2,commission:{sale_price:{amount:'50',currency:'RUB'}}}]},total_amount:{amount:'50',currency:'RUB'}}]:[]};
  },
  commitWbDays:(seller,dates,days)=>database.wbAnalytics={accounts:{[seller]:days}},
  commitBuyouts:(seller,sales)=>database.wbBuyouts={[seller]:sales},
  commitDay:(clientId,day)=>{
   database.ozonAnalytics??={accounts:[{clientId,days:[]}]};
   database.ozonAnalytics.accounts[0].days.push({...day,updatedAt});return true;
  }});
 assert.deepEqual(calls,[]);
 const load=root.querySelector('[data-load]');
 await load.onclick();
 assert.equal(root.querySelector('[role=status]').textContent,'');
 assert.deepEqual(calls,['finance','sales','accrualTypes','accrualDay','accrualDay']);
 assert.equal(root.querySelectorAll('thead th').length,11);
 assert.equal(root.querySelectorAll('tbody th').length,2);
 const row=[...root.querySelectorAll('tbody tr:last-child td')].map(td=>Math.round(Number(td.textContent.replace(/[\s₽]/g,'').replace(',','.'))*100));
 assert.deepEqual(row,[10000,500,5000,0,14500,3*cost,600,9100-cost,4800-2*cost,13900-3*cost]);
 assert.equal(load.textContent,'Догрузить пропуски');
 assert.equal(root.querySelector('[data-reload]').hidden,false);
 calls.length=0;await load.onclick();
 assert.deepEqual(calls,['finance']);
 today='2026-11-03T21:03:00Z';
 root.dispatchEvent(new root.ownerDocument.defaultView.Event('workshop:report-shown'));
 assert.equal(root.querySelectorAll('tbody th').length,3);
 dispose();
});

test('Отдельные площадки · не теряем день второй площадки при пропуске, округляем налог один раз',()=>{
 const wb={date,credited:1000,held:100,total:900}
 const db={wbAnalytics:{accounts:{[sid]:[wb]}},wbBuyouts:collectBuyouts([{...sale,finishedPrice:0.13}],date,[date]),
  ozonAnalytics:{accounts:[{clientId:'007',days:[{...ozon,buyoutRevenue:13},{...ozon,date:next}]}]},
  unitCosts:{items:[{article:'A',costKop:500}]}}
 const {rows,totals,covered,coverage}=profitReport(db,keys,[date,next])
 assert.equal(covered,1)
 assert.deepEqual(coverage,{wbNet:1,ozonNet:2})
 assert.equal(rows[0].net,null)
 assert.equal(rows[0].wbNet,null)
 assert.equal(rows[0].ozonNet,3300)
 assert.equal(rows[1].tax,1)
 assert.equal(rows[1].wbNet+rows[1].ozonNet,rows[1].net)
 assert.equal(totals.ozonNet,3300+rows[1].ozonNet)
})

test('Открытие из локальной базы, догрузка через границу месяца и обновление вчера',async()=>{
 const root=new JSDOM('<main/>').window.document.querySelector('main')
 const calls=[],days=['2026-10-30','2026-11-01'].map(date=>({date,updatedAt,buyouts:[],total:0,rows:[]}))
 const config={root,database:{products:[]},getCredentials:()=>({...keys,wbToken:''}),getState:()=>({accounts:[{clientId:'007',days}]}),
  getWbState:()=>null,now:()=>new Date(updatedAt),request:async(market,op,c,body)=>{
   if(op==='accrualTypes')return {accrual_types:[]}
   calls.push(body.date)
   return {accruals:[],last_id:''}
  },commitDay:(_,row)=>days.push({...row,updatedAt})}
 const close=mountDailyProfit(config)
 assert.deepEqual(calls,[])
 await root.querySelector('[data-since]').onclick()
 assert.deepEqual(calls,['2026-10-31','2026-11-02'])
 close()
 const done=mountDailyProfit(config)
 assert.equal(root.querySelector('[data-since]').disabled,true)
 await root.querySelector('[data-yesterday]').onclick()
 assert.deepEqual(calls,['2026-10-31','2026-11-02','2026-11-02'])
 done()
})

test('Длительный перерыв · отчёты Ozon не обрезаются до окна выкупов WB',()=>{
 const old='2026-08-01',last='2026-12-21'
 const db={ozonAnalytics:{accounts:[{clientId:'007',days:[{...ozon,date:old}]}]},
   wbBuyouts:collectBuyouts([],old,[old])}
 const sources=financeUpdates(db,keys,last).sources
 assert.equal(sources.find(s=>s.id==='ozon').missing[0],'2026-08-02')
 assert.equal(sources.find(s=>s.id==='wb-buyouts').missing.length,89)
})

function savedMonth(options={}){
 const root=new JSDOM('<main/>').window.document.querySelector('main')
 const dates=Array.from({length:21},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'))
 const now=()=>new Date('2026-11-22T09:00:00Z')
 const wb=dates.map(date=>({date,count:1,total:1000,rows:[{group:'sales',label:'Продажи',amount:1000}]}))
 const days=dates.map(date=>({date,updatedAt:now().toISOString(),buyouts:[],rows:[],total:0}))
 const database={products:[],wbBuyouts:{[sid]:collectBuyouts([],dates.at(-1),[dates.at(-1)])}}
 const calls=[]
 const close=mountDailyProfit({root,database,now,getCredentials:()=>keys,
  getWbState:()=>({accounts:{[sid]:wb}}),getState:()=>({accounts:[{clientId:'007',days}]}),
  requestWb:async()=>{calls.push('finance');return []},request:async()=>{calls.push('ozon');return {}},
  readSales:async(op,creds,body)=>{calls.push([op,body]);return []},
  commitBuyouts:(seller,result)=>database.wbBuyouts[seller]=result,...options})
 return {root,close,dates,database,calls,since:root.querySelector('[data-since]')}
}

test('ПК · при начислениях за 21 день и выкупах только за вчера догружаем 20 пропусков WB одним запросом',async()=>{
 const {root,close,dates,database,calls,since}=savedMonth()
 const yesterday=database.wbBuyouts[sid].days[0]
 assert.equal(root.querySelectorAll('.profit-missing').length,20)
 assert.equal(since.disabled,false)
 assert.match(since.textContent,/20 дн/)
 await since.onclick()
 assert.deepEqual(calls,[['wbReportSales',{dateFrom:dates[0]+'T00:00:00.000',flag:0}]])
 assert.equal(database.wbBuyouts[sid].days.length,21)
 assert.equal(database.wbBuyouts[sid].days.find(d=>d.day===yesterday.day),yesterday)
 assert.equal(root.querySelectorAll('.profit-missing').length,0)
 assert.match(root.querySelector('.profit-total').textContent,/WB \+ Ozon · 21 из 21/)
 assert.equal(since.disabled,true)
 close()
})

test('ПК · начало истории WB, граница 89 закрытых дней, пропуски и уже сохранённые нулевые выкупы',()=>{
 const last='2026-11-02',onlyWb={wbToken:keys.wbToken}
 const plan=db=>financeUpdates(db,onlyWb,last,{backfillWbBuyouts:true}).sources.find(s=>s.id==='wb-buyouts').missing
 assert.deepEqual(plan({}),[last])
 const db={wbAnalytics:{accounts:{[sid]:[{date:'2026-10-30'},{date:last}]}}}
 assert.deepEqual(plan(db),['2026-10-30','2026-10-31',date,last])
 db.wbBuyouts=collectBuyouts([],last,['2026-10-31',last])
 assert.deepEqual(plan(db),['2026-10-30',date])
 assert.deepEqual(financeUpdates(db,onlyWb,last).dates,['2026-10-31',date])
 db.wbAnalytics.accounts[sid].push({date:'2026-07-01'})
 assert.equal(plan(db).length,87)
 assert.equal(plan(db)[0],'2026-08-06')
})

test('ПК · после вчерашнего обновления ждём локальный лимит и ответ 429 WB, затем сохраняем только пропуски',async t=>{
 let clock=Date.now(),requests=0
 t.mock.method(Date,'now',()=>clock)
 const delays=[]
 const {root,close,database}=savedMonth({
  readSales:(op,creds,body)=>orderRequest(op,creds,body,async()=>{
   requests++
   if(requests===2)return new Response('',{status:429,headers:{'X-Ratelimit-Retry':'63'}})
   return Response.json(requests===1?[]:[sale,{...sale,saleID:'S2',date:'2026-11-21T11:00:00'}])
  }),
  wait:async ms=>{delays.push(ms);clock+=ms}
 })
 await root.querySelector('[data-yesterday]').onclick()
 clock+=2000
 await root.querySelector('[data-load]').onclick()
 assert.deepEqual(delays,[59000,63000])
 assert.equal(requests,3)
 const {days}=database.wbBuyouts[sid]
 assert.equal(days.length,21)
 assert.equal(days.find(d=>d.day===date).items[0].paid,10000)
 assert.deepEqual(days.find(d=>d.day==='2026-11-21').items,[])
 assert.match(root.querySelector('.profit-missing').textContent,/Нет себестоимости/)
 assert.equal(root.querySelector('[data-since]').disabled,true)
 close()
})

test('ПК · остановка во время лимита WB не затирает выкупы и оставляет догрузку доступной',async()=>{
 let requests=0
 const {root,close,since,database}=savedMonth({readSales:async()=>{
  requests++
  throw Object.assign(Error('Лимит'),{status:429,retryAfterMs:61000})
 }})
 const pending=since.onclick()
 await Promise.resolve()
 const message=root.querySelector('[role=status]')
 assert.match(message.textContent,/через 61 сек/)
 root.querySelector('[data-stop]').click()
 await pending
 assert.match(message.textContent,/остановлена/)
 assert.equal(database.wbBuyouts[sid].days.length,1)
 assert.equal(requests,1)
 assert.equal(since.disabled,false)
 close()
})

test('ПК · если за время ожидания выкупы вышли из окна WB, не записываем пустой день',async()=>{
 let clock=Date.parse(date+'T00:00:00+03:00')+90*86400000-10000,requests=0
 const {root,close,database}=savedMonth({now:()=>new Date(clock),getCredentials:()=>({wbToken:keys.wbToken}),
  readSales:async()=>{
   if(++requests===1)throw Object.assign(Error('Лимит'),{status:429,retryAfterMs:61000})
   return []
  },wait:async ms=>{clock+=ms}})
 root.querySelector('input').value='2026-11'
 await root.querySelector('[data-load]').onclick()
 assert.equal(requests,1)
 assert.equal(database.wbBuyouts[sid].days.length,1)
 assert.match(root.querySelector('[role=status]').textContent,/Период выкупов WB изменился/)
 close()
})

test('ПК · состав себестоимости за день и месяц совпадает с таблицей, объединяет артикулы и учитывает только полные дни',()=>{
 const {window}=new JSDOM('<main/>'),root=window.document.querySelector('main')
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 window.HTMLDialogElement.prototype.close=function(){this.open=false}
 const product=(sku,name,box)=>{
  const p=blankProduct()
  Object.assign(p,{sku,name})
  Object.assign(p.values,{yield:1,grams:20,kgPrice:1000,box})
  return p
 }
 const a=product('A','Крепёж <A>',4.25),b=product('B','Зажим',2.45)
 b.listingDrafts={ozon:{mode:'update',loadedId:'B',productURL:'https://www.ozon.ru/product/12345/'}}
 const dates=[date,next,'2026-11-03','2026-11-04','2026-11-05']
 const days=dates.map((date,i)=>({...ozon,date,updatedAt:'2026-11-06T09:00:00Z',buyouts:[
  [{article:'A',quantity:2},{sku:'12345',quantity:1}],
  [{article:'B',quantity:3}],[],[{article:'A',quantity:10}],[{article:'X',quantity:2}]
 ][i]}))
 const wb=dates.filter(d=>d!==dates[3]).map(date=>({date,count:1,total:0,rows:[]}))
 const database={products:[a,b],wbBuyouts:{[sid]:collectBuyouts([sale,sale,{...sale,saleID:'S2'}],dates.at(-1),dates)}}
 const [costA,costB]=costItems(database).items.map(p=>p.costKop)
 const close=mountDailyProfit({root,database,getCredentials:()=>keys,now:()=>new Date('2026-11-06T09:00:00Z'),
  getWbState:()=>({accounts:{[sid]:wb}}),getState:()=>({accounts:[{clientId:'007',days}]})})
 const dialog=root.querySelector('dialog')
 const cents=cell=>Math.round(Number(cell.textContent.replace(/[\s₽]/g,'').replace(',','.'))*100)
 function open(key){
  if(dialog.open)dialog.querySelector('button').click()
  const button=root.querySelector(`[data-buyouts="${key}"]`)
  button.click()
  assert.ok(dialog.open)
  assert.equal(dialog.querySelector('.buyout-total strong').textContent,button.textContent==='Подробнее'?'—':button.textContent)
  return [...dialog.querySelectorAll('tbody tr')]
 }
 const first=open(date)
 assert.equal(first.length,2)
 assert.match(first[0].cells[0].textContent,/Крепёж <A>.*Арт\. A.*WB · 2 шт\..*Ozon · 2 шт\./s)
 assert.equal(first[0].cells[1].textContent,'4 шт.')
 assert.equal(cents(first[0].cells[2]),costA)
 assert.equal(cents(first[0].cells[3]),4*costA)
 assert.match(first[1].cells[0].textContent,/Зажим/)
 assert.equal(cents(first[1].cells[2]),costB)
 assert.equal(open(dates[2]).length,0)
 assert.match(dialog.textContent,/выкупов не было/)
 assert.equal(open(dates[3])[0].cells[1].textContent,'10 шт.')
 assert.equal(root.querySelector(`[data-buyouts="${dates[4]}"]`).textContent,'Подробнее')
 const unknown=open(dates[4])
 assert.match(unknown[0].textContent,/X.*2 шт\..*Не задана/s)
 assert.match(dialog.textContent,/Нет себестоимости/)
 assert.equal(dialog.querySelector('.buyout-total strong').textContent,'—')
 const month=open('month')
 assert.match(dialog.textContent,/учтено 3 из 5/)
 assert.equal(dialog.querySelector('.buyout-total span').textContent,'8 шт.')
 assert.equal(month.length,2)
 assert.deepEqual(month.map(row=>row.cells[1].textContent),['4 шт.','4 шт.'])
 assert.equal(month.reduce((sum,row)=>sum+cents(row.cells[3]),0),4*costA+4*costB)
 assert.equal(cents(dialog.querySelector('.buyout-total strong')),4*costA+4*costB)
 dialog.querySelector('button').click()
 assert.equal(dialog.open,false)
 close();window.close()
})

test('Состав выкупов учитывает только подключённые площадки, неоднозначный SKU и неизвестное количество',()=>{
 const db={wbBuyouts:collectBuyouts([sale],date,[date]),unitCosts:{items:['A','B'].map(article=>({article,costKop:777,ozonSkus:['42']}))},
  ozonAnalytics:{accounts:[{clientId:'007',days:[{...ozon,buyouts:[{sku:'42',quantity:1},{article:'B',quantity:0}]}]}]}}
 const details=profitReport(db,{...keys,wbToken:''},[date],{includeBuyouts:true})
 assert.equal(details.rows[0].cost,null)
 assert.equal(details.rows[0].buyouts.length,2)
 assert.equal(details.rows[0].buyouts[0].price,null)
 assert.equal(details.rows[0].buyouts[1].quantity,null)
 assert.equal(details.totals.buyouts,undefined)
 assert.equal(profitReport(db,keys,[date]).rows[0].buyouts,undefined)
})

function purchaseReport({wbDays=[],buyouts,days,options={}}){
 const {window}=new JSDOM('<main/>'),root=window.document.querySelector('main')
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 window.HTMLDialogElement.prototype.close=function(){this.open=false}
 const product=blankProduct()
 Object.assign(product,{sku:'A',name:'Крепление'})
 Object.assign(product.values,{yield:1,grams:20,kgPrice:1000,box:4.25})
 const database={products:[product],wbBuyouts:{[sid]:buyouts}}
 const close=mountDailyProfit({root,database,getCredentials:()=>keys,now:()=>new Date(updatedAt),
  getWbState:()=>({accounts:{[sid]:wbDays.map(date=>({date,count:1,total:0,rows:[]}))}}),
  getState:()=>({accounts:[{clientId:'007',days}]}),...options})
 const dialog=root.querySelector('dialog')
 const open=(market,day)=>{
  if(dialog.open)dialog.querySelector('button').click()
  const button=root.querySelector(`[data-credit="${market}"][data-period="${day}"]`)
  button.click()
  assert.equal(dialog.querySelector('.buyout-credit strong').textContent,button.textContent)
 }
 const lines=()=>[...dialog.querySelectorAll('tbody tr')].map(row=>[...row.cells].slice(1).map(cell=>cell.textContent.replace(/\s/g,'')))
 const total=()=>dialog.querySelector('.buyout-total strong').textContent.replace(/\s/g,'')
 const base=()=>dialog.querySelector('.buyout-base strong').textContent.replace(/\s/g,'')
 return {root,dialog,open,lines,total,base,close:()=>{close();window.close()}}
}

test('Начисления · цены продавца WB, предельная цена Ozon, точная сумма строки и неполный месяц',()=>{
 const first={...sale,priceWithDisc:120,totalPrice:180,forPay:70}
 const buyouts=collectBuyouts([first,first,{...first,saleID:'S2',finishedPrice:97},{...first,saleID:'S3',priceWithDisc:'129.99'},
  {...first,saleID:'R1'},{...first,saleID:'S4',date:next+'T08:00:00'}],next,[date,next])
 const days=[{...ozon,buyoutRevenue:10000,buyouts:[{article:'A',quantity:3,paid:10000,sellerAmount:11000,points:1000}]}]
 const {dialog,open,lines,total,base,close}=purchaseReport({wbDays:[date,next],days,buyouts})
 open('wb',date)
 assert.match(dialog.textContent,/Крепление/)
 assert.match(dialog.textContent,/Цена продавца/)
 assert.deepEqual(lines(),[['2шт.','120,00₽','240,00₽'],['1шт.','129,99₽','129,99₽']])
 assert.equal(total(),'369,99₽')
 assert.equal(base(),'297,00₽')
 open('wb',next)
 assert.equal(total(),'120,00₽')
 assert.equal(base(),'100,00₽')
 open('wb','month')
 assert.equal(total(),'369,99₽')
 assert.equal(base(),'297,00₽')
 assert.match(dialog.textContent,/учтено 1 из 2/)
 open('ozon',date)
 assert.match(dialog.textContent,/Предельная цена/)
 assert.match(dialog.textContent,/Баллы за скидки · 10,00/)
 assert.deepEqual(lines(),[['3шт.','≈36,67₽','110,00₽']])
 assert.equal(total(),'110,00₽')
 assert.equal(base(),'100,00₽')
 close()
})

test('Начисления · старые цены Ozon догружаются только за дни без разбивки и только по нажатию',async()=>{
 const days=[{...ozon,buyouts:[{article:'A',quantity:1,paid:2000},{article:'A',quantity:2,paid:3000}]},
  {...ozon,date:next,buyouts:[{article:'A',quantity:2,paid:5000,sellerAmount:6000}]}]
 const calls=[]
 const options={getCredentials:()=>({...keys,wbToken:''}),request:async(market,op,creds,body)=>{
  if(op==='accrualTypes')return {accrual_types:[]}
  calls.push(body.date)
  const value=amount=>({currency:'RUB',amount:String(amount)})
  const product=(n,price)=>({offer_id:'A',quantity:n,commission:{sale_price:value(price),seller_price:value(price+5*n),bonus:value(5*n)}})
  return {last_id:'',accruals:[{date,accrual_id:'1',posting:{products:[product(1,20),product(2,30)]},total_amount:value(65)}]}
 },commitDay:async(_,day)=>{days[0]={...day,updatedAt};return true}}
 const {dialog,open,lines,total,base,close}=purchaseReport({days,options})
 open('ozon',next)
 assert.deepEqual(lines(),[['2шт.','30,00₽','60,00₽']])
 assert.equal(days[1].buyouts[0].paid,5000)
 open('ozon','month')
 assert.equal(total(),'—')
 assert.equal(base(),'100,00₽')
 assert.deepEqual(calls,[])
 await dialog.querySelector('[data-reload-prices]').onclick()
 assert.deepEqual(calls,[date])
 assert.equal(days[0].credited,ozon.credited)
 assert.equal(days[0].held,ozon.held)
 assert.ok(dialog.open)
 assert.equal(dialog.querySelector('[data-reload-prices]'),null)
 assert.deepEqual(lines(),[['2шт.','30,00₽','60,00₽'],['2шт.','20,00₽','40,00₽'],['1шт.','25,00₽','25,00₽']])
 assert.equal(total(),'125,00₽')
 assert.equal(base(),'100,00₽')
 close()
})

test('Начисления · отдельные площадки показывают выкупы и пропуски независимо друг от друга',()=>{
 const days=[{...ozon,buyouts:[{article:'A',quantity:2,paid:5000,sellerAmount:6200}]}]
 const {dialog,open,lines,total,close}=purchaseReport({wbDays:[date],days})
 open('wb',date)
 assert.equal(total(),'—')
 assert.match(dialog.textContent,/Загрузить цены WB/)
 assert.doesNotMatch(dialog.textContent,/выкупов не было/)
 open('ozon',date)
 assert.deepEqual(lines(),[['2шт.','31,00₽','62,00₽']])
 close()
})

test('Начисления · без цены продавца нет подстановки из оплаты или из выручки дня',async()=>{
 const buyouts=collectBuyouts([{...sale,priceWithDisc:0,totalPrice:200}],date,[date])
 const days=[{...ozon,buyouts:[{article:'A',quantity:2,paid:5000}]}]
 const options={readSales:async()=>[{...sale,priceWithDisc:155}],commitBuyouts:(_,data)=>Object.assign(buyouts,data)}
 const {dialog,open,lines,total,close}=purchaseReport({days,buyouts,wbDays:[date],options})
 for(const market of ['ozon','wb']){
  open(market,date)
  assert.equal(total(),'—')
  assert.equal(lines()[0][1],'—')
  assert.ok(dialog.querySelector('[data-reload-prices]'))
 }
 await dialog.querySelector('[data-reload-prices]').onclick()
 assert.equal(total(),'155,00₽')
 assert.equal(buyouts.days[0].items[0].paid,10000)
 close()
})

test('Начисления · догрузка цены WB не подменяет ранее сохранённую оплату для налога',async()=>{
 const buyouts=collectBuyouts([sale],date,[date])
 let saves=0
 const options={readSales:async()=>[{...sale,priceWithDisc:155,finishedPrice:90}],commitBuyouts:()=>++saves}
 const {root,dialog,open,close}=purchaseReport({days:[ozon],buyouts,wbDays:[date],options})
 open('wb',date)
 await dialog.querySelector('[data-reload-prices]').onclick()
 assert.equal(saves,0)
 assert.match(root.querySelector('[role=status]').textContent,/Старые данные сохранены/)
 close()
})

test('Начисления · цена второго товара не должна загружаться за счёт потери цены первого',async()=>{
 const other={...sale,saleID:'S2',supplierArticle:'B'}
 const buyouts=collectBuyouts([{...sale,priceWithDisc:155},other],date,[date])
 let saves=0
 const options={readSales:async()=>[sale,{...other,priceWithDisc:165}],commitBuyouts:()=>++saves}
 const {root,dialog,open,close}=purchaseReport({days:[ozon],buyouts,wbDays:[date],options})
 open('wb',date)
 await dialog.querySelector('[data-reload-prices]').onclick()
 assert.equal(saves,0)
 assert.match(root.querySelector('[role=status]').textContent,/Старые данные сохранены/)
 close()
})

test('Прибыль · 4% от оплаты покупателя, цены продавца WB и Ozon идут только в расшифровку',()=>{
 const wb={date,credited:10000,held:1000,total:9000,rows:[]}
 const db={wbAnalytics:{accounts:{[sid]:[wb]}},wbBuyouts:collectBuyouts([{...sale,priceWithDisc:130}],date,[date]),
  ozonAnalytics:{accounts:[{clientId:'007',days:[{...ozon,buyoutRevenue:80000,
   buyouts:[{article:'A',quantity:1,paid:80000,sellerAmount:100000,points:20000}]}]}]},
  unitCosts:{items:[{article:'A',costKop:1000}]}}
 const {rows:[row]}=profitReport(db,keys,[date],{includeBuyouts:true})
 assert.equal(row.tax,3600)
 assert.equal(row.purchases.wb[0].sellerAmount,13000)
 assert.equal(row.purchases.ozon[0].sellerAmount,100000)
 assert.equal(profitReport(db,{...keys,wbToken:''},[date]).totals.tax,3200)
})

test('Начисления · пустой ответ при догрузке цен не удаляет ранее сохранённые покупки',async()=>{
 const days=[{...ozon,buyouts:[{article:'A',quantity:1},{article:'A',quantity:1}]}]
 const buyouts=collectBuyouts([{...sale,finishedPrice:null}],date,[date])
 let saves=0
 const options={request:async(_,operation)=>operation==='accrualTypes'?{accrual_types:[]}:{accruals:[],last_id:''},
  readSales:async()=>[],commitDay:()=>++saves,commitBuyouts:()=>++saves}
 const {root,dialog,open,close}=purchaseReport({days,buyouts,wbDays:[date],options})
 for(const market of ['ozon','wb']){
  open(market,date)
  await dialog.querySelector('[data-reload-prices]').onclick()
  assert.equal(saves,0)
  assert.equal(dialog.open,false)
  assert.match(root.querySelector('[role=status]').textContent,/Старые данные сохранены/)
 }
 close()
})

test('Начисления · догрузка WB не открывает окно поверх другого отчёта',async()=>{
 let finish
 const options={readSales:()=>new Promise(resolve=>{finish=resolve}),commitBuyouts:()=>true}
 const {root,dialog,open,close}=purchaseReport({days:[ozon],wbDays:[date],options})
 open('wb',date)
 const pending=dialog.querySelector('[data-reload-prices]').onclick()
 root.hidden=true
 finish([sale])
 await pending
 assert.equal(dialog.open,false)
 close()
})

test('Ozon · возврат снимает только выкуп в исходном месяце, денежное сторно и доставка остаются',()=>{
 const line={posting:'demo',article:'A',sku:'42',quantity:2,paid:18000,sellerAmount:22000,points:4000}
 const sold={...ozon,date:'2026-10-31',buyouts:[line],buyoutRevenue:18000,credited:18000,held:1000,total:17000}
 const returned={...ozon,buyouts:[],buyoutRevenue:0,refunds:[{...line,quantity:1,paid:9000}],credited:0,held:9300,total:-9300}
 const db={ozonAnalytics:{accounts:[{clientId:'007',days:[returned,sold]}]},unitCosts:{items:[{article:'A',costKop:2000}]}}
 const before=structuredClone(db)
 const read=dates=>profitReport(db,{...keys,wbToken:''},dates,{includeBuyouts:true})
 const sale=read([sold.date]).rows[0]
 assert.deepEqual([sale.gross,sale.cost,sale.tax,sale.net,sale.taxBases.ozon],[17000,2000,360,14640,9000])
 assert.deepEqual(sale.buyouts.map(i=>[i.quantity,i.sellerAmount,i.points]),[[1,11000,2000]])
 const reversal=read([date]).rows[0]
 assert.deepEqual([reversal.gross,reversal.cost,reversal.tax,reversal.net],[-9300,0,0,-9300])
 assert.match(reversal.refundNote,/день продажи/)
 assert.equal(read([date,sold.date]).totals.net,5340)
 assert.deepEqual(db,before)
 returned.refunds[0].posting='other'
 assert.equal(read([sold.date]).totals.cost,4000)
 assert.match(read([date]).rows[0].refundNote,/без точного/)
 returned.refunds[0].posting='demo'
 returned.updatedAt=date+'T03:00:00Z'
 assert.equal(read([sold.date]).totals.cost,4000)
})

test('Ozon · одинаковые выкупы и сторно в один день, лишняя строка и старый отчёт',()=>{
 const line={article:'A',quantity:1,paid:8050,sellerAmount:11000}
 const day={...ozon,buyouts:[{...line},{...line}],buyoutRevenue:16100,credited:16100,held:16400,total:-300,
   refunds:[line,line,line],rows:[{group:'returns',label:'Возврат выручки',amount:-16100}]}
 const db={ozonAnalytics:{accounts:[{clientId:'007',days:[day]}]},unitCosts:{items:[{article:'A',costKop:2000}]}}
 const only={...keys,wbToken:''}
 const read=()=>profitReport(db,only,[date],{includeBuyouts:true}).rows[0]
 const result=read()
 assert.deepEqual([result.gross,result.tax,result.cost,result.net,result.buyouts],[-300,0,0,-300,[]])
 assert.match(result.refundNote,/2 шт.*без точного/)
 day.refunds=[{...line,paid:8051},{...line,quantity:0}]
 assert.deepEqual([read().cost,read().tax],[4000,644])
 delete day.refunds
 assert.match(read().refundNote,/Догрузить пропуски/)
 assert.deepEqual(financeCoverage(db,only,{dates:[date]})[0].missing,[date])
 day.refunds=[]
 day.rows=[{group:'delivery',amount:-300}]
 assert.deepEqual(financeCoverage(db,only,{dates:[date]})[0].missing,[])
 assert.equal(read().cost,4000)
})

test('Ozon · догрузка старого дня продажи до точного совпадения и отмена без выкупа',()=>{
 const only={...keys,wbToken:''}
 const line={sku:'demo',quantity:1,paid:5000,posting:'sample'}
 const sale={...ozon,buyouts:[{sku:'demo',quantity:1}]}
 const reversal={...ozon,date:next,buyouts:[],buyoutRevenue:0,refunds:[line],credited:0,held:5200,total:-5200}
 const db={ozonAnalytics:{accounts:[{clientId:'007',days:[sale,reversal]}]},unitCosts:{items:[{article:'A',costKop:300,ozonSkus:['demo']}]}}
 const gaps=()=>financeCoverage(db,only,{dates:[date,next]})[0].missing
 const read=()=>profitReport(db,only,[date,next])
 assert.deepEqual(gaps(),[date])
 assert.equal(read().totals.cost,300)
 assert.ok(read().rows.every(row=>row.refundPending&&row.partial))
 Object.assign(sale,{refunds:[],buyouts:[line]})
 assert.deepEqual(gaps(),[])
 assert.deepEqual([read().totals.cost,read().totals.tax,read().totals.net],[0,0,-700])
 Object.assign(reversal,{refunds:[],held:200,total:-200,rows:[{group:'delivery',amount:-200}]})
 const cancel=read().rows.find(row=>row.day===next)
 assert.deepEqual([cancel.cost,cancel.tax,cancel.net,cancel.refundNote],[0,0,-200,undefined])
 assert.equal(read().totals.cost,300)
})
