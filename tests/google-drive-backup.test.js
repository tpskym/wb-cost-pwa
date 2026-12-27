import {test} from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {planDriveBackup,findDriveBackup,uploadDriveBackup,downloadDriveBackup} from '../google-drive-backup.js';
import {createFullBackup,parseFullBackup} from '../full-backup.js';
import {blankProduct} from '../calc.js';
const reply=(value,status=200,headers={})=>new Response(value===null?null:JSON.stringify(value),{status,headers});
const day1='2026-12-01T10:00:00.000Z',day2='2026-12-02T10:00:00.000Z';
const hash=digit=>digit.repeat(64);
const rotation={now:day1,sha256:hash('a'),modelCount:1};
test('cloud upload creates one binary file and subsequent upload updates the same id',async()=>{
 const drive=modelDrive('full');
 const product=blankProduct(),database={schema:1,id:'db',revision:1,products:[product],templates:[]};product.labelPdf={name:'label.pdf',data:'data:application/pdf;base64,JVBERi0='};const records=['product-image','model'].map((category,i)=>({id:'file'+i,owner:'db:'+product.id,name:category,category,createdAt:new Date().toISOString(),blob:new Blob([new Uint8Array([0,255,i])])}));const archive=await createFullBackup(database,records);
 drive.blob=archive;
 await drive.upload(day1,'a');
 await drive.upload(day2,'b');
 assert.equal(drive.files.size,1);
 assert.equal(drive.calls.filter(c=>c==='PATCH main').length,1);
 const parsed=await parseFullBackup(drive.content);
 assert.equal(parsed.files.length,2);
 assert.deepEqual(parsed.database.products[0].labelPdf,product.labelPdf);
 assert.deepEqual([...new Uint8Array(await parsed.files[1].blob.arrayBuffer())],[0,255,1]);
});

test('large upload confirms every chunk and reports progress only after acknowledgement',async()=>{
 const progress=[],blob=new Blob([new Uint8Array(8*1024*1024+3)]);
 let chunk=0,file;
 const fetcher=async(url,options={})=>{
  if(options.method==='POST'){
   assert.equal(options.headers['X-Upload-Content-Type'],'application/zip');
   file={...JSON.parse(options.body),id:'done',size:String(blob.size),modifiedTime:day1,version:'1',
    headRevisionId:'rev',sha256Checksum:rotation.sha256,ownedByMe:true,shared:false,trashed:false};
   return reply(null,200,{Location:'https://www.googleapis.com/upload/session'});
  }
  if(options.method==='PUT'){
   chunk++;
   if(chunk===1){assert.equal(options.body.size,8*1024*1024);return reply(null,308,{Range:'bytes=0-8388607'});}
   assert.equal(options.headers['Content-Range'],'bytes 8388608-8388610/8388611');
   return reply(file);
  }
  return reply(file||{files:[]});
 };
 await uploadDriveBackup(blob,'token',{fetcher,rotation,onProgress:done=>progress.push(done)});
 assert.deepEqual(progress,[0,8388608,8388611]);
});

test('cloud requests reject expired auth, untrusted upload endpoints and incomplete downloads',async()=>{await assert.rejects(()=>findDriveBackup('',{}),/подключите/);await assert.rejects(()=>findDriveBackup('expired',{fetcher:async()=>reply({},401)}),/истекло/);await assert.rejects(()=>uploadDriveBackup(new Blob(['zip']),'token',{rotation,fetcher:async(url,options)=>options.method==='POST'?reply(null,200,{Location:'https://evil.example/upload'}):reply({files:[]})}),/Некорректный адрес/);await assert.rejects(()=>downloadDriveBackup({id:'file',size:'20'},'token',{fetcher:async()=>new Response('short')}),/не полностью/);const blob=await downloadDriveBackup({id:'file',size:'3'},'token',{fetcher:async()=>new Response(new Uint8Array([0,255,1]))});assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[0,255,1]);});
test('pinned cloud file is used directly; a missing binding never creates another file',async()=>{const calls=[];const fetcher=async(url,options={})=>{calls.push(url);return Response.json({id:'pinned',name:'Renamed.zip',appProperties:{workshopBackup:'full-v1'}});};assert.equal((await findDriveBackup('token',{fetcher,fileId:'pinned'})).id,'pinned');assert.match(calls[0],/\/files\/pinned\?/);assert.equal(calls.length,1);let requests=0;await assert.rejects(()=>uploadDriveBackup(new Blob(['zip']),'token',{fileId:'missing',fetcher:async()=>{requests++;return new Response(null,{status:404});}}),/Новый файл автоматически не создаётся/);assert.equal(requests,1);});
test('cloud exchange omits all print jobs and restores only the local queue',async()=>{const {databaseForCloud,preserveLocalPrintQueue}=await import('../google-drive-backup.js');const source={products:[{id:'p',cost:123}],printQueue:[{id:'foreign-active'},{id:'foreign-archive',archivedAt:'today'}],templates:[{name:'Template'}]},local={printQueue:[{id:'local',printingQuantity:2,batches:[{quantity:1}]}]};const snapshot=databaseForCloud(source);assert.equal(snapshot.printQueue,undefined);assert.equal(source.printQueue.length,2);assert.deepEqual(snapshot.products,source.products);assert.deepEqual(snapshot.templates,source.templates);const restored=preserveLocalPrintQueue(source,local);assert.deepEqual(restored.printQueue,local.printQueue);restored.printQueue[0].batches[0].quantity=9;assert.equal(local.printQueue[0].batches[0].quantity,1);assert.deepEqual(preserveLocalPrintQueue(source,{}).printQueue,[]);});

