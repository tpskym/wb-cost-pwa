import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadDiskBackup,diskBackupName} from '../yandex-backup.js';

const zip=new Blob(['fixture'],{type:'application/zip'});
const fullPath='/'+diskBackupName;
const rotation={now:'2026-01-01T00:00:00Z',modelCount:1,sha256:'a'.repeat(64)};
test('private Disk backup stages before replacing the sole full file and sends credentials only to the API',async()=>{
 const disk=diskFixture('full');
 for(const exists of [false,true]){
  disk.calls.length=0;
  disk.asyncMove=exists;
  await disk.save('2026-02-01',exists?'b':'a');
  const {calls,files}=disk;
  const target=calls.find(c=>c.url.pathname.endsWith('/upload'));
  assert.match(target.path,/^\/workshop-[a-f0-9-]+\.tmp$/);
  assert.equal(target.params.get('overwrite'),'false');
  const move=calls.find(c=>c.url.pathname.endsWith('/move'));
  assert.equal(move.params.get('from'),target.path);
  assert.equal(move.path,fullPath);
  assert.equal(move.params.get('overwrite'),String(exists));
  assert.ok(calls.slice(0,calls.indexOf(move)).some(c=>c.path===target.path&&c.file));
  assert.equal(calls.slice(0,calls.indexOf(move)).filter(c=>c.path===target.path&&c.file).length,2);
  if(exists){
   const copy=calls.find(c=>c.url.pathname.endsWith('/copy'));
   assert.equal(copy.params.get('from'),fullPath);
   assert.equal(copy.params.get('overwrite'),'false');
   assert.ok(calls.slice(0,calls.indexOf(move)).some(c=>c.path===copy.path&&c.method==='GET'));
   const deletion=calls.find(c=>c.method==='DELETE');
   assert.equal(deletion.path,copy.path);
   const patch=calls.findIndex(c=>c.path===fullPath&&c.method==='PATCH');
   assert.ok(patch>calls.indexOf(move));
   assert.ok(calls.slice(patch+1,calls.indexOf(deletion)).some(c=>c.path===fullPath&&c.method==='GET'));
  }
  assert.equal(files.size,1);
  assert.equal(files.get(fullPath).custom_properties.modelCount,'1');
  for(const {url,init} of calls){
   if(url.hostname==='uploader.disk.yandex.net'){
    assert.equal(init.method,'PUT');assert.equal(init.body,zip);
    assert.equal(init.headers,undefined);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
   }else{
    assert.equal(url.origin,'https://cloud-api.yandex.net');
    assert.equal(init.headers.Authorization,'OAuth fixture');
   }
  }
  assert.equal(calls.some(c=>c.url.pathname.endsWith('/operations/move')),exists);
 }
});
test('Disk rejects public files, foreign upload hosts and cancellation',async()=>{
 let count=0;
 await assert.rejects(uploadDiskBackup(zip,'fixture',{rotation,fetcher:async()=>{count++;return Response.json({type:'file',public_key:'public'});}}),/общедоступным/);
 assert.equal(count,1);
 await assert.rejects(uploadDiskBackup(zip,'fixture',{rotation,fetcher:async()=>++count===2?new Response(null,{status:404}):Response.json({href:'https://disk.yandex.net.example.org/'})}),/Неизвестный/);
 assert.equal(count,3);
 await assert.rejects(uploadDiskBackup(zip,'fixture',{rotation,signal:AbortSignal.abort(),fetcher:async()=>count++}),{name:'AbortError'});
 assert.equal(count,3);
});

test('unsupported modes never write to Disk',async()=>{
 for(const mode of ['costs','unknown','',null]){
  let sent=false;
  await assert.rejects(uploadDiskBackup(zip,'fixture',{mode,fetcher:()=>{sent=true;}}),/недоступна/);
  assert.equal(sent,false);
 }
});

