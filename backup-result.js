const labels={verified:'Проверено',saved:'Сохранено',error:'Ошибка',stopped:'Остановлено',download:'Скачивание запрошено',unknown:'Нет подтверждения'};
export function showBackupResult({mode,items,archive,verification=false}){
 const saved=items.filter(item=>item.state==='saved').length;
 const failed=items.some(item=>item.state==='error');
 const download=items.some(item=>item.state==='download');
 const title=verification?(failed?'Архив не прошёл проверку':items[0].state==='verified'?'Архив проверен':'Проверка остановлена'):saved===items.length?'Копия сохранена':saved?'Копия сохранена частично':
  failed?'Не удалось создать копию':download?'Файл подготовлен':'Выгрузка остановлена';
 const dialog=document.createElement('dialog');
 dialog.className='product-category-dialog backup-result';
 dialog.setAttribute('aria-labelledby','backup-result-title');
 dialog.setAttribute('closedby','none');
 dialog.oncancel=e=>e.preventDefault();
 dialog.innerHTML='<div class="backup-result-meta"><span></span><time></time></div>'+
  '<h2 id="backup-result-title"></h2><div class="backup-result-rows"></div>'+
  '<p hidden></p><button type="button" class="backup-result-close" autofocus>Закрыть</button>';
 dialog.querySelector('h2').textContent=title;
 dialog.querySelector('span').textContent=mode;
 const now=new Date(),time=dialog.querySelector('time');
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
 dialog.querySelector('button').onclick=()=>{dialog.close();dialog.remove();};
 document.body.append(dialog);
 dialog.showModal();
}
