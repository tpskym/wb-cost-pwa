export const diskBackupName='Мастерская — полная резервная копия.zip';

export function diskNameForMode(mode){
 if(mode==='full')return diskBackupName;
 if(mode==='new-skus')return 'Мастерская — новые артикулы и модели.zip';
 throw Error('Для этого режима выгрузка на Яндекс Диск недоступна.');
}

export async function uploadDiskBackup(zip,token,{mode='full',signal,fetcher=fetch}={}){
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
 // Never overwrite a shared file with private workshop data.
 const previous=await send(api+'?'+new URLSearchParams({path}),{headers});
 if(previous.status!==404){
  check(previous);
  const file=await previous.json();
  if(file.type!=='file'||file.public_key||file.public_url)throw Error('На Яндекс Диске это имя занято папкой или общедоступным файлом.');
 }
 const target=await send(api+'/upload?'+new URLSearchParams({path,overwrite:previous.ok}),{headers});
 check(target);
 const {href}=await target.json();
 let url;try{url=new URL(href);}catch{}
 if(!url||url.protocol!=='https:'||url.port||url.username||url.password||!/^([a-z0-9-]+\.)+yandex\.(net|ru|com)$/.test(url.hostname))
  throw Error('Неизвестный адрес загрузки Яндекс Диска.');
 // Signed upload URL needs neither OAuth nor a public link.
 const result=await send(href,{method:'PUT',body:zip});
 check(result);
 if(result.status===202)throw Error('Яндекс Диск ещё обрабатывает архив. Проверьте файл на Диске.');
}
