import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {strToU8,zipSync} from 'fflate';
import {JSDOM} from 'jsdom';
import {readOzonSheet,readSheet} from '../scripts/ozon-workbook-entry.mjs';
import {npdMonth,parseOzonNpdSheet} from '../npd-tax-data.js';

const dom=new JSDOM();
globalThis.DOMParser=dom.window.DOMParser;
globalThis.XMLSerializer=dom.window.XMLSerializer;
after(()=>dom.window.close());

const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeNs='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNs='http://schemas.openxmlformats.org/package/2006/relationships';
function xlsx(rows){
 const files={
  'xl/workbook.xml':`<workbook xmlns="${sheetNs}" xmlns:r="${officeNs}"><sheets><sheet name="Реализация" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${officeNs}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${sheetNs}"><sheetData>${rows}</sheetData></worksheet>`
 };
 return zipSync(Object.fromEntries(Object.entries(files).map(([name,value])=>[name,strToU8(value)])));
}

const workbook=xlsx(`
 <row r="1"><c r="A1" t="inlineStr"><is><t>Реализация товаров с 1.11.2026 по 30.11.2026</t></is></c></row>
 <row><c t="inlineStr"><is><t>SKU</t></is></c><c r="C2" t="inlineStr"><is><t>Реализовано на сумму, руб.</t></is></c>
  <c t="inlineStr"><is><t>Возвращено на сумму, руб.</t></is></c></row>
 <row r="3"><c><v>1001</v></c><c r="C3"><v>152</v></c><c><v>23.45</v></c></row>
 <row><c><v>1002</v></c><c r="C5"><v>50</v></c><c><v>0</v></c></row>
 <row><c t="inlineStr"><is><t>Итого</t></is></c><c r="C6"><v>202</v></c><c><v>23.45</v></c></row>`);

test('Ozon restores missing XLSX cell references while honoring explicit columns and row gaps',async()=>{
 const file=new Blob([workbook]);
 await assert.rejects(readSheet(file),/null.*split/);
 const rows=await readOzonSheet(file);
 assert.deepEqual(rows[1],['SKU',null,'Реализовано на сумму, руб.','Возвращено на сумму, руб.']);
 assert.deepEqual(rows[2],[1001,null,152,23.45]);
 assert.deepEqual(rows[3],[null,null,null,null]);
 assert.deepEqual(rows[4],[1002,null,50,0]);
 assert.deepEqual(parseOzonNpdSheet(rows,npdMonth('2026-11')),{amount:17855,sales:20200,returns:2345});
});

test('Ozon reads an XLSX inside a ZIP and reports HTML or corrupt downloads separately',async()=>{
 const file=new Blob([zipSync({'Ozon/Отчёт.xlsx':workbook,'readme.txt':strToU8('fixture')},{level:0})]);
 const rows=await readOzonSheet(file);
 assert.deepEqual(rows[2],[1001,null,152,23.45]);
 await assert.rejects(readOzonSheet(new Blob(['<!doctype html><title>Страница ошибки</title>'])),/веб-страница/);
 await assert.rejects(readOzonSheet(new Blob([workbook.subarray(0,20)])),/Архив отчёта Ozon не открывается/);
 await assert.rejects(readOzonSheet(new Blob([zipSync({'one.xlsx':workbook,'two.xlsx':workbook})])),/несколько файлов XLSX/);
});
