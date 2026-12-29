import {renderPromotionExport} from './promotion-export.js?v=0.2.600';
import {showBonuses} from './ozon-bonuses.js?v=0.2.597';
import {setDesktopHandler} from './relay.js?v=0.2.587';
import {setPerformanceRecovery} from './ozon-promotion-ui.js?v=0.2.600';
import {makePerformanceRecovery,makeDesktopHandler} from './desktop-copy.js?v=0.2.591';
setPerformanceRecovery(makePerformanceRecovery({}));
setDesktopHandler(makeDesktopHandler({credentials:getMarketplaceCredentials,notify:toast}));
import {phoneSetupDialog} from './phone-setup.js?v=0.2.577';
import {performanceCredentials as phoneAds} from './ozon-performance.js?v=0.2.430';
import {showBackupResult,showCloudResult,bindCloudResult,restoreCloudResult,rememberCloudResult} from './backup-result.js?v=0.2.584';
import {installFilePaths} from './file-path.js?v=0.2.573';
import {installChoiceMenus} from './choice-menu.js?v=0.2.572';
import {currentDisk} from './photo-batch-ui.js?v=0.2.572';
import {rotationInfo} from './backup-rotation.js?v=0.2.582';
import {uploadDiskBackup,diskNameForMode} from './yandex-backup.js?v=0.2.582';
import {mountMonth} from './month-view.js?v=0.2.601';
import {mountDailyProfit} from './profit-report.js?v=0.2.598';
import {mountAnalyticsWorkspace} from './ozon-analytics-ui.js?v=0.2.601';
import {wbAccrualDays} from './wb-analytics.js?v=0.2.535';
import {waitForBackupTask,backupCheckpoint} from './backup-cancel.js?v=0.2.392';
import {mountFinance} from './finance.js?v=0.2.429';
import {mountNpdTaxes} from './npd-tax.js?v=0.2.458';
import {buildCostDescriptionPrompt} from './ai-prompt.js?v=0.2.392';
import {attachCardDesignZip} from './attachments.js?v=0.2.598';
import {productDetailsMarkup,mountProductDetails,pullProductCategory,categoriesFromProduct} from './category-catalog.js?v=0.2.491';
import {mountCatalogueResize} from './catalogue-resize.js?v=0.2.392';
import {installPrintActionControls} from './print-action-controls.js?v=0.2.392';
import {backupModes,backupMode,createBackupSnapshot,applyBackupSnapshot,costsDataFormat,createCostsDataSnapshot,newSkuBackupMode,planNewSkuImport} from './backup-modes.js?v=0.2.392';
import {mountExpenseSections} from './printers-ui.js?v=0.2.592';
import {mountExpenses,configuredCostPrices} from './expenses.js?v=0.2.572';
import {renderWindowsOpenerSettings} from './windows-opener.js?v=0.2.392';
import {workingDownloads,bindWorkingFolderControls} from './working-downloads.js?v=0.2.429';
import {makeTransfer,readTransfer} from './quick-transfer.js?v=0.2.598';
import {uploadQuickTransfer,downloadQuickTransfer,planDriveBackup,uploadDriveBackup,downloadDriveBackup} from './google-drive-backup.js?v=0.2.598';
import {createDatabaseStorage,mountStorageUsage} from './database-storage.js?v=0.2.579';
import {renderGoogleDriveSetup,validGoogleClientId,renderAppAccessGuide,renderGoogleDriveError} from './google-drive-setup.js?v=0.2.392';
import {ensureProductImage,productImageSources} from './product-images.js?v=0.2.392';
import {writeDatabaseBackup,readDatabaseBackup,migrateLegacyDatabaseBackup} from './database-backup.js?v=0.2.392';
import {skuCopyButton,installSkuCopy} from './sku-copy.js?v=0.2.392';
import {installImagePreview} from './image-preview.js?v=0.2.392';
import {catalogueStatusMatches,catalogueCardPresence,rememberCatalogueCards,refreshCatalogueCards} from './catalogue-status.js?v=0.2.505';
import {openGroupLabelPicker} from './group-label-picker.js?v=0.2.392';
import {ledgerProducts,androidCosts,openCostReport} from './cost-report.js?v=0.2.598';
import {openFbsPriceReport} from './fbs-price-report.js?v=0.2.392';
import {mountLabelThumbnail} from './label-thumbnail.js?v=0.2.573';
import {mountReleaseHistory} from './release-history.js?v=0.2.602';
import {mountMarketplacePrices,normalizePrice,openMarketplacePriceDialog,roiDrrLabel,roiDrrPercent,saveMarketplacePriceRow} from './marketplace-prices.js?v=0.2.543';
import {createWorkspaceHistory,mountTopRefresh} from './workspace-history.js?v=0.2.433';
import {mountPrintQueue,openEnqueueDialog} from './print-queue.js?v=0.2.462';
import {printProductLabel,groupLabelDesignPrompt,labelDesignPrompt,openStockLabelDialog,readLabelPdf} from './product-labels.js?v=0.2.429';
import {mountWarehouseStocks} from './warehouse-stocks.js?v=0.2.602';
import {draftFromListingTemplate} from './listing-templates.js?v=0.2.392';
import {mountFilamentStock,mountProductFilaments,materialColorSlots} from './filament-stock.js?v=0.2.593';
import {mountDailyOrders} from './daily-orders.js?v=0.2.596';
import {mountSales} from './sales.js?v=0.2.596';
import {sharedListingChangesApplied,applySharedListingChanges,marketRequest,pullProductBarcodes,readWbFbsCommission,readAllWBCards,redact} from './marketplace-api.js?v=0.2.392';
import {actionIcon,confirmAction,listingItem} from './listing-fields.js?v=0.2.558';
import {bindProductCardText} from './product-card-text.js?v=0.2.567';
import {readWBPrice,wbFbsCommission,wbFbsDispatchHours} from './wb-prices.js?v=0.2.392';
import {ozonMoscowDelivery,ozonSalePriceLimit,wbFbsDelivery,wbFbsDeliveryPerSale} from './marketplace-delivery.js?v=0.2.392';
import {ozonSellerPrice,readOzonCommissions,readOzonPrice} from './price-editor.js?v=0.2.392';
import {installNumberControls} from './number-controls.js?v=0.2.392';
const APP_VERSION='0.2.602';
// Desktop clients use seller APIs. Only the Android entry point enables Firebase readers.
installImagePreview(document);installSkuCopy(document);
import {disposeListingEditor} from './listing-editor.js?v=0.2.570';
import {mountMarketplaceUI,getMarketplaceCredentials,activateMarketplaceSettings} from './marketplace-ui.js?v=0.2.588';
import {maxBackupDatabaseSize,createFullBackup,parseFullBackup,verifyCreatedBackup,modelRestoreWarning,commitFullRestore,existingModelChoices} from './full-backup.js?v=0.2.598';
import {migrateProductModels,normalizeZipNames,replacePrintModel,assignPrintModel,selectedPrintModel,groupPrintModels,rehomePrintModels,listFiles,getFile,putFile,putFiles,deleteFile,makeZip,safeFilename,createCardDesignArchive} from './attachments.js?v=0.2.598';
import {catalogueProductBatches,productLabelPrompt,variantColors,variantSkuPrefix,variantSkuForColor,loadedListingForSku,savedListingDescription,normalizeDescriptionBreaks,productCostsBySku,groups,fields,blankProduct,calculateManual,ensureMarketplaces,validateDB,createTemplate,applyTemplate} from './calc.js?v=0.2.593';
const KEY='workshop-db-v1',CONFIG='workshop-config-v1', $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),rub=n=>n===null?'—':new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n),pct=n=>n===null?'—':n.toFixed(2).replace('.',',')+'%';
let cardsMarket=null,catalogueRefreshBusy=false;
let db,config={},selected,tab='important',space=globalThis.location?.hash==='#analytics'?'analytics':globalThis.location?.hash==='#finance'?'finance':globalThis.location?.hash==='#taxes'?'taxes':globalThis.location?.hash==='#expenses'?'expenses':globalThis.location?.hash==='#prices'?'prices':globalThis.location?.hash==='#print-queue'?'print-queue':globalThis.location?.hash==='#backup'?'backup':globalThis.location?.hash==='#api'?'api':globalThis.location?.hash==='#stocks'?'stocks':globalThis.location?.hash==='#filament'?'filament':globalThis.location?.hash==='#ledger'?'ledger':globalThis.location?.hash==='#sales'?'sales':globalThis.location?.hash==='#cards'?'cards':'cost',saveError=false,savePending=false,installPrompt,recoveryRaw=null;
function setProductWeight(product,grams){
 product.values.grams=grams;
 (product.measurements??={}).productWeight=grams;
}
function synchronizeProductWeights(database){
 for(const product of database.products){
  const grams=product.values.grams??product.measurements?.productWeight;
  if(Number.isFinite(grams)&&grams>=0&&(product.values.grams!==grams||product.measurements?.productWeight!==grams)){
   setProductWeight(product,grams);
  }
 }
}
const databaseStorage=createDatabaseStorage({key:KEY,validate:raw=>validateDB(JSON.parse(raw))});
try{try{config=JSON.parse(localStorage.getItem(CONFIG)||'{}');}catch{}db=validateDB(JSON.parse(await databaseStorage.loadRaw()));}catch(error){if(error?.name==='CatalogReadError')throw error;try{recoveryRaw=databaseStorage.persistedRaw||localStorage.getItem(KEY);}catch{}db={schema:1,id:crypto.randomUUID(),revision:0,updatedAt:new Date().toISOString(),products:[blankProduct()]};}
synchronizeProductWeights(db);
let backupMigrationError=false;try{await migrateLegacyDatabaseBackup({key:KEY});}catch{backupMigrationError=true;}
const workspaceHistory=createWorkspaceHistory();let modelMigration=Promise.resolve(),disposeAnalytics=()=>{},disposeTaxes=()=>{},disposeSales=()=>{},disposePrices=()=>{},disposeTopRefresh=()=>{},disposeStocks=()=>{};
db.templates??=[];db.sales??=[];db.filamentStock??=[];selected=db.products[0].id;saveError=!!databaseStorage.migrationError;
function product(){return db.products.find(p=>p.id===selected)||db.products[0];}
function toast(s){const el=$('#toast');el.textContent=s;el.classList.add('visible');setTimeout(()=>el.classList.remove('visible'),5000);}
function save(){if(recoveryRaw){toast('Сохранение заблокировано: сначала скачайте повреждённую базу через «Экспорт базы», затем загрузите исправную копию.');return false;}synchronizeProductWeights(db);db.revision++;db.updatedAt=new Date().toISOString();const revision=db.revision;const finish=ok=>{if(revision!==db.revision)return ok;savePending=false;saveError=!ok;const status=$('#saved');if(status)status.textContent=ok?'Сохранено на устройстве'+(databaseStorage.usesIndexedDB?' · IndexedDB':'')+' · '+new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):'Ошибка сохранения! Скачайте копию';if(!ok)toast('Не удалось сохранить данные ни в одном доступном хранилище. Скачайте полный ZIP.');return ok;};try{const result=databaseStorage.saveRaw(JSON.stringify(db));if(result?.then){savePending=true;if($('#saved'))$('#saved').textContent='Сохраняю на устройстве…';return result.then(()=>finish(true),()=>finish(false));}return finish(true);}catch{return finish(false);}}