const latestPath='/Мастерская — новые артикулы и модели.zip';
const folder='/Мастерская — история артикулов и моделей';
const ok=status=>new Response(null,{status});
function diskFixture(mode='new-skus'){
 const files=new Map(),calls=[];
 let id=0,rotation,temporary;
 const meta=path=>({name:path.split('/').pop(),path:'disk:'+path,resource_id:'id-'+ ++id});
 const disk={files,calls,async save(day,hash,content=hash,modelCount=1){
  rotation={modelCount,now:day+'T12:00:00.000Z',sha256:hash.repeat(64),content:content.repeat(64)};
  return uploadDiskBackup(zip,'fixture',{mode,rotation,fetcher,signal:disk.signal});
 }};
 async function fetcher(href,init){
  const url=new URL(href),params=url.searchParams,path=params.get('path'),method=init.method||'GET';
  const file=files.get(path);
  const event={init,method,path,url,params,file};
  calls.push(event);
  const override=disk.intercept?.(event);
  if(override)return override;
  if(url.hostname==='uploader.disk.yandex.net'){
   files.set(temporary,{...meta(temporary),type:'file',modified:rotation.now,sha256:rotation.sha256,
    md5:rotation.sha256.slice(0,32),size:init.body.size});
   return ok(201);
  }
  if(url.pathname.endsWith('/upload')){
   if(params.get('overwrite')!=='false'||files.has(path))return ok(409);
   temporary=path;
   return Response.json({href:'https://uploader.disk.yandex.net/test'});
  }
  if(url.pathname.endsWith('/resources/move')){
   const from=params.get('from');
   if(method!=='POST'||!files.has(from)||file&&params.get('overwrite')!=='true')return ok(409);
   files.set(path,{...files.get(from),name:path.slice(1),path:'disk:'+path});
   files.delete(from);
   return disk.asyncMove?Response.json({href:'https://cloud-api.yandex.net/v1/disk/operations/move'},{status:202}):ok(201);
  }
  if(url.pathname.endsWith('/operations/move'))return Response.json({status:'success'});
  if(url.pathname.endsWith('/resources/copy')){
   if(file||params.get('overwrite')!=='false')return ok(409);
   files.set(path,{...structuredClone(files.get(params.get('from'))),...meta(path)});
   return disk.asyncCopy?Response.json({href:'https://cloud-api.yandex.net/v1/disk/operations/copy'},{status:202}):ok(201);
  }
  if(url.pathname.endsWith('/operations/copy'))return Response.json({status:'success'});
  if(method==='PUT'){
   files.set(path,{...meta(path),type:'dir'});
   return ok(201);
  }
  if(!file)return ok(404);
  if(method==='PATCH'){
   Object.assign(file,JSON.parse(init.body));
   return Response.json(file);
  }
  if(method==='DELETE'){
   if(params.get('md5')!==file.md5||params.get('permanently')!=='false')return ok(400);
   files.delete(path);
   return ok(204);
  }
  if(path===folder){
   const items=[...files].filter(([p])=>p.startsWith(folder+'/')).map(([,item])=>item);
   const offset=Number(params.get('offset'));
   return Response.json({...file,_embedded:{items:items.slice(offset,offset+2),offset,total:items.length}});
  }
  return Response.json(file);
 }
 return disk;
}
const oldPath=disk=>[...disk.files.keys()].find(path=>path.startsWith(folder+'/'));

test('Disk rotates private model ZIPs only after verifying both archives and reuses identical content',async()=>{
 const disk=diskFixture();
 disk.asyncCopy=true;
 assert.match(await disk.save('2026-02-01','a'),/1 из 7/);
 assert.match(await disk.save('2026-02-02','b'),/2 из 7/);
 assert.match(oldPath(disk),/2026-02-01T12-00-00/);
 assert.equal(disk.files.get(oldPath(disk)).sha256,'a'.repeat(64));
 disk.calls.length=0;
 assert.match(await disk.save('2026-02-03','c','b'),/Без изменений/);
 assert.ok(disk.calls.every(c=>c.method==='GET'&&!c.url.pathname.endsWith('/upload')));
 assert.equal(disk.files.get(latestPath).sha256,'b'.repeat(64));
 assert.match(await disk.save('2026-02-03','d','a'),/2 из 7/);
 assert.equal(disk.files.get(oldPath(disk)).sha256,'b'.repeat(64));
 const deletion=disk.calls.findIndex(c=>c.method==='DELETE');
 assert.ok(deletion>disk.calls.findIndex(c=>c.method==='PATCH'&&c.path===latestPath));
});

