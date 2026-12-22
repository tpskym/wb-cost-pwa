import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {summarizeAccruals,parseAccrualTypes,fetchAccrualDay,dateRange,analyticsPeriods,validateAnalytics,feeGroup} from '../ozon-analytics.js';
import {mountOzonAnalytics} from '../ozon-analytics-ui.js';
import {marketRequest} from '../marketplace-api.js';
import {blankProduct,validateDB} from '../calc.js';
import {createBackupSnapshot} from '../backup-modes.js';
const amount=value=>({amount:String(value),currency:'RUB'});
const types=parseAccrualTypes({accrual_types:[{id:1,name:'Логистика',description:'Логистика'},{id:2,name:'Эквайринг',description:'Эквайринг'}]});
const sale={
 accrual_id:1,date:'2026-11-01',total_amount:amount(60),
 posting:{products:[{
  quantity:2,
  commission:{
   sale_amount:amount(0),sale_price:amount(80),seller_price:amount(100),
   bonus:amount(15),coinvestment:amount(5),sale_commission:amount(-20),commission:amount(-5)
  },
  delivery:{total_accrued:amount(-20),services:[{type_id:1,accrued:amount(-20)}]}
 }]}
};
test('Ozon keeps buyer revenue when sale_amount is zero and uses the tariff commission with separate points',()=>{
 const day=summarizeAccruals(sale.date,[sale,sale],types);
 assert.deepEqual(day.buyouts.map(({quantity,paid})=>[quantity,paid]),[[2,8000]]);
 assert.equal(day.buyouts[0].sellerAmount,10000);
 assert.equal(day.buyouts[0].calculated,false);
 assert.equal(day.total,6000);assert.equal(day.count,1);assert.equal(day.rows.filter(r=>r.group==='sales').reduce((n,r)=>n+r.amount,0),10000);
 assert.equal(day.rows.find(r=>r.label==='Выручка').amount,8000);
 assert.equal(day.rows.find(r=>r.group==='commission').amount,-2000);assert.equal(day.rows.find(r=>r.group==='delivery').amount,-2000);assert.ok(!day.rows.some(r=>r.group==='unclassified'));
 validateAnalytics({schema:1,accounts:[{clientId:'123',days:[day]}]});
});
test('Предельная цена Ozon учитывает баллы ровно один раз независимо от формы начисления',()=>{
 for(const price of [80,100]){
  for(const direct of [true,false]){
   const data=structuredClone(sale);
   const c=data.posting.products[0].commission;
   c.sale_price=amount(price);
   if(direct)c.seller_price=amount(100);
   else delete c.seller_price;
   const day=summarizeAccruals(data.date,[data],types);
   const [item]=day.buyouts;
   assert.equal(item.sellerAmount,10000);
   assert.equal(item.calculated,!direct);
   assert.equal(item.points,1500);
   assert.equal(item.paid,8000);
   assert.equal(day.buyoutRevenue,8000);
   assert.equal(day.total,6000);
  }
 }
});
test('Ozon без подтверждённых баллов и цены продавца оставляет цену пустой',()=>{
 const data=structuredClone(sale);
 const c=data.posting.products[0].commission;
 c.seller_price=amount(0);
 data.total_amount=amount(61);
 assert.equal(summarizeAccruals(data.date,[data],types).buyouts[0].sellerAmount,null);
 c.seller_price={amount:'100',currency:'USD'};
 delete c.bonus;
 data.total_amount=amount(45);
 const day=summarizeAccruals(data.date,[data],types);
 assert.equal(day.buyouts[0].sellerAmount,null);
 assert.equal(day.buyoutRevenue,8000);
});
test('Баллы за продажу и возврат взаимно погасились — цену нельзя восстанавливать по итогу',()=>{
 const data={date:sale.date,accrual_id:27,total_amount:amount(0),posting:{products:[1,-1].map(sign=>({
  quantity:1,commission:{sale_price:amount(100),sale_amount:amount(100*sign),bonus:amount(20*sign)}
 }))}};
 const day=summarizeAccruals(data.date,[data],types);
 assert.equal(day.buyouts.length,1);
 assert.equal(day.buyouts[0].sellerAmount,null);
});
test('loyalty already included in the sale or refund amount is split out once per accrual',()=>{
 const saleWithLoyalty=structuredClone(sale);
 saleWithLoyalty.accrual_id=2;
 saleWithLoyalty.posting.products[0].commission.sale_price=amount(100);

 const refundWithLoyalty={
  accrual_id:3,date:sale.date,total_amount:amount(-80),
  posting:{products:[{commission:{
   sale_price:amount(100),sale_amount:amount(-100),
   bonus:amount(-15),coinvestment:amount(-5),sale_commission:amount(20)
  }}]}
 };
 const day=summarizeAccruals(sale.date,[sale,saleWithLoyalty,refundWithLoyalty],types);
 assert.deepEqual(day.buyouts.map(item=>item.paid),[8000,8000]);
 assert.deepEqual(day.refunds.map(item=>item.paid),[8000]);
 assert.equal(day.buyoutRevenue,16000);
 const amounts=group=>day.rows.filter(row=>row.group===group).map(row=>row.amount);
 assert.deepEqual(amounts('sales'),[16000,3000,1000]);
 assert.deepEqual(amounts('returns'),[-8000,-1500,-500]);
 assert.deepEqual(amounts('unclassified'),[]);
 assert.equal(day.total,4000);
 validateAnalytics({schema:1,accounts:[{clientId:'123',days:[day]}]});
});
test('effective commission without points, older revenue fallback and item compensation reconcile to the API total',()=>{
 const posting=structuredClone(sale);
 posting.date='2026-12-01';
 const product=posting.posting.products[0];
 product.commission.sale_amount=product.commission.sale_price;
 delete product.commission.sale_price;
 delete product.commission.bonus;
 delete product.delivery.services;
 const compensationTypes=parseAccrualTypes({accrual_types:[{id:3,name:'Товарная компенсация'}]});
 const compensation={accrual_id:4,date:posting.date,total_amount:amount(7),non_item_fee:{type_id:3,accrued:amount(7)}};
 const day=summarizeAccruals(posting.date,[posting,compensation],compensationTypes);
 assert.equal(day.buyouts[0].sellerAmount,10000);
 assert.equal(day.buyouts[0].points,0);
 assert.equal(day.rows.find(row=>row.label==='Выручка').amount,8000);
 assert.equal(day.rows.find(row=>row.group==='commission').amount,-500);
 assert.equal(day.rows.find(row=>row.group==='delivery').amount,-2000);
 assert.equal(day.rows.find(row=>row.group==='adjustments').amount,700);
 assert.ok(!day.rows.some(row=>row.group==='unclassified'));
 assert.equal(day.total,6700);
});
test('returns, container, item and non-item fees preserve signs and unknown reconciliation',()=>{
 const returned=structuredClone(sale);returned.accrual_id=2;returned.total_amount=amount(-80);
 const returnedCommission=returned.posting.products[0].commission;
 returnedCommission.sale_amount=amount(-80);
 for(const key of ['bonus','coinvestment','sale_commission','commission'])returnedCommission[key].amount=String(-Number(returnedCommission[key].amount));
 returned.posting.products[0].delivery=null;
 const fee={accrual_id:3,date:sale.date,total_amount:amount(-12),item_fees:{fees:[{quantity:4,fees:[{type_id:2,accrued:amount(-3)}]}]},container_fees:{fees:[{type_id:91,accrued:amount(-4)}]},non_item_fee:{type_id:92,accrued:amount(-2)}};
 const day=summarizeAccruals(sale.date,[returned,fee],types);
 assert.equal(day.total,-9200);assert.equal(day.rows.find(r=>r.label==='Возврат выручки').amount,-8000);assert.equal(day.rows.find(r=>r.label==='Возврат вознаграждения').amount,2000);
 assert.equal(day.rows.find(r=>r.group==='unclassified').amount,-300);assert.equal(day.rows.find(r=>r.group==='partners').amount,-300);
 assert.equal(day.rows.reduce((n,r)=>n+r.amount,0),day.total);
});
test('money format, date mismatches and conflicting duplicate accruals fail instead of replacing saved days',()=>{
 assert.throws(()=>summarizeAccruals('2026-11-02',[sale],types),/другую дату/);
 assert.throws(()=>summarizeAccruals(sale.date,[{...sale,total_amount:amount('oops')}],types),/формат/);
 assert.throws(()=>summarizeAccruals(sale.date,[{...sale,total_amount:{amount:'5',currency:'USD'}}],types),/валют/);
 assert.throws(()=>summarizeAccruals(sale.date,[sale,{...sale,total_amount:amount(99)}],types),/разные данные/);
});
test('pagination continues through empty pages with cursors and terminates only at empty last_id',async()=>{
 const calls=[];const pages=[{accruals:[],last_id:'next'},{accruals:[sale],last_id:'last'},{accruals:[sale],last_id:''}];
 const day=await fetchAccrualDay(sale.date,async(op,body)=>{calls.push([op,body]);return pages.shift();},types);
 assert.equal(day.total,6000);assert.deepEqual(calls.map(c=>c[1].last_id),['','next','last']);assert.ok(calls.every(c=>c[1].date===sale.date));
 await assert.rejects(fetchAccrualDay(sale.date,async()=>({accruals:[],last_id:'same'}),types),/повторил/);
 await assert.rejects(fetchAccrualDay(sale.date,async()=>({last_id:''}),types),/Неполный/);
});
test('stop after response prevents committing a partially loaded day',async()=>{
 const controller=new AbortController();
 await assert.rejects(fetchAccrualDay(sale.date,async()=>{controller.abort();return {accruals:[sale],last_id:''};},types,{signal:controller.signal}),{name:'AbortError'});
});
test('calendar grouping uses Monday and actual loaded coverage across month/year boundaries',()=>{
 const dates=dateRange('2025-12-28','2026-01-04');
 const days=[{date:'2025-12-28',count:1,total:100,rows:[{group:'sales',label:'Выручка',amount:100}]},{date:'2026-01-01',count:1,total:200,rows:[{group:'sales',label:'Выручка',amount:200}]}];
 const weeks=analyticsPeriods(dates,days,'weeks');assert.equal(weeks[0].key,'2025-12-29');assert.equal(weeks[0].loaded,1);assert.equal(weeks[0].expected,7);assert.equal(weeks[0].total,200);
 const months=analyticsPeriods(dates,days,'months');assert.equal(months[0].key,'2026-01');assert.equal(months[1].total,100);
 assert.throws(()=>dateRange('2026-02-30','2026-03-01'),/корректный/);assert.throws(()=>dateRange('2025-01-01','2026-01-02'),/366/);
 assert.equal(analyticsPeriods(dates,days,'days').find(p=>p.key==='2026-01-02').loaded,0);
});
test('known service families are separated and unknown fees remain visible',()=>{
 for(const label of ['Обработка отправления Drop-off партнёрами','Упаковка товара партнёрами','Обработка возвратов, отмен и невыкупов партнёрами','Эквайринг','Доставка до места выдачи партнёрами'])assert.equal(feeGroup(label),'partners',label);
 assert.equal(feeGroup('Доставка до места выдачи силами Ozon'),'delivery');assert.equal(feeGroup('Продвижение с оплатой за заказ'),'promotion');assert.equal(feeGroup('Обеспечение материалами для упаковки товара'),'other');
});
test('new Ozon routes use POST and exact body',async()=>{
 const calls=[];const fetcher=async(url,options)=>{calls.push([url,options]);return {ok:true,text:async()=>'{"accruals":[],"last_id":""}'};};
 for(const operation of ['accrualDay','accrualTypes'])await marketRequest('ozon',operation,{ozonClient:'123',ozonKey:'test'},operation==='accrualDay'?{date:sale.date,last_id:''}:{},fetcher);
 assert.ok(calls[0][0].endsWith('/v1/finance/accrual/by-day'));assert.ok(calls[1][0].endsWith('/v1/finance/accrual/types'));assert.equal(calls[0][1].method,'POST');
});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
test('analytics UI loads days, replaces updates, shows periods and isolates Ozon accounts',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');let state={schema:1,accounts:[]},client='123';
 const options={root,getState:()=>state,getCredentials:()=>({ozonClient:client,ozonKey:'test'}),now:()=>new Date('2026-11-01T12:00:00Z'),onOpenApi:()=>{},request:async(market,op)=>op==='accrualTypes'?{accrual_types:[]}:{accruals:[sale],last_id:''},commitDay:async(clientId,day)=>{state={schema:1,accounts:[{clientId,days:[day]}]};return true;}};
 const dispose=mountOzonAnalytics(options);assert.match(root.textContent,/нет сохранённых данных/);
 root.querySelector('#analytics-refresh').click();await tick();await tick();
 assert.match(root.querySelector('[role=status]').textContent,/Готово/);assert.match(root.textContent,/60,00/);assert.equal(state.accounts[0].days.length,1);
 const [turnover,charges]=root.querySelectorAll('.analytics-summary-block');
 assert.deepEqual([...turnover.querySelectorAll('strong,dd')].map(node=>node.textContent.replace(/\s/g,'')),['100,00₽','80,00₽','15','5,00₽']);
 assert.deepEqual([...charges.querySelectorAll('strong,dd')].map(node=>node.textContent.replace(/\s/g,'')),['-40,00₽','-20,00₽','-20,00₽','0,00₽']);
 assert.match(root.querySelector('.analytics-net').textContent,/К выплате за период60,00/);
 delete state.accounts[0].days[0].breakdownVersion;
 root.querySelector('[name="to"]').dispatchEvent(new dom.window.Event('change'));
 assert.match(root.textContent,/дни со старой разбивкой/);
 root.querySelector('#analytics-refresh').click();await tick();await tick();assert.equal(state.accounts[0].days.length,1);
 assert.doesNotMatch(root.textContent,/дни со старой разбивкой/);
 root.querySelector('[data-analytics-mode="weeks"]').click();assert.match(root.textContent,/Неделя с/);assert.match(root.textContent,/неполный итог/);
 client='456';root.querySelector('[data-analytics-mode="days"]').click();assert.match(root.textContent,/нет сохранённых данных/);dispose();dom.window.close();
});
test('failed day leaves cached data intact; navigation cancels before saving pending request',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');let commits=0,resolve;
 const dispose=mountOzonAnalytics({root,getState:()=>null,getCredentials:()=>({ozonClient:'123',ozonKey:'test'}),now:()=>new Date('2026-11-01T12:00:00Z'),onOpenApi:()=>{},request:async(market,op)=>op==='accrualTypes'?{accrual_types:[]}:new Promise(r=>resolve=r),commitDay:async()=>{commits++;return true;}});
 root.querySelector('#analytics-refresh').click();await tick();dispose();resolve({accruals:[sale],last_id:''});await tick();assert.equal(commits,0);dom.window.close();
});
test('full backup preserves financial days, cost-only transfer excludes them, invalid totals are rejected',()=>{
 const day=summarizeAccruals(sale.date,[sale],types),db={schema:1,id:'analytics-backup',products:[blankProduct()],ozonAnalytics:{schema:1,accounts:[{clientId:'123',days:[day]}]}};
 const full=validateDB(createBackupSnapshot(db,'full'));assert.deepEqual(full.ozonAnalytics,db.ozonAnalytics);
 assert.equal(createBackupSnapshot(db,'costs').ozonAnalytics,undefined);
 full.ozonAnalytics.accounts[0].days[0].total++;assert.throws(()=>validateDB(full),/итог аналитики/);
});
test('rate-limit wait can be stopped without saving and failed refresh keeps old day',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root'),day=summarizeAccruals(sale.date,[sale],types);let commits=0;
 const state={schema:1,accounts:[{clientId:'123',days:[day]}]};
 const dispose=mountOzonAnalytics({root,getState:()=>state,getCredentials:()=>({ozonClient:'123',ozonKey:'test'}),now:()=>new Date('2026-11-01T12:00:00Z'),onOpenApi:()=>{},request:async()=>{throw Object.assign(Error('Лимит'),{status:429,retryAfterMs:1000});},commitDay:async()=>{commits++;return true;}});
 root.querySelector('#analytics-refresh').click();await tick();assert.match(root.querySelector('[role=status]').textContent,/частоту/);root.querySelector('[data-analytics-stop]').click();await tick();assert.match(root.querySelector('[role=status]').textContent,/Остановлено/);assert.equal(commits,0);assert.equal(state.accounts[0].days[0],day);assert.equal(root.querySelector('#analytics-refresh').disabled,false);dispose();dom.window.close();
});

