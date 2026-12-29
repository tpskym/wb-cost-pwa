import {marketRequest} from './marketplace-api.js?v=0.2.392';
import {parseAccrualTypes,fetchAccrualDay,dayKey,dateRange} from './ozon-analytics.js?v=0.2.542';
import {accrualLoaders} from './ozon-analytics-ui.js?v=0.2.601';
import {wbSellerId,wbAccrualDays} from './wb-analytics.js?v=0.2.535';
import {orderRequest} from './marketplace-orders.js?v=0.2.596';
import {collectBuyouts} from './daily-finance.js?v=0.2.546';
import {costItems} from './cost-report.js?v=0.2.598';
import {matchReturns} from './month-returns.js?v=0.2.601';
import {monthResult} from './month-result.js?v=0.2.601';

const offset=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const fmt=d=>d.split('-').reverse().join('.');
const period=days=>fmt(days[0])+' — '+fmt(days.at(-1));
const escape=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=n=>n==null?'—':rub.format(n/100);
const market=m=>m==='wb'?'WB':'Ozon';
const tone=n=>n<0?'negative':n>0?'positive':'';
export function periods(today,month,week){
 const last=offset(today,-1);
 if(week)return [dateRange(offset(last,-6),last),dateRange(offset(last,-13),offset(last,-7))];
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'2022-01'||month+'-01'>last)return [];
 const start=month+'-01',end=offset(offset(start,32).slice(0,7)+'-01',-1);
 const current=dateRange(start,end>last?last:end);
 if(month==='2022-01')return [current,[]];
 const prev=offset(start,-1);
 const before=dateRange(prev.slice(0,7)+'-01',prev);
 return [current,end>last?before.slice(0,current.length):before];
}

// A first overnight copy may predate CPC debits. A direct response may
// omit posting IDs, so preserve the richer matching data for identical sales.
export function reconcileDay(saved,fresh){
 if(!saved||saved.date!==fresh.date||saved.buyoutRevenue!==fresh.buyoutRevenue)return fresh;
 const signature=r=>JSON.stringify([r.sku||r.article,r.quantity,r.paid]);
 const merged={...fresh};
 for(const key of ['buyouts','refunds']){
  if(!Array.isArray(saved[key])||!Array.isArray(fresh[key]))continue;
  const index=new Map(),remaining=new Map();
  for(const row of saved[key]){
   const id=signature(row);
   index.set(id,index.has(id)?null:row);
  }
  for(const row of fresh[key]){
   const id=signature(row);
   remaining.set(id,(remaining.get(id)||0)+1);
  }
  merged[key]=fresh[key].map(row=>{
   const id=signature(row),old=index.get(id);
   if(!old||remaining.get(id)!==1||row.posting&&row.posting!==old.posting||
      row.article&&old.article&&row.article!==old.article)return row;
   return {...row,posting:row.posting||old.posting,article:row.article||old.article};
  });
 }
 return merged;
}
async function checkYesterday(keys,date,signal){
 const call=(op,body)=>marketRequest('ozon',op,keys,body,(url,init)=>fetch(url,{...init,
  signal:AbortSignal.any([signal,init.signal].filter(Boolean))}),{directOnly:true});
 const types=parseAccrualTypes(await call('accrualTypes',{}));
 return fetchAccrualDay(date,call,types,{signal});
}

