import test from 'node:test';
import assert from 'node:assert/strict';
import {splitPath,resolvePaths,supplyFiles} from '../file-path.js';

function file(name,type='image/png'){
 return {name,kind:'file',getFile:async()=>new File(['test'],name,{type})};
}
function folder(name,...entries){
 function find(name,kind){
  const entry=entries.find(x=>x.name===name);
  if(!entry||entry.kind!==kind)throw new DOMException('missing',entry?'TypeMismatchError':'NotFoundError');
  return entry;
 }
 return {name,kind:'directory',values:()=>entries.values(),getFileHandle:n=>find(n,'file'),getDirectoryHandle:n=>find(n,'directory')};
}
const root=folder('Рабочие файлы',file('Этикетка 1.PDF','application/pdf'),folder('Фото',file('1.png'),file('.hidden.png'),file('a.txt','text/plain'),folder('SKU',file('2.png'))));
test('Пути Finder, Windows и file URL, пробелы, кавычки и относительное имя',async()=>{
 for(const path of ['"/Users/test/Рабочие файлы/Этикетка 1.PDF"','C:\\Рабочие файлы\\Этикетка 1.PDF','file:///test/Рабочие%20файлы/Этикетка%201.PDF','Этикетка 1.PDF','~/Рабочие\\ файлы/Этикетка\\ 1.PDF']){
  const {files}=await resolvePaths(path,[root]);
  assert.equal(files[0].name,'Этикетка 1.PDF');
 }
});
test('Чужие папки, переходы вверх, сетевые URL и неоднозначные пути отклоняются',async()=>{
 for(const line of ['../test','https://example.test/a','file://other/folder/a','/Рабочие файлы/../a'])assert.throws(()=>splitPath(line));
 for(const line of ['/other/1.png','/Рабочие файлы/Рабочие файлы/1.png','Фото/1.png\nФото/1.png','Фото'])await assert.rejects(resolvePaths(line,[root]));
 await assert.rejects(resolvePaths('Фото/1.png',[root,folder('Вторая')]));
});
test('Подборка берёт видимые файлы нужного типа, папка товаров сохраняет артикул',async()=>{
 const options={multiple:true,accept:'.png'};
 const pack=await resolvePaths('Фото',[root],options);
 assert.deepEqual(pack.files.map(f=>f.name),['1.png']);
 const batch=await resolvePaths('Фото',[root],{directory:true,accept:'image/*'});
 assert.deepEqual(batch.files.map(f=>f.webkitRelativePath),['Фото/1.png','Фото/SKU/2.png']);
 const lines=await resolvePaths('Фото/SKU/2.png\nФото/1.png',[root],options);
 assert.deepEqual(lines.files.map(f=>f.name),['2.png','1.png']);
});
test('После перезапуска повторно запрашивается только чтение',async()=>{
 const saved={...root,queryPermission:async()=>'prompt',requestPermission:async o=>{assert.equal(o.mode,'read');return 'denied';}};
 await assert.rejects(resolvePaths('Фото/1.png',[saved]),/Нет доступа/);
 saved.requestPermission=async()=>'granted';
 assert.equal((await resolvePaths('Фото/1.png',[saved])).files.length,1);
});
test('Передача через change только в активный загрузчик с подходящим форматом',async()=>{
 const events=[];
 class DataTransfer{files=[];items={add:f=>this.files.push(f)};}
 const input={isConnected:true,matches:()=>false,accept:'.pdf',ownerDocument:{defaultView:{DataTransfer,Event}},dispatchEvent:e=>events.push(e.type)};
 const {files}=await resolvePaths('Этикетка 1.PDF',[root]);
 assert.throws(()=>supplyFiles(input,[]));
 assert.throws(()=>supplyFiles(input,[...files,...files]));
 assert.throws(()=>supplyFiles(input,[new File([],'a.txt')]));
 supplyFiles(input,files);
 assert.deepEqual(input.files,files);
 input.isConnected=false;supplyFiles(input,files);
 input.isConnected=true;input.matches=()=>true;supplyFiles(input,files);
 assert.deepEqual(events,['change']);
});
