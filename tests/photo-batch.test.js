import test from 'node:test';
import assert from 'node:assert/strict';
import {mapPhotos,snapshot,ozonBody,diskClient,galleryClient} from '../photo-batch.js';
import {marketRequest} from '../marketplace-api.js';
const file={name:'002-фото.png',webkitRelativePath:'Фото/ABC/002-фото.png',size:24};
const changes=[{number:2,file}];
const card={id:123,offer_id:'ABC',primary_image:['https://a'],images:['https://b','https://c'],color_image:['https://color'],images360:[]};
const before=snapshot('ozon','ABC',[card]);
const pause=async()=>{};
test('exact folder and numbered photos only',()=>{
 assert.deepEqual(mapPhotos([file],[{sku:'ABC'}]),[{sku:'ABC',changes}]);
 assert.throws(()=>mapPhotos([file,file],[{sku:'ABC'}]));
 assert.throws(()=>mapPhotos([file],[{sku:'AB'}]));
 assert.throws(()=>mapPhotos([file],[{sku:'ABC'},{sku:'ABC'}]));
 assert.throws(()=>snapshot('ozon','ABC',[card,card]));
});
test('Ozon v2 preserves first photo, other photos and color',async()=>{
 const body=ozonBody(before,changes,['https://new']);
 assert.deepEqual(body,{items:[{offer_id:'ABC',primary_image:'https://a',images:['https://new','https://c'],color_image:'https://color'}]});
 assert.equal(before.images[1],'https://b');
 assert.deepEqual(snapshot('ozon','ABC',[{...card,images:before.images}]),before);
 await marketRequest('ozon','importPictures',{ozonClient:'123',ozonKey:'abc'},body,async(url,options)=>{
  assert.equal(url,'https://api-seller.ozon.ru/v2/product/pictures/import');
  assert.deepEqual(JSON.parse(options.body),body);return Response.json({});
 });
});
test('Ozon rechecks order after publishing and stops on a concurrent change',async()=>{
 let calls=0;
 const client=galleryClient({},{publish:async()=> 'https://new'},{pause,request:async(m,op)=>{
  assert.equal(op,'info');return {items:[++calls===1?card:{...card,images:['https://other']}]};
 }});
 await assert.rejects(client.replace({market:'ozon',sku:'ABC',changes,before}),/изменилась/);
 assert.equal(calls,2);
});
test('WB uploads one specific position without Disk or full gallery save',async()=>{
 const cards=[{vendorCode:'ABC',nmID:6,photos:[{big:'https://a'},{big:'https://b'}]}];
 const sent=[];
 const client=galleryClient({},null,{pause,request:async()=>({cards}),upload:async(...args)=>sent.push(args.slice(1))});
 await client.replace({market:'wb',sku:'ABC',changes,before:snapshot('wb','ABC',cards)});
 assert.deepEqual(sent,[[6,2,file]]);
});
test('disk publishes a single file, never forwards token on binary upload',async()=>{
 const requests=[];
 const disk=diskClient('test',async(url,options)=>{
  requests.push([new URL(url),options]);
  if(url.includes('/resources/upload'))return Response.json({href:'https://uploader.disk.yandex.net/file'});
  if(url.includes('/resources/download'))return Response.json({href:'https://downloader.disk.yandex.ru/disk/file?sig=test'});
  return Response.json({});
 });
 assert.equal(await disk.publish('ABC',changes[0]),'https://downloader.disk.yandex.ru/disk/file?sig=test');
 assert.equal(requests[4][1].headers,undefined);
 assert.equal(requests[4][1].body,file);
 assert.match(requests[5][0].searchParams.get('path'),/^\/Мастерская\/Ozon\/ABC\/002-.*\.png$/);
 assert.equal(requests[5][0].pathname,'/v1/disk/resources/download');
 assert.equal(requests[5][1].method,'GET');
 assert.equal(requests.length,6);
});
import {JSDOM} from 'jsdom';
import {attachPhotos} from '../photo-batch-ui.js';
test('photo dialog separates SKU files from group selection, disables submission until preview',()=>{
 const {window}=new JSDOM('<main></main>');
 const doc=window.document;
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 attachPhotos(doc.querySelector('main'),()=>[{sku:'ABC',productGroup:'group'}],()=>({}));
 doc.querySelector('button').click();
 const scope=doc.querySelector('#pb-product');
 assert.equal(scope.options.length,3);
 assert.equal(doc.querySelector('#pb-files').hidden,true);
 scope.value='0';scope.dispatchEvent(new window.Event('change',{bubbles:true}));
 assert.equal(doc.querySelector('#pb-dir').hidden,true);
 assert.equal(doc.querySelector('#pb-files').hidden,false);
 assert.equal(doc.querySelector('#pb-send').disabled,true);
 assert.equal(doc.querySelector('#pb-approval').hidden,true);
});
test('extra live photos and videos stay separate from the replacement',async()=>{
 const live={...card,images:['https://extra','https://b','https://c'],videos:['https://v.mp4']};
 const before=snapshot('ozon','ABC',[live]);
 const sends=[];
 const client=galleryClient({},{publish:async()=> 'https://new'},{pause,request:async(m,op,k,body)=>{
  if(op==='info')return {items:[live]};
  if(op==='status')return {result:{items:[{offer_id:'ABC',status:'imported'}]}};
  sends.push(body);return {result:{task_id:23}};
 }});
 await client.replace({market:'ozon',sku:'ABC',changes:[{number:3,file}],before});
 assert.deepEqual(sends,[{items:[{offer_id:'ABC',primary_image:'https://a',images:['https://extra','https://new','https://c'],color_image:'https://color'}]}]);
 assert.throws(()=>snapshot('ozon','ABC',[{...live,images:['https://v.mp4']}]));
 assert.deepEqual(snapshot('wb','ABC',[{nmID:6,vendorCode:'ABC',video:'https://wb.mp4',photos:[{big:'https://photo'}]}]).images,['https://photo']);
});
test('Disk token is entered only in API settings and connection can be forgotten',async t=>{
 const {window}=new JSDOM('<main></main><section><div class="api-key-transfer"></div></section>',{url:'https://example.com'});
 const doc=window.document;
 const {mountDiskAccess}=await import('../photo-batch-ui.js');
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.onclose();};
 attachPhotos(doc.querySelector('main'),()=>[],()=>({}),()=>mountDiskAccess(doc.querySelector('section')));
 doc.querySelector('button').click();
 assert.equal(doc.querySelector('dialog #pb-token'),null);
 doc.querySelector('#pb-settings').click();
 const input=doc.querySelector('section #pb-token');
 assert.equal(doc.activeElement,input);
 assert.equal(input.type,'password');
 const original=globalThis.fetch;
 t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async(url,options)=>{
  assert.equal(options.headers.Authorization,'OAuth demo');
  return Response.json({user:{display_name:'Test'}});
 };
 input.value='demo';
 await doc.querySelector('#pb-connect').onclick();
 assert.equal(input.value,'');
 assert.match(doc.querySelector('#pb-account').textContent,/Подключено/);
 doc.querySelector('#pb-clear').click();
 assert.match(doc.querySelector('#pb-account').textContent,/не подключён/);
});
test('visible picker opens folder or files, reports selection and resets it',()=>{
 const {window}=new JSDOM('<main></main>');
 const doc=window.document,$=id=>doc.querySelector('#pb-'+id);
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 attachPhotos(doc.querySelector('main'),()=>[{sku:'ABC',productGroup:'test'}],()=>({}));
 doc.querySelector('button').click();
 const clicks=[];
 for(const id of ['dir','files'])$(id).onclick=e=>{e.preventDefault();clicks.push(id);};
 assert.equal($('caption').textContent,'Выбрать папку');
 $('pick').click();
 $('wb').click();
 assert.ok($('check').disabled);
 const sample=[{name:'005.png',webkitRelativePath:'R11/ABC/005.png'}];
 Object.defineProperty($('dir'),'files',{value:sample});
 $('dir').dispatchEvent(new window.Event('change',{bubbles:true}));
 assert.match($('selection').textContent,/R11 · файлов: 1/);
 assert.equal($('check').disabled,false);
 $('product').value='0';$('product').dispatchEvent(new window.Event('change',{bubbles:true}));
 assert.equal($('caption').textContent,'Выбрать фотографии');
 assert.equal($('check').disabled,true);
 $('pick').click();
 assert.deepEqual(clicks,['dir','files']);
});
test('gallery preview reads Ozon without Disk, even when WB fails, and blocks writes',async t=>{
 const {window}=new JSDOM('<main></main>');
 const doc=window.document,$=id=>doc.querySelector('#pb-'+id);
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 const oldFetch=globalThis.fetch,calls=[];
 t.after(()=>globalThis.fetch=oldFetch);
 globalThis.fetch=async url=>{
  calls.push(url);
  if(url.includes('wildberries'))throw Error('offline');
  return Response.json({items:[card]});
 };
 attachPhotos(doc.querySelector('main'),()=>[{sku:'ABC'}],()=>({wbToken:'wb',ozonClient:'123',ozonKey:'oz'}));
 doc.querySelector('button').click();
 $('wb').click();$('oz').click();
 $('product').value='0';$('product').dispatchEvent(new window.Event('change',{bubbles:true}));
 Object.defineProperty($('files'),'files',{value:[new File(['test'],'002.png')]});
 $('files').dispatchEvent(new window.Event('change',{bubbles:true}));
 await $('check').onclick();
 assert.equal(calls.length,2);
 assert.equal(calls.some(url=>url.includes('yandex')),false);
 assert.match($('preview').textContent,/OZON · ABC/);
 assert.match($('message').textContent,/1 из 2/);
 assert.equal($('approval').hidden,true);
});

