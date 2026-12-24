import {readAllWBCards,wbUpdateDraft,ozonUpdateDraft,prepareOzonUpdate,validateListing} from './marketplace-api.js?v=0.2.550';
import {snapshot} from './photo-batch.js?v=0.2.548';
import {readOzonPrice} from './price-editor.js?v=0.2.392';

function check(value,message){if(!value)throw Error(message);}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function pixels(blob,width=96){
 const image=await createImageBitmap(blob);
 try{
  const c=document.createElement('canvas');c.width=width;c.height=width*4/3;
  const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,0,0,c.width,c.height);
  return {ratio:image.width/image.height,data:ctx.getImageData(0,0,c.width,c.height).data};
 }finally{image.close();}
}
export function sameSlide(a,b){
 if(Math.abs(a.ratio-b.ratio)>.01||a.data.length!==b.data.length||!a.data.length)return false;
 let delta=0,large=0;
 for(let i=0;i<a.data.length;i+=4){
  const gap=Math.max(...[0,1,2].map(j=>Math.abs(a.data[i+j]-b.data[i+j])));
  delta+=gap;if(gap>25)large++;
 }
 const n=a.data.length/4;
 return delta/n<6&&large/n<.012;
}
async function readPhoto(url){
 const u=new URL(url);
 check(u.protocol==='https:'&&!u.username&&!u.password&&/(^|\.)(ozone\.ru|ozon\.ru|wbbasket\.ru|wb\.ru|wildberries\.ru)$/.test(u.hostname),'Неизвестный адрес фото');
 const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 check(response.ok&&response.headers.get('content-type')?.startsWith('image/'),'Фото недоступно для сравнения');
 return response.blob();
}
async function match(url,file){
 return sameSlide(await pixels(await readPhoto(url)),await pixels(file));
}
export async function previewMatch(url,file,show){
 const remote=new URL(url);
 if(/(^|\.)wbbasket\.ru$/.test(remote.hostname)&&!remote.search)remote.searchParams.set('v',Date.now());
 const blob=await readPhoto(remote.href);
 show(blob);
 if(sameSlide(await pixels(blob),await pixels(file)))return true;
 if(sameSlide(await pixels(blob,30),await pixels(file,30)))return 'similar';
 return false;
}
async function load(market,p,request){
 if(market==='wb'){
  const cards=(await readAllWBCards(request,p.sku)).filter(c=>c.vendorCode===p.sku);
  const gallery=snapshot(market,p.sku,cards),card=cards[0];
  check(gallery.id===p.id&&card.imtID===p.model&&card.subjectID===p.category,'Не совпадают ID, предмет или группа WB');
  return {gallery,body:wbUpdateDraft(card),video:card.video,docs:card.documents?.excludeDocuments};
 }
 const info=await request('info',{offer_id:[p.sku],product_id:[],sku:[]});
 const cards=(info.items||info.result?.items||[]).filter(c=>c.offer_id===p.sku);
 const gallery=snapshot(market,p.sku,cards),card=cards[0];
 check(gallery.id===p.id&&card.model_info?.model_id===p.model&&!gallery.images360.length&&!card.is_archived,'Проверьте ID, группу, архив и 360° Ozon');
 const detail=await request('details',{filter:{offer_id:[p.sku],visibility:'ALL'},limit:1});
 const rows=(detail.result?.items||detail.result||[]).filter(x=>x.offer_id===p.sku);
 check(rows.length===1&&Number(rows[0].id)===p.id&&rows[0].description_category_id===p.category&&rows[0].type_id===p.type,'Проверьте категорию и тип Ozon');
 const body=ozonUpdateDraft(card,rows[0]),item=body.items[0];
 check(item.attributes?.length&&item.images?.length===gallery.images.length,'Неполная карточка Ozon');
 const price=await readOzonPrice(request,p.sku);
 check(Number(price.price)>0&&price.currency_code===item.currency_code,'Не подтверждена цена или валюта Ozon');
 item.price=String(price.price);item.old_price=String(price.old_price||0);
 return {gallery,body,minimum:price.min_price};
}

