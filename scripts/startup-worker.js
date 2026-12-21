// Production shell. The page itself verifies and caches its executable package.
const root=self.registration.scope;
const index=new URL('index.html',root).href;
const cacheName='workshop-shell-'+VERSION;
const extras=['model-preview-runtime.js?v=0.2.392','ozon-workbook-runtime.js?v=0.2.455','pdfjs/pdf.min.mjs','pdfjs/pdf.worker.min.mjs','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png'].map(file=>new URL(file,root).href);
async function shell(){
 const res=await fetch(index,{cache:'no-cache',signal:AbortSignal.timeout(3500)});
 if(!res.ok)throw Error('HTTP '+res.status);
 // A stalled response can have valid headers but no body.
 const html=await res.text();
 if(!html.includes('id="app"')||!html.includes('</html>'))throw Error('Incomplete page');
 return new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}});
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const page=await shell();
 if(!(await page.clone().text()).includes(VERSION))throw Error('Publication in progress');
 await (await caches.open(cacheName)).put(index,page);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||!req.url.startsWith(root))return;
 if(req.mode==='navigate'&&[root,index].includes(u.origin+u.pathname)){
  event.respondWith(shell().catch(async()=>await (await caches.open(cacheName)).match(index)||Response.error()));
 }else if(extras.includes(req.url)){
  event.respondWith(caches.match(req).then(r=>r||fetch(req)));
 }
});
// Prefetch optional viewers only after startup, outside install and activate.
self.addEventListener('message',event=>{
 if(event.data!==VERSION)return;
 event.waitUntil((async()=>{
  const packs=await caches.open('workshop-startup');
  const current=new URL(PACK+'/all.bin',root).href;
  if(!await packs.match(current))return;
  const stale=(await packs.keys()).filter(r=>r.url.startsWith(root+'boot-')&&r.url!==current);
  await Promise.all(stale.map(r=>packs.delete(r)));
  const cache=await caches.open(cacheName);
  await Promise.allSettled(extras.map(async url=>{
   if(await cache.match(url))return;
   const previous=await caches.match(url);
   if(previous)return cache.put(url,previous);
   const res=await fetch(url,{signal:AbortSignal.timeout(20000)});
   if(res.ok)await cache.put(url,res);
  }));
  const old=(await caches.keys()).filter(k=>/^workshop-(v\d+|shell-0\.2\.\d+)$/.test(k)&&k!==cacheName);
  await Promise.all(old.map(k=>caches.delete(k)));
 })());
});