test('Disk rejects download links outside Yandex Disk',async()=>{
 const disk=diskClient('test',async url=>Response.json({href:url.includes('/resources/upload')?'https://uploader.disk.yandex.net/file':'https://disk.yandex.ru.example.org/fake'}));
 await assert.rejects(disk.publish('ABC',changes[0]),/Неизвестный адрес скачивания/);
});

test('Ozon v2 stops before replacing a 360 gallery and reports failed import',async()=>{
 assert.throws(()=>ozonBody({...before,images360:['https://360']},changes,['https://new']),/360/);
 const client=galleryClient({},{publish:async()=> 'https://new'},{pause,request:async(m,op)=>{
  if(op==='info')return {items:[card]};
  if(op==='importPictures')return {task_id:123};
  return {result:{items:[{offer_id:'ABC',status:'failed',errors:[{code:'bad_image'}]}]}};
 }});
 await assert.rejects(client.replace({market:'ozon',sku:'ABC',changes,before}),/bad_image/);
});
test('initial WB upload checks positions and empty gallery again before upload',async()=>{
 const cards=[{vendorCode:'ABC',nmID:6,photos:[]}],sent=[];
 const client=galleryClient({},null,{pause,request:async()=>({cards}),upload:async(...args)=>sent.push(args.slice(1))});
 const row={initial:true,market:'wb',sku:'ABC',changes:[{number:1,file},...changes],before:snapshot('wb','ABC',cards)};
 await assert.rejects(client.replace({...row,changes}),/001/);
 await assert.rejects(client.replace({...row,market:'ozon'}),/артикул и галерею Ozon/);
 await assert.rejects(client.replace({...row,initial:false}),/Позиция/);
 await client.replace(row);
 cards[0].photos=[{big:'https://existing'}];
 await assert.rejects(client.replace(row),/изменилась/);
 assert.deepEqual(sent,[[6,1,file],[6,2,file]]);
});
test('WB omitted photos require exact confirmation with withPhoto 2',async()=>{
 const item={nmID:6,vendorCode:'ABC'},row={market:'wb',sku:'ABC'};
 let empty=[item];
 const client=galleryClient({},null,{pause,request:async(m,op,k,b)=>({cards:b.settings.filter.withPhoto===2?empty:[item]})});
 assert.deepEqual(await client.read(row),{id:6,images:[]});
 empty=[];
 await assert.rejects(client.read(row),/не подтвердил/);
 empty=[{...item,nmID:9}];
 await assert.rejects(client.read(row),/не подтвердил/);
});
test('Disk gives MP4 uploads three minutes and photos one minute',async t=>{
 const delays=[];
 t.mock.method(AbortSignal,'timeout',ms=>{delays.push(ms);return new AbortController().signal});
 const disk=diskClient('test',async url=>{
  if(url.includes('/resources/upload'))return Response.json({href:'https://uploader.disk.yandex.net/file'});
  if(url.includes('/resources/download'))return Response.json({href:'https://disk.yandex.ru/file'});
  return new Response('');
 });
 for(const type of ['video/mp4','image/jpeg'])await disk.publish('demo',{number:1,file:new File(['example'],type==='video/mp4'?'demo.mp4':'demo.jpg',{type})});
 assert.deepEqual(delays.filter(n=>n>30000),[180000,60000]);
});
test('Ozon removes original slots while replacing others and keeps the color',()=>{
 const ten={...before,images:Array.from({length:10},(_,i)=>'https://old/'+i)};
 const next=Array.from({length:8},(_,i)=>'https://new/'+i);
 const plan=next.map((_,i)=>({number:i+1}));
 assert.deepEqual(ozonBody(ten,plan,next,[9,10]).items[0],{offer_id:'ABC',primary_image:next[0],images:next.slice(1),color_image:'https://color'});
 assert.deepEqual(ozonBody(before,changes,['https://new'],[1]).items[0],{offer_id:'ABC',primary_image:'https://new',images:['https://c'],color_image:'https://color'});
 for(const remove of [[2],[1,1],[0],[4],[1.5]])assert.throws(()=>ozonBody(before,changes,['https://new'],remove));
 assert.throws(()=>ozonBody(before,[],[],[1,2,3]));
});
test('removal alone rechecks live order without disk and never deletes on WB',async()=>{
 const sent=[];
 const client=galleryClient({},null,{pause,request:async(m,op,k,body)=>{
  if(op==='info')return {items:[card]};
  if(op==='status')return {result:{items:[{offer_id:'ABC',status:'imported'}]}};
  sent.push(body);return {result:{task_id:23}};
 }});
 const row={before,sku:'ABC',market:'ozon',changes:[],remove:[2]};
 await client.replace(row);
 assert.deepEqual(sent[0].items[0],{offer_id:'ABC',primary_image:'https://a',images:['https://c'],color_image:'https://color'});
 await assert.rejects(client.replace({...row,market:'wb'}));
 await assert.rejects(client.replace({...row,before:{...before,images:[...before.images].reverse()}}));
 assert.equal(sent.length,1);
});
test('Ozon deletion preview requires a fresh approval after changes',async t=>{
 const {window}=new JSDOM('<main></main>');
 const doc=window.document,$=id=>doc.querySelector('#pb-'+id);
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 const oldFetch=globalThis.fetch;
 t.after(()=>globalThis.fetch=oldFetch);
 globalThis.fetch=async()=>Response.json({items:[card]});
 attachPhotos(doc.querySelector('main'),()=>[{sku:'ABC'}],()=>({ozonClient:'123',ozonKey:'oz'}));
 doc.querySelector('button').click();$('oz').click();
 $('product').value='0';$('product').dispatchEvent(new window.Event('change',{bubbles:true}));
 assert.equal($('check').disabled,false);
 await $('check').onclick();
 const boxes=doc.querySelectorAll('.pb-gallery input');
 boxes[0].click();$('agree').click();assert.equal($('send').disabled,false);
 assert.equal(doc.querySelector('[alt="Итог № 1"]').getAttribute('src'),'https://b');
 boxes[1].click();assert.equal($('agree').checked,false);
 boxes[2].click();$('agree').click();assert.equal($('send').disabled,true);
});
test('Ozon empty gallery imports only ordered photos, preserves color and stops on concurrent edits',async()=>{
 const empty={...card,primary_image:[],images:[]};
 const row={initial:true,market:'ozon',sku:'ABC',changes:Array.from({length:8},(_,i)=>({number:i+1,file})),before:snapshot('ozon','ABC',[empty])};
 let live=empty,mutate=false,sent=[];
 const client=galleryClient({},{publish:async(s,c)=>{if(mutate)live=card;return 'https://photo/'+c.number;}},{pause,request:async(m,op,k,body)=>{
  if(op==='info')return {items:[live]};
  if(op==='status')return {result:{items:[{offer_id:'ABC',status:'imported'}]}};
  assert.equal(op,'importPictures');sent.push(body);return {result:{task_id:10}};
 }});
 await client.replace(row);
 assert.deepEqual(sent,[{items:[{offer_id:'ABC',primary_image:'https://photo/1',images:row.changes.slice(1).map(c=>'https://photo/'+c.number),color_image:'https://color'}]}]);
 for(const invalid of [{changes:[]},{changes},{remove:[1]},{before},{changes:Array.from({length:51},(_,i)=>({number:i+1,file}))},{initial:false}])await assert.rejects(client.replace({...row,...invalid}));
 mutate=true;await assert.rejects(client.replace(row),/изменилась/);
 assert.equal(sent.length,1);
});
test('Disk trash is scoped, version checked, skips other files and always recoverable',async()=>{
 const path='/Мастерская/Ozon/ABC',name='001-12345678-abcd-4123-a456-123456789abc.png';
 const photo={path:'disk:'+path+'/'+name,name,type:'file',md5:'a'.repeat(32),size:500};
 let files=[photo,{type:'file',name:'other.jpg'},{type:'dir',name},{type:'file',name:name.replace('.png','.mp4')}],calls=0;
 const client=diskClient('fake',async(href,{method})=>{
  const q=new URL(href).searchParams;
  if(method==='GET'){
   assert.equal(q.get('path'),path);
   const offset=Number(q.get('offset'));
   return Response.json({type:'dir',path:'disk:'+path,_embedded:{items:files.slice(offset,offset+2),offset,total:files.length}});
  }
  assert.equal(method,'DELETE');assert.equal(q.get('path'),path+'/'+name);
  assert.equal(q.get('permanently'),'false');assert.equal(q.get('md5'),photo.md5);
  calls++;files.shift();return new Response(null,{status:204});
 });
 await assert.rejects(client.inventory('../ABC'));
 const plan=await client.inventory('ABC');
 assert.equal(plan.files.length,1);assert.equal(plan.other,3);
 files[0]={...photo,md5:'b'.repeat(32)};
 await assert.rejects(client.trashPhotos(plan),/изменилась/);
 files[0]={...photo,path:'disk:/elsewhere/'+name};
 await assert.rejects(client.trashPhotos(plan),/метаданные/);
 files[0]=photo;assert.equal(calls,0);
 assert.deepEqual(await client.trashPhotos(plan),{sku:'ABC',files:[],other:3});
 assert.equal(calls,1);
});

