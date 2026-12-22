import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountAccrualAnalytics} from '../ozon-analytics-ui.js';
import {loadWbAccrualDays,requestWbFinanceReport,wbAccrualDays,wbEarningsDay} from '../wb-analytics.js';
import {blankProduct} from '../calc.js';
import {createBackupSnapshot} from '../backup-modes.js';

const sellerId='39400000-0000-4000-8000-000000000001';
const token='test.'+Buffer.from(JSON.stringify({sid:sellerId})).toString('base64url')+'.test';
const dates=['2026-11-01','2026-11-02'];
const report=(id,extra={})=>({
 reportId:id,dateFrom:dates[0],dateTo:dates[0],currency:'RUB',
 retailAmountSum:'1000',forPaySum:'860',deliveryServiceSum:'45.50',
 paidStorageSum:'2.50',deductionSum:'-10',bankPaymentSum:'820.25',...extra
});

test('daily WB totals use each official report once and reconcile its breakdown',async()=>{
 const requests=[];
 const data=[report(7),report(7),report(8,{retailAmountSum:'50',forPaySum:'38',bankPaymentSum:'38',deliveryServiceSum:'0',paidStorageSum:'0',deductionSum:'0'})];
 const [day]=await loadWbAccrualDays(dates,async body=>{requests.push(body);return data;});
 assert.deepEqual(requests,[{dateFrom:'2026-11-01T00:00:00+03:00',dateTo:'2026-11-02T23:59:59+03:00',period:'daily',limit:1000,offset:0}]);
 assert.equal(day.count,2);
 assert.equal(day.total,85825);
 assert.equal(day.rows.reduce((sum,row)=>sum+row.amount,0),85825);
 assert.equal(day.rows.find(row=>row.group==='adjustments').amount,-175);
 assert.equal(day.rows.find(row=>row.label==='Прочие удержания и выплаты').amount,1000);
 const db={schema:1,id:'fixture',products:[blankProduct()],wbAnalytics:{accounts:{[sellerId]:[day]}}};
 assert.deepEqual(wbAccrualDays(createBackupSnapshot(db,'full').wbAnalytics,sellerId),[day]);
 assert.equal(createBackupSnapshot(db,'costs').wbAnalytics,undefined);
 assert.equal(wbAccrualDays(db.wbAnalytics,'another-seller').length,0);
 const [rounding]=await loadWbAccrualDays(dates,async()=>[report(9,{bankPaymentSum:'-1.005'})]);
 assert.equal(rounding.total,-101);
});

test('WB payments excluded per report without hiding same-day charges or affecting adjustments',async()=>{
 const [raw]=await loadWbAccrualDays(dates,async()=>[
  report(1,{penaltySum:-100,additionalPaymentSum:-4,bankPaymentSum:926}),
  report(2,{penaltySum:5,deductionSum:20,bankPaymentSum:787})
 ]);
 const day=wbEarningsDay(raw);
 assert.equal(raw.total,171300);
 assert.equal(day.total,160300);
 assert.equal(day.rows.reduce((sum,r)=>sum+r.amount,0),day.total);
 assert.deepEqual(day.rows.filter(r=>r.group==='deductions').map(r=>r.amount),[-2000,-500,400]);
 assert.equal(wbEarningsDay(day),day);
 const {sellerPayments,...legacy}=raw;
 const cached=wbEarningsDay(legacy);
 assert.deepEqual(cached.rows.filter(r=>r.group==='deductions').map(r=>r.amount),[-1000,0,400]);
 assert.equal(cached.total,161800);
});

test('WB finance request uses the official finance host and treats 204 as no reports',async()=>{
 const signal=new AbortController().signal;
 const rows=await requestWbFinanceReport(token,{period:'daily'},signal,async(url,options)=>{
  assert.equal(url,'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/list');
  assert.equal(options.method,'POST');
  assert.equal(options.headers.Authorization,token);
  assert.equal(options.credentials,'omit');
  assert.equal(JSON.parse(options.body).period,'daily');
  return new Response(null,{status:204});
 });
 assert.deepEqual(rows,[]);
});

