import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publishOzonBatch} from '../ozon-video-batch.js';
function setup(){
 const products=[],files=[],sent=[],uploads=[];
 const video=new File(['0000ftypisom0000'],'group.mp4',{type:'video/mp4'});
 for(const sku of ['demo1','demo2']){
  const item={offer_id:sku,name:sku,price:'300',vat:'0',currency_code:'RUB',description_category_id:1,type_id:2,height:1,width:1,depth:1,weight:1,dimension_unit:'mm',weight_unit:'g',attributes:[]};
  products.push({sku,listingDrafts:{ozon:{mode:'create',body:JSON.stringify({items:[item]})}}});
  for(const name of ['Фото/001.jpg','Ozon/Образец цвета.jpg','Ozon/Видеообложка.mp4']){
   files.push(Object.assign(new File([video],name.split('/')[1],{type:name.endsWith('jpg')?'image/jpeg':'video/mp4'}),{webkitRelativePath:'batch/'+sku+'/'+name}));
  }
 }
 const schema=['Ссылка на видеообложку','Ссылка на видео','Название видео'].map((name,i)=>({id:i+1,name,attribute_complex_id:i?2:1}));
 const request=async(op,body)=>{
  if(op==='list')return {result:{items:[]}};
  if(op==='attributes')return {result:schema};
  assert.equal(op,'create');sent.push(body.items[0]);return {result:{task_id:sent.length}};
 };
 const disk={publish:async(sku,{number})=>{uploads.push(number);return 'https://example.org/'+sku+'/'+number;}};
 return {files,video,products,sent,uploads,request,disk,schema,active(){},progress(){},confirm:async()=>true};
}
test('batch uploads shared MP4 once and keeps covers separate',async()=>{
 const data=setup();await publishOzonBatch(data);
 assert.equal(data.sent.length,2);
 for(const [i,item] of data.sent.entries()){
  assert.equal(item.color_image,'https://example.org/'+item.offer_id+'/31');
  const links=item.complex_attributes.map(g=>g.attributes[0].values[0].value);
  assert.deepEqual(links,['https://example.org/'+item.offer_id+'/32','https://example.org/demo1/33']);
  assert.equal(data.products[i].listingDrafts.ozon.taskId,i+1);
 }
 assert.equal(data.uploads.length,7);
 await assert.rejects(publishOzonBatch(data),/неотправленный/);
});
test('cancel, missing media, unknown schema and existing SKU prevent all writes',async()=>{
 for(const mode of ['cancel','missing','schema','exists']){
  const data=setup();
  if(mode==='cancel')data.confirm=async()=>false;
  if(mode==='missing')data.files.pop();
  if(mode==='schema')data.schema.pop();
  if(mode==='exists'){const request=data.request;data.request=(op,b)=>op==='list'&&b.filter.offer_id[0]==='demo2'?{result:{items:[{}]}}:request(op,b);}
  if(mode==='cancel')await publishOzonBatch(data);else await assert.rejects(publishOzonBatch(data));
  assert.deepEqual(data.uploads,[]);assert.deepEqual(data.sent,[]);
 }
});
test('batch retries only individual Disk files, preserves order and never retries creation',async()=>{
 const data=setup(),base=data.files[0];
 for(const number of [2,3])data.files.push(Object.assign(new File([base],number+'.jpg',{type:base.type}),{webkitRelativePath:'batch/demo1/Фото/00'+number+'.jpg'}));
 let tries=0,creates=0;
 const original=data.disk.publish,request=data.request;
 data.disk.publish=async(sku,row)=>{
  if(row.number===2&&++tries===1)throw Error('Не удалось загрузить фото на Диск');
  return original(sku,row);
 };
 data.request=async(op,body)=>{
  if(op!=='create')return request(op,body);
  creates++;
  assert.deepEqual(body.items[0].images,[1,2,3].map(n=>'https://example.org/demo1/'+n));
  throw Error('unknown result');
 };
 await assert.rejects(publishOzonBatch(data),/unknown result/);
 assert.equal(tries,2);
 assert.equal(creates,1);
});
