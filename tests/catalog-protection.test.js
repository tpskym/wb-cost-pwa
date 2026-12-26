import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {JSDOM} from 'jsdom';
import {createDatabaseStorage} from '../database-storage.js';
import {getFile,putFile} from '../attachments.js';
const key='workshop-db-v1',id=key+'-main-database';
const snapshot=revision=>JSON.stringify({revision,id:'example',products:[{id:'one'}]});
const storage={getItem:()=>null,removeItem(){}};
for(const [name,read] of [
 ['open',async()=>{throw Error('disk full');}],
 ['blob',async()=>({blob:{text:async()=>{throw Error('read failed');}}})],
 ['empty blob',async()=>({blob:new Blob([''])})]
])test('catalog blocks writes after failed '+name+' even with a legacy copy',async()=>{
 let writes=0;
 const db=createDatabaseStorage({storage:{getItem:()=>snapshot(1)},read,write:async()=>writes++});
 await assert.rejects(db.loadRaw(),{name:'CatalogReadError'});
 await assert.rejects(db.saveRaw(snapshot(2)),{name:'CatalogReadError'});
 assert.equal(writes,0);
});
test('a stale tab cannot replace a restored catalog, including first use',async()=>{
 globalThis.indexedDB=new IDBFactory();
 const first=createDatabaseStorage({storage}),old=createDatabaseStorage({storage});
 await Promise.all([first.loadRaw(),old.loadRaw()]);
 await first.saveRaw(snapshot(1));
 await assert.rejects(old.saveRaw(snapshot(0)),/другой вкладке/);
 const second=createDatabaseStorage({storage});
 await second.loadRaw();
 await second.saveRaw(snapshot(2));
 await assert.rejects(first.saveRaw(snapshot(3)),/другой вкладке/);
 assert.equal(await (await getFile(id)).blob.text(),snapshot(2));
});
test('real startup stops before saving when catalog blob is unreadable',async()=>{
 const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://example.test/'});
 const {window}=dom;
 Object.assign(globalThis,{window,document:window.document,location:window.location,history:window.history,localStorage:window.localStorage,indexedDB:new IDBFactory()});
 await putFile({id,createdAt:'original',blob:null});
 await assert.rejects(import('../app.js?read-error'),{name:'CatalogReadError'});
 assert.equal((await getFile(id)).createdAt,'original');
 assert.equal(document.querySelector('#app').childElementCount,0);
 dom.window.close();
});
