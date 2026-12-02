import readSheet from 'read-excel-file';
import {FlateErrorCode,strFromU8,strToU8,unzipSync,zipSync} from 'fflate';

export {readSheet};

const cellReference=/^([A-Z]+)([1-9]\d*)$/u;
const sheetPath=/^xl\/worksheets\/[^/]+\.xml$/iu;
const missingWorkbook='"xl/_rels/workbook.xml.rels" file not found';
const maxWorkbookSize=30*1024*1024;

function columnName(column){
 let name='';
 while(column>0){
  column--;
  name=String.fromCharCode(65+column%26)+name;
  column=Math.floor(column/26);
 }
 return name;
}

function restoreCellReferences(source){
 const document=new DOMParser().parseFromString(source,'application/xml');
 const sheetData=document.getElementsByTagNameNS('*','sheetData')[0];
 if(!sheetData)return null;
 const rows=[...sheetData.children].filter(row=>row.localName==='row');
 const cells=rows.map(row=>[...row.children].filter(cell=>cell.localName==='c'));
 if(!cells.some(row=>row.some(cell=>!cell.getAttribute('r'))))return null;
 const invalidReference='В XLSX Ozon не удалось определить положение ячеек.';
 let previousRow=0;
 for(const [index,row] of rows.entries()){
  const firstAddress=cells[index].find(cell=>cell.getAttribute('r'))?.getAttribute('r');
  const rowNumber=Number(row.getAttribute('r')||cellReference.exec(firstAddress)?.[2]||previousRow+1);
  if(!Number.isInteger(rowNumber)||rowNumber<=previousRow||rowNumber>1048576)throw Error(invalidReference);
  let column=0;
  for(const cell of cells[index]){
   const address=cell.getAttribute('r');
   if(address){
    const parts=cellReference.exec(address);
    const position=parts&&[...parts[1]].reduce((number,letter)=>number*26+letter.charCodeAt(0)-64,0);
    if(!parts||Number(parts[2])!==rowNumber||position<=column||position>16384)throw Error(invalidReference);
    column=position;
   }else{
    if(++column>16384)throw Error(invalidReference);
    cell.setAttribute('r',columnName(column)+rowNumber);
   }
  }
  previousRow=rowNumber;
 }
 return new XMLSerializer().serializeToString(document);
}

async function readOzonArchive(bytes,allowWrapper){
 if(bytes[0]!==0x50||bytes[1]!==0x4b||bytes[2]!==3||bytes[3]!==4){
  const prefix=new TextDecoder().decode(bytes.subarray(0,512)).trimStart();
  if(/^<(?:!doctype\s+html|html|head|body)\b/iu.test(prefix))throw Error('Вместо XLSX получена веб-страница. Загрузите XLSX из кабинета через «Документы и импорт».');
  throw Error('Файл Ozon имеет другой формат. Для расчёта нужен закрывающий отчёт XLSX.');
 }
 const input=bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer;
 try{return await readSheet(input);}
 catch(error){
  if(error.code===FlateErrorCode.InvalidZipData||error.code===FlateErrorCode.UnexpectedEOF){
   throw Error('Архив отчёта Ozon не открывается. Загрузите файл ещё раз.');
  }
  if(allowWrapper&&error.message.startsWith(missingWorkbook)){
   let count=0;
   const files=unzipSync(bytes,{filter:entry=>{
    if(!/\.xlsx$/iu.test(entry.name))return false;
    if(++count>1)throw Error('В архиве Ozon несколько файлов XLSX. Импортируйте нужный отчёт отдельно.');
    if(entry.originalSize>maxWorkbookSize)throw Error('XLSX внутри архива Ozon больше 30 МБ.');
    return true;
   }});
   const sheets=Object.values(files);
   if(sheets.length!==1)throw Error('В архиве Ozon ожидается один файл XLSX с закрывающим отчётом.');
   return readOzonArchive(sheets[0],false);
  }
  if(!(error instanceof TypeError)||!error.message.includes('split'))throw error;
  const files=unzipSync(bytes);
  let repaired=false;
  for(const [name,data] of Object.entries(files)){
   if(!sheetPath.test(name))continue;
   const source=restoreCellReferences(strFromU8(data));
   if(source===null)continue;
   files[name]=strToU8(source);
   repaired=true;
  }
  if(!repaired)throw error;
  return readSheet(zipSync(files).buffer);
 }
}

export async function readOzonSheet(file){
 return readOzonArchive(new Uint8Array(await file.arrayBuffer()),true);
}
