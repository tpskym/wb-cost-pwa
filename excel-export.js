import {makeZip} from './zip-store.js?v=0.2.574';

const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006';
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const style={text:0,integer:2,number:3,percent:4,date:5};
const styles=`<styleSheet xmlns="${main}">
 <numFmts count="1"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/></numFmts>
 <fonts count="2">
  <font><sz val="11"/><color rgb="FF253E35"/><name val="Calibri"/></font>
  <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
 </fonts>
 <fills count="3">
  <fill><patternFill patternType="none"/></fill>
  <fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FF3B614D"/><bgColor indexed="64"/></patternFill></fill>
 </fills>
 <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
 <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
 <cellXfs count="6">
  <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
  <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
  ${[3,4,10,164].map(id=>`<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}
 </cellXfs>
 <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function escape(value){
 return String(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'')
  .replace(/_x(?=[0-9a-f]{4}_)/gi,token=>'_x005F_'+token.slice(1))
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}

function columnId(n){
 let id='';
 while(n>0){
  n--;
  id=String.fromCharCode(65+n%26)+id;
  n=Math.floor(n/26);
 }
 return id;
}

// Never infer a formula or number from a seller-provided name, SKU or ID.
function textCell(ref,value,index=0){
 if(String(value).length>32767)throw Error('Слишком длинный текст в ячейке '+ref);
 return `<c r="${ref}" s="${index}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}

function cell(ref,type,value){
 if(value==null)return '';
 if(type==='text')return textCell(ref,value);
 if(type==='date'){
  const time=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==value||value<'1900-03-01')
   throw Error('Некорректная дата в ячейке '+ref);
  // Excel's 1900 calendar includes a fictitious leap day before 1 March.
  value=time/86400000+25569;
 }
 if(!Number.isFinite(value)||type==='integer'&&!Number.isSafeInteger(value))
  throw Error('Некорректное число в ячейке '+ref);
 return `<c r="${ref}" s="${style[type]}"><v>${value}</v></c>`;
}

function worksheet({columns,rows}){
 if(!columns.length||columns.length>16384||rows.length>1048575)throw Error('Размер листа выходит за пределы Excel.');
 const ids=columns.map((_,i)=>columnId(i+1));
 const range='A1:'+ids.at(-1)+(rows.length+1);
 const widths=columns.map(({label,type='text',width},i)=>{
  if(!Object.hasOwn(style,type))throw Error('Неизвестный тип столбца Excel.');
  const size=width??Math.min(42,Math.max(type==='text'?24:15,String(label).length+5));
  if(!Number.isFinite(size)||size<=0||size>255)throw Error('Некорректная ширина столбца Excel.');
  return `<col min="${i+1}" max="${i+1}" width="${size}" customWidth="1"/>`;
 });
 const header=columns.map(({label},i)=>textCell(ids[i]+'1',label,1)).join('');
 const chunks=[declaration,`<worksheet xmlns="${main}"><dimension ref="${range}"/>
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <cols>${widths.join('')}</cols><sheetData><row r="1" ht="36" customHeight="1">${header}</row>`];
 let chunk='';
 for(const [i,row] of rows.entries()){
  if(!Array.isArray(row)||row.length!==columns.length)throw Error('Неверное количество столбцов в строке '+(i+2));
  chunk+='<row r="'+(i+2)+'">'+columns.map(({type='text'},j)=>cell(ids[j]+(i+2),type,row[j])).join('')+'</row>';
  if(chunk.length>=262144){chunks.push(new Blob([chunk]));chunk='';}
 }
 chunks.push(chunk,`</sheetData><autoFilter ref="${range}"/></worksheet>`);
 return new Blob(chunks);
}

export async function excelWorkbook(sheets){
 if(!sheets.length)throw Error('Нет листов для выгрузки.');
 const entries=[],names=new Set();
 const xml=(name,body)=>entries.push({name,blob:new Blob([declaration,body])});
 const relation=(id,type,target)=>`<Relationship Id="rId${id}" Type="${office}/${type}" Target="${target}"/>`;
 const relations=(path,body)=>xml(path,`<Relationships xmlns="${pkg}/relationships">${body}</Relationships>`);
 const override=(path,type)=>`<Override PartName="/xl/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`;
 let tabs='',links='',types='';
 for(const [i,sheet] of sheets.entries()){
  const {name}=sheet,id=i+1,path='worksheets/sheet'+id+'.xml';
  if(!name?.trim()||name.length>31||/[\\/\[\]*?:\x00-\x1f]|^'|'$/.test(name)||names.has(name.toLowerCase()))
   throw Error('Недопустимое или повторяющееся имя листа Excel.');
  names.add(name.toLowerCase());
  tabs+=`<sheet name="${escape(name)}" sheetId="${id}" r:id="rId${id}"/>`;
  links+=relation(id,'worksheet',path);
  types+=override(path,'worksheet');
  entries.push({name:'xl/'+path,blob:worksheet(sheet)});
 }
 xml('[Content_Types].xml',`<Types xmlns="${pkg}/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${override('workbook.xml','sheet.main')}${override('styles.xml','styles')}${types}</Types>`);
 relations('_rels/.rels',relation(1,'officeDocument','xl/workbook.xml'));
 xml('xl/workbook.xml',`<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${tabs}</sheets></workbook>`);
 relations('xl/_rels/workbook.xml.rels',links+relation(sheets.length+1,'styles','styles.xml'));
 xml('xl/styles.xml',styles);
 const zip=await makeZip(entries);
 return zip.slice(0,zip.size,mime);
}
