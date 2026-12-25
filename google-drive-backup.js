import {waitForBackupTask} from './backup-cancel.js?v=0.2.392';
const API='https://www.googleapis.com/drive/v3/files';
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const driveModes={
 full:['full-v1','Мастерская — полная резервная копия.zip'],
 costs:['costs-v1','Мастерская — себестоимость.zip'],
 'new-skus':['new-skus-v1','Мастерская — новые артикулы и модели.zip']
};
function driveMode(mode){
 if(!Object.hasOwn(driveModes,mode))throw Error('Неизвестный режим копирования');
 return driveModes[mode];
}
async function check(response,stage='Запрос к Google Drive'){
 if(response.ok)return response;
 let detail;try{detail=(await response.json()).error;}catch{}
 const reason=detail?.errors?.[0]?.reason||detail?.details?.find(item=>item.reason)?.reason||'',message=typeof detail?.message==='string'?detail.message.slice(0,1500):'';
 let hint=response.status===401?'Подключение Google истекло. Подключитесь снова.':'Повторите запрос. Если ошибка остаётся, проверьте подробности ниже.';
 if(['accessNotConfigured','SERVICE_DISABLED'].includes(reason)||/has not been used|is disabled/i.test(message))hint='В проекте Google Cloud не включён Google Drive API. Откройте ссылку «Включить Google Drive API», выберите проект с вашим Client ID и нажмите «Включить». Затем повторите выгрузку.';
 else if(['insufficientPermissions','ACCESS_TOKEN_SCOPE_INSUFFICIENT'].includes(reason))hint='Google не выдал приложению нужный доступ. Нажмите «Отключить Google», подключитесь снова и разрешите доступ к файлам приложения.';
 else if(['insufficientFilePermissions','appNotAuthorizedToFile'].includes(reason))hint='Нет доступа к облачному файлу. Подключите тот Google-аккаунт и Client ID, с которыми файл был создан. У аккаунта должно быть право редактирования. Новый файл автоматически не создаётся.';
 else if(reason==='storageQuotaExceeded')hint='В Google Drive закончилось место. Освободите место в облаке и очистите корзину либо увеличьте объём хранилища.';
 else if(['rateLimitExceeded','userRateLimitExceeded','dailyLimitExceeded','quotaExceeded'].includes(reason))hint='Достигнут лимит запросов Google Drive. Подождите и повторите запрос; проверьте квоты проекта в Google Cloud.';
 else if(reason==='domainPolicy')hint='Доступ к Google Drive запрещён правилами организации. Обратитесь к администратору Google Workspace.';
 else if(response.status===403)hint='Google отклонил запрос. Причина указана в ответе ниже. Проверьте, включён ли Google Drive API в проекте вашего Client ID и разрешён ли доступ выбранному аккаунту.';
 const error=new Error(stage+': ошибка Google Drive '+response.status+'. '+hint+(reason?' Код: '+reason+'.':'')+(message?' Ответ Google: '+message:''));error.status=response.status;error.driveReason=reason;
 const activation=detail?.details?.find(item=>item.metadata?.activationUrl)?.metadata.activationUrl;
 try{const url=new URL(activation);if(url.protocol==='https:'&&['console.cloud.google.com','console.developers.google.com'].includes(url.hostname))error.driveActivationUrl=url.href;}catch{}
 throw error;
}
function auth(token){if(!token)throw Error('Сначала подключите Google Drive');return {Authorization:'Bearer '+token};}
export async function findDriveBackup(token,{fetcher=fetch,fileId='',signal,mode='full'}={}){
 const [tag]=driveMode(mode);
 const fields='id,name,size,modifiedTime,trashed,appProperties,headRevisionId';
 let file;
 if(fileId){
  const response=await fetcher(API+'/'+encodeURIComponent(fileId)+'?fields='+fields,{headers:auth(token),signal});
  if(response.status===404)throw Error('Привязанный файл Google Drive не найден. Восстановите его из корзины или проверьте Google-аккаунт. Новый файл автоматически не создаётся.');
  file=await (await check(response,'Проверка облачного файла')).json();
 }else{
  const params=new URLSearchParams({q:"trashed = false and appProperties has { key='workshopBackup' and value='"+tag+"' }",fields:'files('+fields+')',orderBy:'modifiedTime desc',pageSize:'1'});
  const result=await (await check(await fetcher(API+'?'+params,{headers:auth(token),signal}),'Поиск облачного файла')).json();
  file=result.files?.[0];
  if(!file)return null;
 }
 if(!file.id||fileId&&file.id!==fileId||file.trashed||file.appProperties?.workshopBackup!==tag)
  throw Error('Файл Google Drive не соответствует выбранному режиму резервного копирования.');
 return file;
}
// Only the revision observed before this upload is eligible. Never delete a file or a pinned version.
async function retirePrevious(existing,file,headers,fetcher,signal){
 if(!existing)return;
 const old=existing.headRevisionId;
 if(!old||!file.headRevisionId||file.headRevisionId===old)return 'Смена версии не подтверждена. Предыдущая версия не удалялась.';
 const url=API+'/'+encodeURIComponent(file.id)+'/revisions/'+encodeURIComponent(old);
 try{
  const response=await fetcher(url+'?fields=id,keepForever',{headers,signal});
  if(response.status===404)return;
  const revision=await (await check(response)).json();
  if(revision.id!==old)throw Error();
  if(revision.keepForever)return 'Предыдущая версия закреплена в Google Drive и оставлена на диске.';
  const deleted=await fetcher(url,{method:'DELETE',headers,signal});
  if(!deleted.ok&&deleted.status!==404)throw Error();
  return 'Предыдущая версия удалена.';
 }catch{return 'Не удалось подтвердить удаление предыдущей версии.';}
}
export async function uploadDriveBackup(blob,token,{fetcher=fetch,onProgress=()=>{},fileId='',signal,mode='full'}={}){
 signal?.throwIfAborted();
 const [tag,name]=driveMode(mode);
 const headers=auth(token),existing=await findDriveBackup(token,{fetcher,fileId,signal,mode});
 signal?.throwIfAborted();
 const started=await check(await fetcher(UPLOAD+(existing?'/'+encodeURIComponent(existing.id):'')+'?uploadType=resumable&fields=id,name,size,modifiedTime,headRevisionId',{signal,method:existing?'PATCH':'POST',headers:{...headers,'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':'application/zip','X-Upload-Content-Length':String(blob.size)},body:JSON.stringify({name,mimeType:'application/zip',appProperties:{workshopBackup:tag}})}),'Начало выгрузки');
 const session=started.headers.get('Location');if(!session)throw Error('Google Drive не вернул адрес загрузки');
 const url=new URL(session);if(url.origin!=='https://www.googleapis.com')throw Error('Некорректный адрес загрузки Google Drive');
 const chunkSize=8*1024*1024;let offset=0;onProgress(0,blob.size);
 while(offset<blob.size){signal?.throwIfAborted();const end=Math.min(offset+chunkSize,blob.size);const response=await fetcher(session,{signal,method:'PUT',headers:{...headers,'Content-Type':'application/zip','Content-Range':`bytes ${offset}-${end-1}/${blob.size}`},body:blob.slice(offset,end)});
 if(response.status===308){const range=response.headers.get('Range'),next=range?Number(range.match(/-(\d+)$/)?.[1])+1:0;if(!Number.isSafeInteger(next)||next<=offset||next>end)throw Error('Google Drive не подтвердил передачу части файла');offset=next;onProgress(offset,blob.size);continue;}
 await check(response,'Передача архива');if(end!==blob.size)throw Error('Google Drive завершил загрузку раньше времени');const file=await response.json();if(!file.id||existing&&file.id!==existing.id||Number(file.size)!==blob.size)throw Error('Google Drive не подтвердил сохранение файла');onProgress(blob.size,blob.size);
 const cleanup=await retirePrevious(existing,file,headers,fetcher,signal);
 return {...file,cleanup};
 }
 throw Error('Пустой архив нельзя загрузить');
}
export async function downloadDriveBackup(file,token,{fetcher=fetch,onProgress=()=>{},signal}={}){
 signal?.throwIfAborted();
 const controller=new AbortController();
 const cancel=()=>controller.abort(signal.reason);
 signal?.addEventListener('abort',cancel,{once:true});
 let timeout;
 const resetTimeout=()=>{
  clearTimeout(timeout);
  timeout=setTimeout(()=>controller.abort(),60000);
 };
 const total=Number(file.size)||undefined;
 onProgress(0,total);
 resetTimeout();
 try{
  const response=await check(await fetcher(API+'/'+encodeURIComponent(file.id)+'?alt=media',{headers:auth(token),signal:controller.signal}),'Скачивание архива');
  const reader=response.body?.getReader?.();
  let blob;
  if(reader){
   const chunks=[];let pending=[],pendingSize=0;
   let received=0;
   try{
    while(true){
     const {done,value}=await waitForBackupTask(reader.read(),controller.signal);
     if(done)break;
     resetTimeout();
     pending.push(value);pendingSize+=value.byteLength;
     if(pendingSize>=8388608){chunks.push(new Blob(pending));pending=[];pendingSize=0;}
     received+=value.byteLength;
     onProgress(received,total);
    }
   }finally{if(controller.signal.aborted)await reader.cancel().catch(()=>{});reader.releaseLock();}
   if(pending.length)chunks.push(new Blob(pending));
   blob=new Blob(chunks,{type:'application/zip'});
  }else blob=await waitForBackupTask(response.blob(),controller.signal);
  if(file.size!==undefined&&blob.size!==Number(file.size))throw Error('Файл из Google Drive загружен не полностью. Повторите загрузку.');
  onProgress(blob.size,total);
  return blob;
 }catch(error){
  signal?.throwIfAborted();
  if(controller.signal.aborted)throw Error('Google Drive не передавал данные 60 секунд. Повторите загрузку.');
  throw error;
 }finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel);}
}

