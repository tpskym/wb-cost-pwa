import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monthResult} from '../month-result.js';

const sid='10000000-0000-4000-8000-000000000001';
const wb={wbToken:'x.'+Buffer.from(JSON.stringify({sid})).toString('base64url')+'.x'};
const ozon={ozonClient:'fake',ozonKey:'example'};
const a='2024-01-01',b='2024-01-02',updatedAt='2024-01-03T08:00:00Z';
function fixture(){
 return {
  unitCosts:{items:[{article:'A',costKop:1500},{article:'B',costKop:2200}]},
  wbAnalytics:{accounts:{[sid]:[
   {date:a,total:6000,rows:[{label:'Продажа',amount:9000},{label:'Доставка',amount:-3000}]},
   {date:b,total:-9700,rows:[{label:'Возврат',amount:-9000},{label:'Корректировка вознаграждения WB',amount:-700}]}
  ]}},
  wbBuyouts:{days:[{day:a,items:[{article:'A',quantity:1,paid:9000,sellerAmount:10000}]},{day:b,items:[]}]},
  ozonAnalytics:{accounts:[{clientId:'fake',days:[
   {date:a,updatedAt,total:27000,rows:[{label:'Выручка',amount:30000},{group:'promotion',label:'Оплата за клик',amount:-3000}],
    buyoutRevenue:30000,buyouts:[{article:'A',quantity:2,sellerAmount:20000},{article:'B',quantity:1,sellerAmount:20000}]},
   {date:b,updatedAt,total:-333,rows:[{label:'Оплата за клик',group:'other',amount:-300},{label:'Реклама',group:'promotion',amount:-33}],buyouts:[]}
  ]}]}
 };
}
const refund={day:b,article:'A',matched:true,quantity:1,paid:9000};
test('Расчёт с двумя кабинетами, возвратом и расходами в день без продаж',()=>{
 const data=fixture(),copy=structuredClone(data);
 const r=monthResult(data,{...wb,...ozon},[a,b,b],[refund]);
 assert.deepEqual(data,copy);
 assert.ok(r.complete);
 assert.equal(r.covered,2);
 assert.equal(r.wb.net,-3700);
 assert.equal(r.wb.adjustment,-700);
 assert.equal(r.wb.tax,0);
 assert.equal(r.wb.cost,0);
 assert.equal(r.wb.perUnit,null);
 assert.equal(r.wb.beforeAds,null);
 assert.equal(r.ozon.net,20267);
 assert.equal(r.ozon.beforeAds,23600);
 assert.equal(r.ozon.cpc,3300);
 assert.equal(r.total.quantity,3);
 assert.equal(r.total.net,16567);
 assert.equal(r.total.beforeCpc,19867);
 assert.equal(r.total.beforeAds,null);
 assert.equal(r.charges[0].amount,-9000);
 assert.equal(r.items.reduce((n,x)=>n+x.net,0),r.total.net);
 assert.deepEqual(r.items.filter(x=>x.market==='ozon').map(x=>x.net),[9734,10533]);
});
test('WB без данных возвратов или при неподтверждённой паре даёт только предварительный результат',()=>{
 for(const rs of [null,[{...refund,matched:false}],[{...refund,article:'unknown'}]]){
  const r=monthResult(fixture(),wb,[a,b],rs);
  assert.equal(r.complete,false);
  assert.equal(r.total.refunds,null);
  assert.equal(r.total.net,-5560);
  assert.equal(r.ozon,null);
 }
});
test('Без цены продавца распределение по количеству и сверка отрицательной суммы',()=>{
 const data=fixture();
 delete data.ozonAnalytics.accounts[0].days[0].buyouts[1].sellerAmount;
 const r=monthResult(data,ozon,[a,b],null);
 assert.equal(r.wb,null);
 assert.equal(r.total.ads,3333);
 assert.equal(r.items[0].weightBasis,'quantity');
 assert.equal(r.items[0].net,13978);
 assert.equal(r.items.reduce((n,x)=>n+x.net,0),r.total.net);
 const loss=monthResult(data,ozon,[b],null);
 assert.equal(loss.items[0].net,-333);
 assert.equal(loss.total.beforeAds,0);
 assert.equal(loss.total.perUnit,null);
});
test('Неизвестная себестоимость, пропуск даты, отключены все кабинеты',()=>{
 const data=fixture();
 const r=monthResult(data,ozon,[a,'2024-01-04'],null);
 assert.ok(!r.complete);
 assert.equal(r.covered,1);
 assert.equal(r.total.net,20600);

 data.unitCosts.items=[];
 assert.equal(monthResult(data,ozon,[a],null).total.net,null);
 assert.equal(monthResult(data,{},[a],null).total.net,null);
});
test('Возврат Ozon не вычитается второй раз, суммы расходов не меняются',()=>{
 const data=fixture();
 const [first,second]=data.ozonAnalytics.accounts[0].days;
 Object.assign(first.buyouts[0],{posting:'test',paid:20000});
 second.refunds=[{posting:'test',article:'A',quantity:1,paid:10000}];
 second.total-=10000;
 second.rows.push({label:'Возврат выручки',group:'returns',amount:-10000});
 const r=monthResult(data,ozon,[a,b],null);
 assert.equal(r.total.refunds,1);
 assert.equal(r.total.quantity,2);
 assert.equal(r.total.cost,3700);
 assert.equal(r.total.tax,800);
 assert.equal(r.total.net,12167);
});
