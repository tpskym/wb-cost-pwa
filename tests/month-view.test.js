import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {periods,mountMonth,refreshMonth,reconcileDay} from '../month-view.js';
import {mountAnalyticsWorkspace} from '../ozon-analytics-ui.js';

test('Границы недель и полных месяцев по Москве',()=>{
 const [current,previous]=periods('2024-03-01','2024-02',false);
 assert.equal(current.length,29);assert.equal(previous.length,31);
 assert.equal(periods('2024-03-11','2024-03',false)[1].at(-1),'2024-02-10');
 assert.deepEqual(periods('2024-01-03','',true).map(d=>[d[0],d.at(-1)]),[['2023-12-27','2024-01-02'],['2023-12-20','2023-12-26']]);
 assert.equal(periods('2024-01-01','2024-01',false).length,0);
});
const wait=()=>new Promise(resolve=>setTimeout(resolve,5));
test('Переход из аналитики, затраты из журнала не вычитаются повторно, неделя и смена кабинета',async t=>{
 const dom=new JSDOM('<div></div>',{url:'https://example.test/'});
 const root=dom.window.document.querySelector('div');
 const k={ozonClient:'fake',ozonKey:'example'};
 const database={products:[],id:'db',expenses:[{id:'one',date:'2024-02-03',amount:12.34,title:'<i>Доставка</i>'}]};
 const refresh=async({data,dates})=>{
  data.ozonAnalytics.accounts[0].days=dates.map(date=>({date,updatedAt:'2024-04-04T00:00:00Z',buyouts:[],rows:[{label:'Оплата за клик',amount:-100}],total:-100}));
  return {returns:[],errors:[]};
 };
 const dispose=mountAnalyticsWorkspace({root,state:{report:'monthly'},database,getState:()=>null,getWbState:()=>null,getCredentials:()=>k,
  mountMonth:o=>mountMonth({...o,now:()=>new Date('2024-02-03T22:00:00Z'),refresh})});
 t.after(()=>{dispose();dom.window.close();});
 const pick=q=>root.querySelector(q);
 await wait();
 assert.match(pick('[data-summary]').textContent,/3 из 3/);
 assert.match(pick('[data-summary]').textContent,/-3,00/);
 pick('[data-week]').click();await wait();
 assert.match(pick('[data-summary]').textContent,/-7,00/);
 k.ozonClient='other';pick('[data-refresh]').click();await wait();
 assert.equal(pick('[data-cost]'),null);
 assert.match(pick('[data-summary]').textContent,/-7,00/);
});
test('Сбой одной площадки не прерывает другие источники, выкупы и возвраты одним запросом',async()=>{
 const data={wbAnalytics:{accounts:{}},ozonAnalytics:{accounts:[{days:[]}]}};
 const keys={wbToken:'x.'+Buffer.from(JSON.stringify({sid:'10000000-0000-4000-8000-000000000001'})).toString('base64url')+'.x',ozonKey:'x'};
 let calls=0;
 const {returns,errors}=await refreshMonth({data,keys,dates:['2024-01-01'],today:'2024-01-03',getCredentials:()=>keys,signal:new AbortController().signal,
  loaders:o=>({loadOzon:async()=>o.commitDay('',{date:'2024-01-01'}),loadWb:async()=>{throw Error('offline');}}),
  request:async(op,k,b,fn,ctx)=>{calls++;assert.equal(op,'wbReportSales');assert.equal(ctx.dates.at(-1),'2024-01-01');return [];}});
 assert.equal(calls,1);assert.deepEqual(returns,[]);assert.equal(errors.length,1);assert.equal(data.ozonAnalytics.accounts[0].days.length,1);
});
test('Недоступная история Ozon не мешает загрузить новый период',async()=>{
 const data={ozonAnalytics:{accounts:[{days:[]}]}},current=['2024-02-01'],previous=['2024-01-01'];
 const loaded=[];
 const {errors}=await refreshMonth({data,today:'2024-02-03',keys:{ozonKey:'fake'},current,previous,dates:[...previous,...current],
  signal:new AbortController().signal,loaders:o=>({loadOzon:async dates=>{
   loaded.push(dates[0]);if(dates===previous)throw Error('offline');o.commitDay('',{date:dates[0]});
  }})});
 assert.equal(errors.length,1);assert.deepEqual(loaded,[...current,...previous]);
 assert.equal(data.ozonAnalytics.accounts[0].days[0].date,current[0]);
});
test('Позднее списание меняет деньги, проверенные совпадения выкупов остаются только при том же составе',()=>{
 const old={date:'2025-01-02',buyoutRevenue:500,total:500,buyouts:[{sku:'1',posting:'p',quantity:1,paid:500}],refunds:[]};
 const fresh={...old,total:300,buyouts:[{sku:'1',quantity:1,paid:500}]};
 const result=reconcileDay(old,fresh);
 assert.equal(result.total,300);
 assert.equal(result.buyouts[0].posting,'p');
 fresh.buyouts[0].sku='2';
 assert.equal(reconcileDay(old,fresh).buyouts[0].sku,'2');
});
test('Сверка сохраняет свежие цены и номера и не угадывает номер у дублей',()=>{
 const line={sku:'abc',quantity:1,paid:100,posting:'new',sellerAmount:120};
 const old={date:'2024-01-02',buyouts:[{...line,posting:'old',sellerAmount:102}]};
 const fresh={date:old.date,buyouts:[line]};
 assert.deepEqual(reconcileDay(old,fresh).buyouts,[line]);
 const incomplete={...line,posting:''};
 assert.equal(reconcileDay(old,{...fresh,buyouts:[incomplete]}).buyouts[0].sellerAmount,120);
 assert.equal(reconcileDay(old,{...fresh,buyouts:[incomplete,incomplete]}).buyouts[0].posting,'');
});
test('Прямой ответ используется и при отсутствующей копии',()=>{
 const day={date:'2025-01-02',buyouts:[],refunds:[]};
 assert.equal(reconcileDay(undefined,day),day);
 assert.equal(reconcileDay({...day,date:'2025-01-01'},day),day);
});