// Read the Mac's scheduled copies through the same desktop adapters as daily
// profit. Refresh only this view, never replace the user's ledger on a failure.
export async function refreshMonth({data,keys,dates,current=dates,previous=[],signal,getCredentials,progress,today,loaders=accrualLoaders,request=orderRequest,verify=checkYesterday}){
 const errors=[],seller=wbSellerId(keys.wbToken);
 let returns=null;
 const io=loaders({getCredentials,draw:()=>{},commitDay:(_,row)=>{
  const a=data.ozonAnalytics.accounts[0];
  a.days=a.days.filter(x=>x.date!==row.date).concat(row);
  return true;
 },commitWbDays:(_,days,rows)=>{
  const fresh=new Set(rows.map(r=>r.date));
  data.wbAnalytics.accounts[seller]=data.wbAnalytics.accounts[seller].filter(x=>!fresh.has(x.date)).concat(rows);
  if(days.some(d=>!fresh.has(d)))errors.push('WB вернул не все финансовые дни. Для части дат возможны сохранённые значения.');
  return true;
 }});
 async function read(name,fn){
  try{await fn();}catch(e){if(signal.aborted)throw e;errors.push(name+' · обновить не удалось. Проверьте доступ и повторите загрузку.');}
 }
 const jobs=[];
 if(keys.ozonKey)jobs.push((async()=>{
  await read('Ozon',()=>io.loadOzon(current,keys,signal,progress));
  const yesterday=offset(today,-1);
  if(current.includes(yesterday)&&!signal.aborted)await read('Сверка вчерашних начислений Ozon',async()=>{
   const account=data.ozonAnalytics.accounts[0];
   const saved=account.days.find(x=>x.date===yesterday);
   if(saved&&Date.now()-Date.parse(saved.updatedAt)<3600000)return;
   const fresh=await verify(keys,yesterday,signal);
   signal.throwIfAborted();
   if(fresh.date!==yesterday||saved?.count&&!fresh.count)throw Error('Неполный день');
   account.days=account.days.filter(x=>x.date!==yesterday).concat(reconcileDay(saved,fresh));
  });
  if(previous.length&&!signal.aborted)await read('Ozon за прошлый период',()=>io.loadOzon(previous,keys,signal,progress));
 })());
 if(keys.wbToken){
  jobs.push(read('Начисления WB',()=>io.loadWb(dates,keys,signal,progress)));
  jobs.push(read('Выкупы WB',async()=>{
   const limit=offset(today,-89),from=dates[0];
   const start=from<limit?from:[limit,offset(from,-21),'2022-01-01'].sort().at(-1);
   const days=dateRange(start,dates.at(-1));
   const rows=await request('wbReportSales',keys,{dateFrom:start+'T00:00:00.000',flag:0},
    (url,init)=>fetch(url,{...init,signal:AbortSignal.any([signal,init.signal].filter(Boolean))}),{dates:days,signal});
   if(!rows.liveAt&&start<limit)throw Error('История WB неполная.');
   const matches=matchReturns(rows,days);
   const sales=collectBuyouts(rows,days.at(-1),days);
   if(!sales)throw Error('Неполные выкупы');
   data.wbBuyouts=sales;
   returns=matches;
  }));
 }
 await Promise.all(jobs);
 signal.throwIfAborted();
 return {returns,errors};
}

