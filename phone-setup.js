const projectStore='workshop-android-project-v1'
const encoder=new TextEncoder()
const b64=data=>btoa(Array.from(new Uint8Array(data),n=>String.fromCharCode(n)).join(''))
export function mobileProject(data){
 if(data?.private_key||data?.type==='service_account')throw Error('Закрытый ключ сервера для этой операции не подходит.')
 const info=data?.project_info,c=data?.client?.find?.(c=>c?.client_info?.android_client_info?.package_name==='ru.tpskym.workshop')
 const app=c?.client_info?.mobilesdk_app_id,api=c?.api_key?.[0]?.current_key,sender=info?.project_number,id=info?.project_id
 if(![app,api,sender,id].every(x=>typeof x==='string'&&x.length>0&&x.length<256)||!/^\d{1,20}$/.test(sender)||!app.startsWith('1:'+sender+':android:')||!/^[a-z][a-z0-9-]{4,29}$/.test(id))throw Error('Выберите google-services.json для Android-приложения «Мастерская».')
 return {project_info:{project_id:id,project_number:sender},client:[{client_info:{mobilesdk_app_id:app,android_client_info:{package_name:'ru.tpskym.workshop'}},api_key:[{current_key:api}]}]}
}
export async function makeInvitation(keys,ads,project){
 const {wbToken='',ozonClient='',ozonKey=''}=keys
 if(!wbToken&&!ozonClient||!!ozonClient!==!!ozonKey)throw Error('Сначала сохраните доступы WB или Ozon в «Мастерской».')
 const credentials={type:'workshop-api-credentials',version:1,wbToken,ozonClient,ozonKey}
 if(ads?.id&&ads.secret)credentials.ozonPerformance={id:ads.id,secret:ads.secret}
 const payload=encoder.encode(JSON.stringify({credentials,firebase:mobileProject(project),created:Date.now()}))
 if(payload.length>60000)throw Error('Слишком большой набор доступов.')
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
 let code=''
 while(code.length<20){
  const n=crypto.getRandomValues(new Uint16Array(1))[0]
  if(n<60000)code+=String(n%10000).padStart(4,'0')
 }
 const type='workshop-setup-v1'
 const secret=await crypto.subtle.importKey('raw',encoder.encode(code),'PBKDF2',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},secret,{name:'AES-GCM',length:256},false,['encrypt'])
 const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(type)},key,payload)
 return {code,file:{type,salt:b64(salt),iv:b64(iv),box:b64(box)}}
}
export function phoneSetupDialog(keys,ads){
 if(document.querySelector('.phone-setup'))return
 const dialog=document.createElement('dialog')
 dialog.className='product-category-dialog phone-setup'
 dialog.setAttribute('aria-labelledby','phone-setup-title')
 dialog.innerHTML=`<h2 id="phone-setup-title">Подключить Android</h2>
 <p data-services></p><p data-project></p>
 <input type="file" accept=".json,application/json" hidden>
 <div data-before><button type="button" data-load>Выбрать google-services.json</button>
 <button type="button" data-create>Создать файл подключения</button></div>
 <div data-result hidden><strong>Код для телефона и сервера</strong>
 <output></output><p>Запишите код отдельно. Не отправляйте его вместе с файлом. После закрытия окна код исчезнет.</p>
 <p>Отправьте файл себе. На телефоне выберите «Поделиться → Мастерская», введите код и отправьте ответ себе. Сохраните ответ на Mac и нажмите «Принять ответ телефона».</p>
 <button type="button" data-share>Поделиться файлом</button>
 <button type="button" data-download>Скачать файл</button>
 <button type="button" data-reply>Принять ответ телефона</button></div>
 <p role="status"></p><button type="button" data-close>Закрыть</button>`
 const find=s=>dialog.querySelector(s),status=find('[role=status]'),load=find('[data-load]'),create=find('[data-create]'),input=find('input')
 let project,file,url
 try{project=mobileProject(JSON.parse(localStorage.getItem(projectStore)))}catch{}
 const update=()=>{
  find('[data-services]').textContent='В файл войдут '+[keys.wbToken&&'WB',keys.ozonClient&&'Ozon Seller',ads?.id&&ads.secret&&'Ozon Performance','Firebase'].filter(Boolean).join(', ')+'. Срок подключения — 24 часа.'
  find('[data-project]').textContent=project?'Проект Firebase · '+project.project_info.project_id:'Один раз выберите клиентский файл Firebase на Mac. Для следующих телефонов он сохранится в этом браузере.'
  load.textContent=project?'Сменить проект Firebase':'Выбрать google-services.json'
  create.disabled=!project
 }
 load.onclick=()=>input.click()
 input.onchange=async()=>{
  const selected=input.files[0];input.value=''
  if(!selected)return
  try{
   if(selected.size>128000)throw Error()
   project=mobileProject(JSON.parse(await selected.text()))
   update();status.textContent=''
   try{localStorage.setItem(projectStore,JSON.stringify(project))}catch{status.textContent='При следующем подключении выберите файл снова.'}
  }catch{status.textContent='Проверьте google-services.json для «Мастерской». Закрытый ключ сервера здесь не нужен.'}
 }
 create.onclick=async()=>{
  create.disabled=load.disabled=true
  try{
   const result=await makeInvitation(keys,ads,project)
   if(!dialog.open)return
   file=new File([JSON.stringify(result.file)],'workshop-setup.json',{type:'application/json'})
   find('output').textContent=result.code.match(/.{4}/g).join(' ')
   find('[data-share]').hidden=!navigator.canShare?.({files:[file]})
   find('[data-before]').hidden=true;find('[data-result]').hidden=false;status.textContent=''
  }catch(e){status.textContent=e.message;create.disabled=load.disabled=false}
 }
 find('[data-share]').onclick=async()=>{try{await navigator.share({files:[file]})}catch(e){if(e.name!=='AbortError')status.textContent='Скачайте файл и отправьте его как документ.'}}
 find('[data-download]').onclick=()=>{
  const a=document.createElement('a');url??=URL.createObjectURL(file)
  a.href=url;a.download=file.name;a.click()
 }
 find('[data-reply]').onclick=()=>{location.href='workshop-server://pair'}
 find('[data-close]').onclick=()=>dialog.close()
 dialog.onclose=()=>{if(url)URL.revokeObjectURL(url);dialog.remove()}
 update();document.body.append(dialog);dialog.showModal()
}