test('Disk migrates old unmarked model ZIPs without a duplicate upload',async()=>{
 const disk=diskFixture();
 await disk.save('2026-02-01','a');
 delete disk.files.get(latestPath).custom_properties;
 disk.calls.length=0;
 assert.match(await disk.save('2026-02-02','a','b'),/Без изменений/);
 assert.equal(disk.files.get(latestPath).custom_properties.content,'b'.repeat(64));
 assert.ok(!disk.calls.some(c=>c.method==='PUT'));
 delete disk.files.get(latestPath).custom_properties;
 assert.match(await disk.save('2026-02-02','c'),/2 из 7/);
 assert.match(oldPath(disk),/2026-02-01T12-00-00/);
});

test('Disk stops before overwrite on bad history and before cleanup on an invalid new ZIP',async()=>{
 for(const fault of ['copy size','copy sha','new size','new sha','public folder','untrusted operation']){
  const disk=diskFixture();
  await disk.save('2026-02-01','a');
  disk.calls.length=0;
  disk.intercept=({file,path,method,url})=>{
   if(fault==='untrusted operation'&&method==='POST')return Response.json({href:'https://example.org/'},{status:202});
   if(!file||method!=='GET'||url.pathname.endsWith('/upload'))return;
   if(fault==='public folder'&&path===folder)return Response.json({...file,public_url:'test'});
   if((fault.startsWith('copy')&&path.startsWith(folder+'/'))||(fault.startsWith('new')&&path===latestPath&&file.sha256.startsWith('b')))
    return Response.json({...file,...(fault.endsWith('size')?{size:99}:{sha256:'c'.repeat(64)})});
  };
  await assert.rejects(disk.save('2026-06-01','b'),/Яндекс/);
  assert.equal(disk.files.get(latestPath).sha256,(fault.startsWith('new')?'b':'a').repeat(64));
  assert.ok(!disk.calls.some(c=>c.method==='DELETE'||c.url.hostname==='example.org'));
 }
});

test('Disk skips public, foreign, renamed or replaced files across history pages',async()=>{
 const disk=diskFixture();
 for(let i=1;i<=5;i++)await disk.save('2026-02-0'+i,String(i));
 const history=[...disk.files.values()].filter(f=>f.type==='file'&&f.path!=='disk:'+latestPath);
 assert.equal(history.length,4);
 history[0].public_key='public';
 history[1].resource_id='foreign';
 history[2].sha256='f'.repeat(64);
 delete history[3].custom_properties;
 const other=folder+'/other.zip';
 disk.files.set(other,{...history[2],name:'other.zip',path:'disk:'+other,sha256:history[2].custom_properties.zipSha});
 disk.calls.length=0;
 await disk.save('2026-06-01','a');
 assert.equal(disk.calls.filter(c=>c.method==='DELETE').length,1);
 for(const file of history)assert.ok(disk.files.has(file.path.slice(5)));
 assert.ok(disk.files.has(other));
});

test('Disk rechecks deletion candidates and reports incomplete cleanup separately',async()=>{
 for(const fault of ['replaced','denied']){
  const disk=diskFixture();
  await disk.save('2026-02-01','a');
  await disk.save('2026-02-02','b');
  const path=oldPath(disk);
  disk.intercept=event=>{
   if(event.path!==path)return;
   if(fault==='replaced')return Response.json({...event.file,resource_id:'replaced'});
   if(event.method==='DELETE')return ok(403);
  };
  assert.match(await disk.save('2026-06-01','c'),/не удалось/);
  assert.ok(disk.files.has(path));
  assert.equal(disk.files.get(latestPath).sha256,'c'.repeat(64));
  if(fault==='replaced')assert.ok(!disk.calls.some(c=>c.method==='DELETE'));
 }
});

