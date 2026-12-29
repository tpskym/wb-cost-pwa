import {tableProductPhoto,bindTablePhotos} from './marketplace-metrics.js?v=0.2.392';
import {profitReport,financeCoverage,financeUpdates,collectBuyouts,pendingReason,ozonPaid} from './daily-finance.js?v=0.2.546';
import {accrualLoaders} from './ozon-analytics-ui.js?v=0.2.542';
import {costItems,ledgerProducts} from './cost-report.js?v=0.2.598';
import {orderRequest} from './marketplace-orders.js?v=0.2.546';
import {wbSellerId,wbAccrualDays,wbReportWait} from './wb-analytics.js?v=0.2.535';
import {dayKey,dateRange} from './ozon-analytics.js?v=0.2.542';

const fields=[
 ['wbCredit','Начисления WB'],['wbHeld','Удержания WB'],
 ['ozonCredit','Начисления Ozon'],['ozonHeld','Удержания Ozon'],
 ['gross','После удержаний'],['cost','Себестоимость выкупов'],['tax','Налог 4%'],['wbNet','Итог WB'],['ozonNet','Итог Ozon'],['net','Прибыль / убыток']
];
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=n=>n==null?'—':rub.format(n/100);
const tone=n=>n<0?'negative':n>0?'positive':'';
const previousDay=date=>new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
const firstSalesDay=today=>new Date(Date.parse(today)-89*86400000).toISOString().slice(0,10);
const shortDate=day=>day.split('-').reverse().join('.');
const escapeText=value=>String(value).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const quantity=n=>n==null?'—':n+' шт.';
const addQuantity=(a,b)=>a==null||b==null?null:a+b;
const markets={wb:'WB',ozon:'Ozon'};
const creditFields={wbCredit:'wb',ozonCredit:'ozon'};

function cells(row){
 return fields.map(([id,title])=>{
  const market=creditFields[id];
  if((id==='cost'&&row.buyouts)||(market&&row[id]!=null)){
   const label=row.day?shortDate(row.day):'итог за месяц';
   const text=row[id]==null?'Подробнее':money(row[id]);
   const key=row.day??'month';
   const action=market?`data-credit="${market}" data-period="${key}"`:`data-buyouts="${key}"`;
   return `<td class="profit-cost"><button type="button" ${action} aria-haspopup="dialog"
    aria-label="${title} · ${label} · ${text}">${text}</button></td>`;
  }
  return `<td class="${id==='net'||id.endsWith('Net')?tone(row[id]):''}">${money(row[id])}</td>`;
 }).join('');
}

function groupBuyouts(buyouts,bySale){
 const groups=new Map();
 for(const {market,article,sku,quantity,price,sellerAmount,calculated,points} of buyouts){
  const unit=bySale?(sellerAmount!=null&&quantity?sellerAmount/quantity:null):price;
  // An unidentified line must not get merged with another unknown product.
  const key=article||sku?JSON.stringify([article||null,article?null:sku,unit]):Symbol();
  const item=groups.get(key)??{article,sku,price:unit,count:0,amount:0,points:0,markets:new Map()};
  item.count=addQuantity(item.count,quantity);
  item.points+=points;
  item.calculated||=calculated;
  // Keep the original line amount intact when the unit price needs rounding.
  const amount=bySale?sellerAmount:price!=null&&quantity!=null?price*quantity:null;
  item.amount=item.amount!=null&&Number.isSafeInteger(amount)&&Number.isSafeInteger(item.amount+amount)?item.amount+amount:null;
  const previous=item.markets.has(market)?item.markets.get(market):0;
  item.markets.set(market,addQuantity(previous,quantity));
  groups.set(key,item);
 }
 return [...groups.values()].sort((a,b)=>(b.amount??-1)-(a.amount??-1));
}