test('queue-related stock operations stay local so pending batches cannot be submitted twice after cloud restore',async()=>{const {databaseForCloud,preserveLocalPrintQueue}=await import('../google-drive-backup.js');const local={printQueue:[{batches:[{additionId:'pending-local'}]}],stockAdditions:[{id:'pending-local',status:'unknown'},{id:'other',status:'confirmed'}]};assert.deepEqual(databaseForCloud(local).stockAdditions,[{id:'other',status:'confirmed'}]);const restored=preserveLocalPrintQueue({stockAdditions:[{id:'incoming'}]},local);assert.deepEqual(restored.stockAdditions,[{id:'incoming'},{id:'pending-local',status:'unknown'}]);});
test('Google 403 bodies explain disabled API, permissions, quota and the failing stage',async()=>{for(const [reason,hint] of [['accessNotConfigured','не включён Google Drive API'],['insufficientFilePermissions','Нет доступа к облачному файлу'],['storageQuotaExceeded','закончилось место'],['userRateLimitExceeded','лимит запросов'],['domainPolicy','правилами организации']]){await assert.rejects(()=>findDriveBackup('token',{fetcher:async()=>Response.json({error:{message:'Google detail',errors:[{reason}],details:[{metadata:{activationUrl:'https://console.cloud.google.com/apis/library/drive.googleapis.com?project=123'}}]}},{status:403})}),error=>{assert.ok(error.message.includes(hint));assert.match(error.message,/Поиск облачного файла/);assert.match(error.message,/Google detail/);assert.equal(error.driveReason,reason);assert.match(error.driveActivationUrl,/project=123/);return true;});}});
test('unknown and non-JSON Drive denials remain readable without inventing a cause',async()=>{await assert.rejects(()=>findDriveBackup('token',{fetcher:async()=>new Response('Forbidden',{status:403})}),/Google отклонил запрос/);await assert.rejects(()=>findDriveBackup('token',{fetcher:async()=>Response.json({error:{message:'Unusual denial',errors:[{reason:'newReason'}]}},{status:403})}),/newReason.*Unusual denial/);});
test('backup preserves nonzero target fields independently, fills only zero and matches SKU across databases',async()=>{const {preserveLocalPrintQueue,databaseForCloud}=await import('../google-drive-backup.js');const incoming={products:[{id:'remote',sku:'one',stockTargets:{wb:{minimum:3,normal:7},ozon:{minimum:2,normal:9}}},{id:'new',sku:'new',stockTargets:{wb:{minimum:1,normal:4}}}],filamentStock:[{quantity:3}],wbToken:'remote-secret',settings:{api_key:'secret',keep:2}};const local={products:[{id:'local',sku:'one',stockTargets:{wb:{minimum:0,normal:5},ozon:{minimum:2,normal:0}}}]};const result=preserveLocalPrintQueue(incoming,local);assert.deepEqual(result.products[0].stockTargets,{wb:{minimum:3,normal:5},ozon:{minimum:2,normal:9}});assert.deepEqual(result.products[1].stockTargets,incoming.products[1].stockTargets);assert.equal(result.wbToken,undefined);assert.deepEqual(result.settings,{keep:2});assert.deepEqual(result.filamentStock,[]);const exported=databaseForCloud(incoming);assert.equal(exported.wbToken,undefined);assert.equal(exported.settings.api_key,undefined);assert.equal(exported.filamentStock,undefined);assert.equal(incoming.wbToken,'remote-secret');local.products[0].stockTargets.wb={minimum:null,normal:null};assert.deepEqual(preserveLocalPrintQueue(incoming,local).products[0].stockTargets.wb,{minimum:null,normal:null});});
test('filament inventory and all its norms remain entirely local during restore',async()=>{const {preserveLocalPrintQueue}=await import('../google-drive-backup.js');const incoming={filamentStock:[{id:'cloud',material:'PLA Basic',colorCode:' White ',quantity:8,minimumSpools:2,normalSpools:6}]},local={filamentStock:[{id:'local',material:'PLA Basic',colorCode:'white',quantity:1,minimumSpools:0,normalSpools:4}]};const restored=preserveLocalPrintQueue(incoming,local);assert.deepEqual(restored.filamentStock,local.filamentStock);restored.filamentStock[0].quantity=99;assert.equal(local.filamentStock[0].quantity,1);});

