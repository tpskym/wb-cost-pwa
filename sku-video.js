import {readAllWBCards} from './marketplace-api.js?v=0.2.553';

const requireOk=(ok,msg)=>{if(!ok)throw Error(msg);};
const validId=n=>Number.isSafeInteger(n)&&n>0;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export async function videoBatch({market,files,request,upload,publish,active,confirm,progress,pause=delay}){
 const wb=market==='wb',seen=new Set(),schemas=new Map(),rows=[];
 requireOk((wb||market==='ozon')&&files.length&&files.length<=50,'Выберите от 1 до 50 роликов');
 async function read(sku){
  active();
  if(wb){
   const cards=(await readAllWBCards(request,sku)).filter(c=>c.vendorCode===sku);
   requireOk(cards.length===1&&validId(cards[0].nmID),'Проверьте артикул WB · '+sku);
   return {id:cards[0].nmID,previous:cards[0].video};
  }
  const info=await request('info',{offer_id:[sku],product_id:[],sku:[]});
  const found=(info.items||info.result?.items||[]).filter(c=>c.offer_id===sku);
  requireOk(found.length===1&&!found[0].is_archived&&validId(found[0].id),'Проверьте артикул Ozon · '+sku);
  const {result}=await request('details',{filter:{offer_id:[sku],visibility:'ALL'},limit:10});
  const matches=(result?.items||result||[]).filter(c=>c.offer_id===sku);
  requireOk(matches.length===1&&matches[0].id===found[0].id,'Не совпадает ID Ozon · '+sku);
  const {id,description_category_id,type_id,attributes=[],complex_attributes=[]}=matches[0];
  const key=description_category_id+'/'+type_id;
  if(!schemas.has(key)){
   const schema=await request('attributes',{description_category_id,type_id,language:'DEFAULT'});
   const defs=schema.result.filter(x=>Number(x.id)===21845&&/видеообложк/i.test(x.name));
   requireOk(defs.length===1&&validId(defs[0].attribute_complex_id),'Нет поля видеообложки · '+sku);
   schemas.set(key,defs[0].attribute_complex_id);
  }
  const covers=[...attributes,...complex_attributes.flatMap(g=>g.attributes||[g])].filter(a=>Number(a.id)===21845);
  requireOk(covers.length<=1,'Неоднозначная видеообложка · '+sku);
  return {id,key,complex_id:schemas.get(key),previous:covers[0]?.values};
 }
 for(const file of files){
  const sku=file.name.replace(/\.mp4$/i,'');
  requireOk(sku&&sku.trim()===sku&&sku!==file.name&&file.type==='video/mp4'&&file.size>12&&await file.slice(4,8).text()==='ftyp','Нужен файл Артикул.mp4');
  requireOk(!seen.has(sku.toLowerCase()),'Повтор артикула · '+sku);seen.add(sku.toLowerCase());
  progress('Проверка · '+sku);
  const source=await read(sku);
  requireOk(!rows.some(r=>r.source.id===source.id),'Повтор ID · '+sku);
  rows.push({file,sku,source});
 }
 active();
 const label=wb?'WB · заменится видео карточки':'Ozon · только видеообложка через Яндекс Диск';
 if(!await confirm([label,...rows.map(({source,file})=>file.name+' → '+source.id)].join('\n')))return;
 for(const {file,sku,source} of rows){
  active();progress('Подготовка · '+sku);
  if(wb)await pause(950);
  active();
  const url=wb?null:await publish(sku,{number:32,file});
  requireOk(JSON.stringify(await read(sku))===JSON.stringify(source),'Карточка изменилась · '+sku);
  active();progress('Отправка · '+sku);
  if(wb){
   await upload(source.id,file);
   progress(sku+' · WB принял запрос, проверьте обработку');
  }else{
   requireOk(/^https:\/\//.test(url),'Нет ссылки на видео');
   const attribute={id:21845,complex_id:source.complex_id,values:[{value:url}]};
   const result=await request('updateAttributes',{items:[{offer_id:sku,attributes:[attribute]}]});
   const task=Number(result.task_id??result.result?.task_id);
   requireOk(validId(task),'Проверьте отправку · '+sku);
   progress(sku+' · задача '+task);
   await pause(1200);
   try{
    const response=await request('status',{task_id:task});
    const item=response.result?.items?.find(i=>i.offer_id===sku);
    const codes=(item?.errors||[]).map(e=>String(e.code||'ошибка').replace(/[^a-z_0-9а-я]/gi,'').slice(0,70));
    progress(sku+' · '+(item?.status||'проверьте обработку')+' '+codes.join(' '));
    if(item?.status==='failed'||codes.some(c=>/ATTRIBUT|COMPLEX|INVALID/i.test(c)))return;
   }catch{progress(sku+' · проверьте задачу на Ozon');}
  }
 }
}

export function videoPanel(doc,market){
 const panel=doc.createElement('details');
 panel.className='gallery-update';
 panel.innerHTML='<summary>Видео по артикулам · '+(market==='wb'?'WB':'Ozon')+'</summary><p>Имя файла должно совпадать с артикулом, например ABC.mp4. '+(market==='wb'?'Заменится видео товара.':'Обновится только видеообложка через Яндекс Диск.')+'</p><label>Ролики по артикулам<input type="file" accept="video/mp4,.mp4" multiple><output>Файлы не выбраны</output></label><button type="button">Сверить ролики</button><div role="status" aria-live="polite"></div>';
 const input=panel.querySelector('input');
 input.onchange=()=>{panel.querySelector('output').textContent='Выбрано файлов · '+input.files.length;};
 return panel;
}
