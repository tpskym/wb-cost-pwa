import {test} from 'node:test';
import assert from 'node:assert/strict';
import readXlsxFile from 'read-excel-file/node';
import {strFromU8,unzipSync} from 'fflate';
import {excelWorkbook} from '../excel-export.js';

const columns=['date','text','integer','number','percent','number'].map((type,i)=>({
 label:['Дата','ID кампании','Клики','Расход, ₽','CTR','Нет данных'][i],type
}));
const days={name:'Дни',columns,rows:[
 ['2024-02-29','001234567890123456789',0,19.05,0.1543,null],
 ['2025-01-01','=1+1',22,0,null,-1.2]
]};

test('XLSX reads back as typed dates, numbers, zeroes, missing metrics and safe literal text',async()=>{
 const names=['=HYPERLINK("https://example.invalid")','+123','-2','@A1','А & Б <товар> 📦'];
 const items={name:'Товары & SKU',columns:[{label:'Товар',width:40}],rows:names.map(n=>[n])};
 const file=await excelWorkbook([days,items]);
 assert.equal(file.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 const data=Buffer.from(await file.arrayBuffer());
 const rows=await readXlsxFile(data,{sheet:'Дни'});
 assert.deepEqual(rows,[columns.map(c=>c.label),...days.rows.map(([iso,...rest])=>[new Date(iso),...rest])]);
 assert.deepEqual(await readXlsxFile(data,{sheet:items.name}),[['Товар'],...items.rows]);
 const archive=unzipSync(data);
 const xml=strFromU8(archive['xl/worksheets/sheet2.xml']);
 assert.doesNotMatch(xml,/<f[ >]/);
 assert.match(xml,/width="40"/);
 assert.match(xml,/state="frozen"/);
 assert.match(xml,/<autoFilter ref="A1:A6"/);
});

test('XLSX supports sheets past Z and header-only sheets',async()=>{
 const columns=Array.from({length:28},(_,index)=>({label:'Поле '+index}));
 const workbook=await excelWorkbook([{name:'Данные',columns,rows:[]}]);
 const bytes=Buffer.from(await workbook.arrayBuffer());
 assert.match(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']),/ref="A1:AB1"/);
 assert.deepEqual(await readXlsxFile(bytes),[columns.map(c=>c.label)]);
});

test('XLSX rejects invalid dates, metrics, duplicate sheet names and broken row shape',async()=>{
 await assert.rejects(excelWorkbook([days,{...days,name:'ДНИ'}]),/имя листа/);
 await assert.rejects(excelWorkbook([{...days,name:'Дни:март'}]),/имя листа/);
 await assert.rejects(excelWorkbook([{...days,rows:[[]]}]),/количество столбцов/);
 for(const [index,value] of [[0,'2026-02-29'],[2,1.2],[3,NaN],[3,Infinity],[4,'3%']]){
  const row=days.rows[0].slice();
  row[index]=value;
  await assert.rejects(excelWorkbook([{...days,rows:[row]}]),/в ячейке/);
 }
});
