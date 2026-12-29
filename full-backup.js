import {createBackupSnapshot,backupMode,costProductIds,applyBackupSnapshot,newSkuBackupMode,newSkuProductData,planNewSkuImport,mergeCostTemplates,mergeCostPrices} from './backup-modes.js?v=0.2.392';
import {databaseForCloud,stripBackupSecrets} from './google-drive-backup.js?v=0.2.574';
import {makeZip,readZip} from './zip-store.js?v=0.2.574';
import {safeFilename} from './attachments.js?v=0.2.392';
import {validateDB} from './calc.js?v=0.2.593';
export const maxBackupDatabaseSize=128*1024**2;
function validateSizes(manifest,database){
 if(database.size>maxBackupDatabaseSize)throw Error('Размер базы превышает 128 МиБ.');
 if(manifest.size>20*1024**2)throw Error('Размер манифеста превышает 20 МиБ.');
}
const categories=['card-design','product-image','model','source-wb','source-ozon','source','ready','marketplace-image'];
const accessFilename='workshop-access.json';
const modelKey=(ownerId,fileId)=>JSON.stringify([ownerId,fileId]);
export function validateBackupAccess(value){
 const {version,salt,iv,ciphertext}=value||{};
 if(version!==1||typeof salt!=='string'||!/^[a-f0-9]{32}$/.test(salt)||typeof iv!=='string'||!/^[a-f0-9]{24}$/.test(iv)||
    typeof ciphertext!=='string'||ciphertext.length<32||ciphertext.length>1000000||!(/^(?:[a-f0-9]{2})+$/.test(ciphertext)))throw Error('Некорректный зашифрованный файл доступов');
 return {version,salt,iv,ciphertext};
}
// Undated attachments must not outrank a dated model for the same plate.
function attachmentDate(value){
 if(typeof value==='string'&&value.trim()&&!/^\d{10,13}$/.test(value))return value;
 if(typeof value==='string')value=Number(value);
 if(!Number.isSafeInteger(value)||value<0||value>9999999999999)value=0;
 return new Date(value<10000000000?value*1000:value).toISOString();
}
export async function createFullBackup(database,records,{mode=database.backupMode??'full',replaceAll=false,quickTransfer=false,accessEnvelope,onSnapshot,onProgress=()=>{},signal}={}){
 if(replaceAll)mode='full';
 if(mode===newSkuBackupMode)records=records.filter(file=>['model','product-image'].includes(file.category));
 const db=validateDB(replaceAll?{...stripBackupSecrets(database),backupMode:"full"}:createBackupSnapshot(database,mode)),owners=new Map(db.products.map(p=>[db.id+':'+p.id,p.id]));
 const files=[],entries=[];
 for(const record of records){if(mode==='costs'&&!['product-image','model','card-design'].includes(record.category))continue;const cache=record.category==='marketplace-image'&&record.owner===db.id+':marketplace-photos'&&typeof record.sku==='string'&&record.sku.trim();if(record.category==='marketplace-image'?!cache:!owners.has(record.owner))throw Error('Файл не принадлежит базе');const path='files/'+String(files.length+1).padStart(6,'0')+'/'+safeFilename(record.name||"file");files.push({path,fileId:record.id,productId:cache?null:owners.get(record.owner),...(cache?{sku:record.sku}:{}),...(record.plateQuantity?{plateQuantity:record.plateQuantity}:{}),name:record.name||"file",category:record.category,createdAt:attachmentDate(record.createdAt),type:record.blob.type,size:record.blob.size});entries.push({name:path,blob:record.blob});}
 if(mode===newSkuBackupMode)onSnapshot?.({database:db,files,blobs:entries.map(entry=>entry.blob)});
 const access=mode==='full'&&accessEnvelope?accessFilename:undefined;
 if(access)entries.push({name:access,blob:new Blob([JSON.stringify(validateBackupAccess(accessEnvelope))])});
 const manifest={access,...(quickTransfer?{quickTransfer:crypto.randomUUID()}:{}),format:'workshop-full-backup',version:1,...(replaceAll?{replaceAll:true}:{}),createdAt:new Date().toISOString(),database:'database.json',files};
 entries.unshift({name:'manifest.json',blob:new Blob([JSON.stringify(manifest,null,2)])},{name:'database.json',blob:new Blob([JSON.stringify(db,null,2)])});
 validateSizes(entries[0].blob,entries[1].blob);
 return makeZip(entries,{signal,onProgress:(done,total)=>onProgress({stage:'Создание ZIP',done,total,unit:'bytes'})});
}
export async function parseFullBackup(blob,{onProgress=()=>{},signal}={}){
 const entries=await readZip(blob,{signal,onProgress:(done,total)=>onProgress({stage:'Проверка ZIP',done,total,unit:'bytes'})});if(!entries.has('manifest.json')||!entries.has('database.json'))throw Error('Это не полный архив приложения');
 validateSizes(entries.get('manifest.json'),entries.get('database.json'));
 const manifest=JSON.parse(await entries.get('manifest.json').text());
 if(manifest.format!=='workshop-full-backup'||manifest.version!==1||manifest.database!=='database.json'||!Array.isArray(manifest.files))throw Error('Неподдерживаемая версия полного архива');
 const replaceAll=manifest.replaceAll===true;
 const raw=JSON.parse(await entries.get('database.json').text());
 const database=validateDB(replaceAll?stripBackupSecrets(raw):databaseForCloud(raw)),products=new Set(database.products.map(p=>p.id)),used=new Set(),files=[];
 onProgress({stage:'Проверка файлов',done:0,total:manifest.files.length,unit:'files'});
 for(const f of manifest.files){
  signal?.throwIfAborted();
  const invalid=reason=>{throw Error('Файл №'+(files.length+1)+' в архиве — '+reason);};
  if(typeof f?.path!=='string'||!f.path.startsWith('files/')||!entries.has(f.path))invalid('файл отсутствует или неверно указан путь');
  if(used.has(f.path))invalid('повторяется путь к файлу');
  if(!categories.includes(f.category))invalid('неизвестная категория');
  if(f.category==='marketplace-image'?f.productId!==null||typeof f.sku!=='string'||!f.sku.trim():!products.has(f.productId))invalid('нет связанного товара');
  if(entries.get(f.path).size!==f.size)invalid('размер не совпадает с описанием');
  const name=f.name||f.path.split('/').pop(),type=f.type??'';
  if(typeof name!=='string'||!name.trim()||typeof type!=='string')invalid('неверное имя или тип файла');
  if(f.plateQuantity!==undefined&&(f.category!=='model'||!Number.isInteger(f.plateQuantity)||f.plateQuantity<2||f.plateQuantity>100))throw Error('Некорректное количество деталей в модели');
  used.add(f.path);files.push({...f,name,type,createdAt:attachmentDate(f.createdAt),blob:new Blob([entries.get(f.path)],{type})});onProgress({stage:'Проверка файлов',done:files.length,total:manifest.files.length,unit:'files'});await new Promise(resolve=>setTimeout(resolve,0));
 }
 let accessEnvelope;
 if(manifest.access!==undefined){
  const entry=entries.get(accessFilename);
  if(manifest.access!==accessFilename||backupMode(database)!=='full'||!entry||entry.size>1100000)throw Error('Некорректный файл доступов в архиве');
  accessEnvelope=validateBackupAccess(JSON.parse(await entry.text()));
 }
 if(entries.size!==files.length+2+Number(!!accessEnvelope))throw Error('Состав архива не совпадает с описанием');
 if(replaceAll&&backupMode(database)!=='full')throw Error('Для полной замены нужен полный архив');
 signal?.throwIfAborted();
 return {database,files,replaceAll,...(typeof manifest.quickTransfer==='string'&&/^[a-f0-9-]{36}$/.test(manifest.quickTransfer)?{quickTransfer:manifest.quickTransfer}:{}),...(accessEnvelope&&{accessEnvelope})};
}
// The selective importer needs an unambiguous article to attach a model on another device.
export function modelRestoreWarning(mode,database,records){
 if(mode!==newSkuBackupMode)return '';
 const owners=new Set(planNewSkuImport(database,{products:[]}).filter(row=>row.importModels).map(row=>row.source.id));
 const missing=database.products.filter(product=>!owners.has(product.id));
 const modelOwners=new Set(records.filter(file=>file.category==='model').map(file=>file.owner));
 const count=missing.filter(product=>modelOwners.has(database.id+':'+product.id)).length;
 return count?'У товаров с моделями есть пустые или повторяющиеся артикулы ('+count+'). Файлы в ZIP сохранены, но для автоматического восстановления всех моделей нужен полный бэкап.':'';
}