function samePurchases(before,after){
 if(before.length!==after.length)return false;
 // An import may fill gaps, but must preserve each known price even for
 // duplicate items and for days with only some prices already present.
 const counts=new Map();
 function record({article,sku,quantity,paid,sellerAmount},delta){
  const line=[article||'',sku||'',quantity];
  const add=parts=>{
   const key=JSON.stringify(parts);
   counts.set(key,(counts.get(key)??0)+delta);
  };
  add(line);
  if(paid!=null)add([...line,'paid',paid]);
  if(sellerAmount>0)add([...line,'seller',sellerAmount]);
 }
 for(const item of after)record(item,1);
 for(const item of before)record(item,-1);
 return [...counts.values()].every(count=>count>=0);
}

function showBuyouts(dialog,row,database,period,credit){
 const products=ledgerProducts(database);
 const names=new Map(),bySku=new Map();
 for(const product of products){
  const article=product.sku.trim();
  for(const id of product.skus)bySku.set(String(id),bySku.has(String(id))?null:article);
  if(article)names.set(article,names.has(article)?null:product.name?.trim());
 }
 const items=groupBuyouts(credit?credit.buyouts:row.buyouts,!!credit);
 const count=items.reduce((sum,item)=>addQuantity(sum,item.count),0);
 const title=credit?'Начисления '+markets[credit.market]:'Себестоимость выкупов';
 const ozon=credit?.market==='ozon';
 const priceLabel=credit?(ozon?'Предельная цена':'Цена продавца'):'За штуку';
 const lines=items.map(({article,sku,markets:counts,count,price,amount,points,calculated})=>{
  if(!article&&counts.has('ozon'))article=bySku.get(String(sku));
  const name=names.get(article);
  const title=name||article||(sku?'SKU Ozon '+sku:'Товар без артикула');
  const split=[...counts].map(([market,n])=>markets[market]+' · '+quantity(n)).join('  /  ');
  const unit=price==null?'<span>'+(credit?'—':'Не задана')+'</span>':(Number.isInteger(price)?'':'≈ ')+money(price);
  const product=name&&products.find(p=>p.sku.trim()===article);
  const photo=product?.id?tableProductPhoto({sku:article},product,credit?.market):'';
  return `<tr><th scope="row">${photo}${escapeText(title)}
    ${name&&name!==article?`<small>Арт. ${escapeText(article)}</small>`:''}
    ${credit?'':`<small>${split}</small>`}
    ${ozon&&points?`<small>Баллы за скидки · ${money(points)}</small>`:''}
    ${ozon&&calculated?'<small>Цена рассчитана с учётом баллов</small>':''}</th>
   <td data-label="Количество">${quantity(count)}</td>
   <td data-label="${priceLabel}">${unit}</td>
   <td data-label="Сумма">${money(amount)}</td></tr>`;
 }).join('');
 const incomplete=credit?.missing.length>0;
 const total=credit?(incomplete?null:items.reduce((sum,item)=>sum+item.amount,0)):row.cost;
 const note=ozon?'Предельная цена за штуку на дату продажи, до скидок Ozon. '+(items.some(item=>item.points)?'Баллы за скидки уже учтены в цене. ':'')+'Начисления могут включать другие операции.':
  'Цена за штуку на дату продажи после скидки продавца, до скидки WB. Финансовые начисления WB могут отличаться по сумме и дате.';
 dialog.setAttribute('aria-label',title);
 dialog.innerHTML=`<div class="buyout-heading"><div><h2>${title}</h2><p>${period}</p></div>
   <button type="button" autofocus>Закрыть</button></div>
   ${credit?`<div class="buyout-credit"><span>Начислено ${markets[credit.market]}</span><strong>${money(row[credit.market+'Credit'])}</strong></div>`:''}
   ${row.refundNote&&(!credit||ozon)?`<p>${row.refundNote}</p>`:''}
   ${lines?`<div class="buyout-list" tabindex="0" role="region" aria-label="Выкупленные товары">
    <table><thead><tr><th scope="col">Товар</th><th scope="col">Количество</th><th scope="col">${priceLabel}</th><th scope="col">Сумма</th></tr></thead>
    <tbody>${lines}</tbody></table></div>`:incomplete?'':'<p>За этот период выкупов не было.</p>'}
   ${!credit&&row.cost==null?`<p class="buyout-warning">${escapeText(row.costLabel)}</p>`:''}
   ${incomplete?`<div class="buyout-reload"><p class="buyout-warning">Нет цен продавца за ${credit.missing.length} дн.</p>
    <button type="button" data-reload-prices ${credit.reload?'':'disabled'}>Загрузить цены ${markets[credit.market]}</button></div>`:''}
   <div class="buyout-total">${credit?(ozon?'По предельной цене':'По цене продавца'):'Итого'} <span>${quantity(credit?.missingItems?null:count)}</span><strong>${money(total)}</strong></div>
   ${credit?`<div class="buyout-credit buyout-base"><span>Оплачено покупателями · база для 4%</span><strong>${money(credit.taxBase)}</strong></div>
     <p>${note}</p>`:''}`;
 dialog.querySelector('button').onclick=()=>dialog.close();
 if(incomplete)dialog.querySelector('[data-reload-prices]').onclick=credit.reload;
 dialog.showModal();
 bindTablePhotos(dialog,{id:database.id,products});
}

