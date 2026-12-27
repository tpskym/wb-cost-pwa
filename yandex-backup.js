import {retainedHistory,rotationSummary} from './backup-rotation.js?v=0.2.581';

const historyDir='/Мастерская — история артикулов и моделей';
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const privateResource=file=>file&&!file.public_key&&!file.public_url&&!file.share&&!file.shared;
const atPath=(file,path)=>file?.name===path.slice(path.lastIndexOf('/')+1)&&file.path==='disk:'+path;
const historyPath=(entry,suffix='')=>historyDir+'/models-'+entry.date.replace(/:/g,'-')+'-'+entry.sha256+suffix+'.zip';

function verifiedFile(file,path,expected){
 if(!privateResource(file)||file.type!=='file'||!atPath(file,path)||!file.resource_id||
    !Number.isSafeInteger(file.size)||file.size<=0||!digest(file.sha256)||
    (expected&&(file.size!==expected.size||file.sha256!==expected.sha256)))
  throw Error('Яндекс Диск не подтвердил файл, размер и SHA-256. Проверьте копию на Диске.');
 return file;
}

function readEntry(file,path,kind){
 verifiedFile(file,path);
 const {size,sha256,resource_id:id}=file;
 const p=file.custom_properties;
 const marked=p?.workshop===kind&&p.sourceId===id&&p.zipSha===sha256&&digest(p.content)&&
  Number.isFinite(Date.parse(p.backupDate));
 // The previous release wrote no properties. A stale marker cannot establish content equality.
 const date=new Date(marked?p.backupDate:file.modified).toISOString();
 return {date,content:marked?p.content:sha256,size,sha256,id,path,marked};
}

function historyEntry(file){
 try{
  const path=historyDir+'/'+file.name;
  const entry=readEntry(file,path,'models-history-v1');
  const suffix=file.custom_properties?.historySuffix??'';
  if(typeof suffix!=='string'||(suffix!==''&&!/^-[1-9][0-9]{0,8}$/.test(suffix)))return;
  if(entry.marked&&historyPath(entry,suffix)===path)return entry;
 }catch{} // Foreign or incomplete metadata never makes a file eligible for deletion.
}

export const diskBackupName='Мастерская — полная резервная копия.zip';

export function diskNameForMode(mode){
 if(mode==='full')return diskBackupName;
 if(mode==='new-skus')return 'Мастерская — новые артикулы и модели.zip';
 throw Error('Для этого режима выгрузка на Яндекс Диск недоступна.');
}

