import {calculateManual} from './calc.js?v=0.2.495';
import {configuredCostPrices} from './expenses.js?v=0.2.392';

// The seller article and the numeric Ozon SKU are different identifiers.
// Prefer an exact offer match on a downloaded card to historical mappings.
function cardSkus(products){
 const result=new Map();
 for(const product of products){
  const draft=product.listingDrafts?.ozon;
  if(draft?.mode!=='update')continue;
  const article=String(draft.loadedId??'').trim();
  const sku=/^https:\/\/www\.ozon\.ru\/product\/(\d{1,20})\/?$/.exec(draft.productURL)?.[1];
  if(!article||!sku)continue;
  if(!result.has(article))result.set(article,new Set());
  result.get(article).add(sku);
 }
 return result;
}

function productSkuRows(database){
 const cards=cardSkus(database.products);
 const history=new Map((database.ozonPromotion?.products??[]).map(row=>[row.id,row.performance?.lookup?.skus]));
 const counts=new Map(),owners=new Map();
 const rows=database.products.map(product=>{
  const article=product.sku.trim();
  counts.set(article,(counts.get(article)??0)+1);
  const skus=new Set(cards.get(article)??history.get(product.id)??[]);
  for(const sku of skus){
   if(!owners.has(sku))owners.set(sku,article);
   else if(owners.get(sku)!==article)owners.set(sku,null);
  }
  return {product,article,skus};
 });
 return {rows,owners,counts};
}

// The daily ledger needs identities even for products whose cost isn't filled in yet.
export function ledgerProducts(database){
 const {rows,counts,owners}=productSkuRows(database);
 return rows.map(({product,article,skus})=>({...product,sku:article,skus:article&&counts.get(article)===1?
  [...new Set([...(product.skus??[]),...[...skus].filter(id=>owners.get(id)===article)])]:[]}));
}

export function costItems(database){
 const {rows,counts,owners}=productSkuRows(database);
 const items=[];
 let partial=0;
 for(const {product,article,skus} of rows){
  if(!article||article.length>512||/[\u0000-\u001f\u007f-\u009f]/.test(article)||counts.get(article)>1)continue;
  const result=calculateManual({...product,values:{...product.values,...configuredCostPrices(database,product)}});
  const costKop=Math.round(result.cost*100);
  if(result.invalid.length||!Number.isSafeInteger(costKop)||costKop<=0)continue;
  if(result.missing.length)partial++;
  const ozonSkus=[...skus].filter(sku=>/^[1-9]\d{0,19}$/.test(sku)&&owners.get(sku)===article);
  items.push({article,costKop,ozonSkus});
 }
 return {items,partial};
}

export function androidCosts(database){
 const {items,partial}=costItems(database);
 if(!items.length)throw Error('Для выгрузки файла нужен хотя бы один товар с уникальным артикулом и положительной себестоимостью.');
 const text=JSON.stringify({format:'workshop-costs-v1',items});
 if(new TextEncoder().encode(text).length>900000)throw Error('Размер файла себестоимости превышает 900 КБ.');
 return {text,count:items.length,skipped:database.products.length-items.length,partial};
}

const money=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽':'—';
export function costReportData(products){return products.map(p=>({product:structuredClone(p),result:calculateManual(structuredClone(p))}));}
// Embed rendered pages to preserve Cyrillic fonts without external font downloads.
export function imagePagesPdf(pages){const encoder=new TextEncoder(),chunks=[],offsets=[0];let size=0;const write=data=>{const bytes=typeof data==='string'?encoder.encode(data):data;chunks.push(bytes);size+=bytes.length;},object=(id,body)=>{offsets[id]=size;write(id+' 0 obj\n');body();write('\nendobj\n');};write('%PDF-1.4\n');object(1,()=>write('<< /Type /Catalog /Pages 2 0 R >>'));object(2,()=>write('<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>'));pages.forEach((p,i)=>{const id=3+i*3;object(id,()=>write('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /PageImage '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>'));object(id+1,()=>{write('<< /Type /XObject /Subtype /Image /Width '+p.width+' /Height '+p.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+p.bytes.length+' >>\nstream\n');write(p.bytes);write('\nendstream');});const content='q 595.28 0 0 841.89 0 0 cm /PageImage Do Q';object(id+2,()=>write('<< /Length '+encoder.encode(content).length+' >>\nstream\n'+content+'\nendstream'));});const xref=size;write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(const offset of offsets.slice(1))write(String(offset).padStart(10,'0')+' 00000 n \n');write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');return new Blob(chunks,{type:'application/pdf'});}
export async function createCostReport(products,{document:doc=globalThis.document}={}){if(!products.length)throw Error('Нет товаров для отчёта');const pages=[],data=costReportData(products),stamp=new Date().toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});for(let offset=0;offset<data.length;offset+=10){const canvas=doc.createElement('canvas');canvas.width=1240;canvas.height=1754;const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,1240,1754);let y=90;const text=(value,x,size=24,color='#111111',bold=false)=>{c.font=(bold?'600 ':'')+size+'px Arial, sans-serif';c.fillStyle=color;c.fillText(String(value),x,y);};text('Себестоимость товаров',75,36,'#111111',true);y+=45;text('На одно изделие · '+stamp+' МСК',75,20,'#555555');y+=70;text('Товар / артикул',90,23,'#555555');text('Себестоимость',905,23,'#555555');y+=35;for(const {product:p,result:r} of data.slice(offset,offset+10)){c.strokeStyle='#d0d0d0';c.lineWidth=1;c.beginPath();c.moveTo(75,y-22);c.lineTo(1165,y-22);c.stroke();const wrap=(value,size,maxWidth,maxLines)=>{c.font=size+'px Arial, sans-serif';const lines=[];let line='';for(const ch of String(value)){if(c.measureText(line+ch).width>maxWidth){lines.push(line);line='';}line+=ch;}if(line)lines.push(line);for(const part of lines.slice(0,maxLines)){text(part,90,size);y+=size+7;}};const top=y;wrap(p.name||'Без названия',24,760,2);wrap(p.sku||'Артикул не задан',20,760,2);y=top;text(r.invalid.length?'Ошибка расчёта':money(r.cost),905,27,r.invalid.length?'#111111':'#111111',true);y+=35;if(r.missing.length||r.invalid.length)text(r.invalid.length?'Проверьте поля':'Частичный расчёт',905,18,'#555555');y=top+145;}y=1660;text('Частичный расчёт: незаполненные расходы не включены в итог.',75,19,'#555555');y+=35;text('Страница '+(offset/10+1)+' из '+Math.ceil(data.length/10)+' · Всего товаров: '+data.length,75,18,'#555555');const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));if(!blob)throw Error('Не удалось сформировать страницу PDF');pages.push({width:canvas.width,height:canvas.height,bytes:new Uint8Array(await blob.arrayBuffer())});await new Promise(resolve=>setTimeout(resolve,0));}return imagePagesPdf(pages);}
export async function openCostReport(products,{open=()=>window.open('about:blank','_blank'),document:doc=globalThis.document}={}){const tab=open();if(!tab)throw Error('Разрешите открытие PDF в новой вкладке');try{tab.document.title='Формирование PDF';tab.document.body.textContent='Формируем отчёт по себестоимости…';const blob=await createCostReport(products,{document:doc}),url=URL.createObjectURL(blob);tab.location.replace(url);const timer=setTimeout(()=>URL.revokeObjectURL(url),300000);timer.unref?.();return tab;}catch(error){tab.close();throw error;}}
