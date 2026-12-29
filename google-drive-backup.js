import {retainedHistory,rotationSummary} from './backup-rotation.js?v=0.2.582';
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
const driveFields='id,name,size,modifiedTime,trashed,appProperties,headRevisionId,sha256Checksum,mimeType,ownedByMe,shared,version,starred,description';
export async function findDriveBackup(token,{fetcher=fetch,fileId='',signal,mode='full'}={}){
 const [tag]=driveMode(mode);
 const fields=driveFields;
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
// Only retire the observed unpinned revision of this exact file.
async function retirePrevious(existing,latest,{headers,fetcher,signal,mode}){
 const old=existing.headRevisionId;
 const url=API+'/'+encodeURIComponent(latest.id)+'/revisions/'+encodeURIComponent(old);
 const response=await fetcher(url+'?fields=id,keepForever',{headers,signal,cache:'no-store'});
 if(response.status===404)return;
 const revision=await (await check(response)).json();
 if(revision.id!==old||typeof revision.keepForever!=='boolean')throw Error('Не удалось проверить предыдущую версию.');
 if(revision.keepForever)return 'Предыдущая версия закреплена в Google Drive и оставлена на диске.';
 signal?.throwIfAborted();
 const etag=response.headers.get('ETag');
 const deleted=await fetcher(url,{method:'DELETE',headers:etag?{...headers,'If-Match':etag}:headers,signal});
 if(!deleted.ok&&deleted.status!==404)throw Error('Не удалось удалить предыдущую версию.');
 if(mode!=='new-skus')return 'Предыдущая версия удалена.';
}
const historyTag='new-skus-history-v1';
const safetyTag=mode=>mode==='new-skus'?historyTag:mode+'-safety-v1';
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,110}$/.test(value);
function snapshotName(mode,date){
 const suffix=mode==='new-skus'?'':' — до замены';
 return driveMode(mode)[1].slice(0,-4)+suffix+' — '+date.replaceAll(':','-')+'.zip';
}

function driveEntry(file,mode,sourceId){
 const [tag,name]=driveMode(mode);
 const meta=file?.appProperties,date=file?.modifiedTime,size=Number(file?.size),sha256=file?.sha256Checksum;
 if(!validId(file?.id)||file.trashed!==false||file.ownedByMe!==true||file.shared!==false||
    file.mimeType!=='application/zip'||!Number.isSafeInteger(size)||size<=0||
    !validHash(sha256)||!Number.isFinite(Date.parse(date))||!validId(file.headRevisionId)||
    typeof file.version!=='string'||!/^\d+$/.test(file.version))return null;
 if(meta?.modelCount!==undefined&&(typeof meta.modelCount!=='string'||!/^(0|[1-9]\d*)$/.test(meta.modelCount)))return null;
 if(sourceId){
  // Bind each snapshot to its generated id as well as the current file. A user copy can inherit appProperties.
  if(file.starred!==false||file.description||meta?.workshopBackup!==safetyTag(mode)||meta.sourceId!==sourceId||file.id===sourceId||meta.historyId!==file.id||
     meta.date!==date||file.name!==snapshotName(mode,date)||meta.size!==String(size)||meta.sha256!==sha256||
     mode==='new-skus'&&!validHash(meta.content))return null;
 }else{
  if(meta?.workshopBackup!==tag||file.name!==name)return null;
  // Legacy files have only the mode tag. Never accept a partially missing integrity label.
  if(('content' in meta||'sha256' in meta||'modelCount' in meta)&&
     (meta.sha256!==sha256||mode==='new-skus'&&!validHash(meta.content)))return null;
 }
 return {id:file.id,date,size,sha256,content:meta.content||sha256,modelCount:meta.modelCount,
  revision:file.headRevisionId,version:file.version};
}

function replacementEntry(file,mode){
 const entry=driveEntry(file,mode);
 if(!entry)throw Error('Не удалось подтвердить владельца, закрытый доступ, имя или SHA-256 текущей копии Google Drive. Файл не заменён.');
 return entry;
}