export function wbSalesLoader({database,getCredentials,commitBuyouts,draw,now=()=>new Date(),readSales=orderRequest,wait=wbReportWait}){
 return async function sales(dates,keys,signal,progress,pricesOnly=false){
  const seller=wbSellerId(keys.wbToken);
  if(!seller)throw Error('Проверьте токен WB.');
  function checkRequest(){
   signal.throwIfAborted();
   if(wbSellerId(getCredentials().wbToken)!==seller)throw Error('Кабинет WB изменился.');
   // A retry across Moscow midnight can push the oldest day out of the feed.
   if(dates[0]<firstSalesDay(dayKey(now())))throw Error('В Москве наступил новый день. Период выкупов WB изменился. Повторите догрузку.');
  }
  const started=dayKey(now());
  const filter={dateFrom:dates[0]+'T00:00:00.000',flag:0};
  let rows;
  for(let attempt=0;;attempt++){
   checkRequest();
   progress(`WB · загружаем выкупы за ${dates.length} дн.…`);
   try{
    rows=await readSales('wbReportSales',keys,filter,
     (url,init)=>fetch(url,{...init,signal:AbortSignal.any([signal,init.signal])}),{dates,signal});
    break;
   }catch(error){
    const delay=error.retryAfterMs||61000;
    if(error.noRetry||error.status!==429||attempt>=2||delay>65000)throw error;
    progress(`WB ограничил частоту запросов. Повторим загрузку выкупов через ${Math.ceil(delay/1000)} сек.`);
    await wait(delay,signal);
   }
  }
  checkRequest();
  if(dates.includes(started)&&started!==dayKey(now()))throw Error('Сменился день по Москве. Обновите выкупы ещё раз.');
  if(!Array.isArray(rows)||rows.length>=80000)throw Error('Неполный ответ по выкупам WB.');
  const result=collectBuyouts(rows,dates.at(-1),dates,database.wbBuyouts?.[seller]);
  if(result&&dates.includes(started)){
   result.preview=result.days.find(d=>d.day===started);
   result.days=result.days.filter(d=>d.day<started);
   result.day=previousDay(started);
  }
  if(pricesOnly&&result){
   const saved=database.wbBuyouts?.[seller];
   for(const old of saved?.days??(saved?[saved]:[])){
    if(dates.includes(old.day)&&old.items?.length&&!samePurchases(old.items,result.days.find(item=>item.day===old.day).items)){
     throw Error(`Выкупы WB за ${shortDate(old.day)} изменились. Старые данные сохранены. Обновите месяц для сверки.`);
    }
   }
  }
  if(!result||!await commitBuyouts(seller,result))throw Error('Не удалось сохранить выкупы WB.');
  draw();
 }
}