export async function uploadDiskBackup(zip,token,{mode='full',rotation,signal,fetcher=fetch}={}){
 const path='/'+diskNameForMode(mode);
 const api='https://cloud-api.yandex.net/v1/disk/resources';
 const options={signal,credentials:'omit',redirect:'error'};
 const headers={Authorization:'OAuth '+token};
 async function send(url,init){
  signal?.throwIfAborted();
  try{return await fetcher(url,{...options,...init});}
  catch{signal?.throwIfAborted();throw Error('Нет связи с Яндекс Диском.');}
 }
 function check(result){
  if(result.ok)return;
  const hint=({401:'Обновите токен в «API и доступах».',403:'Проверьте права на чтение и запись.',507:'Недостаточно места.'})[result.status];
  throw Error('Ошибка Яндекс Диска '+result.status+'. '+(hint||'Повторите выгрузку.'));
 }
 async function get(path,params={}){
  const response=await send(api+'?'+new URLSearchParams({path,...params}),{headers,cache:'no-store'});
  if(response.status===404)return null;
  check(response);
  return response.json();
 }
 async function mutate(method,params,endpoint='',properties){
  const init={method,headers};
  if(properties){
   init.headers={...headers,'Content-Type':'application/json'};
   init.body=JSON.stringify({custom_properties:properties});
  }
  const response=await send(api+endpoint+'?'+new URLSearchParams(params),init);
  check(response);
  if(response.status!==202)return;
  const {href}=await response.json();
  const url=new URL(href);
  if(url.origin!=='https://cloud-api.yandex.net'||url.username||url.password||!/^\/v1\/disk\/operations(?:\/[^/]+)?$/.test(url.pathname))
   throw Error('Неизвестный адрес операции Яндекс Диска.');
  for(let i=0;i<60;i++){
   const result=await send(href,{headers,cache:'no-store'});
   check(result);
   const {status}=await result.json();
   if(status==='success')return;
   if(status!=='in-progress')throw Error('Яндекс Диск не завершил операцию.');
   await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw Error('Яндекс Диск ещё обрабатывает запрос. Проверьте файл на Диске.');
 }
 async function tag(target,file,entry,kind,suffix=''){
  const props={workshop:kind,sourceId:file.resource_id,backupDate:entry.date,content:entry.content,zipSha:entry.sha256};
  if(suffix)props.historySuffix=suffix;
  await mutate('PATCH',{path:target},'',props);
  const updated=verifiedFile(await get(target),target,entry);
  if(updated.resource_id!==file.resource_id||Object.keys(props).some(key=>updated.custom_properties?.[key]!==props[key]))
   throw Error('Яндекс Диск не подтвердил метку резервной копии.');
  return readEntry(updated,target,kind);
 }
 async function folder(offset=0){
  const dir=await get(historyDir,{offset,limit:100});
  if(dir&&(!privateResource(dir)||dir.type!=='dir'||!atPath(dir,historyDir)))
   throw Error('Для истории Яндекс Диска нужна отдельная закрытая папка.');
  return dir;
 }
 async function preserve(entry){
  if(!await folder()){
   await mutate('PUT',{path:historyDir});
   if(!await folder())throw Error('Яндекс Диск не подтвердил папку истории.');
  }
  // A cancelled PATCH may leave an unmarked copy. Never adopt or replace it.
  const occupied=new Set();
  const candidates=await list(occupied);
  const existing=candidates.find(item=>item.date===entry.date&&item.sha256===entry.sha256&&
   item.content===entry.content&&item.size===entry.size);
  let saved;
  if(existing){
   saved=historyEntry(await get(existing.path));
   if(saved?.id!==existing.id||saved.path!==existing.path||saved.content!==entry.content||saved.size!==entry.size)
    throw Error('Копия в истории Яндекс Диска изменилась.');
  }else{
   let suffix='';
   for(let i=1;occupied.has(historyPath(entry,suffix));i++)suffix='-'+i;
   const target=historyPath(entry,suffix);
   await mutate('POST',{from:path,path:target,overwrite:false},'/copy');
   const copy=verifiedFile(await get(target),target,entry);
   saved=await tag(target,copy,entry,'models-history-v1',suffix);
  }
  await confirmLatest(entry);
  return saved;
 }
 async function confirmLatest(entry){
  const current=verifiedFile(await get(path),path,entry);
  if(current.resource_id!==entry.id)throw Error('Текущий архив на Яндекс Диске изменился.');
 }
 async function list(occupied){
  const entries=[];
  let offset=0,total;
  do{
   const dir=await folder(offset);
   if(!dir&&!offset)return [];
   const page=dir?._embedded;
   if(!Array.isArray(page?.items)||page.offset!==offset||!Number.isSafeInteger(page.total)||
      (total!==undefined&&total!==page.total)||(!page.items.length&&offset<page.total))
    throw Error('Яндекс Диск не подтвердил список истории.');
   total=page.total;
   offset+=page.items.length;
   for(const file of page.items){
    occupied?.add(historyDir+'/'+file.name);
    const entry=historyEntry(file);
    if(entry)entries.push(entry);
   }
  }while(offset<total);
  if(offset!==total||new Set(entries.map(e=>e.id)).size!==entries.length)throw Error('Список истории изменился.');
  return entries;
 }
 async function finish(latest,unchanged,preserved){
  let history=[],warning='';
  try{
   history=await list();
   if(preserved&&!history.some(e=>e.id===preserved.id&&e.path===preserved.path&&e.content===preserved.content&&e.size===preserved.size))
    throw Error('Копия ещё не появилась в истории.');
   const keep=retainedHistory(latest,history,rotation.now);
   for(const entry of history){
    if(keep.has(entry))continue;
    await confirmLatest(latest);
    if(!await folder())throw Error('Папка истории недоступна.');
    const file=await get(entry.path);
    const fresh=historyEntry(file);
    if(fresh?.id!==entry.id||fresh.path!==entry.path||fresh.size!==entry.size||
       fresh.content!==entry.content||!/^[a-f0-9]{32}$/.test(file.md5))
     throw Error('Файл истории изменился.');
    // Disk checks md5 again on the server. Keep the trash as a recovery option.
    await mutate('DELETE',{path:entry.path,md5:file.md5,permanently:false});
    history=history.filter(item=>item!==entry);
   }
  }catch{
   signal?.throwIfAborted();
   warning='Историю Яндекс Диска не удалось полностью проверить или очистить.';
  }
  return rotationSummary(latest,history,{unchanged,warning});
 }
 // Never overwrite a shared file with private workshop data.
 const previous=await get(path);
 if(previous&&(previous.type!=='file'||!privateResource(previous)))throw Error('На Яндекс Диске это имя занято папкой или общедоступным файлом.');
 const rotate=mode==='new-skus'&&rotation;
 let next,preserved;
 if(rotate){
  if(!digest(rotation.sha256)||!digest(rotation.content))throw Error('Не удалось проверить контрольные суммы архива.');
  next={size:zip.size,sha256:rotation.sha256,content:rotation.content,date:new Date(rotation.now).toISOString()};
  if(previous){
   const last=readEntry(previous,path,'models-current-v1');
   if(last.sha256===next.sha256&&last.size===next.size){
    const current=last.marked?last:await tag(path,previous,{...last,content:next.content},'models-current-v1');
    return finish(current,true);
   }
   if(last.marked&&last.content===next.content)return finish(last,true);
   preserved=await preserve(last);
  }
 }
 const target=await send(api+'/upload?'+new URLSearchParams({path,overwrite:!!previous}),{headers});
 check(target);
 const {href}=await target.json();
 let url;try{url=new URL(href);}catch{}
 if(!url||url.protocol!=='https:'||url.port||url.username||url.password||!/^([a-z0-9-]+\.)+yandex\.(net|ru|com)$/.test(url.hostname))
  throw Error('Неизвестный адрес загрузки Яндекс Диска.');
 // Signed upload URL needs neither OAuth nor a public link.
 const result=await send(href,{method:'PUT',body:zip});
 check(result);
 if(result.status===202)throw Error('Яндекс Диск ещё обрабатывает архив. Проверьте файл на Диске.');
 if(rotate){
  const uploaded=verifiedFile(await get(path),path,next);
  const latest=await tag(path,uploaded,next,'models-current-v1');
  return finish(latest,false,preserved);
 }
}