function updateCover(source,p,media){
 const body=structuredClone(source.body),item=body.items[0];
 check(item.offer_id===p.sku&&item.images?.length===p.count,'Состав галереи изменился');
 const fields=(item.complex_attributes||[]).flatMap(g=>g.attributes||[]).filter(a=>Number(a.id)===21845);
 check(fields.length===1&&fields[0].values?.length===1,'Нужна одна существующая видеообложка');
 item.images[0]=media.images[0];
 item.color_image=media.color;
 fields[0].values=[{value:media.cover}];
 return prepareOzonUpdate(body);
}

export function updateFields(market,source,p,media){
 const body=structuredClone(source.body);
 check(p.title?.trim()&&p.desc?.trim()&&p.kit?.trim()&&p.pack?.length===3&&p.pack.every(x=>Number.isSafeInteger(x)&&x>0)&&Number.isFinite(p.weight)&&p.weight>0&&Number.isSafeInteger(p.gross)&&p.gross>p.weight,'Проверьте текст, размеры и вес');
 if(market==='wb'){
  const item=body[0];
  check(Number.isFinite(p.grossExact)&&p.grossExact>p.weight&&Math.ceil(p.grossExact)===p.gross,'Проверьте вес брутто WB');
  check(item.nmID===p.id&&item.vendorCode===p.sku&&p.title.length<=60,'Проверьте заголовок и ID WB');
  item.title=p.title;item.description=p.desc;
  const [length,width,height]=p.pack.map(v=>Math.ceil(v/10));
  item.dimensions={length,width,height,weightBrutto:Number((p.grossExact/1000).toFixed(5))};
  const kit=item.characteristics.find(a=>a.id===378533);
  check(kit,'Не найдена комплектация WB');kit.value=[p.kit];
  if(source.docs===true)item.documents={excludeDocuments:true};
  return body;
 }
 const item=body.items[0];
 check(item.offer_id===p.sku&&item.dimension_unit==='mm'&&item.weight_unit==='g','Проверьте артикул и единицы измерения Ozon');
 item.name=p.title;[item.depth,item.width,item.height]=p.pack;item.weight=p.gross;
 for(const [id,value] of [[4180,p.title],[4191,p.desc],[4384,p.kit],[4383,String(p.weight)],[4382,p.dims.join('х')],[23171,p.tags]]){
  check(value?.trim(),'Пустое поле '+id);
  const attr={id,complex_id:0,values:[{value}]};
  const i=item.attributes.findIndex(a=>Number(a.id)===id);
  if(i<0)item.attributes.push(attr);else item.attributes[i]=attr;
 }
 item.images=media.images;item.color_image=media.color;
 const groups=item.complex_attributes??=[];
 const covers=groups.flatMap(g=>g.attributes||[]).filter(a=>a.id===21845);
 check(covers.length<=1&&groups.every(g=>Array.isArray(g.attributes)),'Неоднозначные группы видео Ozon');
 const attr=(complex_id,id,value)=>({complex_id,id,values:[{value}]});
 if(covers.length)covers[0].values=[{value:media.cover}];
 else groups.push({attributes:[attr(100002,21845,media.cover)]});
 groups.push({attributes:[attr(100001,21841,media.movie),attr(100001,21837,p.title)]});
 return prepareOzonUpdate(body);
}

function replaceMovie(source,p,url){
 const body=structuredClone(source.body),item=body.items[0];
 check(item.offer_id===p.sku&&p.movieTitle?.trim(),'Проверьте название ролика и артикул');
 const matches=[];
 for(const group of item.complex_attributes||[]){
  const titles=group.attributes.filter(a=>Number(a.id)===21837);
  if(!titles.some(a=>a.values?.some(v=>v.value===p.movieTitle)))continue;
  const links=group.attributes.filter(a=>Number(a.id)===21841);
  check(titles.length===1&&titles[0].values.length===1&&links.length===1&&links[0].values?.length===1&&links[0].values[0].value,'Нельзя однозначно определить ссылку ролика Ozon');
  matches.push(links[0]);
 }
 check(matches.length===1,'Нужен ровно один ролик Ozon с указанным названием');
 matches[0].values=[{value:url}];
 return prepareOzonUpdate(body);
}

