// Machines available for production are independent of purchases and price lists.
const listeners=new WeakMap()
export function watchPrinters(database,listener){
 let group=listeners.get(database)
 if(!group)listeners.set(database,group=new Set())
 group.add(listener)
 return ()=>group.delete(listener)
}
const states=new Set(['active','repair','archived'])
const clean=text=>typeof text==='string'?text.trim().replace(/\s+/gu,' '):''
const identity=p=>JSON.stringify([p.brand,p.name].map(s=>clean(s).normalize('NFC').toLocaleLowerCase('ru')))
export const printerLabel=p=>p.brand+' · '+p.name
export function getPrinters(database){
 return (database.workshopPrinters??[]).map(p=>({...p}))
}
function validateList(list){
 if(!Array.isArray(list)||list.length>1000)throw Error('Некорректный список принтеров.')
 const ids=new Set(),labels=new Set()
 for(const p of list){
  if(!p||typeof p.id!=='string'||!p.id||p.id.length>120||ids.has(p.id)||!states.has(p.status))
   throw Error('Некорректный принтер или его статус.')
  if(!clean(p.brand)||p.brand.length>100||!clean(p.name)||p.name.length>200)
   throw Error('Укажите марку до 100 символов и название до 200 символов.')
  if(labels.has(identity(p)))throw Error('Принтер с такой маркой и названием уже есть. Проверьте также ремонт и архив.')
  ids.add(p.id)
  labels.add(identity(p))
 }
}
export function validatePrinters(database){
 if(database.workshopPrinters!==undefined)validateList(database.workshopPrinters)
 const records=database.orderPrinting
 if(records===undefined)return
 if(!records||typeof records!=='object'||Array.isArray(records))throw Error('Некорректные отметки печати.')
 const active=new Set((database.workshopPrinters??[]).filter(p=>p.status==='active').map(p=>p.id))
 for(const row of Object.values(records)){
  if(row===null)continue
  if(!row||typeof row!=='object'||typeof row.done!=='boolean')throw Error('Некорректная отметка печати.')
  // Old free-form labels from the purchase log are not printer identifiers.
  delete row.printer
  if(row.done||!active.has(row.printerId))delete row.printerId
  if(!row.done)delete row.completedOn
  if(row.completedOn!==undefined&&(typeof row.completedOn!=='string'||row.completedOn.length>303))
   throw Error('Некорректное название принтера в истории печати.')
 }
}
async function commit(database,list,save,detach){
 validateList(list)
 const prior=database.workshopPrinters
 const records=database.orderPrinting??{}
 const rollback=[]
 if(detach)for(const [key,row] of Object.entries(records)){
  if(row?.printerId===detach&&!row.done){
   rollback.push([key,row])
   records[key]={done:false}
  }
 }
 database.workshopPrinters=list
 try{
  if(await save()===false)throw Error()
 }catch{
  if(prior===undefined)delete database.workshopPrinters
  else database.workshopPrinters=prior
  for(const [key,row] of rollback)records[key]=row
  for(const listener of listeners.get(database)??[])listener()
  throw Error('Не удалось сохранить изменения принтера. Повторите попытку.')
 }
 for(const listener of listeners.get(database)??[])listener()
}
function find(list,id){
 const p=list.find(row=>row.id===id)
 if(!p)throw Error('Принтер не найден. Откройте список заново.')
 return p
}
export async function savePrinter(database,{id,brand,name},save){
 const list=getPrinters(database)
 const p=id?find(list,id):{id:crypto.randomUUID(),status:'active'}
 p.brand=clean(brand)
 p.name=clean(name)
 if(!id)list.push(p)
 await commit(database,list,save)
 return {...p}
}
export async function setPrinterStatus(database,id,status,save){
 const list=getPrinters(database),p=find(list,id)
 p.status=status
 await commit(database,list,save,status==='active'?null:id)
 return {...p}
}