test('disabled marketplace stock rules remain disabled during restore',async()=>{const {preserveLocalPrintQueue}=await import('../google-drive-backup.js');const incoming={products:[{id:'p',stockTargets:{wb:{minimum:2,normal:4}}}]};assert.deepEqual(preserveLocalPrintQueue(incoming,{products:[{id:'p',stockTargets:{}}]}).products[0].stockTargets,{});});

test('Stop aborts a pending Drive upload request and prevents further chunks',async()=>{
 const controller=new AbortController();let puts=0;
 const fetcher=async(url,options)=>{
  if(options.method==='PUT'){
   puts++;assert.equal(options.signal,controller.signal);
   return new Promise((resolve,reject)=>{options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});queueMicrotask(()=>controller.abort());});
  }
  if(options.method==='POST')return new Response(null,{headers:{Location:'https://www.googleapis.com/upload/session'}});
  return Response.json({files:[]});
 };
 await assert.rejects(uploadDriveBackup(new Blob([new Uint8Array(9*1024*1024)]),'token',{signal:controller.signal,fetcher,rotation}),{name:'AbortError'});
 assert.equal(puts,1);
});

test('Stop cancels a stalled Drive download instead of reporting a timeout',async()=>{
 const controller=new AbortController();let cancelled=false;
 const fetcher=async()=>new Response(new ReadableStream({start(){queueMicrotask(()=>controller.abort());},cancel(){cancelled=true;}}));
 await assert.rejects(downloadDriveBackup({id:'test',size:100},'token',{signal:controller.signal,fetcher}),{name:'AbortError'});
 assert.equal(cancelled,true);
});

test('Drive rejects a full backup binding for either kind of partial export before any upload',async()=>{
 for(const mode of ['costs','new-skus']){
  let calls=0;
  await assert.rejects(uploadDriveBackup(new Blob(['test']),'test',{mode,fileId:'full',fetcher:async(url,init)=>{
   calls++;assert.equal(init.method,undefined);
   return reply({id:'full',appProperties:{workshopBackup:'full-v1'}});
  }}),/режиму/);
  assert.equal(calls,1);
 }
});

