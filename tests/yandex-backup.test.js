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
