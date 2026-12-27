import {marketRequest, redact} from './marketplace-api.js?v=0.2.448';
import {dayKey, validDay} from './ozon-analytics.js?v=0.2.392';
import {safeFilename} from './attachments.js?v=0.2.392';
import {downloadWbNpdDocument, isWbBuyoutNotice, loadOzonNpdDocument, loadWbNpdDocuments, loadWbNpdSales,
 matchWbBuyoutPaymentDates, npdAmounts, npdCents, npdMonth, parseOzonNpdSheet, previousNpdMonth, readOzonNpdCsv, readWbBuyoutNotice, readWbBuyoutPayments,
 selectOzonNpdReport} from './npd-tax-data.js?v=0.2.458';

const kinds=[
 {id:'wbSales',label:'Wildberries · продажи',rate:4,basis:'«Всего стоимость реализованного товара» в основном отчёте.',
  description:'Продажа товаров собственного производства через Wildberries'},
 {id:'wbBuyouts',label:'Wildberries · выкуп',rate:6,basis:'Сумма выкупов, оплаченных WB в выбранном месяце.',
  description:'Выкуп товаров собственного производства Wildberries',
  buyer:{type:'Юридическое лицо или ИП',name:'ООО «РВБ»',inn:'9714053621'}},
 {id:'ozonSales',label:'Ozon · продажи',rate:4,basis:'«Реализовано на сумму» минус «Возвращено на сумму» из закрывающего отчёта.',
  description:'Продажа товаров собственного производства через Ozon'}
];
const individualBuyer='Физическое лицо';
const paymentDate='Дата оплаты по выписке';
const taxCabinetLink='<a class="file-button" href="https://lknpd.nalog.ru/" target="_blank" rel="noopener noreferrer">Открыть «Мой налог» ↗</a>';
const receiptMonth=new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',timeZone:'UTC'});
const currency=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=cents=>cents===null?'—':currency.format(cents/100);
const inputAmount=cents=>cents===null?'':(cents/100).toFixed(2).replace('.',',');
const dateLabel=date=>date.split('-').reverse().join('.');
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const receiptField=({label,value,copy})=>`
 <div><dt>${label}</dt><dd><span class="npd-receipt-value">${esc(value)}</span>
  ${copy?`<button type="button" data-npd-copy="${esc(value)}">${copy}</button>`:''}</dd></div>`;
const maxWorkbookSize=30*1024*1024;
const parseWorkbook=async(file,market)=>{
 const {readSheet,readOzonSheet}=await import('./ozon-workbook-runtime.js?v=0.2.455');
 return (market==='ozon'?readOzonSheet:readSheet)(file);
};

