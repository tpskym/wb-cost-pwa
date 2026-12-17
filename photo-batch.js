import {marketRequest,readAllWBCards,uploadWBPhoto} from './marketplace-api.js?v=0.2.510';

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
 if(market==='wb')return {id,images:links((card.photos||[]).map(p=>p.big||p.c516x688||p.c246x328))};
 const first=links(card.primary_image),images=links(card.images),color=links(card.color_image);
 check(first.length<=1&&color.length<=1&&Array.isArray(card.images),'Неполные данные фото Ozon');
 if(first.length&&images[0]!==first[0])images.unshift(first[0]);
 check(new Set(images).size===images.length,'Дубли в галерее Ozon');
 return {id,images,images360:links(card.images360),color_image:color[0]||''};
}
export function ozonBody(before,changes,urls){
 const images=[...before.images];
 check(urls.length===changes.length&&changes.length>0,'Нет ссылок на фото');
 changes.forEach(({number},i)=>{
  check(number>=1&&number<=images.length&&Number.isInteger(number),'Нет такого слайда');
  images[number-1]=urls[i];
 });
 links(images);
 return {product_id:before.id,images,images360:before.images360,color_image:before.color_image};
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
 const folders=new Set();
 return {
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
   const result=await send(href,{method:'PUT',body:file,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(60000)}).catch(()=>null);
   check(result?.ok,'Не удалось загрузить фото на Диск');
   await api('PUT','/resources/publish',{path});
   for(let i=0;i<5;i++){
    if(i)await wait(1000);
    const data=await api('GET','/resources',{path,fields:'public_url'});
    if(/^https:\/\/(disk\.yandex\.ru|yadi\.sk)\/i\/[\w-]+$/.test(data.public_url))return data.public_url;
   }
   throw Error('Нет публичной ссылки на изображение. Проверьте файл на Диске.');
  }
 };
}

export function galleryClient(keys,disk,{request=marketRequest,upload=uploadWBPhoto,pause=wait}={}){
 async function read({market,sku}){
  const call=(op,body)=>request(market,op,keys,body);
  await pause(650);
  if(market==='wb')return snapshot(market,sku,await readAllWBCards(call,sku));
  const data=await call('info',{offer_id:[sku],product_id:[],sku:[]});
  return snapshot(market,sku,data.items||data.result?.items||[]);
 }
 async function replace(row,notify=()=>{}){
  const {before,market,changes,sku}=row;
  const unchanged=async()=>{
   check(JSON.stringify(await read(row))===JSON.stringify(before),'Галерея изменилась. Проверьте заново.');
  };
  check(new Set(changes.map(c=>c.number)).size===changes.length&&changes.every(x=>before.images[x.number-1]),'Позиция вне галереи');
  await unchanged();
  if(market==='wb'){
   for(const {number,file} of changes){
    await pause(700);
    notify('Отправка № '+number);
    await upload(keys,before.id,number,file);
   }
  }else{
   const urls=[];
   for(const change of changes){
    notify('Яндекс Диск · № '+change.number);
    urls.push(await disk.publish(sku,change));
   }
   await unchanged();
   notify('Отправка в Ozon');
   const result=await request('ozon','importPictures',keys,ozonBody(before,changes,urls));
   check(!result.errors?.length&&!result.result?.errors?.length&&!result.result?.pictures?.some?.(p=>p.error||p.errors?.length||/fail|error|reject/i.test(p.state)),'Ozon сообщил об ошибке фото');
  }
 }
 return {read,replace};
}
