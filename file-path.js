import {getFile,putFile} from './attachments.js?v=0.2.392';

const key='__device-file-path-folders-v1';
const clean=s=>s.normalize('NFC');
export function splitPath(value){
 let path=value.trim().replace(/^(['"])(.*)\1$/,'$2');
 if(/^file:/i.test(path)){
  const url=new URL(path);
  if(url.hostname||url.search||url.hash)throw Error('Нужен локальный путь к файлу.');
  path=decodeURIComponent(url.pathname);
 }else if(/^\w+:\/\//.test(path))throw Error('Вставьте путь к файлу на компьютере.');
 if(path.startsWith('/')||path.startsWith('~/'))path=path.replace(/\\([ ()'"])/g,'$1');
 else path=path.replaceAll('\\','/');
 const parts=path.split('/').filter(Boolean);
 if(!parts.length||parts.some(part=>part==='.'||part==='..'||part.includes('\0')))throw Error('Проверьте путь без переходов . и ..');
 return {parts,absolute:/^(\/|~\/|[a-z]:\/)/i.test(path)};
}
function mountPoint(path,roots){
 const {parts,absolute}=splitPath(path);
 const matches=[];
 for(const root of roots){
  const indices=parts.flatMap((part,i)=>clean(part)===clean(root.name)?[i]:[]);
  if(indices.length>1)throw Error('Имя подключённой папки повторяется. Укажите путь от неё.');
  if(indices.length)matches.push({root,parts:parts.slice(indices[0]+1),depth:indices[0]});
 }
 if(!matches.length&&!absolute&&roots.length===1)return {root:roots[0],parts};
 if(!matches.length)throw Error('Перетащите сюда папку, содержащую файл, и повторите открытие.');
 return matches.sort((a,b)=>a.depth-b.depth)[0];
}
function accepts(file,accept){
 if(!accept)return true;
 return accept.toLowerCase().split(',').some(raw=>{
  const part=raw.trim();
  return part.startsWith('.')?file.name.toLowerCase().endsWith(part):
   part.endsWith('/*')?file.type.startsWith(part.slice(0,-1)):file.type===part;
 });
}
async function fromDirectory(dir,options,files,prefix=dir.name){
 for await(const entry of dir.values()){
  if(entry.name.startsWith('.'))continue;
  const path=prefix+'/'+entry.name;
  if(entry.kind==='directory'){
   if(options.directory)await fromDirectory(entry,options,files,path);
  }else{
   const file=await entry.getFile();
   if(!accepts(file,options.accept))continue;
   if(options.directory)Object.defineProperty(file,'webkitRelativePath',{value:path});
   files.push(file);
   if(files.length>5000)throw Error('Больше 5 000 файлов. Укажите меньшую папку.');
  }
 }
}
export async function resolvePaths(text,roots,options={}){
 const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!lines.length)throw Error('Вставьте путь или перетащите файл из Finder.');
 if(lines.length>1&&(!options.multiple||options.directory))throw Error('Укажите один путь.');
 const files=[];
 let handle;
 for(const line of lines){
  const {root,parts}=mountPoint(line,roots);
  if(root.queryPermission&&await root.queryPermission({mode:'read'})!=='granted'){
   if(await root.requestPermission({mode:'read'})!=='granted')throw Error('Нет доступа. Перетащите папку ещё раз.');
  }
  handle=root;
  for(const [i,name] of parts.entries()){
   if(i<parts.length-1||options.directory)handle=await handle.getDirectoryHandle(name);
   else{
    try{handle=await handle.getFileHandle(name);}
    catch(e){
     if(!options.multiple||!['TypeMismatchError','NotFoundError'].includes(e.name))throw e;
     handle=await handle.getDirectoryHandle(name);
    }
   }
  }
  if(handle.kind==='directory'){
   if(!options.directory&&!options.multiple)throw Error('Укажите файл, а не папку.');
   await fromDirectory(handle,options,files);
  }else files.push(await handle.getFile());
 }
 return {files,handle};
}
export function supplyFiles(input,files){
 if(!input.isConnected||input.matches(':disabled'))return;
 if(!files.length)throw Error('Подходящие файлы не найдены.');
 if(!input.multiple&&files.length>1)throw Error('Нужен один файл.');
 if(files.some(file=>!accepts(file,input.accept)))throw Error('Неверный формат. Ожидается '+input.accept);
 const win=input.ownerDocument.defaultView;
 const dt=new win.DataTransfer();
 for(const file of files)dt.items.add(file);
 input.files=dt.files;
 if(input.files.length!==files.length)throw Error('Не удалось передать файлы.');
 input.dispatchEvent(new win.Event('change',{bubbles:true}));
}
const folderIcon='<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 19V5a1 1 0 0 1 1-1h6l3 3h7a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="M3 10h18"/></svg>';
const errorText=e=>({
 NotFoundError:'Файл или папка не найдены. Проверьте путь.',
 TypeMismatchError:'Проверьте, где нужен файл, а где папка.',
 NotAllowedError:'Нет доступа к папке. Перетащите её из Finder ещё раз.',
 SecurityError:'Браузер запретил доступ к папке.',
 NotReadableError:'Не удалось прочитать файл. Проверьте права доступа.'
}[e.name]||e.message);

export function installFilePaths({doc=document,pickJson}={}){
 const win=doc.defaultView;
 if(!win.DataTransfer||!win.FileSystemDirectoryHandle||!win.DataTransferItem?.prototype.getAsFileSystemHandle)return;
 const roots=[];
 const ready=getFile(key).then(record=>{roots.push(...(record?.folders||[]));}).catch(()=>{});
 const persist=()=>putFile({id:key,owner:'__device-settings',category:'file-paths',folders:[...roots]});
 async function addRoot(folder){
  await ready;
  if(folder.kind!=='directory')throw Error('Перетащите папку с нужными файлами.');
  const old=roots.find(d=>clean(d.name)===clean(folder.name));
  if(old&&!await old.isSameEntry(folder))throw Error('Другая папка с этим именем уже подключена. Отключите её в списке папок.');
  if(old)roots.splice(roots.indexOf(old),1);
  roots.push(folder);
  try{await persist();}catch{throw Error('Папка доступна только до закрытия страницы.');}
 }
 function manage(pathField){
  const dialog=doc.createElement('dialog');
  dialog.className='path-folders';
  dialog.setAttribute('aria-label','Папки для загрузки');
  dialog.innerHTML='<header><h2>Папки для загрузки</h2><button type="button" class="path-close" aria-label="Закрыть">×</button></header>'+
   '<p>Перетащите сюда папку из Finder. «Мастерская» сможет читать её файлы и подпапки на этом устройстве. После перезапуска браузер может снова попросить доступ.</p>'+
   '<div class="path-drop">Перетащите папку сюда</div><div class="path-roots"></div>'+
   '<p>В Finder нажмите ⌥⌘C, чтобы скопировать путь. Вставьте его в поле рядом с загрузкой и нажмите Enter. Несколько путей вставляйте по одному на строку.</p>'+
   '<p>Путь отсчитывается от имени подключённой папки. Если подключена одна папка, достаточно имени файла в ней.</p>'+
   '<p aria-live="polite"></p><button type="button" class="path-choose">Выбрать папку вручную…</button>';
  const list=dialog.querySelector('.path-roots'),status=dialog.querySelector('[aria-live]');
  function draw(){
   list.replaceChildren();
   for(const root of roots){
    const row=doc.createElement('div'),label=doc.createElement('strong'),remove=doc.createElement('button');
    label.textContent=root.name;remove.type='button';remove.textContent='Отключить';
    remove.onclick=async()=>{
     const i=roots.indexOf(root);if(i<0)return;
     roots.splice(i,1);
     try{await persist();status.textContent='Папка отключена. Файлы на диске сохранены.';}
     catch{roots.splice(i,0,root);status.textContent='Не удалось сохранить изменение.';}
     draw();
    };
    row.append(label,remove);list.append(row);
   }
  }
  const connect=async promise=>{
   try{await addRoot(await promise);status.textContent='Папка подключена.';}
   catch(e){if(e.name!=='AbortError')status.textContent=errorText(e);}
   draw();
  };
  const button=dialog.querySelector('.path-choose');
  button.hidden=!win.showDirectoryPicker;
  button.onclick=()=>connect(win.showDirectoryPicker({id:'workshop-file-source',mode:'read'}));
  dialog.ondragover=e=>e.preventDefault();
  dialog.ondrop=e=>{e.preventDefault();const item=e.dataTransfer.items[0];if(item?.kind==='file')connect(item.getAsFileSystemHandle());};
  dialog.querySelector('.path-close').onclick=()=>dialog.close();
  dialog.onclose=()=>{dialog.remove();pathField.focus({preventScroll:true});};
  doc.body.append(dialog);dialog.showModal();ready.then(draw);
 }
 const attached=new WeakSet();
 function mount(anchor,input){
  if(attached.has(anchor)||!input)return;
  attached.add(anchor);
  const isJson=input.id==='pick-file',isBatch=input.id==='pb-dir'||input.id==='pb-files';
  const directory=input.hasAttribute('webkitdirectory'),multi=input.multiple&&!directory;
  const label=directory?'Путь к папке':input.hasAttribute('data-design-zip')?'Путь к ZIP':input.hasAttribute('data-design-upload')?'Папка или файлы для ZIP':multi?'Пути к файлам или папке':'Путь к файлу';
  const row=doc.createElement('div');
  row.className='path-loader';
  row.innerHTML='<div class="path-entry"><textarea rows="1" autocomplete="off" spellcheck="false" autocapitalize="off" wrap="off"></textarea>'+
   '<button class="path-open" type="button">Открыть</button><button type="button" class="path-settings" title="Папки для загрузки" aria-label="Папки для загрузки">'+folderIcon+'</button></div><div aria-live="polite"></div>';
  const field=row.querySelector('textarea'),open=row.querySelector('.path-open'),status=row.lastElementChild;
  field.placeholder=label;
  field.setAttribute('aria-label',label+' · '+(input.getAttribute('aria-label')||anchor.textContent.trim().slice(0,50)||input.accept||'Загрузка'));
  field.title='Вставьте путь и нажмите Enter. Папку можно перетащить из Finder.';
  const location=anchor.closest('label')||anchor;
  location.after(row);
  let busy=false;
  const sync=()=>{
   row.hidden=isBatch&&input.hidden;
   open.disabled=field.disabled=busy||input.disabled;
  };
  sync();
  new win.MutationObserver(sync).observe(input,{attributes:true,attributeFilter:['disabled','hidden']});
  row.querySelector('.path-settings').onclick=()=>manage(field);
  const message=(s,error=false)=>{status.textContent=s;status.classList.toggle('path-error',error);};
  async function load(dropped){
   if(busy||input.matches(':disabled')||row.hidden)return;
   busy=true;sync();message('Читаю…');
   try{
    let result;
    if(dropped){
     const entries=await Promise.all(dropped);
     if(!entries.length||entries.some(e=>!e))throw Error('Перетащите локальный файл или папку.');
     if(entries.length===1&&entries[0].kind==='directory'){
      const folder=entries[0];
      await addRoot(folder);
      message('Папка «'+folder.name+'» подключена. Вставьте путь или имя файла и нажмите Enter.');
      if((multi||directory)&&!field.value)field.value=folder.name;
      return;
     }
     if(directory||entries.some(e=>e.kind!=='file'))throw Error('Перетащите одну папку.');
     result={files:await Promise.all(entries.map(e=>e.getFile())),handle:entries[0]};
    }else{
     await ready;
     result=await resolvePaths(field.value,roots,{directory,multiple:multi,accept:input.accept});
    }
    if(!row.isConnected||!input.isConnected||input.matches(':disabled')||row.hidden){message('');return;}
    if(isJson){
     if(result.files.length!==1||!result.handle.name.toLowerCase().endsWith('.json'))throw Error('Укажите один файл JSON.');
     await pickJson(result.handle);
    }else supplyFiles(input,result.files);
    field.value='';field.rows=1;message('');
   }catch(e){message(errorText(e),true);}
   finally{busy=false;sync();}
  }
  open.onclick=()=>load();
  field.onkeydown=e=>{
   if(e.key==='Escape')return;
   e.stopPropagation();
   if(e.key==='Enter'&&!e.isComposing&&!(e.shiftKey&&multi)){e.preventDefault();load();}
  };
  field.oninput=e=>{e.stopPropagation();field.rows=Math.min(4,field.value.split('\n').length);message('');};
  field.onchange=e=>e.stopPropagation();
  field.onfocus=()=>{if(!roots.length&&!status.textContent)message('Для первого доступа перетащите папку из Finder в это поле.');};
  row.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();row.classList.add('path-over');}};
  row.ondragleave=()=>row.classList.remove('path-over');
  row.ondrop=e=>{
   row.classList.remove('path-over');
   if(!e.dataTransfer.types.includes('Files'))return;
   e.preventDefault();e.stopPropagation();
   load([...e.dataTransfer.items].filter(x=>x.kind==='file').map(x=>x.getAsFileSystemHandle()));
  };
 }
 const selector='input[type=file],button[data-backup-file],#pick-file';
 function attach(node){
  if(node.matches('[data-backup-file]'))mount(node,doc.getElementById(node.dataset.backupFile));
  else if(!['import','full-import'].includes(node.id))mount(node,node);
 }
 function scan(node){
  if(node.nodeType!==1)return;
  if(node.matches(selector))attach(node);
  for(const input of node.querySelectorAll(selector))attach(input);
 }
 scan(doc.body);
 new win.MutationObserver(changes=>{
  for(const change of changes)for(const node of change.addedNodes)scan(node);
 }).observe(doc.body,{childList:true,subtree:true});
}
