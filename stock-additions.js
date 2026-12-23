import {confirmAction} from './listing-fields.js?v=0.2.392';
import {marketRequest,redact,readAllWBCards,listBody} from './marketplace-api.js?v=0.2.553';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const additionKey=target=>[target.market,target.sku,target.warehouseId,target.chrtId||''].join(':');
export const pendingAddition=(records,target)=>[...records].reverse().find(r=>additionKey(r.target)===additionKey(target)&&['sending','accepted','unknown'].includes(r.status));
export function validateAdditionTarget(target){if(!['wb','ozon'].includes(target.market)||!target.sku?.trim()||!Number.isSafeInteger(target.warehouseId)||target.warehouseId<=0||(target.market==='wb'&&(!Number.isSafeInteger(target.chrtId)||target.chrtId<=0)))throw Error('Обновите остатки: не получены идентификаторы склада или товара');}
export function stockAdditionTarget(row,market){return {market,sku:row.sku,warehouse:row.warehouse,warehouseId:row.warehouseId,...(row.catalogActive===true?{allowUnset:true}:{}),...(market==='wb'?{chrtId:row.chrtId}:{})};}
async function activeAdditionProduct(target,request){
 if(target.market==='wb'){const cards=await readAllWBCards(request);if(!cards.some(c=>c.vendorCode===target.sku&&(c.sizes||[]).some(s=>Number(s.chrtID)===target.chrtId)))throw Error('Действующая карточка WB с этим размером не найдена. Обновите остатки.');}
 else{const response=await request('list',listBody('ozon',target.sku)),items=response.result?.items||response.items;if(!Array.isArray(items)||!items.some(p=>p.offer_id===target.sku&&p.archived!==true&&p.is_archived!==true))throw Error('Действующая карточка Ozon не найдена. Обновите остатки.');}
}
export async function loadAdditionChoices(row,market,request){
 const warehouses=[];if(market==='wb'){const data=await request('warehouses',{});if(!Array.isArray(data))throw Error('Не удалось получить склады WB');warehouses.push(...data.filter(w=>!w.isDeleting).map(w=>({id:Number(w.id),name:String(w.name||w.id)})));const cards=await readAllWBCards(request),card=cards.find(c=>c.vendorCode===row.sku);if(!card)throw Error('Карточка WB не найдена');const sizes=(card.sizes||[]).filter(s=>Number.isSafeInteger(Number(s.chrtID))&&Number(s.chrtID)>0);if(!sizes.length)throw Error('WB ещё не вернул ID размера. Дождитесь обработки карточки и обновите остатки.');return warehouses.flatMap(w=>sizes.map(s=>({...row,source:'wb-fbs',catalogActive:true,warehouse:w.name+(sizes.length>1?' · размер '+(s.techSize||s.chrtID):''),warehouseId:w.id,chrtId:Number(s.chrtID),available:null}))).filter(r=>Number.isSafeInteger(r.warehouseId)&&r.warehouseId>0);}
 let cursor='';const seen=new Set();for(let page=0;page<1000;page++){const response=await request('warehouses',{limit:200,cursor}),items=response.warehouses||response.result?.warehouses;if(!Array.isArray(items))throw Error('Не удалось получить склады Ozon');warehouses.push(...items.filter(w=>w.archived!==true&&w.is_archived!==true&&!['ARCHIVED','DISABLED','INACTIVE'].includes(String(w.status).toUpperCase())).map(w=>({id:Number(w.warehouse_id),name:String(w.name||w.warehouse_id)})));if(!response.has_next)break;if(!response.cursor||seen.has(response.cursor))throw Error('Ozon повторил страницу складов');seen.add(response.cursor);cursor=response.cursor;if(page===999)throw Error('Слишком много страниц складов');}
 await activeAdditionProduct({market,sku:row.sku},request);return warehouses.filter(w=>Number.isSafeInteger(w.id)&&w.id>0).map(w=>({...row,source:'ozon-fbs',warehouse:w.name,warehouseId:w.id,available:null,catalogActive:true}));
}
export async function loadQueueAdditionChoices(sku,market,request){const rows=await loadAdditionChoices({sku},market,request);return rows.map(row=>{const target=stockAdditionTarget(row,market);validateAdditionTarget(target);return {...row,target};});}
export function upsertConfirmedAddition(database,target,value){database.stockSnapshots??=[];let snapshot=database.stockSnapshots.find(item=>item.source===target.market+'-fbs');if(!snapshot){snapshot={source:target.market+'-fbs',updatedAt:'',rows:[]};database.stockSnapshots.push(snapshot);}const row=snapshot.rows.find(item=>item.sku===target.sku&&item.warehouseId===target.warehouseId&&(target.market!=='wb'||item.chrtId===target.chrtId));if(row){row.available=value;return;}snapshot.rows=snapshot.rows.filter(item=>!(item.sku===target.sku&&item.catalogActive===true&&!item.warehouseId));snapshot.rows.push({sku:target.sku,name:database.products.find(item=>item.sku===target.sku)?.name||target.sku,barcode:'',warehouse:target.warehouse,warehouseId:target.warehouseId,...(target.market==='wb'?{chrtId:target.chrtId}:{}),catalogActive:true,available:value,reserved:null,toCustomer:null,fromCustomer:null});}
export async function readFbsQuantity(target,request){validateAdditionTarget(target);if(target.market==='wb'){const response=await request('stocks',{warehouseId:target.warehouseId,chrtIds:[target.chrtId]});if(!Array.isArray(response.stocks))throw Error('Не удалось получить актуальный остаток WB');const row=response.stocks.find(r=>Number(r.chrtId??r.chrtID)===target.chrtId);if(!row&&target.allowUnset===true){await activeAdditionProduct(target,request);return 0;}if(!row||!Number.isSafeInteger(row.amount)||row.amount<0)throw Error('Не удалось получить актуальный остаток WB');return row.amount;}let cursor='';const seen=new Set();for(;;){const response=await request('warehouseFbs',{offer_id:[target.sku],limit:1000,cursor});if(!Array.isArray(response.products))throw Error('Не удалось получить актуальный остаток Ozon');const row=response.products.find(r=>r.offer_id===target.sku&&Number(r.warehouse_id)===target.warehouseId);if(row){const value=Number(row.free_stock);if(row.free_stock===null||row.free_stock===undefined||row.free_stock===''||!Number.isSafeInteger(value)||value<0)throw Error('Ozon не вернул доступный остаток склада');return value;}if(!response.has_next)break;if(!response.cursor||seen.has(response.cursor))throw Error('Ozon повторил страницу остатков');seen.add(response.cursor);cursor=response.cursor;}if(target.allowUnset===true){await activeAdditionProduct(target,request);return 0;}throw Error('Ozon не вернул этот товар на выбранном складе');}
export async function addNewParts({target,quantity,request,confirm,persist,operation='increase',reason='',isAlive=()=>true}){validateAdditionTarget(target);if(!['increase','decrease'].includes(operation))throw Error('Некорректное изменение остатка');if(typeof reason!=='string'||reason.length>200)throw Error('Причина должна быть не длиннее 200 символов');if(operation==='decrease')target={...target,allowUnset:false};if(!Number.isSafeInteger(quantity)||quantity<=0||quantity>1000000)throw Error(operation==='decrease'?'Введите количество для уменьшения от 1 до 1000000':'Введите число новых деталей от 1 до 1000000');const before=await readFbsQuantity(target,request),after=before+(operation==='decrease'?-quantity:quantity);if(after<0)throw Error('Нельзя уменьшить на '+quantity+' шт.: на выбранном складе доступно '+before+' шт.');if(!isAlive())return null;if(after>1000000)throw Error('Итоговый остаток больше 1000000');if(!await confirm({target,before,quantity,after}))return null;const fresh=await readFbsQuantity(target,request);if(!isAlive())return null;if(fresh!==before)throw Error('Остаток изменился во время подтверждения ('+before+' → '+fresh+'). Ничего не отправлено. Повторите расчёт по свежим данным');const record={id:crypto.randomUUID(),createdAt:new Date().toISOString(),target:{...target},before,quantity,after,status:'sending',...(operation==='decrease'?{operation,reason:reason.trim()||'Брак'}:{})};await persist(record);try{const response=await request('setStocks',target.market==='wb'?{warehouseId:target.warehouseId,stocks:[{chrtId:target.chrtId,amount:after}]}:{stocks:[{offer_id:target.sku,warehouse_id:target.warehouseId,stock:after}]});if(target.market==='ozon'){const row=response.result?.find(r=>r.offer_id===target.sku&&Number(r.warehouse_id)===target.warehouseId);if(!row||row.updated!==true||row.errors?.length){record.status=row?.errors?.length||row?.updated===false?'rejected':'unknown';record.message=row?.errors?.map(e=>e.message||e.code||String(e)).join('; ')||'Ozon не подтвердил изменение остатка';await persist(record);return record;}}record.status='accepted';try{const actual=await readFbsQuantity(target,request);record.actual=actual;if(actual===after)record.status='confirmed';}catch{record.message='Запрос принят, но чтение результата пока не удалось';}}catch(error){record.status=error.status>=400&&error.status<500&&![408,429].includes(error.status)?'rejected':'unknown';record.message=error.message;}await persist(record);return record;}
export function renderStockAddition(row,market,records=[],{allowDecrease=true}={}){if(!row.source?.endsWith('-fbs'))return '';const target=stockAdditionTarget(row,market);try{validateAdditionTarget(target);}catch{return row.catalogActive===true?`<button type="button" data-addition-choose="${esc(JSON.stringify({sku:row.sku,market}))}">Выбрать склад и добавить детали</button>`:'<small class="stock-add-refresh-hint">Обновите остатки, чтобы добавить новые детали на этот склад.</small>';}const pending=pendingAddition(records,target);return `<div class="stock-addition" data-addition-target="${esc(JSON.stringify(target))}">${pending?`<p>Предыдущее ${pending.operation==='decrease'?'уменьшение −':'пополнение +'}${pending.quantity} шт. пока не подтверждено. Ожидалось ${pending.after} шт. Не отправляйте его повторно.</p><div class="stock-addition-actions"><button type="button" data-addition-check>Проверить результат</button><button type="button" data-addition-resolve>Проверил в кабинете</button></div>`:`<label>Новых деталей, шт.<input data-buttons-only type="number" min="1" max="1000000" step="1" data-new-parts aria-label="Новых деталей ${esc(row.sku)} на склад ${esc(row.warehouse)}" placeholder="0"></label><small class="stock-addition-preview" data-current="${row.available??(row.catalogActive===true?0:'')}">Укажите количество новых деталей</small><div class="stock-addition-actions"><button type="button" data-addition-submit>Добавить на склад</button>${allowDecrease?'<button type="button" class="stock-decrease-button" data-stock-decrease>Уменьшить · брак</button>':''}</div>`}</div>`;}
// Space the stock reads, write and verification for a single manual operation.
// The marketplace may throttle bursts even after a long pause between products.
export function paceStockRequests(market,send,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),now=Date.now){
 if(market!=='wb')return send;
 let lastEnd,previous;
 return async(operation,body)=>{
  if(operation!=='stocks'&&operation!=='setStocks')return send(operation,body);
  if(lastEnd!==undefined){
   const remaining=(operation==='setStocks'?0:previous==='stocks'?42000:21000)-(now()-lastEnd);
   if(remaining>0)await wait(remaining);
   if(operation==='setStocks'&&now()-lastEnd>6000)throw Error('Проверка остатка устарела. Запрос изменения не отправлен.');
  }
  try{return await send(operation,body);}
  finally{lastEnd=now();previous=operation;}
 };
}
export function mountStockAdditions({root,database,getCredentials,save,draw,fixedQuantity,beforeSubmit=()=>{},onRecord=()=>{},onConfirmed=()=>{}}){database.stockAdditions??=[];let working=false;const status=message=>{root.querySelector('#stock-target-status').textContent=message;};const persist=async record=>{onRecord(record);const index=database.stockAdditions.findIndex(r=>r.id===record.id);if(index<0)database.stockAdditions.push(record);else database.stockAdditions[index]=record;var saveResult=save();if(saveResult===false||(saveResult?.then&&await saveResult===false))throw Error('Не удалось сохранить журнал пополнения. Проверьте состояние на площадке перед повторной отправкой');};const updateSnapshot=(target,value)=>upsertConfirmedAddition(database,target,value);root.addEventListener('input',event=>{const input=event.target.closest('[data-new-parts]');if(!input)return;const preview=input.closest('.stock-addition').querySelector('.stock-addition-preview'),before=Number(preview.dataset.current),quantity=Number(input.value);preview.textContent=input.value&&Number.isSafeInteger(quantity)&&quantity>0?(preview.dataset.current!==''?'Сейчас '+before+' + новых '+quantity+' = станет '+(before+quantity):'Перед отправкой запросим актуальный остаток'):'Укажите количество новых деталей';});root.addEventListener('click',async event=>{const chooser=event.target.closest('[data-addition-choose]');if(chooser){if(working)return;working=true;chooser.disabled=true;try{const {sku,market}=JSON.parse(chooser.dataset.additionChoose),credentials=getCredentials(),choices=await loadAdditionChoices({sku},market,(op,body)=>marketRequest(market,op,credentials,body));if(!choices.length)throw Error('Нет доступных складов продавца. Создайте склад в кабинете площадки.');if(!root.isConnected)return;openAdditionChooser({root,choices,market,database,getCredentials,save,draw,fixedQuantity,beforeSubmit,onRecord});}catch(error){status(redact(error.message,getCredentials()));}finally{working=false;if(chooser.isConnected)chooser.disabled=false;}return;}const decrease=event.target.closest('[data-stock-decrease]');if(decrease){if(working||fixedQuantity!==undefined)return;const form=decrease.closest('.stock-addition'),target=JSON.parse(form.dataset.additionTarget);if(pendingAddition(database.stockAdditions,target)){status('Сначала проверьте предыдущее изменение остатка');return;}const row=database.stockSnapshots?.find(s=>s.source===target.market+'-fbs')?.rows.find(r=>r.sku===target.sku&&r.warehouseId===target.warehouseId&&(target.market!=='wb'||r.chrtId===target.chrtId));working=true;const decreaseDialog=openStockDecrease({root,target,current:row?.available,records:database.stockAdditions,request:async(op,body)=>{try{return await marketRequest(target.market,op,getCredentials(),body);}catch(error){error.message=redact(error.message,getCredentials());throw error;}},persist,draw,onConfirmed:record=>{updateSnapshot(target,record.actual);save();status('Остаток уменьшен на '+record.quantity+' шт.: '+target.sku+' · осталось '+record.actual+' шт.');}});decreaseDialog.addEventListener('close',()=>{working=false;},{once:true});return;}const button=event.target.closest('[data-addition-submit],[data-addition-check],[data-addition-resolve]');if(!button||working)return;const form=button.closest('.stock-addition'),target=JSON.parse(form.dataset.additionTarget),credentials=getCredentials(),request=paceStockRequests(target.market,(op,body)=>marketRequest(target.market,op,credentials,body)),pending=pendingAddition(database.stockAdditions,target);working=true;button.disabled=true;try{if(button.hasAttribute('data-addition-resolve')){if(!pending)return;if(!await confirmAction('Вы проверили это изменение остатка в кабинете '+(target.market==='wb'?'WB':'Ozon')+' и убедились, какой остаток установлен? Следующее изменение будет новой операцией.',{title:'Проверка в кабинете',accept:'Да, я проверил',document:root.ownerDocument}))return;pending.status='resolved';await persist(pending);status('Проверка отмечена. Перед новым пополнением остаток будет прочитан заново.');draw();return;}if(button.hasAttribute('data-addition-check')){if(!pending)return;const actual=await readFbsQuantity(target,request);updateSnapshot(target,actual);if(actual===pending.after){pending.status='confirmed';await persist(pending);status((pending.operation==='decrease'?'Уменьшение подтверждено: ':'Пополнение подтверждено: ')+target.sku+' · '+actual+' шт.');}else{save();status('На площадке сейчас '+actual+' шт.; ожидалось '+pending.after+'. Это может быть обработка запроса или новые заказы. Проверьте в кабинете, не отправляйте те же детали повторно.');}draw();if(pending.status==='confirmed')onConfirmed(pending);return;}if(pending)throw Error('Сначала проверьте результат предыдущего пополнения');const input=form.querySelector('[data-new-parts]');if(!/^\d+$/.test(input.value.trim()))throw Error('Введите целое положительное число новых деталей');const quantity=Number(input.value);if(fixedQuantity!==undefined&&quantity!==fixedQuantity)throw Error('Количество должно совпадать с напечатанной партией');beforeSubmit();const result=await addNewParts({target,quantity,request,persist,confirm:({before,after})=>confirmAction(target.sku+' · '+(target.market==='wb'?'WB':'Ozon')+' · '+target.warehouse+'\nСейчас '+before+' + новых '+quantity+' = станет '+after+' шт.',{title:'Добавить новые детали на склад?',accept:'Добавить '+quantity+' шт.',document:root.ownerDocument})});if(!result)return;if(result.status==='confirmed'){updateSnapshot(target,result.actual);save();status('Добавлено '+quantity+' новых деталей: '+target.sku+' · остаток '+result.actual+' шт.');}else if(result.status==='rejected')status('Площадка отклонила пополнение: '+redact(result.message,credentials));else status('Пополнение пока не подтверждено. '+redact(result.message||'Проверьте результат, не повторяйте добавление тех же деталей.',credentials));draw();if(result.status==='confirmed')onConfirmed(result);}catch(error){status(redact(error.message,credentials));}finally{working=false;if(button.isConnected)button.disabled=false;}});}

