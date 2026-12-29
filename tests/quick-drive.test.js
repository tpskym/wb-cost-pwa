import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uploadQuickTransfer,downloadQuickTransfer} from '../google-drive-backup.js';

const item={id:'transfer1',name:'Мастерская — быстрый перенос.zip',mimeType:'application/zip',
 appProperties:{workshopTransfer:'selected-costs-v1'},shared:false,ownedByMe:true,trashed:false,size:'3'};
const blob=new Blob(['abc']);
const session='https://www.googleapis.com/upload/test-session';

test('quick transfer creates, replaces one private ZIP and reads only the latest data without backup rotation',async()=>{
 const calls=[],progress=[];
 let saved,bytes;
 const fetcher=async(url,{method='GET',body,cache,headers})=>{
  const {pathname,searchParams}=new URL(url);
  calls.push(method);
  if(method==='GET'){
   assert.equal(cache,'no-store');
   if(searchParams.get('alt')==='media'){
    assert.equal(pathname,'/drive/v3/files/'+item.id);
    return new Response(bytes);
   }
   assert.equal(pathname,'/drive/v3/files');
   const q=searchParams.get('q');
   assert.match(q,/workshopTransfer/);
   assert.doesNotMatch(q,/workshopBackup/);
   assert.ok(q.includes(item.name));
   assert.equal(searchParams.get('orderBy'),'modifiedTime desc');
   return Response.json({files:saved?[saved]:[]});
  }
  if(method==='PUT'){
   assert.equal(url,session);
   assert.equal(headers['Content-Range'],'bytes 0-2/3');
   bytes=await body.text();
   saved=item;
   return Response.json(item);
  }
  assert.equal(method,saved?'PATCH':'POST');
  assert.equal(pathname,'/upload/drive/v3/files'+(saved?'/'+saved.id:''));
  assert.equal(searchParams.get('uploadType'),'resumable');
  const {name,mimeType,appProperties}=item;
  assert.deepEqual(JSON.parse(body),{name,mimeType,appProperties});
  return new Response(null,{headers:{Location:session}});
 };
 const options={fetcher,onProgress:(done,total)=>progress.push([done,total])};
 await uploadQuickTransfer(blob,'demo',options);
 assert.deepEqual(progress,[[0,3],[3,3]]);
 assert.equal((await uploadQuickTransfer(new Blob(['xyz']),'demo',options)).id,item.id);
 assert.equal(await (await downloadQuickTransfer('demo',options)).text(),'xyz');
 assert.deepEqual(calls,['GET','POST','PUT','GET','PATCH','PUT','GET','GET']);
});
test('quick transfer rejects a backup, shared file, wrong owner and incomplete lookup before writing or downloading',async()=>{
 for(const patch of [{appProperties:{workshopBackup:'full-v1'}},
  {appProperties:{...item.appProperties,workshopBackup:'new-skus-v1'}},{shared:true},{ownedByMe:false},
  {trashed:true},{name:'other.zip'},{mimeType:'text/plain'},{id:'../bad'}]){
  let count=0;
  const fetcher=async()=>{count++;return Response.json({files:[{...item,...patch}]});};
  await assert.rejects(uploadQuickTransfer(blob,'demo',{fetcher}),/личный ZIP/);
  await assert.rejects(downloadQuickTransfer('demo',{fetcher}),/личный ZIP/);
  assert.equal(count,2);
 }
 for(const fields of [{nextPageToken:'next'},{incompleteSearch:true}])
  await assert.rejects(uploadQuickTransfer(blob,'demo',{fetcher:async()=>Response.json({files:[],...fields})}),/не завершил/);
});
test('quick transfer handles missing, interrupted and truncated transfers without claiming success',async()=>{
 const reply=async()=>Response.json({files:[item]});
 await assert.rejects(downloadQuickTransfer('demo',{fetcher:async()=>Response.json({files:[]})}),/не найден/);
 await assert.rejects(downloadQuickTransfer('demo',{fetcher:async url=>url.includes('alt=media')?new Response('a'):reply()}),/не полностью/);
 await assert.rejects(uploadQuickTransfer(blob,'demo',{signal:AbortSignal.abort(),fetcher:assert.fail}),{name:'AbortError'});
 const progress=[];
 await assert.rejects(uploadQuickTransfer(blob,'demo',{onProgress:n=>progress.push(n),fetcher:async(url,{method})=>{
  if(method==='PATCH')return new Response(null,{headers:{Location:session}});
  if(method==='PUT')return Response.json({...item,size:'2'});
  return reply();
 }}),/не подтвердил/);
 assert.deepEqual(progress,[0]);
});