// Read the generated ZIP through the same parser as restore. Compare against
// the source inventory collected before packing, not just against the ZIP manifest.
export async function verifyCreatedBackup(zip,mode,database,records,{signal,onProgress=()=>{}}={}){
 const parsed=await parseFullBackup(zip,{signal,onProgress});
 const ids=new Set(parsed.database.products.map(product=>product.id));
 if(backupMode(parsed.database)!==mode||parsed.database.id!==database.id||
    ids.size!==database.products.length||database.products.some(product=>!ids.has(product.id)))
  throw Error('Режим или список товаров в ZIP не совпадает с исходными данными.');
 const models=new Map();
 for(const file of parsed.files){
  if(file.category!=='model')continue;
  if(!file.fileId||models.has(file.fileId)||!file.blob.size)
   throw Error('В архиве пустая модель или повторяется идентификатор файла. Проверьте модели товаров.');
  models.set(file.fileId,file);
 }
 if(mode!=='costs')for(const product of database.products){
  const ref=product.printModel;
  if(!ref)continue;
  const file=models.get(ref.fileId);
  if(!file||file.productId!==ref.ownerId||file.plateQuantity)
   throw Error('Не найдена модель для печати товара «'+(product.sku||product.name||product.id)+'». Проверьте «Файлы товара».');
 }
 const expected=records.filter(record=>record.category==='model');
 if(expected.length!==models.size)throw Error('Количество моделей в ZIP отличается от исходного.');
 const chunk=2**21;
 let done=0;
 const total=expected.reduce((sum,r)=>sum+r.blob.size,0);
 for(const record of expected){
  const file=models.get(record.id);
  if(!file||record.owner!==database.id+':'+file.productId||file.name!==(record.name||'file')||
     file.blob.size!==record.blob.size||(file.plateQuantity??1)!==(record.plateQuantity??1))
   throw Error('Не совпадает описание модели «'+record.name+'» в архиве.');
  models.delete(record.id);
  for(let offset=0;offset<record.blob.size;offset+=chunk){
   signal?.throwIfAborted();
   const [source,copy]=await Promise.all([record.blob,file.blob].map(async blob=>
    new Uint8Array(await blob.slice(offset,offset+chunk).arrayBuffer())));
   signal?.throwIfAborted();
   if(source.length!==copy.length||source.length!==Math.min(chunk,record.blob.size-offset))
    throw Error('Не удалось полностью прочитать модель «'+record.name+'».');
   for(let i=0;i<source.length;i++)if(source[i]!==copy[i])
    throw Error('Содержимое модели «'+record.name+'» в ZIP отличается от оригинала.');
   done+=source.length;
   onProgress({stage:'Сверяем модели с оригиналами',done,total,unit:'bytes'});
  }
 }
 signal?.throwIfAborted();
 return expected.length;
}
export function stageFullRestore(parsed,options={}){
 const staged=stageRestore(parsed,options);
 const {database,records}=staged;
 for(const p of database.products){
  const ref=p.printModel;
  if(!ref||ref.ownerId===p.id)continue;
  const previous=options.localDatabase?.products.find(item=>item.id===p.id)?.printModel;
  if(previous?.fileId===ref.fileId&&previous.ownerId===ref.ownerId)continue;
  const file=records.find(f=>f.id===ref.fileId&&f.category==='model'&&!f.plateQuantity&&f.owner===database.id+':'+ref.ownerId);
  if(!file)throw Error('В архиве отсутствует собственная модель товара «'+p.sku+'».');
  const id=crypto.randomUUID();
  records.push({...file,id,owner:database.id+':'+p.id});
  p.printModel={ownerId:p.id,fileId:id};
 }
 return staged;
}
function stageRestore(parsed,{localDatabase,modelUpdates}={}){
 if(backupMode(parsed.database)===newSkuBackupMode){
  if(!localDatabase)throw Error('Для переноса новых артикулов нужна текущая база.');
  return stageNewSkuRestore(parsed,localDatabase,modelUpdates);
 }
 const database=structuredClone(parsed.database);database.id=crypto.randomUUID();
 const references=new Map();
 const records=parsed.files.map(f=>{const id=crypto.randomUUID();if(f.fileId)references.set(f.productId+':'+f.fileId,id);return {id,owner:database.id+':'+(f.category==='marketplace-image'?'marketplace-photos':f.productId),...(f.category==='marketplace-image'?{sku:f.sku}:{}),...(f.plateQuantity?{plateQuantity:f.plateQuantity}:{}),name:f.name,category:f.category,createdAt:f.createdAt,blob:f.blob};});
 for(const product of database.products){const ref=product.printModel;if(ref){const id=references.get(ref.ownerId+':'+ref.fileId);if(id)product.printModel={...ref,fileId:id};else delete product.printModel;}}
 for(const product of database.products)for(const draft of Object.values(product.listingDrafts||{}))for(const photo of draft.photos||[]){const id=references.get(product.id+':'+photo.fileId);if(photo.kind==='local'&&id)photo.fileId=id;}

 if(parsed.replaceAll)delete database.backupMode;
 if(localDatabase&&!parsed.replaceAll){
  if(backupMode(parsed.database)!=='costs')return {database:applyBackupSnapshot(database,localDatabase),records};
  const ids=costProductIds(database,localDatabase);
  const merged=applyBackupSnapshot(database,localDatabase,{modelReferences:true});
  const sorted=[...records].sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  const importedAt=Date.now();
  const transferred=[];
  for(const [i,record] of sorted.entries()){
   const ownerId=record.owner.slice(database.id.length+1);
   const targetId=ids.get(ownerId)||ownerId;
   const current=localDatabase.products.find(product=>product.id===targetId);
   if(parsed.modelsOnly&&current&&record.category!=='model')continue;
   record.owner=merged.id+':'+targetId;
   record.sourceCreatedAt=record.createdAt;
   record.createdAt=new Date(importedAt+i).toISOString();
   transferred.push(record);
  }
  for(const incoming of database.products){
   const id=ids.get(incoming.id);
   const index=merged.products.findIndex(product=>product.id===id);
   const current=localDatabase.products.find(product=>product.id===id);
   const target=merged.products[index];
   const incomingSlots=transferred.filter(file=>file.owner===merged.id+':'+id&&file.category==='model');
   const primary=incomingSlots.filter(file=>!file.plateQuantity).at(-1);
   if(primary&&!incoming.printModel)target.printModel={ownerId:id,fileId:primary.id};
   if(parsed.modelsOnly&&current){
    merged.products[index]={...current,printModel:target.printModel};
   }
   // Preserve the existing capacity when importing only some layouts.
   const destination=merged.products[index];
   const capacity=Math.max(current?.plateCapacity||1,destination.plateCapacity||1,...incomingSlots.map(file=>file.plateQuantity||1));
   if(capacity>1)destination.plateCapacity=capacity;
  }
  return {database:merged,records:transferred};
 }
 return {database,records};
}

