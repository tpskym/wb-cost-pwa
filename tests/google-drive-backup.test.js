import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findDriveBackup,uploadDriveBackup,downloadDriveBackup} from '../google-drive-backup.js';
import {createFullBackup,parseFullBackup} from '../full-backup.js';
import {blankProduct} from '../calc.js';
const reply=(value,status=200,headers={})=>new Response(value===null?null:JSON.stringify(value),{status,headers});
test('cloud upload creates one binary file and subsequent upload updates the same id',async()=>{let stored=null,content=null,pending=null,creates=0,updates=0;const fetcher=async(url,options={})=>{if(url.startsWith('https://www.googleapis.com/drive/v3/files?'))return reply({files:stored?[stored]:[]});if(url.includes('uploadType=resumable')){assert.equal(options.headers['X-Upload-Content-Type'],'application/zip');pending=JSON.parse(options.body);if(options.method==='POST')creates++;else {updates++;assert.match(url,/\/cloud-one\?/);}return reply(null,200,{Location:'https://www.googleapis.com/upload/session'});}assert.equal(options.method,'PUT');content=options.body;stored={id:'cloud-one',appProperties:pending.appProperties,name:pending.name,size:String(content.size)};return reply(stored);};const product=blankProduct(),database={schema:1,id:'db',revision:1,products:[product],templates:[]};product.labelPdf={name:'label.pdf',data:'data:application/pdf;base64,JVBERi0='};const records=['product-image','model'].map((category,i)=>({id:'file'+i,owner:'db:'+product.id,name:category,category,createdAt:new Date().toISOString(),blob:new Blob([new Uint8Array([0,255,i])])}));const archive=await createFullBackup(database,records);await uploadDriveBackup(archive,'token',{fetcher});await uploadDriveBackup(archive,'token',{fetcher});assert.equal(creates,1);assert.equal(updates,1);const parsed=await parseFullBackup(content);assert.equal(parsed.files.length,2);assert.deepEqual(parsed.database.products[0].labelPdf,product.labelPdf);assert.deepEqual([...new Uint8Array(await parsed.files[1].blob.arrayBuffer())],[0,255,1]);});
test('large upload confirms every chunk and reports progress only after acknowledgement',async()=>{const progress=[],blob=new Blob([new Uint8Array(8*1024*1024+3)]);let chunk=0;const fetcher=async(url,options={})=>{if(options.method==='POST')return reply(null,200,{Location:'https://www.googleapis.com/upload/session'});if(options.method==='PUT'){chunk++;if(chunk===1){assert.equal(options.body.size,8*1024*1024);return reply(null,308,{Range:'bytes=0-8388607'});}assert.equal(options.headers['Content-Range'],'bytes 8388608-8388610/8388611');return reply({id:'done',size:String(blob.size)});}return reply({files:[]});};await uploadDriveBackup(blob,'token',{fetcher,onProgress:(done)=>progress.push(done)});assert.deepEqual(progress,[0,8388608,8388611]);});
test('failed upload does not claim completion or create a second replacement',async()=>{let writes=0;const progress=[];await assert.rejects(()=>uploadDriveBackup(new Blob(['zip']),'token',{onProgress:done=>progress.push(done),fetcher:async(url,options={})=>{if(options.method==='PATCH'){writes++;return reply(null,200,{Location:'https://www.googleapis.com/upload/session'});}if(options.method==='PUT')return reply({},503);return reply({files:[{id:'existing',appProperties:{workshopBackup:'full-v1'}}]});}}),/503/);assert.equal(writes,1);assert.deepEqual(progress,[0]);});
test('cloud requests reject expired auth, untrusted upload endpoints and incomplete downloads',async()=>{await assert.rejects(()=>findDriveBackup('',{}),/подключите/);await assert.rejects(()=>findDriveBackup('expired',{fetcher:async()=>reply({},401)}),/истекло/);await assert.rejects(()=>uploadDriveBackup(new Blob(['zip']),'token',{fetcher:async(url,options)=>options.method==='POST'?reply(null,200,{Location:'https://evil.example/upload'}):reply({files:[]})}),/Некорректный адрес/);await assert.rejects(()=>downloadDriveBackup({id:'file',size:'20'},'token',{fetcher:async()=>new Response('short')}),/не полностью/);const blob=await downloadDriveBackup({id:'file',size:'3'},'token',{fetcher:async()=>new Response(new Uint8Array([0,255,1]))});assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[0,255,1]);});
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
 await assert.rejects(uploadDriveBackup(new Blob([new Uint8Array(9*1024*1024)]),'token',{signal:controller.signal,fetcher}),{name:'AbortError'});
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

test('Drive retires only the prior unpinned revision after the new upload and size are confirmed',async()=>{
 for(const scenario of ['success','wrong-size','failed','pinned','same','denied','missing']){
  const calls=[];
  const fetcher=async(url,o)=>{
   const method=o.method||'GET';calls.push(method);
   if(method==='PATCH'){
    assert.equal(JSON.parse(o.body).appProperties.workshopBackup,'costs-v1');
    return reply(null,200,{Location:'https://www.googleapis.com/upload/test'});
   }
   if(method==='PUT')return reply({id:'costs',size:scenario==='wrong-size'?10:3,headRevisionId:scenario==='same'?'old':'new'},scenario==='failed'?503:200);
   if(url.includes('/revisions/')){
    assert.match(url,/\/files\/costs\/revisions\/old(\?|$)/);
    if(method==='DELETE')return reply(null,scenario==='denied'?403:204);
    return reply({id:'old',keepForever:scenario==='pinned'});
   }
   return reply({id:'costs',headRevisionId:scenario==='missing'?undefined:'old',appProperties:{workshopBackup:'costs-v1'}});
  };
  const task=uploadDriveBackup(new Blob(['zip']),'test',{mode:'costs',fileId:'costs',fetcher});
  if(['wrong-size','failed'].includes(scenario))await assert.rejects(task);
  else{
   const file=await task;
   assert.equal(file.id,'costs');
   if(scenario==='denied')assert.match(file.cleanup,/Не удалось/);
   if(scenario==='pinned')assert.match(file.cleanup,/закреплена/);
  }
  assert.deepEqual(calls.slice(0,3),['GET','PATCH','PUT']);
  assert.equal(calls.includes('DELETE'),['success','denied'].includes(scenario));
 }
});
