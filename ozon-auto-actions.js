// This switch controls future automatic enrolment, independent of min_price and auto_action_enabled.
export const autoAddField='auto_add_to_ozon_actions_list_enabled';
export function autoAddStatus(row){
 const value=row?.raw?.[autoAddField];
 if(value===true||value==='ENABLED')return true;
 if(value===false||value==='DISABLED')return false;
 return null;
}

function sameProduct(row,latest){
 return latest?.sku===row.sku&&(!row.id||row.id===latest.id);
}

function priceEntry(row){
 // Price import requires the current seller price, never a draft or the buyer's discounted price.
 const {price,sku,currency}=row;
 if(!Number.isFinite(price)||price<=0||Math.abs(price*100-Math.round(price*100))>1e-6||!row.raw.currency_code)return null;
 return {offer_id:sku,price:price.toFixed(2),currency_code:currency,[autoAddField]:'DISABLED'};
}

export async function blockOzonAutoActions({target,read,request,confirm,alive,progress,wait,observed}){
 const initial=await read(target?[target.sku]:undefined);
 if(!alive())return;
 if(target&&(initial.length!==1||!sameProduct(target,initial[0])))throw Error('Карточка Ozon изменилась или не найдена. Обновите цены.');
 if(!initial.length)return 'В каталоге Ozon нет товаров.';
 const pending=initial.filter(row=>autoAddStatus(row)!==false);
 const already=initial.length-pending.length;
 if(pending.length){
  const scope=target?'Артикул '+target.sku:'Весь каталог Ozon, включая товары вне текущего фильтра и на других страницах.\nВсего товаров — '+initial.length+'. Уже заблокировано — '+already+'.';
  const message=scope+'\n\nЗапретить автодобавление в будущие акции для '+pending.length+' '+(pending.length===1?'товара':'товаров')+'?\nТекущие акции сохранятся. В Ozon уйдут действующие цены с площадки. Черновики из таблицы не отправятся.';
  if(!await confirm(message)||!alive())return;
 }
 for(const row of initial)observed(row);
 if(!pending.length)return target?'Автоакции уже заблокированы.':'Автоакции уже заблокированы для всех товаров Ozon ('+already+').';
 const issues=new Map();
 let verified=0;
 const verify=async batch=>{
  const rows=await read(batch.map(row=>row.sku));
  const latest=new Map(rows.map(row=>[row.sku,row]));
  return batch.filter(row=>{
   const current=latest.get(row.sku);
   if(!sameProduct(row,current))return true;
   observed(current);
   if(autoAddStatus(current)!==false)return true;
   issues.delete(row.sku);
   verified++;
   return false;
  });
 };
 for(let start=0;start<pending.length;start+=100){
  if(!alive())return;
  const batch=pending.slice(start,start+100);
  progress('Проверяю товары Ozon · '+(start+1)+'–'+(start+batch.length)+' из '+pending.length+'…');
  let current;
  try{
   current=new Map((await read(batch.map(row=>row.sku))).map(row=>[row.sku,row]));
  }catch(error){
   for(const row of batch)issues.set(row.sku,error.message);
   continue;
  }
  if(!alive())return;
  const prices=[],sent=[];
  for(const row of batch){
   const live=current.get(row.sku);
   if(!sameProduct(row,live)){issues.set(row.sku,'Карточка изменилась или отсутствует');continue;}
   observed(live);
   if(autoAddStatus(live)===false){verified++;continue;}
   const entry=priceEntry(live);
   if(!entry||live.price!==row.price||live.currency!==row.currency){
    issues.set(row.sku,'Цена изменилась или не определена. Обновите цены');
    continue;
   }
   prices.push(entry);
   sent.push(live);
  }
  if(!prices.length)continue;
  progress('Блокирую автоакции Ozon и проверяю результат…');
  // A timeout can happen after the write. Only retry reads, never the price import.
  try{
   const response=await request('setPrice',{prices});
   const results=new Map(response.result.map(item=>[item.offer_id,item]));
   for(const row of sent){
    const entry=results.get(row.sku);
    const error=entry?.errors?.map(e=>e.message||e.code).filter(Boolean).join(', ');
    if(error||!entry?.updated)issues.set(row.sku,error||'Ozon не подтвердил отправку');
   }
  }catch(error){
   for(const row of sent)issues.set(row.sku,error.message);
  }
  if(!alive())return;
  let unchecked=sent;
  for(const row of sent)observed(row,null);
  try{
   unchecked=await verify(sent);
   if(unchecked.length&&alive()){
    await wait(1200);
    if(!alive())return;
    unchecked=await verify(unchecked);
   }
  }catch(error){
   for(const row of unchecked)if(!issues.has(row.sku))issues.set(row.sku,error.message);
  }
  for(const row of unchecked)if(!issues.has(row.sku))issues.set(row.sku,'Блокировка пока не подтверждена');
 }
 if(target&&!issues.size)return 'Ozon подтвердил блокировку автоакций.';
 const summary='Блокировка подтверждена для '+(already+verified)+' из '+initial.length+'.';
 if(!issues.size)return summary;
 return summary+' Без подтверждения — '+issues.size+'. Обновите цены для проверки.\n'+
  [...issues].map(([sku,reason])=>sku+' — '+reason).join('\n');
}
