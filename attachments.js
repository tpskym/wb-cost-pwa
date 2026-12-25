import {crc32,makeZip} from './zip-store.js?v=0.2.574';
export {crc32,makeZip,readZip} from './zip-store.js?v=0.2.574';
// Binary files stay in IndexedDB; neither files nor file contents are published.
export function openFilesDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('workshop-files-v1',1);req.onupgradeneeded=()=>{const store=req.result.createObjectStore('files',{keyPath:'id'});store.createIndex('owner','owner');};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function transaction(mode,action){const db=await openFilesDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('files',mode);const request=action(tx.objectStore('files'));let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Операция отменена'));});}finally{db.close();}}
export const listFiles=owner=>transaction('readonly',store=>store.index('owner').getAll(owner));
export const getFile=id=>transaction('readonly',store=>store.get(id));
export const putFile=record=>transaction('readwrite',store=>store.put(record));
export const deleteFile=id=>transaction('readwrite',store=>store.delete(id));
export function safeFilename(name){return name.replace(/[\\/\x00-\x1f]/g,'_').replace(/^\.+/,'_')||'file';}
export async function putFiles(records){
 const db=await openFilesDB();try{await new Promise((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Запись файлов отменена'));const store=tx.objectStore('files');try{for(const record of records)store.put(record);}catch(error){tx.abort();reject(error);}});}finally{db.close();}
}
export function printModelGroup(products,product){return product.productGroup?.trim()?products.filter(p=>p.productGroup===product.productGroup):[product];}
// Legacy references remain readable, but choosing a new model affects this product only.
export async function groupPrintModels(database,product){const files=(await listFiles(database.id+':'+product.id)).filter(f=>f.category==='model');if(product.printModel){const file=await getFile(product.printModel.fileId);if(database.products.some(p=>p.id===product.printModel.ownerId)&&file?.category==='model'&&file.owner===database.id+':'+product.printModel.ownerId&&!files.some(f=>f.id===file.id))files.push(file);}return files;}
export function assignPrintModel(database,product,file){const ownerId=database.products.find(p=>file.owner===database.id+':'+p.id)?.id;if(!ownerId||file.category!=='model')throw Error('Модель не принадлежит базе');product.printModel={ownerId,fileId:file.id};}
export async function selectedPrintModel(database,product){const ref=product.printModel;if(ref){const file=await getFile(ref.fileId);if(file?.owner===database.id+':'+ref.ownerId&&file.category==='model'&&!file.plateQuantity&&database.products.some(p=>p.id===ref.ownerId))return file;}const files=(await groupPrintModels(database,product)).filter(file=>!file.plateQuantity);if(files.length===1)return files[0];throw Error(files.length?'Выберите модель этого товара в «Файлы товара → Модель для печати».':'Модель этого товара ещё не добавлена. Загрузите файл в себестоимости.');}
export async function migrateProductModels(database){if(database.productModelScope===1)return false;const initialProducts=[...database.products],all=new Map();for(const p of initialProducts)all.set(p.id,(await listFiles(database.id+':'+p.id)).filter(f=>f.category==='model'&&!f.plateQuantity));for(const p of initialProducts){if(!database.products.includes(p)||p.printModel)continue;const own=all.get(p.id);if(own.length===1){p.printModel={ownerId:p.id,fileId:own[0].id};continue;}const members=printModelGroup(initialProducts,p),ref=members.find(q=>q.printModel)?.printModel,files=members.flatMap(q=>all.get(q.id));if(ref)p.printModel={...ref};else if(files.length===1){const owner=members.find(q=>files[0].owner===database.id+':'+q.id);p.printModel={ownerId:owner.id,fileId:files[0].id};}}database.productModelScope=1;return true;}
export async function rehomePrintModels(database,removed){const references=database.products.filter(p=>p.id!==removed.id&&p.printModel?.ownerId===removed.id),target=references[0];if(!target)return;const files=(await listFiles(database.id+':'+removed.id)).filter(f=>f.category==='model'&&references.some(p=>p.printModel.fileId===f.id));if(files.length)await putFiles(files.map(file=>({...file,owner:database.id+':'+target.id})));for(const p of references)p.printModel={...p.printModel,ownerId:target.id};}

export async function createCardDesignArchive(owner,files,sku='product'){
 const selected=Array.from(files||[]);if(!selected.length)throw Error('Выберите файлы для оформления карточки');if(selected.length>1000)throw Error('За один раз можно прикрепить до 1000 файлов');if(selected.some(file=>file.size>100*1024*1024))throw Error('Максимальный размер одного файла — 100 МБ');if(selected.reduce((sum,file)=>sum+file.size,0)>500*1024*1024)throw Error('Общий размер выбранных файлов — не больше 500 МБ');const names=new Set(),entries=selected.map(file=>{const original=safeFilename(file.name),dot=original.lastIndexOf('.'),stem=dot>0?original.slice(0,dot):original,extension=dot>0?original.slice(dot):'';let name=original,index=2;while(names.has(name.toLocaleLowerCase()))name=stem+' ('+(index++)+')'+extension;names.add(name.toLocaleLowerCase());return {name,blob:file};});return {id:crypto.randomUUID(),owner,category:'card-design',name:safeFilename(sku||'product')+'-card-design.zip',createdAt:new Date().toISOString(),blob:await makeZip(entries)};
}

export async function attachCardDesignZip(owner,file){if(!file||! /\.zip$/i.test(file.name))throw Error('Выберите ZIP-архив');if(file.size>500*1024*1024)throw Error('Архив должен быть не больше 500 МБ');const bytes=new Uint8Array(await file.slice(0,4).arrayBuffer());if(bytes[0]!==80||bytes[1]!==75||!([3,5,7].includes(bytes[2])))throw Error('Файл не похож на ZIP-архив');let blob=file,zipNameWarning='';try{blob=await normalizeZipNames(file);}catch(error){zipNameWarning=error.message;}return {id:crypto.randomUUID(),owner,category:'card-design',name:safeFilename(file.name),createdAt:new Date().toISOString(),blob,...(zipNameWarning?{zipNameWarning}:{})};}

// Commit related binary changes together; retain old bytes until the database reference is saved.
async function changeModelFiles(records,removed=[]){const db=await openFilesDB();try{await new Promise((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Не удалось заменить модель'));const store=tx.objectStore('files');try{for(const record of records)store.put(record);for(const id of removed)store.delete(id);}catch(error){tx.abort();reject(error);}});}finally{db.close();}}
export async function replacePrintModel(database,product,record,save){
 const owner=database.id+':'+product.id;if(record.category!=='model'||record.owner!==owner)throw Error('Модель не принадлежит этому товару');
 const old=(await listFiles(owner)).filter(file=>file.category==='model'&&!file.plateQuantity&&file.id!==record.id),references=database.products.map(p=>({product:p,reference:p.printModel?{...p.printModel}:undefined})),rehomed=[];
 for(const file of old){const peers=database.products.filter(p=>p!==product&&p.printModel?.fileId===file.id);if(peers.length)rehomed.push({file,ownerId:peers[0].id});}
 await changeModelFiles([record,...rehomed.map(({file,ownerId})=>({...file,owner:database.id+':'+ownerId}))]);
 try{for(const {file,ownerId} of rehomed)for(const p of database.products)if(p!==product&&p.printModel?.fileId===file.id)p.printModel={...p.printModel,ownerId};assignPrintModel(database,product,record);if(await save()===false)throw Error('Не удалось сохранить замену модели');}
 catch(error){for(const {product:p,reference} of references){if(reference)p.printModel=reference;else delete p.printModel;}await changeModelFiles(old,[record.id]);throw error;}
 const shared=new Set(rehomed.map(row=>row.file.id));await changeModelFiles([],old.filter(file=>!shared.has(file.id)).map(file=>file.id));return record;
}

// macOS ZIPs may contain UTF-8 names without the UTF-8 flag. Rewrite only headers;
// compressed file bytes and data descriptors are copied unchanged.
export async function normalizeZipNames(blob){
 const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer),utf8=new TextDecoder('utf-8',{fatal:true}),encoder=new TextEncoder();
 const bad=()=>Error('Не удалось проверить имена в ZIP. Исходный архив сохранён без изменений.');
 let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===bytes.length){end=i;break;}
 if(end<0)throw bad();const count=view.getUint16(end+10,true),start=view.getUint32(end+16,true),size=view.getUint32(end+12,true);
 if(view.getUint16(end+4,true)||view.getUint16(end+6,true)||view.getUint16(end+8,true)!==count||count===65535||start===0xffffffff||start+size!==end)throw bad();
 const rows=[],names=new Set();let cursor=start,changed=false;
 const decode=(name,extra,flags)=>{for(let i=0;i+4<=extra.length;){const x=new DataView(extra.buffer,extra.byteOffset+i),id=x.getUint16(0,true),length=x.getUint16(2,true);if(i+4+length>extra.length)throw bad();if(id===1)throw bad();if(id===0x7075&&length>=5&&extra[i+4]===1&&x.getUint32(5,true)===crc32(name))return utf8.decode(extra.subarray(i+9,i+4+length));i+=4+length;}try{return utf8.decode(name);}catch{throw Error('Кодировку имён этого ZIP нельзя определить однозначно. Исходный архив сохранён без изменений.');}};
 for(let i=0;i<count;i++){
  if(cursor+46>end||view.getUint32(cursor,true)!==0x02014b50)throw bad();const flags=view.getUint16(cursor+8,true),n=view.getUint16(cursor+28,true),e=view.getUint16(cursor+30,true),c=view.getUint16(cursor+32,true),offset=view.getUint32(cursor+42,true),compressed=view.getUint32(cursor+20,true);if(cursor+46+n+e+c>end||offset+30>start||compressed===0xffffffff||view.getUint32(offset,true)!==0x04034b50||flags&1||view.getUint16(cursor+34,true))throw bad();
  const original=decode(bytes.subarray(cursor+46,cursor+46+n),bytes.subarray(cursor+46+n,cursor+46+n+e),flags),name=original.normalize('NFC');if(names.has(name))throw Error('После исправления кодировки совпадают имена файлов ZIP. Исходный архив сохранён без изменений.');names.add(name);
  const localN=view.getUint16(offset+26,true),localE=view.getUint16(offset+28,true),data=offset+30+localN+localE;if(data+compressed>start||view.getUint16(offset+6,true)!==flags||view.getUint16(offset+8,true)!==view.getUint16(cursor+10,true))throw bad();
  const localName=decode(bytes.subarray(offset+30,offset+30+localN),bytes.subarray(offset+30+localN,data),flags);if(localName!==original)throw bad();
  const comment=bytes.subarray(cursor+46+n+e,cursor+46+n+e+c);if(comment.length)utf8.decode(comment);
  if(!(flags&0x800)||name!==original)changed=true;rows.push({cursor,n,e,c,offset,data,compressed,name:encoder.encode(name),flags});cursor+=46+n+e+c;
 }
 if(cursor!==end)throw bad();if(!changed)return blob;
 const sorted=[...rows].sort((a,b)=>a.offset-b.offset);if(sorted[0]?.offset!==0)throw bad();const locals=[],central=[];let localSize=0,centralSize=0;
 for(let i=0;i<sorted.length;i++){const row=sorted[i],next=sorted[i+1]?.offset??start;if(next<row.data+row.compressed)throw bad();const header=bytes.slice(row.offset,row.offset+30),v=new DataView(header.buffer),extra=bytes.slice(row.offset+30+view.getUint16(row.offset+26,true),row.data);if(row.name.length>65535)throw bad();row.newOffset=localSize;v.setUint16(6,row.flags|0x800,true);v.setUint16(26,row.name.length,true);locals.push(header,row.name,extra,bytes.subarray(row.data,next));localSize+=30+row.name.length+extra.length+next-row.data;}
 for(const row of rows){const header=bytes.slice(row.cursor,row.cursor+46),v=new DataView(header.buffer),tail=bytes.subarray(row.cursor+46+row.n,row.cursor+46+row.n+row.e+row.c);v.setUint16(8,row.flags|0x800,true);v.setUint16(28,row.name.length,true);v.setUint32(42,row.newOffset,true);central.push(header,row.name,tail);centralSize+=46+row.name.length+tail.length;}
 if(localSize+centralSize>0xffffffff)throw bad();const ending=bytes.slice(end),ev=new DataView(ending.buffer);ev.setUint32(12,centralSize,true);ev.setUint32(16,localSize,true);return new Blob([...locals,...central,ending],{type:'application/zip'});
}
