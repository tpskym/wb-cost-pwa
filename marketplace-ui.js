import {desktopDirect} from './relay.js?v=0.2.587';
import {videoBatch,videoPanel} from './sku-video.js?v=0.2.562';
import {updateGalleryBatch} from './gallery-update.js?v=0.2.567';
import {publishOzonBatch} from './ozon-video-batch.js?v=0.2.549';
import {diskClient} from './photo-batch.js?v=0.2.567';
import {listFiles} from './attachments.js?v=0.2.392';
import {sourceMatches} from './listing-fields.js?v=0.2.392';
import {attachPhotos,forgetDisk,mountDiskAccess,saveDisk,currentDisk,checkDiskToken} from "./photo-batch-ui.js?v=0.2.572";
import {validGoogleClientId} from './google-drive-setup.js?v=0.2.392';
import {performanceCredentials,savePerformanceCredentials} from './ozon-performance.js?v=0.2.430';
import {skuCopyButton} from './sku-copy.js?v=0.2.392';
import {mountOzonRichText} from './ozon-rich-text.js?v=0.2.392';
import {mountListingTemplates} from './listing-templates.js?v=0.2.392';
import {renderRemoteMediaLinks,addManualRichImages,loadRemoteMedia,buildRemoteMediaArchive} from './remote-media.js?v=0.2.548';
import {readOzonPrice} from './price-editor.js?v=0.2.392';
import {readWBPrice} from './wb-prices.js?v=0.2.392';
import {loadWBCreationErrors,loadWBStocks,loadOzonStocks,loadOzonQuality} from './marketplace-metrics.js?v=0.2.392';
import {actionIcon,confirmAction,categoryOf,fillOzonTypeAttribute,normalizeCategories,normalizeAttributes} from './listing-fields.js?v=0.2.392';
import {readCatalog,downloadCatalog} from './category-catalog.js?v=0.2.491';
import {mountListingEditor,disposeListingEditor} from './listing-editor.js?v=0.2.570';
import {publishWBVideo,confirmWBNoDocuments,differenceFieldEditor,editDifferenceField,listingGroupDifferences,syncLocalListingGroup,readAllWBCards,wbMergeBody,copyListingForProduct,prepareWBContent,marketRequest,uploadWBPhoto,listBody,blankListing,wbUpdateDraft,ozonUpdateDraft,prepareOzonUpdate,validateListing,redact,describeOzonRoles,ozonAccessSummary} from './marketplace-api.js?v=0.2.550';
const sharedEditSelections=new Map();
const CREDENTIALS='workshop-marketplace-keys-v1';
const marketplaceKeyNames=['wbToken','ozonKey','ozonClient'];
let credentials={wbToken:'',ozonKey:'',ozonClient:''},remember=false,selectedMarket='wb',selectedTab='cards';
try{const saved=JSON.parse(localStorage.getItem(CREDENTIALS)||'null');if(saved){for(const k of Object.keys(credentials))if(typeof saved[k]==='string')credentials[k]=saved[k];remember=true;}}catch{}
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function activateMarketplaceSettings(){selectedTab='settings';}
export function getMarketplaceCredentials(){return {...credentials};}
function storeKeys(){if(remember)localStorage.setItem(CREDENTIALS,JSON.stringify(currentDisk()?{...credentials,yandexDiskToken:currentDisk()}:credentials));else localStorage.removeItem(CREDENTIALS);}
export function parseSharedCredentials(text){
 if(typeof text!=='string'||text.length>50000)throw Error('Неверный формат ключей. Скопируйте их кнопкой «Поделиться токенами» в другом приложении «Мастерская».');
 let data;try{data=JSON.parse(text);}catch{throw Error('В буфере нет набора ключей «Мастерской».');}
 if(data?.type!=='workshop-api-credentials'||data.version!==1)throw Error('Это не набор ключей «Мастерской».');
 const result={};for(const key of marketplaceKeyNames){if(typeof data[key]!=='string'||data[key].length>20000)throw Error('Неверный формат ключей.');result[key]=data[key].trim();}
 if(data.yandexDiskToken!==undefined)result.yandexDiskToken=checkDiskToken(data.yandexDiskToken);
 if(data.googleClientId!==undefined){if(typeof data.googleClientId!=='string'||(data.googleClientId.trim()&&!validGoogleClientId(data.googleClientId)))throw Error('Неверный Google Client ID: он должен заканчиваться на .apps.googleusercontent.com');result.googleClientId=data.googleClientId.trim();}
 if(data.ozonPerformance!==undefined){
  const {id,secret}=data.ozonPerformance??{};
  if([id,secret].some(value=>typeof value!=='string'||!value.trim()||value.length>2048||/\s/.test(value.trim()))){
   throw Error('Для Ozon Performance API укажите корректные Client ID и Client Secret.');
  }
  result.ozonPerformance={id:id.trim(),secret:secret.trim()};
 }
 if(!marketplaceKeyNames.some(key=>result[key])&&!result.googleClientId&&!result.ozonPerformance&&!result.yandexDiskToken)throw Error('Набор ключей пуст.');
 if(result.ozonClient&&!/^\d+$/.test(result.ozonClient))throw Error('Ozon Client ID должен содержать только цифры.');
 return result;
}
export function serializeSharedCredentials(value){
 const bundle={type:'workshop-api-credentials',version:1,...Object.fromEntries(marketplaceKeyNames.map(key=>[key,String(value[key]||'').trim()]))};
 if(value.yandexDiskToken)bundle.yandexDiskToken=value.yandexDiskToken;
 if(value.googleClientId)bundle.googleClientId=value.googleClientId;
 if(value.ozonPerformance){
  const {id,secret}=value.ozonPerformance;
  bundle.ozonPerformance={id,secret};
 }
 const text=JSON.stringify(bundle);
 parseSharedCredentials(text);
 return text;
}
export function mountMarketplaceUI({container,product:p,owner,save,toast,lookupCost=()=>[],openCost=()=>{},initialMarket=null,lookupListing=()=>null,openListing=()=>{},autoOpenSku='',listingSources=()=>[],onCardLoaded=()=>false,onCardsListed=()=>{},listingProducts=()=>[],listingTemplates=()=>[],onCreateFromTemplate=()=>{},settingsOnly=false,onOpenSettings=()=>{},getGoogleClientId=()=>'',saveGoogleClientId=()=>{}}){
 if(['wb','ozon'].includes(initialMarket)){selectedMarket=initialMarket;selectedTab='cards';}
 disposeListingEditor();
 p.listingDrafts??={};const market=selectedMarket,draft=p.listingDrafts[market];let cursor=null,activeSearch='',loaded=[],editorController=null,editHandlers=[];
 container.innerHTML=`<h2>Карточки WB и Ozon · API</h2><p>Источник данных WB и Ozon</p><section class="backup-mode-guide"><strong data-source-state aria-live="polite">${desktopDirect()?'Напрямую с WB и Ozon':'Через сервер Mac и Firebase'}</strong>
 <p>Прямой доступ действует только в этом браузере. Включайте его для сверки и изменения данных на площадках.</p>
 <button type="button" class="queue-button" data-change-market-source>${desktopDirect()?'Вернуться к Firebase':'Забирать из маркетплейсов'}</button>
 </section><p> Ключи не входят в экспорт базы. Изменения на площадке отправляются только отдельной кнопкой после подтверждения.</p><p id="api-status" role="status">${market==='wb'?(credentials.wbToken?'Токен WB введён. Доступ ещё не проверен.':'Введите токен WB в разделе ключей.'):(credentials.ozonKey?'Ключ Ozon введён. Доступ ещё не проверен.':'Введите Client-Id и ключ Ozon в разделе ключей.')}</p><div class="tabs marketplace-tabs" role="tablist" aria-label="Работа с API"><button role="tab" id="api-tab-cards" aria-controls="api-cards-panel" data-api-tab="cards">Карточки</button><button role="tab" id="api-tab-settings" aria-controls="api-settings-panel" data-api-tab="settings">Настройки API</button></div><section id="api-settings-panel" role="tabpanel" aria-labelledby="api-tab-settings" hidden><h3>Ключи доступа</h3><details class="token-guide"><summary>Как получить ключи и какие права выбрать</summary><h4>Wildberries</h4><ol><li>В кабинете WB Partners откройте настройки → «Интеграции по API» и создайте персональный токен для ручной интеграции.</li><li>Выберите категории <strong>«Контент»</strong> — карточки, характеристики, фотографии и ошибки создания; <strong>«Маркетплейс»</strong> — заказы, склады продавца и остатки FBS; <strong>«Статистика»</strong> — заказы, выкупы; <strong>«Аналитика»</strong> — остатки на складах WB; <strong>«Цены и скидки»</strong> — получение и изменение цены отдельным API.</li><li>Для создания и редактирования карточек нужен доступ на изменение. Для заказов и остатков достаточно чтения.</li><li>Скопируйте токен в поле WB ниже и нажмите «Применить ключи».</li></ol><h4>Ozon</h4><ol><li>В Ozon Seller откройте настройки → Seller API и создайте API-ключ или измените роли существующего.</li><li>Отметьте роли из таблицы ниже. Для редактирования нужна полная роль <strong>Product</strong> — она также нужна для подробных цен и отправки цен через API.</li><li>Укажите <strong>Client-Id</strong> и <strong>API-Key</strong> ниже, нажмите «Применить ключи», затем «Проверить права ключа Ozon».</li></ol><table><thead><tr><th>Роль Ozon</th><th>Для чего нужна</th></tr></thead><tbody><tr><td>Product</td><td>Чтение, создание и редактирование карточек, фото и сведения об ошибках</td></tr><tr><td>Description Category</td><td>Категории, типы, характеристики и значения справочников</td></tr><tr><td>Stocks</td><td>Остатки и резерв</td></tr><tr><td>Posting FBS read-only</td><td>Чтение заказов FBS</td></tr><tr><td>Posting FBO</td><td>Чтение заказов FBO</td></tr><tr><td>Admin read only</td><td>Чтение остатков FBO по складам</td></tr><tr><td>Rating</td><td>Контент-рейтинг — качество заполнения карточки</td></tr><tr><td>Barcode</td><td>Генерация штрихкодов для существующих товаров Ozon</td></tr></tbody></table><p class="tax-help">Выберите роли для используемых функций. Для заказов нужны Posting FBS read-only и Posting FBO, для чтения остатков FBO — Admin read only. Для редактирования карточек также нужна Product. Роли Stocks, Rating и Barcode нужны для остатков, контент-рейтинга и генерации штрихкодов. Проверка прав отдельно показывает доступ к карточкам, заказам и складам.</p><p class="tax-help">Если после изменения прав Ozon выдал новый ключ, замените его в приложении и снова нажмите «Применить ключи».</p></details><p class="tax-help">WB: карточки — «Контент», заказы и остатки FBS — «Маркетплейс», отчёты о продажах — «Статистика», остатки FBW — «Аналитика», цены — «Цены и скидки». Ozon: Product и Description Category для карточек, Stocks для остатков, Rating для контент-рейтинга, Barcode для генерации штрихкодов.</p><div class="form-grid"><label>API-токен WB · Контент, Маркетплейс, Статистика, Цены и скидки<input id="wb-api-token" type="password" autocomplete="off" placeholder="${credentials.wbToken?'Токен введён · для замены введите новый':'Вставьте токен WB'}"></label><label>Client-Id Ozon<input id="ozon-client" autocomplete="off" value="${escape(credentials.ozonClient)}"></label><label>API-ключ Ozon<input id="ozon-api-key" type="password" autocomplete="off" placeholder="${credentials.ozonKey?'Ключ введён · для замены введите новый':'Вставьте API-ключ Ozon'}"></label></div><label class="remember-keys"><input id="remember-api-keys" type="checkbox" ${remember?'checked':''}> Сохранить ключи в этом браузере · WB, Ozon и Яндекс Диск</label><p class="tax-help">Без сохранения ключи действуют до закрытия или перезагрузки вкладки. При сохранении они остаются только в хранилище этого сайта на устройстве; используйте личный профиль браузера. В GitHub и резервные архивы приложения ключи не включаются.</p><div class="file-actions"><button id="api-save-keys">Применить ключи</button><button id="api-forget-keys">Удалить все ключи с устройства</button></div><fieldset class="packaging-group api-key-transfer"><legend>Перенести ключи на другое устройство</legend><p>Скопируйте одним набором сохранённые доступы WB, Ozon Seller API, Ozon Performance API, Яндекс Диска и Google Client ID. В буфер обмена попадут ключи в открытом виде.</p><div class="file-actions"><button type="button" id="api-share-keys">Поделиться токенами · копировать</button><button type="button" id="api-paste-keys">Вставить токены из буфера</button></div><label>Набор ключей<textarea id="api-transfer-text" rows="3" autocomplete="off" spellcheck="false" placeholder="Если браузер не разрешил чтение буфера, вставьте сюда скопированный набор"></textarea></label><div class="file-actions"><button type="button" id="api-import-keys">Проверить и сохранить токены</button></div><p id="api-transfer-status" role="status" aria-live="polite"></p></fieldset><div class="file-actions"><button id="api-test">Проверить доступ WB</button><button id="api-test-ozon">Проверить доступ Ozon</button><button id="api-ozon-roles">Проверить права ключа Ozon</button></div><p class="tax-help">Для добавления новых деталей на свои склады FBS: WB — доступ «Маркетплейс» с правом записи; Ozon — роль Product с правом изменения остатков. Минимальные и нормальные остатки хранятся только в приложении.</p><pre id="api-ozon-roles-result" aria-live="polite"></pre><fieldset class="packaging-group"><legend>Справочники категорий</legend><p>Скачайте категории один раз для каждой площадки. Поиск и выбор категории остаются в карточке. Характеристики загружаются отдельно при её заполнении.</p>${[['wb','Wildberries'],['ozon','Ozon']].map(([key,title])=>`<div class="catalog-setting"><h3>${title}</h3><p id="settings-catalog-${key}" role="status">Проверяю локальный справочник…</p><button data-download-catalog="${key}">Скачать / обновить все категории ${title}</button></div>`).join('')}</fieldset></section><section id="api-cards-panel" role="tabpanel" aria-labelledby="api-tab-cards"><div class="file-actions"><label>Площадка<select id="api-market"><option value="wb" ${market==='wb'?'selected':''}>Wildberries</option><option value="ozon" ${market==='ozon'?'selected':''}>Ozon</option></select></label></div><fieldset class="packaging-group"><legend>Существующие карточки</legend><div class="file-actions card-list-toolbar"><label>Артикул продавца или поиск WB<input id="api-search" value="" placeholder="Оставьте пустым для списка"></label><button id="api-list">Найти по артикулу</button><button id="api-list-all">Загрузить все мои карточки</button><button id="api-next" disabled>Следующие 100</button></div>${market==='wb'?'<button id="api-merge-cards">Объединить варианты в одну карточку WB</button><p class="tax-help">Для разных цветов одного товара. Сначала создайте карточки и дождитесь их появления на WB.</p>':''}<div id="api-cards"></div><div id="api-creation-errors" role="status"></div></fieldset><fieldset class="packaging-group"><legend>Черновик для ${market==='wb'?'WB':'Ozon'}</legend><p>Можно создать новый черновик из товара или загрузить существующую карточку. Для обновления передаются все её данные. Категория и обязательные характеристики проверяются площадкой.</p><div class="file-actions"><button id="api-new">Новая карточка на ${market==='wb'?'ВБ':'Ozon'} из себестоимости</button><button id="api-copy-from-card">Заполнить из другой карточки ${market==='wb'?'ВБ':'Ozon'}</button></div><div id="listing-template-controls"></div><div id="api-draft-editor"></div></fieldset><div class="file-actions"><button id="api-check-status">${market==='wb'?'Проверить ошибки создания WB':'Проверить последнюю загрузку Ozon'}</button></div><div id="api-response" role="status"></div></section>`;
 const $=selector=>container.querySelector(selector),report=message=>{$('#api-status').textContent=message;};
 let running=false;const run=fn=>async()=>{if(running)return;running=true;const status=$('#api-status');const buttons=[...container.querySelectorAll('button,select')],disabled=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);try{await fn();}catch(e){report(redact(e.message,credentials));}finally{running=false;buttons.forEach((button,i)=>{button.disabled=disabled[i];});if(status===$('#api-status')){$('#api-next').disabled=!cursor;}}};
 const request=(operation,body)=>marketRequest(market,operation,credentials,body);
 if(!settingsOnly){
  const doc=container.ownerDocument,clips=videoPanel(doc,market);
  $('#api-draft-editor').before(clips);
  const input=clips.querySelector('input'),status=clips.querySelector('[role=status]');
  clips.querySelector('button').onclick=run(async()=>{
   const selection=input.files;
   const active=()=>{if(!clips.isConnected||selection!==input.files)throw Error('Проверьте выбор роликов заново');};
   status.textContent='';
   const progress=text=>status.append(doc.createElement('br'),text);
   try{
    await videoBatch({market,files:[...selection],request,active,progress,
     confirm:message=>confirmAction(message,{document:doc,title:'Загрузить видео по артикулам?',accept:'Загрузить видео'}),
     publish:(sku,change)=>diskClient(currentDisk()).publish(sku,change),
     upload:(id,file)=>uploadWBPhoto(credentials,id,1,file)});
   }catch(error){progress('Остановлено. '+redact(error.message,credentials));throw error;}
  });
 }
 if(!settingsOnly){
  const doc=container.ownerDocument,panel=doc.createElement('details');
  panel.className='gallery-update';
  panel.innerHTML=`<summary>Обновить карточки и сравнить фото · ${market==='wb'?'WB':'Ozon'}</summary>
   <p>В каждой папке артикула нужны файл update.json, папка «До» с прежними фотографиями и «Фото» с новыми. Нумерация с 001.jpg. Для Ozon добавьте «Ozon/Видеообложка.mp4» и «Ozon/Образец цвета.jpg».</p>
   ${market==='ozon'?'<p>Для замены главного фото, образца и видеообложки задайте в update.json поле mode со значением «cover» и число текущих фото в count. В папках «До» и «Фото» оставьте только 001.jpg. Общий ролик не выбирайте.</p><p>Чтобы заменить только ролик Ozon, выберите MP4 и папку одного артикула с update.json. Укажите mode «movie» и точное название прежнего видео в movieTitle. При совпадении нескольких названий отправка остановится.</p>':''}
   <p>Проверим артикул, ID и порядок фотографий по изображениям. Если галерея отличается, отправка остановится. Проверьте содержимое пакета до подтверждения. Не повторяйте отправку до проверки результата.</p>
   <label>Папка товаров<input type="file" webkitdirectory multiple><output>Папка не выбрана</output></label>
   <label>Общий ролик MP4<input type="file" accept="video/mp4,.mp4"><output>Файл не выбран</output></label>
   <button type="button">Сравнить фотографии</button><div role="status" aria-live="polite"></div>`;
  $('#api-draft-editor').before(panel);
  const [folder,movie]=panel.querySelectorAll('input'),status=panel.querySelector('[role=status]');
  const [picked,clip]=panel.querySelectorAll('output');
  folder.onchange=()=>{picked.textContent=folder.files.length?folder.files[0].webkitRelativePath.split('/')[0]+' · файлов: '+folder.files.length:'Папка не выбрана';};
  movie.onchange=()=>{clip.textContent=movie.files[0]?.name||'Файл не выбран';};
  panel.querySelector('button').onclick=run(async()=>{
   const files=folder.files,video=movie.files[0];
   const active=()=>{if(!panel.isConnected||files!==folder.files||video!==movie.files[0])throw Error('Форма изменилась. Выберите пакет заново.');};
   const progress=text=>status.append(doc.createElement('br'),text);
   status.textContent='Сверяю галереи…';
   try{
    const disk=market==='ozon'?diskClient(currentDisk()):null;
    await updateGalleryBatch({market,files:[...files],video,request,active,progress,
     confirm:async message=>{const ok=await confirmAction(message,{document:doc,title:'Обновить карточки?',accept:'Обновить карточки'});if(!ok)progress('Отменено');return ok;},
     publish:(sku,change)=>disk.publish(sku,change),
     upload:(id,n,file)=>uploadWBPhoto(credentials,id,n,file)});
   }catch(error){progress('Остановлено. '+redact(error.message,credentials));throw error;}
  });
 }
 if(market==='wb'&&!settingsOnly){
  const doc=container.ownerDocument,panel=doc.createElement('details');
  panel.className='wb-video-batch';
  panel.innerHTML=`<summary>Одно видео для нескольких карточек WB</summary>
   <p>Ролик заменит прежнее видео в каждой выбранной карточке. После обработки проверьте результат на WB.</p>
   <label>Артикулы продавца, по одному в строке<textarea rows="4"></textarea></label>
   <label>Видео MP4<input type="file" accept="video/mp4,.mp4"><output>Файл не выбран</output></label>
   <button type="button">Проверить список WB</button><div role="status" aria-live="polite"></div>`;
  $('#api-draft-editor').before(panel);
  const input=panel.querySelector('input'),list=panel.querySelector('textarea'),status=panel.querySelector('[role=status]');
  input.onchange=()=>{panel.querySelector('output').textContent=input.files[0]?.name||'Файл не выбран';};
  panel.querySelector('button').onclick=run(async()=>{
   const articles=list.value,file=input.files[0];
   const active=()=>{if(!panel.isConnected||articles!==list.value||file!==input.files[0])throw Error('Форма изменилась. Проверьте список заново.');};
   const progress=text=>status.append(doc.createElement('br'),text);
   status.textContent='Проверяю карточки WB…';
   try{
    await publishWBVideo({articles,file,request,active,progress,
     confirm:async message=>{const ok=await confirmAction(message,{document:doc,title:'Загрузить видео на WB?',accept:'Загрузить видео'});status.textContent=ok?'':'Отменено';return ok;},
     upload:(id,video)=>uploadWBPhoto(credentials,id,1,video)});
   }catch(error){progress('Остановлено. '+redact(error.message,credentials));throw error;}
  });
 }
 if(market==='ozon'&&!settingsOnly){
  const panel=container.ownerDocument.createElement('details');
  panel.className='ozon-video-batch';
  panel.innerHTML=`<summary>Новые карточки с двумя видео</summary>
   <p>Подготовьте новые черновики без медиа. Выберите общую папку с подпапками по артикулам. В каждой нужны «Фото» с нумерованными снимками и «Ozon/Видеообложка.mp4». Можно добавить «Ozon/Образец цвета.jpg».</p>
   <label>Папка товаров<input type="file" webkitdirectory multiple></label>
   <label>Общий ролик для всех товаров<input type="file" accept="video/mp4,.mp4"></label>
   <button type="button">Проверить пакет Ozon</button>
   <div role="status" aria-live="polite"></div>`;
  $('#api-draft-editor').before(panel);
  const [folder,movie]=panel.querySelectorAll('input'),status=panel.querySelector('[role=status]');
  panel.querySelector('button').onclick=run(async()=>{
   status.textContent='Проверяем файлы и артикулы…';
   const active=()=>{if(!panel.isConnected)throw Error('Раздел закрыт');};
   try{
    await publishOzonBatch({files:[...folder.files],video:movie.files[0],products:listingProducts(),request,disk:diskClient(currentDisk()),active,
     confirm:async message=>{active();const ok=await confirmAction(message,{document:container.ownerDocument});status.textContent=ok?'':'Отменено';return ok;},
     progress:message=>{status.append(container.ownerDocument.createElement('br'),message);save();}});
   }catch(error){status.append(container.ownerDocument.createElement('br'),'Остановлено. '+redact(error.message,credentials));throw error;}
  });
 }
 function activateTab(tab){if(tab==='settings'&&!settingsOnly){onOpenSettings();return;}selectedTab=tab;for(const key of ['cards','settings']){const active=key===tab;const panel=$('#api-'+key+'-panel');if(panel)panel.hidden=!active;const button=$('#api-tab-'+key);button.classList.toggle('selected',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}if(tab==='cards')editorController?.refreshCatalog?.();}
 container.querySelectorAll('[data-api-tab]').forEach(button=>{button.onclick=()=>activateTab(button.dataset.apiTab);button.onkeydown=event=>{if(['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();const next=selectedTab==='cards'?'settings':'cards';activateTab(next);$('#api-tab-'+next).focus();}};});
 const catalogRevisions={wb:0,ozon:0};
 for(const key of ['wb','ozon']){const target=$('#settings-catalog-'+key),revision=catalogRevisions[key];readCatalog(key).then(catalog=>{if(target!==$('#settings-catalog-'+key)||catalogRevisions[key]!==revision)return;target.textContent=catalog?`Сохранено на устройстве: ${catalog.rows.length}. Обновлено ${new Date(catalog.updatedAt).toLocaleString('ru-RU')}.`:'Справочник ещё не скачан.';}).catch(error=>{if(target===$('#settings-catalog-'+key))target.textContent='Не удалось открыть справочник: '+error.message;});}
 container.querySelectorAll('[data-download-catalog]').forEach(button=>button.onclick=run(async()=>{const key=button.dataset.downloadCatalog,target=$('#settings-catalog-'+key);catalogRevisions[key]++;target.classList.remove('catalog-error');target.textContent='Скачиваю полный справочник…';try{const catalog=await downloadCatalog(key,credentials,count=>{if(target===$('#settings-catalog-'+key))target.textContent='Скачано категорий: '+count+'…';});if(target!==$('#settings-catalog-'+key))return;target.textContent=`Сохранено на устройстве: ${catalog.rows.length}. Обновлено ${new Date(catalog.updatedAt).toLocaleString('ru-RU')}.`;await editorController?.refreshCatalog?.();report('Справочник '+key.toUpperCase()+' сохранён. Можно перейти во вкладку «Карточки».');}catch(error){if(target===$('#settings-catalog-'+key)){target.classList.add('catalog-error');target.textContent='Не удалось загрузить справочник. '+redact(error.message,credentials)+' Прежняя копия не изменена.';}throw error;}}));
 $('#api-ozon-roles').onclick=run(async()=>{const target=$('#api-ozon-roles-result');try{const result=await marketRequest('ozon','roles',credentials,{});const summary=ozonAccessSummary(result);target.textContent=summary+'\n\n'+describeOzonRoles(result)+'\n\nДля справочника категорий нужен доступ к /v1/description-category/tree. Для характеристик — /v1/description-category/attribute. Для изменения карточек — /v3/product/import. Для генерации баркодов — роль Barcode и метод /v1/barcode/generate.';report(summary);}catch(error){target.textContent=redact(error.message,credentials);throw error;}});
 let refreshDisk;
 $('#api-save-keys').onclick=()=>{
  const token=$('#pb-token')?.value.trim().replace(/^OAuth\s+/i,'')||currentDisk();
  if(token)try{checkDiskToken(token);}catch(error){report(error.message);return;}
  const old=credentials,oldRemember=remember;
  try{
   const next={...credentials};
   for(const [id,key] of [['wb-api-token','wbToken'],['ozon-client','ozonClient'],['ozon-api-key','ozonKey']]){
    const value=$('#'+id).value.trim();
    if(value)next[key]=value;
   }
   credentials=next;remember=$('#remember-api-keys').checked;
   const previous=localStorage.getItem(CREDENTIALS);
   storeKeys();
   try{if(token)saveDisk(token,remember);}
   catch(error){
    if(previous===null)localStorage.removeItem(CREDENTIALS);
    else localStorage.setItem(CREDENTIALS,previous);
    throw error;
   }
   refreshDisk?.();
   $('#wb-api-token').value='';$('#ozon-api-key').value='';
   report(remember?'Ключи сохранены только в этом браузере.':'Ключи применены до закрытия или перезагрузки вкладки.');
  }catch{credentials=old;remember=oldRemember;report('Не удалось сохранить ключи. Проверьте настройки хранения браузера.');}
 };
 const transferStatus=message=>{$('#api-transfer-status').textContent=message;toast(message);};
 const browserWindow=container.ownerDocument.defaultView;
 const importKeys=text=>{
  const incoming=parseSharedCredentials(text),next={...credentials};
  const hasMarketplaceKeys=marketplaceKeyNames.some(key=>incoming[key]);
  for(const key of marketplaceKeyNames)if(incoming[key])next[key]=incoming[key];
  const previous=hasMarketplaceKeys?localStorage.getItem(CREDENTIALS):null;
  const previousPerformance=incoming.ozonPerformance?performanceCredentials(browserWindow):null;
  let marketplaceSaved=false,performanceSaved=false;
  try{
   if(hasMarketplaceKeys){
    const storedDisk=JSON.parse(previous||'{}').yandexDiskToken;
    localStorage.setItem(CREDENTIALS,JSON.stringify(storedDisk?{...next,yandexDiskToken:storedDisk}:next));
    marketplaceSaved=true;
   }
   if(incoming.ozonPerformance){
    savePerformanceCredentials(browserWindow,incoming.ozonPerformance);
    performanceSaved=true;
   }
   if(incoming.googleClientId)saveGoogleClientId(incoming.googleClientId);
   if(incoming.yandexDiskToken)saveDisk(incoming.yandexDiskToken);
  }catch(error){
   if(performanceSaved)savePerformanceCredentials(browserWindow,previousPerformance);
   if(marketplaceSaved){
    if(previous===null)localStorage.removeItem(CREDENTIALS);
    else localStorage.setItem(CREDENTIALS,previous);
   }
   throw error;
  }
  if(marketplaceSaved){
   credentials=next;
   remember=true;
   $('#remember-api-keys').checked=true;
   $('#ozon-client').value=credentials.ozonClient;
   $('#wb-api-token').value='';
   $('#ozon-api-key').value='';
  }
  if(incoming.yandexDiskToken){
   $('#remember-api-keys').checked=true;
   refreshDisk?.();
  }
  $('#api-transfer-text').value='';
  transferStatus('✓ Ключи сохранены на этом устройстве.'+
   (incoming.yandexDiskToken?' Токен Яндекс Диска сохранён.':'')+
   (performanceSaved?' Доступ к Ozon Performance API сохранён.':'')+
   (incoming.googleClientId?' Google Client ID тоже сохранён. Google Drive можно подключить в разделе «Бэкап».':''));
 };
 $('#api-share-keys').onclick=async()=>{
  try{
   const value={...credentials,googleClientId:getGoogleClientId(),yandexDiskToken:$('#pb-token')?.value.trim().replace(/^OAuth\s+/i,'')||currentDisk()};
   const ozonPerformance=performanceCredentials(browserWindow);
   if(ozonPerformance.id&&ozonPerformance.secret)value.ozonPerformance=ozonPerformance;
   for(const [id,key] of [['wb-api-token','wbToken'],['ozon-client','ozonClient'],['ozon-api-key','ozonKey']]){
    if($('#'+id).value.trim())value[key]=$('#'+id).value.trim();
   }
   await navigator.clipboard.writeText(serializeSharedCredentials(value));
   $('#api-share-keys').textContent='✓ Токены скопированы';
   transferStatus('Токены скопированы в буфер обмена. Вставьте их в «Мастерскую» на нужном устройстве.');
  }catch(error){transferStatus(error.message||'Не удалось скопировать токены.');}
 };
 $('#api-paste-keys').onclick=async()=>{try{const text=await navigator.clipboard.readText();importKeys(text);}catch(error){$('#api-transfer-text').focus();transferStatus(error.name==='NotAllowedError'||error instanceof TypeError?'Браузер не разрешил чтение буфера. Вставьте набор в поле и нажмите «Проверить и сохранить токены».':error.message);}};
 $('#api-import-keys').onclick=()=>{try{importKeys($('#api-transfer-text').value);}catch(error){transferStatus(error.message);}};
 $('#api-forget-keys').onclick=()=>{forgetDisk();credentials={wbToken:'',ozonKey:'',ozonClient:''};remember=false;try{localStorage.removeItem(CREDENTIALS);}catch{}mountMarketplaceUI({container,product:p,owner,save,toast,lookupCost,openCost,lookupListing,openListing,listingSources,onCardLoaded,onCardsListed,listingProducts,listingTemplates,onCreateFromTemplate,settingsOnly,onOpenSettings,getGoogleClientId,saveGoogleClientId});};
 $('#api-market').onchange=()=>{selectedMarket=$('#api-market').value;mountMarketplaceUI({container,product:p,owner,save,toast,lookupCost,openCost,lookupListing,openListing,listingSources,onCardLoaded,onCardsListed,listingProducts,listingTemplates,onCreateFromTemplate,settingsOnly,onOpenSettings,getGoogleClientId,saveGoogleClientId});};
 for(const [id,key] of [['api-test','wb'],['api-test-ozon','ozon']])$('#'+id).onclick=run(async()=>{await marketRequest(key,'list',credentials,listBody(key));report('Доступ к чтению '+key.toUpperCase()+' подтверждён. Право записи проверится при отправке.');});
 async function loadPreviews(){if(market!=='ozon')return '';try{await loadOzonListPreviews(loaded,request);return '';}catch(error){return ' · Не удалось загрузить фото и статусы: '+redact(error.message,credentials);}}
 async function loadMetrics(){
 for(const card of loaded){card.stockSummary='Остаток: не получен';card.qualitySummary=market==='wb'?'Качество WB: оценка недоступна в подключённом API':'Качество: не получено';card.creationErrorSummary='Ошибки создания: не проверены';}
 const errorsTarget=$('#api-creation-errors');errorsTarget.textContent='Проверяю остатки, ошибки и качество…';
 const stock=async()=>{try{if(market==='wb')await loadWBStocks(loaded,request);else await loadOzonStocks(loaded,request);}catch(error){for(const card of loaded)card.stockSummary='Остаток: '+redact(error.message,credentials);}};
 const errors=async()=>{try{if(market==='wb'){const entries=await loadWBCreationErrors(request);errorsTarget.textContent=entries.length?'Ошибки создания WB:\n'+entries.map(e=>(e.article?e.article+': ':'')+e.message).join('\n'):'Ошибок создания нет · проверено WB';for(const card of loaded){const own=entries.filter(e=>e.article.split(', ').includes(card.vendorCode));card.creationErrorSummary=own.length?'Ошибка создания: '+own.map(e=>e.message).join('; '):'Ошибок создания нет';}}else{errorsTarget.textContent='';for(const card of loaded)card.creationErrorSummary=Array.isArray(card.errors)?(card.errors.length?'Ошибки создания: '+card.errors.map(e=>typeof e==='string'?e:e.message||e.description||e.code||JSON.stringify(e)).join('; '):card.statuses?.is_failed?'Ошибка обработки карточки: '+(card.statuses.status_description||card.statuses.status_name||'подробности не переданы Ozon'):'Ошибок создания нет'):'Ошибки создания: Ozon не вернул сведения';}}catch(error){errorsTarget.textContent='Ошибки создания не проверены: '+redact(error.message,credentials);}};
 const quality=async()=>{if(market!=='ozon')return;try{await loadOzonQuality(loaded,request);}catch(error){for(const card of loaded)card.qualitySummary='Качество: '+redact(error.message,credentials);}};
 await Promise.allSettled([stock(),errors(),quality()]);
 }
 function drawCards(){ $('#api-cards').innerHTML=loaded.map((card,i)=>`<div class="api-card">${listingThumbnail(card)?`<img class="api-card-photo" src="${escape(listingThumbnail(card))}" alt="Главное фото товара" loading="lazy" referrerpolicy="no-referrer">`:'<span class="api-card-photo-placeholder" aria-label="Нет главного фото">Нет фото</span>'}<span class="api-card-name">${escape(card.title||card.offer_id||card.vendorCode)}<small>ID ${market==='wb'?'WB':'Ozon'}: ${escape(card.nmID||card.product_id||'')}</small>${market==='wb'&&card.imtID?`<small>Группа WB: ${escape(card.imtID)}</small>`:''}<small class="card-identifiers">Мой артикул: ${escape(card.vendorCode||card.offer_id||'Не получен')} ${skuCopyButton(card.vendorCode||card.offer_id)}</small><small class="card-identifiers">Баркод: ${escape(listingBarcodes(card).join(', ')||'Не получен')}</small>${cardStatusHTML(market,card)}${cardMetricsHTML(market,card)}</span><button class="icon-action" data-edit-card="${i}" title="Открыть для редактирования" aria-label="Открыть для редактирования">${actionIcon('edit')}</button></div>`).join('')||'<p>Карточки не найдены.</p>';editHandlers=[];$('#api-cards').querySelectorAll('[data-edit-card]').forEach(button=>{const edit=async()=>{if(p.listingDrafts[market]&&!await confirmAction('Текущий локальный черновик будет заменён данными с площадки. Продолжить?',{title:'Заменить черновик?',accept:'Заменить черновик',document:container.ownerDocument}))return;$('#api-search').value='';const card=loaded[Number(button.dataset.editCard)];const previous=p.listingDrafts[market];let body;if(market==='wb')body=wbUpdateDraft(card);else{const selector={offer_id:[card.offer_id],product_id:[],sku:[]};const info=await request('info',selector),details=await request('details',{filter:{offer_id:[card.offer_id],visibility:'ALL'},limit:1});const item=info.items?.[0]||info.result?.items?.[0];body=ozonUpdateDraft(item,details.result?.[0]||details.result?.items?.[0]);}const incomingDraft={mode:'update',body:JSON.stringify(body,null,2),loadedId:String(card.nmID||card.offer_id),loadedAt:new Date().toISOString(),productURL:market==='wb'&&card.nmID?'https://www.wildberries.ru/catalog/'+card.nmID+'/detail.aspx':market==='ozon'&&card.sku?'https://www.ozon.ru/product/'+card.sku+'/':'',subjectID:card.subjectID,categoryLabel:card.subjectName||'',photos:previous?.mode==='create'&&market==='wb'&&JSON.parse(previous.body)?.[0]?.variants?.[0]?.vendorCode===card.vendorCode?previous.photos:undefined,photoURLs:market==='wb'?(card.photos||[]).map(photo=>photo.big||photo.c516x688).filter(Boolean):[]};report('Карточка получена. Загружаю категорию и характеристики…');let warning='';try{await hydrateListingDraft(market,incomingDraft,request);}catch(error){warning=' Не удалось догрузить справочные данные: '+redact(error.message,credentials);}if(await onCardLoaded(incomingDraft,String(card.vendorCode||card.offer_id||''),market))return;p.listingDrafts[market]=incomingDraft;save();drawDraft();report('Карточка загружена в локальный черновик.'+warning);};editHandlers[Number(button.dataset.editCard)]=edit;button.onclick=run(edit);
  if(market!=='wb')return;
  const card=loaded[Number(button.dataset.editCard)];
  const host=button.parentElement.querySelector('.api-card-name');
  const note=container.ownerDocument.createElement('small');
  note.setAttribute('role','status');
  host.append(note);
  if(card.documents?.excludeDocuments===true){note.textContent='WB подтвердил · документы не требуются';return;}
  if(card.documents?.items?.length){note.textContent='Прикреплены документы WB';return;}
  const mark=container.ownerDocument.createElement('button');
  mark.type='button';mark.textContent='Документы не требуются';
  mark.setAttribute('aria-label','Документы не требуются · '+card.vendorCode);
  host.append(mark);
  mark.onclick=run(async()=>{
   if(!await confirmAction('Подтвердите, что для товара '+card.vendorCode+' (WB '+card.nmID+') не требуются документы, подтверждающие безопасность. Изменение будет отправлено в WB.',{title:'Документы не требуются?',accept:'Подтвердить для WB',document:container.ownerDocument}))return;
   note.textContent='Проверяем карточку WB…';
   try{
    const result=await confirmWBNoDocuments(request,card,()=>{mark.hidden=true;note.textContent='Ожидаем подтверждения WB…';});
    if(result){card.documents=result.documents;note.textContent='WB подтвердил · документы не требуются';mark.hidden=true;}
    else note.textContent='Запрос отправлен. Проверьте карточку повторным поиском.';
   }catch(e){note.textContent=redact(e.message,credentials)+' · Повторите поиск перед новой отправкой.';mark.hidden=true;}
  });
 });}
 async function list(next=false){if(!next)activeSearch=$('#api-search').value.trim();const result=await request('list',listBody(market,activeSearch,next?cursor:null));loaded=market==='wb'?result.cards||[]:result.result?.items||[];cursor=market==='wb'?(result.cursor?.total>=100?{updatedAt:result.cursor.updatedAt,nmID:result.cursor.nmID}:null):(loaded.length>=100?result.result?.last_id:null);$('#api-search').value='';onCardsListed(market,loaded,!activeSearch&&!next&&!cursor);const photoWarning=await loadPreviews();await loadMetrics();drawCards();report('Загружено карточек: '+loaded.length+photoWarning);}
 $('#api-list-all').onclick=run(async()=>{const status=$('#api-status'),all=[],ids=new Set(),cursors=new Set();let pageCursor=null;activeSearch='';$('#api-search').value='';report('Загружаю все карточки без фильтра…');for(;;){const result=await request('list',listBody(market,'',pageCursor)),batch=market==='wb'?result.cards:result.result?.items;if(!Array.isArray(batch))throw Error('Не удалось прочитать список карточек');let added=0;for(const card of batch){const id=String(market==='wb'?card.nmID:card.product_id||card.offer_id);if(!ids.has(id)){ids.add(id);all.push(card);added++;}}if(status!==$('#api-status'))return;report('Получено карточек: '+all.length+'…');const next=market==='wb'?(result.cursor?.total>=100?{updatedAt:result.cursor.updatedAt,nmID:result.cursor.nmID}:null):(batch.length>=100?result.result?.last_id:null);if(!next)break;const key=JSON.stringify(next);if(cursors.has(key)||!added)throw Error('Площадка повторила страницу. Полная загрузка не завершена — прежний список сохранён.');cursors.add(key);pageCursor=next;await new Promise(resolve=>setTimeout(resolve,650));}loaded=all;cursor=null;onCardsListed(market,loaded,true);const photoWarning=await loadPreviews();await loadMetrics();drawCards();report('Все карточки загружены без фильтра: '+loaded.length+photoWarning);});
 $('#api-list').onclick=run(()=>list());$('#api-next').onclick=run(()=>list(true));
 if($('#api-merge-cards'))$('#api-merge-cards').onclick=run(async()=>{
 const cards=await readAllWBCards(request),doc=container.ownerDocument,dialog=doc.createElement('dialog');dialog.className='wb-merge-dialog';dialog.setAttribute('aria-labelledby','wb-merge-title');
 dialog.innerHTML=`<div class="modal-head"><h2 id="wb-merge-title">Объединить варианты WB</h2><button data-merge-close aria-label="Закрыть">×</button></div><p>Выберите основную карточку, затем отметьте цвета, которые нужно присоединить к её группе. Только для одного предмета WB, до 30 карточек в группе.</p><label>Основная карточка<select id="wb-merge-target"><option value="">Выберите карточку</option>${cards.map(card=>`<option value="${escape(card.nmID)}">${escape(card.vendorCode+' · '+card.title)}</option>`).join('')}</select></label><label>Поиск вариантов<input id="wb-merge-filter" type="search" placeholder="Артикул или название"></label><div id="wb-merge-options"></div><p id="wb-merge-status" role="status"></p><div class="confirm-actions"><button data-merge-close>Отмена</button><button id="wb-merge-submit">Объединить на WB</button></div>`;
 const close=()=>{dialog.remove();$('#api-merge-cards')?.focus({preventScroll:true});};dialog.querySelectorAll('[data-merge-close]').forEach(button=>button.onclick=close);dialog.addEventListener('cancel',event=>{event.preventDefault();close();});const chosen=new Set();
 const draw=()=>{const target=cards.find(card=>String(card.nmID)===dialog.querySelector('#wb-merge-target').value),query=dialog.querySelector('#wb-merge-filter').value.toLocaleLowerCase('ru');dialog.querySelector('#wb-merge-options').innerHTML=target?cards.filter(card=>card.subjectID===target.subjectID&&card.imtID!==target.imtID&&[card.vendorCode,card.title].join(' ').toLocaleLowerCase('ru').includes(query)).map(card=>`<label class="wb-merge-option"><input type="checkbox" value="${escape(card.nmID)}" ${chosen.has(String(card.nmID))?'checked':''}><span>${escape(card.vendorCode)}<small>${escape(card.title)}</small></span></label>`).join('')||'<p>Нет других карточек того же предмета для присоединения.</p>':'<p>Сначала выберите основную карточку.</p>';dialog.querySelectorAll('[type="checkbox"]').forEach(input=>input.onchange=()=>{if(input.checked)chosen.add(input.value);else chosen.delete(input.value);});};
 dialog.querySelector('#wb-merge-target').onchange=()=>{chosen.clear();draw();};dialog.querySelector('#wb-merge-filter').oninput=draw;
 dialog.querySelector('#wb-merge-submit').onclick=async()=>{const status=dialog.querySelector('#wb-merge-status'),submit=dialog.querySelector('#wb-merge-submit');submit.disabled=true;try{const fresh=await readAllWBCards(request),body=wbMergeBody(fresh,dialog.querySelector('#wb-merge-target').value,[...chosen]),target=fresh.find(card=>card.imtID===body.targetIMT);if(!await confirmAction('Объединить на WB в группу '+target.vendorCode+': '+fresh.filter(card=>body.nmIDs.includes(card.nmID)).map(card=>card.vendorCode).join(', ')+'? У выбранных вариантов изменится группа на площадке.',{title:'Объединить варианты WB?',accept:'Объединить',document:doc}))return;submit.dataset.sent='true';await request('merge',body);status.textContent='WB принял объединение. Обновите список карточек после обработки; повторно отправлять запрос не нужно.';submit.textContent='Запрос отправлен';submit.dataset.sent='true';report(status.textContent);}catch(error){status.textContent=redact(error.message,credentials)+' Если запрос уже отправлялся, проверьте группы в WB перед повтором.';}finally{submit.disabled=submit.dataset.sent==='true';}};
 draw();doc.body.append(dialog);dialog.showModal();
 });
 $('#api-copy-from-card').onclick=()=>{
 const sources=listingSources(market).filter(source=>source.product.id!==p.id);const doc=container.ownerDocument,dialog=doc.createElement('dialog');dialog.className='listing-copy-dialog';dialog.setAttribute('aria-labelledby','listing-copy-title');
 dialog.innerHTML=`<div class="modal-head"><h2 id="listing-copy-title">Заполнить из другой карточки ${market.toUpperCase()}</h2><button data-copy-close aria-label="Закрыть">×</button></div><p>Выберите заполненную карточку. Её описание и характеристики будут скопированы в новую карточку для <strong>${escape(p.sku||p.name)}</strong>. Фотографии нужно добавить заново.</p><label>Найти исходную карточку<input id="listing-copy-filter" type="search" placeholder="Название, группа или артикул"></label><div class="listing-copy-sources"></div><p role="status" id="listing-copy-status"></p>`;
 const close=()=>{dialog.remove();$('#api-copy-from-card')?.focus({preventScroll:true});};dialog.querySelector('[data-copy-close]').onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 const draw=()=>{const query=dialog.querySelector('input').value.toLocaleLowerCase('ru'),list=dialog.querySelector('.listing-copy-sources');list.innerHTML=sources.map((source,index)=>({source,index})).filter(({source})=>[source.product.name,source.product.sku,source.product.productGroup,source.product.variantNote].join(' ').toLocaleLowerCase('ru').includes(query)).map(({source,index})=>`<button data-copy-source="${index}"><strong>${escape(source.product.name)}</strong><small>${escape([source.product.productGroup,source.product.variantNote,source.product.sku].filter(Boolean).join(' · '))}</small></button>`).join('')||'<p>Нет подходящих карточек. Откройте исходный товар и загрузите его карточку из площадки либо заполните черновик.</p>';list.querySelectorAll('[data-copy-source]').forEach(button=>button.onclick=async()=>{try{const source=sources[Number(button.dataset.copySource)],copied=copyListingForProduct(market,source.draft,p);if(p.listingDrafts[market]&&!await confirmAction('Заменить текущий черновик копией выбранной карточки? На площадку ничего не отправится.',{title:'Заменить черновик?',accept:'Заменить',document:doc}))return;p.listingDrafts[market]=copied;save();close();drawDraft();report('Создан новый черновик из '+source.product.sku+'. Проверьте цвет, штрихкод, цену и добавьте фотографии. Затем нажмите «Создать карточку на площадке».');}catch(error){dialog.querySelector('#listing-copy-status').textContent=error.message;}});};
 dialog.querySelector('input').oninput=draw;draw();doc.body.append(dialog);dialog.showModal();
 };
 $('#api-new').onclick=async()=>{if(p.listingDrafts[market]&&!await confirmAction('Заменить текущий черновик новой карточкой?',{accept:'Создать черновик',document:container.ownerDocument}))return;p.listingDrafts[market]={mode:'create',body:JSON.stringify(blankListing(market,p),null,2)};save();drawDraft();};
 function showResponse(result){const lines=[];function walk(value,key='',inError=false){if(lines.length>=100||value===null||value===undefined)return;if(typeof value==='object'){for(const [k,v] of Object.entries(value))walk(v,k,inError||/error/i.test(key));}else if(inError||/message|status|errorText|vendorCode|offer_id|task_id/i.test(key))lines.push(String(value));}walk(result);$('#api-response').textContent=lines.length?lines.join('\n'):'Ответ площадки получен. Проверьте результат обработки.';}
 function drawDraft(){const d=p.listingDrafts[market];const root=$('#api-draft-editor');if(!d){disposeListingEditor();root.innerHTML='<p>Выберите существующую карточку или создайте новый черновик.</p>';return;}
 root.innerHTML=(p.productGroup?'<div class="group-sync-note"><strong id="shared-edit-summary"></strong><button id="shared-edit-choose">Выбрать карточки для совместного редактирования</button><button id="group-show-differences">Только различающиеся поля группы</button><p>Общие изменения переносятся только в выбранные черновики. На площадку каждую карточку отправляйте отдельно.</p></div>':'')+(market==='ozon'?'<div id="ozon-rich-text-editor"></div>':'')+'<div id="normal-listing-editor"></div><div class="file-actions"><button id="listing-validate">Проверить заполнение</button><button id="listing-send">'+(d.mode==='update'?'Отправить изменения на площадку':'Создать карточку на площадке')+'</button>'+ (d.mode==='update'?'<button id="listing-download-media">Скачать фото, видео и документы '+(market==='wb'?'WB':'Ozon')+' · ZIP</button><button id="listing-show-media-links">Показать ссылки и тексты рич-контента</button>':'')+'</div><details class="remote-rich-links"><summary>Добавить ссылки на изображения рич-контента</summary><p>Рич-контент WB загружается из опубликованной карточки автоматически, Ozon — из доступного JSON. При необходимости добавьте прямые HTTPS-ссылки на дополнительные изображения.</p><textarea id="listing-rich-image-urls" rows="3" placeholder="https://… — по одной ссылке на строку"></textarea></details><p id="listing-media-status" role="status"></p><div id="listing-media-links"></div><p id="listing-validation" role="status"></p><p id="listing-submission-status" role="status"></p>';
 const selectionKey=owner.slice(0,owner.lastIndexOf(':'))+':'+market+':'+p.productGroup;
 const updateSelectionSummary=()=>{const ids=sharedEditSelections.get(selectionKey)||[],products=[p,...listingProducts()],chosen=[...new Map(products.map(product=>[product.id,product])).values()].filter(product=>ids.includes(product.id)&&product.productGroup===p.productGroup);const active=ids.includes(p.id)&&chosen.length>1;if($('#shared-edit-summary'))$('#shared-edit-summary').textContent=active?'Совместно редактируются: '+chosen.map(product=>product.sku||product.name).join(', '):'Редактируется только эта карточка';};updateSelectionSummary();
 if($('#shared-edit-choose'))$('#shared-edit-choose').onclick=()=>{const doc=container.ownerDocument,dialog=doc.createElement('dialog'),products=[...new Map([p,...listingProducts()].filter(product=>product.productGroup===p.productGroup).map(product=>[product.id,product])).values()],previous=new Set(sharedEditSelections.get(selectionKey)||[]);previous.add(p.id);dialog.className='shared-edit-dialog';dialog.setAttribute('aria-labelledby','shared-edit-title');dialog.innerHTML=`<div class="modal-head"><h2 id="shared-edit-title">Какие карточки редактировать вместе?</h2><button data-shared-close aria-label="Закрыть">×</button></div><p>Группа: ${escape(p.productGroup)}. Выберите варианты до изменения общих полей. Уже введённые значения не копируются при выборе.</p><div class="shared-edit-options">${products.map(product=>`<label><input type="checkbox" value="${escape(product.id)}" ${previous.has(product.id)?'checked':''} ${product.id===p.id?'disabled':''}><span><strong>${escape(product.name)}</strong><small>${escape([product.variantNote,product.sku].filter(Boolean).join(' · '))}${product.id===p.id?' · текущая':''}</small></span></label>`).join('')}</div><div class="confirm-actions"><button id="shared-edit-reset">Только эта карточка</button><button id="shared-edit-apply">Применить выбор</button></div>`;const close=()=>{dialog.remove();$('#shared-edit-choose')?.focus({preventScroll:true});};dialog.querySelector('[data-shared-close]').onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.querySelector('#shared-edit-reset').onclick=()=>{sharedEditSelections.delete(selectionKey);updateSelectionSummary();close();};dialog.querySelector('#shared-edit-apply').onclick=()=>{sharedEditSelections.set(selectionKey,[...dialog.querySelectorAll('[type="checkbox"]:checked')].map(input=>input.value));updateSelectionSummary();close();};doc.body.append(dialog);dialog.showModal();};
 if($('#group-show-differences'))$('#group-show-differences').onclick=()=>{const products=[...new Map([p,...listingProducts()].filter(product=>product.productGroup===p.productGroup).map(product=>[product.id,product])).values()],result=listingGroupDifferences(products,market),doc=container.ownerDocument,dialog=doc.createElement('dialog');dialog.className='group-differences-dialog';dialog.setAttribute('aria-labelledby','group-differences-title');const format=value=>typeof value==='object'?Array.isArray(value)?value.map(entry=>typeof entry==='object'?JSON.stringify(entry):String(entry)).join(' · '):JSON.stringify(value):String(value??'');
 const cell=(row,index)=>{const product=result.products[index],spec=differenceFieldEditor(market,product.listingDrafts[market],row.key),label=row.label+' · '+product.sku;if(spec)return spec.type==='number'?`<input type="number" step="any" data-diff-row="${result.rows.indexOf(row)}" data-diff-product="${index}" aria-label="${escape(label)}" value="${escape(spec.value)}">`:`<textarea rows="${row.key==='description'?7:3}" data-diff-row="${result.rows.indexOf(row)}" data-diff-product="${index}" aria-label="${escape(label)}">${escape(spec.value)}</textarea>`;return `<div>${escape(format(row.values[index])||'Не заполнено')}</div><button data-diff-open="${index}">Открыть редактор карточки</button>`;};
 dialog.innerHTML=`<div class="modal-head"><h2 id="group-differences-title">Различия в группе «${escape(p.productGroup)}»</h2><button id="group-differences-close" aria-label="Закрыть">×</button></div><p>Редактируйте значения прямо в таблице. Они сохраняются после выхода из поля. Для выбранных совместно карточек действуют общие изменения. Отправка на площадку — отдельно.</p>${result.skipped.length?`<p>Нет загруженного черновика у: ${escape(result.skipped.map(product=>product.sku||product.name).join(', '))}.</p>`:''}${result.products.length<2?'<p>Для сравнения нужны минимум две заполненные карточки.</p>':!result.rows.length?'<p>Значения полей совпадают у всех загруженных карточек группы.</p>':`<div class="group-differences-table"><table><thead><tr><th>Поле</th>${result.products.map(product=>`<th>${escape(product.variantNote||product.name)}<small>${escape(product.sku)}</small></th>`).join('')}</tr></thead><tbody>${result.rows.map(row=>`<tr><th>${escape(row.label)}</th>${row.values.map((value,index)=>`<td>${cell(row,index)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`}<p id="difference-save-status" role="status"></p>`;
 const close=()=>{dialog.remove();drawDraft();$('#group-show-differences')?.focus({preventScroll:true});};dialog.querySelector('#group-differences-close').onclick=close;dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.querySelectorAll('[data-diff-open]').forEach(button=>button.onclick=()=>{const target=result.products[Number(button.dataset.diffOpen)];dialog.remove();openListing({ownerId:target.id,market});});
 dialog.querySelectorAll('[data-diff-row]').forEach(input=>input.onchange=()=>{const row=result.rows[Number(input.dataset.diffRow)],product=result.products[Number(input.dataset.diffProduct)],status=dialog.querySelector('#difference-save-status');try{const before=JSON.parse(product.listingDrafts[market].body);editDifferenceField(product,market,row.key,input.value);syncLocalListingGroup(products,product,market,before,JSON.parse(product.listingDrafts[market].body),sharedEditSelections.get(selectionKey)||[]);save();input.setCustomValidity('');status.textContent='Сохранено в черновике: '+product.sku;for(const control of dialog.querySelectorAll('[data-diff-row]')){if(control===input)continue;const target=result.products[Number(control.dataset.diffProduct)],spec=differenceFieldEditor(market,target.listingDrafts[market],result.rows[Number(control.dataset.diffRow)].key);if(spec)control.value=spec.value;}}catch(error){input.setCustomValidity(error.message);status.textContent=error.message;}});doc.body.append(dialog);dialog.showModal();};
 $('#listing-submission-status').textContent=d.lastStatus||'';
 const editor=editorController=mountListingEditor({root:$('#normal-listing-editor'),wbCodes:p.marketplaceCodes?.wb,showPhotos:false,richTextEditor:market==='ozon',market,draft:d,owner,save,request,lookupCost,openCost,onSharedEdit:(before,after)=>{const products=[...listingProducts(),...listingSources(market).map(source=>source.product)];syncLocalListingGroup(products,p,market,before,after,sharedEditSelections.get(selectionKey)||[]);},onSwitchListing:(sku,target)=>{if(!sku)return report('У карточки не указан артикул продавца');const match=lookupListing(sku,target);if(match){openListing(match);return;}selectedMarket=target;selectedTab='cards';mountMarketplaceUI({container,product:p,owner,save,toast,lookupCost,openCost,lookupListing,openListing,listingSources,onCardLoaded,onCardsListed,listingProducts,initialMarket:target,autoOpenSku:sku,listingTemplates,onCreateFromTemplate,settingsOnly,onOpenSettings,getGoogleClientId,saveGoogleClientId});},upload:(nmId,number,file)=>uploadWBPhoto(credentials,nmId,number,file),run,report,onResponse:showResponse,onReload:drawDraft,onOpenSettings:()=>activateTab('settings')});
 if(market==='ozon')mountOzonRichText({root:$('#ozon-rich-text-editor'),draft:d,save,request,sources:()=>listingSources('ozon'),confirm:message=>confirmAction(message,{title:'Отправить рич-контент Ozon?',accept:'Отправить только рич-контент',document:container.ownerDocument}),onApply:drawDraft});
 const firstGallery=market==='ozon'&&d.mode==='create'&&!JSON.parse(d.body).items?.[0]?.images?.length;
 let firstPhotos=firstGallery?(d.photos||[]).filter(photo=>photo.kind==='local'):[];
 if(firstGallery){
  const box=container.ownerDocument.createElement('fieldset');
  box.className='packaging-group';
  box.innerHTML='<legend>Первые фото Ozon через Яндекс Диск</legend><p>Первый файл станет главным фото. Можно выбрать другую галерею в порядке номеров файлов. Загрузка начнётся после подтверждения создания карточки.</p><button type="button" class="ozon-gallery-picker">Выбрать фотографии</button><input type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label="Выбрать первые фото Ozon"><p role="status"></p>';
  const input=box.querySelector('input'),status=box.querySelector('[role=status]');
  box.querySelector('.ozon-gallery-picker').onclick=()=>input.click();
  const names=()=>{status.textContent=firstPhotos.length?firstPhotos.length+' фото · '+firstPhotos.map(f=>f.name).join(' · '):'Фотографии не выбраны';};
  input.onchange=()=>{firstPhotos=Array.from(input.files).sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));names();};
  names();$('#listing-validate').parentElement.before(box);
 }
 const coverList=market==='ozon'&&d.mode==='update'?JSON.parse(d.body).items?.[0]?.images:null;
 let omitCover;
 if(Array.isArray(coverList)&&coverList.length>1){
  const label=root.ownerDocument.createElement('label');
  omitCover=root.ownerDocument.createElement('input');omitCover.type='checkbox';
  label.append(omitCover,' Убрать прежнюю обложку Ozon и сделать второе фото главным при отправке');
  for(const [index,url] of coverList.slice(0,2).entries()){
   if(typeof url!=='string'||!url.startsWith('https://'))continue;
   const img=root.ownerDocument.createElement('img');img.width=84;img.height=112;img.style.objectFit='contain';img.alt=index?'Второе фото':'Прежняя обложка';img.referrerPolicy='no-referrer';img.src=url;label.append(img);
  }
  $('#listing-send').parentElement.before(label);
 }
 function checked(){const errors=editor.validate(),body=market==='wb'?prepareWBContent(JSON.parse(d.body),d.mode,d.attributeSchema||[]):d.mode==='update'?prepareOzonUpdate(JSON.parse(d.body),omitCover?.checked):JSON.parse(d.body);const checks=validateListing(market,d.mode,body);
 if(firstGallery&&firstPhotos.length){
  if(!currentDisk())errors.push('Подключите Яндекс Диск в разделе API и доступы');
  if(firstPhotos.length>30)errors.push('Выберите до 30 фото');
  if(body.items[0].offer_id!==p.sku)errors.push('Артикул не совпадает с текущим товаром');
  const i=checks.indexOf('Укажите изображения Ozon');if(i>=0)checks.splice(i,1);
 }
 errors.push(...checks);if(d.mode==='update'&&d.loadedId){const item=market==='wb'?body[0]:body.items[0];if(String(market==='wb'?item.nmID:item.offer_id)!==d.loadedId)errors.push('Идентификатор отличается от загруженной карточки. Загрузите карточку заново.');}$('#listing-validation').textContent=errors.length?[...new Set(errors)].join(' · '):'Поля заполнены. Требования категории дополнительно проверит площадка.';if(errors.length)throw Error('Проверьте обязательные поля редактора');return body;}
 if($('#listing-show-media-links'))$('#listing-show-media-links').onclick=run(async()=>{const source=addManualRichImages(await loadRemoteMedia(market,d,request),$('#listing-rich-image-urls')?.value||'');renderRemoteMediaLinks($('#listing-media-links'),source);$('#listing-media-status').textContent='Получено прямых ссылок: '+source.media.length;});
 if($('#listing-download-media'))$('#listing-download-media').onclick=run(async()=>{const progress=message=>{report(message);$('#listing-media-status').textContent=message;};const source=addManualRichImages(await loadRemoteMedia(market,d,request),$('#listing-rich-image-urls')?.value||'');renderRemoteMediaLinks($('#listing-media-links'),source);progress('Получено ссылок на материалы: '+source.media.length);const archive=await buildRemoteMediaArchive(source,{onProgress:progress});const url=URL.createObjectURL(archive.blob),link=container.ownerDocument.createElement('a');link.href=url;link.download=archive.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);progress('ZIP подготовлен: скачано '+archive.downloaded+' из '+archive.total+' файлов. Для остальных сохранены ссылки и причины.'+(market==='wb'&&!source.media.some(file=>file.kind==='rich-content')?' Рич-контент WB не получен; при необходимости добавьте ссылки вручную.':''));});
 $('#listing-validate').onclick=run(async()=>{checked();});
 $('#listing-send').onclick=run(async()=>{const body=checked(),photos=firstGallery?[...firstPhotos]:[],snapshot=d.body,platform=market;if(!await confirmAction((d.mode==='update'?'Изменить существующую':'Создать новую')+' карточку на '+market.toUpperCase()+'? Будут отправлены заполненные сведения'+(photos.length?' и '+photos.length+' фото через Яндекс Диск для '+p.sku+' за '+body.items[0].price+' ₽. Главное фото — '+photos[0].name+'.':omitCover?.checked?' без прежней обложки. Второе фото станет главным.':market==='ozon'?' и ссылки на выбранные фотографии.':'. Фотографии добавляйте в кабинете WB.')))return;
 if(photos.length){
  const active=()=>{if(!root.isConnected||market!==platform||p.listingDrafts.ozon!==d||snapshot!==d.body||d.mode!=='create')throw Error('Черновик изменился. Проверьте его заново');};
  active();
  const files=photos.some(f=>f.kind==='local')?await listFiles(owner):[];
  const images=photos.map(f=>{
   if(f.kind!=='local')return f;
   const source=files.find(x=>sourceMatches(f,x));
   if(!source?.blob)throw Error('Выберите галерею заново. Не найден файл '+f.name);
   return new File([source.blob],f.name,{type:source.blob.type});
  });
  const disk=diskClient(currentDisk());
  const sku=body.items[0].offer_id;
  body.items[0].images=await initialOzonImages(sku,images,disk,request,n=>{active();$('#listing-submission-status').textContent='Яндекс Диск · '+n+' из '+images.length;});
  active();
  const problems=validateListing('ozon','create',body);if(problems.length)throw Error(problems.join(' · '));
 }
 const submitted=()=>photos.length?JSON.parse(snapshot):structuredClone(body);
 d.lastSubmittedBody=submitted();d.lastAttemptAt=new Date().toISOString();d.lastStatus='Отправляется';save();try{const result=await request(d.mode,body);d.lastResponse=result;d.lastSubmittedBody=submitted();d.taskId=result.result?.task_id||result.task_id||null;d.lastStatus='Запрос принят площадкой; применение ещё не подтверждено. Проверьте обработку'+(market==='wb'&&d.mode==='create'?'; затем найдите созданную карточку и загрузите фотографии.':'.');save();showResponse(result);report(d.lastStatus);$('#listing-submission-status').textContent=d.lastStatus;}catch(error){d.lastStatus='Отправка не подтверждена: '+redact(error.message,credentials);$('#listing-submission-status').textContent=d.lastStatus;save();throw error;}});
 }
 $('#api-check-status').onclick=run(async()=>{const d=p.listingDrafts[market];if(market==='ozon'&&!d?.taskId)throw Error('Нет задачи загрузки Ozon. Сначала отправьте карточку');const result=await request(market==='wb'?'errors':'status',market==='wb'?{cursor:{limit:100},order:{ascending:false}}:{task_id:d.taskId});showResponse(result);report('Ответ площадки получен. Проверьте статусы и ошибки в ответе ниже.');});
 if(!settingsOnly){attachPhotos($("#api-cards-panel"),listingProducts,getMarketplaceCredentials,onOpenSettings);mountListingTemplates({root:$('#listing-template-controls'),market,getDraft:()=>p.listingDrafts[market],templates:listingTemplates,save,createProduct:onCreateFromTemplate,confirm:message=>confirmAction(message,{document:container.ownerDocument})});drawDraft();activateTab('cards');$('#api-settings-panel').hidden=true;$('#api-tab-settings').textContent='API и доступы ↗';}else{refreshDisk=mountDiskAccess($('#api-settings-panel'));activateTab('settings');$('#api-cards-panel').hidden=true;container.querySelector('.marketplace-tabs').hidden=true;container.querySelector('h2').textContent='API и доступы · общие настройки';container.querySelector('h2').nextElementSibling.textContent='Общие ключи WB и Ozon для карточек, заказов и остатков. Ключи не входят в резервную копию.';}if(autoOpenSku)queueMicrotask(()=>run(async()=>{$('#api-search').value=autoOpenSku;await list();const index=loaded.findIndex(card=>String(market==='wb'?card.vendorCode:card.offer_id)===autoOpenSku);if(index<0)throw Error('На '+market.toUpperCase()+' не найдена карточка с артикулом '+autoOpenSku);await editHandlers[index]();})());
}

export async function hydrateListingDraft(market,draft,request){
 const category=categoryOf(market,draft);
 if(!category.id||(market==='ozon'&&!category.typeId))throw Error('API не вернул категорию или тип товара. Нажмите «Получить категорию» для повторной загрузки.');
 if(market==='ozon'){
  const cached=await readCatalog(market);
  let found=cached?.rows.find(row=>Number(row.id)===Number(category.id)&&Number(row.typeId)===Number(category.typeId));
  if(!found){const tree=await request('categories',{language:'DEFAULT'});found=normalizeCategories(market,tree).find(row=>Number(row.id)===Number(category.id)&&Number(row.typeId)===Number(category.typeId));}
  draft.categoryLabel=found?.label||'Категория №'+category.id+' · Тип №'+category.typeId;
 }
 const result=await request('attributes',market==='wb'?{subjectID:Number(category.id)}:{description_category_id:Number(category.id),type_id:Number(category.typeId),language:'DEFAULT'});
 draft.attributeSchema=normalizeAttributes(market,result);draft.attributesLoaded=true;if(market==='ozon')await fillOzonTypeAttribute(draft,request);try{if(market==='ozon')draft.ozonPricing=await readOzonPrice(request,JSON.parse(draft.body).items[0].offer_id);else draft.wbPricing=await readWBPrice(request,JSON.parse(draft.body)[0].nmID);delete draft.priceReadError;}catch(error){draft.priceReadError=error.message;}
}

export function listingThumbnail(card){
 const first=value=>Array.isArray(value)?value[0]:value;
 const photo=first(card.primary_image)||first(card.photos)||first(card.images);
 const url=typeof photo==='string'?photo:photo?.c246x328||photo?.c516x688||photo?.big||photo?.url||photo?.file_name;
 try{return new URL(url).protocol==='https:'?url:'';}catch{return '';}
}
export async function loadOzonListPreviews(cards,request){
 const missing=cards;
 for(let offset=0;offset<missing.length;offset+=100){const batch=missing.slice(offset,offset+100);const result=await request('info',{offer_id:batch.map(card=>card.offer_id).filter(Boolean),product_id:[],sku:[]});const items=result.items||result.result?.items||[];
 for(const card of batch){const info=items.find(item=>item.offer_id&&item.offer_id===card.offer_id||item.id&&String(item.id)===String(card.product_id));if(info){card.primary_image=info.primary_image||card.primary_image;card.images=info.images||card.images;card.title=info.name||card.title;card.barcodes=info.barcodes;card.barcode=info.barcode;card.sku=info.sku||info.sources?.find(source=>source.sku)?.sku||card.sku;card.statuses=info.statuses;card.errors=info.errors;card.is_archived=info.is_archived??card.is_archived;card.is_autoarchived=info.is_autoarchived??card.is_autoarchived;}}
 }
}

export function listingStatus(market,card){
 if(market==='wb')return {label:'Карточка создана · статус продажи не получен',tone:'neutral',details:[]};
 const status=card.statuses||{},errors=(Array.isArray(card.errors)?card.errors:[]).map(error=>typeof error==='string'?error:[error.message||error.description||error.code,error.attribute_name].filter(Boolean).join(' · ')).filter(Boolean);
 const label=card.is_archived||card.is_autoarchived?'В архиве':status.status_name||status.status||'Статус не получен';
 const details=[status.status_description,status.status_tooltip,...errors].filter(value=>typeof value==='string'&&value.trim());
 return {label,tone:errors.length||status.is_failed===true||/ошиб|отклон/i.test(label)?'error':/прода[её]тся|в продаже/i.test(label)?'success':'neutral',details:[...new Set(details)]};
}
function cardStatusHTML(market,card){const status=listingStatus(market,card);return '<span class="listing-status listing-status-'+status.tone+'">'+escape(status.label)+'</span>'+status.details.map(text=>'<small class="listing-status-detail">'+escape(text)+'</small>').join('');}

function cardMetricsHTML(market,card){return [card.stockSummary,card.qualitySummary,card.creationErrorSummary].filter(Boolean).map(text=>'<small class="card-metric">'+escape(text)+'</small>').join('');}

export function listingBarcodes(card){return [...new Set([...(Array.isArray(card.barcodes)?card.barcodes:[]),...(card.barcode?[card.barcode]:[]),...(card.sizes||[]).flatMap(size=>size.skus||[])].filter(value=>typeof value==='string'&&value.trim()))];}

export async function initialOzonImages(sku,images,disk,request,progress){
 if(!sku||!images.length||images.length>30||images.some(f=>!f.size||!['image/jpeg','image/webp','image/png'].includes(f.type)))throw Error('Проверьте файлы галереи');
 const checkSku=async()=>{
  const result=await request('list',listBody('ozon',sku));
  if(!Array.isArray(result?.result?.items)||result.result.items.length)throw Error('Не удалось подтвердить отсутствие товара на Ozon. Проверьте артикул');
 };
 await checkSku();
 const urls=[];
 for(const file of images){
  const number=urls.length+1;
  progress(number);
  urls.push(await disk.publish(sku,{number,file}));
 }
 await checkSku();
 return urls;
}