async function locateDriveBackup({mode,fileId,headers,fetcher,signal,writing}){
 const [tag]=driveMode(mode);
 const options={headers,signal,cache:'no-store'};
 const invalid=()=>Error('Google Drive не подтвердил текущий ZIP выбранного режима. Проверьте владельца, доступ и свойства файла.');
 function validate(file){
  if(!validId(file?.id)||file.trashed!==false||file.appProperties?.workshopBackup!==tag||
     file.appProperties.historyId!==undefined||file.appProperties.sourceId!==undefined)throw invalid();
  if(writing)replacementEntry(file,mode);
  else if(file.ownedByMe!==true||file.shared!==false||file.mimeType!=='application/zip'||
          !Number.isSafeInteger(Number(file.size))||Number(file.size)<=0)throw invalid();
  return file;
 }
 if(fileId){
  if(!validId(fileId))throw invalid();
  const response=await fetcher(API+'/'+fileId+'?fields='+driveFields,options);
  if(response.status!==404){
   const file=await (await check(response,'Проверка облачного файла')).json();
   if(file?.id!==fileId)throw invalid();
   if(file.trashed!==true)return {file:validate(file),missing:false};
  }
 }
 // A missing binding is not evidence that no other current ZIP exists.
 const params=new URLSearchParams({q:"trashed = false and appProperties has { key='workshopBackup' and value='"+tag+"' }",
  fields:'nextPageToken,incompleteSearch,files('+driveFields+')',pageSize:'2'});
 const pages=new Set();
 let file=null;
 while(true){
  signal.throwIfAborted();
  const result=await (await check(await fetcher(API+'?'+params,options),'Поиск облачного файла')).json();
  const next=result?.nextPageToken;
  if(!Array.isArray(result?.files)||result.incompleteSearch!==undefined&&result.incompleteSearch!==false||
     next!==undefined&&(typeof next!=='string'||!next.trim()||pages.has(next)))
   throw Error('Google Drive вернул неполный список копий. Повторите проверку.');
  for(const candidate of result.files){
   if(file)throw Error('В Google Drive несколько копий выбранного режима. Проверьте файлы перед повтором.');
   file=validate(candidate);
   if(file.id===fileId)throw Error('Файл Google Drive изменён во время проверки.');
  }
  if(!next)break;
  pages.add(next);
  params.set('pageToken',next);
 }
 // Search results can lag behind direct metadata reads. Keep the final GET before PUT.
 if(writing&&file)await verifyEntry(replacementEntry(file,mode),null,{...options,mode,fetcher});
 return {file,missing:Boolean(fileId)};
}

export async function planDriveBackup(token,{mode='full',fileId='',signal,fetcher=fetch,writing=false}={}){
 signal?.throwIfAborted();
 const controller=new AbortController();
 const cancel=()=>controller.abort(signal.reason);
 signal?.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(()=>controller.abort(Error('Google Drive не завершил проверку за 30 секунд. Проверьте сеть и повторите попытку.')),30000);
 try{
  return await waitForBackupTask(locateDriveBackup({mode,fileId,headers:auth(token),fetcher,signal:controller.signal,writing}),controller.signal);
 }finally{
  clearTimeout(timer);
  signal?.removeEventListener('abort',cancel);
 }
}

async function recheckPlan(token,preflight,options){
 const {file,missing}=await planDriveBackup(token,{...options,writing:true});
 const previous=preflight?.file&&replacementEntry(preflight.file,options.mode);
 const current=file&&replacementEntry(file,options.mode);
 if(missing!==preflight?.missing||!previous&&preflight.file!==null||Boolean(previous)!==Boolean(current)||
    previous&&Object.keys(previous).some(key=>previous[key]!==current[key]))
  throw Error('Состав или версия копий Google Drive изменились. Повторите проверку перед выгрузкой.');
 return file;
}

async function listModelHistory(sourceId,{headers,fetcher,signal}){
 const params=new URLSearchParams({q:"trashed = false and appProperties has { key='workshopBackup' and value='"+historyTag+"' }",
  fields:'nextPageToken,incompleteSearch,files('+driveFields+')',pageSize:'100'});
 const history=new Map(),pages=new Set();
 do{
  const result=await (await check(await fetcher(API+'?'+params,{headers,signal}),'Поиск предыдущих копий')).json();
  if(result.incompleteSearch||!Array.isArray(result.files)||pages.has(result.nextPageToken))throw Error('Google Drive вернул неполную историю копий.');
  for(const file of result.files){
   const entry=driveEntry(file,'new-skus',sourceId);
   if(entry)history.set(entry.id,entry);
  }
  if(!result.nextPageToken)break;
  pages.add(result.nextPageToken);
  params.set('pageToken',result.nextPageToken);
 }while(true);
 return [...history.values()];
}

