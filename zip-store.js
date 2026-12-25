import {waitForBackupTask,backupCheckpoint} from './backup-cancel.js?v=0.2.392';

// Single-disk STORE archives with UTF-8 names. Keep small archives byte-compatible.
const MAX=0xffffffff,COUNT=0xffff,CHUNK=4*1024*1024;
const table=Uint32Array.from({length:256},(_,n)=>{
 for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
 return n;
});
export function crc32(bytes,previous=0){
 let crc=previous^MAX;
 for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^table[(crc^bytes[i])&255];
 return (crc^MAX)>>>0;
}
async function read(blob,start,length,signal){
 signal?.throwIfAborted();
 const bytes=await waitForBackupTask(blob.slice(start,start+length).arrayBuffer(),signal);
 if(bytes.byteLength!==length)throw Error('Неполный ZIP-архив');
 return new DataView(bytes);
}
async function checksum(blob,signal,progress){
 let crc=0;
 for(let pos=0;pos<blob.size;pos+=CHUNK){
  const n=Math.min(CHUNK,blob.size-pos);
  const bytes=await read(blob,pos,n,signal);
  crc=crc32(new Uint8Array(bytes.buffer),crc);
  progress(pos+n);
  signal?.throwIfAborted();
 }
 return crc;
}
function block(size){return new DataView(new ArrayBuffer(size));}
function u16(v,p,n){v.setUint16(p,n,true);}
function u32(v,p,n){v.setUint32(p,n,true);}
function u64(v,p,n){v.setBigUint64(p,BigInt(n),true);}
function extra(v,p,fields){
 if(!fields.length)return;
 u16(v,p,1);u16(v,p+2,8*fields.length);
 fields.forEach((value,i)=>u64(v,p+4+i*8,value));
}
function ending(count,size,start){
 const parts=[];
 if(count>=COUNT||start+size>=MAX){
  const end=block(56),locator=block(20);
  u32(end,0,0x06064b50);u64(end,4,44);u16(end,12,45);u16(end,14,45);
  u64(end,24,count);u64(end,32,count);u64(end,40,size);u64(end,48,start);
  u32(locator,0,0x07064b50);u64(locator,8,start+size);u32(locator,16,1);
  parts.push(end,locator);
 }
 const v=block(22);
 u32(v,0,0x06054b50);u16(v,8,Math.min(count,COUNT));u16(v,10,Math.min(count,COUNT));
 u32(v,12,Math.min(size,MAX));u32(v,16,Math.min(start,MAX));
 return [...parts,v];
}
export async function makeZip(entries,{onProgress=()=>{},signal}={}){
 const encoder=new TextEncoder(),parts=[],central=[];
 let offset=0,centralSize=0,completed=0;
 const total=entries.reduce((sum,e)=>sum+e.blob.size,0);
 onProgress(0,total);
 for(const {name,blob} of entries){
  if(!(central.length%64))await backupCheckpoint(signal);
  const bytes=encoder.encode(name),n=bytes.length,len=blob.size;
  if(n>COUNT)throw Error('Слишком длинное имя файла для ZIP');
  const crc=await checksum(blob,signal,done=>onProgress(completed+done,total));
  const large=len>=MAX,far=offset>=MAX,version=large||far?45:20;
  const sizes=large?[len,len]:[],fields=far?[...sizes,offset]:sizes;
  const localExtra=large?20:0,dirExtra=fields.length?4+fields.length*8:0;
  const l=block(30+n+localExtra),d=block(46+n+dirExtra);
  u32(l,0,0x04034b50);u16(l,4,version);u16(l,6,0x800);u16(l,12,33);u32(l,14,crc);
  u32(l,18,Math.min(len,MAX));u32(l,22,Math.min(len,MAX));u16(l,26,n);u16(l,28,localExtra);
  new Uint8Array(l.buffer,30).set(bytes);extra(l,30+n,sizes);
  u32(d,0,0x02014b50);u16(d,4,version);u16(d,6,version);u16(d,8,0x800);u16(d,14,33);u32(d,16,crc);
  u32(d,20,Math.min(len,MAX));u32(d,24,Math.min(len,MAX));u16(d,28,n);u16(d,30,dirExtra);
  u32(d,42,Math.min(offset,MAX));new Uint8Array(d.buffer,46).set(bytes);extra(d,46+n,fields);
  // Reference the existing Blob. Never retain all file data in JS buffers.
  parts.push(l,blob);central.push(d);
  offset+=l.byteLength+len;centralSize+=d.byteLength;completed+=len;
 }
 signal?.throwIfAborted();
 return new Blob([...parts,...central,...ending(entries.length,centralSize,offset)],{type:'application/zip'});
}

