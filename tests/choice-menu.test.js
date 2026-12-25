import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {installChoiceMenus} from '../choice-menu.js';

function setup(){
 const {window}=new JSDOM('<main></main>');
 const doc=window.document;
 installChoiceMenus(doc);
 const key=(el,key)=>el.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
 return {doc,key,find:s=>doc.querySelector(s)};
}

test('dynamic filters open in the page, skip disabled entries and notify exactly once',async()=>{
 const {doc,key,find}=setup();
 doc.querySelector('main').innerHTML='<select><option>Все</option><option disabled>Нет</option><option value="yes">Есть</option></select>';
 const el=find('select'),seen=[];
 for(const type of ['input','change'])el.addEventListener(type,()=>seen.push(type));
 assert.equal(el.dispatchEvent(new doc.defaultView.MouseEvent('mousedown',{cancelable:true,bubbles:true})),false);
 el.click();
 assert.equal(find('[aria-selected=true]').textContent,'Все');
 key(el,'ArrowDown');key(el,'Enter');
 assert.equal(el.value,'yes');
 assert.deepEqual(seen,['input','change']);
 assert.equal(find('.choice-popup'),null);
 key(el,' ');key(el,'ArrowUp');key(el,'Escape');
 assert.equal(el.value,'yes');
 assert.equal(doc.activeElement,el);
 el.click();el.remove();await Promise.resolve();
 assert.equal(find('.choice-popup'),null);
});

test('group and SKU search in a dialog respects disabled options and updates without stale choices',async()=>{
 const {doc,find}=setup();
 doc.body.innerHTML='<dialog open><select><option>Все</option><optgroup label="Брелоки"><option value="8">ABC-8</option><option value="4">ABC-4</option></optgroup><optgroup disabled label="Архив"><option>Old</option></optgroup></select></dialog>';
 const el=find('select');
 el.click();
 const search=find('dialog .choice-popup input');
 const filter=text=>{search.value=text;search.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));};
 assert.ok(find('[aria-disabled=true]'));
 filter('брел');
 assert.equal(doc.querySelectorAll('.choice-option').length,2);
 filter('abc-4');
 assert.equal(find('.choice-caption').textContent,'Брелоки');
 find('.choice-option').click();
 assert.equal(el.value,'4');
 el.click();el.innerHTML='<option>New</option>';await Promise.resolve();
 assert.equal(find('.choice-option').textContent,'New');
 doc.body.click();assert.equal(find('.choice-popup'),null);
});

test('editable suggestions retain free text and inline listboxes keep their own selection',()=>{
 const {doc,key,find}=setup();
 doc.body.innerHTML='<input data-suggestions="names"><datalist id="names"><option value="Модель 10"></option></datalist><select size="10"><option>one</option></select><select multiple></select>';
 const input=find('input');
 input.value='Новая';input.click();assert.equal(input.value,'Новая');
 input.value='Мод';key(input,'ArrowDown');key(input,'Enter');
 assert.equal(input.value,'Модель 10');
 for(const el of doc.querySelectorAll('select')){el.click();assert.equal(find('.choice-popup'),null);}
});
