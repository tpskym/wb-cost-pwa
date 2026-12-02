import {marketRequest, redact} from './marketplace-api.js?v=0.2.448';
import {dayKey} from './ozon-analytics.js?v=0.2.392';
import {safeFilename} from './attachments.js?v=0.2.392';
import {downloadWbNpdDocument, isWbBuyoutNotice, loadOzonNpdDocument, loadWbNpdDocuments, loadWbNpdSales,
 loadWbNpdWeeklySales, npdAmounts, npdCents, npdMonth, parseOzonNpdSheet, previousNpdMonth, readWbBuyoutNotice,
 reconcileWbNpdSales} from './npd-tax-data.js?v=0.2.450';

const kinds=[
 {id:'wbSales',label:'Wildberries · продажи',rate:4,basis:'«Всего стоимость реализованного товара» в основном отчёте.',
  description:'Продажа товаров собственного производства через Wildberries'},
 {id:'wbBuyouts',label:'Wildberries · выкуп',rate:6,basis:'Сумма выкупов, оплаченных WB в выбранном месяце.',
  description:'Выкуп товаров собственного производства Wildberries'},
 {id:'ozonSales',label:'Ozon · продажи',rate:4,basis:'«Реализовано на сумму» минус «Возвращено на сумму» из закрывающего отчёта.',
  description:'Продажа товаров собственного производства через Ozon'}
];
const currency=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=cents=>cents===null?'—':currency.format(cents/100);
const inputAmount=cents=>cents===null?'':(cents/100).toFixed(2).replace('.',',');
const dateLabel=date=>date.split('-').reverse().join('.');
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const maxWorkbookSize=30*1024*1024;
const parseWorkbook=async file=>(await import('./ozon-workbook-runtime.js?v=0.2.448')).readSheet(file);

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
 let pending,weeklyRequest,disposed=false;
 root.innerHTML=`<section class="panel npd-panel">
  <div class="analytics-heading"><div><h1>Налоги</h1><p>ИП на НПД · Wildberries и Ozon</p></div>
   <button type="button" data-npd-api>API и доступы</button></div>
  <form class="analytics-controls npd-controls">
   <label>Месяц<input type="month" name="month" min="2019-01" max="${dayKey(now()).slice(0,7)}"
    value="${previousNpdMonth(now())}" placeholder="ГГГГ-ММ" required></label>
   <button type="submit" class="primary">Загрузить из WB и Ozon</button>
  </form>
  <div class="npd-platforms" role="status" data-npd-status></div>
  <details class="npd-documents">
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
 const fileInput=root.querySelector('[data-npd-ozon-file]');
 let selected=month.value,draft=monthDraft();
 function monthDraft(){
  const saved=drafts[selected];
  if(saved&&typeof saved==='object'&&!Array.isArray(saved))return saved;
  return drafts[selected]={};
 }
 function state(){
  if(!reports.has(selected))reports.set(selected,{buyoutTotals:new Map(),chosenBuyouts:new Set()});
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
 function drawDocuments(current){
  const {matches,unmatched,remaining}=reconcileWbNpdSales(current.wbReports??[],current.wbWeeklyReports??[],current.wbDocuments??[]);
  const {from,to}=npdMonth(selected);
  const amounts=report=>{
   if(!report)return current.wbWeeklyPending?'Сверяем сумму…':'Сумма по этому файлу недоступна';
   if(report.to<from||report.from>to)return `По отчёту ${money(report.amount)} · за пределами месяца`;
   if(report.counted===null)return `По отчёту ${money(report.amount)}`;
   const counted=`В расчёте ${money(report.counted)}`;
   return report.counted===report.amount?counted:`${counted} · по отчёту ${money(report.amount)}`;
  };
  const periodLabel=report=>report.from===report.to?dateLabel(report.from):`${dateLabel(report.from)} — ${dateLabel(report.to)}`;
  documents.innerHTML=`${current.wbReports?.length?`<p>WB · Финансовые отчёты за месяц</p>
   <button type="button" data-npd-wb-json ${pending?'disabled':''}>Скачать данные отчётов WB</button>`:''}
   ${current.wbDocuments?.length?`<p>Документы WB по дате формирования. Сумма «В расчёте» учитывает дни выбранного месяца.</p>
    <ul>${current.wbDocuments.map((item,index)=>{
     const report=matches.get(item.serviceName),label=esc(item.category||'Документ WB');
     const date=esc(item.creationTime.slice(0,10));
     return `<li><span>${label} · ${date}${report?` · № ${report.id}`:''}</span>
      <button type="button" data-npd-wb-document="${index}" ${pending?'disabled':''}>Скачать</button>
      ${isWbBuyoutNotice(item)?'':`<strong class="npd-document-amount">${amounts(report)}</strong>`}</li>`;
    }).join('')}</ul>`:''}
   ${unmatched.length||remaining.length?`<details data-npd-wb-breakdown ${documents.querySelector('[data-npd-wb-breakdown]')?.open?'open':''}>
    <summary>Суммы WB без привязки к файлам</summary><ul>
    ${unmatched.map(report=>`<li>Отчёт № ${report.id} · ${periodLabel(report)} · <strong>${amounts(report)}</strong></li>`).join('')}
    ${remaining.map(report=>`<li>${periodLabel(report)} · <strong>В расчёте ${money(report.amount)}</strong></li>`).join('')}</ul></details>`:''}
   ${current.ozonDocument?`<a href="${esc(current.ozonDocument.url)}" target="_blank" rel="noopener noreferrer">Скачать отчёт Ozon № ${esc(current.ozonDocument.number)} ↗</a>`:''}`;
 }
 function draw(){
  const current=state();
  for(const element of [month,form.querySelector('button'),fileInput,...inputs])element.disabled=!!pending;
  status.innerHTML=[current.wbMessage,current.docsMessage,current.ozonMessage,current.actionMessage]
   .filter(Boolean).map(message=>`<p>${esc(message)}</p>`).join('');
  drawDocuments(current);
  const notices=current.wbDocuments?.filter(isWbBuyoutNotice)??[];
  buyouts.innerHTML=notices.length?`<p>Отметьте уведомления, оплаченные в этом месяце.</p>
   <ul>${notices.map(item=>{
    const id=item.serviceName,amount=current.buyoutTotals.get(id);
    const number=id.match(/\d+$/u)?.[0],date=dateLabel(item.creationTime.slice(0,10));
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
     const buyer=kind.rate===6?'Юридическое лицо или ИП · ООО «РВБ», ИНН 9714053621':'Физическое лицо';
     const date=kind.rate===6?'Дата оплаты по выписке':dateLabel(period.to);
     const due=value.invalid?'Проверьте суммы':line.base!==null&&(line.base<0||value.reported>line.base)?
      'Сверьте ранее оформленные чеки':money(line.toEnter);
     return `<tr><th scope="row">${kind.label} · ${kind.rate}%<small>${buyer}</small><small>${kind.description}</small></th>
      <td>${money(line.base)}</td><td><strong>${due}</strong></td><td>${date}</td></tr>`;
    }).join('')}</tbody></table></div>
   <p>Для выкупа WB сверяйте реквизиты с уведомлением. Если оплат несколько, укажите каждую по её дате.</p>
   <a class="file-button" href="https://lknpd.nalog.ru/" target="_blank" rel="noopener noreferrer">Открыть «Мой налог» ↗</a>`;
 }
 function makeCall(signal,credentials){
  return (market,operation,body)=>{
   signal.throwIfAborted();
   return request(market,operation,credentials,body,(url,options)=>fetcher(url,{
    ...options,signal:AbortSignal.any([signal,options?.signal].filter(Boolean))
   }));
  };
 }
 async function loadWeekly(period,current){
  const controller=new AbortController(),{signal}=controller;
  weeklyRequest=controller;
  current.wbWeeklyPending=true;
  drawDocuments(current);
  try{
   const weekly=await loadWbNpdWeeklySales(period,makeCall(signal,getCredentials()),{signal});
   signal.throwIfAborted();
   current.wbWeeklyReports=weekly;
  }catch{
   // Daily amounts and the downloadable originals are available independently.
  }finally{
   if(weeklyRequest===controller){
    weeklyRequest=null;
    current.wbWeeklyPending=false;
    if(!disposed&&state()===current)drawDocuments(current);
   }
  }
 }
 async function run(task){
  if(disposed||pending)return;
  const controller=new AbortController();
  pending=controller;
  const {signal}=controller,credentials=getCredentials();
  const current=state();
  const call=makeCall(signal,credentials);
  current.actionMessage='';
  draw();
  try{await task(current,call,signal);}
  catch(error){if(!signal.aborted)current.actionMessage=redact(error.message,credentials);}
  finally{pending=null;if(!disposed)draw();}
 }
 async function readOzon(file,period,verified){
  if(file.size>maxWorkbookSize)throw Error('XLSX больше 30 МБ. Сверьте итоговую сумму по файлу и введите её вручную.');
  return parseOzonNpdSheet(await readWorkbook(file),period,{periodVerified:verified});
 }
 function applyOzon(current,data){
  setAmount('ozonSales',data.amount);
  current.ozonMessage='Ozon · Реализовано '+money(data.sales)+' · Возвращено '+money(data.returns);
 }
 form.onsubmit=event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  return run(async(current,call,signal)=>{
   weeklyRequest?.abort();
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
       if(!current.buyoutTotals.has(item.serviceName)){
        const document=await downloadWbNpdDocument(item,call);
        const amount=await readWbBuyoutNotice(document,readWorkbook);
        signal.throwIfAborted();
        current.buyoutTotals.set(item.serviceName,amount);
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
     const report=await loadOzonNpdDocument(period,call,{signal});
     signal.throwIfAborted();
     current.ozonDocument=report;
     let file;
     try{
      const response=await fetcher(report.url,{credentials:'omit',cache:'no-store',redirect:'error',
       signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
      if(!response.ok)throw Error();
      file=await response.blob();
     }catch{
      signal.throwIfAborted();
      throw Error('Ozon сформировал отчёт. Скачайте его в «Документах» и импортируйте XLSX, чтобы получить суммы.');
     }
     const data=await readOzon(file,period,true);
     signal.throwIfAborted();
     applyOzon(current,data);
    })
   ]);
   if(!signal.aborted&&current.wbDocuments?.some(item=>!isWbBuyoutNotice(item)))void loadWeekly(period,current);
  });
 };
 fileInput.onchange=()=>{
  const file=fileInput.files[0];
  fileInput.value='';
  if(!file)return;
  return run(async(current,_call,signal)=>{
   const data=await readOzon(file,selectedPeriod(),false);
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
  if(pending||!current.buyoutTotals.has(id))return;
  if(event.target.checked)current.chosenBuyouts.add(id);
  else current.chosenBuyouts.delete(id);
  buyouts.querySelector('[data-npd-apply-buyouts]').disabled=!current.chosenBuyouts.size;
 };
 buyouts.onclick=event=>{
  if(!event.target.matches('[data-npd-apply-buyouts]')||pending)return;
  const {chosenBuyouts,buyoutTotals}=state();
  if(!chosenBuyouts.size)return;
  setAmount('wbBuyouts',[...chosenBuyouts].reduce((sum,id)=>sum+buyoutTotals.get(id),0));
  drawResult();
 };
 month.onchange=()=>{
  try{selectedPeriod();}catch{drawResult();return;}
  weeklyRequest?.abort();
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
 return ()=>{disposed=true;pending?.abort();weeklyRequest?.abort();};
}
