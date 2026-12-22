import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {profitReport,collectBuyouts,financeUpdates} from '../daily-finance.js';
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