test('Disk defers cleanup if the verified copy is missing from the directory listing',async()=>{
 const disk=diskFixture();
 await disk.save('2026-02-01','a');
 await disk.save('2026-02-02','b');
 disk.intercept=({path,file,params})=>{
  if(path===folder&&params.has('offset')&&disk.files.get(latestPath).sha256.startsWith('c'))
   return Response.json({...file,_embedded:{items:[disk.files.get(oldPath(disk))],offset:0,total:1}});
 };
 assert.match(await disk.save('2026-06-01','c'),/не удалось/);
 assert.ok(!disk.calls.some(c=>c.method==='DELETE'));
});

test('Disk retries after failed history PATCH without claiming the orphan and reuses a verified suffix',async()=>{
 const disk=diskFixture();
 await disk.save('2026-03-01','a');
 disk.intercept=e=>e.method==='PATCH'?ok(503):undefined;
 await assert.rejects(disk.save('2026-03-02','b'),/503/);
 const orphan=oldPath(disk),original=structuredClone(disk.files.get(orphan));
 assert.equal(disk.files.get(latestPath).sha256,'a'.repeat(64));
 disk.intercept=e=>e.url.pathname.endsWith('/move')?ok(503):undefined;
 await assert.rejects(disk.save('2026-03-02','b'),/503/);
 const alternate=orphan.replace(/\.zip$/,'-1.zip');
 assert.equal(disk.files.get(alternate).custom_properties.historySuffix,'-1');
 disk.intercept=undefined;
 disk.calls.length=0;
 assert.match(await disk.save('2026-03-02','b'),/2 из 7/);
 assert.ok(!disk.calls.some(c=>c.url.pathname.endsWith('/copy')));
 assert.deepEqual(disk.files.get(orphan),original);
 const renamed=alternate.replace('-1.zip','-2.zip');
 disk.files.set(renamed,{...disk.files.get(alternate),name:renamed.split('/').pop(),path:'disk:'+renamed});
 await disk.save('2026-06-02','c');
 assert.deepEqual(disk.files.get(orphan),original);
 assert.ok(disk.files.has(renamed));
 assert.ok(!disk.files.has(alternate));
});

