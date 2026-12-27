import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {showCloudResult,bindCloudResult,restoreCloudResult,rememberCloudResult} from '../backup-result.js';

function setup(){
 const {window}=new JSDOM('<div data-cloud-receipt hidden><p></p><button></button></div>',{url:'https://test.invalid'});
 globalThis.document=window.document;
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:window.localStorage});
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 return window;
}
const mode='Себестоимость и модели';
const archive={count:3,modelCount:4,zip:{size:1024,bytes:'private'}};
const dialog=()=>document.querySelector('.backup-result');
test('unread cloud result comes back after restart until explicitly dismissed',async()=>{
 const win=setup();
 showCloudResult({mode,archive,items:[{name:'Google Drive',state:'saved'},{name:'Яндекс Диск',state:'error',detail:'private'}]});
 const stamp=dialog().querySelector('time').dateTime;
 assert.equal(dialog().dispatchEvent(new win.Event('cancel',{cancelable:true})),false);
 assert.doesNotMatch(localStorage.getItem(localStorage.key(0)),/private/);
 dialog().remove();
 const next=await import('../backup-result.js?restart');
 next.restoreCloudResult();
 assert.match(dialog().textContent,/частично/);
 assert.equal(dialog().querySelector('time').dateTime,stamp);
 assert.match(dialog().textContent,/Моделей — 4/);
 dialog().querySelector('button').click();
 next.restoreCloudResult();
 assert.equal(dialog(),null);
 next.bindCloudResult();
 document.querySelector('[data-cloud-receipt] button').click();
 assert.equal(dialog().querySelector('time').dateTime,stamp);
});
test('interrupted Google upload is never marked saved',()=>{
 setup();
 rememberCloudResult({mode,items:[{name:'Google Drive',state:'unknown'}]});
 restoreCloudResult();
 assert.match(dialog().textContent,/Нет подтверждения/);
 assert.equal(dialog().querySelector('[data-result=saved]'),null);
});
test('unavailable storage does not prevent immediate error or reopening in the same window',()=>{
 setup();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked');}});
 showCloudResult({mode,items:[{name:'Google Drive',state:'error',detail:'Сбой сети'}]});
 assert.match(dialog().textContent,/Сбой сети/);
 dialog().querySelector('button').click();
 bindCloudResult();
 document.querySelector('[data-cloud-receipt] button').click();
 assert.match(dialog().textContent,/Ошибка/);
});
