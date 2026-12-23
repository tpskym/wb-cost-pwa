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