test('WB daily report IDs retain all int64 digits and distinct reports both reach the payout',async()=>{
 const first=JSON.stringify(report('9223372036854775806',{sellerFinanceName:'Пример "reportId": 42, в названии'}))
  .replace('"9223372036854775806"','9223372036854775806');
 const second=JSON.stringify(report('9223372036854775807',{bankPaymentSum:'179.75'}))
  .replace('"9223372036854775807"','9223372036854775807');
 const raw='['+first+','+second+']';
 const rows=await requestWbFinanceReport(token,{period:'daily'},undefined,async()=>new Response(raw));
 assert.deepEqual(rows.map(row=>row.reportId),['9223372036854775806','9223372036854775807']);
 assert.equal(rows[0].sellerFinanceName,'Пример "reportId": 42, в названии');
 const [day]=await loadWbAccrualDays(dates,async()=>rows);
 assert.equal(day.count,2);
 assert.equal(day.total,100000);
});

test('accrual chart follows net payouts, platform and period, keeping gaps separate from zero',()=>{
 const {window}=new JSDOM('<main></main>'),root=window.document.querySelector('main');
 const day=(date,total)=>({date,count:1,total,breakdownVersion:3,rows:[{group:'sales',label:'Выручка',amount:total}]});
 const ozon=[day('2026-11-01',-45597),day('2026-11-03',0)];
 const wb=[day('2026-11-01',58983),day('2026-11-04',-6022)];
 const dispose=mountAccrualAnalytics({
  root,getState:()=>({accounts:[{clientId:'123',days:ozon}]}),getWbState:()=>({accounts:{[sellerId]:wb}}),
  getCredentials:()=>({wbToken:token,ozonClient:'123'}),commitWbDays:async()=>true,
  now:()=>new Date('2026-11-04T10:00:00Z')
 });
 const labels=selector=>[...root.querySelectorAll('.accrual-chart li '+selector)].map(el=>el.textContent.replace(/\s/g,''));
 const choose=(type,key)=>root.querySelector(`[data-analytics-${type}="${key}"]`).click();
 assert.deepEqual(labels('b'),['01.11','02.11','03.11','04.11']);
 assert.deepEqual(labels('span.accrual-all'),['133,86₽','—','0,00₽*','-60,22₽*']);
 assert.deepEqual(labels('span.accrual-ozon'),['-455,97₽','—','0,00₽','—']);
 assert.equal(root.querySelector('.accrual-chart path').getAttribute('d').match(/M/g).length,2);
 choose('mode','weeks');
 assert.deepEqual(labels('span.accrual-all'),['133,86₽','-60,22₽*']);
 choose('mode','months');
 assert.deepEqual(labels('span.accrual-all'),['73,64₽*']);
 choose('market','wb');
 assert.deepEqual(labels('span'),['529,61₽*']);
 choose('market','ozon');
 assert.deepEqual(labels('span'),['-455,97₽*']);
 const from=root.querySelector('[name="from"]');
 from.value='2026-11-04';
 from.dispatchEvent(new window.Event('change'));
 assert.equal(root.querySelector('.accrual-chart'),null);
 dispose();window.close();
});

