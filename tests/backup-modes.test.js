import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankProduct} from '../calc.js';
import {createBackupSnapshot,applyBackupSnapshot,createCostsDataSnapshot} from '../backup-modes.js';
import {createFullBackup,parseFullBackup,stageFullRestore} from '../full-backup.js';
const product=(id,sku)=>({...blankProduct(),id,sku});
test('full backup transfers nonzero stock targets and all accounting, but never queues, spool stocks or secrets',()=>{const p=product('remote','one');p.stockTargets={wb:{minimum:3,normal:10}};const incoming={schema:1,id:'remote-db',products:[p],expenses:[{id:'expense'}],expenseCategories:[{id:'category'}],printQueue:[{id:'foreign'}],filamentStock:[{quantity:10}],apiKey:'private'};const local={products:[{...product('local','one'),stockTargets:{wb:{minimum:7,normal:20}}}],printQueue:[{id:'here'}],filamentStock:[{quantity:1}]};const snapshot=createBackupSnapshot(incoming,'full');assert.equal(snapshot.apiKey,undefined);assert.equal(snapshot.printQueue,undefined);assert.equal(snapshot.filamentStock,undefined);const restored=applyBackupSnapshot(snapshot,local);assert.deepEqual(restored.products[0].stockTargets,p.stockTargets);assert.deepEqual(restored.expenses,incoming.expenses);assert.deepEqual(restored.printQueue,local.printQueue);assert.deepEqual(restored.filamentStock,local.filamentStock);assert.equal(restored.backupMode,undefined);});
test('cost-only snapshot merges matching SKUs and preserves all local operational data and target norms',()=>{const p=product('source-id','same');p.price=777;p.stockTargets={wb:{minimum:1,normal:2}};p.listingDrafts={wb:{body:'source'}};const source={schema:1,id:'source',products:[p],templates:[{id:'t',name:'Cost'}],expenses:[{id:'remote-expense'}],orderSnapshots:[{id:'remote-orders'}]};const current=product('local-id','same');current.stockTargets={wb:{minimum:9,normal:20}};current.listingDrafts={wb:{body:'local'}};const local={schema:1,id:'local',products:[current,product('extra','extra')],expenses:[{id:'keep'}],expenseCategories:[{id:'here'}],orderSnapshots:[{id:'local-orders'}],priceSnapshots:[{id:'prices'}],printQueue:[{productId:'local-id'}],filamentStock:[{quantity:2}]};const snapshot=createBackupSnapshot(source,'costs');assert.equal(snapshot.expenses,undefined);assert.equal(snapshot.products[0].stockTargets,undefined);assert.equal(snapshot.products[0].listingDrafts,undefined);const result=applyBackupSnapshot(snapshot,local);assert.equal(result.id,'local');assert.equal(result.products.length,2);assert.equal(result.products[0].id,'local-id');assert.equal(result.products[0].price,777);assert.deepEqual(result.products[0].stockTargets,current.stockTargets);assert.deepEqual(result.products[0].listingDrafts,current.listingDrafts);for(const key of ['expenses','expenseCategories','orderSnapshots','priceSnapshots','printQueue','filamentStock'])assert.deepEqual(result[key],local[key]);assert.equal(source.products[0].price,777);});
test('cost-only ZIP rehomes transferred models to matching local product IDs while keeping old products and files available',async()=>{const a=product('source-a','one'),b=product('source-b','two');a.printModel={ownerId:b.id,fileId:'model'};a.labelPdf={name:'one.pdf',data:'data:application/pdf;base64,JVBERi0='};const source={schema:1,id:'source',products:[a,b]},records=[{id:'model',owner:'source:source-b',name:'part.3mf',category:'model',createdAt:'2026-01-01',blob:new Blob(['mesh'])},{id:'source',owner:'source:source-a',name:'wb.psd',category:'source-wb',createdAt:'2026-01-01',blob:new Blob(['art'])}];const parsed=await parseFullBackup(await createFullBackup(source,records,{mode:'costs'}));assert.equal(parsed.database.backupMode,'costs');assert.equal(parsed.files.length,1);const local={schema:1,id:'recipient',products:[product('local-a','one'),product('local-b','two'),product('extra','extra')],expenses:[{id:'keep'}],printQueue:[{productId:'local-a'}],filamentStock:[],templates:[]};const staged=stageFullRestore(parsed,{localDatabase:local});assert.equal(staged.database.id,'recipient');assert.equal(staged.database.products.length,3);assert.equal(staged.records[0].owner,'recipient:local-b');assert.equal(staged.database.products[0].printModel.ownerId,'local-a');assert.equal(staged.records[1].owner,'recipient:local-a');assert.equal(staged.database.products[0].printModel.fileId,staged.records[1].id);assert.equal(await staged.records[1].blob.text(),'mesh');assert.equal(staged.database.products[0].labelPdf.name,'one.pdf');assert.deepEqual(staged.database.printQueue,local.printQueue);assert.deepEqual(staged.database.expenses,local.expenses);});