function openAdditionChooser({root,choices,market,database,getCredentials,save,draw,fixedQuantity,beforeSubmit,onRecord}){
 const doc=root.ownerDocument,dialog=doc.createElement('dialog');dialog.className='stock-addition-dialog';dialog.setAttribute('aria-label','Первое пополнение товара');dialog.innerHTML=`<div class="modal-head"><h2>Добавить новые детали · ${market==='wb'?'WB':'Ozon'}</h2><button type="button" data-close aria-label="Закрыть">×</button></div><p>${esc(choices[0].sku)}</p><label>Склад<select data-warehouse>${choices.map((r,i)=>`<option value="${i}">${esc(r.warehouse)}</option>`).join('')}</select></label><div data-addition-form></div><p id="stock-target-status" role="status"></p>`;const select=dialog.querySelector('[data-warehouse]'),render=()=>{const row=choices[Number(select.value)],actual=database.stockSnapshots?.find(s=>s.source===market+'-fbs')?.rows.find(r=>r.sku===row.sku&&r.warehouseId===row.warehouseId&&(market!=='wb'||r.chrtId===row.chrtId));if(actual)row.available=actual.available;dialog.querySelector('[data-addition-form]').innerHTML=renderStockAddition(row,market,database.stockAdditions||[],{allowDecrease:fixedQuantity===undefined});if(fixedQuantity!==undefined){const input=dialog.querySelector('[data-new-parts]');if(input){input.value=fixedQuantity;input.readOnly=true;input.disabled=true;}}};select.onchange=render;dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>{dialog.remove();draw();};doc.body.append(dialog);if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');mountStockAdditions({root:dialog,database,getCredentials,save,fixedQuantity,beforeSubmit,onRecord,onConfirmed:()=>{const message=dialog.querySelector('#stock-target-status').textContent;root.querySelector('#stock-target-status').textContent=message;if(typeof dialog.close==='function')dialog.close();else{dialog.remove();draw();}},draw:()=>{render();draw();}});render();
}