test('shared report shows both totals and missing WB days, and uses the same dates in each view',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const ozon={accounts:[{clientId:'123',days:dates.map(date=>({
  date,total:10000,count:1,breakdownVersion:3,rows:[{group:'sales',label:'Выручка',amount:10000}]
 }))}]};
 let wb,requests=0;
 const dispose=mountAccrualAnalytics({
  root,getState:()=>ozon,commitDay:async()=>true,getWbState:()=>wb,
  getCredentials:()=>({wbToken:token,ozonClient:'123'}),
  commitWbDays:async(id,period,days)=>{
   assert.equal(id,sellerId);assert.deepEqual(period,dates);
   wb={accounts:{[id]:days}};return true;
  },
  requestWb:async()=>{requests++;return [report(7)];},
  now:()=>new Date('2026-11-02T14:00:00Z'),onOpenApi:()=>{}
 });
 root.querySelector('#analytics-refresh').click();
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(requests,1);
 assert.match(root.querySelector('.analytics-net').textContent,/1\s010,25/);
 assert.deepEqual([...root.querySelectorAll('.accrual-chart li span.accrual-wb')].map(el=>el.textContent),['810,25\u00a0₽','—']);
 assert.match(root.querySelector('.analytics-coverage').textContent,/Ozon 2\/2 · WB 1\/2 · итоги неполные/);
 const wbColumn=root.querySelector('[data-analytics-group="wb"]').closest('th').cellIndex;
 const periods=[...root.querySelectorAll('tbody tr,tfoot tr')];
 assert.deepEqual(periods.map(row=>row.cells[wbColumn].textContent),['—','810,25\u00a0₽','810,25\u00a0₽']);
 assert.deepEqual(periods.map(row=>row.cells[1].textContent.replace(/\s/g,'')),['100,00₽*','910,25₽','1010,25₽*']);
 assert.match(periods[0].cells[0].textContent,/02\.11\.2026.*Ozon ✓ · WB —/);
 root.querySelector('[data-analytics-group="wb"]').click();
 assert.equal(root.querySelector('th[data-category][data-source="wb"]'),null);
 assert.ok(root.querySelector('th[data-category][data-source="ozon"]'));
 root.querySelector('[data-analytics-mode="months"]').click();
 assert.match(root.querySelector('thead').textContent,/ноябрь 2026/);
 root.querySelector('[data-analytics-market="wb"]').click();
 assert.match(root.querySelector('.analytics-net').textContent,/810,25/);
 assert.equal(root.querySelector('[name="to"]').value,dates[1]);
 root.querySelector('[data-analytics-market="ozon"]').click();
 assert.match(root.querySelector('.analytics-net').textContent,/200,00/);
 assert.equal(requests,1);
 dispose();
 dom.window.close();
});

test('daily Ozon charges open the exact articles for the selected date and month in both market views',()=>{
 const {window}=new JSDOM('<main/>'),root=window.document.querySelector('main');
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const row=(label,amount)=>({group:'other',label,amount});
 const days=[
  {date:dates[0],count:1,total:-100,rows:[row('Услуга А',-100)]},
  {date:dates[1],count:2,total:-240,rows:[row('Услуга <Б>',-250),row('Услуга А',10)]}
 ];
 const close=mountAccrualAnalytics({root,getState:()=>({accounts:[{clientId:'1',days}]}),getWbState:()=>null,
  getCredentials:()=>({ozonClient:'1'}),commitWbDays:async()=>true,now:()=>new Date('2026-11-02T12:00:00Z')});
 const dialog=root.querySelector('dialog');
 const open=row=>{
  const index=root.querySelector('th[data-source="ozon"][data-category="other"]').cellIndex;
  root.querySelector(row).cells[index].querySelector('button').click();
  assert.ok(dialog.open);
 };
 open('tbody tr');
 assert.match(dialog.textContent,/02\.11\.2026/);
 assert.match(dialog.textContent,/Другие услуги и штрафы/);
 assert.equal(dialog.querySelector('dt').textContent,'Услуга <Б>');
 assert.deepEqual([...dialog.querySelectorAll('dd')].map(cell=>cell.textContent.replace(/\s/g,'')),['-2,50₽','0,10₽','-2,40₽']);
 dialog.querySelector('button').click();
 assert.equal(dialog.open,false);
 root.querySelector('[data-analytics-market="ozon"]').click();
 open('tfoot tr');
 assert.match(dialog.textContent,/1–2 ноября 2026.*2 из 2 дней/);
 assert.deepEqual([...dialog.querySelectorAll('dd')].map(cell=>cell.textContent.replace(/\s/g,'')),['-0,90₽','-2,50₽','-3,40₽']);
 dialog.querySelector('button').click();
 open('tbody tr:last-child');
 assert.doesNotMatch(dialog.textContent,/Услуга <Б>/);
 close();window.close();
});