async function backup(){await writeDatabaseBackup(JSON.stringify(db),{key:KEY});}
function download(data,name){downloadJsonText(JSON.stringify(data,null,2),name);}
function downloadJsonText(text,name){const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportDB({mode=jsonBackupMode}={}){if(recoveryRaw){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([recoveryRaw],{type:'application/json'}));a.download='workshop-recovery.json';a.click();return;}if(mode===newSkuBackupMode)return toast('Для переноса новых артикулов скачайте ZIP с моделями.');downloadBackupJson(()=>createBackupSnapshot(db,mode),'workshop-'+new Date().toISOString().slice(0,10)+'.json');}
function exportAndroidCosts(){
 if(recoveryRaw)throw Error('Для выгрузки себестоимости сначала восстановите базу.');
 const {text,count,skipped,partial}=androidCosts(db);
 downloadJsonText(text,'workshop-costs-android-'+new Date().toISOString().slice(0,10)+'.json');
 toast([`Товаров в файле — ${count}.`,
  partial?`С неполным расчётом — ${partial}.`:'',
  skipped?`Пропущено — ${skipped}. Проверьте артикулы и себестоимость.`:'',
  'Отправьте файл себе. На телефоне нажмите «Поделиться» → «Мастерская».'].filter(Boolean).join(' '));
}
function downloadBackupJson(snapshot,filename){
 try{download(snapshot(),filename);}
 catch(error){return localResult('Копия JSON','error',error.message);}
 localResult('Копия JSON','download',filename);
}
function exportCostsData(){
 if(recoveryRaw)throw Error('Для выгрузки себестоимости сначала восстановите базу.');
 downloadBackupJson(()=>createCostsDataSnapshot(db),'workshop-costs-'+new Date().toISOString().slice(0,10)+'.json');
}
async function importBackupJson(input,{costsOnly=false}={}){
 const file=input.files[0];
 input.value='';
 if(!file||fullBackupBusy)return;
 fullBackupBusy=true;
 lockBackupUI();
 const progress=showArchiveProgress('Загрузка JSON',{restore:true});
 progress.update({stage:'Читаем и проверяем файл'});
 try{
  if(!costsOnly&&file.size>maxBackupDatabaseSize)throw Error('Файл слишком большой');
  const raw=JSON.parse(await waitForBackupTask(file.text(),progress.signal));
  const costsData=raw?.format===costsDataFormat;
  if(costsOnly&&!costsData)throw Error('Выберите JSON, созданный кнопкой «Выгрузить себестоимость».');
  const incoming=validateDB(raw);
  const mode=backupMode(incoming);
  if(mode===newSkuBackupMode)throw Error('Для переноса новых артикулов загрузите ZIP с моделями.');
  if(costsData&&(mode!=='costs'||recoveryRaw))throw Error(mode!=='costs'
   ? 'Неверный формат файла себестоимости.'
   : 'Для восстановления повреждённой базы нужен полный бэкап.');
  const message=costsData
   ? 'Товаров в файле: '+incoming.products.length+'. Расчёты, PDF-этикетки, шаблоны и справочные цены будут добавлены или обновлены. Модели, фото и исходники сохранятся.'
   : backupModes[mode]+': '+(mode==='costs'
    ? 'обновить себестоимость и этикетки, сохранив остальные местные данные?'
    : 'заменить переносимые данные и нормы WB/Ozon? Очередь и филамент останутся местными.');
  progress.suspend();
  if(!await confirmAction(message+' Текущая база будет сохранена как резервная.',{
   title:costsData?'Загрузить себестоимость?':'Загрузить базу?',
   accept:'Загрузить',
  }))return;
  progress.resume();
  await progress.beginCommit();
  try{await changeDB(incoming);}catch(error){render();throw error;}
  toast(costsData?'Себестоимость загружена':'База загружена');
 }catch(error){if(progress.signal.aborted)toast('Загрузка остановлена. База не изменена.');else throw error;}finally{
  progress.close();
  fullBackupBusy=false;
  render();
 }
}
let fullBackupBusy=false;
function selectedBackupMode(){
 try{
  const mode=localStorage.getItem('workshop-backup-mode');
  return Object.hasOwn(backupModes,mode)?mode:'full';
 }catch{return 'full';}
}
const backupFormatHint='ZIP сохраняет фото и модели. JSON удобен для копии расчётов и PDF-этикеток.';
const backupModeDescriptions={
 full:'Товары, расчёты, фотографии, этикетки, модели, затраты и нормы WB/Ozon.',
 costs:'Выбранные товары, их расчёты, фото для списка, этикетки и модели. Состав можно уточнить перед выгрузкой.',
 [newSkuBackupMode]:'Расчёты, фото для списка и модели всех товаров.'
};
const backupModeRestoreDescriptions={
 full:'Заменяет данные из копии. Очередь печати и остатки филамента сохраняются на устройстве.',
 costs:'Добавляет или обновляет выбранные данные товаров по артикулу.',
 [newSkuBackupMode]:'Обновляет расчёты и фото для списка. Для новых артикулов модели загружаются автоматически, для существующих — по выбору группы или товара.'
};
document.addEventListener('click',event=>{
 if(event.target.closest?.('[data-setup-android]'))phoneSetupDialog(getMarketplaceCredentials(),phoneAds(window));
 if(event.target.closest?.('[data-pair-android]'))location.href='workshop-server://pair';
 if(event.target.closest?.('[data-open-server]'))location.href='workshop-server://open';
});
function renderBackupContent(){
 const mode=selectedBackupMode();
 return `<section class="panel backup-card quick-transfer" id="quick-transfer" tabindex="-1" aria-labelledby="quick-transfer-title">
  <h2 id="quick-transfer-title">Быстрый перенос</h2>
  <p>Передайте себестоимость и модели между компьютерами через один аккаунт Google. Каждая отправка заменяет предыдущую передачу. Бэкапы сохраняются отдельно.</p>
  <p>При загрузке обновятся все товары из ZIP, включая модели. Для расчёта применяются местные тарифы принтера и филамента, если они заданы.</p>
  <div class="sync-actions">
   <button type="button" class="backup-primary" id="quick-send" disabled>Выбрать и отправить</button>
   <button type="button" id="quick-receive" disabled>Загрузить всё из передачи</button>
   <button type="button" class="backup-settings-link" data-open-backup-settings>Подключить Google Drive</button>
  </div>
  <small data-drive-action-status></small>
 </section>
 <details class="panel backup-settings backup-disclosure" id="backup-settings">
  <summary>Настройки подключения и устройства</summary>
  <details class="backup-mode-guide">
   <summary>Сервер уведомлений на Mac</summary>
   <p>Оповещения о заказах и выкупах WB и Ozon на Android. Требуется установленное приложение «Мастерская · Сервер». После запуска браузер можно закрыть.</p>
   <div class="phone-link-buttons"><button type="button" data-setup-android>Подключить телефон</button><button type="button" data-pair-android>Принять ответ телефона</button><button type="button" data-open-server>Открыть сервер на Mac</button></div>
   <p>Для единого файла нужны Android 1.4.23 и сервер 1.6. Каждый телефон подключается отдельно.</p>
  </details>
  ${renderGoogleDriveSetup({clientId:config.clientId,status:googleStatus,driveId,origin:location.origin})}
  <details class="backup-mode-guide">
   <summary>Папка для этикеток и моделей</summary>
   <p>Выберите, куда сохранять файлы для печати. В Safari папка задаётся в компоненте macOS.</p>
   <button type="button" data-working-folder>Выбрать папку</button>
   <div data-working-recent></div>
   ${renderWindowsOpenerSettings()}
  </details>
  <details class="backup-mode-guide">
   <summary>Открыть «Мастерскую» на другом устройстве</summary>
   ${renderAppAccessGuide()}
  </details>
  <details class="backup-mode-guide">
   <summary>Сколько места занимает приложение</summary>
   <section class="storage-usage-panel" data-backup-storage></section>
  </details>
 </details>
 <section class="panel backup-card backup-download" aria-labelledby="backup-download-title">
  <header class="backup-section-heading">
   <h2 id="backup-download-title">Сохранить копию данных</h2>
   <div data-cloud-receipt hidden>
    <p role="status"></p>
    <button type="button" class="backup-settings-link">Показать результат выгрузки</button>
   </div>
   <p>Выберите состав копии, затем место сохранения.</p>
  </header>
  <fieldset class="backup-common-mode">
   <legend>Что сохранить</legend>
   <div class="backup-mode-options">
    ${Object.entries(backupModes).map(([key,label])=>`<label class="backup-mode-option">
     <input type="radio" name="backup-mode" data-backup-mode value="${key}" ${mode===key?'checked':''}>
     <span class="backup-mode-content">
      <strong>${key===newSkuBackupMode?'Себестоимость и модели':label}</strong>
      <span>${backupModeDescriptions[key]}</span>
      <span class="backup-mode-restore"><b>При загрузке</b>${backupModeRestoreDescriptions[key]}</span>
      <span class="backup-mode-tick" aria-hidden="true">✓</span>
     </span>
    </label>`).join('')}
   </div>
   <p id="backup-mode-description" class="backup-mode-status" aria-live="polite"></p>
   <small id="backup-mode-destinations">«Полный бэкап» и «Себестоимость и модели» сохраняются в подключённые облака отдельными архивами. «Только себестоимость» доступна в Google Drive. Токен Яндекс Диска можно указать в «API и доступах».</small>
  </fieldset>
  <div class="backup-methods">
   <div class="backup-method">
    <h3>Файл на компьютере</h3>
    <p>Скачайте архив ZIP и храните его в выбранной папке.</p>
    <div class="sync-actions"><button type="button" id="full-export" class="backup-primary">Скачать ZIP на компьютер</button></div>
   </div>
   <div class="backup-method">
    <h3 id="cloud-title">Копия в Google Drive</h3>
    <p id="cloud-description"></p>
    <p class="backup-connection-status" id="cloud-status" role="status"></p>
    <button type="button" class="backup-settings-link" data-open-backup-settings>Подключить Google Drive</button>
    <a id="drive-link" ${driveId?`href="https://drive.google.com/file/d/${encodeURIComponent(driveId)}/view"`:'hidden'} target="_blank" rel="noreferrer">Открыть файл в Google Drive ↗</a>
    <div class="sync-actions"><button type="button" id="drive-create" class="backup-primary" disabled>Выгрузить ZIP в Google Drive</button><button type="button" id="drive-only" hidden disabled>Выгрузить только в Google Drive</button></div>
   </div>
  </div>
  <details class="backup-mode-guide">
   <summary>Подробнее о составе копии</summary>

   <p>Размеры, вес и категории товаров входят во все режимы. Очередь печати и остатки филамента входят в архив для переезда, доступный в дополнительных действиях. Доступы к площадкам настраиваются на каждом устройстве.</p>
  </details>
 </section>
 <section class="panel backup-card backup-upload" aria-labelledby="backup-upload-title">
  <header class="backup-section-heading">
   <h2 id="backup-upload-title">Загрузить данные из копии</h2>
   <p>Выберите, где хранится ваша копия. Режим определяется по файлу, изменения показываются перед подтверждением.</p>
  </header>
  <div class="backup-methods">
   <div class="backup-method">
    <h3>Файл на компьютере</h3>
    <p>Откройте ZIP, который ранее скачали из «Мастерской».</p>
    <div class="sync-actions"><button type="button" data-backup-file="full-import">Выбрать ZIP на компьютере</button></div>
    <input id="full-import" type="file" accept=".zip,application/zip" hidden>
   </div>
   <div class="backup-method">
    <h3>Копия в Google Drive</h3>
    <p id="drive-load-mode"></p>
    <p class="backup-connection-status" data-drive-action-status role="status"></p>
    <button type="button" class="backup-settings-link" data-open-backup-settings>Подключить Google Drive</button>
    <p>Проверка скачает архив и проверит базу и вложения. Данные в «Мастерской» не изменятся.</p>
    <div class="sync-actions"><button type="button" id="drive-verify" disabled>Проверить копию Google Drive</button><button type="button" id="drive-load" disabled>Загрузить ZIP из Google Drive</button></div>
   </div>
  </div>
 </section>
 <section class="backup-extra" aria-labelledby="backup-extra-title">
  <h2 id="backup-extra-title">Дополнительные действия</h2>
  <details class="panel backup-disclosure backup-optional">
   <summary>Сохранить или загрузить файл расчётов JSON</summary>
   <p>JSON — файл с данными товаров и расчётами. Его используют для переноса данных и PDF-этикеток. Для фотографий и моделей используется архив ZIP.</p>
   <div class="backup-optional-grid">
    <section>
     <h3>Скачать файл расчётов</h3>
     <label>Что включить в JSON<select class="ui-select" data-json-backup-mode>
      <option value="costs">Только себестоимость</option>
      <option value="full">Полная база расчётов</option>
     </select></label>
     <p data-backup-format-hint>${backupFormatHint}</p>
     <div class="sync-actions"><button type="button" id="export">Скачать файл JSON</button></div>
    </section>
    <section>
     <h3>Загрузить имеющийся файл</h3>
     <p>Выберите файл с расширением .json, ранее сохранённый в «Мастерской». Перед загрузкой приложение покажет, какие данные изменятся.</p>
     <div class="sync-actions"><button type="button" data-backup-file="import">Выбрать файл JSON</button></div>
     <input id="import" type="file" accept=".json,application/json" hidden>
    </section>
   </div>
  </details>
  <details class="panel backup-disclosure backup-optional">
   <summary>Восстановить резервную копию этого устройства</summary>
   <p>Приложение сохраняет предыдущую базу перед загрузкой данных и некоторыми изменениями. Здесь можно вернуть эту копию, если текущие данные нужно восстановить.</p>
   <p data-previous-backup-status role="status">Проверяем сохранённую копию…</p>
   <div class="sync-actions"><button type="button" id="restore">Восстановить резервную базу</button></div>
  </details>
  <details class="panel backup-disclosure backup-optional">
   <summary>Перенести приложение целиком на другое устройство</summary>
   <p>Архив для переезда включает товары, расчёты, файлы, очередь печати и остатки филамента. При загрузке он полностью заменяет базу принимающего устройства.</p>
   <div class="sync-actions">
    <button type="button" id="transfer-export">Скачать ZIP для переезда</button>
    <button type="button" data-backup-file="full-import">Загрузить ZIP для переезда</button>
   </div>
  </details>
  <details class="panel backup-disclosure backup-optional">
   <summary>Перенести себестоимость вместе с этикетками</summary>
   <p>Файл JSON с расчётами, историей, шаблонами, PDF-этикетками и справочными ценами. При загрузке эти данные добавляются или обновляются у соответствующих товаров.</p>
   <div class="sync-actions">
    <button type="button" id="costs-data-export">Скачать себестоимость и этикетки</button>
    <button type="button" id="costs-data-import">Загрузить себестоимость и этикетки</button>
    <input type="file" id="costs-data-file" accept=".json,application/json" hidden>
   </div>
  </details>
  <details class="panel backup-disclosure backup-optional">
   <summary>Обновлять один и тот же файл на компьютере</summary>
   <p>Выберите существующий файл JSON. Затем можно записывать в него текущие расчёты или загружать данные из него в приложение.</p>
   <label>Что записывать в этот файл<select class="ui-select" data-shared-backup-mode>
    <option value="costs">Только себестоимость</option>
    <option value="full">Полная база расчётов</option>
   </select></label>
   <div class="sync-actions"><button type="button" id="pick-file">Выбрать файл JSON</button></div>
   <p id="file-status" role="status">${fileHandle?esc(fileHandle.name)+' · выбран':'Файл ещё не выбран'}</p>
   <div class="sync-actions">
    <button type="button" id="read-file" ${fileHandle?'':'disabled'}>Загрузить данные из файла</button>
    <button type="button" id="write-file" ${fileHandle?'':'disabled'}>Записать данные в файл</button>
   </div>
   <small>Прямое обновление файла доступно в браузерах с поддержкой выбора файла, например Chrome и Edge.</small>
  </details>
 </section>`;
}
function updateBackupModeLabels(){
 updateDriveControls();
 const mode=selectedBackupMode();
 $('#backup-mode-description').textContent=backupModes[mode]+'. '+backupModeDescriptions[mode]+' '+backupModeRestoreDescriptions[mode];document.querySelectorAll('[data-backup-mode]').forEach(input=>input.checked=input.value===mode);
 $('[data-json-backup-mode]').value=jsonBackupMode;
 $('[data-backup-format-hint]').textContent=jsonBackupMode==='full'?'Данные товаров, расчёты, затраты, нормы WB/Ozon и PDF-этикетки.':'Данные товаров, расчёты, шаблоны и PDF-этикетки.';
 $('#read-file').disabled=!fileHandle;
 $('#write-file').disabled=!fileHandle;
 $('[data-shared-backup-mode]').value=sharedBackupMode;
}
async function showPreviousBackupStatus(){
 const status=$('[data-previous-backup-status]');
 const button=$('#restore');
 if(!status)return;
 button.disabled=true;
 try{
  const previous=await readDatabaseBackup({key:KEY});
  if(!status.isConnected)return;
  const date=new Date(previous._backupAt||previous.updatedAt);
  status.textContent='Сохранённая копия'+(Number.isNaN(date.getTime())?'':' от '+date.toLocaleString('ru-RU'))+' · товаров: '+previous.products.length;
  button.disabled=fullBackupBusy;
 }catch{
  if(status.isConnected)status.textContent='На этом устройстве пока нет автоматически сохранённой копии.';
 }
}
function lockBackupUI(){
 for(const el of document.querySelectorAll('button:not([data-backup-stop]),input,select')){
  if(!el.disabled&&el.closest('.sidebar'))el.dataset.backupLocked='';
  el.disabled=true;
 }
}
function localResult(mode,state,detail,archive){
 showBackupResult({mode,archive,items:[{name:'На компьютере',state,detail}]});
}
function showArchiveProgress(title,{restore=false}={}){
 const controller=new AbortController();
 let committing=false;
 const dialog=document.createElement('dialog');
 dialog.className='product-category-dialog archive-progress-dialog';
 dialog.setAttribute('aria-labelledby','backup-progress-title');
 dialog.innerHTML='<h2 id="backup-progress-title"></h2><p data-progress-stage role="status"></p><progress max="100" aria-label="Прогресс архива"></progress><p data-progress-detail></p><p data-stop-hint></p><div class="file-actions"><button type="button" data-backup-stop>Стоп</button></div>';
 dialog.querySelector('h2').textContent=title;
 const button=dialog.querySelector('[data-backup-stop]'),hint=dialog.querySelector('[data-stop-hint]');
 hint.textContent=restore?'Можно остановить до начала записи в базу.':'Можно остановить подготовку и передачу архива.';
 button.onclick=()=>{
  if(committing||controller.signal.aborted)return;
  button.disabled=true;
  controller.abort(new DOMException('Операция остановлена','AbortError'));
  dialog.querySelector('[data-progress-stage]').textContent='Останавливаем…';
 };
 dialog.oncancel=event=>{event.preventDefault();button.click();};
 document.body.append(dialog);dialog.showModal();
 return {
  signal:controller.signal,
  update({stage,done,total,unit}){
   controller.signal.throwIfAborted();
   dialog.querySelector('[data-progress-stage]').textContent=stage;
   const bar=dialog.querySelector('progress'),detail=dialog.querySelector('[data-progress-detail]');
   if(Number.isFinite(total)&&total>0&&Number.isFinite(done)){
    const percent=Math.min(100,Math.round(done/total*100));bar.value=percent;
    detail.textContent=percent+'%'+(unit==='files'?' · '+done+' из '+total+' файлов':unit==='bytes'?' · '+(done/1048576).toFixed(1)+' из '+(total/1048576).toFixed(1)+' МБ':'');
   }else{bar.removeAttribute('value');detail.textContent=unit==='bytes'&&Number.isFinite(done)?'Скачано '+(done/1048576).toFixed(1)+' МБ':'Пожалуйста, дождитесь завершения';}
  },
  suspend(){dialog.close();},
  resume(){controller.signal.throwIfAborted();if(!dialog.open)dialog.showModal();},
  async beginCommit(){
   await backupCheckpoint(controller.signal);
   committing=true;button.disabled=true;
   hint.textContent='Идёт запись в базу — остановка недоступна. Дождитесь завершения.';
  },
  close(){dialog.close();dialog.remove();}
 };
}
async function prepareCostsExport(database, records, mode) {
 if(mode!=='costs')return {database,records};
 const files=records.map(record=>({...record,productId:record.owner.slice(database.id.length+1)}));
 const selection=await selectCostsTransfer({database,files},{exporting:true});
 return selection&&{database:selection.database,records:selection.files.map(({productId,...record})=>record)};
}
async function prepareBackupArchive(mode,{replaceAll=false,onSnapshot,onProgress=()=>{},signal}={}){
 await waitForBackupTask(modelMigration,signal);
 await waitForBackupTask(databaseStorage.flush(),signal);
 signal?.throwIfAborted();
 const snapshot=structuredClone(db);
 const fileLists=snapshot.products.map(p=>listFiles(snapshot.id+':'+p.id));
 if(mode!==newSkuBackupMode)fileLists.push(listFiles(snapshot.id+':marketplace-photos'));
 const records=(await waitForBackupTask(Promise.all(fileLists),signal)).flat();
 const selection=await prepareCostsExport(snapshot,records,mode);
 if(!selection)return;
 signal?.throwIfAborted();
 onProgress({stage:'Собираем товары и файлы'});
 const chosen=selection.database, included=selection.records;
 const photos=new Set(included.filter(file=>file.category==='product-image').map(file=>file.owner));
 let unavailablePhotos=0;
 for(const product of chosen.products){
  await backupCheckpoint(signal);
  const owner=chosen.id+':'+product.id;
  if(photos.has(owner))continue;
  try{
   if(!await ensureProductImage(chosen,product,{download:false}))unavailablePhotos++;
   included.push(...(await listFiles(owner)).filter(file=>file.category==='product-image'));
  }catch{unavailablePhotos++;}
 }
 const zip=await createFullBackup(chosen,included,{mode,replaceAll,onSnapshot,onProgress,signal});
 const modelCount=await verifyCreatedBackup(zip,mode,chosen,included,{signal,onProgress});
 return {zip,count:chosen.products.length,modelCount,unavailablePhotos,warning:modelRestoreWarning(mode,chosen,included)};
}
async function exportFullArchive({replaceAll=false}={}){
 if(fullBackupBusy)return;
 if(recoveryRaw){exportDB();return localResult('ZIP','error','Сначала восстановите базу. Вместо архива запрошено скачивание исходного JSON.');}
 fullBackupBusy=true;
 lockBackupUI();
 let progress,archive,filename,problem;
 const mode=replaceAll?'full':selectedBackupMode();
 try{
  progress=showArchiveProgress('Создание архива');
  progress.update({stage:'Подготавливаем данные и файлы'});
  archive=await prepareBackupArchive(mode,{replaceAll,onProgress:progress.update,signal:progress.signal});
  if(!archive)return;
  progress.signal.throwIfAborted();
  filename='workshop-'+(replaceAll?'transfer':mode)+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';
  downloadBlob(archive.zip,filename);
 }catch(error){problem=error;}
 finally{
  progress?.close();fullBackupBusy=false;render();
  const label=replaceAll?'Архив для переезда':backupModes[mode];
  if(progress?.signal.aborted)localResult(label,'stopped','Создание архива отменено.');
  else if(problem)localResult(label,'error',problem.message);
  else if(archive)localResult(label,'download',[filename,archive.warning].filter(Boolean).join(' '),archive);
 }
}
function selectCostsTransfer(parsed,{exporting=false}={}) {
 const products = parsed.database.products;
 const models = parsed.files.filter(file => file.category === 'model');
 const modelsByProduct = new Map(products.map(product => [
  product.id, models.filter(file => file.productId === product.id)
 ]));
 const selectedProducts = new Set(products.map(product => product.id));
 const selectedModels = new Set(models);
 const partsByProduct = new Map(products.map(product=>[product.id,{
  parameters:product.transferParts?.parameters!==false,
  label:!!product.labelPdf&&product.transferParts?.label!==false
 }]));
 const dialog = document.createElement('dialog');
 dialog.className = 'costs-transfer-picker';
 dialog.setAttribute('aria-label', 'Выбор товаров и моделей');
 dialog.innerHTML = `<h2>${exporting?'Что выгрузить в архив':'Что перенести из архива'}</h2>
 <p>Фото для отображения в списке переносится вместе с каждым выбранным товаром.</p>
 <label>Поиск по артикулу или названию<input type="search" data-transfer-search placeholder="Введите часть артикула"></label>
 <div class="file-actions"><button type="button" data-transfer-mark="all">Отметить найденные</button><button type="button" data-transfer-mark="none">Снять все отметки</button></div>

 <div class="costs-transfer-list"></div>
 <p data-transfer-summary role="status"></p>
 <form method="dialog" class="file-actions"><button value="apply">Продолжить</button><button value="cancel">Отмена</button></form>`;
 const list = dialog.querySelector('.costs-transfer-list');
 const search = dialog.querySelector('[data-transfer-search]');
 const visible = () => products.filter(product =>
  (product.sku+' '+product.name).toLowerCase().includes(search.value.trim().toLowerCase())
 );
 const hasParts = id => {
  const parts=partsByProduct.get(id);
  return parts.parameters||parts.label||modelsByProduct.get(id).some(file=>selectedModels.has(file));
 };
 const updateSummary = () => {
  const count = models.filter(file => selectedProducts.has(file.productId) && selectedModels.has(file)).length;
  dialog.querySelector('[data-transfer-summary]').textContent = 'Товаров выбрано: '+[...selectedProducts].filter(hasParts).length+' · файлов моделей: '+count;
  dialog.querySelector('[value="apply"]').disabled = ![...selectedProducts].some(hasParts);
 };
 const draw = () => {
  list.replaceChildren();
  for (const product of visible()) {
   const row = document.createElement('fieldset');
   const files = modelsByProduct.get(product.id);
   row.innerHTML = `<label><input type="checkbox" data-transfer-product> <strong>${esc(product.sku||product.name)}</strong> <span>${esc(product.sku?product.name:'')}</span></label>`;
   const check = row.querySelector('[data-transfer-product]');
   check.checked = selectedProducts.has(product.id);
   check.onchange = () => {
    if(check.checked)selectedProducts.add(product.id);
    else selectedProducts.delete(product.id);
    for(const fileCheck of row.querySelectorAll('[data-transfer-file],[data-transfer-part]'))fileCheck.disabled=!check.checked||fileCheck.hasAttribute('data-unavailable');
    updateSummary();
   };
   const parts=partsByProduct.get(product.id);
   for(const [key,title] of [['parameters','Все параметры карточки'],['label','Этикетка PDF']]){
    const available=key==='parameters'?product.transferParts?.parameters!==false:!!product.labelPdf&&product.transferParts?.label!==false;
    const label=document.createElement('label');
    label.innerHTML=`<input type="checkbox" data-transfer-part="${key}"> ${title}${available?'':' · нет в архиве'}`;
    const input=label.querySelector('input');
    input.checked=parts[key];
    input.disabled=!available||!check.checked;
    if(!available)input.dataset.unavailable='';
    input.onchange=()=>{parts[key]=input.checked;updateSummary();};
    row.append(label);
   }
   for(const file of files){
    const label = document.createElement('label');
    label.innerHTML = `<input type="checkbox" data-transfer-file> ${file.plateQuantity||1} шт. · ${esc(file.name)}`;
    const fileCheck = label.querySelector('input');
    fileCheck.checked = selectedModels.has(file);
    fileCheck.disabled = !check.checked;
    fileCheck.onchange = () => {
     if(fileCheck.checked)selectedModels.add(file);
     else selectedModels.delete(file);
     updateSummary();
    };
    row.append(label);
   }
   list.append(row);
  }
  if(!list.children.length)list.textContent='По этому запросу ничего не найдено.';
  updateSummary();
 };
 search.oninput=draw;
 dialog.querySelector('[data-transfer-mark="all"]').onclick=()=>{
  for(const product of visible()){
   selectedProducts.add(product.id);
   partsByProduct.set(product.id,{parameters:product.transferParts?.parameters!==false,label:!!product.labelPdf&&product.transferParts?.label!==false});
   for(const file of modelsByProduct.get(product.id))selectedModels.add(file);
  }
  draw();
 };
 dialog.querySelector('[data-transfer-mark="none"]').onclick=()=>{selectedProducts.clear();draw();};
 draw();
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{
   const chosen=products.filter(product=>selectedProducts.has(product.id)&&hasParts(product.id));
   const ids=new Set(chosen.map(product=>product.id));
   const result=dialog.returnValue==='apply'&&chosen.length?{
    database:{
     ...parsed.database,
     products:chosen.map(product=>{
      const transferParts=partsByProduct.get(product.id);
      const copy=transferParts.parameters?{...product}:{
       ...blankProduct(),id:product.id,sku:product.sku,name:product.name,
       printModel:product.printModel,plateCapacity:product.plateCapacity
      };
      const hasModel=modelsByProduct.get(product.id).some(file=>selectedModels.has(file))||
       models.some(file=>ids.has(file.productId)&&selectedModels.has(file)&&(file.fileId||file.id)===product.printModel?.fileId);
      if(!hasModel){delete copy.printModel;delete copy.plateCapacity;}
      if(transferParts.label)copy.labelPdf=product.labelPdf;
      else delete copy.labelPdf;
      return {...copy,transferParts};
     }),
     templates:chosen.length===products.length&&chosen.every(p=>partsByProduct.get(p.id).parameters)?parsed.database.templates:[]
    },
    files:parsed.files.filter(file=>ids.has(file.productId)&&(file.category==='product-image'||(file.category==='model'?selectedModels.has(file):partsByProduct.get(file.productId).parameters)))
   }:null;
   dialog.remove();
   resolve(result);
  },{once:true});
  document.body.append(dialog);
  dialog.showModal();
 });
}
function modelUpdatePicker(choices,selected,quick=false){
 const root=document.createElement('section');
 root.className='model-updates';
 root.innerHTML=`<strong>${quick?'Группы и товары':'Обновить модели существующих товаров'}</strong>
 <input type="search" aria-label="Группа, артикул или название" placeholder="Группа, артикул или название">
 <label><input type="checkbox" data-all><span>Выбрать все</span></label>
 <div class="costs-transfer-list"></div><output role="status"></output>`;
 const search=root.querySelector('input[type=search]'),list=root.querySelector('.costs-transfer-list');
 const all=root.querySelector('[data-all]');
 function draw(){
  const query=search.value.trim().toLowerCase(),groups=new Map();
  for(const {current,models} of choices){
   const group=current.productGroup?.trim()||'Без группы';
   if(![group,current.sku,current.name].join(' ').toLowerCase().includes(query))continue;
   if(!groups.has(group))groups.set(group,[]);
   groups.get(group).push({current,models});
  }
  list.replaceChildren();
  const checks=[];
  const bind=(box,ids)=>{
   checks.push({box,ids});
   box.onchange=()=>{
    for(const id of ids)box.checked?selected.add(id):selected.delete(id);
    for(const row of list.querySelectorAll('[data-product]'))row.checked=selected.has(row.value);
    sync();
   };
  };
  function sync(){
   for(const {box,ids} of checks){
    const count=ids.filter(id=>selected.has(id)).length;
    box.checked=count>0&&count===ids.length;
    box.indeterminate=count>0&&!box.checked;
   }
   const accept=quick&&root.closest('dialog')?.querySelector('.confirm-accept');
   if(accept)accept.disabled=!selected.size;
   root.querySelector('output').textContent='Выбрано товаров: '+selected.size+' из '+choices.length;
  }
  const visible=[];
  for(const [group,items] of groups){
   const section=document.createElement(quick?'details':'fieldset');
   if(quick)section.open=!!query;
   section.innerHTML=quick?`<summary><input type="checkbox" data-group-models aria-label="Выбрать группу ${esc(group)}"> ${esc(group)} · ${items.length}</summary>`:`<legend>${esc(group)} · ${items.length}</legend>
    <label><input type="checkbox" data-group-models>${query?'Выбрать найденные в группе':'Выбрать всю группу'}</label>`;
   const ids=items.map(item=>item.current.id);
   visible.push(...ids);
   bind(section.querySelector('input'),ids);
   for(const {current,models} of items){
    const label=document.createElement('label');
    const names=[...models].sort(([a],[b])=>a-b).map(([qty,file])=>qty+' шт. · '+file.name);
    label.innerHTML=`<input type="checkbox" data-product><span><b>${esc(current.sku)}</b> · ${esc(current.name)}${quick?'':'<small>'+esc(names.join(' • '))+'</small>'}</span>`;
    const box=label.querySelector('input');
    box.value=current.id;
    box.checked=selected.has(current.id);
    bind(box,[current.id]);
    section.append(label);
   }
   list.append(section);
  }
  all.disabled=!visible.length;
  all.nextElementSibling.textContent=query?'Выбрать все найденные':'Выбрать все';
  if(!visible.length)list.textContent='Ничего не найдено';
  bind(all,visible);
  sync();
 }
 search.oninput=draw;
 draw();
 return root;
}
async function restoreFullArchive(file,{cloud=false,progress:existingProgress}={}){
 if(!file||fullBackupBusy&&!cloud)return;fullBackupBusy=true;lockBackupUI();const progress=existingProgress||showArchiveProgress('Загрузка из архива',{restore:true});progress.update({stage:'Читаем архив'});
 try{toast('Проверяю полный архив…');let parsed=await parseFullBackup(file,{onProgress:progress.update,signal:progress.signal});const mode=backupMode(parsed.database);progress.suspend();
 const modelUpdates=new Set();
 let costImport=null;
 if(mode===newSkuBackupMode){
  if(recoveryRaw)throw Error('Для восстановления повреждённой базы нужен полный бэкап.');
  costImport=planNewSkuImport(parsed.database,db);
  if(!costImport.length){toast('В архиве нет товаров, которые можно сопоставить или добавить.');return;}
 }
 if(mode==='costs'){
  if(recoveryRaw)throw Error('Для восстановления повреждённой базы нужен полный бэкап.');
  parsed=await selectCostsTransfer(parsed);
  if(!parsed)return;
 }
 if(costImport){
  const updated=costImport.filter(item=>item.current).length;
  const added=costImport.length-updated;
  const skipped=parsed.database.products.length-costImport.length;
  const choices=existingModelChoices(costImport,parsed.files);
  const content=choices.length?modelUpdatePicker(choices,modelUpdates):null;
  const message=`Обновим расчёты и фото у существующих товаров (${updated}). Добавим новых товаров: ${added}.`
   +(added?' Модели новых артикулов загрузятся автоматически.':'')
   +(updated&&!choices.length?' Для существующих артикулов в архиве нет моделей.':'')
   +(skipped?` Пропущено неоднозначных совпадений: ${skipped}.`:'');
  if(!await confirmAction(message,{title:'Загрузить себестоимость и модели?',accept:'Загрузить',content}))return;
 }else if(!await confirm('Восстановить '+parsed.database.products.length+' товаров и '+parsed.files.length+' файлов из архива? '+backupModes[mode]+'. '+(parsed.replaceAll?'Локальная база будет полностью заменена, включая очередь печати и остатки филамента.':mode==='costs'?'Будут перенесены отмеченные параметры, этикетки, файлы моделей и фото товаров для списка.':'Нормы WB/Ozon, затраты и остальные переносимые данные будут заменены содержимым архива. Очередь печати и остатки филамента сохранятся.')+' Предыдущая база и её файлы останутся доступны через «Восстановить резервную базу».'))return;
 progress.resume();
 await progress.beginCommit();
 const restored=await commitFullRestore(parsed,{modelUpdates,onProgress:progress.update,localDatabase:db,savePrevious:backup,writeFiles:putFiles,commitDatabase:async database=>{synchronizeProductWeights(database);database.revision++;database.updatedAt=new Date().toISOString();await databaseStorage.saveRaw(JSON.stringify(database));}});
 db=restored;recoveryRaw=null;
 if(!costImport)selected=db.products[0].id;
 toast(costImport?'Себестоимость загружена · товаров: '+costImport.length:mode==='costs'?'Выбранные товары и файлы перенесены':'База и все файлы восстановлены из архива');return true;
 }catch(error){
  if(!cloud&&progress.signal.aborted)toast('Загрузка остановлена. База не изменена.');
  else if(error?.name==='QuotaExceededError')throw Error('Для восстановления не хватило места в хранилище браузера. Откройте обычное окно вместо приватного или освободите место на диске. Не очищайте данные «Мастерской».');
  else throw error;
 }finally{if(!cloud){progress.close();fullBackupBusy=false;render();}}
}
async function changeDB(x){x=applyBackupSnapshot(x,db);validateDB(x);await backup();const previous=db,oldSelected=selected;recoveryRaw=null;db=x;selected=db.products[0].id;const result=save();if((result?.then?await result:result)===false){db=previous;selected=oldSelected;throw Error('Не удалось сохранить загруженную базу');}render();}
function downloadBlob(blob,name){if(/\.(3mf|stl|step|stp|obj|gcode)$/i.test(name))return workingDownloads.save(blob,name,'model',{notify:toast});return downloadBrowserFile(blob,name);}
function downloadBrowserFile(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
const productImageUrls=new Map();
async function hydrateProductImages(scope=document){
 for(const img of scope.querySelectorAll('[data-product-image]')){
  try{const imageProduct=db.products.find(product=>product.id===img.dataset.productImage);const file=imageProduct?await ensureProductImage(db,imageProduct,{download:false}):null;if(!img.isConnected)continue;const previous=productImageUrls.get(img);if(previous)URL.revokeObjectURL(previous);productImageUrls.delete(img);if(!file){img.hidden=true;img.removeAttribute('src');continue;}const url=URL.createObjectURL(file.blob);productImageUrls.set(img,url);img.onerror=()=>{img.hidden=true;img.removeAttribute('src');img.title='Фото не удалось прочитать. Прикрепите изображение заново.';};img.src=url;img.hidden=false;}catch{img.hidden=true;}
 }
 for(const [img,url] of productImageUrls)if(!img.isConnected){URL.revokeObjectURL(url);productImageUrls.delete(img);}
}
function mountProductImage(){
 const p=product(),heading=document.querySelector('main>.heading');if(space!=='cost'||!heading)return;
 const panel=document.createElement('div');panel.className='cost-product-image';panel.innerHTML=`<img data-product-image="${esc(p.id)}" alt="Изображение товара" hidden><div><label class="file-button">${actionIcon('upload')}<span>Прикрепить изображение</span><input type="file" accept="image/jpeg,image/png,image/webp" hidden></label><button type="button" data-remove-image>${actionIcon('remove')}<span>Удалить изображение</span></button><button type="button" data-reveal-catalogue-product>${actionIcon('search')}<span>Активировать в списке</span></button><small>Фото хранится в базе и переносится с товаром во всех режимах ZIP. JPG, PNG или WebP · до 10 МБ.</small></div><aside class="image-profit-summary"><strong>Прибыль на изделие</strong><div data-product-profit-summary>${profitSummary(p)}</div></aside>`;heading.prepend(panel);
 panel.querySelector('[data-reveal-catalogue-product]').onclick=()=>revealCatalogueProduct(p.id);
 panel.querySelector('input').onchange=safe(async event=>{if(recoveryRaw)throw Error('Сначала восстановите базу расчётов');const file=event.target.files[0];if(!file)return;if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Выберите JPG, PNG или WebP');if(file.size>10*1024*1024)throw Error('Изображение должно быть не больше 10 МБ');const url=URL.createObjectURL(file);try{await new Promise((resolve,reject)=>{const image=new Image();image.onload=resolve;image.onerror=()=>reject(Error('Не удалось прочитать изображение'));image.src=url;});}finally{URL.revokeObjectURL(url);}const owner=db.id+':'+p.id,old=(await listFiles(owner)).filter(f=>f.category==='product-image');await putFile({id:crypto.randomUUID(),owner,category:'product-image',name:file.name,createdAt:new Date().toISOString(),blob:file});for(const f of old)await deleteFile(f.id);await hydrateProductImages();toast('Изображение товара сохранено');});
 panel.querySelector('[data-remove-image]').onclick=safe(async()=>{for(const file of (await listFiles(db.id+':'+p.id)).filter(f=>f.category==='product-image'))await deleteFile(file.id);await hydrateProductImages();toast('Изображение удалено');});hydrateProductImages(panel);
}
const fileCategories=[['model','Модель для печати','STL, 3MF, STEP и другие файлы. Скачайте модель, откройте её в Bambu Studio, выберите настройки и отправьте на принтер. Прямая отправка из приложения не подключена.'],['source-wb','Исходники карточки WB','Все материалы карточки WB: фотографии, проекты, тексты и готовые изображения. Скачайте ZIP для редактирования с ИИ и добавьте новые версии.'],['source-ozon','Исходники карточки Ozon','Отдельный комплект всех материалов карточки Ozon. Скачайте ZIP для редактирования с ИИ и добавьте новые версии.']];
async function plateModels(database, product) {
 const choices = new Map();
 try { choices.set(1, await selectedPrintModel(database, product)); } catch {}
 const files = (await listFiles(database.id + ':' + product.id)).sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
 for (const file of files) {
  if (file.category === 'model' && file.plateQuantity >= 2 && file.plateQuantity <= (product.plateCapacity || 1)) choices.set(file.plateQuantity, file);
 }
 return choices;
}
async function openPlateModel(product) {
 await modelMigration.catch(()=>{});
 const choices = await plateModels(db, product);
 if (!choices.size) throw Error('Прикрепите модель в разделе «Файлы товара».');
 if (document.querySelector('.plate-picker[open]')) return;
 const capacity = product.plateCapacity || 1;
 if (capacity === 1) {
  const file = choices.get(1);
  return downloadBlob(file.blob, file.name);
 }
 const dialog = document.createElement('dialog');
 dialog.className = 'plate-picker';
 dialog.setAttribute('aria-label', 'Количество деталей на пластине');
 dialog.innerHTML = `<h2>Количество деталей на пластине</h2><p>${esc(product.name || product.sku)}</p><div class="plate-keypad">${Array.from({length:capacity}, (_,index)=>{
  const quantity=index+1,file=choices.get(quantity);
  return `<button type="button" data-plate-choice="${quantity}" ${file?'':'disabled'} aria-label="${quantity} шт. ${file?esc(file.name):'модель не прикреплена'}">${quantity}</button>`;
 }).join('')}</div><form method="dialog"><button>Отмена</button></form>`;
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.querySelectorAll('[data-plate-choice]').forEach(button=>button.onclick=safe(async()=>{
  const file=choices.get(Number(button.dataset.plateChoice));
  dialog.close();
  await downloadBlob(file.blob,file.name);
 }));
 document.body.append(dialog);
 dialog.showModal();
}
function renderPlateSettings(capacity, plateFiles) {
 return `<div class="plate-settings"><strong>Максимум деталей на пластине</strong><div class="file-actions"><button type="button" data-plate-step="-1" ${capacity<=1?'disabled':''} aria-label="Уменьшить вместимость">−</button><output>${capacity}</output><button type="button" data-plate-step="1" ${capacity>=100?'disabled':''} aria-label="Увеличить вместимость">+</button></div>${Array.from({length:capacity-1},(_,index)=>{const quantity=index+2,file=plateFiles.find(file=>file.plateQuantity===quantity);return `<div class="plate-slot"><span><strong>${quantity} шт.</strong> · ${file?esc(file.name):'Файл не прикреплён'}</span><label class="file-button">${file?'Заменить файл':'Прикрепить файл'}<input type="file" data-file-upload="model" data-plate-quantity="${quantity}" aria-label="Модель для ${quantity} деталей" hidden></label></div>`;}).join('')}</div>`;
}
async function renderFiles(){
 await modelMigration.catch(()=>{});const p=product(),owner=db.id+':'+p.id,container=$('#product-files');
 try{const files=await listFiles(owner),models=(await groupPrintModels(db,p)).filter(file=>!file.plateQuantity);const capacity=p.plateCapacity||1;const plateFiles=files.filter(file=>file.category==='model'&&file.plateQuantity).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));let chosenModel=null;try{chosenModel=await selectedPrintModel(db,p);}catch{}for(const file of files){if(['source','ready'].includes(file.category)){file.category=p.platform?.startsWith('Ozon')?'source-ozon':'source-wb';await putFile(file);}}if(container!==$('#product-files')||product().id!==p.id)return;
 const fileList=key=>`<ul class="attachment-list">${files.filter(f=>f.category===key).map(f=>`<li><span>${esc(f.name)}<small>${(f.blob.size/1024/1024).toFixed(2)} МБ · ${esc(new Date(f.createdAt).toLocaleString('ru-RU'))}</small></span><button data-file-download="${f.id}">Скачать</button><button data-file-delete="${f.id}">Удалить</button></li>`).join('')||'<li class="empty">Файлы этого товара пока не добавлены</li>'}</ul>`;
 container.innerHTML=fileCategories.filter(([key])=>key==='model').map(([key,title,hint])=>key==='model'?`<fieldset class="packaging-group print-model-panel"><legend>${title}</legend><p class="group-hint">Укажите вместимость пластины и прикрепите готовый файл раскладки для каждого количества. Основная модель используется для одной детали.</p><div class="print-model-toolbar"><div class="print-model-actions"><label class="file-button print-model-upload">${chosenModel?'Заменить файл для 1 шт.':'Прикрепить файл для 1 шт.'}<input type="file" data-file-upload="model" hidden></label><button type="button" id="print-model-download" ${chosenModel||plateFiles.some(file=>file.plateQuantity<=capacity)?'':'disabled'}>Печать модели</button></div><label>Модель для 1 детали<select id="print-model-select"><option value="">${models.length?'Выберите сохранённый файл':'Модель ещё не выбрана'}</option>${models.map(f=>`<option value="${esc(f.id)}" ${chosenModel?.id===f.id?'selected':''}>${esc(f.name)}</option>`).join('')}</select></label></div><div class="print-model-meta"><span>Модель варианта: <strong>${esc(p.sku||p.name)}</strong></span>${chosenModel?`<span>${(chosenModel.blob.size/1024/1024).toFixed(2)} МБ</span>`:'<span>Загрузите файл или выберите из сохранённых.</span>'}</div>${renderPlateSettings(capacity,plateFiles)}<details class="print-model-library"><summary>Сохранённые файлы товара · ${files.filter(f=>f.category==='model').length}</summary>${fileList('model')}<button data-file-zip="model" ${files.some(f=>f.category==='model')?'':'disabled'}>Скачать модели товара ZIP</button></details></fieldset>`:`<fieldset class="packaging-group"><legend>${title}</legend><p class="group-hint">${hint}</p><div class="file-actions"><label class="file-button">Добавить файлы<input type="file" multiple data-file-upload="${key}" hidden></label><button data-file-zip="${key}" ${files.some(f=>f.category===key)?'':'disabled'}>Скачать исходники ZIP</button></div>${fileList(key)}</fieldset>`).join('');
 const design=$('#card-design-files');if(design){design.innerHTML=`<div class="card-design-actions"><label class="file-button card-design-upload">${actionIcon('upload')}<span>Прикрепить ZIP-архив</span><input type="file" accept=".zip,application/zip" data-design-zip hidden></label><label class="file-button card-design-upload">${actionIcon('upload')}<span>Выбрать файлы и сохранить ZIP</span><input type="file" multiple data-design-upload hidden></label></div>${fileList('card-design')}<p class="card-design-status" role="status"></p>`;design.querySelector('[data-design-zip]').onchange=safe(async event=>{if(recoveryRaw)throw Error('Сначала восстановите базу расчётов');const file=event.target.files[0];if(!file)return;const record=await attachCardDesignZip(owner,file);await putFile(record);await renderFiles();toast(record.zipNameWarning||'ZIP-архив сохранён в приложении');});design.querySelector('[data-design-upload]').onchange=safe(async event=>{if(recoveryRaw)throw Error('Сначала восстановите базу расчётов');const input=event.target;if(!input.files.length)return;input.disabled=true;const status=design.querySelector('[role=status]');status.textContent='Создаю и сохраняю архив…';try{const record=await createCardDesignArchive(owner,input.files,p.sku||p.name);await putFile(record);await renderFiles();toast('Архив материалов сохранён в приложении');}catch(error){input.disabled=false;status.textContent=error.message;throw error;}});}
 $('#all-product-files').disabled=!files.length;
 container.querySelector('#print-model-select').onchange=safe(async event=>{const file=models.find(f=>f.id===event.target.value);if(!file)return;assignPrintModel(db,p,file);save();await renderFiles();await refreshCatalogueFileStates();});container.querySelector('#print-model-download').onclick=safe(()=>openPlateModel(p));
 container.querySelectorAll('[data-plate-step]').forEach(button=>button.onclick=safe(async()=>{
  if(recoveryRaw)throw Error('Сначала восстановите базу расчётов');
  const previous=p.plateCapacity;
  p.plateCapacity=Math.max(1,Math.min(100,(previous||1)+Number(button.dataset.plateStep)));
  try { if(await save()===false)throw Error('Не удалось сохранить вместимость'); }
  catch(error){p.plateCapacity=previous;throw error;}
  await renderFiles();await refreshCatalogueFileStates();
 }));
 container.querySelectorAll('[data-file-upload]').forEach(input=>input.onchange=safe(async()=>{if(recoveryRaw)throw Error('Сначала восстановите базу расчётов');input.disabled=true;try{for(const file of input.files){if(file.size>100*1024*1024)throw Error('Максимальный размер одного файла — 100 МБ');const record={id:crypto.randomUUID(),owner,category:input.dataset.fileUpload,name:file.name,createdAt:new Date().toISOString(),blob:file};if(input.dataset.plateQuantity){
  const quantity=Number(input.dataset.plateQuantity);
  if(quantity>(p.plateCapacity||1))throw Error('Количество превышает вместимость пластины');
  if(!/\.(3mf|stl|step|stp|obj|gcode)$/i.test(file.name))throw Error('Выберите файл модели для печати');
  const existing=plateFiles.find(item=>item.plateQuantity===quantity);
  await putFile({...record,id:existing?.id||record.id,plateQuantity:quantity});
 }else if(record.category==='model')await replacePrintModel(db,p,record,save);else await putFile(record);}toast(input.dataset.plateQuantity?'Модель для '+input.dataset.plateQuantity+' шт. сохранена.':input.dataset.fileUpload==='model'?'Модель заменена. Старый файл удалён из этого товара.':'Файлы сохранены на этом устройстве');}finally{await renderFiles();await refreshCatalogueFileStates();}}));
 document.querySelectorAll('.product-files [data-file-download]').forEach(button=>button.onclick=safe(async()=>{const f=await getFile(button.dataset.fileDownload);if(!f||f.owner!==owner)throw Error('Файл не найден');let blob=f.blob;if(f.category==='card-design'){try{blob=await normalizeZipNames(f.blob);if(blob!==f.blob)await putFile({...f,blob});}catch(error){toast(error.message);}}await downloadBlob(blob,f.name);}));
 document.querySelectorAll('.product-files [data-file-delete]').forEach(button=>button.onclick=safe(async()=>{const f=await getFile(button.dataset.fileDelete);if(!f||f.owner!==owner)return;if(!await confirm('Удалить файл «'+f.name+'» с этого устройства? Скачайте копию перед удалением.'))return;await deleteFile(f.id);for(const q of db.products)if(q.printModel?.fileId===f.id)delete q.printModel;save();await renderFiles();await refreshCatalogueFileStates();}));
 async function exportFiles(category){const chosen=(await listFiles(owner)).filter(f=>!category||f.category===category);const entries=chosen.map((f,i)=>({name:f.category+'/'+String(i+1).padStart(3,'0')+'-'+safeFilename(f.name),blob:f.blob}));entries.push({name:'Товар.json',blob:new Blob([JSON.stringify({name:p.name,sku:p.sku,colorCode:p.colorCode,filamentSlots:p.filamentSlots,variantNote:p.variantNote,productGroup:p.productGroup,exportedAt:new Date().toISOString(),files:chosen.map(f=>({name:f.name,category:f.category,createdAt:f.createdAt}))},null,2)])});downloadBlob(await makeZip(entries),safeFilename(p.sku||p.name)+'-'+(category||'all')+'.zip');}
 container.querySelectorAll('[data-file-zip]').forEach(button=>button.onclick=safe(()=>exportFiles(button.dataset.fileZip)));
 $('#all-product-files').onclick=safe(()=>exportFiles());
 }catch(e){if(container=== $('#product-files'))container.textContent='Не удалось открыть хранилище файлов: '+e.message;}
}
let productQuery='',productPage=0,productGroupFilter='',productCategoryFilters={wb:'',ozon:''};
const productPageSize=20,productGroupOpen=new Map(),cataloguePresenceFilters={wb:'',ozon:'',label:'',model:''},catalogueModelStates=new Map();
const packagingTypeLabels={box:'Коробка',bag:'Пакет'};
function cataloguePackagingContent(p){
 const type=p.packagingType==='bag'?'bag':'box';
 const path=type==='bag'
  ?'M5 8h14l2 13H3L5 8ZM8 11V7a4 4 0 0 1 8 0v4'
  :'M12 3 3 8v8l9 5 9-5V8l-9-5ZM3 8l9 5 9-5M12 13v8M7.5 5.5l9 5';
 return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${path}"/></svg><b>${packagingTypeLabels[type]}</b>`;
}
function catalogueProductTitle(p){return [p.sku,p.name,p.variantNote,p.colorCode].filter(Boolean).join(' · ');}
function catalogueProductLabel(p){
 const variant=[p.variantNote,p.colorCode].filter(Boolean).join(' · ');
 return `<span class="sku-with-copy"><strong class="product-sku">${esc(p.sku||'Без артикула')}</strong>${skuCopyButton(p.sku)}</span><small class="product-name">${esc(p.name)}</small>${variant?`<small>${esc(variant)}</small>`:''}${catalogueStatusBadges(p)}
 <span class="catalogue-packaging-row"><span class="catalogue-status is-ready" data-catalogue-packaging title="Индивидуальная упаковка">${cataloguePackagingContent(p)}</span></span>`;
}
function catalogueProductButton(id){
 return [...$('#product-list').querySelectorAll('[data-product]')].find(button=>button.dataset.product===id);
}
function setPackagingType(p,type){
 p.packagingType=type;
 const badge=catalogueProductButton(p.id)?.querySelector('[data-catalogue-packaging]');
 if(badge)badge.innerHTML=cataloguePackagingContent(p);
}
function updateCatalogueVariant(p){
 const row=catalogueProductButton(p.id);
 if(!row)return;
 const label=row.querySelector('.product-label'),modelBadge=label.querySelector('[data-catalogue-model]');
 row.title=catalogueProductTitle(p);
 const refresh=row.parentElement.querySelector('[data-catalogue-refresh]');
 refresh.title=catalogueRefreshLabel(p);
 refresh.setAttribute('aria-label',refresh.title);
 label.innerHTML=catalogueProductLabel(p);
 label.querySelector('[data-catalogue-model]').replaceWith(modelBadge);
}
function catalogueFileActions(p){const hasLabel=!!p.labelPdf?.data?.startsWith('data:application/pdf;base64,');return `<span class="catalogue-product-actions"><button type="button" data-catalogue-label-print="${esc(p.id)}" ${hasLabel?'':'disabled'} title="${hasLabel?'Открыть PDF этикетки этого варианта':'Прикрепите PDF этикетки в карточке товара'}" aria-label="Печать этикетки"><span class="catalogue-print-full">Печать этикетки</span><span class="catalogue-print-compact" aria-hidden="true">Этикетка</span></button><button type="button" data-catalogue-model-download="${esc(p.id)}" disabled title="Проверяем сохранённую модель" aria-label="Печать модели"><span class="catalogue-print-full">Печать модели</span><span class="catalogue-print-compact" aria-hidden="true">Модель</span></button></span>`;}
function catalogueStatusBadges(p){
 const badge=(label,state)=>`<span class="catalogue-status ${state===true?'is-ready':state===false?'is-missing':'is-unknown'}" title="${esc(label)}: ${state===true?'есть':state===false?'нет':'нет сохранённых сведений; нажмите Обновить'}">${esc(label)} <b>${state===true?'✓':state===false?'—':'?'}</b></span>`;
 return `<span class="catalogue-statuses">${badge('WB',catalogueCardPresence(db,p,'wb'))}${badge('Ozon',catalogueCardPresence(db,p,'ozon'))}${badge('Этикетка',!!p.labelPdf?.data?.startsWith('data:application/pdf;base64,'))}<span data-catalogue-model="${esc(p.id)}" class="catalogue-status is-unknown">Модель …</span></span>`;
}
async function hydrateCatalogueModels(scope=document){await modelMigration.catch(()=>{});for(const badge of scope.querySelectorAll('[data-catalogue-model]')){const target=db.products.find(p=>p.id===badge.dataset.catalogueModel);if(!target)continue;let ready=false;try{ready=(await plateModels(db,target)).size>0;}catch{}catalogueModelStates.set(db.id+':'+target.id,ready);if(!badge.isConnected)continue;badge.className='catalogue-status '+(ready?'is-ready':'is-missing');badge.textContent='Модель '+(ready?'✓':'—');badge.title=ready?'Модель для печати прикреплена':'Модель для печати не выбрана';const action=badge.closest('.catalogue-product-row')?.querySelector('[data-catalogue-model-download]');if(action){action.disabled=!ready;action.title=ready?'Печать модели этого варианта':'Прикрепите или выберите модель в карточке товара';}}}
async function loadCatalogueModelStates(){await modelMigration.catch(()=>{});const database=db;await Promise.all(database.products.map(async p=>{let ready=false;try{ready=(await plateModels(database,p)).size>0;}catch{}catalogueModelStates.set(database.id+':'+p.id,ready);}));}
async function refreshCatalogueFileStates(){if(cataloguePresenceFilters.model){await loadCatalogueModelStates();$('#product-list').innerHTML=productList(product());bindProductList();}else hydrateCatalogueModels($('#product-list'));}
function cataloguePresenceControls(){return `<div class="catalogue-presence-filters">${[['wb','Карточка WB'],['ozon','Карточка Ozon'],['label','Этикетка'],['model','Модель']].map(([key,label])=>`<label>${label}<select class="ui-select" data-catalogue-presence="${key}"><option value="">Все</option><option value="yes" ${cataloguePresenceFilters[key]==='yes'?'selected':''}>Есть</option><option value="no" ${cataloguePresenceFilters[key]==='no'?'selected':''}>Нет</option>${['wb','ozon'].includes(key)?`<option value="unknown" ${cataloguePresenceFilters[key]==='unknown'?'selected':''}>Не проверено</option>`:''}</select></label>`).join('')}</div><small class="catalogue-file-filter-status" role="status"></small>`;}
function openCatalogueGroupPicker(){const dialog=document.createElement('dialog');dialog.className='catalogue-group-picker';dialog.setAttribute('aria-labelledby','catalogue-group-picker-title');const groups=[...new Set(catalogueProductBatches(db.products).flat().map(p=>p.productGroup||'__ungrouped__'))];dialog.innerHTML=`<header><div><small>МОИ ТОВАРЫ</small><h2 id="catalogue-group-picker-title">Выберите группу</h2></div><button type="button" data-group-picker-close aria-label="Закрыть выбор группы">×</button></header><input type="search" data-group-picker-search placeholder="Название группы или артикул" aria-label="Поиск группы"><div class="catalogue-group-choices"></div>`;const draw=()=>{const query=dialog.querySelector('[data-group-picker-search]').value.trim().toLocaleLowerCase('ru');dialog.querySelector('.catalogue-group-choices').innerHTML=[['','Все группы',db.products],...groups.map(key=>[key,key==='__ungrouped__'?'Без группы':key,db.products.filter(p=>(p.productGroup||'__ungrouped__')===key)])].filter(([key,name,products])=>!query||[name,...products.map(p=>p.sku)].join(' ').toLocaleLowerCase('ru').includes(query)).map(([key,name,products])=>`<button type="button" data-pick-catalogue-group="${esc(key)}" class="catalogue-group-choice ${key===productGroupFilter?'is-selected':''}" aria-pressed="${key===productGroupFilter}">${key?`<img data-product-image="${esc(products[0].id)}" alt="" hidden>`:'<span class="catalogue-group-all-icon">▦</span>'}<span><strong>${esc(name)}</strong><small>${products.length} ${{one:'товар',few:'товара',many:'товаров',other:'товара'}[new Intl.PluralRules('ru').select(products.length)]}</small></span><b aria-hidden="true">${key===productGroupFilter?'✓':'›'}</b></button>`).join('')||'<p>Группы не найдены</p>';hydrateProductImages(dialog);};document.body.append(dialog);draw();dialog.querySelector('[data-group-picker-search]').oninput=draw;dialog.querySelector('[data-group-picker-close]').onclick=()=>dialog.close();dialog.onclick=event=>{const button=event.target.closest('[data-pick-catalogue-group]');if(button){const input=$('#catalogue-group-filter');input.value=button.dataset.pickCatalogueGroup;input.dispatchEvent(new window.Event('change'));dialog.close();}else if(event.target===dialog)dialog.close();};dialog.addEventListener('close',()=>{dialog.remove();hydrateProductImages($('#product-list'));document.querySelector('[data-catalogue-group-picker]')?.focus({preventScroll:true});},{once:true});dialog.showModal();}
function catalogueCategoryOptions(market){const categories=new Map();for(const p of db.products){if(productGroupFilter&&(p.productGroup||'__ungrouped__')!==productGroupFilter)continue;const category=categoriesFromProduct(p)[market];if(category)categories.set(category.id+':'+(category.typeId||''),category.label);}return `<option value="">Все категории</option><option value="__none__" ${productCategoryFilters[market]==='__none__'?'selected':''}>Без категории</option>${[...categories].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([key,label])=>`<option value="${esc(key)}" ${productCategoryFilters[market]===key?'selected':''}>${esc(label)}</option>`).join('')}`;}
function catalogueCategoryMatches(p){const categories=categoriesFromProduct(p);return ['wb','ozon'].every(market=>{const filter=productCategoryFilters[market],category=categories[market];return !filter||(filter==='__none__'?!category:category&&category.id+':'+(category.typeId||'')===filter);});}
function catalogueFilterControls(){return `<button type="button" id="catalogue-refresh" class="catalogue-refresh" ${catalogueRefreshBusy?'disabled':''}>${actionIcon('refresh')}<span>Обновить карточки WB / Ozon</span></button><small id="catalogue-refresh-status" class="catalogue-refresh-status" role="status">По сохранённым данным · ? — ещё не проверено</small><div class="catalogue-filter-panel"><div class="catalogue-filters"><label>Группа<input type="hidden" id="catalogue-group-filter" value="${esc(productGroupFilter)}"><button type="button" data-catalogue-group-picker aria-haspopup="dialog"><span>${esc(productGroupFilter==='__ungrouped__'?'Без группы':productGroupFilter||'Все группы')}</span><b aria-hidden="true">⌄</b></button></label>${['ozon','wb'].map(market=>`<label>Категория ${market==='wb'?'WB':'Ozon'}<select class="ui-select" data-catalogue-category="${market}">${catalogueCategoryOptions(market)}</select></label>`).join('')}</div>${cataloguePresenceControls()}<div class="catalogue-group-actions"><button type="button" data-catalogue-collapse>Свернуть все</button><button type="button" data-catalogue-expand>Развернуть все</button><button type="button" data-catalogue-reset>Сбросить фильтры</button></div></div>`;}
function catalogueMatches(){
 const query=productQuery.trim().toLocaleLowerCase('ru');
 return db.products.filter(p=>{
  const groupMatches=productGroupFilter==='__ungrouped__'?!p.productGroup:!productGroupFilter||p.productGroup===productGroupFilter;
  const text=[p.name,p.sku,p.productGroup,p.variantNote,p.colorCode].filter(Boolean).join(' ').toLocaleLowerCase('ru');
  return groupMatches&&text.includes(query)&&catalogueCategoryMatches(p)
   &&catalogueStatusMatches(db,p,cataloguePresenceFilters,catalogueModelStates.get(db.id+':'+p.id)??null);
 });
}
function catalogueCount(shown,total){
 return `${total?'Показано 1–'+shown:'Ничего не найдено'} · всего ${total}`;
}
function catalogueRefreshLabel(p){
 return 'Обновить карточки WB и Ozon · '+(p.sku||p.name||'этот товар');
}
function catalogueRefreshButton(p){
 const label=esc(catalogueRefreshLabel(p));
 return `<button type="button" class="catalogue-item-refresh" data-catalogue-refresh="${esc(p.id)}" title="${label}" aria-label="${label}" ${catalogueRefreshBusy?'disabled':''}>${actionIcon('refresh')}</button>`;
}
function catalogueProductRow(p,selectedId){
 const active=p.id===selectedId;
 return `<div class="catalogue-product-row"><button type="button" class="product ${active?'chosen':''}" data-product="${esc(p.id)}" title="${esc(catalogueProductTitle(p))}" ${active?'aria-current="true"':''}><span class="catalogue-product-preview"><img class="product-list-image" data-product-image="${esc(p.id)}" alt="" hidden></span><span class="product-label">${catalogueProductLabel(p)}</span></button>${catalogueRefreshButton(p)}${catalogueFileActions(p)}</div>`;
}
function catalogueGroup(name,count,rows){
 const open=productQuery.trim()||productGroupOpen.get(name)!==false;
 return `<details class="product-group" data-group="${esc(name)}" ${open?'open':''}><summary>${esc(name||'Без группы')} <small>${count}</small></summary>${rows}</details>`;
}
function productList(p,matches=catalogueMatches()){
 const groupedPages=catalogueProductBatches(matches,productPageSize),pages=groupedPages.length;
 productPage=Math.min(productPage,pages-1);
 const visible=groupedPages.slice(0,productPage+1).flat(),names=[...new Set(visible.map(q=>q.productGroup||''))];
 const groups=names.map(name=>catalogueGroup(name,matches.filter(q=>(q.productGroup||'')===name).length,
  visible.filter(q=>(q.productGroup||'')===name).map(q=>catalogueProductRow(q,p.id)).join(''))).join('');
 return `<div class="product-list-count">${catalogueCount(visible.length,matches.length)}</div>${groups}<div class="catalogue-scroll-status" ${productPage<pages-1?'data-catalogue-more':''}>${productPage<pages-1?'Прокрутите ниже — подгрузятся следующие товары':matches.length?'Все товары загружены':''}</div>`;
}
function updateCatalogueCounts(list,matches){
 const products=new Map(matches.map(p=>[p.id,p.productGroup||'']));
 const rows=list.querySelectorAll('[data-product]');
 for(const row of rows)products.set(row.dataset.product,row.closest('[data-group]').dataset.group);
 const counts=new Map();
 for(const name of products.values())counts.set(name,(counts.get(name)||0)+1);
 for(const group of list.querySelectorAll('[data-group]'))group.querySelector('summary small').textContent=counts.get(group.dataset.group);
 list.querySelector('.product-list-count').textContent=catalogueCount(rows.length,products.size);
}
function appendCatalogueBatch(list){
 if(!list.isConnected||!list.querySelector('[data-catalogue-more]'))return;
 const scroller=list.closest('.product-catalogue'),top=scroller.scrollTop,matches=catalogueMatches();
 productPage++;
 const staging=document.createElement('div');
 staging.innerHTML=productList(product(),matches);
 const marker=list.querySelector('.catalogue-scroll-status');
 for(const group of staging.querySelectorAll('details[data-group]')){
  const existing=[...list.querySelectorAll('details[data-group]')].find(node=>node.dataset.group===group.dataset.group);
  if(!existing){marker.before(group);continue;}
  const ids=new Set([...existing.querySelectorAll('[data-product]')].map(node=>node.dataset.product));
  for(const row of group.querySelectorAll('[data-product]'))if(!ids.has(row.dataset.product))existing.append(row.closest('.catalogue-product-row'));
 }
 marker.replaceWith(staging.querySelector('.catalogue-scroll-status'));
 updateCatalogueCounts(list,matches);
 scroller.scrollTop=top;
 bindProductList();
}
function setCatalogueRefreshBusy(busy,id){
 catalogueRefreshBusy=busy;
 for(const button of document.querySelectorAll('#catalogue-refresh,[data-catalogue-refresh]')){
  button.disabled=busy;
  if(busy&&id&&button.dataset.catalogueRefresh===id)button.setAttribute('aria-busy','true');
  else button.removeAttribute('aria-busy');
 }
}
async function runCatalogueRefresh(id=null){
 if(catalogueRefreshBusy)return;
 const database=db,target=id===null?null:database.products.find(p=>p.id===id);
 if(id!==null&&!target)return toast('Товар не найден.');
 const sku=target?.sku?.trim();
 if(target&&!sku)return toast('Сначала укажите артикул товара.');
 const report=message=>{
  const status=$('#catalogue-refresh-status');
  if(status)status.textContent=message;
 };
 setCatalogueRefreshBusy(true,id);
 report(target?'Обновляю карточки · '+sku+'…':'Обновляю карточки всех товаров…');
 try{
  const result=await refreshCatalogueCards(database,getMarketplaceCredentials(),{product:target,onSaved:()=>database===db&&save()});
  if(database!==db)return;
  const summary=result.map(r=>{
   const counts=target?(r.count?'карточка найдена':'карточка не найдена'):'карточек '+r.count+' · параметры товаров: '+r.metadataCount;
   return (r.market==='wb'?'WB':'Ozon')+' · '+(r.error||counts)+(r.warning?' · '+r.warning:'');
  }).join(' · ');
  report(target?sku+' · '+summary:summary);
  if(target)toast(sku+' · '+summary);
  if(!result.some(r=>!r.error))return;
  for(const input of document.querySelectorAll('[data-catalogue-category]'))input.innerHTML=catalogueCategoryOptions(input.dataset.catalogueCategory);
  if(target&&!productCategoryFilters.wb&&!productCategoryFilters.ozon&&!cataloguePresenceFilters.wb&&!cataloguePresenceFilters.ozon){
   updateCatalogueVariant(target);
  }else{
   $('#product-list').innerHTML=productList(product());
   bindProductList();
  }
  if(target&&product()!==target)return;
  renderFields();
  renderResults();
  for(const input of document.querySelectorAll('[data-product-description]'))input.value=product().description||'';
  for(const count of document.querySelectorAll('[data-description-count]'))count.textContent=Array.from(product().description||'').length.toLocaleString('ru-RU')+' символов · с пробелами и переносами строк';
 }catch(error){
  report(error.message);
  if(target)toast(error.message);
 }finally{setCatalogueRefreshBusy(false,id);}
}
function bindProductList(){
 const list=$('#product-list');hydrateProductImages(list);hydrateCatalogueModels(list);
 const scroller=list.closest('.product-catalogue');
 const loadNearEnd=()=>{if(list.isConnected&&scroller.clientHeight>0&&scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<240)appendCatalogueBatch(list);};
 scroller.onscroll=loadNearEnd;
 list.onclick=async e=>{
  const refresh=e.target.closest('[data-catalogue-refresh]');
  if(refresh)return runCatalogueRefresh(refresh.dataset.catalogueRefresh);
  const action=e.target.closest('[data-catalogue-label-print],[data-catalogue-model-download]');if(action){if(action.disabled)return;const target=db.products.find(product=>product.id===(action.dataset.catalogueLabelPrint||action.dataset.catalogueModelDownload));if(!target)return;try{if(action.hasAttribute('data-catalogue-label-print'))await printProductLabel(target.labelPdf,{open:url=>window.open(url,'_blank'),notify:toast});else{action.disabled=true;action.textContent='Готовим…';try{await modelMigration.catch(()=>{});await openPlateModel(target);}finally{action.disabled=false;action.textContent='Печать модели';}}}catch(error){toast(error.message);}return;}const item=e.target.closest('[data-product]');if(item)selectSidebarProduct(item.dataset.product);};
 list.querySelectorAll('[data-group]').forEach(group=>group.ontoggle=()=>{if(group.isConnected&&!productQuery.trim())productGroupOpen.set(group.dataset.group,group.open);window.requestAnimationFrame?.(loadNearEnd);});
 window.requestAnimationFrame?.(loadNearEnd);
}

function restoreSharedEdits(target,market,draft){const patch=target.sharedListingChanges?.[market];if(!patch)return;if(sharedListingChangesApplied(market,draft,patch))delete target.sharedListingChanges[market];else applySharedListingChanges(market,draft,patch);}
function revealCatalogueProduct(id){
 const list=$('#product-list'),scroller=list.closest('.product-catalogue');
 if(!scroller.getClientRects().length){
  const select=$('#mobile-product');
  select.focus();
  select.scrollIntoView?.({block:'nearest'});
  return;
 }
 const find=()=>catalogueProductButton(id);
 const load=()=>{
  let row=find();
  while(!row&&list.querySelector('[data-catalogue-more]')){
   appendCatalogueBatch(list);
   row=find();
  }
  return row;
 };
 let row=load();
 if(!row){
  $('[data-catalogue-reset]').click();
  row=load();
 }
 if(!row)return;
 row.closest('details').open=true;
 row.focus({preventScroll:true});
 scroller.scrollTop+=row.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
}
function selectSidebarProduct(id,{preserveCatalogue=true,reveal=false}={}){
 const sidebarTop=$('.product-catalogue').scrollTop;
 const pageTop=window.scrollY||0,pageLeft=window.scrollX||0,height=$('main').getBoundingClientRect().height;
 selected=id;
 render({preserveCatalogue});
 const main=$('main'),item=catalogueProductButton(id),row=item?.closest('.catalogue-product-row');
 main.style.minHeight=height+'px';
 const restore=()=>{
  if(main!==$('main'))return;
  $('.product-catalogue').scrollTop=sidebarTop;
  if(reveal&&row?.getClientRects().length)row.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  window.scrollTo?.({top:pageTop,left:pageLeft,behavior:'instant'});
 };
 item?.focus({preventScroll:true});
 restore();
 window.requestAnimationFrame?.(restore);
}

function insertCatalogueVariant(source,variant){
 const list=$('#product-list'),row=catalogueProductButton(source.id)?.closest('.catalogue-product-row');
 if(!row)return false;
 const previousGroup=row.closest('[data-group]'),name=variant.productGroup||'';
 let group=previousGroup;
 if(group.dataset.group!==name){
  group=[...list.querySelectorAll('[data-group]')].find(element=>element.dataset.group===name);
  if(!group){
   const previous=previousGroup.getBoundingClientRect(),position=row.getBoundingClientRect();
   const before=position.top-previous.top<=previous.bottom-position.bottom;
   previousGroup.insertAdjacentHTML(before?'beforebegin':'afterend',catalogueGroup(name,0,''));
   group=before?previousGroup.previousElementSibling:previousGroup.nextElementSibling;
  }
  group.append(row);
  if(!previousGroup.querySelector('[data-product]'))previousGroup.remove();
 }
 row.insertAdjacentHTML('afterend',catalogueProductRow(variant,variant.id));
 group.open=true;
 productGroupOpen.set(name,true);
 updateCatalogueCounts(list,catalogueMatches());
 return true;
}

function createProductVariant(source){
 const variant={...structuredClone(source),id:crypto.randomUUID(),history:[],sku:variantSkuPrefix(source.sku),
  variantNote:'',colorCode:'',barcode:'',labelPdf:null,listingDrafts:{}};
 delete variant.printModel;
 delete variant.sharedListingChanges;
 if(!source.productGroup)source.productGroup=source.name;
 variant.productGroup=source.productGroup;
 db.products.splice(db.products.indexOf(source)+1,0,variant);

 let preserveCatalogue=insertCatalogueVariant(source,variant);
 if(!preserveCatalogue){
  const pages=catalogueProductBatches(catalogueMatches(),productPageSize);
  const page=pages.findIndex(products=>products.includes(variant));
  preserveCatalogue=page<0;
  if(page>=0){
   productPage=Math.max(productPage,page);
   productGroupOpen.set(variant.productGroup||'',true);
  }
 }
 save();
 selectSidebarProduct(variant.id,{preserveCatalogue,reveal:true});
}

let appZoom=100;try{const savedZoom=Number(localStorage.getItem('workshop-ui-zoom'));if(savedZoom>=60&&savedZoom<=160)appZoom=savedZoom;}catch{}
function applyAppZoom(){document.documentElement.style.zoom=String(appZoom/100);try{localStorage.setItem('workshop-ui-zoom',String(appZoom));}catch{}const value=document.querySelector('#app-zoom-reset');if(value)value.textContent=appZoom+'%';window.dispatchEvent(new window.Event('workshop:zoom'));}
const confirm=message=>confirmAction(message,{title:/^Заполнить текущий товар/.test(message)?'Применить шаблон к товару?':/^Удалить/.test(message)?'Подтвердите удаление':/^Очистить/.test(message)?'Очистить историю?':'Подтвердите действие',accept:/^Заполнить текущий товар/.test(message)?'Применить шаблон':/^Удалить/.test(message)?'Удалить':/^Обновить шаблон/.test(message)?'Обновить шаблон':/^Очистить/.test(message)?'Очистить историю':'Продолжить'});
function descriptionEditor(p,context){const source=savedListingDescription(db.products,p.sku);return `<section class="product-description-editor" data-card-text-field="description"><div class="description-editor-head"><label for="description-${context}">Описание товара</label><div class="description-prompt-actions"><button type="button" data-description-prompt>${actionIcon('sparkles')}<span>Промпт для ИИ</span></button><button type="button" data-description-pull ${source?'':'disabled'} title="${source?'Из сохранённой карточки '+(source.market==='wb'?'Wildberries':'Ozon'):'Сначала загрузите карточку товара в разделе «Карточки WB / Ozon»'}">${actionIcon('download')}<span>Подтянуть из карточки</span></button></div></div><textarea id="description-${context}" data-product-description rows="5" placeholder="Описание товара, особенности и примечания">${esc(p.description||'')}</textarea><small class="description-character-count" data-description-count>${Array.from(p.description||'').length.toLocaleString('ru-RU')} символов · с пробелами и переносами строк</small><small data-description-status>${source?'Доступно описание из '+(source.market==='wb'?'Wildberries':'Ozon'):'Описание можно заполнить вручную или загрузить из сохранённой карточки.'}</small>
 <div class="description-prompt-actions card-text-actions">
  <button type="button" data-publish-card-text="wb">${actionIcon('upload')}Выгрузить описание в WB</button>
  <button type="button" data-publish-card-text="ozon">${actionIcon('upload')}Выгрузить описание в Ozon</button>
 </div><small data-card-text-status role="status"></small></section>
 <section class="product-description-editor product-hashtags-editor" data-card-text-field="hashtags">
  <div class="description-editor-head"><label for="hashtags-${context}">Хештеги Ozon</label></div>
  <textarea id="hashtags-${context}" data-product-hashtags rows="2" placeholder="#хештег_товара #подборка">${esc(p.hashtags||'')}</textarea>
  <div class="description-prompt-actions card-text-actions">
   <button type="button" data-publish-card-text="ozon">${actionIcon('upload')}Выгрузить хештеги в Ozon</button>
  </div><small data-card-text-status role="status"></small>
 <details data-tag-batch style="margin-top:20px"><summary>Хештеги Ozon по артикулам</summary>
 <label style="display:grid;gap:10px;margin:20px 0">Артикулы для проверки и выгрузки<textarea rows="4" data-skus placeholder="По одному артикулу в строке"></textarea></label>
 <div style="display:flex;flex-wrap:wrap;gap:12px"><button type="button" data-check-tags>Сверить хештеги Ozon</button><button type="button" data-send-tags>Выгрузить отличия</button></div>
 <p role="status" style="white-space:pre-wrap;overflow-wrap:anywhere" data-report></p></details>
 </section>`;}
function bindDescriptions(){const p=product();
 bindProductCardText(document,p,getMarketplaceCredentials,()=>db.products);
 document.querySelectorAll('[data-product-hashtags]').forEach(input=>input.oninput=()=>{p.hashtags=input.value;save();});
 document.querySelectorAll('[data-description-prompt]').forEach(button=>button.onclick=()=>openLabelPrompt('description'));document.querySelectorAll('[data-product-description]').forEach(input=>input.oninput=()=>{const raw=input.value,text=normalizeDescriptionBreaks(raw);if(text!==raw){const start=normalizeDescriptionBreaks(raw.slice(0,input.selectionStart)).length,end=normalizeDescriptionBreaks(raw.slice(0,input.selectionEnd)).length;input.value=text;input.setSelectionRange(start,end);}p.description=text;for(const count of document.querySelectorAll('[data-description-count]'))count.textContent=Array.from(text).length.toLocaleString('ru-RU')+' символов · с пробелами и переносами строк';for(const other of document.querySelectorAll('[data-product-description]'))if(other!==input)other.value=input.value;save();});document.querySelectorAll('[data-description-pull]').forEach(button=>button.onclick=()=>{const source=savedListingDescription(db.products,p.sku);if(!source)return;p.description=source.description;for(const count of document.querySelectorAll('[data-description-count]'))count.textContent=Array.from(p.description).length.toLocaleString('ru-RU')+' символов · с пробелами и переносами строк';for(const input of document.querySelectorAll('[data-product-description]'))input.value=p.description;save();for(const status of document.querySelectorAll('[data-description-status]'))status.textContent='Описание загружено из '+(source.market==='wb'?'Wildberries':'Ozon')+'.';});}
const analyticsUiState={report:'accruals',clusters:{},database:null};
function mountPrices(){
 return mountMarketplacePrices({
  root:$('#prices-workspace'),database:db,save,getCredentials:getMarketplaceCredentials,
  getCostPrices:product=>{
   const result=calculate(product);
   return Object.fromEntries(priceSchemes.map(({id,key})=>[id,priceTargets(product,result,key)]));
  },
  onOpenApi:()=>{space='api';history.replaceState(null,'','#api');render();}
 });
}
function salesStore(database){
 return {
  commitBuyouts:async(sellerId,data)=>{
   if(db!==database||recoveryRaw)return false;
   const previous=db.wbBuyouts;
   db.wbBuyouts={...previous,[sellerId]:data};
   const ok=await save();
   if(!ok&&db===database)db.wbBuyouts=previous;
   return ok;
  },
  commitDay:async(clientId,day)=>{
   if(db!==database||recoveryRaw)return false;
   const previous=database.ozonAnalytics,accounts=previous?.accounts||[];
   const account=accounts.find(item=>item.clientId===clientId)||{clientId,days:[]};
   if(day.liveAt&&account.days.some(item=>item.date===day.date&&Date.parse(item.updatedAt)>Date.parse(day.updatedAt)))return true;
   const days=[...account.days.filter(item=>item.date!==day.date),day].sort((a,b)=>a.date.localeCompare(b.date));
   database.ozonAnalytics={schema:1,accounts:[...accounts.filter(item=>item.clientId!==clientId),{clientId,days}]};
   const ok=await save();
   if(!ok&&db===database)database.ozonAnalytics=previous;
   return ok;
  }
 };
}
function mountAnalytics(){
 const database=db;
 if(analyticsUiState.database!==database){
  analyticsUiState.database=database;
  analyticsUiState.clusters={};
  analyticsUiState.funnel={};
  analyticsUiState.promotion={};
  analyticsUiState.productOrders={};
  analyticsUiState.priceProfit={};
 }
 const saveReport=()=>db===database&&!recoveryRaw&&save();
 return mountAnalyticsWorkspace({renderPromotionExport,showBonuses,
  root:$('#analytics-workspace'),state:analyticsUiState,clusterPlanning:true,dayRows:true,getState:()=>database.ozonAnalytics,
  database,profitForRow:orderProfitLookup(),calculatePriceProfit,saveOrders:saveReport,savePrices:saveReport,
  getWbState:()=>database.wbAnalytics,
  mountDynamics:root=>mountSales({root,mode:'report',database,save:saveReport,buyouts:salesStore(database),
   profitForRow:orderProfitLookup(),getCredentials:getMarketplaceCredentials,
   onOpenApi:()=>{activateMarketplaceSettings();space='api';history.replaceState(null,'','#api');render();}}),
  mountMonth,
  mountProfit:options=>mountDailyProfit({...options,database,...salesStore(database)}),
  getPromotion:()=>database.ozonPromotion??{products:[]},
  savePromotion:async next=>{
   if(db!==database||recoveryRaw)return false;
   const previous=database.ozonPromotion;
   database.ozonPromotion=next;
   const ok=await save();
   if(!ok&&db===database)database.ozonPromotion=previous;
   return ok;
  },
  getCredentials:getMarketplaceCredentials,getProducts:()=>database.products,getSelectedProductId:()=>selected,hydrateProductImages,
  commitWbDays:async(sellerId,dates,loaded)=>{
   if(db!==database||recoveryRaw)return false;
   const previous=database.wbAnalytics;
   const selected=new Set(loaded.map(day=>day.date));
   const days=[...wbAccrualDays(previous,sellerId).filter(day=>!selected.has(day.date)),...loaded];
   database.wbAnalytics={accounts:{...previous?.accounts,[sellerId]:days}};
   const ok=await save();
   if(!ok&&db===database)database.wbAnalytics=previous;
   return ok;
  },
  ...salesStore(database),
  onOpenApi:()=>{activateMarketplaceSettings();space='api';history.replaceState(null,'','#api');render();}
 });
}
function render({preserveCatalogue=false}={}){
 const app=$('#app'),preservedCatalogue=preserveCatalogue?app.querySelector('.product-catalogue'):null;
 const sidebar=app.querySelector('.sidebar');
 const target=sidebar?document.createElement('template'):app;
 disposeAnalytics();disposeAnalytics=()=>{};disposeTaxes();disposeTaxes=()=>{};disposeSales();disposeSales=()=>{};disposeTopRefresh();disposeStocks();disposeStocks=()=>{};workspaceHistory.visit({space,selected});const sidebarScroll=$('.product-catalogue')?.scrollTop||0;disposePrices();disposePrices=()=>{};disposeListingEditor();const p=product();ensureMarketplaces(p);target.innerHTML=`<aside class="sidebar"><a class="brand" href="./"><span class="brand-icon">▦</span> Мастерская</a><div class="release-version-row"><span class="version">v${APP_VERSION}</span><button type="button" id="release-history" class="release-history-button">История</button></div><nav class="workspace-nav" aria-label="Рабочее пространство"><div class="workspace-nav-group"><p class="nav-label">СКЛАД</p><button class="nav ${space==='cost'?'active':''}" data-space="cost"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16"/></svg></span><span>Себестоимость</span></button><button class="nav ${space==='filament'?'active':''}" data-space="filament"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/></svg></span><span>Остатки филамента</span></button><button class="nav ${space==='print-queue'?'active':''}" data-space="print-queue"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6z"/></svg></span><span>Очередь печати</span></button></div><div class="workspace-nav-group"><p class="nav-label">МАРКЕТПЛЕЙС</p><button class="nav ${space==='cards'?'active':''}" data-space="cards"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h6"/></svg></span><span>Карточки WB / Ozon</span></button><button class="nav ${space==='sales'?'active':''}" data-space="sales"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21V3h5a5 5 0 0 1 0 10H5m0 4h11"/></svg></span><span>Продажи</span></button><button class="nav ${space==='ledger'?'active':''}" data-space="ledger"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/></svg></span><span>Заказы и выкупы</span></button><button class="nav ${space==='analytics'?'active':''}" data-space="analytics"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3v18h18M6 15l5-5 4 3 6-8"/></svg></span><span>Аналитика</span></button><button class="nav ${space==='finance'?'active':''}" data-space="finance"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3v18h18M7 17v-4m5 4V9m5 8V5"/></svg></span><span>Финансы</span></button><button class="nav ${space==='taxes'?'active':''}" data-space="taxes"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 19 19 5"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/></svg></span><span>Налоги</span></button><button class="nav ${space==='expenses'?'active':''}" data-space="expenses"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 7h6M9 11h6M9 15h3"/></svg></span><span>Затраты</span></button><button class="nav ${space==='prices'?'active':''}" data-space="prices"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="8" cy="8" r="1"/></svg></span><span>Цены WB / Ozon</span></button><button class="nav ${space==='stocks'?'active':''}" data-space="stocks"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg></span><span>Остатки WB / Ozon</span></button><button class="nav ${space==='api'?'active':''}" data-space="api"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="9" r="5"/><path d="m12 13 8 8m-3-3 3-3m-6 0 3-3"/></svg></span><span>API и доступы</span></button></div><div class="workspace-nav-group workspace-backup"><button type="button" class="nav" data-quick-link><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h17m-5-5 5 5-5 5M21 17H4m5 5-5-5 5-5"/></svg></span><span>Быстрый перенос</span></button><button class="nav ${space==='backup'?'active':''}" data-space="backup"><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg></span><span>Бэкап</span></button></div></nav>${preservedCatalogue?'':`<div class="side-products"><div class="list-title">Мои товары <button id="add-product" aria-label="Добавить товар">+</button></div><button type="button" class="catalogue-cost-report" id="cost-report-pdf" title="Открыть PDF себестоимости всех товаров">↗ PDF себестоимости</button><button type="button" class="catalogue-cost-report" id="costs-android-file" title="JSON для отправки через мессенджер. Без ключей API.">Скачать себестоимость для Android</button><input id="product-search" type="search" placeholder="Название или артикул" aria-label="Поиск товаров" value="${esc(productQuery)}">${catalogueFilterControls()}<div class="product-list" id="product-list">${productList(p)}</div></div>`}<div class="side-bottom"><button type="button" data-working-folder>Папка label / model</button><div data-working-recent></div><div class="app-zoom" role="group" aria-label="Масштаб приложения"><button type="button" id="app-zoom-out" aria-label="Уменьшить масштаб">−</button><button type="button" id="app-zoom-reset" title="Сбросить масштаб до 100%">${appZoom}%</button><button type="button" id="app-zoom-in" aria-label="Увеличить масштаб">+</button></div><span class="online-dot"></span> <span id="network">${navigator.onLine?'Онлайн':'Офлайн'}</span><p>Расчёты автоматически сохраняются в этом браузере.<br>Для резервной копии скачайте полный ZIP.</p><button id="install" ${installPrompt?'':'hidden'}>Установить приложение</button></div></aside><main data-workspace="${space}"><header class="app-header"><label class="mobile-workspace">Раздел<select id="workspace-select"><option value="cost" ${space==='cost'?'selected':''}>Себестоимость</option><option value="cards" ${space==='cards'?'selected':''}>Карточки WB / Ozon</option><option value="sales" ${space==='sales'?'selected':''}>Продажи</option><option value="ledger" ${space==='ledger'?'selected':''}>Заказы и выкупы</option><option value="analytics" ${space==='analytics'?'selected':''}>Аналитика</option><option value="finance" ${space==='finance'?'selected':''}>Финансы</option><option value="taxes" ${space==='taxes'?'selected':''}>Налоги</option><option value="expenses" ${space==='expenses'?'selected':''}>Затраты</option><option value="prices" ${space==='prices'?'selected':''}>Цены WB / Ozon</option><option value="stocks" ${space==='stocks'?'selected':''}>Остатки WB / Ozon</option><option value="print-queue" ${space==='print-queue'?'selected':''}>Очередь печати</option><option value="filament" ${space==='filament'?'selected':''}>Остатки филамента</option><option value="api" ${space==='api'?'selected':''}>API и доступы</option><option value="backup" ${space==='backup'?'selected':''}>Бэкап</option></select></label><div class="workspace-history-controls"><button type="button" id="workspace-back" ${workspaceHistory.canBack?'':'disabled'}>← Назад</button><button type="button" id="workspace-forward" ${workspaceHistory.canForward?'':'disabled'}>Вперёд →</button>${space==='print-queue'?'<button type="button" id="queue-sort-printing">Сортировать по печати</button>':''}</div><div class="header-actions"><span class="app-version" aria-label="Версия приложения">v${APP_VERSION}</span><span id="saved">${savePending?'Сохраняю на устройстве…':saveError?'Ошибка сохранения! Скачайте копию':'Сохранено на устройстве · IndexedDB'}</span></div></header>${recoveryRaw?'<div class="result-warning">Сохранённая база повреждена. Она сохранена без изменений. Скачайте её через «Экспорт базы» и загрузите резервную копию.</div>':''}<section class="heading"><div><div class="eyebrow">${space==='backup'?'ДАННЫЕ ПРИЛОЖЕНИЯ':space==='api'?'ОБЩЕЕ ПОДКЛЮЧЕНИЕ':space==='prices'?'ЦЕНЫ ТОВАРОВ':space==='stocks'?'СКЛАДСКИЕ ОСТАТКИ':space==='filament'?'ЗАПАСЫ МАТЕРИАЛОВ':space==='ledger'?'ОТЧЁТ ЗА ДЕНЬ':space==='sales'?'УЧЁТ ПРОДАЖ':space==='cards'?'УПРАВЛЕНИЕ КАРТОЧКАМИ':'ЭКОНОМИКА ТОВАРА'}</div><h1>${space==='backup'?'Бэкап':space==='api'?'API и доступы':space==='prices'?'Цены WB / Ozon':space==='stocks'?'Остатки WB / Ozon':space==='filament'?'Остатки филамента':space==='ledger'?'Заказы и выкупы':space==='sales'?'Заказы и продажи':esc(p.name)}</h1><p>${space==='backup'?'Резервные копии, восстановление и синхронизация.':space==='api'?'Ключи и права доступа для всех разделов приложения.':space==='prices'?'Загрузка и изменение цен продавца на площадках.':space==='stocks'?'Доступные остатки и товары в пути по складам площадок.':space==='filament'?'Нераспакованные мотки по кодам цвета.':space==='ledger'?'Выберите день и нажмите на товар, чтобы открыть подробности.':space==='sales'?'Заказы, товары и статусы WB и Ozon · только чтение.':space==='cards'?'Подключение к площадкам, черновики и редактирование карточек.':'От грамма пластика до прибыли с продажи.'}</p></div><div class="heading-actions"><button class="cost-only" id="snapshot">Сохранить расчёт</button></div></section><div class="mobile-products"><select id="mobile-product" aria-label="Выбрать товар">${db.products.map(q=>`<option value="${esc(q.id)}" ${q.id===p.id?'selected':''}>${esc([q.productGroup,q.name,q.variantNote||q.colorCode].filter(Boolean).join(' · '))}</option>`).join('')}</select>${catalogueRefreshButton(p)}<button id="mobile-add">+ Товар</button></div><section class="panel template-bar cost-only"><h2>Шаблоны настроек расчёта</h2><p>Один раз заполните расходы и параметры печати, сохраните их в шаблон и используйте для других товаров.</p><div class="template-controls"><div class="template-create-controls"><h3>1. Сохранить настройки текущего товара</h3><p>Сначала заполните расчёт ниже. Затем задайте имя и сохраните его настройки для повторного использования.</p><label>Название шаблона<input id="template-name" placeholder="Например, PLA · подставки"></label><button id="template-save">Сохранить настройки в шаблон</button><small>В шаблон войдут расходы, параметры печати, цены, суммы к переводу и налоги WB / Ozon.</small></div><div class="template-use-controls"><h3>2. Заполнить товар из шаблона</h3><p>Откройте нужный товар слева, выберите сохранённый шаблон и нажмите «Применить к этому товару».</p>${db.templates.length?'':'<div class="template-empty">Шаблонов пока нет. Создайте первый в блоке слева, используя заполненный расчёт.</div>'}<label>Сохранённый шаблон<select id="template-select" ${db.templates.length?'':'disabled'}><option value="">${db.templates.length?'Выберите шаблон':'Сначала сохраните шаблон'}</option>${db.templates.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label><button id="template-apply" disabled>Применить к этому товару</button><small>Заменит настройки текущего расчёта. Название, номер варианта, цвет, артикул, штрихкод, файлы и история товара сохранятся.</small><details class="template-manage"><summary>Управление выбранным шаблоном</summary><p>Изменить сохранённый шаблон можно после его выбора. «Обновить» запишет в него настройки текущего товара.</p><div><button id="template-rename" disabled>Переименовать</button><button id="template-update" disabled>Обновить настройками этого товара</button><button id="template-delete" disabled>Удалить шаблон</button></div></details></div></div></section><section class="panel product-stock-targets cost-only"><h2>Нормы остатков на маркетплейсах</h2><p>Если доступный остаток меньше или равен минимальному, в разделе «Остатки WB / Ozon» появится количество для допечатки до нормального остатка. Пустые поля отключают расчёт.</p><div class="stock-target-fields">${['wb','ozon'].map(market=>`<fieldset><legend>${market==='wb'?'Wildberries':'Ozon'}</legend>${[['minimum','Минимальный остаток, шт.'],['normal','Нормальный остаток, шт.']].map(([key,label])=>`<label>${label}<input data-buttons-only type="number" min="0" max="1000000" step="1" data-stock-market="${market}" data-stock-key="${key}" value="${p.stockTargets?.[market]?.[key]??''}"></label>`).join('')}<small data-stock-target-help="${market}"></small></fieldset>`).join('')}</div></section><div class="workspace cost-only"><section class="editor panel"><div class="tabs cost-editor-tabs" role="tablist" aria-label="Разделы себестоимости">${editorGroups.map(([k,title])=>`<button role="tab" aria-selected="${tab===k}" class="${tab===k?'selected':''}" data-tab="${k}">${title}</button>`).join('')}</div><section class="identity panel cost-only" ${space==='cards'||tab!=='important'?'hidden':''}><div class="product-name-variant"><label>Название товара<input id="name" value="${esc(p.name)}"></label><label>Номер варианта<input id="variantNumber" value="${esc(p.variantNumber||'')}" placeholder="Форма №" inputmode="numeric"></label></div>${descriptionEditor(p,'identity')}<div class="identity-group-block"><label class="identity-group">Группа товаров<input id="productGroup" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" data-suggestions="product-groups" value="${esc(p.productGroup||'')}" placeholder="Например, Подставки Apple Watch"><datalist id="product-groups">${[...new Set(db.products.map(q=>q.productGroup).filter(Boolean))].map(g=>`<option value="${esc(g)}"></option>`).join('')}</datalist></label><fieldset class="identity-group-actions label-prompt-actions"><legend>Промпты для этикеток</legend><div><button type="button" id="label-design-prompt">${actionIcon('label')}<span>Для этого товара</span></button><button type="button" id="label-group-prompt">${actionIcon('labels')}<span>Для всей группы</span></button></div></fieldset></div><div class="variant-controls"><label>Отличия варианта<span class="variant-color-field"><input id="variantNote" value="${esc(p.variantNote||'')}" placeholder="Выберите цвет или введите вручную"><button type="button" id="variant-color-pick" title="Выбрать цвет" aria-label="Выбрать цвет">${actionIcon('edit')}</button></span></label><button id="duplicate">Создать вариант</button></div><label class="identity-sku">Артикул ${skuCopyButton(p.sku)}<input id="sku" value="${esc(p.sku)}" placeholder="Например, AW-01"></label><label class="identity-barcode"><span class="barcode-label-row">Штрихкод<button type="button" class="barcode-pull-button" data-barcode-pull title="Подтянуть штрихкод из карточки" aria-label="Подтянуть штрихкод из карточки">${actionIcon('download')}</button><small data-barcode-status role="status"></small></span><input id="barcode" value="${esc(p.barcode||'')}" inputmode="numeric" placeholder="Введите штрихкод"></label><button class="danger-link cost-only" id="delete-product">Удалить этот вариант</button></section><div id="fields"></div></section><section class="summary panel"><div class="summary-head"><span>Результат на изделие</span><span class="pill">План</span></div><div id="results"></div>${marketplaceProfitEditor(p)}</section></div><section class="analytics-only" id="analytics-workspace"></section><section class="finance-only" id="finance-workspace"></section><section class="taxes-only" id="taxes-workspace"></section><section class="expenses-only" id="expenses-workspace"></section><section class="filament-only" id="filament-workspace"></section><section id="ledger-workspace"></section><section class="sales-only" id="sales-workspace"></section><section class="queue-only" id="print-queue-workspace"></section><section class="prices-only" id="prices-workspace"></section><section class="stocks-only" id="stocks-workspace"></section><section class="panel marketplace-api cards-only" id="marketplace-api"></section><section class="panel product-files"><div class="product-files-head"><h2>Файлы товара</h2><button type="button" id="all-product-files" disabled>Скачать все файлы товара ZIP</button></div><p>Модель для печати, этикетка и материалы для оформления карточки хранятся в этом браузере. Кнопка «Скачать ZIP выбранного режима» в разделе «Бэкап» сохраняет базу и все файлы всех товаров. На другом устройстве выберите «Бэкап → Загрузить ZIP». Обычный JSON не включает файлы. При очистке данных сайта локальные файлы могут быть удалены.</p><div class="product-file-columns"><div class="product-file-label-column cost-only"><fieldset class="packaging-group product-label-panel cost-only"><legend>Этикетка товара</legend><p class="group-hint">PDF для этого артикула. Печать доступна также в остатках рядом с количеством для допечатки.</p><div class="label-panel-layout"><div class="label-pdf-controls"><label class="file-button">${p.labelPdf?'Заменить PDF этикетки':'Добавить PDF этикетки'}<input id="label-pdf-file" type="file" accept="application/pdf,.pdf" hidden></label><span class="label-primary-actions"><button id="label-print" ${p.labelPdf?'':'disabled'}>Печать этикетки</button><button type="button" class="ai-prompt-button label-prompt-action" id="label-file-prompt" title="Промпт для одной этикетки" aria-label="Промпт для одной этикетки">${actionIcon('sparkles')}<span>Промпт для этикетки</span></button></span><small>${esc(p.labelPdf?.name||'Этикетка ещё не загружена')}</small></div><div id="label-thumbnail" class="label-thumbnail" hidden></div></div></fieldset><fieldset class="packaging-group card-design-panel"><legend>Файлы для оформления карточки</legend><p class="group-hint">Выберите фотографии, исходники, тексты и другие материалы. Приложение сохранит их одним ZIP. Архив переносится в полном бэкапе и в режиме «Только себестоимость». До 100 МБ на файл и 500 МБ на подборку.</p><div id="card-design-files"></div></fieldset></div><div id="product-files"></div></div></section><section class="panel full-calculation cost-only" id="full-calculation"></section><section class="panel more cost-only"><h2>Дополнительные статьи</h2><p>Добавляйте затраты в рублях на изделие. Удержания площадок здесь вводить не нужно: они уже учтены в сумме к переводу.</p><div id="custom"></div><button id="add-custom">+ Добавить расход</button></section><section class="panel history cost-only"><div class="saved-history-heading"><h2>Сохранённые расчёты</h2><button type="button" id="clear-history">Очистить историю</button></div><p>Текущее заполнение сохраняется автоматически в этом браузере на этом устройстве. Кнопка «Сохранить расчёт» добавляет снимок в историю товара ниже. «Полный экспорт ZIP» скачивает базу и все файлы всех товаров, включая модели и исходники. Облачное сохранение работает только после отдельной настройки в разделе «Бэкап».</p><div id="history"></div></section><section id="backup-workspace" class="backup-workspace" ${space==='backup'?'':'hidden'}>${renderBackupContent()}</section><footer>Мастерская · Первая версия <span>Все тарифы и допущения можно изменить</span></footer></main>`;
 // Keep the navigation attached so changing a product cannot reset scroll or replay its transition.
 if(sidebar){
  if(!preservedCatalogue)app.querySelector('.product-catalogue').replaceWith(target.content.querySelector('.side-products'));
  app.querySelector('main').replaceWith(target.content.querySelector('main'));
  for(const button of sidebar.querySelectorAll('button[data-backup-locked]')){
   button.disabled=false;delete button.dataset.backupLocked;
  }
  for(const button of sidebar.querySelectorAll('[data-space]'))button.classList.toggle('active',button.dataset.space===space);
 }
 if(preservedCatalogue){
  for(const button of preservedCatalogue.querySelectorAll('[data-product]')){
   const active=button.dataset.product===p.id;
   button.classList.toggle('chosen',active);
   if(active)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
  }
 }else{
  const catalogue=$('.side-products');
  catalogue.classList.add('product-catalogue');
  catalogue.setAttribute('role','complementary');
  catalogue.setAttribute('aria-label','Мои товары');
  if(!sidebar)$('.sidebar').after(catalogue);
  mountCatalogueResize(catalogue);
 }
 if(space==='backup'){bindCloudResult();mountStorageUsage($('[data-backup-storage]'));showPreviousBackupStatus();}renderFields();renderCustom();renderResults();renderHistory();bind();mountLabelThumbnail({root:$('#label-thumbnail'),label:p.labelPdf});mountReleaseHistory({root:document.querySelector('main'),button:document.querySelector('#release-history'),version:APP_VERSION});mountProductImage();document.querySelectorAll('.sidebar [data-space]').forEach(button=>{if(button.dataset.space===space)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});if(!['analytics','finance','expenses','prices','sales','ledger','filament','api','stocks','backup','print-queue'].includes(space))renderFiles();if(space==='print-queue')mountPrintQueue({root:$('#print-queue-workspace'),sortButton:$('#queue-sort-printing'),database:db,save,getCredentials:getMarketplaceCredentials,notify:toast,onOpenProduct:id=>{if(!db.products.some(p=>p.id===id))return toast('Товар удалён');selected=id;space='cost';history.replaceState(null,'','#cost');render();},getModelInfo:async id=>{await modelMigration.catch(()=>{});const target=db.products.find(p=>p.id===id);if(!target)throw Error('Товар удалён');const choices=await plateModels(db,target);if(!choices.size)throw Error('Модель не прикреплена');return choices.values().next().value;},onStocks:()=>{space='stocks';history.replaceState(null,'','#stocks');render();},onModel:async id=>{const target=db.products.find(p=>p.id===id);if(!target)throw Error('Товар удалён. Модель недоступна.');await openPlateModel(target);},onLabel:(sku,quantity)=>openStockLabelDialog({database:db,sku,quantity,notify:toast})});if(space==='prices')disposePrices=mountPrices();if(space==='stocks')disposeStocks=mountWarehouseStocks({root:$('#stocks-workspace'),database:db,save,getCredentials:getMarketplaceCredentials,onEnqueue:(sku,quantity,market)=>openEnqueueDialog({database:db,sku,quantity,market,save,notify:toast}),onOpenLabel:(sku,quantity)=>openStockLabelDialog({database:db,sku,quantity,save,notify:toast}),onOpenModel:safe(async sku=>{const target=db.products.find(q=>q.sku.trim()===sku.trim());if(!target)throw Error('Сначала загрузите карточку этого артикула в приложение');await openPlateModel(target);}),onOpenProduct:id=>{selected=id;space='cost';history.replaceState(null,'','#cost');render();document.querySelector('.product-stock-targets')?.scrollIntoView?.({block:'center'});},onOpenApi:()=>{space='api';history.replaceState(null,'','#api');render();}});if(space==='analytics')disposeAnalytics=mountAnalytics();if(space==='finance')mountFinance($('#finance-workspace'),db.orderSnapshots??[],orderProfitLookup(),db.products,categoriesFromProduct);if(space==='taxes')disposeTaxes=mountNpdTaxes({root:$('#taxes-workspace'),databaseId:db.id,getCredentials:getMarketplaceCredentials,onOpenApi:()=>{space='api';history.replaceState(null,'','#api');render();}});if(space==='expenses')mountExpenseSections({mountExpenses,confirmAction,root:$('#expenses-workspace'),database:db,save,notify:toast});if(space==='filament')mountFilamentStock({root:$('#filament-workspace'),database:db,save,toast});if(space==='ledger')disposeSales=mountDailyOrders({root:$('#ledger-workspace'),database:{...db,products:ledgerProducts(db)},getCredentials:getMarketplaceCredentials,standalone:true});if(space==='sales')disposeSales=mountSales({mode:'prepare',root:$('#sales-workspace'),buyouts:salesStore(db),
 hasModel:async product=>{
  await modelMigration.catch(()=>{});
  return (await plateModels(db,product)).size>0;
 },
 onOpenModel:safe(openPlateModel),
 profitForRow:orderProfitLookup(),database:db,selectedProductId:p.id,save,toast,getCredentials:getMarketplaceCredentials,onOpenApi:()=>{activateMarketplaceSettings();space='api';history.replaceState(null,'','#api');render();window.scrollTo?.({top:0});}});if(['cards','api'].includes(space))mountMarketplaceUI({settingsOnly:space==='api',getGoogleClientId:()=>config.clientId||'',saveGoogleClientId:value=>{const next={...config,clientId:value};if(config.clientId!==value){delete next.googleAccount;delete next.driveFileId;delete next.driveModeFiles;}localStorage.setItem(CONFIG,JSON.stringify(next));if(config.clientId!==value){token=null;connectedDriveAccount="";googleTokenExpires=0;driveId=null;googleStatus='Google Client ID сохранён. Подключение произойдёт при обмене.';}config=next;if($('#client-id'))$('#client-id').value=value;updateDriveControls();},onOpenSettings:()=>{space='api';history.replaceState(null,'','#api');render();},listingTemplates:()=>db.listingTemplates??=([]),onCreateFromTemplate:template=>{const target=blankProduct();const draft=draftFromListingTemplate(template,target);const body=JSON.parse(draft.body);target.name=template.market==='wb'?body[0].variants[0].title||template.name:body.items[0].name||template.name;target.listingDrafts={[template.market]:draft};db.products.push(target);selected=target.id;productQuery='';productGroupFilter='';productCategoryFilters={wb:'',ozon:''};for(const key of Object.keys(cataloguePresenceFilters))cataloguePresenceFilters[key]='';productPage=catalogueProductBatches(db.products,productPageSize).findIndex(page=>page.some(q=>q.id===target.id));productGroupOpen.set('',true);cardsMarket=template.market;space='cards';history.replaceState(null,'','#cards');save();render();},listingProducts:()=>db.products,onCardsListed:(market,cards,complete)=>{rememberCatalogueCards(db,market,cards,complete);save();$('#product-list').innerHTML=productList(product());bindProductList();},onCardLoaded:(draft,sku,market)=>{if(!sku.trim())throw Error('Площадка не вернула артикул карточки');let target=db.products.find(q=>q.sku.trim()===sku.trim());if(target?.id===p.id){restoreSharedEdits(target,market,draft);return false;}if(!target){const body=JSON.parse(draft.body),item=market==='wb'?body[0]:body.items[0];target=blankProduct();target.sku=sku;target.name=item.title||item.name||sku;db.products.push(target);}restoreSharedEdits(target,market,draft);target.listingDrafts??={};target.listingDrafts[market]=draft;selected=target.id;productQuery='';productGroupFilter='';productCategoryFilters={wb:'',ozon:''};for(const key of Object.keys(cataloguePresenceFilters))cataloguePresenceFilters[key]='';productPage=catalogueProductBatches(db.products,productPageSize).findIndex(page=>page.some(q=>q.id===target.id));productGroupOpen.set(target.productGroup||'',true);cardsMarket=market;save();render();toast('Открыт товар '+sku);return true;},listingSources:market=>db.products.filter(q=>q.listingDrafts?.[market]).map(q=>({product:q,draft:q.listingDrafts[market]})),initialMarket:cardsMarket,container:$('#marketplace-api'),product:p,owner:db.id+':'+p.id,save,toast,lookupCost:sku=>productCostsBySku(db.products.filter(row=>row.sku?.trim()===String(sku||'').trim()).map(productWithConfiguredPrices),sku),lookupListing:(sku,market)=>loadedListingForSku(db.products,sku,market),openListing:match=>{selected=match.ownerId;cardsMarket=match.market;space='cards';history.replaceState(null,'','#cards');render();window.scrollTo?.({top:0});},openCost:id=>{if(!db.products.some(p=>p.id===id))return;selected=id;space='cost';history.replaceState(null,'','#cost');render();window.scrollTo?.({top:0});}});if(['stocks','sales'].includes(space)){const heading=document.querySelector('main>.heading'),rail=document.querySelector('main .table-filter-rail');if(heading&&rail)rail.prepend(heading);}if(space==='prices')document.querySelector('main>.heading').hidden=true;disposeTopRefresh=mountTopRefresh(document,{'print-queue':'#queue-refresh-stocks',stocks:'#stock-refresh',prices:'#prices-refresh',sales:'#orders-refresh'}[space]);const sortButton=$('#queue-sort-printing');if(sortButton)sortButton.parentElement.append(sortButton);cardsMarket=null;$('.product-catalogue').scrollTop=sidebarScroll;}
const packagingGroups=[
 ['Коробки','Индивидуальная упаковка — на одно изделие. Общая — на отправляемую партию.',['box','outer','capacity']],
 ['Этикетки','Цена и количество относятся ко всей купленной партии этикеток. Расход наклеек укажите отдельно.',['labelPack','labelCount','labels','outerLabels']],
 ['Принтер этикеток','Ресурс — сколько этикеток принтер напечатает за весь срок службы.',['labelPrinter','labelLife']],
 ['Пупырчатая плёнка','Укажите цену всей купленной плёнки и на сколько изделий её хватит. Стоимость на изделие = цена ÷ количество изделий.',['bubblePrice','bubbleYield']],
 ['Вкладыши и прочая упаковка','Все суммы в этой группе — на одно изделие.',['card','tape']]
];
const editorGroups=[['important','Важное','Часто используемые параметры материала и печати'],...groups,['marketplace','Параметры на маркетплейсе','Размеры, вес и категории товара для оформления карточек']];
const fieldGroups={
 marketplace:[],
 important:[['Материал','Расход на всю печать, включая поддержки и отходы.',['grams','kgPrice']],['Печать','Время и количество изделий за одну печать.',['minutes','yield']]],
 production:[
  ['Материалы и комплектующие','Расход материала указан на всю печать, включая поддержки и отходы. Комплектующие — на одно изделие.',['grams','kgPrice','components']],
  ['Печать и оборудование','Время и количество изделий относятся к одной печати. Ресурс принтера — за весь срок службы.',['minutes','yield','printerPrice','printerLife']],
  ['Электричество','Средняя мощность вместе со временем печати определяет расход энергии.',['watts','tariff']],
  ['Труд, обслуживание и разработка','Каждая сумма — затраты на одно изделие.',['labor','maintenance','design']],
  ['Производственный брак','Доля изделий, которые не удастся продать из-за дефектов производства.',['defect']]
 ],
 packaging:packagingGroups,
 sales:[
  ['Комиссии и реклама','Проценты от цены продажи. Эквайринг укажите только если он начисляется отдельно.',['commission','acquiring','ads']],
  ['Доставка площадки','Заполняйте поля выбранного способа расчёта доставки. Неактивные поля в этом режиме не учитываются.',['wbDelivery','deliveryPercent','logistics','reverse']],
  ['Доставка партии и услуги склада','Доставка до приёмки — за общую коробку. Приёмка и хранение — на изделие.',['delivery','acceptance','storage']],
  ['Выкуп и потери','Выкуп влияет на модель доставки по тарифам. Потеря стоимости — отдельный резерв на повреждение или обесценение невыкупленного товара.',['buyout','loss']],
  ['Прочие удержания','Плановая сумма штрафов и прочих удержаний на одно изделие.',['penalties']]
 ],
 overhead:[
  ['Постоянные расходы за месяц','Укажите часть ежемесячных расходов, относящуюся к этому товару.',['rent','software','bank','otherMonthly']],
  ['План продаж','По этому объёму постоянные расходы распределяются на одно изделие.',['volume']],
  ['Прочие расходы на изделие','Затраты, которые ещё не учтены в других группах.',['otherUnit']]
 ]
};
function productWithConfiguredPrices(product){
 return {...product,values:{...product.values,...configuredCostPrices(db,product)}};
}
function calculate(product){
 return calculateManual(productWithConfiguredPrices(product));
}
function applyCostPrinter(product,{model,price}){
 product.printer=model;
 product.values.printerPrice=price;
}
function costPrinterPicker(product){
 const printers=db.costPrices?.printers??[];
 const known=printers.some(row=>row.model===product.printer);
 return `<label>Модель принтера<select class="ui-select" data-cost-printer><option value="" disabled ${known?'':'selected'}>${esc(product.printer?'Сохранённая модель: '+product.printer:'Выберите модель из «Затрат»')}</option>${printers.map(row=>`<option value="${esc(row.model)}" ${row.model===product.printer?'selected':''}>${esc(row.model)} · ${rub(row.price)}</option>`).join('')}</select></label>`;
}
function fieldGrid(p,items){const prices=configuredCostPrices(db,p);return `<div class="form-grid">${items.map(([k,label,unit])=>`<label>${label}<div class="input-unit"><input ${['шт.','этикеток'].includes(unit)?'data-buttons-only':''} data-field="${k}" ${Object.hasOwn(prices,k)?'readonly title="Цена из справочника затрат"':''} ${((k==='wbDelivery'&&p.shippingMode!=='wb-total')||(k==='deliveryPercent'&&p.shippingMode!=='percent')||(['logistics','reverse'].includes(k)&&p.shippingMode!=='rubles'))?'disabled':''} aria-label="${label}" type="number" min="0" step="any" ${['buyout','loss','defect','commission','ads','acquiring','deliveryPercent'].includes(k)?'max="100"':''} value="${prices[k]??p.values[k]??''}" placeholder="Не задано"><span>${unit}</span></div><small>${Object.hasOwn(prices,k)?'Цена из справочника затрат':p.values[k]===null?'Не заполнено · 0 введите явно':''}</small></label>`).join('')}</div>`;}
function packagingTypeMarkup(p){
 return `<label>Тип индивидуальной упаковки<select class="ui-select" data-packaging-type>${Object.entries(packagingTypeLabels).map(([type,label])=>`<option value="${type}" ${type===(p.packagingType??'box')?'selected':''}>${label}</option>`).join('')}</select></label>`;
}
function renderFields(){const p=product();$('#fields').classList.toggle('important-fields',['important','marketplace'].includes(tab));$('#fields').innerHTML=`<div class="section-title"><div><h2>${editorGroups.find(g=>g[0]===tab)[1]}</h2><p>${editorGroups.find(g=>g[0]===tab)[2]}</p></div><span class="section-number">0${editorGroups.findIndex(g=>g[0]===tab)+1}</span></div>${['production','important'].includes(tab)?`${tab==='important'?'<div class="important-equipment-layout">':''}<div class="form-grid">${costPrinterPicker(p)}<label>Материал<input id="material" value="${esc(p.material)}"></label></div><div id="product-filament-colors"></div>${tab==='important'?'</div>':''}${tab==='production'?`<div class="note">Энергия: 200 Вт — предварительная оценка для PLA. Прогрев и сушка AMS могут увеличить расход. <a href="https://bambulab.com/en-us/p2s/specs" target="_blank" rel="noreferrer">Спецификация ↗</a></div>`:''}`:''}${tab==='sales'?'<div class="note">Комиссия, реклама и эквайринг — отдельные проценты. Не вводите одну услугу дважды. Невыкуп: модель повторной продажи годного возврата; потери задаются отдельно.</div>':''}${tab==='sales'?`<label class="shipping-mode">Способ расчёта доставки площадки<select id="shipping-mode"><option value="rubles" ${p.shippingMode==='rubles'?'selected':''}>Тарифы в рублях + модель выкупа</option><option value="wb-total" ${p.shippingMode==='wb-total'?'selected':''}>Готовая сумма доставки WB, ₽ за продажу</option><option value="percent" ${p.shippingMode==='percent'?'selected':''}>Готовая доля доставки из калькулятора WB</option></select></label><div class="note">Доля из WB относится к исходной цене и параметрам расчёта. При изменении цены обновите её в WB. Готовая сумма WB предпочтительнее процента: при изменении цены доля пересчитается. В обоих готовых режимах прямая и обратная логистика не начисляются повторно и доставка не делится на выкуп. Доставка вашей коробки до приёмки остаётся отдельной.</div>`:''}${tab==='packaging'?packagingTypeMarkup(p):''}${tab==='important'?'<div class="important-production-blocks">':''}${fieldGroups[tab].map(([title,hint,keys])=>`<fieldset class="packaging-group"><legend>${title}</legend><p class="group-hint">${hint}</p>${fieldGrid(p,keys.map(k=>{const field=fields.find(f=>f[0]===k);return k==='box'?[k,p.packagingType==='bag'?'Индивидуальный пакет':'Индивидуальная коробка',...field.slice(2)]:field;}))}</fieldset>`).join('')}${tab==='important'?'</div>':''}${tab==='important'?`<fieldset class="packaging-group"><legend>Индивидуальная упаковка</legend><p class="group-hint">На одно изделие. Стоимость общая с вкладкой «Упаковка» и учитывается один раз.</p><div class="product-details-columns individual-packaging-controls">${packagingTypeMarkup(p)}${fieldGrid(p,[['box',p.packagingType==='bag'?'Стоимость пакета':'Стоимость коробки','₽/шт.','packaging']])}</div></fieldset>`:''}${['important','marketplace'].includes(tab)?productDetailsMarkup(p):''}${tab==='marketplace'?'':'<div class="editor-bottom">Пустое поле означает неизвестный расход.<br>Если расхода нет, укажите 0.</div>'}`;
 const editor=$('#fields');
 const materialWeight=editor.querySelector('[data-field="grams"]');
 const productWeight=editor.querySelector('[data-measurement="productWeight"]');
 const editWeight=input=>{
  if(!input.validity.valid)return;
  const value=input.value===''?null:input.valueAsNumber;
  if(p.values.grams===value&&p.measurements?.productWeight===value)return;
  setProductWeight(p,value);
  const other=input===materialWeight?productWeight:materialWeight;
  if(other)other.value=value??'';
  if(materialWeight)materialWeight.closest('label').querySelector('small').textContent=value===null?'Не заполнено · 0 введите явно':'';
  save();
  renderResults();
 };
 editor.querySelectorAll('[data-field]').forEach(el=>el.addEventListener('input',()=>{
  if(el===materialWeight){editWeight(el);return;}
  p.values[el.dataset.field]=el.value===''?null:Number(el.value);
  el.closest('label').querySelector('small').textContent=el.value===''?'Не заполнено · 0 введите явно':'';
  save();
  renderResults();
 }));
 const packagingType=$('#fields [data-packaging-type]');if(packagingType)packagingType.onchange=()=>{setPackagingType(p,packagingType.value);save();renderFields();};
 if($('#shipping-mode'))$('#shipping-mode').onchange=e=>{p.shippingMode=e.target.value;save();renderFields();renderResults();};
 const printerPicker=$('[data-cost-printer]');
 if(printerPicker)printerPicker.onchange=()=>{
  const row=db.costPrices?.printers.find(item=>item.model===printerPicker.value);
  if(!row)return;
  applyCostPrinter(p,row);
  save();renderFields();renderResults();
 };
 for(const k of ['material'])if($('#'+k))$('#'+k).oninput=e=>{p[k]=e.target.value;save();};if($('#product-filament-colors'))mountProductFilaments({root:$('#product-filament-colors'),product:p,stock:db.filamentStock||[],save:()=>{
  const prices=configuredCostPrices(db,p);
  if(Object.hasOwn(prices,'kgPrice'))p.values.kgPrice=prices.kgPrice;
  save();renderResults();
  const input=$('#fields [data-field="kgPrice"]');
  if(input){
   input.value=prices.kgPrice??p.values.kgPrice??'';
   input.readOnly=Object.hasOwn(prices,'kgPrice');
   input.title=input.readOnly?'Цена из справочника затрат':'';
   input.closest('label').querySelector('small').textContent=input.readOnly?'Цена из справочника затрат':input.value===''?'Не заполнено · 0 введите явно':'';
   const spread=input.closest('.cost-spread-field')?.querySelector('.spread-marketplace-field');
   if(spread)spread.disabled=input.readOnly;
  }
 }});bindDescriptions();if(['important','marketplace'].includes(tab))mountProductDetails({root:$('#fields'),product:p,products:db.products,save,getCredentials:getMarketplaceCredentials,getSourcePhoto:async source=>(await ensureProductImage(db,source,{download:false}))?.blob,loadCategory:market=>pullProductCategory(p,market,{products:db.products,credentials:getMarketplaceCredentials()}),onCategoriesRendered:host=>{
 for(const button of host.querySelectorAll('[data-category-market]')){
  const market=button.dataset.categoryMarket;
  addCostFieldSpread(button,(row,value)=>{(row.marketplaceCategories??={})[market]=structuredClone(value);},{
   label:'Категория '+(market==='wb'?'WB':'Ozon'),read:()=>categoriesFromProduct(p)[market]
  });
 }
 }});
 if(productWeight)productWeight.oninput=productWeight.onchange=()=>editWeight(productWeight);
 bindCostFieldSpread(editor,p);
}
function groupedCalculation(p,r){
 const amountCell=amount=>`<td>${r.invalid.length?'—':rub(amount)}</td>`;
 const rowHTML=([name,amount])=>`<tr><td>${esc(name)}</td>${amountCell(amount)}</tr>`;
 const sections=groups.map(([key,title])=>[title,fieldGroups[key].map(([name,hint,keys])=>[name,r.detailRows.filter(row=>keys.includes(row[2]))])]);
 sections.push(['Дополнительные статьи',[['Пользовательские расходы',r.detailRows.filter(row=>row[2].startsWith('custom:'))]]]);
 return sections.map(([title,subgroups])=>{
  const total=subgroups.reduce((sum,[,rows])=>sum+rows.reduce((s,row)=>s+row[1],0),0);
  return `<tr class="calculation-section"><th>${esc(title)}</th>${amountCell(total)}</tr>`+subgroups.map(([name,rows])=>`<tr class="calculation-subgroup"><th>${esc(name)}</th>${amountCell(rows.reduce((sum,row)=>sum+row[1],0))}</tr>${rows.map(rowHTML).join('')}${!rows.length?`<tr><td colspan="2" class="group-hint">${name==='План продаж'?'Объём продаж используется для распределения постоянных расходов; отдельной суммы затрат нет.':'Отдельных расходов нет: параметры этой группы используются в расчёте других строк.'}</td></tr>`:''}`).join('');
 }).join('');
}
function profitLogistics(product,market){
 const settings=product.marketplaceLogistics?.[market];
 return market==='wb'?{acquiring:1.5,...settings,dispatchHours:wbFbsDispatchHours(settings?.dispatchHours)}:
  {commissionFbo:settings?.commission,commissionFbs:settings?.commission,...settings,
   fbsToSortingCenter:ozonPlanFee(product,'fbsToSortingCenter'),fboInbound:ozonPlanFee(product,'fboInbound')};
}
function wbFbsAppliedLogistics(settings){
 return {
  commission:settings.commissionOverride??wbFbsCommission(settings.commission,settings.dispatchHours),
  delivery:settings.deliveryOverride??wbFbsDeliveryPerSale(settings.delivery,settings.buyout??100)
 };
}
const wbFbsAcceptanceFee=10;
// Planning only. Actual fees are imported from the marketplace in daily finance.
const ozonPlanDefaults={fbsToSortingCenter:5,fboInbound:7};
function ozonPlanFee(product,key){
 return product.marketplaceLogistics?.ozon?.[key]??ozonPlanDefaults[key];
}
const priceSchemes=[
 {id:'wb',key:'wbFbs',market:'wb',title:'WB FBS'},
 {id:'ozon',key:'ozonFbs',market:'ozon',title:'Ozon FBS'},
 {id:'ozonFbo',key:'ozonFbo',market:'ozon',title:'Ozon FBO'}
];
function marketplacePayoutTerms(product,key){
 const settings=profitLogistics(product,key.startsWith('ozon')?'ozon':'wb');
 const {acquiring,delivery,fbo,fbs}=settings;
 const applied=key==='wbFbs'?wbFbsAppliedLogistics(settings):null;
 const commission=key==='ozonFbo'?settings.commissionFbo:key==='ozonFbs'?settings.commissionFbs:
  applied?applied.commission:settings.commission;
 return {
  commission:[commission,acquiring].every(Number.isFinite)?commission+acquiring:null,
  delivery:key==='ozonFbo'?fbo:key==='ozonFbs'?fbs:
   applied?(settings.buyout===0?null:applied.delivery):delivery,
  acceptance:key==='wbFbs'?wbFbsAcceptanceFee:0
 };
}
function marketplacePayout(product,key,price=product.marketplaces?.[key.startsWith('ozon')?'ozon':'wb']?.price){
 const {commission,delivery,acceptance}=marketplacePayoutTerms(product,key);
 if(![price,commission,delivery].every(Number.isFinite))return null;
 return Math.round((price-price*commission/100-delivery-acceptance)*100)/100;
}
const profitMarkets=[['Wildberries','wbFbs','wbFbw','FBW','https://seller.wildberries.ru/profit-calculator','Открыть калькулятор'],['Ozon','ozonFbs','ozonFbo','FBO','https://calculator.ozon.ru/','Открыть калькулятор']];
const positiveCardPrice=value=>Number.isFinite(value)&&value>0?value:null;
async function readWbCardPriceItem(database,sku,request){
 const listing=loadedListingForSku(database.products,sku,'wb');
 const draft=database.products.find(row=>row.id===listing?.ownerId)?.listingDrafts?.wb;
 const cached=database.priceSnapshots?.find(snapshot=>snapshot.market==='wb')?.rows.find(row=>row.sku===sku);
 let nmID=Number(draft?listingItem('wb',draft).item.nmID:cached?.id);
 if(!Number.isSafeInteger(nmID)||nmID<=0){
  const matches=(await readAllWBCards(request,sku)).filter(item=>item.vendorCode===sku);
  if(matches.length!==1)throw Error(matches.length?'У WB несколько карточек с этим артикулом.':'WB не нашёл карточку с этим артикулом.');
  nmID=matches[0].nmID;
 }
 const item=await readWBPrice(request,nmID);
 if(item.vendorCode&&item.vendorCode!==sku)throw Error('Артикул WB изменился. Обновите карточку.');
 return item;
}
async function readCardPrices(market,sku){
 const credentials=getMarketplaceCredentials();
 const request=(operation,body)=>marketRequest(market,operation,credentials,body);
 if(market==='ozon'){
  const price=await readOzonPrice(request,sku);
  if(price.currency_code&&price.currency_code!=='RUB')throw Error('Калькулятор принимает цены в рублях.');
  const minimum=normalizePrice('ozon',{price}).minimum;
  return {
   sale:positiveCardPrice(ozonSellerPrice(price)),
   minimum:minimum!==null&&minimum>=0?minimum:null
  };
 }
 const item=await readWbCardPriceItem(db,sku,request);
 const row=normalizePrice('wb',item);
 if(row.currency!=='RUB')throw Error('Калькулятор принимает цены в рублях.');
 const differentSizePrices=new Set((item.sizes||[]).map(size=>size.discountedPrice??size.price)).size>1;
 return {
  base:positiveCardPrice(row.base),
  sale:differentSizePrices?null:positiveCardPrice(row.price),
  differentSizePrices
 };
}
function marketplaceSalePrice(source,market){
 const name=market==='ozon'?'Ozon':'WB';
 const price=source.marketplaces?.[market]?.price??'';
 return `<label>Цена продажи, ₽<input type="number" min="0" ${market==='ozon'?`max="${ozonSalePriceLimit}"`:''} step="any" data-no-stepper data-profit-sale-price="${market}" value="${esc(price)}" placeholder="Укажите цену продажи"></label>
 <button class="marketplace-price-lookup" type="button" data-pull-sale-price aria-label="Подтянуть цену из карточки ${name}">Подтянуть цену из карточки</button>
 <small data-sale-price-status role="status"></small>
 <div class="marketplace-price-controls">
  <button type="button" data-price-adjust="-1" aria-label="Уменьшить цену ${name} на 1 ₽">−1 ₽</button>
  <input type="range" min="0" max="${market==='ozon'?ozonSalePriceLimit:1000}" step="1" data-price-range aria-label="Цена продажи ${name}, ₽">
  <button type="button" data-price-adjust="1" aria-label="Увеличить цену ${name} на 1 ₽">+1 ₽</button>
 </div>`;
}
function bindMarketplaceSalePrice(input,source,update){
 const card=input.closest('[data-profit-market]');
 const slider=card.querySelector('[data-price-range]');
 const decrease=card.querySelector('[data-price-adjust="-1"]');
 const increase=card.querySelector('[data-price-adjust="1"]');
 const market=input.dataset.profitSalePrice;
 const price=source.marketplaces[market];
 const lookup=card.querySelector('[data-pull-sale-price]');
 const status=card.querySelector('[data-sale-price-status]');
 const limit=input.max===''?Infinity:Number(input.max);
 const sync=(expand=true)=>{
  const current=price.price??0;
  // Keep the scale stable until the user lets go of the thumb.
  if(expand&&limit===Infinity&&current>=Number(slider.max))slider.max=Math.ceil(current)+500;
  if(expand)slider.value=current;
  decrease.disabled=price.price===0;
  increase.disabled=current>=limit;
 };
 const set=(value,{fromSlider=false}={})=>{
  if(!lookup.disabled)status.textContent='';
  price.price=value;
  if(fromSlider)input.value=value;
  sync(!fromSlider);
  update();
  if(!fromSlider)return save();
 };
 input.oninput=()=>{if(input.validity.valid)set(input.value===''?null:input.valueAsNumber);};
 input.onchange=()=>{
  if(!input.validity.rangeUnderflow&&!input.validity.rangeOverflow)return;
  const value=Math.min(limit,Math.max(0,input.valueAsNumber));
  input.value=value;
  set(value);
 };
 slider.oninput=()=>set(slider.valueAsNumber,{fromSlider:true});
 slider.onchange=()=>{sync();save();};
 for(const button of [decrease,increase])button.onclick=()=>{
  const next=Math.min(limit,Math.max(0,Number(((price.price??0)+Number(button.dataset.priceAdjust)).toFixed(2))));
  input.value=next;
  set(next);
 };
 lookup.onclick=async()=>{
  if(lookup.disabled||fullBackupBusy)return;
  const sku=String(source.sku||'').trim();
  if(!sku){status.textContent='Укажите артикул товара.';return;}
  const original=input.value;
  lookup.disabled=true;
  status.textContent='Запрашиваю цены карточки…';
  try{
   const snapshot={...await readCardPrices(market,sku),sku};
   if(!input.isConnected||product()!==source||fullBackupBusy)return;
   if(String(source.sku||'').trim()!==sku||input.value!==original)throw Error('Цена или артикул изменились. Повторите запрос.');
   const amount=snapshot.sale;
   const canSetPrice=amount!==null&&amount<=limit;
   const cardPrices=source.marketplaceCardPrices??={};
   const previousSnapshot=cardPrices[market];
   const previous=price.price;
   cardPrices[market]=snapshot;
   if(canSetPrice){
    input.value=amount;
    price.price=amount;
    sync();
   }
   update();
   if(await save()===false){
    if(cardPrices[market]===snapshot){
     if(previousSnapshot)cardPrices[market]=previousSnapshot;
     else delete cardPrices[market];
     if(canSetPrice&&price.price===amount){
      price.price=previous;
      if(input.isConnected){input.value=original;sync();}
     }
     if(input.isConnected)update();
    }
    throw Error('Не удалось сохранить цены карточки.');
   }
   if(!input.isConnected)return;
   if(snapshot.differentSizePrices)status.textContent='У размеров WB разные цены. Укажите цену продажи вручную.';
   else if(amount===null)status.textContent='Площадка не вернула единую цену продажи.';
   else if(!canSetPrice)status.textContent=`Цена в карточке ${rub(amount)}. Лимит калькулятора Ozon — ${limit} ₽.`;
   else status.textContent='Подставлена цена продавца '+rub(amount);
  }catch(error){status.textContent=error.message;}
  finally{if(!fullBackupBusy)lookup.disabled=false;}
 };
 sync();
}
function marketplaceLogisticsFields(source,market){
 const settings=profitLogistics(source,market);
 const field=(key,label,max,readOnly=false)=>`<div><label>${label}<input type="number" min="0" ${max===undefined?'':`max="${max}"`} ${readOnly?'readonly':''}
  step="any" data-no-stepper data-profit-logistics="${key}" data-market="${market}"
  value="${esc(settings[key]??'')}" placeholder="Не задано"></label></div>`;
 if(market==='ozon'){
  const fields=[
   ['commissionFbo','Вознаграждение FBO, %',100],['commissionFbs','Вознаграждение FBS, %',100],
   ['acquiring','Эквайринг, %',100],['fbo','FBO, ₽'],['fbs','FBS, ₽'],['buyout','Выкуп, %',100]
  ];
  return `<div class="marketplace-logistics-fields">${fields.map(([key,label,max])=>field(key,label,max)).join('')}</div>
  <div class="marketplace-logistics-fields ozon-sorting">
   ${field('fbsToSortingCenter','Доставка до сортировочного центра Ozon FBS, ₽/шт.')}
  </div>
  <small>Укажите расход на одно изделие. Если доставка отправления FBS стоит 5 ₽ и в нём две штуки, введите 2,50 ₽.</small>
  <div class="marketplace-logistics-fields ozon-sorting">
   ${field('fboInbound','Завоз и кросс-докинг Ozon FBO, ₽/шт.')}
  </div>
  <small>7 ₽ за штуку — оценка при 15–20 изделиях в коробке. Сюда входят приёмка, доставка до СЦ и дальше до склада Ozon. Картон и этикетки считаются отдельно в «Упаковке».</small>`;
 }
 return `<div class="marketplace-logistics-fields wb-fbs-inputs">
  ${field('commission','Базовая комиссия FBS, %',100,true)}
  ${field('delivery','Доставка за отправку, ₽',undefined,true)}
 </div>
 <div class="marketplace-logistics-fields">
  ${field('commissionOverride','Итоговая комиссия FBS, %',100)}
  ${field('dispatchHours','До передачи на WB, ч')}
  ${field('acquiring','Эквайринг, %',100)}
  ${field('deliveryOverride','Доставка на продажу, ₽')}
  ${field('buyout','Выкуп, %',100)}
  <div><label>Приёмка FBS, ₽/шт.<input type="number" value="${wbFbsAcceptanceFee}" data-no-stepper readonly></label></div>
 </div>`;
}
function marketplaceProfitEditor(source){
 const listing=loadedListingForSku(db.products,source.sku,'ozon');
 const ozonURL=db.products.find(row=>row.id===listing?.ownerId)?.listingDrafts?.ozon?.productURL;
 const copyOzonLink=typeof ozonURL==='string'&&/^https:\/\/(?:www\.)?ozon\.ru\/product\/[^\s]+$/i.test(ozonURL)
  ? `<button type="button" data-copy-ozon-product="${esc(ozonURL)}">Скопировать ссылку на товар</button>`:'';

 return `<fieldset class="marketplace-profit"><legend>К выплате за изделие</legend>
 <p class="group-hint">Для WB FBS из цены вычитаются комиссия, эквайринг, доставка с учётом выкупа и приёмка. Для Ozon из цены вычитаются вознаграждение, эквайринг, обработка и доставка. Прибыль учитывает налог и себестоимость, а для Ozon ещё и доплату за невыкуп.</p>
 <label>Ставка налога, %<input type="number" min="0" max="99.99" step="0.01" data-no-stepper data-profit-tax-rate value="${esc(source.tax??'')}" placeholder="Укажите ставку"></label>
 <div class="marketplace-profit-markets">${profitMarkets.map(([market,fbs,warehouse,scheme,url,linkText])=>`<div class="marketplace-profit-card" data-profit-market="${market==='Ozon'?'ozon':'wb'}"><div class="marketplace-profit-heading"><h3>${market}</h3><a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="${linkText} ${market} (новая вкладка)">${linkText} ↗</a>${market==='Ozon'?copyOzonLink:''}</div>${marketplaceSalePrice(source,market==='Ozon'?'ozon':'wb')}<fieldset class="marketplace-logistics"><legend>Обработка и доставка</legend>
 ${marketplaceLogisticsFields(source,market==='Ozon'?'ozon':'wb')}
 <div class="marketplace-tariff-actions">
  <div>
   <button type="button" data-pull-commission="${market==='Ozon'?'ozon':'wb'}">${market==='Ozon'?'Подтянуть по артикулу Ozon':'Подтянуть по категории WB'}</button>
   <button type="button" data-calculate-delivery="${market==='Ozon'?'ozon':'wb'}" aria-label="Рассчитать доставку ${market==='Ozon'?'Ozon':'WB'}">Рассчитать доставку</button>
  </div>
  <small role="status" data-commission-status></small>
  <small>${market==='Ozon'?'Москва, МО и Дальние регионы → тот же кластер · FBS: ППЗ или ПВЗ, приёмка сотрудником, 10 отправлений':'FBS · Свой склад РФ · малогабаритные товары'}</small>
  <small role="status" data-delivery-status></small>
 </div>
 ${market==='Ozon'?'<small>При невыкупе возврат и повторная доставка считаются по FBO.</small>':'<small>Срок отгрузки учитывается для обычных товаров FBS.</small>'}<small data-logistics-result="${market==='Ozon'?'ozon':'wb'}"></small></fieldset><div class="marketplace-profit-fields">${(market==='Ozon'?[[warehouse,scheme],[fbs,'FBS']]:[[fbs,'']]).map(([key,label])=>`<div>${label?`<strong>${label}</strong>`:''}<div>К выплате · <output data-calculated-payout="${key}"></output></div><div class="marketplace-profit-result" data-profit-result="${key}"></div></div>`).join('')}</div>${priceTargetContainers(market==='Ozon'?'ozon':'wb')}</div>`).join('')}</div>
 <button type="button" id="spread-marketplace-profit">Применить ко всем товарам группы</button></fieldset>`;
}
function addCostFieldSpread(anchor,apply,{input,inline=false,label=anchor.childNodes[0]?.textContent.trim(),read}={}){
 // The stepper locks keyboard entry but still allows copying its value.
 const locked=()=>input?.readOnly&&!input.hasAttribute('data-buttons-only');
 const field={apply,label,input,read:read??(()=>{
  if(!input?.validity.valid||locked()||input.value==='')return null;
  return input.type==='number'?input.valueAsNumber:input.value.trim();
 })};
 const button=document.createElement('button');
 button.type='button';
 button.disabled=!!locked();
 button.className='spread-marketplace-field';
 button.innerHTML=actionIcon('spread');
 button.title='Распространить поле «'+label+'»';
 button.setAttribute('aria-label',button.title);
 button.onclick=()=>openMarketplaceProfitPicker(field);
 if(inline)anchor.append(button);
 else{
  const wrapper=document.createElement('div');
  wrapper.className='cost-spread-field';
  anchor.before(wrapper);
  wrapper.append(anchor,button);
 }
}
function bindCostFieldSpread(root,source){
 const bind=(selector,apply)=>{
  for(const input of root.querySelectorAll(selector))addCostFieldSpread(input.closest('label'),(row,value)=>apply(row,input,value),{input,label:input.closest('label').childNodes[0]?.textContent.trim()});
 };
 bind('[data-field]',(row,input,value)=>{
  if(input.dataset.field==='grams')setProductWeight(row,value);
  else row.values[input.dataset.field]=value;
 });
 bind('#material',(row,input,value)=>{row.material=value;});
 const printer=root.querySelector('[data-cost-printer]');
 if(printer)addCostFieldSpread(printer.closest('label'),applyCostPrinter,{
  read:()=>{
   const model=source.printer;
   if(!model?.trim())return null;
   const price=configuredCostPrices(db,source).printerPrice??source.values.printerPrice??null;
   return {model,price,label:price===null?model:`${model} · ${rub(price)}`};
  }
 });
 bind('[data-packaging-type]',(row,input,value)=>setPackagingType(row,value));
 bind('[data-measurement]',(row,input,value)=>{
  const [part,key]=input.dataset.measurement.split('.');
  if(part==='productWeight'){setProductWeight(row,value);return;}
  const measurements=row.measurements??={};
  if(key)(measurements[part]??={})[key]=value;
  else measurements[part]=value;
 });
 bind('[data-marketplace-code]',(row,input,value)=>{
  const [market,key]=input.dataset.marketplaceCode.split('.');
  ((row.marketplaceCodes??={})[market]??={})[key]=value;
 });
 for(const select of root.querySelectorAll('[data-material-color-slot]')){
  const index=Number(select.dataset.materialColorSlot);
  addCostFieldSpread(select.closest('.product-material-picker'),(row,value)=>{
   const slots=materialColorSlots(row);
   slots[index]=structuredClone(value);
   row.colorCode=slots.filter(slot=>slot.code).map(slot=>[slot.code,slot.originalColorName||slot.colorName].filter(Boolean).join(' ')).join(' / ');
  },{inline:true,label:'Цвет '+(index+1),read:()=>{const slot=materialColorSlots(source)[index];return slot.code?slot:null;}});
 }
}
function openMarketplaceProfitPicker(field){
 const value=field.read();
 if(value==null||value===''){
  const {input,label}=field;
  const name='«'+label+'»';
  if(input?.hasAttribute('data-buttons-only')){
   input.closest('.quantity-control')?.querySelector('[data-delta="1"]')?.focus();
   return toast('Задайте количество в поле '+name+' кнопками «−» и «+».');
  }
  input?.focus();
  if(input?.validity.rangeUnderflow)return toast('В поле '+name+' введите число не меньше '+input.min+'.');
  if(input?.validity.rangeOverflow)return toast('В поле '+name+' введите число не больше '+input.max+'.');
  if(input&&!input.validity.valid)return toast('Проверьте значение в поле '+name+'.');
  return toast('Заполните поле '+name+' перед распространением.');
 }
 const displayValue=typeof value==='number'?String(value).replace('.',','):value.label??value.code??value;
 const feeKey=field.input?.dataset.profitLogistics;
 const planFee=field.input?.dataset.market==='ozon'&&Object.hasOwn(ozonPlanDefaults,feeKey);
 // Fee inputs display a fallback even on the current product. Include it when saving an explicit amount.
 const targets=planFee?db.products.slice():db.products.filter(row=>row.id!==product().id);
 const templates=planFee?db.templates:[];
 const savedFee=row=>row.marketplaceLogistics?.ozon?.[feeKey];
 const savedCount=planFee?targets.filter(row=>savedFee(row)===value).length:0;
 if(!targets.length)return toast('В каталоге нет других товаров');
 const groups=new Map();
 for(const row of targets){
  const group=row.productGroup?.trim()||'';
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(row);
 }
 const dialog=document.createElement('dialog');
 dialog.className='marketplace-profit-picker';
 dialog.setAttribute('aria-labelledby','marketplace-profit-picker-title');
 dialog.innerHTML=`<form method="dialog"><div class="modal-head"><h2 id="marketplace-profit-picker-title">${planFee?'Сохранить расход на изделие':'Распространить на товары'}</h2></div>
 ${planFee?`<p>${esc(field.input.closest('label').childNodes[0].textContent.split(',')[0])} · <strong>${rub(value)}</strong></p>
 <p class="group-hint" data-fee-coverage>Эта сумма уже сохранена в ${savedCount} из ${targets.length} товаров. В списке есть и текущий товар.</p>`:
 `<p>Поле «${esc(field.label)}» получит значение «${esc(displayValue)}» у выбранных товаров.</p>`}
 ${templates.length?`<fieldset class="fee-templates"><legend>Шаблоны себестоимости</legend>
 ${templates.map(t=>`<label><input type="checkbox" name="feeTemplate" value="${esc(t.id)}"><span>${esc(t.name)}<small>${savedFee(t.inputs)==null?'По умолчанию · '+rub(ozonPlanDefaults[feeKey]):'Сохранено · '+rub(savedFee(t.inputs))}</small></span></label>`).join('')}</fieldset>`:''}
 <button type="button" data-select-all-targets>Выбрать все товары</button>
 <div class="marketplace-profit-targets">${[...groups].map(([group,rows])=>`<fieldset><legend>${esc(group||'Без группы')} · ${rows.length}</legend>
 <label><input type="checkbox" data-select-profit-group>Выбрать всю группу</label>
 ${rows.map(row=>`<label><input type="checkbox" name="target" value="${esc(row.id)}"><img data-product-image="${esc(row.id)}" alt="" hidden><span><strong>${esc(row.sku||row.name)}</strong><small>${esc([row.sku?row.name:'',row.variantNote].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</fieldset>`).join('')}</div>
 <div class="sync-actions"><button type="submit" class="primary" value="apply" disabled>Применить к выбранным</button><button type="submit" value="cancel" autofocus>Отмена</button></div></form>`;
 const form=dialog.querySelector('form');
 const updateSelection=()=>{
  for(const group of form.querySelectorAll('[data-select-profit-group]')){
   const rows=[...group.closest('fieldset').querySelectorAll('[name="target"]')];
   group.checked=rows.every(row=>row.checked);
   group.indeterminate=!group.checked&&rows.some(row=>row.checked);
  }
  form.querySelector('[value="apply"]').disabled=!form.querySelector('[name="target"]:checked,[name="feeTemplate"]:checked');
 };
 form.onchange=event=>{
  if(event.target.matches('[data-select-profit-group]')){
   for(const row of event.target.closest('fieldset').querySelectorAll('[name="target"]'))row.checked=event.target.checked;
  }
  updateSelection();
 };
 form.querySelector('[data-select-all-targets]').onclick=()=>{
  const rows=[...form.querySelectorAll('[name="target"]')];
  const checked=!rows.every(row=>row.checked);
  for(const row of rows)row.checked=checked;
  updateSelection();
 };
 dialog.addEventListener('close',safe(async()=>{
  const data=new FormData(form),ids=new Set(data.getAll('target')),templateIds=new Set(data.getAll('feeTemplate'));
  const selectedTemplates=templates.filter(t=>templateIds.has(t.id));
  dialog.remove();
  if(dialog.returnValue!=='apply'||!(ids.size||selectedTemplates.length))return;
  const rows=targets.filter(row=>ids.has(row.id));
  if(planFee){
   await modelMigration;
   if(recoveryRaw||fullBackupBusy)return toast('Сейчас изменить данные нельзя.');
   const database=db,revision=db.revision;
   await backup();
   if(db!==database||db.revision!==revision)return toast('Данные изменились. Откройте выбор заново.');
   const entries=[...rows,...selectedTemplates.map(t=>t.inputs)];
   const previous=entries.map(row=>row.marketplaceLogistics);
   for(const row of entries){
    row.marketplaceLogistics={...row.marketplaceLogistics,ozon:{...row.marketplaceLogistics?.ozon,[feeKey]:value}};
   }
   if(!await save()){
    if(db===database&&db.revision===revision+1)entries.forEach((row,i)=>{row.marketplaceLogistics=previous[i];});
    return;
   }
   return toast('Сохранено · товаров '+rows.length+' · шаблонов '+selectedTemplates.length);
  }
  for(const row of rows)field.apply(row,value);
  if(await save())toast('Поля обновлены · товаров: '+ids.size);
 }),{once:true});
 document.body.append(dialog);
 dialog.showModal();
 hydrateProductImages(dialog);
}
async function spreadMarketplaceProfitToGroup(button,source){
 if(button.disabled||fullBackupBusy)return;
 if(recoveryRaw)return toast('Сначала восстановите исправную базу.');
 const group=source.productGroup;
 if(!group?.trim())return toast('Сначала укажите группу товара.');
 const database=db;
 const targets=database.products.filter(row=>row!==source&&row.productGroup===group);
 if(!targets.length)return toast('В этой группе нет других товаров.');
 const markets=['wb','ozon'];
 const logistics=Object.fromEntries(markets.map(market=>[
  market,Object.fromEntries(Object.entries(profitLogistics(source,market)).filter(([,value])=>Number.isFinite(value)))
 ]));
 // Copy the automatic calculation when the source uses a known base tariff.
 if(Number.isFinite(logistics.wb.commission))logistics.wb.commissionOverride??=null;
 if(Number.isFinite(logistics.wb.delivery))logistics.wb.deliveryOverride??=null;
 const previous=targets.map(row=>[row,{tax:row.tax,marketplaces:row.marketplaces,marketplaceLogistics:row.marketplaceLogistics}]);
 button.disabled=true;
 try{
  for(const [row,settings] of previous){
   const marketplaceValues=ensureMarketplaces({...row});
   if(Number.isFinite(source.tax))row.tax=source.tax;
   row.marketplaces={...marketplaceValues};
   row.marketplaceLogistics={...settings.marketplaceLogistics};
   for(const market of markets){
    const price=source.marketplaces[market].price;
    if(Number.isFinite(price)&&(market!=='ozon'||price<=ozonSalePriceLimit)){
     row.marketplaces[market]={...marketplaceValues[market],price};
    }
    if(Object.keys(logistics[market]).length){
     row.marketplaceLogistics[market]={...settings.marketplaceLogistics?.[market],...logistics[market]};
    }
   }
  }
  const saving=save(),revision=database.revision;
  if(await saving===false){
   if(db===database&&database.revision===revision){
    for(const [row,settings] of previous)Object.assign(row,settings);
   }
   return;
  }
  if(db===database)toast(`Настройки WB и Ozon применены · ${group} · товаров: ${targets.length}`);
 }finally{
  if(!fullBackupBusy)button.disabled=false;
 }
}
function marketplaceUnitCost(product,calculation,scheme){
 if(scheme==='ozonFbs')return calculation.costWithoutOuterBox+ozonPlanFee(product,'fbsToSortingCenter');
 if(scheme==='ozonFbo')return calculation.cost+ozonPlanFee(product,'fboInbound');
 return calculation.cost;
}
function marketplaceProfitAmount(p,r,key,price=p.marketplaces?.[key.startsWith('ozon')?'ozon':'wb']?.price){
 const market=key.startsWith('ozon')?'ozon':'wb';
 const payout=marketplacePayout(p,key,price),rate=p.tax;
 if(!Number.isFinite(rate)||rate<0||rate>=100||!Number.isFinite(payout)||r.invalid.length||price<0)return null;
 const logistics=p.marketplaceLogistics?.[market]??{};
 const uplift=2*(100-logistics.buyout);
 const delivery=market==='ozon'?logistics.fbo:logistics.delivery;
 const surcharge=key==='wbFbs'?(Number.isFinite(logistics.buyout)||Number.isFinite(logistics.deliveryOverride)?0:null):
  Number.isFinite(logistics.buyout)&&(uplift===0||Number.isFinite(delivery))
   ? uplift===0?0:delivery*uplift/100 : null;
 const tax=rate===0?0:price*rate/100;
 const cost=marketplaceUnitCost(p,r,key);
 return {amount:payout-tax-cost-(surcharge??0),cost,tax,surcharge,partial:!!r.missing.length||surcharge===null};
}
function calculatePriceProfit(product,inputs){
 const calculation=calculate(product);
 const costPartial=calculation.missing.length>0;
 return inputs.map(({scheme,price})=>{
  const cost=marketplaceUnitCost(product,calculation,scheme);
  // A default delivery fee alone is not a product cost.
  const baseCost=scheme==='ozonFbs'?calculation.costWithoutOuterBox:calculation.cost;
  if(calculation.invalid.length||!Number.isFinite(cost)||costPartial&&baseCost===0)return {};
  const profit=price===null?null:marketplaceProfitAmount(product,calculation,scheme,price);
  return {cost,costPartial,amount:profit?.amount,partial:profit?.partial};
 });
}
function pricePlan(p,r,key){
 const atZero=marketplaceProfitAmount(p,r,key,0);
 if(!atZero)return null;
 const {commission,delivery,acceptance}=marketplacePayoutTerms(p,key);
 const fixed=delivery+acceptance+atZero.cost+(atZero.surcharge??0);
 const limit=key.startsWith('ozon')?ozonSalePriceLimit:Infinity;
 const threshold=(target,drr=0)=>{
  if(atZero.amount>=target)return 0;
  const retained=1-(commission+p.tax+drr)/100;
  if(retained<=0)return null;
  // Payout is rounded to cents, so check the whole ruble candidates around the threshold.
  const first=Math.max(1,Math.ceil((target+fixed-0.005)/retained));
  const last=Math.ceil((target+fixed+0.005)/retained);
  if(!Number.isSafeInteger(first)||first>limit)return null;
  const reaches=price=>marketplaceProfitAmount(p,r,key,price).amount-price*drr/100+1e-9>=target;
  for(let price=first;price<=Math.min(last,limit,first+300);price++)if(reaches(price))return price;
  return Number.isSafeInteger(last)&&last<=limit&&reaches(last)?last:null;
 };
 return {key,atZero,limit,threshold};
}
function priceTargets(p,r,key){
 const plan=pricePlan(p,r,key);
 if(!plan)return null;
 const {atZero,limit,threshold}=plan;
 const workingProfit=atZero.cost*0.4;
 const suggestedProfit=atZero.cost*0.8;
 const minimumWorking=threshold(workingProfit);
 const suggested=threshold(suggestedProfit);
 const roiWithReserve=threshold(suggestedProfit,roiDrrPercent);
 const atLimit=Number.isFinite(limit)&&(minimumWorking===null||suggested===null||roiWithReserve===null)
  ? marketplaceProfitAmount(p,r,key,limit) : null;
 return {
  breakEven:threshold(0),
  minimumWorking,
  suggested,
  roiWithReserve,
  workingProfit,
  suggestedProfit,
  atLimit,
  partial:atZero.partial
 };
}
function marketplaceCardPriceContent(product,market){
 const snapshot=product.marketplaceCardPrices?.[market];
 if(!snapshot||snapshot.sku!==String(product.sku||'').trim())return '';
 const display=value=>Number.isFinite(value)&&value>0?rub(value):'Нет данных';
 const rows=market==='wb'?[
  ['Цена продавца до скидки',display(snapshot.base)],
  ['Цена продавца со скидкой',snapshot.differentSizePrices?'Зависит от размера':display(snapshot.sale)],
  ['Минимальная цена в автоакциях','API WB не передаёт']
 ]:[
  ['Предельная цена',display(snapshot.sale)],
  ['Ограничение для акций и стратегий',snapshot.minimum===0?'Не задано':display(snapshot.minimum)]
 ];
 return `<div class="fbs-card-prices"><p>Цены из карточки</p><ul>${rows.map(([label,value])=>
  `<li><span>${label}</span><b>${value}</b></li>`).join('')}</ul></div>`;
}
function priceTargetContent(p,r,{key,market,title}){
 const prices=priceTargets(p,r,key);
 const unavailable=market==='ozon'?'Недостижимо до 300 ₽':'Недостижимо при этих тарифах';
 const amount=number=>(prices.partial?'≈ ':'')+rub(number);
 const value=price=>price===null?unavailable:amount(price);
 const renderTarget=(kind,price,target,description)=>{
  const capped=price===null&&kind!=='roi-with-reserve'?prices.atLimit:null;
  const profit=capped?capped.amount:target;
  const profitPercent=capped&&capped.cost>0?capped.amount/capped.cost*100:null;
  const rate=profitPercent===null?'—':(prices.partial?'≈ ':'')+pct(profitPercent);
  const salePrice=capped?ozonSalePriceLimit:price;
  let referencePrice='';
  if(kind==='suggested'&&salePrice!==null){
   const label=market==='wb'?'Зачёркнутая цена':'Цена ×2';
   const reference=market==='wb'?salePrice/0.8:salePrice*2;
   referencePrice=`<small class="fbs-reference-price">${label}<b data-fbs-reference-price>${capped?rub(reference):amount(reference)}</b></small>`;
  }
  if(kind==='roi-with-reserve'&&salePrice!==null){
   referencePrice=`<small class="fbs-reference-price">Реклама · ${roiDrrPercent}% цены<b data-fbs-roi-with-reserve-ads>${amount(salePrice*roiDrrPercent/100)}</b></small>`;
  }
  return `<dd>
   <strong data-fbs-${kind}>${capped?rub(salePrice):value(price)}</strong>
   <small>${capped?'Прибыль при лимите · % от себестоимости':description}</small>
   <span class="fbs-target-profit">
    <span data-fbs-${kind}-profit>${amount(profit)}</span>
    ${capped?`<span data-fbs-${kind}-percent>${rate}</span>`:''}
   </span>
   ${referencePrice}
  </dd>`;
 };
 const missing=market==='wb'&&profitLogistics(p,market).buyout===0?'При нулевом выкупе продажи не прогнозируются.':
  `Заполните налог, комиссию, эквайринг и расходы ${title}.`;
 const content=!prices?`<small>${missing}</small>`:`<dl>
  <div class="fbs-break-even-price"><dt>Без убытка</dt><dd data-fbs-break-even>${value(prices.breakEven)}</dd></div>
  <div class="fbs-working-price">
   <dt>Минимальная рабочая цена</dt>
   ${renderTarget('working',prices.minimumWorking,prices.workingProfit,'Целевая прибыль · 40% от себестоимости')}
  </div>
  <div class="fbs-suggested-price">
   <dt>Предлагаемая цена</dt>
   ${renderTarget('suggested',prices.suggested,prices.suggestedProfit,'Целевая прибыль · 80% от себестоимости')}
  </div>
  <div class="fbs-roi-with-reserve-price">
   <dt>${roiDrrLabel}</dt>
   ${renderTarget('roi-with-reserve',prices.roiWithReserve,prices.suggestedProfit,'Целевая прибыль после вычета рекламы')}
  </div>
 </dl>`;
 return `<h4>${title} · цены от</h4>${content}${key==='ozonFbo'?'':marketplaceCardPriceContent(p,market)}`;
}
function priceTargetContainers(market){
 return priceSchemes.filter(s=>!market||s.market===market)
  .map(s=>`<div class="fbs-price-targets" data-fbs-prices="${s.id}"></div>`).join('');
}
function renderPriceTargets(p,r){
 for(const scheme of priceSchemes){
  const content=priceTargetContent(p,r,scheme);
  for(const host of document.querySelectorAll(`[data-fbs-prices="${scheme.id}"]`))host.innerHTML=content;
 }
}
const fbsDrrStorage='workshop-fbs-drr-v1';
const fbsDrr={rate:15,profitPercent:40};
try{
 const saved=JSON.parse(localStorage.getItem(fbsDrrStorage));
 if(Number.isInteger(saved?.rate)&&saved.rate>=10&&saved.rate<=30)fbsDrr.rate=saved.rate;
 if(Number.isFinite(saved?.profitPercent)&&saved.profitPercent>=0)fbsDrr.profitPercent=saved.profitPercent;
}catch{}

function renderFbsDrrPrices(p,r){
 const host=$('[data-fbs-drr-results]');
 if(!host)return;
 const {rate,profitPercent}=fbsDrr;
 if(profitPercent===null){
  host.innerHTML='<p>Укажите целевую прибыль от себестоимости, от 0%.</p>';
  return;
 }
 host.innerHTML=priceSchemes.map(({id,key,market,title})=>{
  const plan=pricePlan(p,r,key);
  let plannedPrice=null;
  let content=`<p>Заполните себестоимость, налог, комиссию, эквайринг и расходы ${title}.</p>`;
  if(plan){
   const {atZero,limit,threshold}=plan;
   const target=atZero.cost*profitPercent/100;
   const minimum=threshold(target,rate);
   const capped=minimum===null&&Number.isFinite(limit);
   const price=capped?limit:minimum;
   const amount=value=>(atZero.partial?'≈ ':'')+rub(value);
   if(price===null){
    content='<p>Цель недостижима при этих тарифах и ДРР.</p>';
   }else{
    plannedPrice=price;
    const ads=price*rate/100;
    const profit=marketplaceProfitAmount(p,r,key,price).amount-ads;
    content=`<dl>
     <div><dt>${capped?'Цена при лимите':'Цена продажи от'}</dt><dd data-drr-price>${capped?rub(price):amount(price)}</dd></div>
     <div><dt>Расход на рекламу</dt><dd data-drr-ads>${rub(ads)}</dd></div>
     <div><dt>Чистая прибыль</dt><dd data-drr-profit>${amount(profit)}</dd></div>
     <div><dt>Цель по прибыли</dt><dd data-drr-target>${amount(target)}</dd></div>
    </dl>${capped?`<p>Цель недостижима при лимите ${rub(limit)}.</p>`:''}`;
   }
  }
  return `<div class="fbs-drr-market" data-drr-market="${id}"><h5>${title}</h5>${content}
   <div class="price-cell-buttons fbs-drr-actions"><button type="button" aria-haspopup="dialog"
    data-drr-edit-market="${market}" data-drr-planned-price="${plannedPrice??''}" ${p.sku?.trim()?'':'disabled'}>Изменить цену ${market==='wb'?'WB':'Ozon'}</button></div>
  </div>`;
 }).join('');
}

function editFbsDrrPrice(trigger,source){
 const database=db,sku=source.sku?.trim(),market=trigger.dataset.drrEditMarket;
 if(!sku||fullBackupBusy||recoveryRaw)return;
 const credentials=getMarketplaceCredentials();
 const request=(operation,body)=>marketRequest(market,operation,credentials,body);
 const getSavedRow=()=>database.priceSnapshots?.find(snapshot=>snapshot.market===market)?.rows.find(row=>row.sku===sku);
 const isCurrent=()=>{
  if(db!==database||product()!==source||source.sku?.trim()!==sku||fullBackupBusy||recoveryRaw)return false;
  const current=getMarketplaceCredentials();
  return market==='wb'?current.wbToken===credentials.wbToken:
   current.ozonClient===credentials.ozonClient&&current.ozonKey===credentials.ozonKey;
 };
 return openMarketplacePriceDialog({
  trigger,market,sku,plannedPrice:Number(trigger.dataset.drrPlannedPrice),request,isCurrent,getSavedRow,
  readPrice:async()=>{
   if(market==='wb')return normalizePrice(market,{...await readWbCardPriceItem(database,sku,request),vendorCode:sku,title:source.name});
   const price=await readOzonPrice(request,sku);
   return normalizePrice(market,{offer_id:sku,product_id:getSavedRow()?.id,name:source.name,price});
  },
  save:row=>isCurrent()&&saveMarketplacePriceRow(database,row,save),
  formatError:error=>redact(error.message,credentials)
 });
}

function bindFbsDrrControls(){
 const slider=$('#fbs-drr-rate'),profit=$('#fbs-drr-profit'),readout=$('#fbs-drr-rate-value');
 $('[data-fbs-drr-results]').onclick=event=>{
  const trigger=event.target.closest('[data-drr-edit-market]');
  if(trigger)editFbsDrrPrice(trigger,product());
 };
 const recalculate=()=>{
  const p=product();
  renderFbsDrrPrices(p,calculate(p));
 };
 slider.oninput=()=>{
  fbsDrr.rate=slider.valueAsNumber;
  readout.textContent=fbsDrr.rate+'%';
  recalculate();
 };
 profit.oninput=()=>{
  const value=profit.valueAsNumber;
  fbsDrr.profitPercent=Number.isFinite(value)&&value>=0?value:null;
  recalculate();
 };
 slider.onchange=profit.onchange=()=>{
  try{localStorage.setItem(fbsDrrStorage,JSON.stringify(fbsDrr));}catch{}
 };
}
function mountFbsPriceReportButton(){
 const button=document.createElement('button');
 button.type='button';
 button.id='show-fbs-price-report';
 button.textContent='Цены всех товаров';
 button.setAttribute('aria-haspopup','dialog');
 $('#workspace-forward').after(button);
 button.onclick=()=>{
  const database=db;
  openFbsPriceReport({
   trigger:button,
   products:database.products,
   renderPrices:row=>{
    const result=calculate(row);
    return priceSchemes.map(s=>`<div class="fbs-price-targets" data-report-market="${s.id}">${priceTargetContent(row,result,s)}</div>`).join('');
   },
   getPhoto:async row=>{
    const saved=await ensureProductImage(database,row,{download:false}).catch(()=>null);
    return saved?.blob??productImageSources(database,row);
   }
  });
 };
}
function orderProfitLookup(){
 const bySku=new Map(),costs=new Map();
 for(const product of db.products){
  const sku=product.sku?.trim();
  if(sku)bySku.set(sku,bySku.has(sku)?null:product);
 }
 const schemes={'wb-fbs':'wbFbs','wb-fbw':'wbFbw','ozon-fbs':'ozonFbs','ozon-fbo':'ozonFbo'};
 return (row,returned)=>{
  const product=bySku.get(row.sku?.trim()),key=schemes[row.source];
  if(!product||!key)return null;
  if(returned){
   const market=key.startsWith('ozon')?'ozon':'wb';
   const logistics=product.marketplaceLogistics?.[market]??{};
   const outward=market==='wb'?logistics.delivery:key==='ozonFbo'?logistics.fbo:logistics.fbs;
   const back=market==='wb'?logistics.delivery:logistics.fbo;
   return {profit:Number.isFinite(outward)&&Number.isFinite(back)?-(outward+back):null,cost:0};
  }
  if(!costs.has(product))costs.set(product,calculate(product));
  const calculation=costs.get(product);
  const price=row.source.startsWith('wb-')?row.sellerPrice:row.price;
  const result=Number.isFinite(price)&&row.currency==='RUB'?marketplaceProfitAmount(product,calculation,key,price):null;
  const cost=marketplaceUnitCost(product,calculation,key);
  const details=Object.fromEntries(calculation.detailRows.map(([,value,field])=>[field,value]));
  return {profit:result&&!result.partial?result.amount:null,cost:calculation.missing.length||calculation.invalid.length?null:cost,
   materials:details.grams,printing:details.printerPrice,electricity:details.watts,labor:details.labor,
   packaging:calculation.packaging-(key==='ozonFbs'?calculation.outerPackagingCost:0)};
 };
}
function profitSummary(p,r){
 if(!['wbFbs','ozonFbo','ozonFbs'].some(key=>Number.isFinite(marketplacePayout(p,key))))return '';
 r??=calculate(p);
 return profitMarkets.map(([market,fbs,warehouse,scheme])=>{
  const entries=market==='Ozon'?[[warehouse,scheme],[fbs,'FBS']]:[[fbs,'']];
  const amounts=entries.map(([key,label])=>{
   const result=marketplaceProfitAmount(p,r,key);
   return result?`<span class="profit-summary-value">${market==='Ozon'?'<small>'+label+'</small>':''}<strong>${result.partial?'≈ ':''}${rub(result.amount)}</strong></span>`:'';
  }).filter(Boolean);
  return amounts.length?`<span class="profit-summary-market" data-profit-market="${market==='Ozon'?'ozon':'wb'}"><b>${market==='Ozon'?'Ozon':'WB'}</b> ${amounts.join(' ')}</span>`:'';
 }).join('');
}
function renderMarketplaceProfit(p,r){
 const fbsCost=$('#results .ozon-fbs-cost');
 fbsCost.querySelector('strong').textContent=r.invalid.length?'—':rub(marketplaceUnitCost(p,r,'ozonFbs'));
 fbsCost.querySelector('span').textContent='До СЦ · '+rub(ozonPlanFee(p,'fbsToSortingCenter'));
 const fboCost=$('#results .ozon-fbo-cost');
 fboCost.querySelector('strong').textContent=r.invalid.length?'—':rub(marketplaceUnitCost(p,r,'ozonFbo'));
 fboCost.querySelector('span').textContent='Завоз · '+rub(ozonPlanFee(p,'fboInbound'));
 const summary=$('.image-profit-summary [data-product-profit-summary]');
 if(summary)summary.innerHTML=profitSummary(p,r);
 const rate=p.tax;
 renderFbsDrrPrices(p,r);
 renderPriceTargets(p,r);
 for(const [,fbs,warehouse] of profitMarkets){
  const market=fbs==='ozonFbs'?'ozon':'wb';
  const price=p.marketplaces[market].price;
  const settings=profitLogistics(p,market);
  const {acquiring,buyout,fbs:fbsCost,fbo:fboCost}=settings;
  const logisticsOutput=$(`[data-logistics-result="${market}"]`);
  if(logisticsOutput&&market==='wb'){
   const applied=wbFbsAppliedLogistics(settings);
   for(const [key,value] of [['commissionOverride',applied.commission],['deliveryOverride',applied.delivery]]){
    const input=$(`[data-market="wb"][data-profit-logistics="${key}"]`);
    if(input!==document.activeElement)input.value=value??'';
    const spread=input.closest('.cost-spread-field')?.querySelector('.spread-marketplace-field');
    if(spread&&!fullBackupBusy)spread.disabled=settings[key]==null;
   }
   const details=[];
   if(buyout===0)details.push('При нулевом выкупе продажи не прогнозируются');
   else if(!Number.isFinite(buyout)&&settings.deliveryOverride==null)details.push('Укажите процент выкупа для расчёта доставки на продажу');
   if(!Number.isFinite(applied.delivery)&&buyout!==0)details.push('Рассчитайте доставку или введите её на продажу');
   if(Number.isFinite(applied.commission)&&Number.isFinite(price))details.push(`Комиссия ${rub(price*applied.commission/100)}`);
   if(Number.isFinite(acquiring)&&Number.isFinite(price))details.push(`Эквайринг ${rub(price*acquiring/100)}`);
   if(settings.commissionOverride!=null||settings.deliveryOverride!=null)details.push('Очистите изменённое поле, чтобы вернуть автоматический расчёт');
   logisticsOutput.textContent=details.join(' · ');
  }

  if(logisticsOutput&&market==='ozon'){
   const uplift=Number.isFinite(buyout)?2*(100-buyout):null;
   const surcharge=uplift===0?0:uplift!==null&&Number.isFinite(fboCost)?fboCost*uplift/100:null;
   if(uplift===null)logisticsOutput.textContent='Укажите процент выкупа для расчёта доплаты';
   else if(surcharge===null)logisticsOutput.textContent='Укажите расходы FBO для расчёта возврата и повторной доставки';
   else{
    const totals=[['FBO',fboCost],['FBS',fbsCost]].filter(([,cost])=>Number.isFinite(cost))
     .map(([scheme,cost])=>`${scheme} ${rub(cost+surcharge)}`);
    logisticsOutput.textContent=[...totals,`Доплата за невыкуп ${rub(surcharge)} на изделие`].join(' · ');
   }
  }

  for(const key of [fbs,warehouse]){
   const output=$(`[data-profit-result="${key}"]`);
   if(!output)continue;
   delete output.dataset.profitTone;
   const payout=marketplacePayout(p,key);
   const payoutOutput=$(`[data-calculated-payout="${key}"]`);
   if(payoutOutput)payoutOutput.textContent=Number.isFinite(payout)?rub(payout):'—';
   if(!Number.isFinite(rate)||rate<0||rate>=100)output.textContent='Укажите ставку налога';
   else if(!Number.isFinite(payout))output.textContent=market==='ozon'?'Укажите цену, вознаграждение, эквайринг и расходы по схеме':
    buyout===0?'При нулевом выкупе продажи не прогнозируются.':'Укажите цену, комиссию, эквайринг и доставку';
   else if(r.invalid.length)output.textContent='Исправьте себестоимость';
   else{
    const result=marketplaceProfitAmount(p,r,key);
    const loss=result.amount<0;
    const label=loss?(result.partial?'Предварительный убыток':'Убыток'):(result.partial?'Предварительная прибыль':'Прибыль');
    output.dataset.profitTone=loss?'loss':result.amount>0?'gain':'neutral';
    output.innerHTML=`<span class="profit-result-label">${label}</span><strong>${rub(result.amount)}</strong>
     <small>Налог вычтен: ${rub(result.tax)}${result.surcharge===null?'<br>Без доплаты за невыкуп':''}</small>`;
   }
  }
 }
}
function renderResults(){
 const p=product(),r=calculate(p),partial=r.missing.length||r.invalid.length;
 const costLabel=cost=>r.invalid.length?'—':rub(cost);
 $('#results').innerHTML=`
  <div class="big-number"><small>Себестоимость изделия</small><strong>${costLabel(r.cost)}</strong><span>с учётом общего короба</span></div>
  <div class="ozon-unit-costs">
   <div class="big-number ozon-fbs-cost"><small>Ozon FBS</small><strong></strong><span></span><span>Без общей коробки и её этикеток</span></div>
   <div class="big-number ozon-fbo-cost"><small>Ozon FBO</small><strong></strong><span></span><span>Коробка с этикетками · ${costLabel(r.outerPackagingCost)}</span></div>
  </div>
  <div class="fbs-price-summary">${priceTargetContainers()}</div>
  <section class="fbs-drr-panel" aria-labelledby="fbs-drr-title">
   <h4 id="fbs-drr-title">Цена продажи с учётом ДРР</h4>
   <div class="fbs-drr-controls">
    <div><div class="fbs-drr-slider-label"><label for="fbs-drr-rate">ДРР от цены продажи</label><output id="fbs-drr-rate-value" for="fbs-drr-rate">${fbsDrr.rate}%</output></div>
     <input id="fbs-drr-rate" type="range" min="10" max="30" step="1" value="${fbsDrr.rate}">
     <div class="fbs-drr-range"><span>10%</span><span>30%</span></div>
    </div>
    <label for="fbs-drr-profit">Целевая чистая прибыль от себестоимости, % <input id="fbs-drr-profit" type="number" min="0" step="any" data-no-stepper value="${fbsDrr.profitPercent??''}"></label>
   </div>
   <div class="fbs-drr-results" data-fbs-drr-results></div>
  </section>
  <div class="result-warning ${partial?'':'complete'}">${r.invalid.length?'Исправьте некорректные значения':partial?`Частичный расчёт · не заполнено ${r.missing.length} полей`:'Все статьи себестоимости заполнены'}</div><div class="cost-list">${r.rows.map(([label,value])=>`<div><span>${label}</span><b>${rub(value)}</b></div>`).join('')}</div><details><summary>Незаполненные и ошибочные поля себестоимости</summary><ul>${[...r.invalid,...r.missing].map(k=>`<li>${esc(fields.find(f=>f[0]===k)?.[1]||k)}</li>`).join('')||'<li>Нет</li>'}</ul></details>`;

 bindFbsDrrControls();
 renderMarketplaceProfit(p,r);
 renderFullCalculation(p,r);

}
function renderFullCalculation(p,r){
 const partial=r.missing.length||r.invalid.length;
 $('#full-calculation').innerHTML=`<h2>Полный расчёт себестоимости и прибыли</h2><p>На одно изделие. ${partial?'Расчёт частичный: незаполненные затраты исключены.':'Все статьи себестоимости заполнены.'}</p><div class="table-scroll"><table class="calculation-table"><thead><tr><th>Статья</th><th>₽ на изделие</th></tr></thead><tbody>${groupedCalculation(p,r)}</tbody><tfoot><tr><th>Себестоимость изделия</th><td>${r.invalid.length?'—':rub(r.cost)}</td></tr></tfoot></table></div><h3>Прибыль по маркетплейсам</h3><div class="table-scroll" data-marketplace-profit-table></div><p class="tax-help">Прибыль = сумма к переводу за товар − налог − себестоимость − доплата за невыкуп. При незаполненных затратах прибыль предварительная.</p>`;
 renderMarketplaceProfitTable(p,r);
}
function renderMarketplaceProfitTable(p,r){
 const schemes=[['WB','wb','wbFbs'],['Ozon FBO','ozon','ozonFbo'],['Ozon FBS','ozon','ozonFbs']];
 const figures=schemes.map(([,market,key])=>{
  const price=p.marketplaces[market].price;
  const payout=marketplacePayout(p,key);
  const result=marketplaceProfitAmount(p,r,key);
  const profit=result?.amount??null;
  return {price,payout,tax:result?.tax??null,cost:r.invalid.length?null:marketplaceUnitCost(p,r,key),
   surcharge:result?.surcharge??null,profit,margin:profit!==null&&price>0?profit/price*100:null};
 });
 const rows=[['Цена продажи','price'],['К переводу за товар','payout'],['Налог','tax'],['Себестоимость','cost'],['Доплата за невыкуп','surcharge'],['Прибыль / шт.','profit'],['Маржа','margin']];
 $('[data-marketplace-profit-table]').innerHTML=`<table class="calculation-table"><thead><tr><th>Показатель</th>${schemes.map(([name])=>`<th>${name}</th>`).join('')}</tr></thead><tbody>${rows.map(([title,field])=>`<tr><th>${title}</th>${figures.map(values=>`<td>${field==='margin'?pct(values[field]):rub(values[field])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function renderCustom(){const p=product();$('#custom').innerHTML=p.custom.map(c=>`<div class="custom-row"><input data-cname="${esc(c.id)}" aria-label="Название расхода" value="${esc(c.name)}"><select data-cmode="${esc(c.id)}" aria-label="Способ расчёта"><option value="unit" ${c.mode==='unit'?'selected':''}>₽ на изделие</option>${c.mode==='percent'?'<option value="percent" selected>Старый процент · не учитывается</option>':''}</select><input data-camount="${esc(c.id)}" aria-label="Величина расхода" type="number" min="0" step="any" value="${c.amount??''}" placeholder="Не задано"><button data-cdelete="${esc(c.id)}" aria-label="Удалить расход">×</button></div>`).join('')||'<p class="empty">Пока нет дополнительных статей.</p>';
 for(const attr of ['cname','cmode','camount'])$('#custom').querySelectorAll(`[data-${attr}]`).forEach(e=>e.onchange=()=>{const c=p.custom.find(x=>x.id===e.dataset[attr]);c[{cname:'name',cmode:'mode',camount:'amount'}[attr]]=attr==='camount'?(e.value===''?null:Number(e.value)):e.value;save();renderResults();});$('#custom').querySelectorAll('[data-cdelete]').forEach(e=>e.onclick=()=>{p.custom=p.custom.filter(c=>c.id!==e.dataset.cdelete);save();renderCustom();renderResults();});}
function renderHistory(){const p=product();const clear=$('#clear-history');clear.disabled=!p.history.length;clear.onclick=safe(async()=>{if(!p.history.length||!await confirm('Очистить все сохранённые расчёты текущего товара «'+(p.sku||p.name)+'»? Текущие поля и файлы товара сохранятся.'))return;await backup();const previous=p.history;p.history=[];var saveResult=save();if(saveResult===false||(saveResult?.then&&await saveResult===false)){p.history=previous;return;}renderHistory();toast('История расчётов очищена. Восстановление: Бэкап → Восстановить резервную базу.');});$('#history').innerHTML=p.history.slice().reverse().map((h,i)=>`<div class="history-row"><span>${esc(h.date)}<small>${esc(h.platform)}</small></span><span>Цена ${rub(h.price)}</span><span>Прибыль ${rub(h.profit)} ${h.partial?'· частично':''}</span><button data-history="${p.history.length-1-i}">Открыть снимок JSON</button></div>`).join('')||'<p class="empty">Сохраните расчёт, чтобы сравнить его после изменения цен и тарифов.</p>';$('#history').querySelectorAll('[data-history]').forEach(e=>e.onclick=()=>download(p.history[+e.dataset.history],'calculation.json'));}
let fileHandle=null,fileOriginal=null,fileBusy=false,sharedBackupMode='costs',jsonBackupMode='costs';
async function fileAction(kind,selectedHandle){
 if(fileBusy||fullBackupBusy)return;
 fileBusy=true;
 let progress,writer,result;
 if(kind!=='pick'){fullBackupBusy=true;lockBackupUI();progress=showArchiveProgress(kind==='read'?'Загрузка JSON':'Сохранение JSON',{restore:kind==='read'});progress.update({stage:'Читаем выбранный файл'});}
 try{
  if(!window.showOpenFilePicker)throw Error('Прямая работа с файлом доступна в Chrome и Edge. Вы можете скачать копию или загрузить её с компьютера.');
  if(kind==='pick'){
   const [handle]=selectedHandle?[selectedHandle]:await window.showOpenFilePicker({types:[{description:'Копия расчётов JSON',accept:{'application/json':['.json']}}],multiple:false});
   const raw=await(await handle.getFile()).text();
   validateDB(JSON.parse(raw));
   fileHandle=handle;
   fileOriginal=raw;
   $('#file-status').textContent=fileHandle.name+' · файл выбран';
  }else{
   if(!fileHandle)throw Error('Сначала выберите файл');
   const file=await waitForBackupTask(fileHandle.getFile(),progress.signal);
   const text=await waitForBackupTask(file.text(),progress.signal);
   progress.suspend();
   if(kind==='read'){
    const incoming=validateDB(JSON.parse(text));
    if(!await confirm(backupModes[backupMode(incoming)]+': загрузить данные из «'+fileHandle.name+'»? Текущая база будет сохранена как резервная.'))return;
    progress.resume();
    await progress.beginCommit();
    await changeDB(incoming);
    fileOriginal=text;
    toast('Данные из файла загружены');
   }else{
    const mode=sharedBackupMode;
    if(fileOriginal===null||text!==fileOriginal)throw Error('Файл изменился с момента выбора. Выберите его заново и загрузите изменения перед записью.');
    if(!await confirm('Записать «'+backupModes[mode]+'» в файл «'+fileHandle.name+'»? Содержимое файла будет заменено.'))return;
    progress.resume();
    progress.update({stage:'Сохраняем выбранный файл'});
    await backupCheckpoint(progress.signal);
    const snapshot=createBackupSnapshot(db,mode);
    download(snapshot,'workshop-'+mode+'-'+new Date().toISOString().slice(0,10)+'.json');
    const data=JSON.stringify(snapshot,null,2);
    writer=await fileHandle.createWritable();
    await waitForBackupTask(writer.write(data),progress.signal);
    progress.signal.throwIfAborted();
    await writer.close();
    writer=null;
    fileOriginal=data;
    $('#file-status').textContent=fileHandle.name+' · сохранён '+new Date().toLocaleTimeString('ru-RU');
    result=['saved',fileHandle.name];
   }
  }
 }catch(error){if(kind==='write')result=progress.signal.aborted||error.name==='AbortError'?['stopped','Запись отменена.']:['error',error.message];else if(progress?.signal.aborted)toast(kind==='read'?'Загрузка остановлена. База не изменена.':'Сохранение остановлено.');else if(error.name!=='AbortError')toast(error.message);}
 finally{if(writer)await writer.abort().catch(()=>{});progress?.close();fileBusy=false;if(kind!=='pick'){fullBackupBusy=false;render();}updateBackupModeLabels();if(result)localResult('Запись JSON',...result);}
}

let connectedDriveAccount="";
let token=null,googleTokenExpires=0,googlePending=null,googleScript=null,driveId=modeFileId(),googleStatus=config.googleAccount?'Запомнен аккаунт '+config.googleAccount+'. Подключится при обмене.':'Не подключено',googleError=null;
function loadGoogleIdentity(){if(window.google?.accounts?.oauth2)return Promise.resolve();return googleScript??=(new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';const timeout=setTimeout(()=>script.onerror(),30000);script.onload=()=>{clearTimeout(timeout);resolve();};script.onerror=()=>{clearTimeout(timeout);script.remove();googleScript=null;reject(Error('Не удалось загрузить вход Google'));};document.head.append(script);}));}
function ensureGoogle(){return token&&Date.now()<googleTokenExpires?Promise.resolve(token):connectGoogle(false);}
function modeFileId(mode=selectedBackupMode()){
 return (mode==='full'?config.driveFileId:config.driveModeFiles?.[mode])||null;
}
function rememberDriveFile(id,mode){
 if(mode==='full')config.driveFileId=id;
 else config.driveModeFiles={...config.driveModeFiles,[mode]:id};
 driveId=modeFileId();localStorage.setItem(CONFIG,JSON.stringify(config));
}
async function api(path,options={}){if(!token)throw Error('Сначала войдите через Google');const res=await fetch('https://www.googleapis.com/drive/v3/'+path,{...options,headers:{Authorization:'Bearer '+token,...options.headers}});if(!res.ok)throw Error(res.status===401?'Вход истёк. Войдите снова.':'Ошибка Google Drive: '+res.status);return res.json();}
let cloudStatus='';
async function runDriveBackup(action,{restore=false,destination='Google Drive'}={}){
 if(fullBackupBusy)return;
 if(recoveryRaw&&!restore)throw Error('Сначала восстановите исправную базу');
 cloudStatus='';googleError=null;const help=$('#google-error-help');if(help)help.innerHTML='';
 fullBackupBusy=true;lockBackupUI();
 const progress=showArchiveProgress(restore?'Загрузка из Google Drive':'Выгрузка в '+destination,{restore});
 try{await action(progress);}catch(error){
  if(progress.signal.aborted){
   googleError=null;
   googleStatus=restore?'Загрузка остановлена. База не изменена.':'Выгрузка остановлена. Если передача уже завершалась, проверьте файл в выбранных облаках.';
   if(!restore)cloudStatus=googleStatus;
   toast(googleStatus);
  }else if(!restore&&destination!=='Google Drive'){cloudStatus=error.message;throw error;}
  else{googleError=error;googleStatus='Обмен с Google Drive не завершён. Подробности ниже.';throw error;}
 }finally{progress.close();fullBackupBusy=false;render();}
}
function driveProgress(message){googleStatus=message;const status=$('#google-status');if(status)status.textContent=message;document.querySelectorAll('[data-drive-action-status]').forEach(node=>node.textContent=message);}
async function readDriveArchive(mode,progress){
 const {signal}=progress;
 progress.update({stage:'Подключаем Google Drive'});
 const accessToken=await waitForBackupTask(ensureGoogle(),signal);
 progress.update({stage:'Ищем копию в Google Drive'});
 const {file,missing}=await planDriveBackup(accessToken,{fileId:modeFileId(mode),mode,signal});
 if(!file&&missing)throw Error('Старая ссылка недоступна. Среди файлов, доступных «Мастерской», другой копии этого режима не найдено. Проверьте аккаунт и корзину Google Drive или выгрузите новый ZIP.');
 if(!file)throw Error('Для выбранного режима копии в Google Drive пока нет. На компьютере с данными нажмите «Выгрузить ZIP в Google Drive».');
 const blob=await downloadDriveBackup(file,accessToken,{signal,onProgress:(done,total)=>progress.update({stage:'Скачиваем архив с базой и файлами',done,total,unit:'bytes'})});
 return {blob,file};
}
async function verifyDrive(){
 if(fullBackupBusy)return;
 const mode=selectedBackupMode();
 const item={name:'Google Drive',state:'stopped',detail:'Проверка не завершена. Данные не изменены.'};
 const report={mode:backupModes[mode],items:[item],verification:true};
 fullBackupBusy=true;lockBackupUI();
 const progress=showArchiveProgress('Проверка копии Google Drive',{restore:true});
 try{
  const {blob,file}=await readDriveArchive(mode,progress);
  const parsed=await parseFullBackup(blob,{onProgress:progress.update,signal:progress.signal});
  progress.signal.throwIfAborted();
  const actual=backupMode(parsed.database);
  if(actual!==mode)throw Error('Внутри архива другой режим «'+backupModes[actual]+'». Ожидался режим «'+backupModes[mode]+'».');
  const date=new Date(file.modifiedTime);
  const when=Number.isFinite(date.getTime())?' Копия от '+date.toLocaleString('ru-RU')+'.':'';
  report.archive={count:parsed.database.products.length,zip:{size:blob.size}};
  if(file.id!==modeFileId(mode))rememberDriveFile(file.id,mode);
  item.state='verified';
  item.detail='База, описание архива и контрольные суммы всех файлов проверены. Вложений — '+parsed.files.length+'.'+when+' Рабочая база не изменена.';
 }catch(error){
  if(!progress.signal.aborted){item.state='error';item.detail=error.message||'Не удалось проверить архив.';}
 }finally{
  progress.close();fullBackupBusy=false;render();showBackupResult(report);
 }
}
async function quickTransfer(receive){
 if(fullBackupBusy)return;
 if(recoveryRaw)throw Error('Сначала восстановите исправную базу.');
 const ids=new Set();
 if(!receive){
  const choices=db.products.filter(p=>p.sku?.trim()).map(current=>({current,models:[]}));
  if(!choices.length)throw Error('Сначала укажите артикул товара в себестоимости.');
  const content=modelUpdatePicker(choices,ids,true);
  content.classList.add('quick-picker');
  const decision=confirmAction('У товаров с артикулом перенесём расчёт, этикетку, фото для списка, основную модель и модели пластин, если они есть.',{title:'Что отправить в Google Drive?',accept:'Отправить',content});
  const accept=content.closest('dialog')?.querySelector('.confirm-accept');
  if(accept)accept.disabled=true;
  if(!await decision||!ids.size)return;
 }
 let result;
 await runDriveBackup(async progress=>{
  const {signal,update:onProgress}=progress;
  const transfer={signal,onProgress:(done,total)=>onProgress({stage:receive?'Скачиваем передачу':'Отправляем в Google Drive',done,total,unit:'bytes'})};
  onProgress({stage:'Подключаем Google Drive'});
  const access=await waitForBackupTask(ensureGoogle(),signal);
  await waitForBackupTask(modelMigration,signal);
  await waitForBackupTask(databaseStorage.flush(),signal);
  if(!receive){
   const {zip,count,models}=await makeTransfer(db,ids,{listFiles,signal,onProgress});
   onProgress({stage:'Отправляем в Google Drive'});
   await uploadQuickTransfer(zip,access,transfer);
   result='Отправлено в Google Drive · товаров '+count+' · моделей '+models;
   return;
  }
  onProgress({stage:'Получаем последний ZIP'});
  const zip=await downloadQuickTransfer(access,transfer);
  const {parsed,modelUpdates,added,updated}=await readTransfer(zip,db,{signal,onProgress});
  if(db.lastQuickTransfer?.id===parsed.quickTransfer&&db.lastQuickTransfer.revision===db.revision){
   result='Эта передача уже загружена. Изменений нет.';
   return;
  }
  await progress.beginCommit();
  db=await commitFullRestore(parsed,{modelUpdates,onProgress,localDatabase:db,savePrevious:backup,writeFiles:putFiles,
   commitDatabase:async database=>{
    database.revision=(database.revision||0)+1;
    database.lastQuickTransfer={id:parsed.quickTransfer,revision:database.revision};
    database.updatedAt=new Date().toISOString();
    await databaseStorage.saveRaw(JSON.stringify(database));
   }});
  result='Перенос завершён · добавлено '+added+' · обновлено '+updated+' · моделей '+parsed.files.filter(f=>f.category==='model').length;
 },{restore:receive});
 if(result)toast(result);
}
async function driveLoad(){const mode=selectedBackupMode();return runDriveBackup(async progress=>{
 const {blob,file}=await readDriveArchive(mode,progress);
 const restored=await restoreFullArchive(blob,{cloud:true,progress});
 if(restored){rememberDriveFile(file.id,mode);driveProgress('Загрузка из Google Drive завершена');}
 else driveProgress('Загрузка отменена. Текущая база сохранена.');
 },{restore:true});}
function cloudTargets(){
 const google=validGoogleClientId($('#client-id').value);
 const mode=selectedBackupMode();
 const disk=mode==='full'||mode===newSkuBackupMode?currentDisk():'';
 return {google,disk,name:google&&disk?'Google Drive и Яндекс Диск':disk?'Яндекс Диск':'Google Drive'};
}
async function driveCreate({googleOnly=false}={}){
 const mode=selectedBackupMode(),targets=cloudTargets();
 const google=targets.google,disk=googleOnly?'':targets.disk,name=googleOnly?'Google Drive':targets.name;
 if(fullBackupBusy||!google&&!disk)return;
 const items=[google&&'Google Drive',disk&&'Яндекс Диск'].filter(Boolean).map(name=>({name,state:'unknown'}));
 let archive,cancelled=false,stopped=false;
 const interrupted=event=>{
  if(!event.persisted&&!cancelled)rememberCloudResult({mode:backupModes[mode],items,archive});
 };
 window.addEventListener('pagehide',interrupted);
 try{
 await runDriveBackup(async progress=>{
  progress.signal.addEventListener('abort',()=>{stopped=true;},{once:true});
  const {signal}=progress;
  // Check the binding before spending time reading models, verifying ZIP or uploading elsewhere.
  let accessToken,preflight,fileId,driveError;
  if(google){
   progress.update({stage:'Проверяем Google Drive до создания ZIP'});
   try{
    accessToken=await waitForBackupTask(ensureGoogle(),signal);
    fileId=modeFileId(mode);
    preflight=await planDriveBackup(accessToken,{fileId,mode,signal,writing:true});
   }catch(error){
    signal.throwIfAborted();
    if(!disk)throw error;
    driveError=error;
   }
   if(preflight?.missing){
    const account=connectedDriveAccount?' Аккаунт Google — '+connectedDriveAccount+'.':' Не удалось подтвердить адрес аккаунта Google. Проверьте, что выбрали нужный аккаунт.';
    const found=preflight.file;
    const message='Старая ссылка на «'+backupModes[mode]+'» недоступна.'+account+
     (found?' В этом аккаунте найдена другая копия этого режима «'+found.name+'». Обновить её после проверки?':
      ' Среди доступных «Мастерской» файлов другой копии этого режима нет. Создать новый файл в Google Drive? Старую копию и корзину не трогаем.');
    progress.suspend();
    const accepted=await confirmAction(message,{title:'Google Drive · '+backupModes[mode],accept:found?'Обновить найденную копию':'Создать новый файл'});
    if(!accepted){cancelled=true;driveProgress('Выгрузка отменена до создания ZIP. Файлы в облаках не изменены.');return;}
    progress.resume();
   }
  }
  const preparing=driveError?data=>progress.update({...data,stage:'Google Drive недоступен. Только Яндекс Диск · '+data.stage}):progress.update;
  let snapshot;
  archive=await prepareBackupArchive(mode,{signal,onSnapshot:data=>{snapshot=data;},onProgress:preparing});
  if(!archive){cancelled=true;driveProgress('Выгрузка отменена');return;}
  signal.throwIfAborted();
  if(mode===newSkuBackupMode&&!snapshot)throw Error('Не удалось проверить состав архива с моделями.');
  const rotation=await rotationInfo(archive.zip,snapshot,{signal,onProgress:preparing,modelCount:archive.modelCount});
  snapshot=null;
  const summary=' · '+backupModes[mode]+' · Товаров в архиве — '+archive.count+'.'+(archive.unavailablePhotos?' Без сохранённого фото: '+archive.unavailablePhotos+'.':'');
  const tasks=[],states=new Map();
  function track(label,upload){
   states.set(label,'отправка');
   const refresh=()=>progress.update({stage:Array.from(states,([k,v])=>k+' — '+v).join(' · ')});
   refresh();
   tasks.push((async()=>{
    try{
     const detail=await upload();
     const note='Размер и SHA-256 архива проверены. Моделей — '+archive.modelCount+'.';
     Object.assign(items.find(i=>i.name===label),{state:'saved',detail:[note,detail,archive.warning].filter(Boolean).join(' ')});
     states.set(label,'сохранено');
    }catch(error){
     if(!signal.aborted)Object.assign(items.find(i=>i.name===label),{state:'error',detail:error.message});
     states.set(label,'ошибка');
     throw error;
    }finally{if(!signal.aborted)refresh();}
   })());
  }
  if(google)track('Google Drive',async()=>{
   if(driveError)throw driveError;
   signal.throwIfAborted();
   const file=await uploadDriveBackup(archive.zip,accessToken,{signal,fileId,mode,rotation,preflight,onProgress:(done,total)=>progress.update({stage:disk?'Выгружаем ZIP в Google Drive · Яндекс Диск — '+states.get('Яндекс Диск'):'Выгружаем ZIP в Google Drive',done,total,unit:'bytes'})});
   try{rememberDriveFile(file.id,mode);}catch{return 'Файл сохранён. Не удалось запомнить ссылку на устройстве.';}
   return file.cleanup;
  });
  if(disk)track('Яндекс Диск',()=>uploadDiskBackup(archive.zip,disk,{mode,signal,rotation}));
  const results=await Promise.allSettled(tasks);
  signal.throwIfAborted();
  if(google){
   if(results[0].status==='fulfilled')driveProgress('Копия сохранена в Google Drive'+summary);
   else if(!disk)throw results[0].reason;
   else{googleError=results[0].reason;driveProgress('Не удалось сохранить копию в Google Drive.');}
  }
  if(googleOnly&&!disk)cloudStatus='Google Drive — сохранено'+summary;
  if(disk){
   const labels=[...states.keys()];
   cloudStatus=results.map((r,i)=>labels[i]+' — '+(r.status==='fulfilled'?'сохранено':'ошибка. '+r.reason.message)).join(' · ');
   if(results.some(r=>r.status==='fulfilled'))cloudStatus+=summary;
  }
 },{destination:name});
 }catch(error){
  for(const item of items)if(item.state==='unknown')Object.assign(item,{state:'error',detail:error.message});
  throw error;
 }finally{
  if(stopped)for(const item of items)if(item.state==='unknown')item.detail=item.name==='Google Drive'?
   'Выгрузка остановлена. Проверьте текущий файл и датированную копию в корне «Моего диска».':
   'Выгрузка остановлена. Проверьте основной файл и историю Яндекс Диска. В корне могут остаться файл workshop-….tmp и резерв «до замены».';
  window.removeEventListener('pagehide',interrupted);
  if(!cancelled)showCloudResult({mode:backupModes[mode],items,archive});
 }
}

function updateCloudControls(){
 $('#drive-load-mode').textContent='Копия для режима «'+backupModes[selectedBackupMode()]+'». Чтобы открыть другую копию, выберите режим выше.';
 const {google,disk,name}=cloudTargets(),button=$('#drive-create');
 const only=$('#drive-only');
 only.hidden=!(google&&disk);
 only.disabled=only.hidden||fullBackupBusy||!!googlePending;
 button.disabled=(!google&&!disk)||fullBackupBusy||!!googlePending;
 button.textContent=google&&disk?'Выгрузить ZIP в оба облака':'Выгрузить ZIP в '+name;
 $('#cloud-title').textContent=google&&disk?name:'Копия в '+name;
 const rotating=selectedBackupMode()===newSkuBackupMode;
 $('#cloud-description').textContent=rotating?
  'На каждом подключённом диске до 7 разных копий. Последняя, по одной за 3 предыдущих дня, 2 прошлые недели и прошлый месяц по Москве. История пополняется при выгрузке. Одинаковые копии не дублируются.'+
  (disk?' На Яндекс Диске основная копия — «'+diskNameForMode(newSkuBackupMode)+'».':''):
  (google?'В Google Drive у каждого режима своя копия. Новая заменяет предыдущую только в этом режиме. ':'')+(disk?'На Яндекс Диске обновится «' +diskNameForMode(selectedBackupMode())+'».':'');
 const login=googleStatus==='Не подключено'?'Вход в Google при выгрузке.':googleStatus;
 const ready=[google&&login,disk&&'Токен Яндекс Диска указан.'].filter(Boolean).join(' ');
 $('#cloud-status').textContent=(disk&&cloudStatus)||ready||'Подключите облако для выгрузки.';
}
function updateDriveControls(){driveId=modeFileId();const input=$('#client-id');if(!input)return;const valid=validGoogleClientId(input.value);document.querySelectorAll('[data-drive-action-status]').forEach(node=>node.textContent=valid?googleStatus:'Для обмена подключите Google Drive в настройках.');document.querySelectorAll('[data-open-backup-settings]').forEach(node=>node.hidden=valid);$('#google-connect').disabled=!valid||fullBackupBusy||!!googlePending;$('#google-connect').textContent=config.googleAccount?'Сменить аккаунт Google':'Подключить Google Drive';$('#drive-client-hint').textContent=valid?(config.googleAccount?'Запомнен аккаунт '+config.googleAccount+'. Нажмите «Выгрузить» или «Загрузить» — приложение подключится само.':'Client ID заполнен. Можно сразу нажать «Выгрузить» или «Загрузить».'):'Вставьте Client ID. Инструкция по подключению находится ниже.';updateCloudControls();$('#quick-send').disabled=$('#quick-receive').disabled=$('#drive-verify').disabled=$('#drive-load').disabled=!valid||fullBackupBusy||!!googlePending;$('#google-out').disabled=(!token&&!config.googleAccount)||fullBackupBusy;$('#google-status').textContent=googleStatus;const errorHelp=$('#google-error-help');if(errorHelp)errorHelp.innerHTML=renderGoogleDriveError(googleError);const link=$('#drive-link');if(link){link.hidden=!driveId;if(driveId)link.href='https://drive.google.com/file/d/'+encodeURIComponent(driveId)+'/view';}}
async function connectGoogle(chooseAccount=true){
 if(googlePending)return googlePending;
 config.clientId=$('#client-id').value.trim();
 if(!validGoogleClientId(config.clientId))throw Error('Вставьте Client ID из Google Cloud');
 localStorage.setItem(CONFIG,JSON.stringify(config));
 googlePending=(async()=>{
  await loadGoogleIdentity();
  googleStatus='Подключаю Google Drive…';updateDriveControls();
  const response=await new Promise((resolve,reject)=>window.google.accounts.oauth2.initTokenClient({
   client_id:config.clientId,scope:'https://www.googleapis.com/auth/drive.file',
   ...(chooseAccount?{}:{login_hint:config.googleAccount||undefined}),
   error_callback:()=>reject(Error('Вход отменён или окно Google заблокировано. Повторите действие и разрешите всплывающее окно.')),
   callback:r=>r.error?reject(Error('Не удалось подключить Google: '+r.error)):resolve(r)
  }).requestAccessToken({prompt:chooseAccount?'select_account':''}));
  connectedDriveAccount='';token=response.access_token;googleTokenExpires=Date.now()+Math.max(0,Number(response.expires_in||3600)-60)*1000;
  // Remember only the account hint. Access tokens remain in memory.
  try{
   const res=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',{signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+token}});
   if(res.ok){const account=(await res.json()).user?.emailAddress;if(account){connectedDriveAccount=account;if(config.googleAccount&&config.googleAccount!==account){delete config.driveFileId;delete config.driveModeFiles;driveId=null;}config.googleAccount=account;localStorage.setItem(CONFIG,JSON.stringify(config));}}
  }catch{/* An account hint is optional; authorization is already complete. */}
  googleError=null;driveId=modeFileId();
  googleStatus='Google Drive подключён'+(connectedDriveAccount?' · '+connectedDriveAccount:'')+'.';updateDriveControls();return token;
 })();
 try{return await googlePending;}finally{googlePending=null;updateDriveControls();}
}

const safe=fn=>async(...args)=>{try{await fn(...args);}catch(e){toast(e.message);}};
function openLabelPrompt(design=false,selectedProducts=null,options={}){
 const dialog=document.createElement('dialog');dialog.className='label-prompt-dialog';dialog.setAttribute('aria-labelledby','label-prompt-title');
 dialog.innerHTML=`<div class="modal-head"><h2 id="label-prompt-title">${design==='description'?'Промпт для описания товара':design==='group'?'Промпт для этикеток всей группы':design?'Промпт для этикетки 58 × 40 мм':'Текст для языковой модели'}</h2><button type="button" data-prompt-close aria-label="Закрыть">×</button></div><p>Скопируйте текст и отправьте в языковую модель.</p>${design==='description'?'<label class="description-prompt-limit">Максимум символов описания · необязательно<input type="number" min="1" max="50000" data-no-stepper id="description-prompt-limit" placeholder="Лимит не задан"><small>С пробелами и переносами строк. Укажите предел нужного поля площадки.</small></label>':''}<textarea id="label-prompt-text" rows="16" aria-label="Промпт">${esc(design==='description'?buildCostDescriptionPrompt(product()):design==='group'?groupLabelDesignPrompt(product(),selectedProducts??db.products,db.filamentStock,options):design?labelDesignPrompt(product(),db.filamentStock):productLabelPrompt(product()))}</textarea><div class="confirm-actions"><button type="button" data-prompt-close>Закрыть</button><button type="button" id="label-prompt-copy">Скопировать</button></div><p id="label-prompt-status" role="status"></p>`;
 if(design==='description')dialog.querySelector('#description-prompt-limit').oninput=event=>{const input=event.target;if(!input.checkValidity())return;dialog.querySelector('#label-prompt-text').value=buildCostDescriptionPrompt(product(),{limit:input.value?Number(input.value):null});};
 const close=()=>{dialog.remove();$(design==='description'?'[data-description-prompt]':design==='group'?'#label-group-prompt':design?'#label-design-prompt':'#label-ai-prompt')?.focus({preventScroll:true});};dialog.querySelectorAll('[data-prompt-close]').forEach(button=>button.onclick=close);dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.querySelector('#label-prompt-copy').onclick=async()=>{const text=dialog.querySelector('textarea');try{await navigator.clipboard.writeText(text.value);dialog.querySelector('#label-prompt-status').textContent='Скопировано';}catch{text.focus();text.select();dialog.querySelector('#label-prompt-status').textContent='Нажмите ⌘C или Ctrl+C, чтобы скопировать';}};
 document.body.append(dialog);dialog.showModal();
}
async function pullBarcodeIntoProduct(){const p=product(),button=$('[data-barcode-pull]'),status=$('[data-barcode-status]');button.disabled=true;status.textContent='Загрузка…';try{const result=await pullProductBarcodes(p,db.products,getMarketplaceCredentials());const apply=async value=>{const previous=p.barcode;p.barcode=value;if(await save()===false){p.barcode=previous;throw Error('Не удалось сохранить штрихкод');}$('#barcode').value=value;status.textContent='✓ Получен';button.title='Штрихкод получен из карточки';};if(result.codes.length===1){await apply(result.codes[0].value);return;}const dialog=document.createElement('dialog');dialog.className='product-category-dialog';dialog.innerHTML='<div class="product-category-heading"><h2>Выберите штрихкод</h2><button type="button" data-close aria-label="Закрыть">×</button></div><p>В карточках найдено несколько разных штрихкодов. Выберите нужный для этого товара.</p><div class="product-category-results">'+result.codes.map((row,index)=>'<button type="button" class="product-category-option" data-barcode-index="'+index+'">'+esc(row.value)+' · '+row.markets.map(m=>m==='wb'?'WB':'Ozon').join(', ')+'</button>').join('')+'</div><p data-barcode-error role="status"></p><button type="button" data-close>Отмена</button>';document.body.append(dialog);dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());dialog.onclose=()=>{dialog.remove();if(status.textContent==='Выберите штрихкод')status.textContent='';};dialog.querySelectorAll('[data-barcode-index]').forEach(b=>b.onclick=async()=>{try{await apply(result.codes[Number(b.dataset.barcodeIndex)].value);dialog.close();}catch(error){dialog.querySelector('[data-barcode-error]').textContent=error.message;}});status.textContent='Выберите штрихкод';dialog.showModal();}catch(error){status.textContent='Не получен';throw error;}finally{button.disabled=false;}}
function openVariantColorPicker(){
 const previous=$('#variant-color-pick'),dialog=document.createElement('dialog');dialog.className='variant-color-dialog';dialog.setAttribute('aria-labelledby','variant-color-title');
 dialog.innerHTML=`<div class="modal-head"><h2 id="variant-color-title">Цвет варианта</h2><button type="button" data-color-close aria-label="Закрыть">×</button></div><p>Цвет заполнит отличия варианта и окончание артикула.</p><div class="variant-color-options">${Object.entries(variantColors).map(([name,color])=>`<button type="button" data-variant-color="${esc(name)}"><span class="variant-color-swatch" style="background:${color}"></span>${esc(name)}</button>`).join('')}</div><div class="confirm-actions"><button type="button" data-color-close>Отмена</button></div>`;
 const close=()=>{dialog.remove();previous?.focus();};dialog.querySelectorAll('[data-color-close]').forEach(button=>button.onclick=close);dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 dialog.querySelectorAll('[data-variant-color]').forEach(button=>button.onclick=()=>{const input=$('#variantNote');input.value=button.dataset.variantColor;dialog.remove();input.dispatchEvent(new window.Event('change'));$('#variant-color-pick')?.focus({preventScroll:true});});
 document.body.append(dialog);dialog.showModal();dialog.querySelector('[data-variant-color]').focus();
}
function bindCommissionLookup(button,source,updateProfit){
 const market=button.dataset.pullCommission;
 const status=button.closest('.marketplace-tariff-actions').querySelector('[data-commission-status]');
 const fields=market==='wb'?['commission']:['commissionFbo','commissionFbs','acquiring'];
 const inputs=fields.map(key=>$('[data-market="'+market+'"][data-profit-logistics="'+key+'"]'));
 button.onclick=async()=>{
  if(button.disabled||fullBackupBusy)return;
  const credentials=getMarketplaceCredentials();
  const sku=String(source.sku||'').trim();
  const original=inputs.map(input=>input.value);
  button.disabled=true;
  status.textContent='Запрашиваю ставку…';
  try{
   let rates,message;
   if(market==='wb'){
    const category=categoriesFromProduct(source).wb??await pullProductCategory(source,'wb',{products:db.products,credentials});
    rates={commission:await readWbFbsCommission(category.id,credentials)};
    message='WB FBS · '+category.label+' · базовая ставка '+pct(rates.commission);
   }else{
    const result=await readOzonCommissions((operation,body)=>marketRequest('ozon',operation,credentials,body),sku);
    rates=result.rates;
    const labels={commissionFbo:'FBO',commissionFbs:'FBS',acquiring:'Эквайринг (оценка)'};
    message='Ozon · '+sku+' · '+fields.map(key=>labels[key]+(key in rates?' '+pct(rates[key]):' — нет данных')).join(' · ');
    if(result.price!==undefined)message+=' · Цена в Ozon '+rub(result.price);
    message+='. Проверьте ставку, если меняете ценовой диапазон.';
   }
   if(!button.isConnected||product()!==source||fullBackupBusy)return;
   if(inputs.some((input,index)=>fields[index] in rates&&input.value!==original[index]))throw Error('Ставка была изменена вручную. Нажмите кнопку ещё раз, чтобы заменить её.');
   if(recoveryRaw)throw Error('Сначала восстановите исправную базу.');
   const logistics=source.marketplaceLogistics??={};
   const previous={...logistics[market]};
   const settings=logistics[market]??={};
   inputs.forEach(input=>input.disabled=true);
   Object.assign(settings,rates);
   if(await save()===false){
    for(const key of Object.keys(rates)){
     if(Object.hasOwn(previous,key))settings[key]=previous[key];
     else delete settings[key];
    }
    throw Error('Не удалось сохранить ставку.');
   }
   if(!button.isConnected)return;
   inputs.forEach((input,index)=>{if(fields[index] in rates)input.value=rates[fields[index]];});
   updateProfit();
   status.textContent=message;
  }catch(error){
   status.textContent=error.message;
  }finally{
   if(!fullBackupBusy){
    button.disabled=false;
    inputs.forEach(input=>input.disabled=false);
   }
  }
 };
}
function bindDeliveryCalculation(button,source,updateProfit){
 const market=button.dataset.calculateDelivery;
 const card=button.closest('[data-profit-market]');
 const status=card.querySelector('[data-delivery-status]');
 const fields=market==='wb'?['delivery']:['fbo','fbs'];
 const inputs=fields.map(key=>card.querySelector(`[data-profit-logistics="${key}"]`));
 button.onclick=async()=>{
  if(button.disabled||fullBackupBusy)return;
  try{
   if(recoveryRaw)throw Error('Сначала восстановите исправную базу.');
   const estimate=market==='wb'?wbFbsDelivery(source.measurements):ozonMoscowDelivery(source.measurements,source.marketplaces.ozon.price);
   const settings=(source.marketplaceLogistics??={})[market]??={};
   const previous=fields.map(key=>settings[key]);
   button.disabled=true;
   inputs.forEach(input=>input.disabled=true);
   for(const key of fields)settings[key]=estimate[key];
   if(await save()===false){
    fields.forEach((key,index)=>{
     if(settings[key]!==estimate[key])return;
     if(previous[index]===undefined)delete settings[key];
     else settings[key]=previous[index];
    });
    throw Error('Не удалось сохранить доставку.');
   }
   if(!button.isConnected)return;
   inputs.forEach((input,index)=>input.value=estimate[fields[index]]);
   updateProfit();
   const volume=estimate.liters.toLocaleString('ru-RU',{maximumFractionDigits:3});
   status.textContent=market==='wb'?`${volume} л · По тарифу WB ${rub(estimate.delivery)}`:
    `${volume} л · Логистика ${rub(estimate.logistics)} · До места выдачи ${rub(estimate.pickup)} · Приёмка FBS ${rub(estimate.handling)} за отправление`;
  }catch(error){
   status.textContent=error.message;
  }finally{
   if(!fullBackupBusy){
    button.disabled=false;
    inputs.forEach(input=>input.disabled=false);
   }
  }
 };
}
function bind(){
 const fileCosts=$('#costs-android-file');
 fileCosts.onclick=safe(exportAndroidCosts);
 if(space==='cost'){
  mountFbsPriceReportButton();
  const compact=fileCosts.cloneNode(true);
  compact.id='costs-android-file-compact';
  compact.className='android-cost-compact';
  compact.onclick=fileCosts.onclick;
  $('#show-fbs-price-report').after(compact);
 }
 const profitProduct=product();
 const copyOzonProduct=$('[data-copy-ozon-product]');
 if(copyOzonProduct)copyOzonProduct.onclick=safe(async()=>{
  await navigator.clipboard.writeText(copyOzonProduct.dataset.copyOzonProduct);
  copyOzonProduct.textContent='✓ Ссылка скопирована';
  setTimeout(()=>{copyOzonProduct.textContent='Скопировать ссылку на товар';},2200);
 });
 const updateProfit=()=>{
  const result=calculate(profitProduct);
  renderMarketplaceProfit(profitProduct,result);
  renderMarketplaceProfitTable(profitProduct,result);
 };
 const bindProfitNumber=(input,set)=>{
  input.oninput=()=>{
   if(!input.validity.valid)return;
   set(input.value===''?null:input.valueAsNumber);
   save();
   updateProfit();
  };
 };
 for(const button of document.querySelectorAll('[data-pull-commission]'))bindCommissionLookup(button,profitProduct,updateProfit);
 for(const button of document.querySelectorAll('[data-calculate-delivery]'))bindDeliveryCalculation(button,profitProduct,updateProfit);
 bindProfitNumber($('[data-profit-tax-rate]'),value=>{profitProduct.tax=value;});
 for(const input of document.querySelectorAll('[data-profit-sale-price]'))bindMarketplaceSalePrice(input,profitProduct,updateProfit);
 for(const input of document.querySelectorAll('[data-profit-logistics]')){
  if(input.readOnly)continue;
  const {market,profitLogistics:key}=input.dataset;
  bindProfitNumber(input,value=>{
   const settings=profitProduct.marketplaceLogistics??={};
   (settings[market]??={})[key]=key==='dispatchHours'?wbFbsDispatchHours(value):value;
   if(['delivery','fbo','fbs'].includes(key))input.closest('.marketplace-logistics').querySelector('[data-delivery-status]').textContent='';
  });
  if(market==='ozon'&&Object.hasOwn(ozonPlanDefaults,key))input.onblur=()=>{
   input.value=ozonPlanFee(profitProduct,key);
  };
  if(key==='dispatchHours')input.onchange=()=>{
   if(input.validity.valid)input.value=wbFbsDispatchHours(input.valueAsNumber);
  };
  if(key.endsWith('Override'))input.onblur=()=>{
   const applied=wbFbsAppliedLogistics(profitLogistics(profitProduct,'wb'));
   input.value=applied[key==='commissionOverride'?'commission':'delivery']??'';
  };
 }

 const description=$('.identity [data-product-description]');
 addCostFieldSpread(description,(row,value)=>{row.description=value;},{
  input:description,label:'Описание товара'
 });
 for(const input of document.querySelectorAll('[data-stock-market][data-stock-key]')){
  const {stockMarket,stockKey}=input.dataset;
  addCostFieldSpread(input.closest('label'),(row,value)=>{
   const rules=row.stockTargets??={};
   (rules[stockMarket]??={minimum:null,normal:null})[stockKey]=value;
  },{input,label:(stockMarket==='wb'?'WB':'Ozon')+' · '+input.closest('label').childNodes[0].textContent.trim()});
 }
 const addSpread=(input,apply,read)=>addCostFieldSpread(input.closest('label'),apply,{
  input,read,
  label:[input.closest('.marketplace-profit-markets>div')?.querySelector('h3')?.textContent,input.closest('label').childNodes[0].textContent.trim()].filter(Boolean).join(' · ')
 });
 addSpread($('[data-profit-tax-rate]'),(row,value)=>{row.tax=value;});
 for(const input of document.querySelectorAll('[data-profit-sale-price]'))addSpread(input,(row,value)=>{
  ensureMarketplaces(row)[input.dataset.profitSalePrice].price=value;
 });
 for(const input of document.querySelectorAll('[data-profit-logistics]:not([readonly])')){
  const {market,profitLogistics:key}=input.dataset;
  const read=key.endsWith('Override')?()=>input.validity.valid?profitProduct.marketplaceLogistics?.wb?.[key]:null:undefined;
  addSpread(input,(row,value)=>{
   const logistics=row.marketplaceLogistics??={};
   (logistics[market]??={})[key]=value;
  },read);
  if(read)input.closest('.cost-spread-field').querySelector('.spread-marketplace-field').disabled=read()==null;
 }
 const spreadGroup=$('#spread-marketplace-profit');
 spreadGroup.onclick=()=>spreadMarketplaceProfitToGroup(spreadGroup,profitProduct);
 document.querySelectorAll('[data-backup-mode]').forEach(input=>input.onchange=()=>{if(!input.checked)return;try{localStorage.setItem('workshop-backup-mode',input.value);cloudStatus='';googleStatus=token?'Google Drive подключён.':'Не подключено';updateBackupModeLabels();}catch{toast('Не удалось запомнить режим');}});updateBackupModeLabels();bindWorkingFolderControls(document,{notify:toast});$('#app-zoom-out').onclick=()=>{appZoom=Math.max(60,appZoom-10);applyAppZoom();};$('#app-zoom-in').onclick=()=>{appZoom=Math.min(160,appZoom+10);applyAppZoom();};$('#app-zoom-reset').onclick=()=>{appZoom=100;applyAppZoom();};applyAppZoom();const p=product();
 $('[data-barcode-pull]').onclick=safe(pullBarcodeIntoProduct);$('#variant-color-pick').onclick=openVariantColorPicker;$('#label-design-prompt').onclick=()=>openLabelPrompt(true);$('#label-group-prompt').onclick=safe(async()=>{const folder=await workingDownloads.status();let outputDirectory=folder.name||'';try{outputDirectory=localStorage.getItem('workshop-label-output-folder')||outputDirectory;}catch{}openGroupLabelPicker({database:db,product:product(),outputDirectory,onGenerate:(members,options)=>{try{localStorage.setItem('workshop-label-output-folder',options.outputDirectory);}catch{}openLabelPrompt('group',members,options);},onClose:()=>$('#label-group-prompt')?.focus({preventScroll:true})});});
 bindProductList();
 $('#catalogue-refresh').onclick=()=>runCatalogueRefresh();
 $('.mobile-products [data-catalogue-refresh]').onclick=e=>runCatalogueRefresh(e.currentTarget.dataset.catalogueRefresh);
 const refreshCatalogue=()=>{productPage=0;$('#product-list').innerHTML=productList(product());bindProductList();};document.querySelector('[data-catalogue-group-picker]').onclick=openCatalogueGroupPicker;for(const input of document.querySelectorAll('[data-catalogue-presence]'))input.onchange=async()=>{const key=input.dataset.cataloguePresence;cataloguePresenceFilters[key]=input.value;const status=document.querySelector('.catalogue-file-filter-status');if(key==='model'&&input.value){status.textContent='Проверяю сохранённые модели…';await loadCatalogueModelStates();if(status.isConnected)status.textContent='';}refreshCatalogue();};$('#product-search').oninput=e=>{productQuery=e.target.value;refreshCatalogue();};$('#catalogue-group-filter').onchange=e=>{productGroupFilter=e.target.value;document.querySelector('[data-catalogue-group-picker] span').textContent=productGroupFilter==='__ungrouped__'?'Без группы':productGroupFilter||'Все группы';productCategoryFilters={wb:'',ozon:''};for(const input of document.querySelectorAll('[data-catalogue-category]'))input.innerHTML=catalogueCategoryOptions(input.dataset.catalogueCategory);refreshCatalogue();};for(const input of document.querySelectorAll('[data-catalogue-category]'))input.onchange=e=>{productCategoryFilters[e.target.dataset.catalogueCategory]=e.target.value;refreshCatalogue();};document.querySelector('[data-catalogue-reset]').onclick=()=>{productQuery='';productGroupFilter='';productCategoryFilters={wb:'',ozon:''};for(const key of Object.keys(cataloguePresenceFilters))cataloguePresenceFilters[key]='';$('#product-search').value='';$('#catalogue-group-filter').value='';document.querySelector('[data-catalogue-group-picker] span').textContent='Все группы';document.querySelectorAll('[data-catalogue-presence]').forEach(input=>input.value='');for(const input of document.querySelectorAll('[data-catalogue-category]'))input.innerHTML=catalogueCategoryOptions(input.dataset.catalogueCategory);refreshCatalogue();};for(const [selector,open] of [['[data-catalogue-collapse]',false],['[data-catalogue-expand]',true]])document.querySelector(selector).onclick=()=>{for(const p of db.products)productGroupOpen.set(p.productGroup||'',open);$('#product-list').querySelectorAll('details[data-group]').forEach(group=>group.open=open);};
 const restoreWorkspace=state=>{if(!state)return;space=state.space;selected=db.products.some(p=>p.id===state.selected)?state.selected:db.products[0].id;history.replaceState(null,'','#'+space);render();};$('#workspace-back').onclick=()=>restoreWorkspace(workspaceHistory.back());$('#workspace-forward').onclick=()=>restoreWorkspace(workspaceHistory.forward());
 $('#workspace-select').onchange=event=>{space=event.target.value;history.replaceState(null,'','#'+space);render();window.scrollTo?.({top:0});};
 $('[data-quick-link]').onclick=()=>{
  $('[data-space="backup"]').click();
  const panel=$('#quick-transfer');
  panel.focus({preventScroll:true});
  const notice=$('.release-update-notice');
  panel.style.scrollMarginTop=((notice?.getBoundingClientRect().height||0)+16)+'px';
  panel.scrollIntoView?.({block:'start'});
 };
 document.querySelectorAll('[data-space]').forEach(button=>button.onclick=()=>{space=button.dataset.space;if(globalThis.history?.replaceState)history.replaceState(null,'','#'+space);render();window.scrollTo?.({top:0});});
 $('#label-pdf-file').onchange=safe(async()=>{const file=$('#label-pdf-file').files[0];if(!file)return;if(file.size>2*1024*1024)throw Error('PDF должен быть не больше 2 МБ');const buffer=await new Promise((resolve,reject)=>{const reader=new window.FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Не удалось прочитать PDF'));reader.readAsArrayBuffer(file);});const label=await readLabelPdf({name:file.name,size:file.size,arrayBuffer:async()=>buffer});const old=p.labelPdf;p.labelPdf=label;save();if(saveError){p.labelPdf=old;return;}render();toast('Этикетка сохранена для этого товара');});
 $('#label-file-prompt').onclick=()=>openLabelPrompt(true);$('#label-print').onclick=safe(()=>printProductLabel(p.labelPdf,{notify:toast}));
 $('#template-save').onclick=safe(()=>{const t=createTemplate(product(),$('#template-name').value);if(db.templates.some(x=>x.name===t.name))throw Error('Шаблон с таким именем уже есть. Укажите другое имя.');db.templates.push(t);save();render();toast('Шаблон «'+t.name+'» сохранён');});
 const chosenTemplate=()=>db.templates.find(t=>t.id===$('#template-select').value);
 $('#template-select').onchange=()=>{const t=chosenTemplate();for(const id of ['template-apply','template-rename','template-update','template-delete'])$('#'+id).disabled=!t;};
 $('#template-rename').onclick=safe(async()=>{const t=chosenTemplate();if(!t)return;const name=prompt('Новое имя шаблона',t.name);if(name===null)return;const title=name.trim();if(!title)throw Error('Введите имя шаблона');if(db.templates.some(x=>x.id!==t.id&&x.name===title))throw Error('Шаблон с таким именем уже есть');await backup();t.name=title;save();render();toast('Шаблон переименован');});
 $('#template-update').onclick=safe(async()=>{const t=chosenTemplate();if(!t)return;if(!await confirm('Обновить шаблон «'+t.name+'» параметрами текущего расчёта?'))return;await backup();t.inputs=createTemplate(product(),t.name).inputs;save();render();toast('Шаблон обновлён из текущего расчёта');});
 $('#template-delete').onclick=safe(async()=>{const t=chosenTemplate();if(!t)return;if(!await confirm('Удалить шаблон «'+t.name+'»? Товары останутся без изменений.'))return;await backup();db.templates=db.templates.filter(x=>x.id!==t.id);save();render();toast('Шаблон удалён. Для отмены доступна предыдущая база в разделе данных.');});
 $('#template-apply').onclick=async()=>{const t=db.templates.find(x=>x.id===$('#template-select').value);if(!t)return toast('Выберите шаблон');if(!await confirm('Заполнить текущий товар по шаблону «'+t.name+'»? Текущие параметры будут заменены. Предыдущая база сохранится как резервная.'))return;try{const original=product();await backup();const previous=db.products,q=applyTemplate(original,t);db.products=db.products.map(x=>x.id===q.id?q:x);var saveResult=save();if(saveResult===false||(saveResult?.then&&await saveResult===false)){db.products=previous;throw Error('Шаблон не применён: не удалось сохранить товар');}render();toast('Шаблон применён');}catch(e){toast(e.message);}};$('#mobile-product').onchange=e=>{selected=e.target.value;render();};$('#mobile-add').onclick=()=>$('#add-product').click();$('#add-product').onclick=()=>{const q=blankProduct();db.products.push(q);selected=q.id;productQuery='';productGroupFilter='';productCategoryFilters={wb:'',ozon:''};for(const key of Object.keys(cataloguePresenceFilters))cataloguePresenceFilters[key]='';productGroupOpen.set(q.productGroup||'',true);productPage=catalogueProductBatches(db.products,productPageSize).findIndex(page=>page.some(item=>item.id===q.id));save();render();document.querySelector('#product-list .chosen')?.scrollIntoView?.({block:'nearest'});};document.querySelectorAll('[data-stock-market]').forEach(input=>{input.onchange=()=>{const value=input.value===''?null:Number(input.value);if(value!==null&&(!Number.isSafeInteger(value)||value<0||value>1000000)){input.setCustomValidity('Введите целое число от 0 до 1000000');input.reportValidity();return;}input.setCustomValidity('');p.stockTargets??={};p.stockTargets[input.dataset.stockMarket]??={minimum:null,normal:null};p.stockTargets[input.dataset.stockMarket][input.dataset.stockKey]=value;save();updateStockTargetHelp();};});const updateStockTargetHelp=()=>{for(const market of ['wb','ozon']){const rule=p.stockTargets?.[market];document.querySelector('[data-stock-target-help="'+market+'"]').textContent=rule?.minimum!==null&&rule?.minimum!==undefined&&rule?.normal!==null&&rule?.normal!==undefined?(rule.normal>rule.minimum?'Допечатать до '+rule.normal+' шт., когда останется '+rule.minimum+' шт. или меньше.':'Нормальный остаток должен быть больше минимального.'): 'Задайте оба значения для расчёта.';}};updateStockTargetHelp();document.querySelectorAll('[data-tab]').forEach(e=>e.onclick=()=>{tab=e.dataset.tab;render();});for(const k of ['name','sku','productGroup','variantNumber','barcode'])$('#'+k).onchange=e=>{p[k]=e.target.value;save();render();};
 $('#variantNote').onchange=event=>{
  p.variantNote=event.target.value;
  p.sku=variantSkuForColor(p.sku,p.variantNote)??p.sku;
  save();
  updateCatalogueVariant(p);
  render({preserveCatalogue:true});
 };
 $('#duplicate').onclick=()=>createProductVariant(p);$('#delete-product').onclick=safe(async()=>{const queued=(db.printQueue||[]).filter(j=>j.productId===p.id&&!j.archivedAt).length;if(!await confirm('Удалить из приложения только вариант «'+(p.sku||p.name)+'»? Остальные варианты группы сохранятся. Карточка на площадке останется.'+(queued?' В очереди печати останутся задания этого варианта: '+queued+'.':'')))return;await backup();const before=structuredClone(db.products),previousSelected=selected,files=(await listFiles(db.id+':'+p.id)).filter(f=>f.category==='model');try{await rehomePrintModels(db,p);db.products=db.products.filter(q=>q.id!==p.id);if(!db.products.length)db.products.push(blankProduct());selected=db.products[0].id;var saveResult=save();if(saveResult===false||(saveResult?.then&&await saveResult===false))throw Error('Не удалось сохранить удаление варианта');}catch(error){await putFiles(files);db.products=before;selected=previousSelected;render();throw error;}render();toast('Вариант удалён. При необходимости используйте «Бэкап → Восстановить резервную базу».');});$('#add-custom').onclick=()=>{p.custom.push({id:crypto.randomUUID(),name:'Новый расход',mode:'unit',amount:null});save();renderCustom();renderResults();};$('#cost-report-pdf').onclick=safe(()=>openCostReport(db.products.map(productWithConfiguredPrices)));$('#snapshot').onclick=()=>{const r=calculate(p);p.history.push({date:new Date().toLocaleString('ru-RU'),platform:p.platform,price:r.price,profit:r.profit,markets:structuredClone(r.markets),partial:!!(r.missing.length||r.invalid.length),inputs:structuredClone({...p,history:[]}),results:r});save();renderHistory();toast('Снимок расчёта сохранён');};$('#full-export').onclick=safe(exportFullArchive);$('#transfer-export').onclick=safe(()=>exportFullArchive({replaceAll:true}));$('[data-json-backup-mode]').onchange=event=>{jsonBackupMode=event.target.value;updateBackupModeLabels();};$('[data-shared-backup-mode]').onchange=event=>{sharedBackupMode=event.target.value;};for(const button of document.querySelectorAll('[data-open-backup-settings]'))button.onclick=()=>{const settings=$('#backup-settings');settings.open=true;$('#client-id').scrollIntoView({block:'center'});$('#client-id').focus({preventScroll:true});};for(const button of document.querySelectorAll('[data-backup-file]'))button.onclick=()=>document.getElementById(button.dataset.backupFile).click();$('#full-import').onchange=safe(event=>{const file=event.target.files[0];event.target.value='';return restoreFullArchive(file);});$('#export').onclick=()=>exportDB();$('#import').onchange=safe(event=>importBackupJson(event.target));$('#costs-data-export').onclick=safe(exportCostsData);$('#costs-data-import').onclick=()=>$('#costs-data-file').click();$('#costs-data-file').onchange=safe(event=>importBackupJson(event.target,{costsOnly:true}));$('#restore').onclick=safe(async()=>{const x=validateDB(await readDatabaseBackup({key:KEY}));if(await confirm('Восстановить резервную базу?'))await changeDB(x);});$('#pick-file').onclick=()=>fileAction('pick');$('#read-file').onclick=()=>fileAction('read');$('#write-file').onclick=()=>fileAction('write');$('#google-connect').onclick=safe(()=>connectGoogle(true));if(space==='backup')loadGoogleIdentity().catch(()=>{});$('#client-id').oninput=()=>{cloudStatus='';updateDriveControls();};document.querySelector('[data-copy-app-address]').onclick=safe(async()=>{await navigator.clipboard.writeText('https://tpskym.github.io/wb-cost-pwa/');const button=document.querySelector('[data-copy-app-address]');if(button){button.textContent='✓ Адрес скопирован';button.setAttribute('aria-label','Адрес приложения скопирован');}toast('Адрес приложения скопирован');});updateDriveControls();$('#drive-verify').onclick=safe(verifyDrive);$('#drive-load').onclick=safe(driveLoad);$('#quick-send').onclick=safe(()=>quickTransfer(false));$('#quick-receive').onclick=safe(()=>quickTransfer(true));$('#drive-create').onclick=safe(()=>driveCreate());$('#drive-only').onclick=safe(()=>driveCreate({googleOnly:true}));$('#google-out').onclick=()=>{if(token&&window.google)window.google.accounts.oauth2.revoke(token);token=null;connectedDriveAccount="";googleTokenExpires=0;delete config.googleAccount;delete config.driveFileId;delete config.driveModeFiles;localStorage.setItem(CONFIG,JSON.stringify(config));driveId=null;googleError=null;googleStatus='Не подключено';updateDriveControls();$('#drive-link').hidden=true;};$('#install').onclick=async()=>{await installPrompt?.prompt();installPrompt=null;$('#install').hidden=true;};}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;if($('#install'))$('#install').hidden=false;});window.addEventListener('online',()=>{$('#network').textContent='Онлайн';});window.addEventListener('offline',()=>{$('#network').textContent='Офлайн';});window.addEventListener('storage',e=>{if(e.key===KEY&&e.newValue!==JSON.stringify(db)){toast('База изменена в другой вкладке. Перезагрузите страницу перед редактированием.');document.querySelectorAll('input,select,button').forEach(x=>x.disabled=true);}});
installFilePaths({pickJson:handle=>fileAction('pick',handle)});installChoiceMenus();installNumberControls();installPrintActionControls();modelMigration=migrateProductModels(db);render();modelMigration.then(changed=>{if(changed){save();if(['cost','cards'].includes(space))renderFiles();}}).catch(()=>toast('Не удалось проверить старые модели. Файлы сохранены, попробуйте открыть себестоимость снова.'));if(backupMigrationError)toast('Не удалось перенести старую резервную копию. Она сохранена в прежнем хранилище.');if(databaseStorage.migrationError)toast('Не удалось перенести базу в IndexedDB. Исходная база сохранена. Скачайте полный ZIP.');if(recoveryRaw)toast('Повреждённая база сохранена. Используйте экспорт для восстановления.');if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>toast('Офлайн-режим недоступен в этом браузере'));

restoreCloudResult();
export const flushDatabase=()=>databaseStorage.flush();