test('daily rows are newest first, with expandable articles, missing markers and month totals',()=>{
 const dom=new JSDOM('<div id="root"></div>'),root=dom.window.document.querySelector('#root');
 const first=summarizeAccruals('2026-11-01',[sale],types),last={date:'2026-11-03',updatedAt:'2026-11-03T12:00:00Z',count:0,total:0,rows:[]};
 const dispose=mountOzonAnalytics({root,getState:()=>({accounts:[{clientId:'123',days:[first,last]}]}),getCredentials:()=>({ozonClient:'123'}),now:()=>new Date('2026-11-03T12:00:00Z'),onOpenApi:()=>{},commitDay:async()=>true});
 const table=root.querySelector('table');
 assert.deepEqual([...table.tBodies[0].rows].map(row=>row.dataset.day),['2026-11-03','2026-11-02','2026-11-01']);
 assert.match(table.rows[2].cells[0].textContent,/02\.11\.2026.*Не загружен/);
 assert.match(table.tFoot.textContent,/1–3 ноября 2026/);
 const column=index=>[...table.rows].slice(1).map(row=>row.cells[index].textContent.replace(/\s/g,''));
 assert.deepEqual(column(1),['0,00₽','—','60,00₽','60,00₽*']);
 const toggle=()=>root.querySelector('[data-analytics-group="sales"]');
 toggle().click();
 assert.equal(toggle().getAttribute('aria-expanded'),'true');
 const revenue=[...table.tHead.rows[0].cells].find(cell=>cell.textContent.endsWith('Выручка'));
 assert.deepEqual(column(revenue.cellIndex),['0,00₽','—','80,00₽','80,00₽']);
 assert.deepEqual(column(revenue.cellIndex+1),['0б.','—','15б.','15б.']);
 toggle().click();
 assert.equal(toggle().getAttribute('aria-expanded'),'false');
 assert.doesNotMatch(table.tHead.textContent,/Выручка/);
 root.querySelector('[data-analytics-mode="months"]').click();assert.equal(root.querySelectorAll('thead th').length,3);assert.match(root.querySelector('thead').textContent,/ноябрь 2026/);
 dispose();dom.window.close();
});