function table(headers,rows){
 return '<div class="profit-scroll" tabindex="0"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+x+'</td>':'<th scope="row">'+x+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function headline(label,n){
 return '<div><span>'+label+'</span><strong class="'+tone(n)+'">'+money(n)+'</strong></div>';
}
function breakdown(report){
 const cols=['wb','ozon','total'].filter(k=>report[k]);
 const lines=[['Выкупы за вычетом возвратов','quantity'],['Учтено возвратов','refunds'],['Начисления','credit'],['Удержания','held'],
 ['После удержаний','gross'],['Себестоимость','cost'],['Расчётный налог','tax'],['Итог','net'],['На один выкуп','perUnit']];
 const html=table(['Показатель',...cols.map(k=>k==='total'?'Всего':market(k))],lines.map(([label,key])=>[label,...cols.map(k=>{
  const n=report[k][key];

  return ['quantity','refunds'].includes(key)?n??'—':money(n);
 })]));
 const o=report.ozon,w=report.wb;
 return html+(o&&o.net!=null?'<h3>Продвижение Ozon</h3><div class="profit-total">'+headline('До расходов на продвижение',o.beforeAds)+headline('Списано за продвижение',o.ads)+headline('В том числе за клики',o.cpc)+headline('После продвижения',o.net)+'</div><p>Денежные списания уже входят в удержания. Бонусы повторно не вычитаются.</p>':'')+
 (w&&w.net!=null?'<h3>Подписка и корректировки WB</h3><p>Корректировка вознаграждения WB за период <b>'+money(w.adjustment)+'</b>. Если она целиком относится к подписке, без неё итог WB составил бы <b>'+money(w.net-w.adjustment)+'</b>, общий итог <b>'+money(report.total.net-w.adjustment)+'</b>.</p><p>В фактическом результате удержание сохранено. WB не выделяет здесь отдельно подписку и рекламные расходы. По окончании подписки будущие платежи не добавляются вручную.</p>':'');
}
function detail(r){
 const charges=r.charges.map(x=>[fmt(x.day),market(x.market),escape(x.label),money(x.amount)]);
 const items=r.items.slice().sort((a,b)=>a.net-b.net).map(x=>[escape(x.article),market(x.market),x.quantity,money(x.cost),money(x.perUnit),money(x.net)]);
 return '<details><summary>Удержания по убыванию суммы · '+charges.length+'</summary>'+
 table(['Дата','Площадка','Статья','Сумма'],charges)+'</details><details><summary>Оценка по артикулам · '+items.length+'</summary>'+
 '<p>По каждой площадке сумму после удержаний и налога распределяем по ценам продавца. При неполных ценах используем количество выкупов. Затем вычитаем себестоимость каждого артикула. Это оценка, точные расходы конкретного товара могут отличаться.</p>'+
 table(['Артикул','Площадка','Штук','Себестоимость','На выкуп','Прибыль'],items)+'</details>';
}