function modelDrive(mode='new-skus'){
 const files=new Map(),calls=[],binaries=new Map();
 let id=0,revision=0,pending,now;
 const state={files,calls,binaries,upload(date,zip,content=zip){
  now=date;
  return uploadDriveBackup(state.blob||new Blob(['zip']),'test',{mode,fetcher,signal:state.signal,onProgress:state.progress,fileId:state.fileId??(files.has('main')?'main':''),preflight:state.preflight,
   rotation:{now,sha256:state.sha256??hash(zip),content:hash(content),modelCount:state.modelCount??(mode==='costs'?0:1)}});
 }};
 async function fetcher(url,{method='GET',body}){
  const {pathname,searchParams}=new URL(url);
  const path=pathname.split('/files/').pop();
  calls.push(method+' '+path);
  if(searchParams.has('q')){
   if(searchParams.get('q').includes('new-skus-history-v1')){
    const list=[...files.values()].filter(f=>f.id!=='main');
    if(list.length>1&&!searchParams.has('pageToken'))return reply({files:list.slice(0,1),nextPageToken:'next'});
    return reply({files:searchParams.has('pageToken')?list.slice(1):list});
   }
   return reply({files:files.has('main')?[files.get('main')]:[]});
  }
  if(path==='generateIds')return reply({ids:['h'+(++id)]});
  if(path==='main/copy'){
   const copy={...files.get('main'),...JSON.parse(body),headRevisionId:'history'+id};
   state.onCopy?.(copy);
   files.set(copy.id,copy);
   binaries.set(copy.id,binaries.get('main'));
   return reply(copy);
  }
  if(searchParams.get('uploadType')){
   pending=JSON.parse(body);
   state.onStart?.();
   return reply(null,200,{Location:'https://www.googleapis.com/upload/session'});
  }
  if(method==='PUT'){
   if(state.failed)return reply({},503);
   state.content=body;
   const file={...pending,id:'main',starred:false,version:String(revision+1),size:String(body.size),modifiedTime:now,headRevisionId:'rev'+(++revision),
    sha256Checksum:pending.appProperties.sha256,ownedByMe:true,shared:false,trashed:false};
   state.onPut?.(file);
   files.set('main',file);
   binaries.set('main',state.transferred||body);
   if(state.offline)throw Error('Обрыв соединения');
   return reply(file);
  }
  if(path.endsWith('/revisions')){
   const file=files.get(path.split('/')[0]);
   return reply({revisions:[{id:file.headRevisionId,keepForever:!!state.historyPinned}]});
  }
  if(path.startsWith('main/revisions/'))return method==='DELETE'?reply(null,204):reply({id:path.split('/').pop(),keepForever:!!state.pinned});
  if(method==='DELETE'){
   if(state.denied)return reply(null,403);
   files.delete(path);
   binaries.delete(path);
   return reply(null,204);
  }
  state.onGet?.(path,files.get(path));
  return files.has(path)?reply(files.get(path)):reply(null,404);
 }
 state.plan=()=>planDriveBackup('test',{mode,fetcher,fileId:state.fileId,writing:true});
 return state;
}

test('model history keeps stable Drive id and source date, deduplicates content and respects pinned revisions',async()=>{
 const drive=modelDrive();
 await drive.upload(day1,'a');
 drive.pinned=true;
 const latest=await drive.upload(day2,'b');
 assert.equal(latest.id,'main');
 assert.match(latest.cleanup,/закреплена/);
 assert.equal(drive.calls.some(c=>c.startsWith('DELETE')),false);
 const old=drive.files.get('h1');
 assert.equal(old.modifiedTime,day1);
 assert.equal(old.appProperties.workshopBackup,'new-skus-history-v1');
 assert.equal(old.appProperties.sourceId,'main');
 assert.equal(old.sha256Checksum,hash('a'));
 assert.ok(drive.calls.indexOf('POST main/copy')<drive.calls.indexOf('PATCH main'));
 drive.calls.length=0;
 const same=await drive.upload(day2,'c','b');
 assert.match(same.cleanup,/Без изменений.*2 из 7/);
 assert.ok(drive.calls.every(c=>c.startsWith('GET')));
});

test('legacy model ZIP matches by SHA and is archived once on the next change, including retry after interruption',async()=>{
 const drive=modelDrive();
 const old=await drive.upload(day1,'a');
 drive.files.get(old.id).appProperties={workshopBackup:'new-skus-v1'};
 assert.match((await drive.upload(day1,'a','f')).cleanup,/Без изменений/);
 drive.onCopy=()=>{drive.files.get('main').shared=true;};
 await assert.rejects(drive.upload(day2,'b'),/изменён/);
 drive.files.get('main').shared=false;
 const latest=await drive.upload(day2,'b');
 assert.match(latest.cleanup,/2 из 7/);
 assert.equal(drive.calls.filter(c=>c==='POST main/copy').length,1);
 assert.equal(drive.files.get('h1').appProperties.content,hash('a'));
 assert.ok(drive.calls.includes('DELETE main/revisions/rev1'));
});

test('failed Drive integrity checks never clean up, and a bad history copy blocks replacement',async()=>{
 for(const stage of ['onCopy','onPut']){
  for(const patch of [{size:'999'},{sha256Checksum:hash('e')},{shared:true},{ownedByMe:false},{id:'wrong'}]){
   const drive=modelDrive();
   await drive.upload(day1,'a');
   drive.calls.length=0;
   drive[stage]=file=>Object.assign(file,patch);
   await assert.rejects(drive.upload(day1,'b'));
   assert.equal(drive.calls.includes('PATCH main'),stage==='onPut');
   assert.ok(!drive.calls.some(c=>c.startsWith('DELETE')));
  }
 }
});