// Only offer files that can actually become active for this local article.
export function existingModelChoices(plan,files){
 const primary=new Map(),slots=new Map();
 for(const file of files.filter(f=>f.category==='model').sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)))){
  if(!file.plateQuantity)primary.set(modelKey(file.productId,file.fileId),file);
  if(!slots.has(file.productId))slots.set(file.productId,new Map());
  slots.get(file.productId).set(file.plateQuantity||1,file);
 }
 const choices=[];
 for(const {source,current} of plan){
  if(!current||!String(current.sku||'').trim())continue;
  const models=new Map(slots.get(source.id));
  const ref=source.printModel;
  if(ref){
   const shared=primary.get(modelKey(ref.ownerId,ref.fileId));
   if(shared)models.set(1,shared);
   else models.delete(1);
  }
  if(models.size)choices.push({current,models});
 }
 return choices;
}

function stageNewSkuRestore(parsed,local,modelUpdates=new Set()){
 const plan=planNewSkuImport(parsed.database,local);
 if(!plan.length)throw Error('В архиве нет товаров, которые можно сопоставить или добавить.');
 const database=structuredClone(local);
 const indexes=new Map(database.products.map((product,index)=>[product.id,index]));
 const reserved=new Set([...local.products,...parsed.database.products].map(product=>product.id));
 const added=new Map(),imageTargets=new Map();
 for(const {source,current,importModels} of plan){
  const product=newSkuProductData(source);
  delete product.printModel;
  if(current){
   delete product.plateCapacity;
   const index=indexes.get(current.id);
   database.products[index]={...database.products[index],...product,id:current.id,sku:current.sku};
   imageTargets.set(source.id,current.id);
   continue;
  }
  if(indexes.has(product.id)){
   do{product.id=crypto.randomUUID();}while(reserved.has(product.id));
   reserved.add(product.id);
  }
  product.stockTargets={};
  database.products.push(product);
  imageTargets.set(source.id,product.id);
  if(importModels)added.set(source.id,product);
 }
 database.templates=mergeCostTemplates(database.templates??[],parsed.database.templates??[]);
 if(parsed.database.costPrices)database.costPrices=mergeCostPrices(database.costPrices,parsed.database.costPrices);

 const sharedOwners=new Map();
 for(const {source,importModels} of plan){
  if(!importModels)continue;
  const ref=source.printModel;
  if(ref&&!added.has(ref.ownerId))sharedOwners.set(modelKey(ref.ownerId,ref.fileId),added.get(source.id));
 }
 const references=new Map();
 const records=[];
 const files=parsed.files.filter(file=>file.category==='model')
  .sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
 for(const file of files){
  const key=modelKey(file.productId,file.fileId);
  const owner=added.get(file.productId)??(!file.plateQuantity?sharedOwners.get(key):null);
  if(!owner)continue;
  const id=crypto.randomUUID();
  records.push({id,owner:database.id+':'+owner.id,category:'model',name:file.name,createdAt:file.createdAt,blob:file.blob,
   ...(file.plateQuantity&&{plateQuantity:file.plateQuantity})});
  if(file.plateQuantity)owner.plateCapacity=Math.max(owner.plateCapacity??1,file.plateQuantity);
  else{
   const ref={ownerId:owner.id,fileId:id};
   references.set(key,ref);
   if(added.has(file.productId))owner.printModel=ref;
  }
 }
 for(const {source,importModels} of plan){
  if(!importModels)continue;
  const ref=source.printModel;
  const mapped=ref&&references.get(modelKey(ref.ownerId,ref.fileId));
  if(mapped)added.get(source.id).printModel={...mapped};
 }
 // List thumbnails accompany costs for both existing and newly added articles.
 const importedAt=Date.now();
 // Keep the old records for backup and variants that still reference them.
 // The plate picker uses the newest record for each quantity.
 if(modelUpdates.size){
  for(const {current,models} of existingModelChoices(plan,parsed.files)){
   if(!modelUpdates.has(current.id))continue;
   const target=database.products[indexes.get(current.id)];
   for(const [quantity,file] of models){
    const id=crypto.randomUUID();
    records.push({id,owner:database.id+':'+target.id,category:'model',name:file.name,blob:file.blob,
     sourceCreatedAt:file.createdAt,createdAt:new Date(importedAt).toISOString(),
     ...(quantity>1&&{plateQuantity:quantity})});
    if(quantity===1)target.printModel={ownerId:target.id,fileId:id};
    else target.plateCapacity=Math.max(target.plateCapacity||1,quantity);
   }
  }
 }
 const images=parsed.files.filter(file=>file.category==='product-image'&&imageTargets.has(file.productId))
  .sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
 for(const [index,file] of images.entries())records.push({
  id:crypto.randomUUID(),owner:database.id+':'+imageTargets.get(file.productId),
  category:'product-image',name:file.name,blob:file.blob,
  sourceCreatedAt:file.createdAt,createdAt:new Date(importedAt+index).toISOString()
 });
 validateDB(structuredClone(database));
 return {database,records};
}
// Storage commit is last: a failed file write can never activate an incomplete database.
export async function commitFullRestore(parsed,{savePrevious,writeFiles,commitDatabase,localDatabase,modelUpdates,onProgress=()=>{}}){
 const staged=stageFullRestore(parsed,{localDatabase,modelUpdates});onProgress({stage:'Сохранение резервной копии'});await savePrevious();onProgress({stage:'Сохранение файлов',done:0,total:staged.records.length,unit:'files'});await writeFiles(staged.records);onProgress({stage:'Сохранение базы'});await commitDatabase(staged.database);onProgress({stage:'Восстановлено',done:1,total:1});return staged.database;
}
