import {listBody,validateListing} from './marketplace-api.js?v=0.2.527';
import {normalizeAttributes,validateAttributes} from './listing-fields.js?v=0.2.392';

function check(value,message){if(!value)throw Error(message);}
async function mp4(file){
 check(file?.size>12&&/\.mp4$/i.test(file.name)&&await file.slice(4,8).text()==='ftyp','Проверьте файл MP4');
}
function videoFields(schema){
 function find(pattern){
  const found=schema.filter(a=>pattern.test(a.name)&&a.complexId);
  check(found.length===1,'Не удалось определить поля видео Ozon. Проверьте категорию');
  return found[0];
 }
 const cover=find(/видеообложк.*(ссыл|url)|(ссыл|url).*видеообложк/i);
 const link=find(/^(?!.*облож).*?(видео.*(ссыл|url)|(ссыл|url).*видео)/i);
 const title=find(/названи.*видео|видео.*названи/i);
 check(link.complexId===title.complexId&&cover.complexId!==link.complexId,'Проверьте группы видео Ozon');
 return {cover,link,title};
}
function videos(fields,cover,link,title){
 const attr=(def,value)=>({id:def.id,complex_id:def.complexId,values:[{value}]});
 return [{attributes:[attr(fields.cover,cover)]},{attributes:[attr(fields.link,link),attr(fields.title,title)]}];
}
export async function publishOzonBatch({files,video,products,request,disk,confirm,progress,active}){
 await mp4(video);
 const folders=new Map(),schemas=new Map(),rows=[];
 for(const file of files){
  const parts=file.webkitRelativePath.split('/');
  if(parts.length!==4)continue;
  const [,sku,folder,name]=parts;
  if(!['Фото','Ozon'].includes(folder)||name.startsWith('.'))continue;
  if(!folders.has(sku))folders.set(sku,new Map());
  const group=folders.get(sku),key=folder+'/'+name;
  check(!group.has(key),'Повтор файла '+key);group.set(key,file);
 }
 check(folders.size&&folders.size<=100,'Выберите от 1 до 100 папок товаров внутри общей папки');
 const unique=new Set();
 async function absent(sku){
  active();
  const response=await request('list',listBody('ozon',sku));
  check(Array.isArray(response?.result?.items)&&!response.result.items.length,'Не подтверждено отсутствие на Ozon — '+sku);
 }
 for(const [sku,group] of folders){
  check(!unique.has(sku.trim().toLowerCase()),'Повтор артикула '+sku);unique.add(sku.trim().toLowerCase());
  const matches=products.filter(p=>p.sku===sku);
  const draft=matches[0]?.listingDrafts?.ozon;
  check(matches.length===1&&draft?.mode==='create'&&!draft.lastAttemptAt&&!draft.taskId,'Нужен один новый неотправленный черновик Ozon — '+sku);
  const body=JSON.parse(draft.body),item=body.items?.[0];
  check(item?.offer_id===sku&&!item.images?.length&&!item.primary_image&&!item.color_image&&!item.images360?.length,'Проверьте артикул и ранее заданные фото — '+sku);
  const images=[...group].filter(([key])=>/^Фото\/\d+\.(jpg|jpeg|png|webp)$/i.test(key)).sort(([a],[b])=>a.localeCompare(b,'ru',{numeric:true})).map(([,file])=>file);
  const color=group.get('Ozon/Образец цвета.jpg'),cover=group.get('Ozon/Видеообложка.mp4');
  check(images.length&&images.length<=30&&images.length===[...group.keys()].filter(k=>k.startsWith('Фото/')).length&&[...images,...(color?[color]:[])].every(f=>f.size&&/^image\/(jpeg|png|webp)$/.test(f.type)),'Проверьте фото — '+sku);
  await mp4(cover);
  const {description_category_id,type_id}=item,key=description_category_id+'/'+type_id;
  if(!schemas.has(key))schemas.set(key,normalizeAttributes('ozon',await request('attributes',{description_category_id,type_id,language:'DEFAULT'})));
  const schema=schemas.get(key),fields=videoFields(schema);
  const attrs=[...(item.attributes||[]),...(item.complex_attributes||[]).flatMap(g=>g.attributes)];
  check(!attrs.some(a=>Object.values(fields).some(f=>a.id==f.id||a.complex_id==f.complexId)),'Видео уже заполнено — '+sku);
  const sample='https://example.org/media';
  const build=(urls,c,v)=>({items:[{...item,images:urls,complex_attributes:[...(item.complex_attributes||[]),...videos(fields,c,v,item.name)]}]});
  const preview=build([sample],sample,sample);
  const errors=[...validateListing('ozon','create',preview),...validateAttributes('ozon',{...draft,body:JSON.stringify(preview),attributeSchema:schema})];
  check(body.items.length===1&&!errors.length,sku+' — '+errors.join(', '));
  await absent(sku);
  rows.push({sku,draft,source:draft.body,images,color,cover,build,item,product:matches[0]});
 }
 if(!await confirm('Создать карточки Ozon через Яндекс Диск? Общий ролик «'+video.name+'», индивидуальные обложки и фото.\n'+rows.map(r=>r.sku+' · '+r.item.price+' '+r.item.currency_code+' · '+r.images.length+' фото').join('\n')))return;
 let shared;
 for(const {sku,draft,source,images,color,cover,build,product} of rows){
  const verify=()=>{active();check(product.listingDrafts.ozon===draft&&draft.body===source&&!draft.lastAttemptAt,'Черновик изменился — '+sku);};
  verify();progress(sku+' · загрузка файлов');
  const upload=async(file,number)=>{
   for(let attempt=0;;attempt++){
    verify();
    try{return await disk.publish(sku,{file,number});}
    catch(error){
     if(attempt>=2||!/^Не удалось загрузить фото на Диск$|^Нет ответа Яндекс Диска|^Яндекс Диск · HTTP (429|5\d\d)\b/.test(error.message))throw error;
     progress(sku+' · повтор загрузки файла '+number+' на Диск после паузы');
     await new Promise(resolve=>setTimeout(resolve,3000*(attempt+1)));
    }
   }
  };
  // Create the SKU folder before sending independent files in pairs.
  const urls=[await upload(images[0],1)];
  for(let offset=1;offset<images.length;offset+=2){
   const results=await Promise.allSettled(images.slice(offset,offset+2).map((file,i)=>upload(file,offset+i+1)));
   const failure=results.find(r=>r.status==='rejected');
   if(failure)throw failure.reason;
   urls.push(...results.map(r=>r.value));
  }
  shared??=await upload(video,33);
  const body=build(urls,await upload(cover,32),shared);
  if(color)body.items[0].color_image=await upload(color,31);
  await absent(sku);verify();
  draft.lastAttemptAt=new Date().toISOString();
  draft.lastStatus='Отправка не подтверждена. Проверьте Ozon перед повтором';
  progress(sku+' · '+draft.lastStatus);
  const result=await request('create',body);
  draft.taskId=result?.result?.task_id||result?.task_id||null;
  check(draft.taskId,draft.lastStatus);
  draft.lastStatus='Запрос принят. Проверьте обработку и медиа на Ozon';
  progress(sku+' · задача '+draft.taskId+' · '+draft.lastStatus);
 }
}