export function mountDailyProfit(options){
 const {root,getCredentials,getState,getWbState,database,now=()=>new Date()}=options;
 let today=dayKey(now()),last=previousDay(today);
 let controller,disposed=false,sources=[],updates;
 root.innerHTML=`<section class="panel daily-profit">
  <h1>Прибыль по дням</h1>
  <div class="profit-actions"><label>Месяц<input type="month" min="2022-01" max="${today.slice(0,7)}" value="${last.slice(0,7)}"></label>
   <button type="button" data-prev>Прошлый месяц</button><button type="button" data-this>Текущий месяц</button>
  </div>
  <div class="profit-actions">
   <button type="button" class="primary" data-yesterday>Обновить вчера</button>
   <button type="button" data-since>С последнего обновления</button>
   <button type="button" data-load></button><button type="button" data-reload hidden>Обновить весь месяц</button><button type="button" data-stop hidden>Остановить</button></div>
  <p role="status"></p><div data-profit></div>
  <dialog class="buyout-costs" aria-label="Себестоимость выкупов"></dialog>
  <details><summary>Как считается прибыль</summary>
   <p>Из начислений вычитаем удержания обеих подключённых площадок, себестоимость выкупленных товаров по текущим расчётам и расчётный налог. Пополнения баланса WB в штрафах и прочих удержаниях исключены.</p>
   <p>Для оценки НПД берём 4% от оплаты покупателей после скидок, до вычета комиссий. Баллы за скидки Ozon к оплате не прибавляем. Округляем налог за день по обеим площадкам вместе. В расшифровке начислений можно сравнить сумму по ценам продавца с базой для 4%. Возвраты и выкупы самим WB сверяйте по документам в разделе «Налоги».</p>
   <p>При совпадении возврата Ozon с выкупом считаем товар пригодным для повторной продажи. Убираем его себестоимость и оплату покупателя в день продажи. Денежное сторно и логистика остаются в отчёте Ozon на дату операции. Повреждения и списания требуют отдельной сверки.</p>
   <p>Дни сохраняются на устройстве. «Обновить вчера» запрашивает вчерашнюю дату заново. «С последнего обновления» загружает недостающие дни по каждому источнику, включая выкупы за дни с уже загруженными начислениями WB. Выкупы WB доступны за последние 90 дней, включая сегодня. Для первого заполнения выберите месяц.</p>
   <p>Учитываем завершённые дни по Москве. Прочерк означает, что данных нет. Для WB нужны доступы «Финансы» и «Статистика». Если себестоимость неизвестна, проверьте артикулы и расчёты в «Себестоимости».</p>
  </details></section>`;
 const find=selector=>root.querySelector(selector);
 const month=find('input'),load=find('[data-load]'),stop=find('[data-stop]'),status=find('[role=status]'),view=find('[data-profit]');
 const prev=find('[data-prev]'),current=find('[data-this]'),reload=find('[data-reload]');
 const yesterday=find('[data-yesterday]'),since=find('[data-since]');
 const dialog=find('.buyout-costs');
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
  updates=financeUpdates(data,keys,last,{backfillWbBuyouts:true});
  yesterday.disabled=!!controller||!sources.length;
  since.disabled=yesterday.disabled||!updates.dates.length;
  since.textContent=updates.dates.length?'С последнего обновления · '+updates.dates.length+' дн.':'С последнего обновления · нет новых дней';
  const missing=sources.some(s=>s.missing.length);
  load.disabled=!!controller||!sources.length||!dates.length;
  reload.hidden=!missing||!sources.some(s=>s.loaded);
  load.textContent=!sources.some(s=>s.loaded)?'Загрузить месяц':missing?'Догрузить пропуски':'Обновить месяц';
  if(!dates.length||!sources.length){
   view.textContent=!sources.length?'Подключите WB или Ozon в разделе «API и доступы».':month.value===today.slice(0,7)?'Первый итог месяца появится завтра.':'Выберите месяц.';
   return;
  }
  const {rows,totals,covered,coverage}=profitReport(data,keys,dates,{includeBuyouts:true});
  const scope=[keys.wbToken?'WB':'',keys.ozonKey?'Ozon':''].filter(Boolean).join(' + ');
  const box=(label,key,count)=>`<div><span>${label} · ${count} из ${rows.length} дн.</span>
    <strong class="${tone(totals[key])}">${totals[key]==null?'Нет итога':(totals[key]<0?'Убыток ':totals[key]>0?'Прибыль ':'Итог ')+money(totals[key])}</strong></div>`;
  view.innerHTML=`<div class="profit-total">
    ${box(scope,'net',covered)}
    ${keys.wbToken&&keys.ozonKey?box('Wildberries','wbNet',coverage.wbNet)+box('Ozon','ozonNet',coverage.ozonNet):''}</div>
   ${rows.some(row=>row.refundPending)?'<p>Итог предварительный · проверьте возвраты Ozon.</p>':''}
   <div class="profit-scroll" tabindex="0" role="region" aria-label="Результаты по дням">
   <table><thead><tr><th scope="col">Дата</th>${fields.map(([,label])=>'<th scope="col">'+label+'</th>').join('')}</tr></thead>
   <tbody>${rows.map(row=>`<tr><th scope="row">${shortDate(row.day)}</th>${cells(row)}</tr>`+
     (row.refundNote?`<tr class="profit-missing"><td colspan="${fields.length+1}"><span>${row.refundNote}</span></td></tr>`:'')+
     (row.net==null?`<tr class="profit-missing"><td colspan="${fields.length+1}">${pendingReason(row)}</td></tr>`:'')).join('')}</tbody>
   <tfoot><tr><th scope="row">Итого</th>${cells(totals)}</tr></tfoot></table></div>
   <p>Нажмите на начисления, чтобы увидеть товары, цену продавца WB или предельную цену Ozon. Нажмите на себестоимость выкупов, чтобы посмотреть затраты по товарам.</p>
   <p>Итог каждой площадки включает её рассчитанные дни. Общий итог — только дни с полными данными всех подключённых площадок. Данные по вчерашний день включительно, по Москве.</p>`;
  if(keys.ozonKey)options.showBonuses?.(view,dates,getCredentials);
  view.querySelector('.profit-scroll').onclick=event=>{
   const button=event.target.closest('[data-buyouts],[data-credit]');
   if(!button)return;
   const {credit:market}=button.dataset;
   const day=button.dataset.buyouts??button.dataset.period;
   const row=day==='month'?totals:rows.find(item=>item.day===day);
   const period=row.day?shortDate(row.day):`${shortDate(dates[0])} – ${shortDate(dates.at(-1))} · учтено ${covered} из ${rows.length} дн.`;
   if(!market)return showBuyouts(dialog,row,database,period);
   const selected=row.day?[row]:rows.filter(item=>item.net!=null);
   const items=item=>item.purchases[market];
   const buyouts=selected.flatMap(item=>items(item)??[]);
   const taxBase=selected.every(item=>item.taxBases[market]!=null)?selected.reduce((sum,item)=>sum+item.taxBases[market],0):null;
   const missing=selected.filter(item=>!items(item)||items(item).some(sale=>sale.sellerAmount==null)).map(item=>item.day).sort();
   const reload=async()=>{
    dialog.close();
    const sameAccount=()=>market==='wb'?wbSellerId(getCredentials().wbToken)===seller:String(getCredentials().ozonClient)===keys.ozonClient;
    if(!sameAccount()){
     status.textContent='Кабинет изменился. Откройте расшифровку заново.';
     draw();
     return;
    }
    const ok=await sync('prices',{id:market==='wb'?'wb-buyouts':'ozon',missing});
    if(ok&&!disposed&&!dialog.open&&!root.closest('[hidden]')&&sameAccount()){
     view.querySelector(`[data-credit="${market}"][data-period="${day}"]`)?.click();
    }
   };
   showBuyouts(dialog,row,database,period,{market,buyouts,taxBase,missing,missingItems:selected.some(item=>!items(item)),reload:controller?null:reload});
  };
 }
 const {loadWb,loadOzon}=accrualLoaders({...options,draw});
 const {loadOzon:loadOzonPrices}=accrualLoaders({...options,draw,commitDay:(clientId,fresh)=>{
  const saved=getState()?.accounts?.find(account=>account.clientId===clientId)?.days.find(day=>day.date===fresh.date);
  const paid=saved?.buyoutRevenue??(saved?.buyouts&&ozonPaid(saved));
  const reversed=day=>day?.rows?.find(row=>row.group==='returns'&&row.label==='Возврат выручки')?.amount??0;
  if(!saved||reversed(saved)!==reversed(fresh)||saved.count&&!fresh.count||saved.buyouts&&!samePurchases(saved.buyouts,fresh.buyouts)||
     paid!=null&&paid!==fresh.buyoutRevenue){
   throw Error(`Выкупы Ozon за ${shortDate(fresh.date)} изменились. Старые данные сохранены. Обновите день в «Начислениях WB и Ozon».`);
  }
  // Price-only imports must not replace the rest of the saved financial report.
  return options.commitDay(clientId,{...saved,buyouts:fresh.buyouts,buyoutRevenue:fresh.buyoutRevenue,refunds:fresh.refunds});
 }});
 const sales=wbSalesLoader({...options,draw});
 const changed=()=>{status.textContent='';draw();};
 month.onchange=changed;
 prev.onclick=()=>{month.value=previousDay(today.slice(0,7)+'-01').slice(0,7);changed();};
 current.onclick=()=>{month.value=today.slice(0,7);changed();};
 stop.onclick=()=>controller?.abort();
 load.onclick=()=>sync('month');
 reload.onclick=()=>sync('all');
 yesterday.onclick=()=>sync('yesterday');
 since.onclick=()=>sync('since');
 async function sync(mode,priceRequest){
  if(controller)return;
  draw();
  const incremental=mode==='since',single=mode==='yesterday';
  if(!sources.length||incremental&&!updates.dates.length||!single&&!incremental&&load.disabled)return;
  const plan=priceRequest?[priceRequest]:incremental?updates.sources:sources,dates=single?[last]:incremental?updates.dates:range(),keys=getCredentials();
  const gaps=!!priceRequest||incremental||mode==='month'&&plan.some(s=>s.missing.length);
  if(single||incremental)month.value=dates.at(-1).slice(0,7);
  const errors=[],progress=text=>{if(!disposed)status.textContent=text;};
  controller=new AbortController();
  const {signal}=controller;
  for(const field of [month,prev,current,load,reload,since,yesterday])field.disabled=true;
  stop.hidden=false;
  try{
   for(const {id,missing} of plan){
    let selected=gaps?missing:dates;
    if(!selected.length||signal.aborted)continue;
    try{
     if(id==='wb-buyouts'){
      const limit=firstSalesDay(today);
      if(selected[0]<limit)errors.push('Для старых дней нужны сохранённые выкупы WB. Доступна загрузка за последние 90 дней.');
      selected=selected.filter(date=>date>=limit);
      if(!selected.length)continue;
     }
     if(id==='wb-buyouts')await sales(selected,keys,signal,progress,!!priceRequest);
     else await (id==='wb'?loadWb:priceRequest?loadOzonPrices:loadOzon)(selected,keys,signal,progress);
    }catch(error){if(!signal.aborted)errors.push(error.message);}
   }
   progress(signal.aborted?'Загрузка остановлена.':errors.join(' '));
   return !signal.aborted&&!errors.length;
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