export function openStockDecrease({root,target,current,records=[],request,persist,draw=()=>{},onConfirmed=()=>{},confirm}){
 const doc=root.ownerDocument,dialog=doc.createElement('dialog');dialog.className='stock-decrease-dialog';dialog.setAttribute('aria-labelledby','stock-decrease-title');let closed=false,working=false,writing=false;
 dialog.innerHTML=`<div class="modal-head"><div><small>КОРРЕКТИРОВКА FBS</small><h2 id="stock-decrease-title">Уменьшить остаток</h2></div><button type="button" data-decrease-close aria-label="Отмена и закрытие">×</button></div><div class="stock-decrease-product"><strong>${esc(target.sku)}</strong><small>${target.market==='wb'?'Wildberries':'Ozon'} · ${esc(target.warehouse)}</small><span>По сохранённым данным: <b>${Number.isSafeInteger(current)?current+' шт.':'нет данных'}</b></span></div><label>Уменьшить на, шт.<input data-buttons-only type="number" min="1" max="1000000" step="1" data-decrease-quantity value="1"></label><label>Причина<input type="text" data-decrease-reason value="Брак" maxlength="200"></label><div class="stock-decrease-calculation" aria-live="polite"></div><p>Перед отправкой проверим актуальный остаток. Уменьшится только доступное количество на выбранном складе FBS.</p><p data-decrease-status role="status"></p><div class="stock-decrease-footer"><button type="button" data-decrease-submit>Проверить и уменьшить</button><button type="button" data-decrease-close>Отмена</button></div>`;
 const quantity=dialog.querySelector('[data-decrease-quantity]'),status=dialog.querySelector('[data-decrease-status]'),submit=dialog.querySelector('[data-decrease-submit]'),paint=()=>{const count=Number(quantity.value),valid=/^\d+$/.test(quantity.value)&&count>0&&count<=1000000;dialog.querySelector('.stock-decrease-calculation').textContent=valid&&Number.isSafeInteger(current)?(current<count?'По сохранённым данным недостаточно деталей. Проверим актуальный остаток.':current+' − '+count+' = '+(current-count)+' шт. · предварительно'):'Укажите количество для уменьшения';submit.disabled=working||!valid;};quantity.oninput=paint;dialog.querySelectorAll('[data-decrease-close]').forEach(button=>button.onclick=()=>{if(!writing)dialog.close();});dialog.addEventListener('cancel',event=>{if(writing)event.preventDefault();});dialog.addEventListener('close',()=>{closed=true;dialog.remove();draw();},{once:true});
 submit.onclick=async()=>{if(working)return;working=true;paint();status.textContent='Проверяю актуальный остаток…';try{if(pendingAddition(records,target))throw Error('Сначала проверьте предыдущее изменение остатка');if(!/^\d+$/.test(quantity.value.trim()))throw Error('Введите целое положительное количество');const count=Number(quantity.value),reason=dialog.querySelector('[data-decrease-reason]').value.trim()||'Брак';const result=await addNewParts({target,quantity:count,operation:'decrease',reason,request,isAlive:()=>!closed,persist:async record=>{writing=true;dialog.querySelectorAll('input,[data-decrease-close]').forEach(el=>el.disabled=true);await persist(record);},confirm:values=>closed?false:(confirm?confirm(values):confirmAction(target.sku+' · '+(target.market==='wb'?'WB':'Ozon')+' · '+target.warehouse+'\n'+values.before+' − '+count+' = '+values.after+' шт.\nПричина: '+reason,{title:'Подтвердить уменьшение остатка?',accept:'Уменьшить на '+count+' шт.',document:doc}))});if(!result||closed){if(!closed)status.textContent='Уменьшение отменено. Остаток не изменён.';return;}if(result.status==='confirmed'){onConfirmed(result);writing=false;dialog.close();}else{status.textContent=result.status==='rejected'?'Площадка отклонила уменьшение: '+(result.message||''):'Результат пока не подтверждён. Закройте окно и нажмите «Проверить результат» у этого склада. Не повторяйте списание.';draw();}}catch(error){if(!closed)status.textContent=error.message;}finally{working=false;writing=false;if(dialog.isConnected){dialog.querySelectorAll('[data-decrease-close]').forEach(el=>el.disabled=false);const pending=pendingAddition(records,target);dialog.querySelectorAll('input').forEach(el=>el.disabled=!!pending);paint();if(pending)submit.disabled=true;}}};doc.body.append(dialog);paint();dialog.showModal();return dialog;
}

