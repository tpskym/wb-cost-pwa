import {marketRequest,readAllWBCards,redact,wbUpdateDraft} from './marketplace-api.js?v=0.2.495';
import {confirmAction} from './listing-fields.js?v=0.2.495';

const pending=new Set();

function parseHashtags(text){
 const tags=text.split(/[\s,;]+/u).filter(Boolean);
 if(tags.some(tag=>!/^#[\p{L}\p{N}_]+$/u.test(tag)||Array.from(tag).length>30)){
  throw Error('Каждый хештег должен начинаться с # и содержать до 30 символов. Используйте буквы, цифры и подчёркивания.');
 }
 if(tags.length>30)throw Error('Для одного товара можно отправить до 30 хештегов.');
 return tags;
}

async function findWBCard(request,sku){
 const cards=(await readAllWBCards(request,sku)).filter(card=>card.vendorCode===sku);
 if(cards.length!==1||!Number.isSafeInteger(cards[0].nmID)||cards[0].nmID<=0){
  throw Error('Не удалось однозначно найти карточку WB с артикулом '+sku+'.');
 }
 return cards[0];
}

async function findOzonCard(request,sku){
 const result=await request('details',{filter:{offer_id:[sku],visibility:'ALL'},limit:100});
 const rows=Array.isArray(result.result)?result.result:result.result?.items??result.items??[];
 const cards=rows.filter(card=>card.offer_id===sku);
 if(cards.length!==1)throw Error('Не удалось однозначно найти карточку Ozon с артикулом '+sku+'.');
 return cards[0];
}

function wbDescriptionUpdate(card,text){
 const body=wbUpdateDraft(card);
 const item=body[0];
 item.description=text;
 if(card.gtin)item.gtin=card.gtin;
 if(card.documents){
  const {items,excludeDocuments}=card.documents;
  const documentKeys=['id','type','number','productNumber','tradeName','applicant','startDate','endDate','isEndless'];
  item.documents={};
  if(Array.isArray(items)){
   item.documents.items=items.map(document=>{
    if(!document.id)throw Error('WB не вернул ID разрешительного документа. Обновление описания остановлено.');
    return Object.fromEntries(documentKeys.filter(key=>key in document).map(key=>[key,document[key]]));
   });
  }
  if(typeof excludeDocuments==='boolean')item.documents.excludeDocuments=excludeDocuments;
 }
 return body;
}

async function ozonHashtagAttribute(request,card,tags,cache=new Map()){
 const categoryId=Number(card.description_category_id),typeId=Number(card.type_id);
 if(!categoryId||!typeId)throw Error('Ozon не вернул категорию или тип товара.');
 const key=categoryId+':'+typeId;
 if(!cache.has(key))cache.set(key,await request('attributes',{description_category_id:categoryId,type_id:typeId,language:'DEFAULT'}));
 const defs=cache.get(key).result??[];
 const exact=defs.filter(a=>Number(a.id)===23171);
 const definitions=exact.length?exact:defs.filter(a=>/^#?\s*х[еэ]штеги$/iu.test(a.name?.trim()));
 const [attribute]=definitions;
 const id=Number(attribute?.id);
 if(definitions.length!==1||!Number.isSafeInteger(id)||id<=0||Number(attribute.dictionary_id)||Number(attribute.attribute_complex_id)){
  throw Error('Нет однозначного текстового поля хештегов для категории '+key+'.');
 }
 const multi=attribute.is_collection===true;
 const limit=multi?(Number(attribute.max_value_count)||30):30;
 if(tags.length>limit)throw Error('Для этого товара Ozon принимает до '+limit+' хештегов.');
 return {id,complex_id:0,values:(multi?tags:[tags.join(' ')]).map(value=>({value}))};
}

export async function publishProductCardText({market,field,sku,text,request,confirm,isActive=()=>true}){
 sku=sku?.trim();
 if(!sku)throw Error('Сначала заполните артикул товара.');
 const hashtags=field==='hashtags';
 const label=hashtags?'хештеги':'описание';
 if(!text.trim())throw Error('Сначала заполните '+label+'.');
 if(market==='wb'&&field==='description'){
  const card=await findWBCard(request,sku);
  if(!isActive()||!await confirm({label,preview:text,cardName:card.title,cardId:card.nmID}))return '';
  if(!isActive())return '';
  // WB replaces the card. Preserve the fields from a fresh read after confirmation.
  const fresh=await findWBCard(request,sku);
  if(!isActive())return '';
  if(fresh.nmID!==card.nmID||fresh.description!==card.description){
   throw Error('Карточка или её описание изменились. Откройте подтверждение заново.');
  }
  const response=await request('update',wbDescriptionUpdate(fresh,text));
  if(response.error!==false||Object.keys(response.additionalErrors??{}).length){
   throw Error('WB не подтвердил приём изменений. Проверьте карточку в кабинете WB.');
  }
  return 'WB принял описание на обработку.';
 }
 if(market!=='ozon'||!['description','hashtags'].includes(field))throw Error('Это поле нельзя выгрузить на выбранную площадку.');
 const tags=hashtags?parseHashtags(text):null;
 if(tags&&!tags.length)throw Error('Сначала заполните хештеги.');
 const card=await findOzonCard(request,sku);
 const attribute=hashtags?await ozonHashtagAttribute(request,card,tags):{id:4191,complex_id:0,values:[{value:text}]};
 if(!isActive()||!await confirm({label,preview:tags?tags.join(' '):text,cardName:card.name,cardId:card.id}))return '';
 if(!isActive())return '';
 const result=await request('updateAttributes',{items:[{offer_id:sku,attributes:[attribute]}]});
 const taskId=Number(result.task_id??result.result?.task_id);
 if(!Number.isSafeInteger(taskId)||taskId<=0)throw Error('Ozon не вернул номер задачи. Проверьте карточку в кабинете Ozon.');
 return 'Ozon принял '+label+' на обработку · задача № '+taskId+'.';
}

export function bindProductCardText(root,product,getCredentials,getProducts=()=>[product]){
 for(const panel of root.querySelectorAll("[data-tag-batch]"))bindTags(panel,getCredentials,getProducts);
 for(const button of root.querySelectorAll('[data-publish-card-text]'))button.onclick=async()=>{
  const market=button.dataset.publishCardText;
  const section=button.closest('[data-card-text-field]');
  const field=section.dataset.cardTextField;
  const input=section.querySelector('textarea');
  const status=section.querySelector('[data-card-text-status]');
  const sku=product.sku?.trim();
  const key=market+':'+sku;
  if(pending.has(key)){status.textContent='Дождитесь завершения предыдущей отправки этой карточки.';return;}
  pending.add(key);
  button.disabled=true;
  status.textContent='Проверяю карточку…';
  const platform=market==='wb'?'Wildberries':'Ozon';
  const credentials=getCredentials();
  const text=input.value;
  try{
   status.textContent=await publishProductCardText({
    market,field,sku,text,
    isActive:()=>button.isConnected&&product.sku?.trim()===sku&&input.value===text,
    request:(operation,body)=>marketRequest(market,operation,credentials,body),
    confirm:({label,preview,cardName,cardId})=>confirmAction(
     [cardName||product.name,'Артикул '+sku,cardId?'Карточка № '+cardId:'','Текст заменит '+label+' в карточке.'].filter(Boolean).join('\n'),
     {title:'Выгрузить '+label+' в '+platform+'?',accept:'Выгрузить в '+platform,preview,document:button.ownerDocument}
    )
   });
  }catch(error){status.textContent=redact(error.message,credentials);}
  finally{
   pending.delete(key);
   button.disabled=false;
   if(button.isConnected&&button.ownerDocument.activeElement===button.ownerDocument.body)button.focus({preventScroll:true});
  }
 };
}

function tagKey(text){
 return [...new Set(text.toLowerCase().split(/[\s,;]+/u).filter(Boolean))].sort().join(' ');
}

export async function compareTags(products,input,request){
 const skus=[...new Set(input.trim().split(/[\s,;]+/u).filter(Boolean))];
 if(!skus.length)throw Error('Введите артикулы.');
 const local=skus.map(sku=>{
  const matches=products.filter(p=>p.sku?.trim()===sku);
  if(matches.length!==1)throw Error('Проверьте артикул в базе: '+sku);
  const tags=parseHashtags(matches[0].hashtags||'');
  if(!tags.length)throw Error('Нет хештегов: '+sku);
  return {sku,tags};
 });
 const cache=new Map(),changes=[];
 for(let i=0;i<local.length;i+=50){
  const group=local.slice(i,i+50);
  const result=await request('details',{filter:{offer_id:group.map(p=>p.sku),visibility:'ALL'},limit:100});
  const rows=Array.isArray(result.result)?result.result:result.result?.items??result.items??[];
  for(const {sku,tags} of group){
   const cards=rows.filter(c=>c.offer_id===sku);
   if(cards.length!==1)throw Error('Проверьте артикул Ozon: '+sku);
   const card=cards[0],attr=await ozonHashtagAttribute(request,card,tags,cache);
   const old=(card.attributes??[]).filter(a=>Number(a.id)===attr.id).flatMap(a=>a.values??[]).map(v=>v.value).join(' ');
   if(tagKey(old)!==tagKey(tags.join(' ')))changes.push({offer_id:sku,attributes:[attr]});
  }
 }
 return {total:local.length,changes};
}

function bindTags(panel,getCredentials,getProducts){
 const report=panel.querySelector('[data-report]'),input=panel.querySelector('[data-skus]');
 for(const button of panel.querySelectorAll('button'))button.onclick=async()=>{
  const send=button.hasAttribute('data-send-tags'),credentials=getCredentials();
  const request=(op,body)=>marketRequest('ozon',op,credentials,body);
  const controls=panel.querySelectorAll('button,textarea');
  controls.forEach(el=>el.disabled=true);
  report.textContent='Сверяем хештеги с Ozon…';
  let sent=0;
  try{
   const {total,changes}=await compareTags(getProducts(),input.value,request);
   const preview=changes.map(item=>item.offer_id+' → '+item.attributes[0].values.map(v=>v.value).join(' ')).join('\n');
   report.textContent='Проверено '+total+'. Совпадают '+(total-changes.length)+'. Отличаются '+changes.length+'.\n'+preview;
   if(!send||!changes.length||!panel.isConnected)return;
   if(!await confirmAction('Заменить только хештеги в карточках Ozon. Количество товаров — '+changes.length+'.',{title:'Выгрузить хештеги в Ozon?',accept:'Выгрузить в Ozon',preview,document:panel.ownerDocument}))return;
   report.textContent='Отправка хештегов…';
   for(let i=0;i<changes.length;i+=50){
    if(!panel.isConnected)return;
    const items=changes.slice(i,i+50);
    const res=await request('updateAttributes',{items});
    const task=Number(res.task_id??res.result?.task_id);
    if(!Number.isSafeInteger(task)||task<=0)throw Error('Нет номера задачи Ozon.');
    sent+=items.length;
    report.textContent+='\nПринято на обработку '+sent+' из '+changes.length+' · задача № '+task;
   }
   report.textContent+='\nПосле обработки нажмите «Сверить хештеги Ozon».';
  }catch(error){report.textContent='Принято на обработку '+sent+'. '+redact(error.message,credentials);}
  finally{controls.forEach(el=>el.disabled=false);}
 };
}
