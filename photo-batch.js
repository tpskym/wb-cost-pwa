import {marketRequest,readAllWBCards,uploadWBPhoto} from './marketplace-api.js?v=0.2.521';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const check=(condition,message)=>{if(!condition)throw Error(message);};
const norm=value=>String(value??'').trim().normalize('NFC');
export function mapPhotos(files,products,single=false){
 const rows=new Map(), bySku=new Map();
 for(const product of products){
  const sku=norm(product.sku);
  if(sku)bySku.set(sku,!bySku.has(sku));
 }
 const input=Array.from(files).filter(f=>!f.name.startsWith('.'));
 const parts=f=>norm(f.webkitRelativePath||f.name).split('/').slice(0,-1);
 const hasNew=input.some(f=>parts(f).includes('Новые слайды'));
 for(const file of input){
  const folders=parts(file);
  if(hasNew&&!folders.includes('Новые слайды'))continue;
  const match=/^(\d{1,3})(?!\d).*\.(png|jpe?g)$/i.exec(file.name);
  check(match&&Number(match[1])&&file.size>0,'Нужен JPG или PNG с номером в начале имени · '+file.name);
  const hits=folders.filter(key=>bySku.has(key));
  const sku=single&&!folders.length&&products.length===1?norm(products[0].sku):hits[0];
  check(bySku.get(sku)&&hits.length<=1,'Не удалось однозначно определить артикул · '+(file.webkitRelativePath||file.name));
  const number=Number(match[1]);
  if(!rows.has(sku))rows.set(sku,[]);
  const list=rows.get(sku);
  check(!list.some(x=>x.number===number),'Повтор номера '+number+' · '+sku);
  list.push({file,number});
 }
 check(rows.size,'Выберите фотографии или папку с артикулами');
 return Array.from(rows,([sku,changes])=>({sku,changes:changes.sort((a,b)=>a.number-b.number)}));
}

