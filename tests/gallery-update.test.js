import test from 'node:test';
import assert from 'node:assert/strict';
import {sameSlide,updateFields,updateGalleryBatch} from '../gallery-update.js';
const p={market:'wb',id:1,category:2,sku:'demo',model:3,title:'Next',desc:'Text',kit:'Set',pack:[21,31,11],weight:5.25,gross:16,grossExact:15.25,dims:[11,21,1],tags:'#demo'};
const old={nmID:1,vendorCode:p.sku,subjectID:2,imtID:3,characteristics:[{id:378533,value:['old']},{id:4,value:['blue']}],photos:[{big:'https://example.org/a'}],sizes:[{chrtID:1,skus:['barcode']}],documents:{excludeDocuments:true}};
function setup(){
 const file=(name,text,type)=>Object.assign(new File([text],name.split('/').pop(),{type}),{webkitRelativePath:'batch/demo/'+name});
 const files=[file('update.json',JSON.stringify(p),'application/json'),file('Фото/001.jpg','picture','image/jpeg'),file('До/001.jpg','source','image/jpeg')];
 const video=file('video.mp4','0000ftypisom0000','video/mp4'),writes=[];
 return {market:'wb',files,video,writes,request:async(op,body)=>{if(op==='list')return {cards:[old]};writes.push(body);return {};},upload:async(id,n,f)=>writes.push(f.name),compare:async()=>true,confirm:async()=>true,pause:async()=>{},progress(){},active(){}};
}
test('compare visible pixels and aspect ratio',()=>{
 const a={ratio:.75,data:[20,40,60,255]};
 assert.ok(sameSlide(a,{...a,data:[22,39,58,255]}));
 assert.ok(!sameSlide(a,{...a,ratio:1}));assert.ok(!sameSlide(a,{...a,data:[150,40,60,255]}));
});
test('WB gallery updates keep identity, unrelated characteristics and document flag',async()=>{
 const data=setup();await updateGalleryBatch(data);
 const [[body],pic,video]=data.writes;
 assert.equal(body.nmID,1);assert.deepEqual(body.sizes,old.sizes);assert.deepEqual(body.documents,old.documents);
 assert.equal(body.dimensions.weightBrutto,.01525);assert.equal(body.characteristics[1].value[0],'blue');
 assert.equal(body.characteristics[0].value[0],p.kit);assert.equal(pic,'001.jpg');assert.equal(video,'video.mp4');
});
test('cancellation, unexpected gallery, changed identity and changed fields stop all writes',async()=>{
 for(const mode of ['cancel','extra','id','mismatch','changed']){
  const data=setup(),request=data.request;let i=0;
  if(mode==='cancel')data.confirm=async()=>false;
  if(mode==='mismatch')data.compare=async()=>false;
  data.request=(op,body)=>{
   if(op!=='list')return request(op,body);
   const card=structuredClone(old);
   if(mode==='extra')card.photos.push({big:'https://example.org/b'});
   if(mode==='id')card.nmID=99;
   if(mode==='changed'&&i++)card.title='another';
   return {cards:[card]};
  };
  if(mode==='cancel')await updateGalleryBatch(data);else await assert.rejects(updateGalleryBatch(data));
  assert.deepEqual(data.writes,[]);
 }
});
test('Ozon updates preserve original group, other videos, attributes and current seller price',()=>{
 const item={offer_id:'demo',price:'487',old_price:'505',dimension_unit:'mm',weight_unit:'g',attributes:[{id:9048,values:[{value:'group'}]}],complex_attributes:[{attributes:[{id:21841,values:[{value:'old movie'}]}]},{attributes:[{id:21845,values:[{value:'old cover'}]}]}]};
 const media={images:['https://example.org/a'],color:'https://example.org/color',cover:'next cover',movie:'new movie'};
 const next=updateFields('ozon',{body:{items:[item]}},p,media).items[0];
 assert.equal(next.price,item.price);assert.equal(next.old_price,item.old_price);assert.deepEqual(next.attributes[0],item.attributes[0]);
 assert.deepEqual(next.complex_attributes.map(x=>x.attributes[0].values[0].value),['old movie','next cover','new movie']);
 assert.equal(next.weight,16);assert.equal(next.color_image,media.color);assert.equal(item.complex_attributes.length,2);
});
test('Ozon cover mode changes only three media, rejects missing cover, count mismatch or an extra video',async()=>{
 for(const mode of ['ok','missing','count','extra','cancel']){
  const data=setup(),item={offer_id:'demo',id:1,model_info:{model_id:3},name:'Example',description_category_id:2,type_id:8,vat:'0',currency_code:'RUB',weight:8,height:10,width:20,depth:30,weight_unit:'g',dimension_unit:'mm',images:['https://example.org/a','https://example.org/b'],attributes:[{id:9048,values:[{value:'group'}]}],complex_attributes:[{attributes:[{id:21841,values:[{value:'movie'}]}]}]};
  if(mode!=='missing')item.complex_attributes.push({attributes:[{id:21845,values:[{value:'cover'}]}]});
  const f=(name,text,type)=>Object.assign(new File([text],name.split('/').pop(),{type}),{webkitRelativePath:'batch/demo/'+name});
  data.market='ozon';if(mode!=='extra')data.video=undefined;
  data.files[0]=f('update.json',JSON.stringify({...p,type:8,market:'ozon',mode:'cover',count:mode==='count'?3:2}),'application/json');
  data.files.push(f('Ozon/Видеообложка.mp4','0000ftypisom0000','video/mp4'),f('Ozon/Образец цвета.jpg','color','image/jpeg'));
  data.confirm=async text=>text.includes('фото 001 из 2')&&mode!=='cancel';
  data.publish=async(sku,{number})=>{data.writes.push(number);return 'https://example.org/'+number;};
  data.request=async(op,body)=>{
   if(op==='info')return {items:[item]};
   if(op==='details')return {result:[item]};
   if(op==='prices')return {items:[{offer_id:'demo',price:{price:229,old_price:299,min_price:229,currency_code:'RUB'}}]};
   assert.equal(op,'update');data.writes.push(body.items[0]);return {result:{task_id:1}};
  };
  if(['ok','cancel'].includes(mode))await updateGalleryBatch(data);else await assert.rejects(updateGalleryBatch(data));
  if(mode!=='ok'){assert.deepEqual(data.writes,[]);continue;}
  assert.deepEqual(data.writes.slice(0,3),[32,31,1]);
  const next=data.writes[3];assert.deepEqual(next.images,['https://example.org/1',item.images[1]]);
  assert.equal(next.color_image,'https://example.org/31');assert.equal(next.price,'229');assert.equal(next.old_price,'299');
  assert.equal(next.complex_attributes.length,2);assert.deepEqual(next.complex_attributes[0],item.complex_attributes[0]);
  assert.equal(next.complex_attributes[1].attributes[0].values[0].value,'https://example.org/32');
 }
});
test('Ozon updates just one named movie and stops on ambiguous or stale data',async()=>{
 for(const mode of ['ok','duplicate','changed','missing','cancel']){
  const data=setup(),item={offer_id:'demo',id:1,model_info:{model_id:3},name:'Example',description_category_id:2,type_id:8,vat:'0',currency_code:'RUB',weight:8,height:10,width:20,depth:30,weight_unit:'g',dimension_unit:'mm',images:['https://example.org/a'],attributes:[{id:9048,values:[{value:'group'}]}],complex_attributes:[{attributes:[{id:21845,values:[{value:'cover'}]}]}]};
  for(const name of ['different',mode==='missing'?'other':'target',mode==='duplicate'?'target':'final']){
   item.complex_attributes.push({attributes:[{id:21837,values:[{value:name}]},{id:21841,values:[{value:'old'}]}]});
  }
  data.market='ozon';data.files=[Object.assign(new File([JSON.stringify({...p,type:8,market:'ozon',mode:'movie',movieTitle:'target'})],'update.json'),{webkitRelativePath:'batch/demo/update.json'})];
  data.confirm=async text=>text.includes('«target»')&&mode!=='cancel';
  let count=0;
  data.publish=async(sku,{number})=>{assert.equal(number,33);return 'https://example.org/33';};
  data.request=async(op,body)=>{
   if(op==='info')return {items:[item]};
   if(op==='details')return {result:[item]};
   if(op==='prices')return {items:[{offer_id:'demo',price:{price:mode==='changed'&&count++?220:229,old_price:299,min_price:219,currency_code:'RUB'}}]};
   assert.equal(op,'update');data.writes.push(body.items[0]);return {result:{task_id:1}};
  };
  if(['ok','cancel'].includes(mode))await updateGalleryBatch(data);else await assert.rejects(updateGalleryBatch(data));
  if(mode!=='ok'){assert.deepEqual(data.writes,[]);continue;}
  const next=data.writes[0],expected=structuredClone(item.complex_attributes);
  expected[2].attributes[1].values[0].value='https://example.org/33';
  assert.deepEqual(next.complex_attributes,expected);assert.deepEqual(next.images,item.images);
 }
});