test('Drive history deletes only verified expired snapshots, including paginated lists',async()=>{
 const drive=modelDrive();
 await drive.upload(day1,'a');
 await drive.upload(day2,'b');
 const old=drive.files.get('h1');
 for(const patch of [{shared:true},{ownedByMe:false},{starred:true},{description:'manual'},{name:'manual.zip'},{modifiedTime:day2},{sha256Checksum:hash('f')},
  {appProperties:{...old.appProperties,workshopBackup:'full-v1'}},{appProperties:{...old.appProperties,sourceId:'other'}},{}]){
  const id='manual'+drive.files.size,copy=structuredClone(old);
  if(Object.keys(patch).length)copy.appProperties.historyId=id;
  if(patch.appProperties)patch.appProperties.historyId=id;
  drive.files.set(id,{...copy,id,...patch});
 }
 drive.calls.length=0;
 await drive.upload('2027-03-01T10:00:00.000Z','c');
 assert.deepEqual(drive.calls.filter(c=>c.startsWith('DELETE')),['DELETE main/revisions/rev2','DELETE h1','DELETE h2']);
 assert.equal(drive.files.size,11);
 assert.ok(drive.calls.indexOf('PUT /upload/session')<drive.calls.indexOf('DELETE h1'));
});

test('Drive rechecks the snapshot before deleting it and reports cleanup separately from upload',async()=>{
 for(const issue of ['changed','denied','future','pinned']){
  const drive=modelDrive();
  await drive.upload(issue==='future'?day2:day1,'a');
  if(issue==='changed')drive.onPut=()=>{drive.files.get('h1').shared=true;};
  drive.denied=issue==='denied';
  drive.historyPinned=issue==='pinned';
  const file=await drive.upload(day1,'b');
  assert.match(file.cleanup,/Не удалось/);
  assert.equal(file.sha256Checksum,hash('b'));
  assert.ok(drive.files.has('h1'));
  if(issue!=='denied')assert.ok(!drive.calls.includes('DELETE h1'));
 }
});

const modes=['full','costs','new-skus'];
test('Drive rejects missing integrity data in every mode before any write',async()=>{
 for(const mode of modes){
  for(const params of [undefined,{...rotation,sha256:undefined},{...rotation,modelCount:undefined}]){
   const fetcher=async(url,{method})=>{assert.equal(method,undefined);return reply({files:[]});};
   await assert.rejects(uploadDriveBackup(new Blob(['zip']),'test',{mode,rotation:params,fetcher}),/SHA-256/);
  }
  const drive=modelDrive(mode);
  await drive.upload(day1,'a');
  delete drive.files.get('main').sha256Checksum;
  drive.calls.length=0;
  await assert.rejects(drive.upload(day2,'b'),/SHA-256/);
  assert.deepEqual(drive.calls,['GET main']);
 }
});

test('full and models never replace an archive of positive or unknown model count with zero',async()=>{
 for(const mode of ['full','new-skus']){
  for(const legacy of [true,false]){
   const drive=modelDrive(mode);
   await drive.upload(day1,'a');
   const file=drive.files.get('main');
   if(legacy)file.appProperties={workshopBackup:mode+'-v1'};
   drive.calls.length=0;
   drive.modelCount=0;
   await assert.rejects(drive.upload(day2,'b'),/без моделей/);
   assert.ok(drive.calls.every(c=>c.startsWith('GET')));
   drive.modelCount=2;
   assert.equal((await drive.upload(day2,'b')).appProperties.modelCount,'2');
  }
  const empty=modelDrive(mode);
  empty.modelCount=0;
  await empty.upload(day1,'a');
  assert.equal((await empty.upload(day2,'b')).appProperties.modelCount,'0');
 }
});