export function mountNpdTaxes({root,databaseId,getCredentials,onOpenApi,request=marketRequest,fetcher=fetch,
 readWorkbook=parseWorkbook,now=()=>new Date()}){
 const doc=root.ownerDocument,win=doc.defaultView;
 const storageKey='workshop-npd-drafts-v1:'+databaseId;
 let drafts={};
 try{
  const saved=JSON.parse(win.localStorage.getItem(storageKey)||'{}');
  if(saved&&typeof saved==='object'&&!Array.isArray(saved))drafts=saved;
 }catch{}
 const reports=new Map();
 let pending,disposed=false;
 root.innerHTML=`<section class="panel npd-panel">
  <div class="analytics-heading"><div><h1>Налоги</h1><p>ИП на НПД · Wildberries и Ozon</p></div>
   <button type="button" data-npd-api>API и доступы</button></div>
  <form class="analytics-controls npd-controls">
   <label>Месяц<input type="month" name="month" min="2019-01" max="${dayKey(now()).slice(0,7)}"
    value="${previousNpdMonth(now())}" placeholder="ГГГГ-ММ" required></label>
   <button type="submit" class="primary">Загрузить из WB и Ozon</button>
  </form>
  <div class="npd-platforms" role="status" data-npd-status></div>
  <details class="npd-documents npd-ozon-test">
   <summary>Тестовый режим Ozon</summary>
   <p>Проверяет список отчётов Seller API за выбранный месяц.</p>
   <button type="button" data-npd-ozon-test>Проверить список Ozon</button>
   <div class="npd-ozon-test-result" data-npd-ozon-test-result aria-live="polite"></div>
  </details>
  <details class="npd-documents" open data-npd-document-panel>
   <summary>Документы и импорт</summary>
   <div data-npd-documents></div>
   <div class="sync-actions">
    <a class="file-button" href="https://seller.wildberries.ru/" target="_blank" rel="noopener noreferrer">Документы в WB Partners ↗</a>
    <a class="file-button" href="https://seller.ozon.ru/" target="_blank" rel="noopener noreferrer">Документы в Ozon Seller ↗</a>
    <label class="file-button">Импортировать XLSX Ozon<input type="file" accept=".xlsx" data-npd-ozon-file></label>
   </div>
   <p>В Ozon Seller откройте «Финансы → Документы → Отчёты о реализации → Закрывающие».</p>
  </details>
  <div class="npd-income-grid">${kinds.map(({id,label,rate,basis})=>`<section class="npd-income">
   <h2>${label} <small>${rate}%</small></h2>
   <p>${basis}</p>
   ${id==='wbBuyouts'?'<div class="npd-buyouts" data-npd-buyouts></div>':''}
   <label>Доход по документам, ₽<input type="text" inputmode="decimal" maxlength="28" data-npd-input="${id}.amount"></label>
   <details><summary>Возвраты и учтённые чеки</summary>
    <label>Уже вычтенные возвраты по продажам прошлых месяцев, ₽
     <input type="text" inputmode="decimal" maxlength="28" data-npd-input="${id}.previousReturns" placeholder="0"></label>
    <label>Уже отражено в «Моём налоге» за месяц, ₽
     <input type="text" inputmode="decimal" maxlength="28" data-npd-input="${id}.reported" placeholder="0"></label>
   </details>
  </section>`).join('')}</div>
  <section class="npd-result" data-npd-result aria-live="polite"></section>
  <dialog class="npd-receipt" aria-labelledby="npd-receipt-title"></dialog>
  <details class="npd-method">
   <summary>Как проверить расчёт</summary>
   <p>Сверьте период и суммы с закрывающими документами. Удержания площадок входят в доход. Если отчёт вычел возврат продажи прошлого месяца, укажите сумму такого возврата для расчёта текущего месяца и скорректируйте первоначальный чек в «Моём налоге».</p>
   <p>Проверьте уже переданные площадками чеки. В поле «Уже отражено» укажите их сумму за выбранный месяц с учётом корректировок.</p>
   <p><a href="https://www.nalog.gov.ru/rn77/taxation/princtax/" target="_blank" rel="noopener noreferrer">НПД · ФНС</a> ·
    <a href="https://www.nalog.gov.ru/rn91/news/tax_doc_news/8485686/" target="_blank" rel="noopener noreferrer">Корректировка чеков · ФНС</a> ·
    <a href="https://seller.wildberries.ru/instructions/ru/ru/material/how-to-generate-receipts-instruction-for-self-employed" target="_blank" rel="noopener noreferrer">Чеки WB</a> ·
    <a href="https://seller.ozon.ru/media/money/kak-platit-nalog-na-professionalnyj-dohod/" target="_blank" rel="noopener noreferrer">Чеки Ozon</a></p>
  </details>
 </section>`;
 const form=root.querySelector('form'),month=form.elements.month;
 const status=root.querySelector('[data-npd-status]'),documents=root.querySelector('[data-npd-documents]');
 const buyouts=root.querySelector('[data-npd-buyouts]');
 const inputs=[...root.querySelectorAll('[data-npd-input]')],result=root.querySelector('[data-npd-result]');
 const receiptDialog=root.querySelector('.npd-receipt');
 const fileInput=root.querySelector('[data-npd-ozon-file]');
 const ozonTestButton=root.querySelector('[data-npd-ozon-test]'),ozonTestResult=root.querySelector('[data-npd-ozon-test-result]');
 let selected=month.value,draft=monthDraft();
 function monthDraft(){
  const saved=drafts[selected];
  if(saved&&typeof saved==='object'&&!Array.isArray(saved))return saved;
  return drafts[selected]={};
 }
 function state(){
  if(!reports.has(selected))reports.set(selected,{buyoutDetails:new Map(),chosenBuyouts:new Set()});
  return reports.get(selected);
 }
 function persist(){
  try{win.localStorage.setItem(storageKey,JSON.stringify(drafts));}catch{}
 }
 function setAmount(id,amount){
  (draft[id]??={}).amount=inputAmount(amount);
  root.querySelector(`[data-npd-input="${id}.amount"]`).value=inputAmount(amount);
  persist();
 }
 function selectedPeriod(){
  const period=npdMonth(month.value);
  if(period.from>dayKey(now()))throw Error('Выберите текущий или прошедший месяц.');
  return period;
 }
 function syncInputs(){
  for(const input of inputs){
   const [id,field]=input.dataset.npdInput.split('.');
   input.value=draft[id]?.[field]??'';
  }
 }
 function drawOzonTest(test){
  if(!test){ozonTestResult.replaceChildren();return;}
  const credentials=getCredentials();
  const safe=value=>esc(redact(String(value),credentials));
  const field=value=>value===undefined?'—':safe(JSON.stringify(value));
  ozonTestResult.innerHTML=`<p><strong>${safe(test.message)}</strong></p>${test.queries.map((query,index)=>`
   <section><h3>Запрос ${index+1} · ${esc(query.range.from)} — ${esc(query.range.to)}</h3>
    ${query.error?`<p>${safe(query.error)}${query.fields?.length?` · Поля ответа: ${safe(query.fields.join(', '))}`:''}</p>`:
     `<p>Получено записей: ${query.rows.length}</p>`}
    ${query.rows.length?`<ol>${query.rows.map(row=>`<li>
     <p><code>number</code> ${field(row.entry?.number)}</p>
     <p><code>from</code> ${field(row.entry?.from)} · <code>to</code> ${field(row.entry?.to)}</p>
     ${row.from&&row.to&&(row.from!==row.entry?.from||row.to!==row.entry?.to)?`<p>Период для сравнения ${row.from} — ${row.to}</p>`:''}
     ${(!row.number||!row.from||!row.to)&&row.entry&&typeof row.entry==='object'?
      `<p>Поля записи: ${safe(Object.keys(row.entry).join(', ')||'—')}</p>`:''}
     <p><strong>${esc(row.decision??'Сравнение прервано ошибкой запроса.')}</strong></p>
    </li>`).join('')}</ol>`:''}</section>`).join('')}`;
 }
 function draw(){
  const current=state();
  for(const element of [month,form.querySelector('button'),fileInput,ozonTestButton,...inputs])element.disabled=!!pending;
  drawOzonTest(current.ozonTest);
  status.innerHTML=[current.wbMessage,current.docsMessage,current.ozonMessage,current.actionMessage]
   .filter(Boolean).map(message=>`<p>${esc(message)}</p>`).join('');
  const wbSales=(current.wbReports??[]).filter(report=>report.type===1).sort((a,b)=>b.from.localeCompare(a.from));
  documents.innerHTML=`${wbSales.length?`<details data-npd-wb-sales ${documents.querySelector('[data-npd-wb-sales]')?.open?'open':''}>
   <summary>Суммы реализации из API WB</summary><ul>
   ${wbSales.map(report=>`<li><span>${dateLabel(report.from)} · № ${report.id}</span>
    <strong class="npd-document-amount">${money(report.amount)}</strong></li>`).join('')}</ul>
   <button type="button" data-npd-wb-json ${pending?'disabled':''}>Скачать данные отчётов WB</button></details>`:''}
   ${current.wbDocuments?.length?`<p>Документы WB по дате формирования. Период указан внутри файла.</p>
    <ul>${current.wbDocuments.map((item,index)=>`<li><span>${esc(item.category||'Документ WB')} · ${esc(item.creationTime?.slice(0,10)??'')}</span>
     <button type="button" data-npd-wb-document="${index}" ${pending?'disabled':''}>Скачать</button></li>`).join('')}</ul>`:
    current.docsMessage?'':'<p>Нажмите «Загрузить из WB и Ozon», чтобы получить отчёты и уведомления.</p>'}
   ${current.ozonDocument?.url?`<a href="${esc(current.ozonDocument.url)}" target="_blank" rel="noopener noreferrer">Скачать отчёт Ozon № ${esc(current.ozonDocument.number)} ↗</a>`:''}`;
  const notices=current.wbDocuments?.filter(isWbBuyoutNotice)??[];
  buyouts.innerHTML=notices.length?`<p>Отметьте уведомления, оплаченные в этом месяце.</p>
   <ul>${notices.map(item=>{
    const id=item.serviceName,notice=current.buyoutDetails.get(id),amount=notice?.amount;
    const number=notice?.number??id.match(/\d+$/u)?.[0],date=dateLabel(item.creationTime.slice(0,10));
    const title=(number?`№ ${number} · `:'Уведомление · ')+date;
    if(amount===undefined)return `<li>${esc(title)} · ${pending?'Загружаем…':'Сверьте сумму в документе'}</li>`;
    return `<li><label class="npd-buyout-choice"><input type="checkbox" data-npd-notice="${esc(id)}"
     ${current.chosenBuyouts.has(id)?'checked':''} ${pending?'disabled':''}>
     <span>${esc(title)}<strong>${money(amount)}</strong></span></label></li>`;
   }).join('')}</ul><button type="button" data-npd-apply-buyouts ${pending||!current.chosenBuyouts.size?'disabled':''}>Подставить сумму выбранных</button>`:'';
  drawResult();
 }
 function drawResult(){
  let period;
  try{period=selectedPeriod();}catch(error){result.textContent=error.message;return;}
  const values=kinds.map(({id,rate})=>{
   const data=draft[id]??{};
   const amount=npdCents(data.amount);
   const previousReturns=data.previousReturns?npdCents(data.previousReturns):0;
   const reported=data.reported?npdCents(data.reported):0;
   const invalid=previousReturns===null||previousReturns<0||reported===null||reported<0||Boolean(data.amount&&amount===null);
   return {amount:invalid?null:amount,previousReturns:previousReturns??0,reported:reported??0,rate,invalid};
  });
  const {lines,estimate}=npdAmounts(values);
  const closed=period.to<dayKey(now());
  result.innerHTML=`<div class="npd-estimate"><div><h2>Оценка НПД по заполненным суммам</h2>
   <p>До налогового вычета. ФНС рассчитывает начисление в «Моём налоге».</p></div><strong>${money(estimate)}</strong></div>
   <h2>Данные для «Моего налога»</h2>
   ${closed?'':'<p>Месяц ещё идёт. Данные могут измениться до его закрытия.</p>'}
   <div class="finance-table" role="region" aria-label="Данные для Моего налога" tabindex="0"><table>
    <thead><tr><th scope="col">Доход</th><th scope="col">База</th><th scope="col">К внесению после сверки</th><th scope="col">Дата расчёта</th></tr></thead>
    <tbody>${kinds.map((kind,index)=>{
     const line=lines[index],value=values[index];
     const buyer=kind.buyer;
     const date=buyer?paymentDate:dateLabel(period.to);
     const needsReview=line.base!==null&&(line.base<0||value.reported>line.base);
     const due=value.invalid?'Проверьте суммы':needsReview?
      'Сверьте ранее оформленные чеки':money(line.toEnter);
     return `<tr><th scope="row">${kind.label} · ${kind.rate}%<small>${buyer?
      `${buyer.type} · ${buyer.name}, ИНН ${buyer.inn}`:individualBuyer}</small><small>${kind.description}</small>
      <button type="button" class="npd-receipt-open" data-npd-receipt="${kind.id}"
       data-npd-amount="${esc(inputAmount(line.toEnter))}" ${pending||needsReview||!(line.toEnter>0)?'disabled':''}>Данные для чека</button></th>
      <td>${money(line.base)}</td><td><strong>${due}</strong></td><td>${date}</td></tr>`;
    }).join('')}</tbody></table></div>
   <p>Для выкупа WB сверяйте реквизиты с уведомлением. Если оплат несколько, укажите каждую по её дате.</p>
   ${taxCabinetLink}`;
 }
 function buyoutReceiptPayments(amount,period){
  const {amount:documentAmount,receiptNotices=[],paymentDates={}}=draft.wbBuyouts;
  const noticeTotal=receiptNotices.reduce((sum,notice)=>sum+notice.amount,0);
  const due=npdCents(amount);
  const notices=receiptNotices.length&&noticeTotal===npdCents(documentAmount)?receiptNotices:[];
  const split=notices.length>1;
  const needsAllocation=split&&noticeTotal!==due;
  const payments=notices.length?notices:[{id:`manual:${amount}`,amount:due}];
  const {buyoutDetails}=state();
  const today=dayKey(now()),maxDate=today<period.to?today:period.to;
  return `<section class="npd-receipt-payments" aria-label="Оплаты по выписке">
   <label class="file-button npd-statement-button">Загрузить выписку 1С (.txt)<input type="file" accept=".txt" data-npd-statement></label>
   <p class="npd-statement-status" role="status" data-npd-statement-status></p>
   ${split?'<h3>Оплаты по выписке</h3>':''}
   ${needsAllocation?`<p>К внесению после сверки ${money(due)}. Сверьте сумму каждого платежа с уже учтёнными чеками и возвратами.</p>`:''}
   ${payments.map((payment,index)=>{
    const key=`payment:${payment.id}`,savedDate=paymentDates[key];
    const date=validDay(savedDate)&&savedDate>=period.from&&savedDate<=maxDate?savedDate:'';
    const dateId=`npd-payment-date-${index}`;
    const number=buyoutDetails.get(payment.id)?.number??payment.number;
    const displayNumber=number??payment.id.match(/\d+$/u)?.[0];
    return `<dl class="npd-receipt-fields">
     ${receiptField({label:split?(displayNumber?`Сумма по уведомлению № ${esc(displayNumber)}`:`Оплата ${index+1}`):'Сумма',
      value:inputAmount(split?payment.amount:due),copy:needsAllocation?'':'Копировать сумму'})}
     <div><dt><label for="${dateId}">Дата оплаты по выписке</label></dt><dd>
      <input id="${dateId}" type="date" data-npd-payment-date="${esc(key)}" data-npd-bank-amount="${esc(payment.amount)}"
       data-npd-notice-number="${esc(number??'')}" min="${period.from}" max="${maxDate}" value="${esc(date)}">
      <button type="button" data-npd-copy="${date?dateLabel(date):''}" ${date?'':'disabled'}>Копировать дату</button>
     </dd></div>
    </dl>`;
   }).join('')}
  </section>`;
 }
 result.onclick=event=>{
  const button=event.target.closest('[data-npd-receipt]');
  if(!button||button.disabled||receiptDialog.open)return;
  const kind=kinds.find(item=>item.id===button.dataset.npdReceipt);
  const period=selectedPeriod(),buyer=kind.buyer;
  const description={label:'Наименование товара',value:buyer?kind.description:
   `${kind.description} за ${receiptMonth.format(new Date(period.from))}`,copy:'Копировать описание'};
  const fields=buyer?[description,{label:'Тип покупателя',value:buyer.type},
   {label:'ИНН покупателя',value:buyer.inn,copy:'Копировать ИНН'},
   {label:'Название организации',value:buyer.name,copy:'Копировать название'}]:[
   {label:'Сумма',value:button.dataset.npdAmount,copy:'Копировать сумму'},
   description,{label:'Дата расчёта',value:dateLabel(period.to),copy:'Копировать дату'},
   {label:'Тип покупателя',value:individualBuyer}
  ];
  receiptDialog.innerHTML=`
   <div class="modal-head"><h2 id="npd-receipt-title">Данные для чека</h2>
    <button type="button" data-npd-receipt-close aria-label="Закрыть" autofocus>×</button></div>
   <p class="npd-receipt-period">${kind.label} · ${receiptMonth.format(new Date(period.from))}</p>
   ${buyer?buyoutReceiptPayments(button.dataset.npdAmount,period):''}
   <dl class="npd-receipt-fields">${fields.map(receiptField).join('')}</dl>
   <p class="npd-receipt-feedback" role="status" data-npd-receipt-feedback></p>
   ${taxCabinetLink}`;
  receiptDialog.showModal();
 };
 function setBuyoutPaymentDate(date){
  const copy=date.nextElementSibling;
  copy.disabled=!date.value||!date.validity.valid;
  copy.dataset.npdCopy=copy.disabled?'':dateLabel(date.value);
  if(!date.validity.valid)return;
  (draft.wbBuyouts.paymentDates??={})[date.dataset.npdPaymentDate]=date.value;
 }
 receiptDialog.oninput=event=>{
  if(event.target.matches('[data-npd-payment-date]')){
   setBuyoutPaymentDate(event.target);
   persist();
  }
 };
 receiptDialog.onchange=async event=>{
  const input=event.target;
  if(!input.matches('[data-npd-statement]')||input.disabled||!input.files[0])return;
  const file=input.files[0],period=selectedPeriod(),buyer=kinds.find(kind=>kind.id==='wbBuyouts').buyer;
  const feedback=receiptDialog.querySelector('[data-npd-statement-status]');
  const dates=[...receiptDialog.querySelectorAll('[data-npd-payment-date]')];
  input.value='';
  input.disabled=true;
  try{
   const payments=await readWbBuyoutPayments(file,period,buyer.inn);
   if(disposed||!receiptDialog.open||!input.isConnected)return;
   const matches=matchWbBuyoutPaymentDates(dates.map(date=>({
    amount:Number(date.dataset.npdBankAmount),number:date.dataset.npdNoticeNumber
   })),payments);
   let filled=0;
   for(const [index,date] of dates.entries()){
    if(!matches[index]||matches[index]>date.max)continue;
    date.value=matches[index];
    setBuyoutPaymentDate(date);
    filled++;
   }
   if(filled)persist();
   feedback.textContent=filled?`Даты подставлены по выписке · ${filled} из ${dates.length}.`:
    'В выписке не найдено однозначных совпадений.';
  }catch(error){feedback.textContent=error.message;}
  finally{input.disabled=false;}
 };
 receiptDialog.onclick=async event=>{
  const close=event.target.closest('[data-npd-receipt-close]');
  if(close){receiptDialog.close();return;}
  const copy=event.target.closest('[data-npd-copy]');
  if(!copy||copy.disabled)return;
  const value=copy.dataset.npdCopy,field=copy.previousElementSibling;
  const feedback=receiptDialog.querySelector('[data-npd-receipt-feedback]');
  try{
   await win.navigator.clipboard.writeText(value);
   feedback.textContent='Скопировано в буфер обмена.';
  }catch{
   if(!receiptDialog.open||!copy.isConnected)return;
   const selection=win.getSelection(),range=doc.createRange();
   if(field.matches('[data-npd-payment-date]')){
    feedback.innerHTML=`Скопируйте дату <strong>${esc(value)}</strong> с помощью ⌘C или Ctrl+C.`;
    range.selectNodeContents(feedback.querySelector('strong'));
   }else{
    range.selectNodeContents(field);
    feedback.textContent='Текст выделен. Нажмите ⌘C или Ctrl+C.';
   }
   selection.removeAllRanges();
   selection.addRange(range);
  }
 };
 async function run(task){
  if(disposed||pending)return;
  const controller=new AbortController();
  pending=controller;
  const {signal}=controller,credentials=getCredentials();
  const current=state();
  const call=(market,operation,body)=>{
   signal.throwIfAborted();
   return request(market,operation,credentials,body,(url,options)=>fetcher(url,{
    ...options,signal:AbortSignal.any([signal,options?.signal].filter(Boolean))
   }));
  };
  current.actionMessage='';
  draw();
  try{await task(current,call,signal);}
  catch(error){if(!signal.aborted)current.actionMessage=redact(error.message,credentials);}
  finally{pending=null;if(!disposed)draw();}
 }
 async function readOzon(file,period,{periodVerified=false,fromApi=false}={}){
  if(file.size>maxWorkbookSize)throw Error('Отчёт больше 30 МБ. Сверьте итоговую сумму по файлу и введите её вручную.');
  const csv=fromApi?await readOzonNpdCsv(file,{periodVerified}):null;
  return csv??parseOzonNpdSheet(await readWorkbook(file,'ozon'),period,{periodVerified});
 }
 ozonTestButton.onclick=()=>{
  if(!form.reportValidity())return;
  return run(async(current,call,signal)=>{
   const period=selectedPeriod(),queries=[];
   const test=current.ozonTest={message:'Запрашиваем список отчётов…',queries};
   drawOzonTest(test);
   try{
    const report=await selectOzonNpdReport(period,call,{diagnostic:queries});
    test.message=`Для загрузки выбран отчёт № ${report.number}.`;
   }catch(error){
    if(!signal.aborted)test.message=error.message;
   }
  });
 };
 function applyOzon(current,data){
  setAmount('ozonSales',data.amount);
  current.ozonMessage='Ozon · Реализовано '+money(data.sales)+' · Возвращено '+money(data.returns);
 }
 form.onsubmit=event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  return run(async(current,call,signal)=>{
   const period=selectedPeriod();
   const load=async(key,task)=>{
    try{await task();}
    catch(error){
     const market=key==='ozonMessage'?'Ozon':'WB';
     if(!signal.aborted)current[key]=error.message.startsWith(market)?error.message:`${market} · ${error.message}`;
    }finally{if(!signal.aborted)draw();}
   };
   current.wbMessage='Загружаем основные отчёты WB…';
   current.docsMessage='Ищем документы WB…';
   current.ozonMessage='Проверяем закрывающий отчёт Ozon…';
   draw();
   await Promise.all([
    load('wbMessage',async()=>{
     const {amount,reports}=await loadWbNpdSales(period,call);
     signal.throwIfAborted();
     current.wbReports=reports;
     if(amount!==null)setAmount('wbSales',amount);
     current.wbMessage=amount===null?'WB · Основных отчётов за период пока нет.':'WB · Загружена сумма реализации '+money(amount)+'.';
    }),
    load('docsMessage',async()=>{
     const list=await loadWbNpdDocuments(period,call,dayKey(now()));
     signal.throwIfAborted();
     current.wbDocuments=list;
     const notices=list.filter(isWbBuyoutNotice);
     const ids=new Set(notices.map(item=>item.serviceName));
     for(const id of current.chosenBuyouts)if(!ids.has(id))current.chosenBuyouts.delete(id);
     current.docsMessage=list.length?'WB · Документы доступны для скачивания.':'WB · Документы за даты выгрузки не найдены.';
     if(!notices.length)return;
     draw();
     let loaded=0;
     for(const item of notices){
      try{
       if(!current.buyoutDetails.has(item.serviceName)){
        const document=await downloadWbNpdDocument(item,call);
        const notice=await readWbBuyoutNotice(document,readWorkbook);
        signal.throwIfAborted();
        current.buyoutDetails.set(item.serviceName,notice);
       }
       loaded++;
      }catch(error){
       signal.throwIfAborted();
       if(error.status===429)break;
      }
     }
     current.docsMessage=loaded===notices.length?'WB · Суммы из уведомлений загружены в карточку «Wildberries · выкуп».':
      `WB · Прочитано уведомлений о выкупе ${loaded} из ${notices.length}. Остальные можно сверить в «Документах и импорте».`;
    }),
    load('ozonMessage',async()=>{
     if(period.to>dayKey(now())){
      current.ozonMessage='Ozon · Закрывающий отчёт можно загрузить после окончания месяца.';
      return;
     }
     const report=await loadOzonNpdDocument(period,call,{signal});
     signal.throwIfAborted();
     current.ozonDocument=report.fileBase64?{number:report.number}:report;
     let file;
     try{
      if(report.fileBase64)file=new Blob([Uint8Array.from(atob(report.fileBase64),c=>c.charCodeAt(0))]);
      else{
      const response=await fetcher(report.url,{credentials:'omit',cache:'no-store',redirect:'error',
       signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
      if(!response.ok)throw Error();
      file=await response.blob();
      }
     }catch{
      signal.throwIfAborted();
      throw Error('Ozon сформировал отчёт, но скачать его автоматически не удалось. Закрывающий XLSX из кабинета можно импортировать в «Документах и импорте».');
     }
     const data=await readOzon(file,period,{periodVerified:!report.verifyPeriod,fromApi:true});
     signal.throwIfAborted();
     applyOzon(current,data);
    })
   ]);
  });
 };
 fileInput.onchange=()=>{
  const file=fileInput.files[0];
  fileInput.value='';
  if(!file)return;
  return run(async(current,_call,signal)=>{
   const data=await readOzon(file,selectedPeriod());
   signal.throwIfAborted();
   applyOzon(current,data);
  });
 };
 function download(blob,name){
  const anchor=doc.createElement('a');
  anchor.href=win.URL.createObjectURL(blob);
  anchor.download=safeFilename(name);
  anchor.click();
  setTimeout(()=>win.URL.revokeObjectURL(anchor.href),10000);
 }
 documents.onclick=event=>{
  const button=event.target.closest('button');
  if(!button||pending)return;
  if(button.hasAttribute('data-npd-wb-json')){
   return download(new Blob([JSON.stringify(state().wbReports,null,2)],{type:'application/json'}),`WB-реализация-${selected}.json`);
  }
  const record=state().wbDocuments?.[button.dataset.npdWbDocument];
  if(!record)return;
  return run(async(current,call,signal)=>{
   const document=await downloadWbNpdDocument(record,call);
   signal.throwIfAborted();
   download(new Blob([document.bytes]),document.name);
   current.actionMessage='Документ WB скачан.';
  });
 };
 buyouts.onchange=event=>{
  const id=event.target.dataset.npdNotice,current=state();
  if(pending||!current.buyoutDetails.has(id))return;
  if(event.target.checked)current.chosenBuyouts.add(id);
  else current.chosenBuyouts.delete(id);
  buyouts.querySelector('[data-npd-apply-buyouts]').disabled=!current.chosenBuyouts.size;
 };
 buyouts.onclick=event=>{
  if(!event.target.matches('[data-npd-apply-buyouts]')||pending)return;
  const {chosenBuyouts,buyoutDetails}=state();
  if(!chosenBuyouts.size)return;
  const receiptNotices=[...chosenBuyouts].map(id=>({id,...buyoutDetails.get(id)}));
  (draft.wbBuyouts??={}).receiptNotices=receiptNotices;
  setAmount('wbBuyouts',receiptNotices.reduce((sum,notice)=>sum+notice.amount,0));
  drawResult();
 };
 month.onchange=()=>{
  try{selectedPeriod();}catch{drawResult();return;}
  selected=month.value;
  draft=monthDraft();
  syncInputs();
  draw();
 };
 for(const input of inputs)input.oninput=()=>{
  const [id,field]=input.dataset.npdInput.split('.');
  (draft[id]??={})[field]=input.value;
  persist();
  drawResult();
 };
 root.querySelector('[data-npd-api]').onclick=onOpenApi;
 syncInputs();
 draw();
 return ()=>{disposed=true;pending?.abort();if(receiptDialog.open)receiptDialog.close();};
}
