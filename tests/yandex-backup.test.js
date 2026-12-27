import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadDiskBackup,diskBackupName} from '../yandex-backup.js';

const zip=new Blob(['fixture'],{type:'application/zip'});
test('private Disk backup reuses a single file and sends credentials only to the API',async()=>{
 for(const exists of [false,true]){
  const calls=[];
  await uploadDiskBackup(zip,'fixture',{fetcher:async(url,init)=>{
   calls.push([new URL(url),init]);
   if(calls.length===1)return exists?Response.json({type:'file'}):new Response(null,{status:404});
   if(calls.length===2)return Response.json({href:'https://uploader.disk.yandex.net/test'});
   return new Response(null,{status:201});
  }});
  assert.equal(calls.length,3);
  for(const [url,init] of calls.slice(0,2)){
   assert.equal(url.origin,'https://cloud-api.yandex.net');
   assert.equal(url.searchParams.get('path'),'/'+diskBackupName);
   assert.equal(init.headers.Authorization,'OAuth fixture');
  }
  assert.equal(calls[1][0].searchParams.get('overwrite'),String(exists));
  const [,put]=calls[2];
  assert.equal(put.method,'PUT');assert.equal(put.body,zip);
  assert.equal(put.headers,undefined);assert.equal(put.credentials,'omit');assert.equal(put.redirect,'error');
 }
});
test('Disk rejects public files, foreign upload hosts and cancellation',async()=>{
 let count=0;
 await assert.rejects(uploadDiskBackup(zip,'fixture',{fetcher:async()=>{count++;return Response.json({type:'file',public_key:'public'});}}),/общедоступным/);
 assert.equal(count,1);
 await assert.rejects(uploadDiskBackup(zip,'fixture',{fetcher:async()=>++count===2?new Response(null,{status:404}):Response.json({href:'https://disk.yandex.net.example.org/'})}),/Неизвестный/);
 assert.equal(count,3);
 await assert.rejects(uploadDiskBackup(zip,'fixture',{signal:AbortSignal.abort(),fetcher:async()=>count++}),{name:'AbortError'});
 assert.equal(count,3);
});

test('model transfers reuse their own path and unsupported modes never write to Disk',async()=>{
 for(const mode of ['costs','unknown','',null]){
  let sent=false;
  await assert.rejects(uploadDiskBackup(zip,'fixture',{mode,fetcher:()=>{sent=true;}}),/недоступна/);
  assert.equal(sent,false);
 }
 for(const exists of [false,true]){
  const path='/Мастерская — новые артикулы и модели.zip';
  await uploadDiskBackup(zip,'fixture',{mode:'new-skus',fetcher:async(url,init)=>{
   if(init.method==='PUT')return new Response(null,{status:201});
   const target=new URL(url);
   assert.equal(target.searchParams.get('path'),path);
   if(target.pathname.endsWith('/upload')){
    assert.equal(target.searchParams.get('overwrite'),String(exists));
    return Response.json({href:'https://uploader.disk.yandex.net/test'});
   }
   return exists?Response.json({type:'file'}):new Response(null,{status:404});
  }});
 }
});

const latestPath='/Мастерская — новые артикулы и модели.zip';
const folder='/Мастерская — история артикулов и моделей';
const ok=status=>new Response(null,{status});
function diskFixture(){
 const files=new Map(),calls=[];
 let id=0,rotation;
 const meta=path=>({name:path.split('/').pop(),path:'disk:'+path,resource_id:'id-'+ ++id});
 const disk={files,calls,async save(day,hash,content=hash){
  rotation={now:day+'T12:00:00.000Z',sha256:hash.repeat(64),content:content.repeat(64)};
  return uploadDiskBackup(zip,'fixture',{mode:'new-skus',rotation,fetcher});
 }};
 async function fetcher(href,init){
  const url=new URL(href),params=url.searchParams,path=params.get('path'),method=init.method||'GET';
  const file=files.get(path);
  const event={method,path,url,params,file};
  calls.push(event);
  const override=disk.intercept?.(event);
  if(override)return override;
  if(url.hostname==='uploader.disk.yandex.net'){
   files.set(latestPath,{...meta(latestPath),type:'file',modified:rotation.now,sha256:rotation.sha256,
    md5:rotation.sha256.slice(0,32),size:init.body.size});
   return ok(201);
  }
  if(url.pathname.endsWith('/upload'))return Response.json({href:'https://uploader.disk.yandex.net/test'});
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
 disk.intercept=e=>e.url.pathname.endsWith('/upload')?ok(503):undefined;
 await assert.rejects(disk.save('2026-03-02','b'),/503/);
 const alternate=orphan.replace(/\.zip$/,'-1.zip');
 assert.equal(disk.files.get(alternate).custom_properties.historySuffix,'-1');
 disk.intercept=undefined;
 disk.calls.length=0;
 assert.match(await disk.save('2026-03-02','b'),/2 из 7/);
 assert.ok(!disk.calls.some(c=>c.method==='POST'));
 assert.deepEqual(disk.files.get(orphan),original);
 const renamed=alternate.replace('-1.zip','-2.zip');
 disk.files.set(renamed,{...disk.files.get(alternate),name:renamed.split('/').pop(),path:'disk:'+renamed});
 await disk.save('2026-06-02','c');
 assert.deepEqual(disk.files.get(orphan),original);
 assert.ok(disk.files.has(renamed));
 assert.ok(!disk.files.has(alternate));
});