test('costs JSON transfers calculations, current labels and reference prices while preserving local files and records',()=>{
 const label={name:'new.pdf',data:'data:application/pdf;base64,JVBERi0='};
 const model={ownerId:'foreign',fileId:'foreign-model'};
 const source={
  schema:1,id:'source',
  products:[
   {...product('foreign','one'),values:{grams:24},labelPdf:label,printModel:model,plateCapacity:4,
    listingDrafts:{wb:{body:'source'}},stockTargets:{wb:{minimum:2,normal:5}},
    history:[{inputs:{values:{grams:22},labelPdf:label,printModel:model}}]},
   product('foreign-two','two'),
  ],
  templates:[{id:'source-template',name:'PLA',inputs:{values:{grams:10},labelPdf:label}}],
  costPrices:{printers:[{model:'A1',price:25000}],filaments:[{key:'["PLA","10100"]',price:800,spoolKg:1}]},
  expenses:[{id:'remote-expense'}],apiKey:'private',
 };
 const localLabel={...label,name:'local.pdf'};
 const local={
  id:'local',
  products:[
   {...product('local-one','one'),printModel:{ownerId:'local-one',fileId:'local-model'},plateCapacity:8,
    listingDrafts:{wb:{body:'local'}},stockTargets:{wb:{minimum:3,normal:6}}},
   {...product('local-two','two'),labelPdf:localLabel},
   product('local-only','three'),
  ],
  costPrices:{printers:[{model:'A1',price:30000},{model:'P2S',price:60000}],filaments:[]},
  expenses:[{id:'local-expense'}],
 };
 const snapshot=createCostsDataSnapshot(source);
 assert.deepEqual(snapshot.products[0].labelPdf,label);
 assert.equal(snapshot.products[0].printModel,undefined);
 assert.equal(snapshot.products[0].plateCapacity,undefined);
 assert.deepEqual(snapshot.products[0].history,[{inputs:{values:{grams:22}}}]);
 assert.deepEqual(snapshot.templates[0].inputs,{values:{grams:10}});
 assert.equal(snapshot.apiKey,undefined);
 assert.equal(snapshot.expenses,undefined);
 const result=applyBackupSnapshot(snapshot,local);
 assert.equal(result.id,'local');
 assert.deepEqual(result.products.map(row=>row.id),['local-one','local-two','local-only']);
 const updated=result.products[0];
 assert.equal(updated.values.grams,24);
 assert.deepEqual(updated.labelPdf,label);
 for(const key of ['printModel','plateCapacity','listingDrafts','stockTargets'])assert.deepEqual(updated[key],local.products[0][key]);
 assert.deepEqual(result.products[1].labelPdf,localLabel);
 assert.deepEqual(result.expenses,local.expenses);
 assert.deepEqual(result.costPrices,{
  printers:[{model:'A1',price:25000},{model:'P2S',price:60000}],filaments:source.costPrices.filaments,
 });
 assert.deepEqual(applyBackupSnapshot(snapshot,result),result);
});

test('costs JSON keeps separate products when a SKU matches multiple incoming products',()=>{
 const source={schema:1,id:'source',products:[product('one','same'),product('two','same')]};
 const local={id:'local',products:[product('one','same')]};
 const snapshot=createCostsDataSnapshot(source);
 const result=applyBackupSnapshot(snapshot,local);
 assert.deepEqual(result.products.map(row=>row.id),['one','two']);
 assert.deepEqual(applyBackupSnapshot(snapshot,result),result);
});