// Cloud exchange excludes the device's print queue, including its archive.
function queueAdditionIds(database){return new Set((database.printQueue||[]).flatMap(job=>(job.batches||[]).map(batch=>batch.additionId).filter(Boolean)));}
export function databaseForCloud(database){const snapshot=stripBackupSecrets(database),ids=queueAdditionIds(database);delete snapshot.printQueue;delete snapshot.filamentStock;if(snapshot.stockAdditions)snapshot.stockAdditions=snapshot.stockAdditions.filter(record=>!ids.has(record.id));return snapshot;}
export function preserveLocalPrintQueue(incoming,local){const database=databaseForCloud(incoming);for(const product of database.products||[]){const current=local.products?.find(row=>row.id===product.id)||local.products?.find(row=>product.sku?.trim()&&row.sku?.trim()===product.sku.trim());if(!current)continue;for(const market of ['wb','ozon']){const rule=current.stockTargets?.[market];if(!rule){if(product.stockTargets)delete product.stockTargets[market];continue;}product.stockTargets??={};product.stockTargets[market]??={minimum:null,normal:null};for(const key of ['minimum','normal'])if(rule[key]!==0&&rule[key]!==undefined)product.stockTargets[market][key]=rule[key];}}database.filamentStock=structuredClone(local.filamentStock||[]);database.printQueue=structuredClone(local.printQueue||[]);const ids=queueAdditionIds(local),records=(local.stockAdditions||[]).filter(record=>ids.has(record.id));if(records.length)database.stockAdditions=[...(database.stockAdditions||[]).filter(record=>!ids.has(record.id)),...structuredClone(records)];return database;}

const secretKey=key=>/^(?:.*token|.*secret|wbtoken|ozonkey|apikey|apikeys|credentials|apicredentials|authorization|password)$/i.test(key.replace(/[-_ ]/g,''));
export function stripBackupSecrets(value){if(Array.isArray(value))return value.map(stripBackupSecrets);if(value&&typeof value==='object'){const result={};for(const [key,item]of Object.entries(value))if(!secretKey(key))result[key]=stripBackupSecrets(item);return result;}return value;}