test('Ozon replacement sends exactly one main photo and seven additional images',()=>{
 const images=Array.from({length:8},(_,i)=>'https://example.org/'+i);
 const plan=images.map((_,i)=>({number:i+1}));
 const [result]=ozonBody({...before,images:images.map(x=>x+'old')},plan,images).items;
 assert.equal(result.primary_image,images[0]);
 assert.deepEqual(result.images,images.slice(1));
 assert.equal(result.color_image,before.color_image);
});
test('full gallery grows 8 to 9, preserving order and color and rejecting gaps',async()=>{
 const images=Array.from({length:8},(_,i)=>'https://old/'+i);
 const changes=Array.from({length:9},(_,i)=>({number:i+1,file}));
 const urls=changes.map(c=>'https://new/'+c.number);
 const old={...before,images};
 assert.deepEqual(ozonBody(old,changes,urls,[],true).items[0],{offer_id:'ABC',primary_image:urls[0],images:urls.slice(1),color_image:old.color_image});
 assert.throws(()=>ozonBody(old,changes,urls));
 assert.throws(()=>ozonBody(old,changes,urls,[2],true));
 const cards=[{vendorCode:'ABC',nmID:6,photos:images.map(big=>({big}))}];
 const sent=[];
 const client=galleryClient({},null,{pause,request:async()=>({cards}),upload:async(_,id,n)=>sent.push(n)});
 const row={market:'wb',sku:'ABC',expand:true,changes,before:snapshot('wb','ABC',cards)};
 const gap=changes.with(8,{number:10,file});
 assert.throws(()=>ozonBody(old,gap,urls,[],true));
 await assert.rejects(client.replace({...row,changes:gap}));
 await client.replace(row);
 assert.deepEqual(sent,[1,2,3,4,5,6,7,8,9]);
});
test('gallery verification compares content in order and separates unavailable files',async()=>{
 const {checkPhotoOrder}=await import('../gallery-update.js');
 const compare=async(a,b)=>{if(!a)throw Error('offline');return a===b;};
 assert.equal(await checkPhotoOrder(['a','b','c'],['a','b','c'],compare),'Совпало фото 3 из 3');
 assert.equal(await checkPhotoOrder(['a','b','c',null],['a','c','b','d'],compare),'Совпало фото 1 из 4 · отличаются № 2, 3 · недоступны № 4');
 await assert.rejects(checkPhotoOrder(['a'],[],compare));
});
test('visually similar previews are reported separately from strict matches',async()=>{
 const {checkPhotoOrder}=await import('../gallery-update.js');
 assert.equal(await checkPhotoOrder(['a','b'],['a','c'],async(a,b)=>a===b||'similar'),'Совпало фото 1 из 2 · похожи после уменьшения № 2');
});
