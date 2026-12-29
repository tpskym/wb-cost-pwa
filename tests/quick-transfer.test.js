import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankProduct} from '../calc.js';
import {makeTransfer,readTransfer} from '../quick-transfer.js';
import {createFullBackup,commitFullRestore} from '../full-backup.js';

const item=(id,sku=id)=>({...blankProduct(),id,sku,productGroup:'Пример',name:'Товар '+id});
const base=(id,...products)=>({schema:1,id,products,templates:[]});
const file=(owner,id,day=1,extra={})=>({id,owner:'src:'+owner,category:'model',name:id+'.3mf',
 createdAt:new Date(2025,0,day).toISOString(),blob:new Blob([id]),...extra});

test('selected group only, active own models, latest plate, existing SKU and new SKU, no backup settings',async()=>{
 const src=base('src',item('unused'),item('one'),item('two'));
 const [,one,two]=src.products;
 for(const p of [one,two])p.printModel={ownerId:p.id,fileId:'active'+p.id};
 const files=[file('one','activeone'),file('two','activetwo'),file('one','old'),file('one','plate1',1,{plateQuantity:3}),
  file('one','plate2',2,{plateQuantity:3}),file('one','pic',2,{category:'product-image'}),
  file('two','unrelated',1,{category:'card-design'})];
 const owners=[];
 const {zip,count,models}=await makeTransfer(src,new Set(['one','two']),{
  listFiles:async owner=>{owners.push(owner);return files.filter(f=>f.owner===owner);},
  getFile:async id=>files.find(f=>f.id===id)
 });
 assert.deepEqual(owners,['src:one','src:two']);
 assert.equal(count,2);assert.equal(models,3);
 const local=base('dst',item('local','ONE'),item('keep'));
 local.products[0].printModel={ownerId:'local',fileId:'before'};
 local.products[1].printModel={...local.products[0].printModel};
 const {parsed,modelUpdates,added,updated}=await readTransfer(zip,local);
 assert.equal(added,1);assert.equal(updated,1);
 assert.deepEqual(parsed.database.products.map(p=>p.sku),['one','two']);
 assert.deepEqual(parsed.files.map(f=>f.fileId).sort(),['activeone','activetwo','pic','plate2']);
 const steps=[];
 let saved;
 const result=await commitFullRestore(parsed,{localDatabase:local,modelUpdates,savePrevious:async()=>steps.push('previous'),
  writeFiles:async records=>{saved=records;steps.push('files');},commitDatabase:async()=>steps.push('db')});
 assert.deepEqual(steps,['previous','files','db']);
 assert.deepEqual(result.products[1],local.products[1]);
 assert.equal(result.products[0].id,'local');
 assert.equal(result.products[0].name,one.name);
 for(const p of [result.products[0],result.products[2]]){
  const main=saved.find(r=>r.id===p.printModel.fileId);
  assert.equal(main.owner,'dst:'+p.id);
  assert.equal(await main.blob.text(),'active'+(p.id==='local'?'one':'two'));
 }
 assert.equal(saved.find(r=>r.plateQuantity===3).name,'plate2.3mf');
 assert.equal(local.products.length,2);
});
test('ignore absent models, reject missing reference, duplicates and regular backups',async()=>{
 const local=base('dst',item('dst','test'));
 local.products[0].printModel={ownerId:'dst',fileId:'keep'};
 const db=base('src',item('src','test'));
 const exportData=()=>makeTransfer(db,new Set(['src']),{listFiles:async()=>[]});
 const {zip}=await exportData();
 const {parsed,modelUpdates}=await readTransfer(zip,local);
 const result=await commitFullRestore(parsed,{localDatabase:local,modelUpdates,savePrevious:async()=>{},writeFiles:async()=>{},commitDatabase:async()=>{}});
 assert.equal(result.products[0].printModel.fileId,'keep');
 await assert.rejects(readTransfer(await createFullBackup(db,[],{mode:'new-skus'}),local),/не файл/);
 await assert.rejects(readTransfer(zip,base('dst',item('a','test'),item('b','test'))),/повторяющиеся/);
 db.products[0].printModel={ownerId:'src',fileId:'lost'};
 await assert.rejects(exportData(),/Не найдена модель/);
});