for(const [mode,path] of [['full',fullPath],['new-skus',latestPath]]){
 test(mode+' rejects missing checksums, unknown metadata and unsafe zero-model transitions',async()=>{
  for(const info of [undefined,{...rotation,sha256:''},{...rotation,modelCount:undefined}]){
   let sent=false;
   await assert.rejects(uploadDiskBackup(zip,'fixture',{mode,rotation:info,fetcher:()=>{sent=true;}}),/контрольные суммы/);
   assert.equal(sent,false);
  }
  for(const fault of ['zero','unknown','missing sha','foreign','invalid count']){
   const disk=diskFixture(mode);
   await disk.save('2026-02-01','a','a',5);
   const file=disk.files.get(path);
   if(fault==='unknown')delete file.custom_properties;
   if(fault==='missing sha')delete file.sha256;
   if(fault==='foreign')file.custom_properties={foreign:'file'};
   if(fault==='invalid count')file.custom_properties.modelCount='-1';
   const before=structuredClone(file);
   disk.calls.length=0;
   await assert.rejects(disk.save('2026-02-02','b','b',['missing sha','foreign'].includes(fault)?2:0),/Яндекс/);
   assert.deepEqual(disk.files.get(path),before);
   assert.equal(disk.calls.length,1);
  }
  const empty=diskFixture(mode);
  await empty.save('2026-02-01','a','a',0);
  await empty.save('2026-02-02','b','b',0);
  assert.equal(empty.files.get(path).custom_properties.modelCount,'0');
 });

 test(mode+' retains the live ZIP on interrupted, missing, truncated or bit-flipped staging and retries with a fresh name',async()=>{
  for(const fault of ['disconnect','missing','truncated','bit flip','no sha','swapped','failed operation']){
   const disk=diskFixture(mode);
   await disk.save('2026-02-01','a');
   const original=structuredClone(disk.files.get(path));
   disk.calls.length=0;
   disk.intercept=event=>{
    if(fault==='disconnect'&&event.url.hostname==='uploader.disk.yandex.net')throw Error('offline');
    if(fault==='failed operation'){
     if(event.url.pathname.endsWith('/move'))return Response.json({href:'https://cloud-api.yandex.net/v1/disk/operations/move'},{status:202});
     if(event.url.pathname.endsWith('/operations/move'))return Response.json({status:'failed'});
    }
    if(fault==='swapped'&&event.path===path&&disk.calls.length>1)return Response.json({...event.file,resource_id:'different'});
    if(!event.path?.endsWith('.tmp')||!event.file)return;
    if(fault==='missing')return ok(404);
    if(fault==='truncated')event.file.size--;
    if(fault==='bit flip')event.file.sha256='a'+event.file.sha256.slice(1);
    if(fault==='no sha')delete event.file.sha256;
   };
   await assert.rejects(disk.save('2026-02-02','b'),/временный файл .*\.tmp/);
   assert.deepEqual(disk.files.get(path),original);
   assert.ok(!disk.calls.some(c=>c.method==='DELETE'));
   if(fault!=='failed operation')assert.ok(!disk.calls.some(c=>c.url.pathname.endsWith('/move')));
   disk.intercept=undefined;
   await disk.save('2026-02-02','b');
   const uploads=disk.calls.filter(c=>c.url.pathname.endsWith('/upload'));
   assert.equal(uploads.length,2);
   assert.notEqual(uploads[0].path,uploads[1].path);
   assert.equal(disk.files.get(path).sha256,'b'.repeat(64));
   if(mode==='new-skus')assert.equal(disk.files.get(oldPath(disk)).custom_properties.modelCount,'1');
  }
 });

 test(mode+' checks the final ZIP after moving and never cleans up after failed verification',async()=>{
  const disk=diskFixture(mode);
  await disk.save('2026-02-01','a');
  disk.calls.length=0;
  disk.intercept=e=>{
   if(e.path===path&&e.file?.sha256.startsWith('b'))return Response.json({...e.file,size:1});
  };
  await assert.rejects(disk.save('2026-06-02','b'),/SHA-256/);
  assert.ok(disk.calls.some(c=>c.url.pathname.endsWith('/move')));
  assert.ok(!disk.calls.some(c=>c.method==='DELETE'||c.method==='PATCH'&&c.path===path));
  if(mode==='new-skus')assert.equal(disk.files.get(oldPath(disk)).sha256,'a'.repeat(64));
 });
}

test('unchanged retry after a failed final tag leaves even expired history and unrecognized files untouched',async()=>{
 const disk=diskFixture();
 await disk.save('2026-02-01','a');
 disk.intercept=e=>e.path===latestPath&&e.method==='PATCH'?ok(503):undefined;
 await assert.rejects(disk.save('2026-06-02','b'),/503/);
 const saved=oldPath(disk),other=folder+'/other.zip';
 disk.files.set(other,{...disk.files.get(saved),name:'other.zip',path:'disk:'+other});
 const before=structuredClone(disk.files);
 disk.intercept=undefined;
 disk.calls.length=0;
 assert.match(await disk.save('2026-06-03','b'),/Без изменений/);
 assert.ok(!disk.calls.some(c=>c.method==='DELETE'||c.url.pathname.endsWith('/move')));
 assert.deepEqual(disk.files.get(saved),before.get(saved));
 assert.deepEqual(disk.files.get(other),before.get(other));
 await disk.save('2026-06-04','c');
 assert.equal(disk.files.has(saved),false);
 assert.deepEqual(disk.files.get(other),before.get(other));
});