test('full and costs delete only their verified temporary file after a fresh read of the new head',async()=>{
 for(const mode of ['full','costs']){
  for(const issue of ['none','pinned','historyPinned','denied','manual','shared','changed','foreign','missingPin']){
   const drive=modelDrive(mode);
   await drive.upload(day1,'a');
   drive.calls.length=0;
   drive.pinned=issue==='pinned';
   drive.historyPinned=issue==='historyPinned';
   drive.denied=issue==='denied';
   drive.onPut=()=>{
    const copy=drive.files.get('h1');
    assert.equal(copy.appProperties.workshopBackup,mode+'-safety-v1');
    assert.match(copy.name,/до замены/);
    if(issue==='shared')copy.shared=true;
    if(issue==='changed')copy.version='99';
    if(issue==='manual')copy.starred=true;
    if(issue==='missingPin')delete copy.starred;
    if(issue==='foreign')copy.appProperties.sourceId='other';
   };
   const file=await drive.upload(day2,'b');
   const calls=drive.calls;
   assert.equal(file.id,'main');
   assert.ok(calls.indexOf('GET h1')>calls.indexOf('POST main/copy'));
   assert.ok(calls.indexOf('GET h1')<calls.indexOf('PATCH main'));
   const put=calls.indexOf('PUT /upload/session');
   assert.equal(calls[put+1],'GET main');
   assert.ok(calls.slice(0,put+2).every(c=>!c.startsWith('DELETE')));
   if(issue==='none'||issue==='pinned'){
    assert.deepEqual(calls.filter(c=>c.startsWith('DELETE')),issue==='none'?['DELETE main/revisions/rev1','DELETE h1']:['DELETE h1']);
    if(issue==='pinned')assert.match(file.cleanup,/закреплена/);
    assert.equal(drive.files.size,1);
   }else{
    assert.match(file.cleanup,/Не удалось.*до замены/);
    assert.ok(drive.files.has('h1'));
    if(issue!=='denied')assert.ok(!calls.includes('DELETE h1'));
   }
  }
 }
});

test('failed copy, lost upload, abort and bad fresh GET cannot trigger cleanup or false completion',async()=>{
 for(const mode of modes){
  for(const failure of ['copy','copyRead','failed','offline','abort','head','size','sha','id','tag','count','version','owner','oldRevision']){
   const drive=modelDrive(mode),controller=new AbortController(),progress=[];
   await drive.upload(day1,'a');
   drive.signal=controller.signal;
   drive.progress=done=>progress.push(done);
   drive.calls.length=0;
   drive.failed=failure==='failed';
   drive.offline=failure==='offline';
   if(failure==='copy')drive.onCopy=copy=>copy.sha256Checksum=hash('f');
   if(failure==='oldRevision')drive.onPut=file=>file.headRevisionId='rev1';
   drive.onGet=(path,file)=>{
    if(path==='h1'&&failure==='copyRead')file.shared=true;
    if(path!=='main'||!drive.calls.includes('PUT /upload/session'))return;
    if(failure==='head')throw Error('Обрыв');
    if(failure==='abort')controller.abort();
    if(failure==='size')file.size='1';
    if(failure==='sha')file.sha256Checksum=hash('e');
    if(failure==='id')file.id='foreign';
    if(failure==='tag')file.appProperties.workshopBackup='wrong';
    if(failure==='count')file.appProperties.modelCount='100';
    if(failure==='version')file.version='99';
    if(failure==='owner')file.ownedByMe=false;
   };
   await assert.rejects(drive.upload(day2,'b'),error=>{
    if(failure==='abort')assert.equal(error.name,'AbortError');
    else if(!failure.startsWith('copy'))assert.match(error.message,/Моего диска.*zip/);
    return true;
   });
   assert.ok(!progress.includes(3));
   assert.ok(!drive.calls.some(c=>c.startsWith('DELETE')));
   if(failure.startsWith('copy'))assert.ok(!drive.calls.includes('PATCH main'));
   else assert.equal(drive.files.get('h1').sha256Checksum,hash('a'));
  }
 }
});

test('a same-size bit flip in Drive leaves the previous ZIP restorable even after a retry',async()=>{
 const original=await createFullBackup({schema:1,id:'db',revision:1,products:[blankProduct()],templates:[]},[]);
 const replacement=await createFullBackup({schema:1,id:'db',revision:2,products:[blankProduct()],templates:[]},[]);
 const bytes=new Uint8Array(await replacement.arrayBuffer());
 const digest=data=>createHash('sha256').update(data).digest('hex');
 const oldHash=digest(new Uint8Array(await original.arrayBuffer())),newHash=digest(bytes);
 bytes[3]^=1;
 const corruptHash=digest(bytes);
 for(const mode of modes){
  const drive=modelDrive(mode);
  drive.blob=original;
  drive.sha256=oldHash;
  await drive.upload(day1,'a');
  drive.calls.length=0;
  drive.blob=replacement;
  drive.sha256=newHash;
  drive.transferred=new Blob([bytes]);
  drive.onPut=file=>{
   file.sha256Checksum=corruptHash;
   assert.equal(Number(file.size),bytes.length);
  };
  await assert.rejects(drive.upload(day2,'b'),/SHA-256/);
  await assert.rejects(drive.upload(day2,'b'),/SHA-256/);
  assert.ok(!drive.calls.some(c=>c.startsWith('DELETE')));
  assert.equal(digest(new Uint8Array(await drive.binaries.get('main').arrayBuffer())),corruptHash);
  const saved=drive.binaries.get('h1');
  assert.equal(digest(new Uint8Array(await saved.arrayBuffer())),oldHash);
  assert.equal((await parseFullBackup(saved)).database.id,'db');
 }
});

