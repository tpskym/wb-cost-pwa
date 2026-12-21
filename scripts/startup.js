// Inlined by the Pages build. Keep the loader independent of external CSS and modules.
const {version,path,size,sha,length}=RELEASE;
const status=document.getElementById('boot-status');
const retry=document.getElementById('boot-retry');
const base=new URL('./'+path+'/',document.baseURI);
const key=String(new URL('all.bin',base));
let cache;
try{cache=await caches.open('workshop-startup');}catch{}
const read=async url=>{
 try{return await (await cache?.match(url))?.arrayBuffer();}catch{return null;}
};
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
async function download(url,expected,timeout){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeout);
 try{
  const response=await fetch(url,{signal:controller.signal,cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==expected)throw Error('Incomplete file');
  return bytes;
 }finally{clearTimeout(timer);}
}
async function smallFiles(){
 const pack=new Uint8Array(length);
 let next=0,done=0,failed=false;
 status.textContent='Загружаем приложение по частям…';
 async function worker(){
  while(!failed&&next*size<length){
   const part=next++,start=part*size,expected=Math.min(size,length-start);
   const url=new URL(part+'.bin',base);
   const saved=await read(url);
   if(saved?.byteLength===expected)pack.set(new Uint8Array(saved),start);
   else for(let attempt=0;;attempt++){
    try{
     const bytes=await download(url,expected,6000);
     pack.set(bytes,start);
     await cache?.put(url,new Response(bytes)).catch(()=>{});
     break;
    }catch(error){if(attempt===2){failed=true;throw error;}}
   }
   if(!failed)status.textContent='Загружаем приложение · '+Math.floor((done+=expected)*100/length)+' %';
  }
 }
 await Promise.all(Array.from({length:6},worker));
 return pack;
}
async function load(){
 const stored=await read(key);
 if(stored&&await digest(stored)===sha)return stored;
 const bytes=await download(key,length,4000).then(async data=>{
  if(await digest(data)!==sha)throw Error('Invalid download');
  return data;
 }).catch(smallFiles);
 if(await digest(bytes)!==sha){
  if(cache)await Promise.all((await cache.keys()).filter(r=>r.url.startsWith(base.href)).map(r=>cache.delete(r)));
  throw Error('Invalid release');
 }
 await cache?.put(key,new Response(bytes)).catch(()=>{});
 return bytes;
}
try{
 const bytes=await load();
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
 const [css,js]=await new Response(stream).json();
 status.textContent='Открываем данные на этом компьютере…';
 const style=document.createElement('style');
 style.textContent=css;
 document.head.append(style);
 const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));
 try{await import(url);}finally{URL.revokeObjectURL(url);}
 document.getElementById('boot')?.remove();
 if(navigator.serviceWorker){
  const notify=()=>navigator.serviceWorker.controller?.postMessage(version);
  navigator.serviceWorker.addEventListener('controllerchange',notify,{once:true});
  notify();
 }

}catch(error){
 console.error('Workshop startup',error);
 status.textContent='Не удалось открыть «Мастерскую». Проверьте соединение и повторите загрузку. Не очищайте данные сайта.';
 retry.hidden=false;
}
