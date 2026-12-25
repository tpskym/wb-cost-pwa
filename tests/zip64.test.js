import test from 'node:test';
import assert from 'node:assert/strict';
import {makeZip,readZip} from '../attachments.js';

test('ZIP reads and writes bounded chunks and checks CRC across chunk boundaries',async()=>{
 const data=new Blob([new Uint8Array(4*1024*1024),'хвост']);
 data.arrayBuffer=()=>assert.fail('read entire attachment');
 const progress=[];
 const zip=await makeZip([{name:'модель',blob:data}],{onProgress:done=>progress.push(done)});
 assert.ok(progress.some(n=>n>0&&n<data.size));
 zip.arrayBuffer=()=>assert.fail('read entire ZIP');
 const file=(await readZip(zip)).get('модель');
 assert.equal(await file.slice(4*1024*1024).text(),'хвост');
 const pos=30+new TextEncoder().encode('модель').length+data.size-1;
 await assert.rejects(readZip(new Blob([zip.slice(0,pos),'!',zip.slice(pos+1)])),/повреждён/);
 const abort=new AbortController();
 await assert.rejects(readZip(zip,{signal:abort.signal,onProgress:n=>{if(n>0&&n<pos)abort.abort();}}),{name:'AbortError'});
});

test('ZIP64 handles more than 65535 entries and rejects damaged locator and directory',async()=>{
 const blob=new Blob([]);
 const zip=await makeZip(Array.from({length:65536},(_,i)=>({name:String(i),blob})));
 const bytes=await zip.arrayBuffer(),v=new DataView(bytes),end=bytes.byteLength-98;
 assert.equal(v.getUint32(end,true),0x06064b50);
 assert.equal(v.getBigUint64(end+32,true),65536n);
 const files=await readZip(new Blob([bytes]));
 assert.equal(files.size,65536);
 assert.equal(files.get('65535').size,0);
 for(const offset of [end+64,end+32,end+48]){
  const old=v.getBigUint64(offset,true);
  v.setBigUint64(offset,2n**60n,true);
  await assert.rejects(readZip(new Blob([bytes])),/каталог/);
  v.setBigUint64(offset,old,true);
 }
});