export async function updateGalleryBatch({market,files,video,request,publish,upload,confirm,progress,active,compare=match,pause=sleep}){
 const folders=new Map();
 for(const file of files){
  const [,sku,...parts]=file.webkitRelativePath.split('/');
  if(!sku||file.name.startsWith('.'))continue;
  if(!folders.has(sku))folders.set(sku,new Map());
  const group=folders.get(sku),key=parts.join('/');
  check(!group.has(key),'Повтор файла '+key);group.set(key,file);
 }
 check(folders.size>0&&folders.size<=50,'Нужна общая папка с 1–50 артикулами');
 const movie=async f=>check(f?.type==='video/mp4'&&f.size>12&&await f.slice(4,8).text()==='ftyp','Проверьте MP4');
 let coverOnly;
 const rows=[];
 for(const [sku,group] of folders){
  active();progress(sku+' · чтение карточки');
  check(group.has('update.json'),'Не найден update.json для '+sku);
  const p=JSON.parse(await group.get('update.json').text());
  check(p.sku===sku&&p.market===market&&Number.isSafeInteger(p.model)&&p.model>0,'Проверьте артикул, группу и площадку');
  if(p.mode==='movie'){
   check(market==='ozon'&&folders.size===1&&group.size===1,'Для замены видеоролика Ozon нужен один артикул и только update.json');
   await movie(video);
   const source=await load(market,p,request);
   const errors=validateListing(market,'update',replaceMovie(source,p,'https://example.org/video'));
   check(!errors.length,errors.join(', '));
   active();
   if(!await confirm('Заменить ролик Ozon «'+p.movieTitle+'» файлом «'+video.name+'»? Фото и видеообложка сохранятся.\n'+sku+' · ID '+p.id))return;
   active();progress(sku+' · загрузка ролика');
   const url=await publish(sku,{file:video,number:33});
   active();const fresh=await load(market,p,request);
   check(unchanged(fresh,source),sku+' · карточка изменилась. Проверьте заново');
   active();progress(sku+' · отправка изменений, перед повтором проверьте площадку');
   const response=await request('update',replaceMovie(fresh,p,url));
   const task=response?.result?.task_id||response?.task_id;
   check(task,sku+' · Ozon не подтвердил задачу');
   progress(sku+' · задача '+task+' · проверьте результат Ozon');
   return;
  }
  check(p.mode===undefined||p.mode==='cover','Неизвестный режим обновления');
  if(coverOnly===undefined)coverOnly=p.mode==='cover';
  check(coverOnly===(p.mode==='cover'),'Не смешивайте режимы в одной папке');
  if(coverOnly)check(market==='ozon'&&!video&&Number.isSafeInteger(p.count)&&p.count>0&&p.count<=30,'Для замены обложки Ozon укажите число фото и не выбирайте общий ролик');
  else await movie(video);
  const pictures=dir=>[...group].filter(([key])=>key.startsWith(dir+'/')).sort(([a],[b])=>a.localeCompare(b)).map(([key,file],i)=>{
   check(key===dir+'/'+String(i+1).padStart(3,'0')+'.jpg'&&file.type==='image/jpeg'&&file.size,'Нужны JPG с 001 по порядку');
   return file;
  });
  const old=pictures('До'),images=pictures('Фото');
  if(coverOnly)check(old.length===1&&images.length===1,"Для обложки нужна только фотография 001");
  check(old.length&&images.length>=old.length&&images.length<=30,'Проверьте число фотографий');
  const cover=group.get('Ozon/Видеообложка.mp4'),color=group.get('Ozon/Образец цвета.jpg');
  if(market==='ozon'){await movie(cover);check(color?.size&&color.type==='image/jpeg','Нужен образец цвета');}
  const source=await load(market,p,request);
  check(source.gallery.images.length===(coverOnly?p.count:old.length),sku+' · изменилось число фото. Проверьте дополнительные материалы');
  for(let i=0;i<old.length;i++){
   active();
   let equal=false;
   try{equal=await compare(source.gallery.images[i],old[i]);}catch{throw Error(sku+' · не удалось сравнить фото '+(i+1));}
   check(equal,sku+' · не совпадает фото '+(i+1)+'. Проверьте галерею');
  }
  const sample='https://example.org/media';
  const preview=coverOnly?updateCover(source,p,{images:[sample],color:sample,cover:sample}):updateFields(market,source,p,{images:images.map(()=>sample),color:sample,cover:sample,movie:sample});
  const errors=validateListing(market,'update',preview);
  check(!errors.length,errors.join(', '));
  rows.push({p,source,images,color,cover});
  progress(sku+' · совпало фото: '+old.length);
 }
 active();
 const warning=market==='wb'?'Прежнее видео WB будет заменено.':'Будет заменена видеообложка и добавлен ролик Ozon. Прежние ролики сохранятся.';
 const list=rows.map(({p,images})=>p.sku+' · ID '+p.id+' · '+images.length+' фото · '+p.title);
 if(coverOnly){
  const summary=rows.map(({p})=>p.sku+' · ID '+p.id+' · фото 001 из '+p.count).join('\n');
  if(!await confirm('Заменить главное фото, образец цвета и видеообложку Ozon? Остальные фото и ролики сохранятся.\n'+summary))return;
 }else if(!await confirm('Обновить тексты, комплектацию, вес, размеры упаковки и фото? '+warning+' Файл «'+video.name+'».\n'+list.join('\n')))return;
 let movieURL;
 for(const {p,source,images,color,cover} of rows){
  active();progress(p.sku+' · подготовка файлов');
  const put=async(file,number)=>{
   for(let attempt=0;;attempt++){
    active();
    try{return await publish(p.sku,{file,number});}
    catch(e){if(attempt>=2||!/^Не удалось загрузить фото на Диск$|^Нет ответа Яндекс Диска|^Яндекс Диск · HTTP (429|5\d\d)\b/.test(e.message))throw e;await pause((attempt+1)*3000);}
   }
  };
  const media={images:[]};
  if(market==='ozon'){
   if(!coverOnly){movieURL??=await put(video,33);media.movie=movieURL;}
   media.cover=await put(cover,32);media.color=await put(color,31);
   for(let i=0;i<images.length;i+=2){
    const pair=await Promise.allSettled(images.slice(i,i+2).map((file,j)=>put(file,i+j+1)));
    const failure=pair.find(x=>x.status==='rejected');
    if(failure)throw failure.reason;
    media.images.push(...pair.map(x=>x.value));
   }
  }
  active();const fresh=await load(market,p,request);
  check(unchanged(fresh,source),p.sku+' · карточка изменилась. Проверьте заново');
  const body=coverOnly?updateCover(fresh,p,media):updateFields(market,fresh,p,media);
  active();progress(p.sku+' · отправка изменений, перед повтором проверьте площадку');
  const result=await request('update',body);
  if(market==='wb'){
   for(let i=0;i<images.length;i++){await pause(950);active();await upload(p.id,i+1,images[i]);}
   await pause(950);active();await upload(p.id,1,video);
   progress(p.sku+' · запросы приняты, проверьте WB');
  }else{
   const task=result?.result?.task_id||result?.task_id;
   check(task,p.sku+' · Ozon не подтвердил задачу');
   progress(p.sku+' · задача '+task+' · проверьте результат Ozon');
  }
 }
}
function unchanged(a,b){
 const order=x=>{
  const copy=structuredClone(x);
  const item=copy.body.items?.[0]||copy.body[0];
  const byId=(a,b)=>a.id-b.id;
  item.characteristics?.sort(byId);item.attributes?.sort(byId);
  for(const g of item.complex_attributes||[])g.attributes.sort(byId);
  item.complex_attributes?.sort((a,b)=>a.attributes[0]?.complex_id-b.attributes[0]?.complex_id);
  return JSON.stringify(copy);
 };
 return order(a)===order(b);
}

export async function checkPhotoOrder(images,files,compare=match){
 const different=[],unavailable=[],similar=[];
 if(!images.length||images.length!==files.length)throw Error('Разное число фото');
 for(let i=0;i<images.length;i++){
  try{
   const result=await compare(images[i],files[i],i);
   if(result==='similar')similar.push(i+1);
   else if(!result)different.push(i+1);
  }
  catch{unavailable.push(i+1);}
 }
 return 'Совпало фото '+(images.length-different.length-unavailable.length-similar.length)+' из '+images.length+
  (similar.length?' · похожи после уменьшения № '+similar.join(', '):'')+
  (different.length?' · отличаются № '+different.join(', '):'')+
  (unavailable.length?' · недоступны № '+unavailable.join(', '):'');
}