// The WB stock quota covers reads and writes together. Reserve the two-request
// burst for the last read and PUT. A rejected or ambiguous PUT is never retried.
export async function initializeWBStock({skus,quantity,request,confirm,records,persist,active,progress,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000||!skus.length||skus.length>100||new Set(skus).size!==skus.length||skus.some(k=>!k.trim()||k!==k.trim()))throw Error('Нужны количество и 1–100 разных артикулов');
 const inspect=async()=>{
  active();
  const warehouses=await request('warehouses',{});
  if(!Array.isArray(warehouses)||warehouses.length!==1||warehouses[0].isDeleting||!warehouses[0].name)throw Error('Для первого пополнения по списку нужен один действующий склад WB');
  const [warehouse]=warehouses,cards=await readAllWBCards(request);
  const targets=skus.map(sku=>{
   const found=cards.filter(c=>c.vendorCode===sku);
   if(found.length!==1||found[0].sizes?.length!==1)throw Error('Нужна одна карточка с одним размером · '+sku);
   const target={market:'wb',sku,warehouseId:Number(warehouse.id),warehouse:warehouse.name,chrtId:found[0].sizes[0].chrtID,allowUnset:true};
   validateAdditionTarget(target);
   if(pendingAddition(records,target))throw Error('Сначала проверьте прошлое пополнение · '+sku);
   return target;
  });
  const chrtIds=targets.map(t=>t.chrtId);
  if(new Set(chrtIds).size!==skus.length)throw Error('Повторяется размер WB');
  active();
  const amounts=await readBatch(request,targets);
  for(const t of targets)if((amounts.get(t.chrtId)??0)!==0)throw Error('Остаток уже есть · '+t.sku);
  return targets;
 };
 progress('Проверяем склад, артикулы и остатки WB…');
 const targets=await inspect();active();
 if(!await confirm('WB · '+targets[0].warehouse+' · '+targets.length+' арт. · по '+quantity+' шт. с нуля\n'+skus.join('\n')))return;
 progress('Ждём 42 секунды перед контрольным чтением WB…');
 await wait(42000);
 if(JSON.stringify(targets)!==JSON.stringify(await inspect()))throw Error('Состав изменился. Проверьте список WB заново.');
 active();
 const entries=targets.map(target=>({target,id:crypto.randomUUID(),createdAt:new Date().toISOString(),before:0,quantity,after:quantity,status:'sending'}));
 const checkedAt=Date.now();
 records.push(...entries);
 try{
  await persist();active();
  if(Date.now()-checkedAt>6000)throw Error('Остатки устарели. Запустите проверку заново.');
 }catch(e){for(const row of entries)row.status='rejected';await persist();throw e;}
 progress('Отправляем остатки WB. Не повторяйте операцию.');
 try{
  await request('setStocks',{warehouseId:targets[0].warehouseId,stocks:targets.map(t=>({chrtId:t.chrtId,amount:quantity})),initialBatch:true});
 }catch(e){for(const row of entries)row.status='unknown';await persist();throw e;}
 for(const row of entries)row.status='accepted';
 await persist();
 progress('Запрос принят. Через 21 секунду проверим остатки WB…');
 await wait(21000);
 const amounts=await readBatch(request,targets);
 for(const row of entries){
  row.actual=amounts.get(row.target.chrtId)??0;
  if(row.actual===quantity)row.status='confirmed';
 }
 await persist();
 return entries;
}
async function readBatch(request,targets){
 const chrtIds=targets.map(t=>t.chrtId);
 const data=await request('stocks',{warehouseId:targets[0].warehouseId,chrtIds});
 if(!Array.isArray(data?.stocks))throw Error('Не получены остатки WB');
 const amounts=new Map();
 for(const r of data.stocks){
  const id=r.chrtId??r.chrtID;
  if(!chrtIds.includes(id)||amounts.has(id)||!Number.isSafeInteger(r.amount)||r.amount<0)throw Error('Проверьте ответ склада WB');
  amounts.set(id,r.amount);
 }
 return amounts;
}
export async function verifyWBInitialStock({skus,request,records,active}){
 if(!skus.length||skus.length>100||new Set(skus).size!==skus.length)throw Error('Укажите 1–100 разных артикулов');
 const entries=skus.map(sku=>{
  const rows=records.filter(r=>r.target?.market==='wb'&&r.target.sku===sku&&r.status==='accepted'&&r.before===0&&r.after>0);
  if(rows.length!==1||pendingAddition(records,rows[0].target)!==rows[0])throw Error('Не найдено однозначное принятое пополнение с нуля · '+sku);
  validateAdditionTarget(rows[0].target);
  return rows[0];
 });
 const targets=entries.map(r=>r.target);
 if(new Set(targets.map(t=>t.warehouseId)).size!==1||new Set(targets.map(t=>t.chrtId)).size!==targets.length)throw Error('Проверьте склад и размеры WB');
 const amounts=await readBatch(request,targets);
 active();
 if(entries.some(r=>r.status!=='accepted'||pendingAddition(records,r.target)!==r))throw Error('Журнал изменился. Проверьте заново.');
 for(const row of entries){
  row.actual=amounts.get(row.target.chrtId)??0;
  if(row.actual===row.after)row.status='confirmed';
 }
 return entries;
}
export function mountWBInitialization({root,database,getCredentials,save,draw,isActive}){
 const panel=root.querySelector('#wb-init'),input=panel.querySelector('textarea'),quantity=panel.querySelector('input'),button=panel.querySelector('button[data-init]'),output=panel.querySelector('[role=status]');
 const verify=panel.querySelector('[data-verify-init]');
 button.onclick=()=>run(false);
 verify.onclick=()=>run(true);
 async function run(readOnly){
  if(button.disabled)return;
  const credentials=getCredentials(),value=input.value,count=quantity.value;
  const active=()=>{if(!isActive()||!panel.isConnected||value!==input.value||count!==quantity.value)throw Error('Экран или список изменился. Проверьте результат перед повтором.');};
  const progress=s=>{output.textContent=s;};
  const persist=async()=>{if(await save()===false)throw Error('Журнал не сохранён. Проверьте остатки перед повтором.');};
  button.disabled=verify.disabled=true;
  try{
   const options={skus:value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),records:database.stockAdditions,active,request:(op,body)=>marketRequest('wb',op,credentials,body)};
   progress('Проверяем остатки WB…');
   const entries=readOnly?await verifyWBInitialStock(options):await initializeWBStock({...options,quantity:Number(count),persist,progress,
    confirm:msg=>confirmAction(msg,{title:'Первое пополнение WB по списку?',accept:'Пополнить склад',document:root.ownerDocument})});
   if(!entries){progress('Отменено');return;}
   const pending=entries.filter(r=>r.status!=='confirmed');
   for(const r of entries)if(r.status==='confirmed')upsertConfirmedAddition(database,r.target,r.actual);
   await persist();
   progress('WB подтвердил '+(entries.length-pending.length)+' из '+entries.length+(pending.length?'. Проверьте отдельно · '+pending.map(r=>r.target.sku).join(', '):''));
  }catch(e){progress(redact(e.message,credentials));}
  finally{button.disabled=verify.disabled=false;if(isActive())draw();}
 };
}
