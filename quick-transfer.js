import {newSkuBackupMode,planNewSkuImport} from './backup-modes.js?v=0.2.392';
import {createFullBackup,parseFullBackup} from './full-backup.js?v=0.2.598';

function checkArticles(products){
 const seen=new Set();
 for(const product of products){
  const key=product.sku?.trim().toLowerCase();
  if(!key||seen.has(key))throw Error('Для переноса нужны уникальные артикулы. Проверьте товар «'+(product.sku||product.name)+'».');
  seen.add(key);
 }
 if(!seen.size)throw Error('Выберите товары для переноса.');
}

// Only inspect files owned by selected products.
export async function makeTransfer(db,ids,{listFiles,signal,onProgress=()=>{}}){
 const products=structuredClone(db.products.filter(p=>ids.has(p.id)));
 checkArticles(products);
 const records=[];
 const source={schema:db.schema,id:db.id,products,templates:[],costPrices:db.costPrices};
 for(const [index,p] of products.entries()){
  signal?.throwIfAborted();
  onProgress({stage:'Собираем выбранные товары',done:index,total:products.length,unit:'files'});
  const owner=db.id+':'+p.id;
  const files=(await listFiles(owner)).slice().sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  const models=files.filter(f=>f.category==='model'&&!f.plateQuantity);
  const ref=p.printModel;
  let main;
  if(ref){
   main=models.find(f=>f.id===ref.fileId);
   if(ref.ownerId!==p.id||!main||main.owner!==db.id+':'+ref.ownerId||main.category!=='model'||main.plateQuantity)
    throw Error('Не найдена модель для «'+p.sku+'». Выберите её в себестоимости.');
  }else if(models.length>1)throw Error('Выберите основную модель для «'+p.sku+'» в себестоимости.');
  else main=models[0];
  if(main){
   p.printModel={ownerId:p.id,fileId:main.id};
   records.push({...main,owner});
  }
  const slots=new Map();
  for(const file of files){
   if(file.category==='model'&&file.plateQuantity)slots.set(file.plateQuantity,file);
   if(file.category==='product-image')slots.set('image',file);
  }
  records.push(...slots.values());
 }
 // Freeze the selected products' rates in values, without replacing shared rates on the other computer.
 const {configuredCostPrices}=await import('./expenses.js?v=0.2.392');
 for(const p of products)p.values={...p.values,...configuredCostPrices(source,p)};
 delete source.costPrices;
 const zip=await createFullBackup(source,records,{mode:newSkuBackupMode,quickTransfer:true,signal,onProgress});
 return {zip,count:products.length,models:records.filter(f=>f.category==='model').length};
}

export async function readTransfer(zip,local,options={}){
 const parsed=await parseFullBackup(zip,options);
 const {database,files}=parsed;
 if(!parsed.quickTransfer||database.backupMode!==newSkuBackupMode||parsed.replaceAll||files.some(f=>!['model','product-image'].includes(f.category)))
  throw Error('Это не файл быстрого переноса.');
 checkArticles(database.products);
 for(const p of database.products){
  if(p.printModel&&(p.printModel.ownerId!==p.id||!files.some(f=>f.productId===p.id&&f.category==='model'&&!f.plateQuantity&&f.fileId===p.printModel.fileId)))
   throw Error('В передаче нет собственной модели товара «'+p.sku+'».');
 }
 database.templates=[];
 delete database.costPrices;
 const plan=planNewSkuImport(database,local);
 if(plan.length!==database.products.length)throw Error('В этой базе есть повторяющиеся артикулы. Устраните дубли перед переносом.');
 const modelUpdates=new Set(plan.filter(row=>row.current).map(row=>row.current.id));
 return {parsed,modelUpdates,added:plan.length-modelUpdates.size,updated:modelUpdates.size};
}
