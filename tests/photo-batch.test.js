import test from 'node:test';
import assert from 'node:assert/strict';
import {mapPhotos,snapshot,ozonBody,diskClient,galleryClient} from '../photo-batch.js';
import {marketRequest} from '../marketplace-api.js';
const file={name:'002-фото.png',webkitRelativePath:'Фото/ABC/002-фото.png',size:24};
const changes=[{number:2,file}];
const card={id:123,offer_id:'ABC',primary_image:['https://a'],images:['https://b','https://c'],color_image:['https://color'],images360:['https://360']};
const before=snapshot('ozon','ABC',[card]);
const pause=async()=>{};
test('exact folder and numbered photos only',()=>{
 assert.deepEqual(mapPhotos([file],[{sku:'ABC'}]),[{sku:'ABC',changes}]);
 assert.throws(()=>mapPhotos([file,file],[{sku:'ABC'}]));
 assert.throws(()=>mapPhotos([file],[{sku:'AB'}]));
 assert.throws(()=>mapPhotos([file],[{sku:'ABC'},{sku:'ABC'}]));
 assert.throws(()=>snapshot('ozon','ABC',[card,card]));
});
test('Ozon preserves cover, other photos, color and 360',async()=>{
 const body=ozonBody(before,changes,['https://new']);
 assert.deepEqual(body,{product_id:123,images:['https://a','https://new','https://c'],color_image:'https://color',images360:card.images360});
 assert.equal(before.images[1],'https://b');
 assert.deepEqual(snapshot('ozon','ABC',[{...card,images:before.images}]),before);
 await marketRequest('ozon','importPictures',{ozonClient:'123',ozonKey:'abc'},body,async(url,options)=>{
  assert.equal(url,'https://api-seller.ozon.ru/v1/product/pictures/import');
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
  if(url.includes('public_url'))return Response.json({public_url:'https://disk.yandex.ru/i/key'});
  return Response.json({});
 });
 assert.equal(await disk.publish('ABC',changes[0]),'https://disk.yandex.ru/i/key');
 assert.equal(requests[4][1].headers,undefined);
 assert.equal(requests[4][1].body,file);
 assert.match(requests[5][0].searchParams.get('path'),/^\/Мастерская\/Ozon\/ABC\/002-.*\.png$/);
 assert.equal(requests[5][0].pathname,'/v1/disk/resources/publish');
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
  sends.push(body);return {result:{pictures:[]}};
 }});
 await client.replace({market:'ozon',sku:'ABC',changes:[{number:3,file}],before});
 assert.deepEqual(sends,[{product_id:123,images:['https://a','https://extra','https://new','https://c'],images360:card.images360,color_image:'https://color'}]);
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
