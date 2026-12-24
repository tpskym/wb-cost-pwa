import {test} from 'node:test';
import assert from 'node:assert/strict';
import {videoBatch} from '../sku-video.js';
const file=new File(['0000ftyp00000000'],'demo.mp4',{type:'video/mp4'});
const options={market:'wb',files:[file],active(){},progress(){},pause:async()=>{},confirm:async()=>true,request:async()=>({cards:[{vendorCode:'demo',nmID:17}]})};
test('video WB exact file and ID, duplicates rejected',async()=>{
 let sent=[];
 const o={...options,upload:(id,f)=>sent.push([id,f])};
 await videoBatch(o);await videoBatch({...o,confirm:()=>false});
 await assert.rejects(videoBatch({...o,files:[file,file]}),/Повтор/);
 assert.deepEqual(sent,[[17,file]]);
});
test('video Ozon only updates cover',async()=>{
 const writes=[],item={offer_id:'demo',id:71,description_category_id:14,type_id:32};
 const request=async(op,b)=>{
 if(op==='info')return {items:[item]};
 if(op==='details')return {result:[item]};
 if(op==='attributes')return {result:[{id:21845,name:'Видеообложка',attribute_complex_id:123}]};
 if(op==='status')return {};
 writes.push([op,b]);return {task_id:1};
 };
 const url='https://example.org/video.mp4';
 await videoBatch({...options,market:'ozon',request,publish:()=>url});
 assert.deepEqual(writes,[['updateAttributes',{items:[{offer_id:'demo',attributes:[{id:21845,complex_id:123,values:[{value:url}]}]}]}]]);
});
test('stale WB video prevents upload',async()=>{
 let count=0;
 await assert.rejects(videoBatch({...options,request:()=>({cards:[{vendorCode:'demo',nmID:17,video:String(++count)}]})}),/изменилась/);
});