test('month selection respects Moscow today and leap years, custom ranges keep separate subtotals',()=>{
 const {window}=new JSDOM('<main/>'),root=window.document.querySelector('main');
 const days=['2024-02-29','2024-03-01'].map((date,i)=>({date,count:1,total:100+i,rows:[{group:'other',label:'Услуга',amount:100+i}]}));
 const close=mountOzonAnalytics({root,getState:()=>({accounts:[{clientId:'1',days}]}),getCredentials:()=>({ozonClient:'1'}),now:()=>new Date('2024-03-01T22:00:00Z')});
 const {month,from,to}=root.querySelector('form').elements;
 const change=(input,value)=>{input.value=value;input.dispatchEvent(new window.Event('change'));};
 const prev=root.querySelector('[data-prev-month]'),next=root.querySelector('[data-next-month]');
 const dates=()=>[...root.querySelectorAll('tr[data-day]')].map(row=>row.dataset.day);
 assert.equal(month.value,'2024-03');
 assert.equal(next.disabled,true);
 assert.deepEqual(dates(),['2024-03-02','2024-03-01']);
 prev.click();
 assert.deepEqual([from.value,to.value],['2024-02-01','2024-02-29']);
 assert.equal(dates().length,29);
 assert.equal(dates()[0],'2024-02-29');
 assert.match(root.querySelector('tfoot').textContent,/февраль 2024/);
 next.click();
 change(from,'2024-02-29');
 assert.equal(month.value,'');
 assert.deepEqual(dates(),['2024-03-02','2024-03-01','2024-02-29']);
 assert.deepEqual([...root.querySelectorAll('tbody .accrual-subtotal')].map(row=>row.cells[1].textContent.replace(/\s/g,'')),['1,01₽*','1,00₽']);
 assert.match(root.querySelector('tbody .accrual-subtotal th').textContent,/1–2 марта 2024/);
 assert.match(root.querySelector('tfoot').textContent,/Всего за период.*2,01/);
 change(month,'2022-01');
 assert.equal(prev.disabled,true);
 assert.equal(dates().length,31);
 close();window.close();
});

