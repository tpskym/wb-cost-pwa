import {profitReport,financeCoverage,collectBuyouts,pendingReason} from './daily-finance.js?v=0.2.535';
import {accrualLoaders} from './ozon-analytics-ui.js?v=0.2.535';
import {costItems} from './cost-report.js?v=0.2.535';
import {orderRequest} from './marketplace-orders.js?v=0.2.502';
import {wbSellerId,wbAccrualDays} from './wb-analytics.js?v=0.2.535';
import {dayKey,dateRange} from './ozon-analytics.js?v=0.2.535';

const fields=[
 ['wbCredit','Начисления WB'],['wbHeld','Удержания WB'],
 ['ozonCredit','Начисления Ozon'],['ozonHeld','Удержания Ozon'],
 ['gross','После удержаний'],['cost','Себестоимость выкупов'],['tax','Налог 4%'],['net','Прибыль / убыток']
];
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=n=>n==null?'—':rub.format(n/100);
const tone=n=>n<0?'negative':n>0?'positive':'';
const previousDay=date=>new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
const cells=row=>fields.map(([id])=>`<td class="${id==='net'?tone(row.net):''}">${money(row[id])}</td>`).join('');

export function mountDailyProfit(options){
 const {root,getCredentials,getState,getWbState,database,commitBuyouts,now=()=>new Date(),readSales=orderRequest}=options;
 let today=dayKey(now()),last=previousDay(today);
 let controller,disposed=false,sources=[];
 root.innerHTML=`<section class="panel daily-profit">
  <h1>Прибыль по дням</h1>
  <div class="profit-actions"><label>Месяц<input type="month" min="2022-01" max="${today.slice(0,7)}" value="${last.slice(0,7)}"></label>
   <button type="button" data-prev>Прошлый месяц</button><button type="button" data-this>Текущий месяц</button>
   <button type="button" class="primary" data-load></button><button type="button" data-reload hidden>Обновить весь месяц</button><button type="button" data-stop hidden>Остановить</button></div>
  <p role="status"></p><div data-profit></div>
  <details><summary>Как считается прибыль</summary>
   <p>Из начислений вычитаем удержания обеих подключённых площадок, себестоимость выкупленных товаров по текущим расчётам и 4% от оплаченной цены выкупов. Пополнения баланса WB в штрафах и прочих удержаниях исключены.</p>
   <p>Учитываем завершённые дни по Москве. Прочерк означает, что данных нет. Для WB нужны доступы «Финансы» и «Статистика». Если себестоимость неизвестна, проверьте артикулы и расчёты в «Себестоимости».</p>
  </details></section>`;
 const find=selector=>root.querySelector(selector);
 const month=find('input'),load=find('[data-load]'),stop=find('[data-stop]'),status=find('[role=status]'),view=find('[data-profit]');
 const prev=find('[data-prev]'),current=find('[data-this]'),reload=find('[data-reload]');
 function range(){
  const from=month.value+'-01';
  if(!month.validity.valid||!/^\d{4}-\d{2}$/.test(month.value)||from>today||from<'2022-01-01')return [];
  const next=new Date(from);next.setUTCMonth(next.getUTCMonth()+1);
  const end=previousDay(next.toISOString());
  return from>last?[]:dateRange(from,end<last?end:last);
 }
 function draw(){
  if(disposed)return;
  if(!controller){
   today=dayKey(now());
   last=previousDay(today);
   month.max=today.slice(0,7);
  }
  const dates=range(),credentials=getCredentials(),seller=wbSellerId(credentials.wbToken);
  const keys={...credentials,ozonClient:String(credentials.ozonClient||'')};
  const data={wbAnalytics:{accounts:{[seller]:wbAccrualDays(getWbState(),seller)}},wbBuyouts:database.wbBuyouts?.[seller],
   ozonAnalytics:getState(),unitCosts:costItems(database)};
  sources=financeCoverage(data,keys,{dates});
  const missing=sources.some(s=>s.missing.length);
  load.disabled=!!controller||!sources.length||!dates.length;
  reload.hidden=!missing||!sources.some(s=>s.loaded);
  load.textContent=!sources.some(s=>s.loaded)?'Загрузить месяц':missing?'Догрузить пропуски':'Обновить месяц';
  if(!dates.length||!sources.length){
   view.textContent=!sources.length?'Подключите WB или Ozon в разделе «API и доступы».':month.value===today.slice(0,7)?'Первый итог месяца появится завтра.':'Выберите месяц.';
   return;
  }
  const {rows,totals,covered}=profitReport(data,keys,dates);
  const scope=[keys.wbToken?'WB':'',keys.ozonKey?'Ozon':''].filter(Boolean).join(' + ');
  view.innerHTML=`<div class="profit-total"><span>${scope} · рассчитано дней ${covered} из ${rows.length}</span>
    <strong class="${tone(totals.net)}">${totals.net==null?'Нет итога':(totals.net<0?'Убыток ':'Прибыль ')+money(totals.net)}</strong></div>
   <div class="profit-scroll" tabindex="0" role="region" aria-label="Результаты по дням">
   <table><thead><tr><th scope="col">Дата</th>${fields.map(([,label])=>'<th scope="col">'+label+'</th>').join('')}</tr></thead>
   <tbody>${rows.map(row=>`<tr><th scope="row">${row.day.split('-').reverse().join('.')}</th>${cells(row)}</tr>`+
     (row.net==null?`<tr class="profit-missing"><td colspan="9">${pendingReason(row)}</td></tr>`:'')).join('')}</tbody>
   <tfoot><tr><th scope="row">Итого · ${covered} дн.</th>${cells(totals)}</tr></tfoot></table></div>
   <p>В итог входят только полностью рассчитанные дни. Данные по вчерашний день включительно, по Москве.</p>`;
 }
 const {loadWb,loadOzon}=accrualLoaders({...options,draw});
 async function sales(dates,keys,signal,progress){
  const seller=wbSellerId(keys.wbToken);
  if(!seller)throw Error('Проверьте токен WB.');
  progress('WB · загружаем выкупы…');
  const rows=await readSales('wbReportSales',keys,{dateFrom:dates[0]+'T00:00:00.000',flag:0},
   (url,init)=>fetch(url,{...init,signal:AbortSignal.any([signal,init.signal])}));
  signal.throwIfAborted();
  if(wbSellerId(getCredentials().wbToken)!==seller)throw Error('Кабинет WB изменился.');
  if(!Array.isArray(rows)||rows.length>=80000)throw Error('Неполный ответ по выкупам WB.');
  const result=collectBuyouts(rows,dates.at(-1),dates,database.wbBuyouts?.[seller]);
  if(!result||!await commitBuyouts(seller,result))throw Error('Не удалось сохранить выкупы WB.');
 }
 const changed=()=>{status.textContent='';draw();};
 month.onchange=changed;
 prev.onclick=()=>{month.value=previousDay(today.slice(0,7)+'-01').slice(0,7);changed();};
 current.onclick=()=>{month.value=today.slice(0,7);changed();};
 stop.onclick=()=>controller?.abort();
 load.onclick=()=>sync(false);
 reload.onclick=()=>sync(true);
 async function sync(force){
  if(controller)return;
  draw();
  if(load.disabled)return;
  const plan=sources,dates=range(),keys=getCredentials(),gaps=!force&&plan.some(s=>s.missing.length);
  const errors=[],progress=text=>{if(!disposed)status.textContent=text;};
  controller=new AbortController();
  const {signal}=controller;
  for(const field of [month,prev,current,load,reload])field.disabled=true;
  stop.hidden=false;
  try{
   for(const {id,missing} of plan){
    let selected=gaps?missing:dates;
    if(!selected.length||signal.aborted)continue;
    try{
     if(id==='wb-buyouts'){
      const limit=new Date(Date.parse(today)-89*86400000).toISOString().slice(0,10);
      if(selected[0]<limit)errors.push('Для старых дней нужны сохранённые выкупы WB. Доступна загрузка за последние 90 дней.');
      selected=selected.filter(date=>date>=limit);
      if(!selected.length)continue;
     }
     await ({wb:loadWb,'wb-buyouts':sales,ozon:loadOzon})[id](selected,keys,signal,progress);
    }catch(error){if(!signal.aborted)errors.push(error.message);}
   }
   progress(signal.aborted?'Загрузка остановлена.':errors.join(' '));
  }finally{
   controller=null;
   for(const field of [month,prev,current,reload])field.disabled=false;
   stop.hidden=true;
   draw();
  }
 };
 root.addEventListener('workshop:report-shown',draw);
 draw();
 return ()=>{disposed=true;controller?.abort();root.removeEventListener('workshop:report-shown',draw);};
}