test('unchanged model content never prunes expired history, even on a fresh GET failure',async()=>{
 const drive=modelDrive();
 await drive.upload(day1,'a');
 await drive.upload(day2,'b');
 drive.calls.length=0;
 const later='2027-03-01T10:00:00.000Z';
 assert.match((await drive.upload(later,'c','b')).cleanup,/Без изменений/);
 let reads=0;
 drive.onGet=(path,file)=>{if(path==='main'&&++reads===2)file.sha256Checksum=hash('f');};
 await assert.rejects(drive.upload(later,'c','b'),/изменён/);
 assert.ok(drive.calls.every(c=>c.startsWith('GET')));
 assert.ok(drive.files.has('h1'));
});

test('Drive stops before the last PUT if the safety copy disappears or changes after PATCH',async()=>{
 for(const mode of modes){
  for(const failure of ['removed','corrupt','changedMain']){
   const drive=modelDrive(mode);
   await drive.upload(day1,'a');
   drive.calls.length=0;
   drive.onStart=()=>{
    if(failure==='removed')drive.files.delete('h1');
    if(failure==='corrupt')drive.files.get('h1').sha256Checksum=hash('f');
    if(failure==='changedMain')drive.files.get('main').version='999';
   };
   await assert.rejects(drive.upload(day2,'b'),error=>{
    assert.match(error.message,/основной файл/);
    assert.doesNotMatch(error.message,/Моего диска/);
    return true;
   });
   assert.ok(drive.calls.includes('PATCH main'));
   assert.ok(drive.calls.lastIndexOf('GET h1')>drive.calls.indexOf('PATCH main'));
   assert.ok(!drive.calls.some(c=>/^(PUT|DELETE)/.test(c)));
   assert.equal(drive.files.get('main').sha256Checksum,hash('a'));
  }
 }
});

test('Drive rejects contradictory model counts even if content or ZIP matches',async()=>{
 for(const [zip,content] of [['b','a'],['a','b']]){
  const drive=modelDrive();
  await drive.upload(day1,'a');
  drive.files.get('main').appProperties.modelCount='100';
  drive.calls.length=0;
  await assert.rejects(drive.upload(day2,zip,content),/Количество моделей/);
  assert.ok(drive.calls.every(c=>c.startsWith('GET')));
 }
});

test('Drive preflight recovers a missing binding by mode and preserves the previous ZIP on replacement',async()=>{
 for(const mode of ['full','costs','new-skus']){
  const drive=modelDrive(mode);
  await drive.upload(day1,'a');
  drive.calls.length=0;
  drive.fileId='gone';
  drive.preflight=await drive.plan();
  assert.deepEqual(drive.preflight,{file:drive.files.get('main'),missing:true});
  assert.ok(drive.calls.every(call=>call.startsWith('GET ')));
  const result=await drive.upload(day2,'b');
  assert.equal(result.id,'main');
  assert.ok(drive.calls.includes('POST main/copy'));
  assert.ok(drive.calls.includes('PATCH main'));
 }
});

test('Drive preflight only recovers a matching trashed id or HTTP 404, never an auth or network failure',async()=>{
 const drive=modelDrive();
 await drive.upload(day1,'a');
 const file=drive.files.get('main');
 const options={fileId:'old',mode:'new-skus'};
 for(const old of [()=>reply(null,404),()=>reply({id:'old',trashed:true})]){
  const fetcher=async(url,{method='GET',cache})=>{
   assert.equal(method,'GET');
   assert.equal(cache,'no-store');
   if(url.includes('/files/old?'))return old();
   const params=new URL(url).searchParams;
   assert.match(params.get('q'),/trashed = false.*workshopBackup.*new-skus-v1/);
   assert.match(params.get('fields'),/nextPageToken,incompleteSearch/);
   return reply({files:[file]});
  };
  assert.deepEqual(await planDriveBackup('test',{...options,fetcher}),{file,missing:true});
 }
 for(const fail of [()=>reply(null,401),()=>reply(null,403),()=>reply(null,503),()=>{throw Error('offline');},
  ()=>reply({...file,id:'other',trashed:true}),()=>reply({...file,id:'old',appProperties:{workshopBackup:'full-v1'}})]){
  let requests=0;
  await assert.rejects(planDriveBackup('test',{...options,fetcher:async()=>{requests++;return fail();}}));
  assert.equal(requests,1);
 }
});