async function copyBackup(previous,{headers,fetcher,signal,mode}){
 const generated=await (await check(await fetcher(API+'/generateIds?count=1',{headers,signal}),'Получение ID копии')).json();
 const id=generated.ids?.[0],{date,sha256,size,content}=previous;
 if(!validId(id)||id===previous.id)throw Error('Google Drive не выдал новый ID копии.');
 const appProperties={workshopBackup:safetyTag(mode),historyId:id,sourceId:previous.id,date,sha256,size:String(size),modelCount:previous.modelCount};
 if(mode==='new-skus')appProperties.content=content;
 const response=await fetcher(API+'/'+previous.id+'/copy?fields='+driveFields,{method:'POST',signal,
  headers:{...headers,'Content-Type':'application/json; charset=UTF-8'},
  body:JSON.stringify({id,name:snapshotName(mode,date),modifiedTime:date,description:'',starred:false,parents:['root'],appProperties})});
 const copy=driveEntry(await (await check(response,'Сохранение предыдущей копии')).json(),mode,previous.id);
 if(!copy||copy.id!==id||copy.size!==size||copy.sha256!==sha256||copy.date!==date||copy.content!==content||copy.modelCount!==previous.modelCount)
  throw Error('Google Drive не подтвердил размер, SHA-256 или свойства предыдущей копии. Текущий файл не заменён.');
 return copy;
}

async function verifyEntry(entry,sourceId,{headers,fetcher,signal,mode}){
 const response=await check(await fetcher(API+'/'+entry.id+'?fields='+driveFields,{headers,signal,cache:'no-store'}),'Проверка версии копии');
 const current=driveEntry(await response.json(),mode,sourceId);
 if(!current||Object.keys(entry).some(key=>entry[key]!==current[key]))throw Error('Файл Google Drive изменён во время копирования.');
 return response.headers.get('ETag');
}

function recoveryHint(mode,snapshot){
 return 'Предыдущую копию ищите в корне «Моего диска» Google Drive по имени «'+snapshotName(mode,snapshot.date)+'».';
}

async function cleanPrevious(latest,history,now,request,{existing,snapshot}){
 const remaining=new Set(history),{headers,fetcher,signal,mode}=request;
 const rotate=mode==='new-skus';
 let warning='';
 try{
  const keep=rotate?retainedHistory(latest,history,now):new Set();
  if(existing){
   await verifyEntry(snapshot,latest.id,request);
   await verifyEntry(latest,null,request);
   warning=await retirePrevious(existing,latest,request);
  }
  for(const entry of history){
   if(keep.has(entry))continue;
   signal?.throwIfAborted();
   // Deleting a file also deletes all of its revisions. Leave pinned or manually versioned copies alone.
   const versions=await (await check(await fetcher(API+'/'+entry.id+'/revisions?fields=nextPageToken,revisions(id,keepForever)',{headers,signal,cache:'no-store'}))).json();
   if(versions.nextPageToken||versions.revisions?.length!==1||versions.revisions[0].id!==entry.revision||
      versions.revisions[0].keepForever!==false)throw Error('Версия архива защищена или изменена.');
   await verifyEntry(latest,null,request);
   const etag=await verifyEntry(entry,latest.id,request);
   signal?.throwIfAborted();
   await check(await fetcher(API+'/'+entry.id,{method:'DELETE',signal,headers:etag?{...headers,'If-Match':etag}:headers}));
   remaining.delete(entry);
  }
 }catch{
  warning=[warning,'Не удалось подтвердить очистку истории Google Drive.',snapshot&&recoveryHint(mode,snapshot)].filter(Boolean).join(' ');
 }
 return rotate?rotationSummary(latest,[...remaining],{warning}):warning;
}