export function mountMonth({root,database,getCredentials,getState,getWbState,now=()=>new Date(),refresh=refreshMonth}){
 const find=s=>root.querySelector(s);
 const clock=()=>dayKey(now());
 const lastMonth=()=>offset(clock(),-1).slice(0,7);
 root.innerHTML=`<section class="panel daily-profit month-result">
  <h1>Финансовый результат за месяц</h1>
  <div class="profit-actions">
   <label>Месяц<input type="month" min="2022-01" value="${lastMonth()}" max="${lastMonth()}"></label>
   <button type="button" data-month aria-pressed="true">За месяц</button>
   <button type="button" data-week aria-pressed="false">Последние 7 дней</button>
   <button type="button" class="primary" data-refresh>Обновить</button>
  </div>
  <p role="status"></p><div data-summary></div>
  <div data-details></div>
  <details><summary>Как считается результат</summary>
   <p>По вчерашний день включительно по Москве. В расчёт входят все каналы продаж. Из начислений вычитаем удержания, текущую расчётную себестоимость выкупов и расчётный налог 4% от оплаты покупателей.</p>
   <p>Сопоставленные возвраты считаются пригодными для повторной продажи. У WB восстанавливаем себестоимость и уменьшаем налог в день возврата, у Ozon корректируем день продажи. Денежное сторно остаётся на дате начисления. В «Прибыли по дням» поправка WB не применяется.</p>
   <p>Источники обновляются при открытии и ежедневно при просмотре. Для текущего месяца сравниваем столько же закрытых дней предыдущего месяца, если они есть. Завершённые месяцы сравниваем целиком.</p>
  </details></section>`;
 const input=find('input'),status=find('[role=status]'),summary=find('[data-summary]'),detailBox=find('[data-details]');
 let week=false,controller,disposed=false,loadedDay='',follow=true;
 const win=root.ownerDocument.defaultView;
 function stop(){controller?.abort();}
 async function update(){
  stop();
  const task=controller=new AbortController(),signal=task.signal;
  const today=loadedDay=clock();
  input.max=lastMonth();
  if(follow)input.value=lastMonth();
  input.disabled=week;
  for(const el of [summary,detailBox,status])el.replaceChildren();
  find('[data-week]').setAttribute('aria-pressed',String(week));
  find('[data-month]').setAttribute('aria-pressed',String(!week));
  const [current,previous]=periods(today,input.value,week);
  const credentials=getCredentials(),keys={...credentials,ozonClient:String(credentials.ozonClient||'')};
  if(!current){status.textContent='Выберите месяц с закрытыми днями.';return;}
  if(!keys.wbToken&&!keys.ozonKey){status.textContent='Подключите WB или Ozon.';return;}
  const seller=wbSellerId(keys.wbToken);
  if(keys.wbToken&&!seller){status.textContent='Проверьте доступ WB.';return;}
  function active(){
   if(disposed||signal.aborted)return false;
   const live=getCredentials();
   if(keys.wbToken!==live.wbToken||keys.ozonKey!==live.ozonKey||keys.ozonClient!==String(live.ozonClient||'')){
    task.abort();summary.replaceChildren();detailBox.replaceChildren();
    status.textContent='Кабинет изменился. Обновите отчёт.';return false;
   }
   return true;
  }
  const dates=[...previous,...current];
  if(week)find('h1').textContent='Финансовый результат за 7 дней';
  else find('h1').textContent='Финансовый результат за месяц';
  const account=getState()?.accounts?.find(a=>a.clientId===keys.ozonClient);
  const data={unitCosts:costItems(database),wbAnalytics:{accounts:{[seller]:wbAccrualDays(getWbState(),seller)}},
   wbBuyouts:database.wbBuyouts?.[seller],ozonAnalytics:{accounts:[{clientId:keys.ozonClient,days:[...(account?.days||[])]}]}};
  const progress=t=>{if(active())status.textContent=t;};
  progress('Проверяем начисления, выкупы и возвраты…');
  const {returns,errors}=await refresh({data,keys,dates,current,previous,signal,getCredentials,progress,today});
  if(!active())return;
  function paint(){
   if(!active())return;
   const r=monthResult(data,keys,current,returns);
   const prior=previous.length?monthResult(data,keys,previous,returns):null;
   const list=[...errors,...r.warnings];
   if(data.unitCosts.partial)list.push('У части каталога не все параметры себестоимости заполнены.');
   const ok=r.complete&&!errors.length;
   const diff=ok&&prior?.complete;
   const labels=['total','wb','ozon'].filter(m=>r[m]);
   const names={total:'Всего',wb:'WB',ozon:'Ozon'};
   const comparison=prior?'<h3>Сравнение прибыли</h3>'+table(['Площадка',period(previous),period(current),'Изменение'],labels.map(m=>[names[m],money(prior[m].net),money(r[m].net),diff?money(r[m].net-prior[m].net):'—']))+
    (!diff?'<p>Сравнение предварительное. За прошлый период учтено '+prior.covered+' из '+prior.days+' дн. '+escape(prior.warnings.join(' '))+'</p>':''):'';
   summary.innerHTML='<h2>'+period(current)+'</h2><p>'+ (ok?'Учтено ':'Предварительно · ')+r.covered+' из '+r.days+' дн.</p>'+
    list.map(t=>'<p class="negative">'+escape(t)+'</p>').join('')+
    '<div class="profit-total">'+labels.map(m=>headline(names[m],r[m].net)).join('')+'</div>'+
    breakdown(r)+comparison;
   detailBox.innerHTML=detail(r);
  }
  progress('Проверено '+now().toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК');
  paint();
 }
 function run(){update().catch(e=>{if(!disposed&&e.name!=='AbortError')status.textContent='Не удалось рассчитать отчёт. Проверьте источники и повторите обновление.';});}
 input.onchange=()=>{follow=false;week=false;run();};
 find('[data-month]').onclick=()=>{week=false;run();};
 find('[data-week]').onclick=()=>{week=true;run();};
 find('[data-refresh]').onclick=run;
 root.addEventListener('workshop:report-shown',run);
 const timer=win.setInterval(()=>{if(!root.closest('[hidden]')&&clock()!==loadedDay)run();},60000);
 run();
 return ()=>{disposed=true;stop();win.clearInterval(timer);root.removeEventListener('workshop:report-shown',run);};
}
