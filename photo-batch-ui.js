import {checkPhotoOrder,previewMatch} from './gallery-update.js?v=0.2.567';
import {actionIcon,confirmAction} from './listing-fields.js?v=0.2.392';
import {fullGallery,galleryOrder,mapPhotos,diskClient,galleryClient} from './photo-batch.js?v=0.2.565';

const key='workshop-marketplace-keys-v1';
const legacy='workshop-yandex-disk-photos';
const readKeys=()=>JSON.parse(localStorage.getItem(key)||'{}');
let session='';
try{
 const saved=readKeys();
 session=saved.yandexDiskToken||localStorage.getItem(legacy)||'';
 if(session&&localStorage.getItem(legacy)){
  checkDiskToken(session);
  localStorage.setItem(key,JSON.stringify({...saved,yandexDiskToken:session}));
  localStorage.removeItem(legacy);
 }
}catch{}
export function checkDiskToken(token){
 if(typeof token!=='string'||!token||token.length>8192||!/^[!-~]+$/.test(token))throw Error('Неверный формат токена Яндекс Диска');
 return token;
}
export const currentDisk=()=>session;
export function saveDisk(token,persist=true){
 checkDiskToken(token);
 if(persist)localStorage.setItem(key,JSON.stringify({...readKeys(),yandexDiskToken:token}));
 else if(session)removeSavedDisk();
 session=token;
}
function removeSavedDisk(){
 const saved=readKeys();
 delete saved.yandexDiskToken;
 if(Object.keys(saved).length)localStorage.setItem(key,JSON.stringify(saved));
 else localStorage.removeItem(key);
 localStorage.removeItem(legacy);
}
export function forgetDisk(){session='';try{removeSavedDisk();}catch{}}
export function mountDiskAccess(panel){
 const box=panel.ownerDocument.createElement('fieldset');
 box.className='packaging-group';
 box.innerHTML=`<legend>Яндекс Диск для Ozon</legend>
 <p>Откройте <a target="_blank" rel="noopener noreferrer" href="https://yandex.ru/dev/disk/poligon/">Полигон Яндекса</a>, получите OAuth-токен Диска и вставьте его сюда. Нужны чтение, запись и публикация файлов.</p>
 <label>OAuth-токен Яндекс Диска<input id="pb-token" type="password" autocomplete="off" aria-label="Токен Яндекс Диска" placeholder="Вставьте токен Диска"></label>
 <div class="file-actions"><button type="button" id="pb-connect">Проверить и подключить</button><button type="button" id="pb-clear">Забыть токен</button></div>
 <p role="status" id="pb-account"></p>
 <p>Токен переносится вместе с ключами WB и Ozon через «Поделиться токенами». В резервные копии он не входит.</p>`;
 const keep=panel.querySelector('#remember-api-keys');
 (keep?.closest('label')||panel.querySelector('.api-key-transfer')).before(box);
 const $=id=>box.querySelector('#pb-'+id);
 const saved=()=>{try{return !!session&&readKeys().yandexDiskToken===session;}catch{return false;}};
 if(keep&&saved())keep.checked=true;
 const account=()=>{
  $('token').placeholder=session?'Токен скрыт · для замены введите новый':'Вставьте токен Диска';
  $('account').textContent=session?(saved()?'Токен сохранён в браузере':'Токен действует до перезагрузки'):'Диск не подключён';
 };
 account();
 $('clear').onclick=()=>{forgetDisk();$('token').value='';account();};
 $('connect').onclick=async()=>{
  const token=$('token').value.trim().replace(/^OAuth\s+/i,'')||session;
  box.disabled=true;
  const apply=panel.querySelector('#api-save-keys');
  if(apply)apply.disabled=true;
  $('account').textContent='Проверяем доступ…';
  try{
   const data=await diskClient(token).test();
   if(!box.isConnected)return;
   saveDisk(token,!!keep?.checked);
   $('token').value='';account();
   $('account').textContent='Подключено · '+(data.user?.display_name||'Яндекс Диск')+(saved()?' · сохранено в браузере':' · до перезагрузки');
  }catch(error){$('account').textContent=error.message+(session?' Действующий токен не изменён.':'');}
  finally{box.disabled=false;if(apply)apply.disabled=false;}
 };
 return ()=>{$('token').value='';account();};
}
export function attachPhotos(panel,products,credentials,onOpenSettings=()=>{}){
 const launch=panel.ownerDocument.createElement('button');
 launch.type='button';
 launch.textContent='Заменить фотографии';
 launch.onclick=()=>openPhotos(products(),credentials(),panel.ownerDocument,onOpenSettings);
 panel.prepend(launch);
}
function openPhotos(products,keys,document,onOpenSettings){
 const dialog=document.createElement('dialog');
 dialog.className='photo-batch';
 dialog.setAttribute('aria-label','Замена фотографий');
 dialog.innerHTML=`
 <div class="pb-line"><h2>Замена фотографий</h2><button id="pb-close">Закрыть</button></div>
 <fieldset>
 <div class="pb-line"><label><input type="checkbox" id="pb-wb"> Wildberries</label>
 <label><input type="checkbox" id="pb-oz"> Ozon</label></div>
 <div class="pb-line"><span id="pb-account"></span><button type="button" id="pb-settings">API и доступы ↗</button></div>
 <label>Товары<select id="pb-product" class="ui-select"></select></label>
 <div id="pb-drive" hidden style="overflow-wrap:anywhere"><div class="pb-line"><button type="button" id="pb-inspect">Проверить фото на Диске</button><button type="button" id="pb-trash" hidden>В корзину Диска</button></div><p role="status" id="pb-inventory"></p><details id="pb-hashes" hidden><summary>Размеры и контрольные суммы</summary><div id="pb-list"></div></details></div>
 <div class="pb-source">
  <button type="button" class="file-button" id="pb-pick" aria-describedby="pb-hint">${actionIcon('upload')}<span id="pb-caption"></span></button>
  <span id="pb-selection" role="status"></span>
  <button type="button" id="pb-reset" hidden>Сбросить выбор</button>
 </div>
 <p id="pb-hint"></p>
 <input type="file" id="pb-dir" webkitdirectory multiple aria-label="Папка с артикулами">
 <input type="file" id="pb-files" accept=".png,.jpg,.jpeg" multiple aria-label="Слайды">
 <button type="button" id="pb-check" disabled>Сверить с площадками</button>
 <p>Чтобы увеличить галерею, выберите полный комплект от 001 без пропусков. Он заменит все прежние фото и добавит новые в конец. Номер в имени файла подсказывает позицию фото. Перед заменой сверьте её с каждой площадкой. Видео в нумерацию не входят.</p>
 </fieldset>
 <p role="status" id="pb-message"></p><div id="pb-preview"></div>
 <div id="pb-approval" hidden><p id="pb-summary"></p>
 <p id="pb-docs" hidden>Если для товара не нужны разрешительные документы, отметьте в карточке WB «Документы, подтверждающие безопасность, не требуются».</p>
 <label><input type="checkbox" id="pb-agree"> Проверил артикулы, номера и фотографии</label>
 <button id="pb-send" disabled>Подтвердить замену</button></div>
 <button hidden id="pb-refresh">Проверить результат ещё раз</button>`;
 document.body.append(dialog);
 const $=id=>dialog.querySelector('#pb-'+id);
 const options=$('product'),field=dialog.querySelector('fieldset'),urls=[];
 const group=label=>{
  const section=document.createElement('optgroup');section.label=label;options.append(section);return section;
 };
 const add=(name,value,parent=options)=>parent.append(new document.defaultView.Option(name,value));
 const items=products.filter(p=>p.sku?.trim());
 add('Все артикулы из выбранной папки','all');
 const groups=[...new Set(items.map(p=>p.productGroup).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
 if(groups.length){
  const list=group('Группы товаров');
  for(const name of groups)add(name,'group:'+name,list);
 }
 // Keep original item indices, even when grouping changes the display order.
 const sections=new Map(groups.map(name=>[name,group('Артикулы · '+name)]));
 if(items.some(p=>!p.productGroup))sections.set('',group(groups.length?'Без группы':'Отдельные товары'));
 items.forEach((p,i)=>add(p.sku+' · '+(p.name||''),String(i),sections.get(p.productGroup||'')));
 let rows=[],client,busy=false;
 const message=text=>$('message').textContent=text;
 $('account').textContent=session?'Яндекс Диск · токен введён':'Яндекс Диск для Ozon не подключён';
 $('settings').onclick=()=>{
  dialog.close();
  onOpenSettings();
  document.querySelector('#pb-token')?.focus();
 };
 let diskPlan=null;
 const source=()=>$('dir').hidden?$('files'):$('dir');
 $('pick').onclick=()=>source().click();
 function reset(){
  urls.splice(0).forEach(url=>URL.revokeObjectURL(url));
  rows=[];message('');$('preview').replaceChildren();$('approval').hidden=$('refresh').hidden=true;
  $('agree').checked=false;$('send').disabled=true;
  const single=/^\d+$/.test(options.value);
  $('dir').hidden=single;$('files').hidden=!single;
  const files=source().files,count=files.length;
  $('caption').textContent=single?'Выбрать фотографии':'Выбрать папку';
  $('hint').textContent=single?'Выберите файлы JPG или PNG с номером в начале имени.':'Выберите общую папку. Внутри неё для каждого артикула должна быть своя подпапка с его названием.';
  const label=count?(single?files[0].name:files[0].webkitRelativePath?.split('/')[0]||'Папка'):'';
  $('selection').textContent=count?label+' · файлов: '+count:(single?'Фото не выбраны':'Папка не выбрана');
  $('reset').hidden=!count;
  const cleanup=single&&!count&&$('oz').checked&&!$('wb').checked;
  if(cleanup)$('hint').textContent='Для удаления без замены сразу нажмите «Сверить с площадками». Для замены выберите файлы с номерами.';
  diskPlan=null;$('drive').hidden=!(single&&$('oz').checked&&!$('wb').checked&&session);$('trash').hidden=$('hashes').hidden=true;$('inventory').textContent='';$('list').replaceChildren();
  $('check').disabled=!cleanup&&(!count||!($('wb').checked||$('oz').checked));
 }
 field.oninput=field.onchange=reset;
 $('reset').onclick=options.onchange=()=>{$('files').value=$('dir').value='';reset();};
 reset();
 dialog.onclose=()=>{reset();dialog.remove();};
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 $('close').onclick=()=>dialog.close();
 const run=fn=>async()=>{
  if(busy)return;
  busy=field.disabled=$('close').disabled=$('refresh').disabled=true;
  try{await fn();}catch(e){message(e.message);}
  finally{busy=field.disabled=$('close').disabled=$('refresh').disabled=false;}
 };

 function diskReport(plan){
  diskPlan=plan;
  $('trash').hidden=!plan.files.length;
  $('inventory').textContent=plan.sku+' · Фото Мастерской на Диске — '+plan.files.length+'. Остальные объекты — '+plan.other+'.';
  $('hashes').hidden=!plan.files.length;
  $('list').replaceChildren(...plan.files.map(f=>{
   const line=document.createElement('p');
   line.textContent='№ '+f.name.slice(0,3)+' · '+f.size+' Б · '+(f.sha256||f.md5);
   return line;
  }));
 }
 $('inspect').onclick=run(async()=>{
  reset();
  if($('drive').hidden)return;
  message('Проверяем папку на Яндекс Диске…');
  diskReport(await diskClient(session).inventory(items[Number(options.value)].sku.trim()));
  message('');
 });
 $('trash').onclick=run(async()=>{
  const plan=diskPlan;
  if($('drive').hidden||!plan?.files.length||plan.sku!==items[Number(options.value)].sku.trim())return;
  const ok=await confirmAction('В корзину Диска попадут все фото Мастерской в папке /Мастерская/Ozon/'+plan.sku+' ('+plan.files.length+' шт.). Временные ссылки могут перестать работать. Видео и другие файлы останутся на месте.',{title:'Переместить фотографии в корзину?',accept:'Переместить в корзину',document});
  if(!ok||plan!==diskPlan)return;
  reset();
  diskReport(await diskClient(session).trashPhotos(plan,(n,total)=>message('Перенос в корзину · '+n+' из '+total)));
  message(diskPlan.files.length?'Проверьте оставшиеся фотографии':'В корзину перемещено фото — '+plan.files.length);
 });
 function image(url,alt){
  const img=document.createElement('img');img.alt=alt;img.referrerPolicy='no-referrer';img.src=url;
  return img;
 }
 function show(row){
  const block=document.createElement('section'),title=document.createElement('strong');
  title.textContent=row.market.toUpperCase()+' · '+row.sku+' · ID '+row.before.id;
  block.append(title);
  const strip=document.createElement('div');
  strip.className='pb-strip';
  row.before.images.forEach((url,i)=>{
   const tile=document.createElement('a');
   tile.href=url;tile.target='_blank';tile.rel='noopener noreferrer';
   tile.append(image(url,'Фото '+(i+1)),'№ '+(i+1));
   strip.append(tile);
  });
  block.append(strip);
  if(row.initial||row.expand){
   const limit=row.market==='ozon'?50:30;
   row.valid=!row.before.images360?.length&&fullGallery(row.before,row.changes,limit);
   for(const {file,number} of row.changes){
    const line=document.createElement('div'),url=URL.createObjectURL(file);
    urls.push(url);line.className='pb-line';
    line.append('Фото № '+number,image(url,'Будет'),file.name);
    block.append(line);
   }
   row.status=document.createElement('p');
   row.status.textContent=row.before.images360?.length?'Загрузка остановлена для защиты фото 360°':row.valid&&row.expand?'Полная замена и расширение · было '+row.before.images.length+' · станет '+row.changes.length+' фото':row.valid?'Пустая галерея '+row.market.toUpperCase()+' · первая загрузка':'Нужны номера от 01 подряд, до '+limit+' фото';
   block.append(row.status);$('preview').append(block);
   return;
  }
  const controls=[],final=document.createElement('div');
  row.remove=[];
  if(row.market==='ozon'){
   final.className='pb-strip';
   strip.classList.add('pb-gallery');
   Array.from(strip.children).forEach((tile,i)=>{
    const cell=document.createElement('div'),label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';
    input.setAttribute('aria-label','Удалить фото '+(i+1)+' · '+row.sku);
    input.onchange=()=>{
     row.remove=Array.from(strip.querySelectorAll('input')).flatMap((el,n)=>el.checked?[n+1]:[]);
     validate();
    };
    tile.replaceWith(cell);label.append(input,' Удалить');cell.append(tile,label);
   });
   block.append('Итоговый порядок',final);
  }
  const validate=()=>{
   const occupied=new Set();
   let valid=true;
   for(const {change,old} of controls){
    const src=row.before.images[change.number-1];
    if(!src||occupied.has(change.number))valid=false;
    occupied.add(change.number);
    old.replaceChildren(src?image(src,'Было'):'Выберите фото');
   }
   Array.from(strip.children).forEach((el,i)=>el.classList.toggle('pb-mark',occupied.has(i+1)));
   row.valid=valid;
   row.status.textContent=valid?'Остальные фото сохранят свои позиции':'Выберите разные существующие позиции для всех замен';
   if(row.market==='ozon'){
    final.replaceChildren();
    try{
     const order=galleryOrder(row.before,row.changes,row.remove);
     if(row.before.images360.length)throw Error('Изменение фото заблокировано для защиты 360°');
     for(const n of order){
      const src=controls.find(c=>c.change.number===n)?.url||row.before.images[n-1];
      final.append(image(src,'Итог № '+(final.children.length+1)));
     }
     row.status.textContent='Останется фото — '+order.length+'. Первое станет обложкой.'+(row.remove.length?' Удалить № '+row.remove.join(', '):'');
    }catch(error){row.valid=false;row.status.textContent=error.message;}
    updateSummary();
   }
   $('agree').checked=false;$('send').disabled=true;
  };
  for(const change of row.changes){
   const line=document.createElement('div'),url=URL.createObjectURL(change.file);
   urls.push(url);line.className='pb-line';
   const select=document.createElement('select'),old=document.createElement('span');
   select.className='ui-select';select.setAttribute('aria-label','Заменить фото · '+row.sku+' · '+row.market+' · '+change.file.name);
   select.add(new document.defaultView.Option('Выберите фото','0'));
   row.before.images.forEach((_,i)=>select.add(new document.defaultView.Option('Фото № '+(i+1),String(i+1))));
   if(!row.before.images[change.number-1])change.number=0;
   select.value=String(change.number);
   controls.push({change,old,url});
   select.onchange=()=>{change.number=Number(select.value);validate();};
   line.append(select,old,'→',image(url,'Будет'),change.file.name);
   block.append(line);
  }
  row.status=document.createElement('p');block.append(row.status);$('preview').append(block);validate();
 }
 $('check').onclick=run(async()=>{
  reset();
  const markets=['wb','ozon'].filter(m=>$(m==='wb'?'wb':'oz').checked);
  if(!markets.length)throw Error('Выберите площадку');

  const scope=options.value,single=$('dir').hidden;
  const selection=single?[items[Number(scope)]]:items.filter(p=>scope==='all'||scope==='group:'+p.productGroup);
  const plans=single&&markets.length===1&&markets[0]==='ozon'&&!$('files').files.length
   ?[{sku:selection[0].sku.trim(),changes:[]}]:mapPhotos($(single?'files':'dir').files,selection,single);
  const disk=diskClient(session);
  client=galleryClient(keys,disk);
  const comparePhotos=typeof createImageBitmap==='function';
  const errors=[],state=new Map(markets.map(m=>[m,'ожидание']));
  const progress=()=>message(Array.from(state,([m,value])=>m.toUpperCase()+' · '+value).join(' — '));
  await Promise.all(markets.map(async market=>{
   for(const plan of plans){
    const row={...plan,market,changes:plan.changes.map(c=>({...c}))};
    state.set(market,plan.sku);progress();
    try{
     row.before=await client.read(row);
     row.initial=!row.before.images.length;
     row.expand=!row.initial&&row.changes.length>row.before.images.length;
     rows.push(row);show(row);
     if(comparePhotos&&row.changes.length===row.before.images.length&&row.changes.every((c,i)=>c.number===i+1)){
      const note=document.createElement('p');
      const compare=(url,file,index)=>previewMatch(url,file,blob=>{
       if(!note.isConnected)return;
       const preview=URL.createObjectURL(blob);
       urls.push(preview);
       const section=note.closest('section');
       const tile=section.querySelector('.pb-strip').children[index];
       const old=section.querySelectorAll('.pb-line')[index]?.querySelector('img');
       for(const img of [tile.querySelector('img'),old])if(img)img.src=preview;
      });
      row.status.before(note);
      note.textContent='Сравнение с исходной нумерацией файлов…';
      note.textContent='По номерам файлов · '+await checkPhotoOrder(row.before.images,row.changes.map(c=>c.file),compare);
     }
    }catch(error){
     const reason=market.toUpperCase()+' · '+plan.sku+' · '+error.message;
     errors.push(reason);state.set(market,'ошибка');progress();return;
    }
   }
   state.set(market,'проверено '+plans.length);progress();
  }));
  if(errors.length)throw Error('Проверено '+rows.length+' из '+(plans.length*markets.length)+'. Отправка отключена. '+errors.join(' / '));
  if($('oz').checked&&!session&&plans.some(p=>p.changes.length))throw Error('Галереи загружены. Для отправки в Ozon подключите Яндекс Диск в разделе «API и доступы».');
  message('Проверено карточек — '+rows.length+'. Проверьте каждую пару ниже.');
  updateSummary();
  $('docs').hidden=!rows.some(r=>r.initial&&r.market==='wb');
  $('approval').hidden=false;
 });
 function updateSummary(){
  const removed=rows.reduce((n,r)=>n+(r.remove?.length||0),0);
  $('send').textContent=removed?'Подтвердить изменения и удаление ('+removed+')':rows.some(r=>r.initial||r.expand)?'Подтвердить отправку':'Подтвердить замену';
  $('summary').textContent=(removed?'Из галерей Ozon будут удалены фото — '+removed+'. ':'')+'Фотографий к отправке — '+rows.reduce((n,r)=>n+r.changes.length,0)+'. '+($('oz').checked&&rows.some(r=>r.changes.length)?'Файлы сохранятся в /Мастерская/Ozon на вашем Диске. Ozon получит временные ссылки для скачивания. ':'')+'Не закрывайте вкладку во время отправки.';
 }
 const messageText=row=>row.market.toUpperCase()+' · '+row.sku;
 $('agree').onchange=()=>{$('send').disabled=!$('agree').checked||!rows.every(r=>r.valid);};
 async function verify(){
  for(const row of rows.filter(r=>r.started)){
   try{
    const after=await client.read(row);
    const order=row.market==='ozon'?galleryOrder(row.before,row.changes,row.remove,row.expand):Array.from({length:row.initial||row.expand?row.changes.length:row.before.images.length},(_,i)=>i+1);
    const changed=new Set(row.changes.map(c=>order.indexOf(c.number)));
    const same=after.color_image===row.before.color_image&&JSON.stringify(after.images360)===JSON.stringify(row.before.images360)&&after.id===row.before.id&&after.images.length===order.length&&after.images.every((url,i)=>changed.has(i)||row.before.images[order[i]-1]===url);
    const full=same&&changed.size===order.length&&!row.remove?.length&&typeof createImageBitmap==='function';
    const result=full?await checkPhotoOrder(after.images,order.map(n=>row.changes.find(c=>c.number===n).file)):'';
    row.status.replaceChildren(row.report+' · '+(result||(!same?'Проверьте состав галереи':[...changed].every(i=>!row.before.images.includes(after.images[i]))?'Ссылки обновились. Сверьте фото':'Обновление пока не подтверждено')));
    for(const i of changed)if(after.images[i])row.status.append(' № '+(i+1),image(after.images[i],'Сейчас'));
   }catch{row.status.textContent=row.report+' · Не удалось проверить результат';}
  }
 }
 $('refresh').onclick=run(verify);
 $('send').onclick=run(async()=>{
  if(!$('agree').checked||$('approval').hidden||!rows.every(r=>r.valid))return;
  if(rows.some(row=>row.market==='ozon'&&row.changes.length)){
   message('Проверяем Яндекс Диск перед отправкой…');
   try{await diskClient(session).test();}
   catch(error){throw Error(error.message+' Изменения не отправлены.');}
   if(!$('agree').checked||!rows.every(r=>r.valid))return;
  }
  $('preview').querySelectorAll('select,input').forEach(el=>el.disabled=true);
  $('approval').hidden=true;
  let count=0;
  for(const row of rows){
   row.started=true;message('Обработка '+(count+1)+' из '+rows.length+' · '+messageText(row));
   try{
    await client.replace(row,text=>row.status.textContent=text);
    row.report='Запрос отправлен';count++;
   }catch(e){row.report='Остановлено · '+e.message+' · возможна частичная замена';row.status.textContent=row.report;break;}
   row.status.textContent=row.report;
  }
  message('Отправлено карточек — '+count+' из '+rows.length+'. Сверяем результат…');
  await verify();
  message('Отправлено карточек — '+count+' из '+rows.length+'. Площадки могут обновить фото позже. Перед повторной отправкой проверьте результат.');
  $('refresh').hidden=false;
 });
 dialog.showModal();
}