export async function uploadDriveBackup(blob,token,{fetcher=fetch,onProgress=()=>{},fileId='',signal,mode='full',rotation,preflight}={}){
 signal?.throwIfAborted();
 const [tag,name]=driveMode(mode);
 const headers=auth(token),options={fetcher,fileId,signal,mode};
 const existing=preflight===undefined?await findDriveBackup(token,options):await recheckPlan(token,preflight,options);
 const request={headers,fetcher,signal,mode},rotate=mode==='new-skus';
 const {content,sha256,now,modelCount}=rotation||{};
 if(!blob.size||!validHash(sha256)||rotate&&!validHash(content)||!Number.isFinite(Date.parse(now))||
    !Number.isSafeInteger(modelCount)||modelCount<0)throw Error('Не удалось проверить SHA-256 или параметры архива.');
 const appProperties={workshopBackup:tag,sha256,modelCount:String(modelCount)};
 if(rotate)appProperties.content=content;
 let history=[],snapshot;
 if(existing){
  const previous=replacementEntry(existing,mode);
  if(rotate){
   history=await listModelHistory(previous.id,request);
   if(previous.content===content||previous.sha256===sha256){
    if(previous.modelCount!==undefined&&previous.modelCount!==appProperties.modelCount)
     throw Error('Количество моделей не совпадает с меткой Google Drive. Предыдущая копия сохранена.');
    await verifyEntry(previous,null,request);
    onProgress(blob.size,blob.size);
    return {...existing,cleanup:rotationSummary(previous,history,{unchanged:true})};
   }
   snapshot=history.find(entry=>entry.sha256===previous.sha256&&entry.size===previous.size&&entry.date===previous.date&&entry.content===previous.content);
  }
  if(mode!=='costs'&&modelCount===0&&previous.modelCount!=='0')
   throw Error('Новый архив без моделей. Предыдущая копия Google Drive сохранена.');
  if(!snapshot){snapshot=await copyBackup(previous,request);history.push(snapshot);}
  await verifyEntry(snapshot,previous.id,request);
  await verifyEntry(previous,null,request);
 }
 signal?.throwIfAborted();
 let file,latest,commitStarted=false;
 try{
  file=await writeBackup(blob,existing,{name,mimeType:'application/zip',appProperties},request,onProgress,async()=>{
   if(existing)await verifyEntry(snapshot,existing.id,request);
   if(preflight!==undefined)await recheckPlan(token,preflight,options);
   else if(existing)await verifyEntry(driveEntry(existing,mode),null,request);
   signal?.throwIfAborted();
   commitStarted=true;
  });
  latest=driveEntry(file,mode);
  if(!latest||existing&&file.id!==existing.id||latest.size!==blob.size||latest.sha256!==sha256||
     file.appProperties.sha256!==sha256||latest.modelCount!==appProperties.modelCount||
     rotate&&file.appProperties.content!==content||latest.revision===existing?.headRevisionId||
     existing&&BigInt(latest.version)<=BigInt(existing.version))
   throw Error('Google Drive не подтвердил размер, SHA-256 или новую версию архива.');
  await verifyEntry(latest,null,request);
  signal?.throwIfAborted();
 }catch(error){
  if(snapshot&&error instanceof Error&&error.name!=='AbortError'){
   const hint=commitStarted?recoveryHint(mode,snapshot):'Замена остановлена до отправки последней части. Проверьте основной файл «'+name+'» в Google Drive.';
   throw Object.assign(new Error(error.message+' '+hint,{cause:error}),error);
  }
  throw error;
 }
 onProgress(blob.size,blob.size);
 return {...file,cleanup:await cleanPrevious(latest,history,now,request,{existing,snapshot})};
}