const get16=(v,p)=>v.getUint16(p,true),get32=(v,p)=>v.getUint32(p,true);
function check(ok,message='Повреждён каталог ZIP'){if(!ok)throw Error(message);}
function get64(v,p){
 const n=Number(v.getBigUint64(p,true));
 check(Number.isSafeInteger(n));
 return n;
}
async function directory(blob,signal){
 check(blob.size>=22,'Неполный ZIP-архив');
 let end=blob.size-22;
 const v=await read(blob,end,22,signal);
 check(get32(v,0)===0x06054b50&&!get16(v,20)&&!get32(v,4),'Неподдерживаемый ZIP. Выберите полный архив, созданный приложением');
 let count=get16(v,10),size=get32(v,12),start=get32(v,16);
 check(get16(v,8)===count);
 // An old ZIP with exactly 65535 entries need not have ZIP64 records.
 if(start+size!==end){
  check(end>=76);
  end-=76;
  const z=await read(blob,end,76,signal);
  check(get32(z,56)===0x07064b50&&!get32(z,60)&&get64(z,64)===end&&get32(z,72)===1);
  check(get32(z,0)===0x06064b50&&get64(z,4)===44&&!get32(z,16)&&!get32(z,20));
  const n=get64(z,32),length=get64(z,40),pos=get64(z,48);
  check(n===get64(z,24)&&count===Math.min(n,COUNT)&&size===Math.min(length,MAX)&&start===Math.min(pos,MAX));
  count=n;size=length;start=pos;
 }
 check(start+size===end&&count<=Math.floor(size/46)&&count<=Math.floor(start/30));
 return {count,start,end};
}
function unpack(v,p,n,values){
 const wide=values.filter(x=>x===MAX).length;
 if(!wide)return values;
 check(n===4+8*wide&&get16(v,p)===1&&get16(v,p+2)===n-4);
 let next=p+4;
 return values.map(x=>{if(x!==MAX)return x;next+=8;return get64(v,next-8);});
}
export async function readZip(blob,{onProgress=()=>{},signal}={}){
 onProgress(0,blob.size);
 await backupCheckpoint(signal);
 const {count,start,end}=await directory(blob,signal);
 const decoder=new TextDecoder('utf-8',{fatal:true}),entries=new Map();
 let pos=start,expected=0,page,pageStart=-1;
 for(let i=0;i<count;i++){
  if(i&&i%64===0)await backupCheckpoint(signal);
  check(pos+46<=end);
  // A directory record contains at most three 16-bit variable lengths.
  if(!page||pageStart+page.byteLength<Math.min(end,pos+46+3*COUNT)){
   pageStart=pos;page=await read(blob,pos,Math.min(end-pos,1048576),signal);
  }
  const p=pos-pageStart,d=page;
  check(get32(d,p)===0x02014b50&&!get16(d,p+34));
  const crc=get32(d,p+16),n=get16(d,p+28),ext=get16(d,p+30),comment=get16(d,p+32);
  pos+=46+n+ext+comment;
  check(pos<=end&&get16(d,p+8)===0x800&&!get16(d,p+10),'Неподдерживаемый или повреждённый ZIP');
  const [length,packed,offset]=unpack(d,p+46+n,ext,[get32(d,p+24),get32(d,p+20),get32(d,p+42)]);
  check(length===packed&&offset===expected&&offset+30<=start,'Повреждён файл ZIP');
  const name=decoder.decode(new Uint8Array(d.buffer,p+46,n));
  check(name&&!name.startsWith('/')&&!name.includes('\\')&&!name.split('/').some(part=>part==='.'||part==='..')&&!entries.has(name),'Некорректное имя файла в архиве');
  const local=await read(blob,offset,30,signal);
  const localExtra=get16(local,28),dataStart=offset+30+n+localExtra;
  const message='Повреждён заголовок файла ZIP';
  check(get32(local,0)===0x04034b50&&get16(local,6)===0x800&&!get16(local,8)&&get32(local,14)===crc&&get16(local,26)===n&&length<=start-dataStart,message);
  const meta=await read(blob,offset+30,n+localExtra,signal);
  const sizes=unpack(meta,n,localExtra,[get32(local,22),get32(local,18)]);
  check(sizes.every(x=>x===length)&&decoder.decode(new Uint8Array(meta.buffer,0,n))===name,message);
  expected=dataStart+length;
  const file=blob.slice(dataStart,expected);
  check(await checksum(file,signal,done=>onProgress(dataStart+done,blob.size))===crc,'Файл в архиве повреждён: '+name);
  entries.set(name,file);
 }
 signal?.throwIfAborted();
 check(pos===end&&expected===start,'Повреждён ZIP-архив');
 onProgress(blob.size,blob.size);
 return entries;
}