test('the top scrollbar follows table scrolling in both directions and hides when all columns fit',()=>{
 const dom=new JSDOM('<div id="root"></div>'),{window}=dom;
 const root=window.document.querySelector('#root');
 const dispose=mountOzonAnalytics({
  root,getState:()=>null,getCredentials:()=>({}),now:()=>new Date('2026-11-10T12:00:00Z'),
  onOpenApi:()=>{},commitDay:async()=>true
 });
 const tableScroll=root.querySelector('.analytics-table-scroll');
 const scrollbar=root.querySelector('.analytics-table-scrollbar');
 Object.defineProperties(tableScroll,{
  clientWidth:{value:600},
  scrollWidth:{get:()=>tableScroll.querySelectorAll('thead th').length>3?1800:600}
 });
 window.dispatchEvent(new window.Event('resize'));
 assert.equal(scrollbar.hidden,false);
 scrollbar.scrollLeft=440;
 scrollbar.dispatchEvent(new window.Event('scroll'));
 assert.equal(tableScroll.scrollLeft,440);
 tableScroll.scrollLeft=900;
 tableScroll.dispatchEvent(new window.Event('scroll'));
 assert.equal(scrollbar.scrollLeft,900);

 root.querySelector('[name="to"]').dispatchEvent(new window.Event('change'));
 assert.equal(tableScroll.scrollLeft,900);
 assert.equal(root.querySelector('.analytics-table-scrollbar'),scrollbar);
 root.querySelector('[data-analytics-mode="months"]').click();
 assert.equal(scrollbar.hidden,true);
 root.querySelector('[data-analytics-mode="days"]').click();
 assert.equal(scrollbar.hidden,false);
 assert.equal(scrollbar.scrollLeft,0);
 dispose();window.close();
});
