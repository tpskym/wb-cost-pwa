import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {indexedDB} from 'fake-indexeddb';
import {blankProduct,createTemplate,applyTemplate,validateDB} from '../calc.js';
import {getFile} from '../attachments.js';

test('one fee can be saved on all products and the chosen cost template without replacing any other settings',async()=>{
 const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://example.test/'});
 const {window}=dom,{document}=window;
 Object.assign(globalThis,{document,window,localStorage:window.localStorage,location:window.location,history:window.history,indexedDB,FormData:window.FormData});
 window.scrollTo=()=>{};
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 const products=[blankProduct(),blankProduct(),blankProduct()];
 products[0].marketplaceLogistics={ozon:{fbsToSortingCenter:3.75,commissionFbo:17}};
 products[1].marketplaceLogistics={ozon:{fboInbound:0},wb:{delivery:24}};
 const templates=[createTemplate(products[0],'Стандарт'),createTemplate(products[1],'Другой')];
 const db={schema:1,id:crypto.randomUUID(),revision:0,updatedAt:new Date().toISOString(),products,templates};
 localStorage.setItem('workshop-db-v1',JSON.stringify(db));
 const {flushDatabase}=await import('../app.js');
 const $=s=>document.querySelector(s);
 const read=async()=>{
  await flushDatabase();
  return JSON.parse(await (await getFile('workshop-db-v1-main-database')).blob.text());
 };
 const open=()=> $('[data-profit-logistics="fboInbound"]').closest('.cost-spread-field').querySelector('button').click();
 const close=value=>{
  const dialog=$('.marketplace-profit-picker');
  dialog.returnValue=value;
  dialog.close();
 };
 const before=await read();
 open();
 assert.match($('[data-fee-coverage]').textContent,/0 из 3/);
 $('[name="feeTemplate"]').click();
 assert.equal($('[value="apply"]').disabled,false);
 close('cancel');
 assert.deepEqual(await read(),before);
 open();
 $('[data-select-all-targets]').click();
 assert.equal(document.querySelectorAll('[name="target"]:checked').length,3);
 assert.equal(document.querySelectorAll('[name="feeTemplate"]:checked').length,0);
 $('[name="feeTemplate"]').click();
 close('apply');
 for(let i=0;i<100&&!$('#toast').textContent.includes('товаров 3');i++)await new Promise(r=>setTimeout(r,5));
 assert.match($('#toast').textContent,/товаров 3 · шаблонов 1/);
 const after=validateDB(await read());
 const expected=validateDB(structuredClone(before));
 for(const row of [...expected.products,expected.templates[0].inputs]){
  ((row.marketplaceLogistics??={}).ozon??={}).fboInbound=7;
 }
 assert.deepEqual(after.products,expected.products);
 assert.deepEqual(after.templates,expected.templates);
 assert.equal(applyTemplate(blankProduct(),after.templates[0]).marketplaceLogistics.ozon.fboInbound,7);
 const backup=validateDB(JSON.parse(await (await getFile('workshop-db-v1-database-backup')).blob.text()));
 validateDB(before);
 assert.deepEqual(backup.products,before.products);
 assert.deepEqual(backup.templates,before.templates);
 open();
 assert.match($('[data-fee-coverage]').textContent,/3 из 3/);
 assert.match($('.fee-templates label small').textContent,/Сохранено.*7,00/);
 close('cancel');
 dom.window.close();
});
