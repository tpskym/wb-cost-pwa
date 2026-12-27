const labels={verified:'Проверено',saved:'Сохранено',error:'Ошибка',stopped:'Остановлено',download:'Скачивание запрошено',unknown:'Нет подтверждения'};
export function showBackupResult({mode,items,archive,verification=false,at=Date.now(),onDismiss}){
 const saved=items.filter(item=>item.state==='saved').length;
 const failed=items.some(item=>item.state==='error');
 const download=items.some(item=>item.state==='download');
 const title=verification?(failed?'Архив не прошёл проверку':items[0].state==='verified'?'Архив проверен':'Проверка остановлена'):saved===items.length?'Копия сохранена':saved?'Копия сохранена частично':
  failed?'Не удалось создать копию':download?'Файл подготовлен':'Выгрузка не подтверждена';
 const dialog=document.createElement('dialog');
 dialog.className='product-category-dialog backup-result';
 dialog.setAttribute('aria-labelledby','backup-result-title');
 dialog.setAttribute('closedby','none');
 dialog.oncancel=e=>e.preventDefault();
 dialog.innerHTML='<div class="backup-result-meta"><span></span><time></time></div>'+
  '<h2 id="backup-result-title" tabindex="-1" autofocus></h2><div class="backup-result-rows"></div>'+
  '<p hidden></p><button type="button" class="backup-result-close">Закрыть</button>';
 dialog.querySelector('h2').textContent=title;
 dialog.querySelector('span').textContent=mode;
 const now=new Date(at),time=dialog.querySelector('time');
 time.dateTime=now.toISOString();
 time.textContent=now.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'medium'});
 for(const {name,state,detail} of items){
  const row=document.createElement('div');
  row.dataset.result=state;
  row.innerHTML='<strong></strong><b></b>';
  row.querySelector('strong').textContent=name;
  row.querySelector('b').textContent=labels[state];
  if(detail){
   const text=document.createElement('span');text.textContent=detail;row.append(text);
  }
  dialog.querySelector('.backup-result-rows').append(row);
 }
 const notes=[];
 if(archive){
  const size=archive.zip.size,power=size>=2**30?3:size>=2**20?2:size>=1024?1:0;
  const amount=(size/1024**power).toLocaleString('ru-RU',{maximumFractionDigits:2});
  notes.push('Товаров в архиве — '+archive.count+' · '+amount+[' Б',' КиБ',' МиБ',' ГиБ'][power]);
  if(archive.unavailablePhotos)notes.push('Без сохранённого фото — '+archive.unavailablePhotos);
 }
 if(download)notes.push('Проверьте завершение скачивания в загрузках браузера.');
 if(notes.length){
  const summary=dialog.querySelector('p');summary.textContent=notes.join('\n');summary.hidden=false;
 }
 dialog.querySelector('button').onclick=()=>{onDismiss?.();dialog.close();dialog.remove();};
 document.body.append(dialog);
 dialog.showModal();
}

// Keep only a receipt. Provider error strings can include private URLs.
const receiptKey='workshop-cloud-receipt-v1';
let current;
function readReceipt(){
 try{
  const data=JSON.parse(localStorage.getItem(receiptKey));
  if(data && Number.isFinite(data.at) && Number.isFinite(new Date(data.at).getTime()) &&
   typeof data.mode==='string' && Array.isArray(data.items) && data.items.length &&
   data.items.every(i=>i && ['Google Drive','Яндекс Диск'].includes(i.name) &&
    ['saved','error','unknown'].includes(i.state)))return data;
 }catch{}
}
function storeReceipt(data){
 current=data;
 try{localStorage.setItem(receiptKey,JSON.stringify(data));}catch{}
}
export function rememberCloudResult({mode,items,archive}){
 const receipt={mode,at:Date.now(),pending:true,items:items.map(({name,state})=>({name,state}))};
 if(archive)receipt.archive={count:archive.count,modelCount:archive.modelCount,
  unavailablePhotos:archive.unavailablePhotos,zip:{size:archive.zip.size}};
 storeReceipt(receipt);
 return receipt;
}
function openReceipt(data,original){
 const items=original??data.items.map(({name,state})=>({name,state,detail:
  state==='saved'?'Размер и SHA-256 архива проверены.'+(Number.isInteger(data.archive?.modelCount)?' Моделей — '+data.archive.modelCount+'.':''):
  state==='error'?'Ошибка при выгрузке. Проверьте копию на диске.':
  'Завершение не подтверждено. Проверьте файл на диске перед повторной выгрузкой.'}));
 showBackupResult({mode:data.mode,items,at:data.at,archive:data.archive?.zip?data.archive:null,onDismiss(){
  const latest=readReceipt();
  if(latest && latest.at!==data.at)return;
  storeReceipt({...data,pending:false});
 }});
}
export function bindCloudResult(){
 const panel=document.querySelector('[data-cloud-receipt]');
 const data=current??readReceipt();
 if(!panel||!data)return;
 panel.querySelector('p').textContent='Последняя выгрузка в облако · '+new Date(data.at).toLocaleString('ru-RU')+
  ' · '+data.mode+' · '+data.items.map(i=>i.name+' — '+labels[i.state]).join(' · ');
 panel.querySelector('button').onclick=()=>openReceipt(data);
 panel.hidden=false;
}
export function showCloudResult(report){
 const data=rememberCloudResult(report);
 openReceipt(data,report.items);
 bindCloudResult();
}
export function restoreCloudResult(){
 const data=readReceipt();
 if(data?.pending)openReceipt(data);
}