async function writeBackup(blob,existing,metadata,request,onProgress,beforeCommit){
 const {headers,fetcher,signal}=request;
 const started=await check(await fetcher(UPLOAD+(existing?'/'+encodeURIComponent(existing.id):'')+'?uploadType=resumable&fields='+driveFields,{
  signal,method:existing?'PATCH':'POST',headers:{...headers,'Content-Type':'application/json; charset=UTF-8',
   'X-Upload-Content-Type':'application/zip','X-Upload-Content-Length':String(blob.size)},body:JSON.stringify(metadata)
 }),'Начало выгрузки');
 const session=started.headers.get('Location');
 if(!session)throw Error('Google Drive не вернул адрес загрузки');
 const url=new URL(session);
 if(url.origin!=='https://www.googleapis.com')throw Error('Некорректный адрес загрузки Google Drive');
 const chunkSize=8*1024*1024;
 let offset=0;
 onProgress(0,blob.size);
 while(offset<blob.size){
  signal?.throwIfAborted();
  const end=Math.min(offset+chunkSize,blob.size);
  // A resumable upload may take hours. Check the original again just before the final chunk.
  if(end===blob.size)await beforeCommit();
  const response=await fetcher(session,{signal,method:'PUT',headers:{...headers,'Content-Type':'application/zip',
   'Content-Range':`bytes ${offset}-${end-1}/${blob.size}`},body:blob.slice(offset,end)});
  if(response.status===308){
   const range=response.headers.get('Range'),next=range?Number(range.match(/^bytes=0-(\d+)$/)?.[1])+1:0;
   if(!Number.isSafeInteger(next)||next<=offset||next>end||next===blob.size)throw Error('Google Drive не подтвердил передачу части файла');
   offset=next;
   onProgress(offset,blob.size);
   continue;
  }
  await check(response,'Передача архива');
  if(end!==blob.size)throw Error('Google Drive завершил загрузку раньше времени');
  return response.json();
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

// One private exchange slot, independent of all backup tags, IDs and rotation.
const transferName='Мастерская — быстрый перенос.zip';
const transferTag='selected-costs-v1';
function isQuickTransfer(file){
 const props=file?.appProperties;
 return validId(file?.id)&&file.name===transferName&&file.mimeType==='application/zip'&&
  file.ownedByMe===true&&file.shared===false&&file.trashed===false&&
  props?.workshopTransfer===transferTag&&props.workshopBackup===undefined&&
  props.historyId===undefined&&props.sourceId===undefined;
}
async function findQuickTransfer(token,{signal,fetcher}){
 signal?.throwIfAborted();
 const params=new URLSearchParams({
  q:"trashed = false and name = '"+transferName+"' and appProperties has { key='workshopTransfer' and value='"+transferTag+"' }",
  fields:'nextPageToken,incompleteSearch,files(id,name,size,mimeType,appProperties,trashed,ownedByMe,shared)',
  orderBy:'modifiedTime desc',pageSize:'1'
 });
 const response=await check(await fetcher(API+'?'+params,{headers:auth(token),signal,cache:'no-store'}),'Поиск быстрого переноса');
 const result=await response.json();
 if(result.incompleteSearch||!Array.isArray(result.files)||!result.files.length&&result.nextPageToken)
  throw Error('Google Drive не завершил поиск переноса. Повторите попытку.');
 if(!result.files.length)return null;
 const file=result.files[0];
 if(!isQuickTransfer(file))throw Error('Для переноса нужен личный ZIP «'+transferName+'» без общего доступа.');
 return file;
}
export async function uploadQuickTransfer(blob,token,{signal,onProgress=()=>{},fetcher=fetch}={}){
 if(!blob?.size)throw Error('Пустой архив нельзя загрузить.');
 const existing=await findQuickTransfer(token,{signal,fetcher});
 const metadata={name:transferName,mimeType:'application/zip',appProperties:{workshopTransfer:transferTag}};
 const file=await writeBackup(blob,existing,metadata,{headers:auth(token),signal,fetcher},onProgress,()=>signal?.throwIfAborted());
 if(!isQuickTransfer(file)||existing&&existing.id!==file.id||Number(file.size)!==blob.size)
  throw Error('Google Drive не подтвердил выгрузку переноса.');
 onProgress(blob.size,blob.size);
 return file;
}
export async function downloadQuickTransfer(token,{signal,onProgress=()=>{},fetcher=fetch}={}){
 const file=await findQuickTransfer(token,{signal,fetcher});
 if(!file)throw Error('Перенос не найден. Выгрузите товары с другого компьютера в тот же аккаунт Google Drive.');
 return downloadDriveBackup(file,token,{signal,onProgress,fetcher:(url,options)=>fetcher(url,{...options,cache:'no-store'})});
}

// Cloud exchange excludes the device's print queue, including its archive.
function queueAdditionIds(database){return new Set((database.printQueue||[]).flatMap(job=>(job.batches||[]).map(batch=>batch.additionId).filter(Boolean)));}
export function databaseForCloud(database){const snapshot=stripBackupSecrets(database),ids=queueAdditionIds(database);delete snapshot.printQueue;delete snapshot.filamentStock;if(snapshot.stockAdditions)snapshot.stockAdditions=snapshot.stockAdditions.filter(record=>!ids.has(record.id));return snapshot;}
export function preserveLocalPrintQueue(incoming,local){const database=databaseForCloud(incoming);for(const product of database.products||[]){const current=local.products?.find(row=>row.id===product.id)||local.products?.find(row=>product.sku?.trim()&&row.sku?.trim()===product.sku.trim());if(!current)continue;for(const market of ['wb','ozon']){const rule=current.stockTargets?.[market];if(!rule){if(product.stockTargets)delete product.stockTargets[market];continue;}product.stockTargets??={};product.stockTargets[market]??={minimum:null,normal:null};for(const key of ['minimum','normal'])if(rule[key]!==0&&rule[key]!==undefined)product.stockTargets[market][key]=rule[key];}}database.filamentStock=structuredClone(local.filamentStock||[]);database.printQueue=structuredClone(local.printQueue||[]);const ids=queueAdditionIds(local),records=(local.stockAdditions||[]).filter(record=>ids.has(record.id));if(records.length)database.stockAdditions=[...(database.stockAdditions||[]).filter(record=>!ids.has(record.id)),...structuredClone(records)];return database;}

const secretKey=key=>/^(?:.*token|.*secret|wbtoken|ozonkey|apikey|apikeys|credentials|apicredentials|authorization|password)$/i.test(key.replace(/[-_ ]/g,''));
export function stripBackupSecrets(value){if(Array.isArray(value))return value.map(stripBackupSecrets);if(value&&typeof value==='object'){const result={};for(const [key,item]of Object.entries(value))if(!secretKey(key))result[key]=stripBackupSecrets(item);return result;}return value;}