test('Drive refuses ambiguous, partial, unrelated, historical and unsafe search results',async()=>{
 const drive=modelDrive();
 await drive.upload(day1,'a');
 const file=drive.files.get('main');
 const plan=(result,writing=false)=>planDriveBackup('test',{mode:'new-skus',writing,fetcher:async()=>reply(result)});
 for(const result of [{},{files:null},{files:[],incompleteSearch:true},{files:[],nextPageToken:'loop'},
  {files:[file,{...file,id:'duplicate'}]},{files:[null]}])await assert.rejects(plan(result));
 for(const patch of [{trashed:true},{ownedByMe:false},{shared:true},{mimeType:'text/plain'},{size:'0'},
  {appProperties:{workshopBackup:'new-skus-history-v1'}},{appProperties:{workshopBackup:'full-v1'}},
  {appProperties:{...file.appProperties,sourceId:'original'}}])
  await assert.rejects(plan({files:[{...file,...patch}]}));
 for(const patch of [{name:'renamed.zip'},{version:null},{sha256Checksum:hash('c')}]){
  const found={...file,...patch};
  assert.deepEqual(await plan({files:[found]}),{file:found,missing:false});
  await assert.rejects(plan({files:[found]},true),/SHA-256/);
 }
 const fetcher=async url=>reply(new URL(url).searchParams.has('pageToken')?{files:[{...file,id:'other'}]}:{files:[file],nextPageToken:'second'});
 await assert.rejects(planDriveBackup('test',{mode:'new-skus',fetcher}),/несколько/);
});

test('Drive checks a planned creation both before POST and immediately before final PUT',async()=>{
 for(const fileId of ['','old']){
  for(const when of ['before','during','never']){
   const drive=modelDrive();
   await drive.upload(day1,'a');
   const file=drive.files.get('main');
   drive.files.clear();
   drive.calls.length=0;
   drive.fileId=fileId;
   drive.preflight=await drive.plan();
   assert.deepEqual(drive.preflight,{file:null,missing:!!fileId});
   if(when==='never'){
    assert.equal((await drive.upload(day2,'b')).id,'main');
    continue;
   }
   const appear=()=>drive.files.set('main',file);
   if(when==='before')appear();
   else drive.onStart=appear;
   await assert.rejects(drive.upload(day2,'b'),/изменились/);
   assert.equal(drive.calls.some(call=>call.startsWith('POST ')),when==='during');
   assert.ok(!drive.calls.some(call=>/^(PATCH|PUT|DELETE) /.test(call)));
   assert.equal(drive.files.get('main'),file);
  }
 }
});

test('Drive rejects a changed, replaced, vanished or newly restored target before any write',async()=>{
 for(const change of ['revision','version','gone','restored','replacement']){
  const drive=modelDrive();
  await drive.upload(day1,'a');
  const file=drive.files.get('main');
  drive.fileId=change==='revision'?'main':'old';
  drive.preflight=await drive.plan();
  drive.calls.length=0;
  if(change==='revision')file.headRevisionId='rev2';
  if(change==='version')file.version='2';
  if(change==='gone')drive.files.clear();
  if(change==='restored')drive.files.set('old',{...file,id:'old'});
  if(change==='replacement'){
   drive.files.set('main',{...file,id:'replacement'});
   drive.files.set('replacement',drive.files.get('main'));
  }
  await assert.rejects(drive.upload(day2,'b'),/изменились/);
  assert.ok(drive.calls.every(call=>call.startsWith('GET ')));
 }
});

test('Drive preflight limits stalled metadata and respects Stop even if a fetcher ignores its signal',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const controller=new AbortController();
 let request;
 const fetcher=async(url,{signal})=>{request=signal;return new Promise(()=>{});};
 const pending=planDriveBackup('test',{fetcher,signal:controller.signal});
 t.mock.timers.tick(30000);
 await assert.rejects(pending,/30 секунд/);
 assert.equal(request.aborted,true);
 assert.equal(controller.signal.aborted,false);
 const stopped=planDriveBackup('test',{fetcher,signal:controller.signal});
 controller.abort();
 await assert.rejects(stopped,{name:'AbortError'});
 assert.equal(request.aborted,true);
});
