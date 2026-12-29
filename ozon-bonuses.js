import {confirmAction} from './listing-fields.js?v=0.2.558';
// The Ozon bonus workbook sometimes declares A1 as the entire worksheet.
// Read the actual cells, retaining only campaign totals per advertising day.
export async function bonusWorkbook(file){
 const {unzipSync}=await import('./ozon-report-zip.js?v=0.2.422');
 if(file.size>8000000)throw Error('Сократите период выгрузки.');
 let size=0;
 const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter(entry){
  if(!['xl/sharedStrings.xml','xl/worksheets/sheet1.xml'].includes(entry.name))return false;
  if((size+=entry.originalSize)>16000000)throw Error('Сократите период выгрузки.');
  return true;
 }});
 function elements(name,tag){
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(files['xl/'+name+'.xml']),'application/xml');
  if(doc.querySelector('parsererror'))throw Error('Повреждён XLSX.');
  return Array.from(doc.getElementsByTagNameNS('*',tag));
 }
 const strings=files['xl/sharedStrings.xml']?elements('sharedStrings','si').map(node=>node.textContent):[];
 return bonusRows(elements('worksheets/sheet1','row').map(row=>{
  const cells=[];
  for(const cell of row.children){
   const ref=cell.getAttribute('r');
   if(!/^[A-G]\d+$/.test(ref))continue;
   const raw=cell.textContent.trim();
   cells[ref.charCodeAt(0)-65]=cell.getAttribute('t')==='s'?strings[Number(raw)]:raw;
  }
  return cells;
 }));
}

export function bonusRows(rows){
 const header=['Дата списания','ID кампании','Название кампании','Тип продвижения','Бонусы, ₽','Бонусы на товар, ₽'];
 if(!header.every((label,i)=>rows[1]?.[i]===label))throw Error('Нужна детализация расходов бонусами Ozon.');
 const days={};
 function cents(value){
  const text=String(value??'').replace(/\s/g,'').replace(',','.');
  if(!text)return 0;
  if(!/^\d{1,10}(\.\d{1,2})?$/.test(text))throw Error('Проверьте сумму бонусов.');
  return Math.round(Number(text)*100);
 }
 for(const row of rows.slice(2)){
  if(!row.some(Boolean))continue;
  const [day,id,name,,general,product]=row;
  if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||!/^\d+$/.test(id)||!name)
   throw Error('Проверьте даты и кампании.');
  const amount=cents(general)+cents(product);
  if(!String(general??'').trim()&&!String(product??'').trim())throw Error('Нет суммы бонусов.');
  days[day]??={};
  if(!amount)continue;
  const campaign=(days[day][id]??={name,amount:0});
  campaign.amount+=amount;
 }
 if(!Object.keys(days).length)throw Error('Нет расходов бонусами.');
 return days;
}

const money=n=>(n/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
const total=days=>Object.values(days).flatMap(Object.values).reduce((sum,c)=>sum+c.amount,0);

export function showBonuses(root,dates,getCredentials){
 const account=()=>String(getCredentials().ozonClient||'');
 const client=account();
 if(!client)return;
 const key='ozon-promo-bonuses-v1:'+client;
 const read=()=>JSON.parse(localStorage.getItem(key)||'{}');
 const panel=document.createElement('details');
 panel.style.overflowWrap='anywhere';
 panel.className='analytics-coverage';
 panel.innerHTML='<summary style="cursor:pointer;padding:12px 0"></summary><p>Бонусы Ozon не уменьшают прибыль. Денежные списания уже учтены в начислениях. Показаны только загруженные операции.</p><div></div><button type="button" style="min-height:44px;font-size:14px">Загрузить детализацию бонусов · XLSX</button><input type="file" accept=".xlsx" aria-label="Детализация расходов бонусами Ozon"><p role="status"></p>';
 const scroll=root.querySelector('.profit-scroll');
 if(scroll)scroll.before(panel);else root.append(panel);
 const status=panel.querySelector('[role=status]');
 function render(){
  const list=panel.querySelector('div');
  list.replaceChildren();
  const saved=read();
  const selected=Object.fromEntries(dates.filter(d=>saved[d]).sort().reverse().map(d=>[d,saved[d]]));
  const sum=total(selected);
  panel.querySelector('summary').textContent=sum?'Оплачено бонусами Ozon · '+money(sum):'Бонусы Ozon · нет загруженных операций за период';
  for(const [date,items] of Object.entries(selected))for(const [id,c] of Object.entries(items)){
   const line=document.createElement('p');
   line.textContent=date.split('-').reverse().join('.')+' · '+c.name+' № '+id+' · '+money(c.amount);
   list.append(line);
  }
 }
 try{render();}catch{panel.remove();return;}

 panel.ontoggle=()=>{if(account()!==client)panel.remove();};
 const button=panel.querySelector('button');
 button.onclick=()=>panel.querySelector('input').click();
 panel.querySelector('input').onchange=async({target})=>{
  const file=target.files[0];
  if(!file)return;
  button.disabled=target.disabled=true;
  status.textContent='Читаем отчёт…';
  try{
   const fresh=await bonusWorkbook(file);
   if(account()!==client||!panel.isConnected)return panel.remove();
   if(!await confirmAction('Кабинет Ozon '+client+' · '+money(total(fresh))+' · дней '+Object.keys(fresh).length+'. Заменить бонусные операции за представленные в файле дни? Используйте полную выгрузку всех кампаний.',{title:'Загрузить расходы бонусами Ozon?',accept:'Загрузить'})){
    status.textContent='Загрузка отменена.';return;
   }
   if(account()!==client||!panel.isConnected)return panel.remove();
   localStorage.setItem(key,JSON.stringify({...read(),...fresh}));
   render();
   status.textContent='Сохранено на этом устройстве · '+money(total(fresh))+' за весь файл.';
  }catch{status.textContent='Не удалось сохранить. Проверьте файл «Детализация расходов бонусами» Ozon и доступное место.';}
  finally{button.disabled=target.disabled=false;target.value='';}
 };
}