for(const [mode,path] of [['full',fullPath],['new-skus',latestPath]]){
 test(mode+' protects A against substitution of staged B before or during move, failed PATCH and cancellation',async()=>{
  for(const fault of ['second read','move','patch','abort']){
   const disk=diskFixture(mode),controller=new AbortController();
   await disk.save('2026-02-01','a');
   disk.calls.length=0;
   disk.signal=controller.signal;
   let reads=0;
   disk.intercept=e=>{
    if(e.path?.endsWith('.tmp')&&e.file&&++reads===2&&fault==='second read')e.file.sha256='c'.repeat(64);
    if(fault==='move'&&e.url.pathname.endsWith('/move'))disk.files.get(e.params.get('from')).sha256='c'.repeat(64);
    if(e.path===path&&e.method==='PATCH'){
     if(fault==='patch')return ok(503);
     if(fault==='abort')controller.abort();
    }
   };
   await assert.rejects(disk.save('2026-06-02','b'),error=>{
    assert.ok(error.message.includes(disk.calls.find(e=>e.url.pathname.endsWith('/copy')).path.slice(1)));
    if(fault==='abort')assert.equal(error.name,'AbortError');
    if(fault==='patch')assert.match(error.message,/503/);
    return true;
   });
   assert.equal(reads,2);
   assert.equal(disk.calls.some(e=>e.url.pathname.endsWith('/move')),fault!=='second read');
   assert.ok(!disk.calls.some(e=>e.method==='DELETE'));
   const reserve=disk.calls.find(e=>e.url.pathname.endsWith('/copy')).path;
   assert.equal(disk.files.get(reserve).sha256,'a'.repeat(64));
   assert.equal(disk.files.get(path).sha256,({'second read':'a',move:'c',patch:'b',abort:'b'})[fault].repeat(64));
  }
 });
}

test('full stops on quota error, unverified reserve or changed reserve without deleting any files',async()=>{
 for(const fault of ['quota','size','missing','public','id','md5','latest']){
  const disk=diskFixture('full');
  await disk.save('2026-02-01','a');
  disk.calls.length=0;
  let reads=0,tagged=false;
  disk.intercept=e=>{
   if(fault==='quota'&&e.url.pathname.endsWith('/copy'))return ok(507);
   if(e.path?.includes(' — до замены ')&&e.method==='GET'){
    reads++;
    if(fault==='size')return Response.json({...e.file,size:1});
    if(reads===2&&fault==='missing')return ok(404);
    if(reads===3){
     if(fault==='public')return Response.json({...e.file,public_key:'public'});
     if(fault==='id')return Response.json({...e.file,resource_id:'other'});
     if(fault==='md5')return Response.json({...e.file,md5:'f'.repeat(32)});
    }
   }
   if(e.path===fullPath&&e.method==='PATCH')tagged=true;
   if(fault==='latest'&&tagged&&reads===3&&e.path===fullPath)return Response.json({...e.file,sha256:'c'.repeat(64)});
  };
  await assert.rejects(disk.save('2026-02-02','b'),fault==='quota'?/Недостаточно места.*workshop-.*\.tmp/:/до замены .*\.zip/);
  if(fault==='quota'||fault==='size'||fault==='missing'){
   assert.equal(disk.files.get(fullPath).sha256,'a'.repeat(64));
   assert.ok(!disk.calls.some(e=>e.url.pathname.endsWith('/move')));
  }else{
   const reserve=disk.calls.find(e=>e.url.pathname.endsWith('/copy')).path;
   assert.equal(disk.files.get(reserve).sha256,'a'.repeat(64));
  }
  assert.ok(!disk.calls.some(e=>e.method==='DELETE'));
 }
});

test('full reports a cleanup warning with the exact recovery name after a verified save',async()=>{
 const disk=diskFixture('full');
 await disk.save('2026-02-01','a');
 disk.intercept=e=>e.method==='DELETE'?ok(403):undefined;
 const warning=await disk.save('2026-02-02','b');
 const reserve=disk.calls.find(e=>e.url.pathname.endsWith('/copy')).path;
 assert.match(warning,/корзину не подтверждён/);
 assert.ok(warning.includes(reserve.slice(1)));
 assert.equal(disk.files.get(fullPath).custom_properties.zipSha,'b'.repeat(64));
 assert.equal(disk.files.get(reserve).sha256,'a'.repeat(64));
});