function links(value){
 const list=Array.isArray(value)?value:value?[value]:[];
 check(list.every(url=>typeof url==='string'&&/^https:\/\//.test(url)),'Неизвестный формат ссылки на фото');
 check(list.every(url=>!/(?:\.mp4|\.mov|\.webm|\.m3u8)(?:[?#]|$)/i.test(url)),'Видео среди фотографий. Замена остановлена.');
 return [...list];
}
export function snapshot(market,sku,cards){
 const matches=cards.filter(c=>(market==='wb'?c.vendorCode:c.offer_id)===sku);
 check(matches.length===1,'Нет единственной карточки с точным артикулом '+sku);
 const [card]=matches,id=Number(market==='wb'?card.nmID:card.id);
 check(Number.isSafeInteger(id)&&id>0,'Неизвестен ID товара');
 if(market==='wb')check(Array.isArray(card.photos)||card.photos===null,'WB не передал данные о фото');
 if(market==='wb')return {id,images:links((card.photos||[]).map(p=>p.big||p.c516x688||p.c246x328))};
 const first=links(card.primary_image),images=links(card.images),color=links(card.color_image);
 check(first.length<=1&&color.length<=1&&Array.isArray(card.images),'Неполные данные фото Ozon');
 if(first.length&&images[0]!==first[0])images.unshift(first[0]);
 check(new Set(images).size===images.length,'Дубли в галерее Ozon');
 return {id,sku,images,images360:links(card.images360),color_image:color[0]||''};
}
export function fullGallery(before,changes,limit){
 return changes.length>before.images.length&&changes.length<=limit&&changes.every((c,i)=>c.number===i+1);
}
export function galleryOrder(before,changes,remove=[],expand=false){
 if(expand){
  check(before.images.length&&!remove.length&&fullGallery(before,changes,50),'Для расширения нужна полная галерея без пропусков и удалений');
  return changes.map(c=>c.number);
 }
 const order=before.images.map((_,i)=>i+1);
 if(!order.length){
  check(!remove.length&&changes.length>0&&changes.length<=50&&changes.every((x,i)=>x.number===i+1),'Для пустой галереи Ozon нужны номера от 01 подряд, до 50 фото');
  return changes.map(c=>c.number);
 }
 const selected=[...remove,...changes.map(c=>c.number)];
 check(selected.length&&selected.every(n=>Number.isInteger(n)&&n>=1&&n<=order.length),'Выберите существующие фото');
 check(new Set(selected).size===selected.length,'Укажите разные номера для замены и удаления');
 check(remove.length<order.length,'Оставьте хотя бы одно фото');
 return order.filter(n=>!remove.includes(n));
}
export function ozonBody(before,changes,urls,remove=[],expand=false){
 const order=galleryOrder(before,changes,remove,expand);
 const slots=[...before.images];
 check(urls.length===changes.length,'Нет ссылок на фото');
 changes.forEach(({number},i)=>{
  slots[number-1]=urls[i];
 });
 const images=order.map(n=>slots[n-1]);
 links(images);
 check(before.sku&&images.length<=50&&!before.images360.length,'Ozon v2 · проверьте артикул, число фото и наличие 360°');
 return {items:[{offer_id:before.sku,primary_image:images[0],images:images.slice(1),...(before.color_image?{color_image:before.color_image}:{})}]};
}

export function diskClient(token,send=fetch){
 const api=async(method,route,params={},mkdir=false)=>{
  check(token,'Подключите Яндекс Диск');
  let response;
  try{
   response=await send('https://cloud-api.yandex.net/v1/disk'+route+'?'+new URLSearchParams(params),{
    method,headers:{Authorization:'OAuth '+token},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
  }catch{throw Error('Нет ответа Яндекс Диска. Проверьте сеть и разрешения браузера.');}
  if(mkdir&&response.status===409)return;
  check(response.ok,'Яндекс Диск · HTTP '+response.status+' · проверьте доступ и свободное место');
  if(method==='GET')return response.json();
 };
 const photoPath=sku=>{
  check(typeof sku==='string'&&sku.trim()===sku&&sku&&!/[\/\\\x00-\x1f]/.test(sku)&&sku!=='.'&&sku!=='..','Недопустимый артикул для Диска');
  return '/Мастерская/Ozon/'+sku;
 };
 async function inventory(sku){
  const path=photoPath(sku),files=[];
  let total,offset=0;
  do{
   const folder=await api('GET','/resources',{path,limit:100,offset,sort:'name'});
   const page=folder?._embedded;
   check(folder?.type==='dir'&&folder.path==='disk:'+path&&Array.isArray(page?.items)&&Number.isSafeInteger(page.total)&&page.total>=0&&page.offset===offset&&(total===undefined||page.total===total),'Не удалось сверить папку Диска');
   total=page.total;
   check(page.items.length||!total,'Неполный список файлов Диска');
   for(const f of page.items){
    if(f.type!=='file'||!/^\d{3}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(png|jpe?g)$/i.test(f.name))continue;
    check(f.path==='disk:'+path+'/'+f.name&&/^[a-f0-9]{32}$/i.test(f.md5)&&Number.isSafeInteger(f.size),'Проверьте метаданные фотографий на Диске');
    files.push({name:f.name,md5:f.md5,size:f.size,sha256:f.sha256||''});
   }
   offset+=page.items.length;
  }while(offset<total);
  check(offset===total&&new Set(files.map(f=>f.name)).size===files.length,'Список изменился. Повторите проверку Диска');
  return {sku,files,other:total-files.length};
 }
 async function trashPhotos(plan,notify=()=>{}){
  const fresh=await inventory(plan.sku);
  check(fresh.files.length&&JSON.stringify(fresh)===JSON.stringify(plan),'Папка изменилась. Повторите проверку Диска');
  for(const [i,f] of fresh.files.entries()){
   notify(i+1,fresh.files.length);
   await api('DELETE','/resources',{path:photoPath(fresh.sku)+'/'+f.name,permanently:false,md5:f.md5});
  }
  return inventory(fresh.sku);
 }
 const folders=new Set();
 return {
  inventory,trashPhotos,
  test:()=>api('GET','',{fields:'user.display_name'}),
  async publish(sku,{number,file}){
   check(!/[\/\\\x00-\x1f]/.test(sku)&&!['.','..'].includes(sku),'Недопустимый артикул для Диска');
   let path='';
   for(const part of ['Мастерская','Ozon',sku]){
    path+='/'+part;
    if(!folders.has(path)){await api('PUT','/resources',{path},true);folders.add(path);}
   }
   path+='/'+String(number).padStart(3,'0')+'-'+crypto.randomUUID()+'.'+file.name.split('.').pop().toLowerCase();
   const {href}=await api('GET','/resources/upload',{path,overwrite:false});
   const url=new URL(href);
   check(url.protocol==='https:'&&/\.yandex\.(net|ru|com)$/.test(url.hostname),'Неизвестный адрес загрузки Диска');
   const result=await send(href,{method:'PUT',body:file,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(file.type==='video/mp4'?180000:60000)}).catch(()=>null);
   check(result?.ok,'Не удалось загрузить фото на Диск');
   const download=await api('GET','/resources/download',{path});
   const direct=new URL(download.href);
   check(direct.protocol==='https:'&&!direct.username&&!direct.password&&!direct.port&&/^([a-z0-9-]+\.)*disk\.yandex\.(ru|net|com)$/.test(direct.hostname),'Неизвестный адрес скачивания Диска');
   return download.href;
  }
 };
}

export function galleryClient(keys,disk,{request=marketRequest,upload=uploadWBPhoto,pause=wait}={}){
 async function read({market,sku}){
  const call=(op,body)=>request(market,op,keys,body);
  await pause(650);
  if(market==='wb'){
   const cards=await readAllWBCards(call,sku);
   const target=cards.filter(c=>c.vendorCode===sku);
   if(target.length===1&&target[0].photos==null){
    const empty=await readAllWBCards((op,body)=>{
     body.settings.filter.withPhoto=2;
     return call(op,body);
    },sku);
    const matches=empty.filter(c=>c.vendorCode===sku);
    check(matches.length===1&&matches[0].nmID===target[0].nmID&&(matches[0].photos==null||Array.isArray(matches[0].photos)&&!matches[0].photos.length),'WB не подтвердил пустую галерею');
    return snapshot(market,sku,[{...target[0],photos:[]}]);
   }
   return snapshot(market,sku,cards);
  }
  const data=await call('info',{offer_id:[sku],product_id:[],sku:[]});
  return snapshot(market,sku,data.items||data.result?.items||[]);
 }
 async function replace(row,notify=()=>{}){
  const {before,market,changes,sku,remove=[]}=row;
  if(remove.length){
   check(market==='ozon','Удаление доступно только для Ozon');
   galleryOrder(before,changes,remove);
  }
  const unchanged=async()=>{
   check(JSON.stringify(await read(row))===JSON.stringify(before),'Галерея изменилась. Проверьте заново.');
  };
  if(row.expand){
   check(!row.initial&&before.images.length&&!remove.length&&fullGallery(before,changes,market==='wb'?30:50),'Проверьте полный комплект для расширения галереи');
  }else if(row.initial&&market==='ozon'){
   check(before.sku===sku&&Array.isArray(before.images360),'Проверьте артикул и галерею Ozon');
   check(!before.images.length,'Ожидалась пустая галерея Ozon');
   galleryOrder(before,changes,remove);
  }else if(row.initial){
   check(market==='wb'&&!before.images.length&&changes.length>0&&changes.length<=30&&changes.every((x,i)=>x.number===i+1),'Для пустой галереи WB нужны номера от 001 подряд, до 30 фото');
  }else check(new Set(changes.map(c=>c.number)).size===changes.length&&changes.every(x=>before.images[x.number-1]),'Позиция вне галереи');
  await unchanged();
  if(market==='wb'){
   for(const {number,file} of changes){
    await pause(700);
    notify('Отправка № '+number);
    await upload(keys,before.id,number,file);
   }
  }else{
   check(before.sku===sku&&!before.images360.length,'Ozon · замена остановлена для защиты 360° или при несовпадении артикула');
   const urls=[];
   for(const change of changes){
    notify('Яндекс Диск · № '+change.number);
    urls.push(await disk.publish(sku,change));
   }
   await unchanged();
   notify('Отправка в Ozon');
   const result=await request('ozon','importPictures',keys,ozonBody(before,changes,urls,remove,row.expand));
   const task=Number(result.result?.task_id??result.task_id);
   check(Number.isSafeInteger(task)&&task>0,'Нет номера задания Ozon. Проверьте результат перед повтором.');
   for(let attempt=0;attempt<10;attempt++){
    notify('Проверка задания Ozon '+task);
    await pause(3000);
    const status=await request('ozon','status',keys,{task_id:task});
    const item=status.result?.items?.find(x=>x.offer_id===sku);
    if(!item)continue;
    const errors=(item.errors||[]).filter(e=>!['warning','info'].includes(String(e.level).toLowerCase()));
    const detail=String(errors[0]?.message||errors[0]?.code||item.status).replace(/https?:\/\/\S+/g,'[ссылка]').slice(0,150);
    check(!errors.length&&!['failed','error','declined'].includes(item.status),'Задание Ozon '+task+' · '+detail);
    if(['imported','success','processed'].includes(item.status))return;
   }
   throw Error('Задание Ozon '+task+' ещё не подтверждено. Проверьте результат позже.');
  }
 }
 return {read,replace};
}
