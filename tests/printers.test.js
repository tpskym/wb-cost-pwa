import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {getPrinters,savePrinter,setPrinterStatus} from '../printers.js?v=0.2.592'
import {blankProduct,validateDB} from '../calc.js'
import {mountSales} from '../sales.js'
import {createFullBackup,parseFullBackup} from '../full-backup.js'
import {databaseForCloud} from '../google-drive-backup.js'

const base=()=>({schema:1,id:'test',products:[blankProduct()]})
const machine={brand:'Bambu Lab',name:'A1 № 1'}
const save=()=>true
test('A workshop printer is independent from a purchase and a price model',async()=>{
 const db={expenses:[{categoryId:'printer',printerNumber:'old',printerModel:'older'}],
  costPrices:{printers:[{model:'oldest'}]}}
 assert.deepEqual(getPrinters(db),[])
 const before=structuredClone(db)
 const p=await savePrinter(db,{...machine,name:'  A1  № 1 '},save)
 assert.equal(p.name,machine.name)
 await assert.rejects(savePrinter(db,{...machine,brand:'BAMBU lab'},save),/уже есть/)
 await assert.rejects(savePrinter(db,{...machine,name:' '},save))
 await assert.rejects(savePrinter(db,{...machine,brand:'a'.repeat(101)},save))
 assert.deepEqual(db.expenses,before.expenses)
 assert.deepEqual(db.costPrices,before.costPrices)
})
test('Repair/archive release unfinished jobs only, rollback is atomic, full backup retains all three states',async()=>{
 const db=base()
 const one=await savePrinter(db,machine,save)
 const two=await savePrinter(db,{...machine,name:'A1 № 2'},save)
 const three=await savePrinter(db,{...machine,name:'A1 № 3'},save)
 db.orderPrinting={a:{done:false,printerId:one.id},b:{done:false,printerId:two.id},c:{done:true,completedOn:'Bambu Lab · A1 № 1'}}
 const before=structuredClone(db)
 await assert.rejects(setPrinterStatus(db,one.id,'repair',()=>false))
 assert.deepEqual(db,before)
 await setPrinterStatus(db,one.id,'repair',save)
 await setPrinterStatus(db,two.id,'archived',save)
 assert.deepEqual(db.orderPrinting,{a:{done:false},b:{done:false},c:before.orderPrinting.c})
 assert.deepEqual(getPrinters(db).map(p=>p.status),['repair','archived','active'])
 assert.equal(getPrinters(db)[2].id,three.id)
 validateDB(db)
 const restored=(await parseFullBackup(await createFullBackup(databaseForCloud(db),[]))).database
 assert.deepEqual(restored.workshopPrinters,db.workshopPrinters)
 assert.deepEqual(restored.orderPrinting,db.orderPrinting)
 for(const p of [one,two])await setPrinterStatus(restored,p.id,'active',save)
 assert.deepEqual(restored.orderPrinting,db.orderPrinting)
 assert.throws(()=>validateDB({...db,workshopPrinters:[one,one]}))
 assert.throws(()=>validateDB({...db,workshopPrinters:[{...one,status:'broken'}]}))
})
test('Orders never list old purchases, pricing models or machines on hold, including a stale form',async t=>{
 const {window}=new JSDOM('<main></main>'),root=window.document.querySelector('main')
 t.after(()=>window.close())
 const source='ozon-fbs',orderId='123'
 const db={...base(),expenses:[{categoryId:'printer',printerNumber:'02',printerModel:'Old printer'}],
  costPrices:{printers:[{model:'Old price'}]},orderPrinting:{[JSON.stringify([source,orderId])]:{done:false,printer:'old label'}},
  orderSnapshots:[{source,rows:['a','b'].map(sku=>({source,orderId,sku,id:source+sku,name:sku,status:'Доставлен',rawStatus:'delivered',substatus:'',orderedAt:new Date().toISOString(),quantity:1,price:200,currency:'RUB'}))}]}
 const render=()=>mountSales({root,mode:'prepare',database:db,save})
 const field=(i=0)=>root.querySelectorAll('[data-order-print]')[i]
 const choose=async(i,v)=>{const f=field(i);f.value=v;await f.onchange()}
 let stop=render()
 assert.equal(field().options.length,3)
 assert.equal(field().value,'printing')
 assert.doesNotMatch(field().parentElement.textContent,/old/i)
 await choose(1,'')
 stop()
 const one=await savePrinter(db,machine,save)
 stop=render()
 assert.equal(field(1).value,'')
 await choose(0,'printer:'+one.id)
 await setPrinterStatus(db,one.id,'repair',save)
 await choose(1,'printer:'+one.id)
 assert.equal(field(1).value,'')
 stop()
 stop=render()
 assert.equal(field().value,'printing')
 assert.equal(field().options.length,3)
 await setPrinterStatus(db,one.id,'active',save)
 stop()
 stop=render()
 assert.equal(field().value,'printing')
 assert.equal(field().options.length,4)
 await choose(0,'printer:'+one.id)
 await savePrinter(db,{...one,name:'Новая'},save)
 stop()
 stop=render()
 assert.equal(field().nextElementSibling.textContent,'Bambu Lab · Новая')
 await choose(0,'done')
 await setPrinterStatus(db,one.id,'archived',save)
 stop()
 stop=render()
 assert.equal(field().options.length,3)
 assert.equal(field().value,'done')
 assert.equal(field().nextElementSibling.textContent,'Bambu Lab · Новая')
 stop()
})

test('Printer updates and pending saves survive live filtering and restore the correct item',async t=>{
 const {window}=new JSDOM('<main></main>'),root=window.document.querySelector('main')
 t.after(()=>window.close())
 const source='wb-fbs',sku='part'
 const db={...base(),orderSnapshots:[{source,rows:[{source,orderId:'1',sku,id:'wb:1',name:sku,status:'Доставлен',rawStatus:'delivered',substatus:'',orderedAt:new Date().toISOString(),quantity:1,price:200,currency:'RUB'}]}]}
 const p=await savePrinter(db,machine,save)
 let finish,calls=0
 const stop=mountSales({root,mode:'prepare',database:db,save:()=>{calls++;return new Promise(resolve=>{finish=resolve})}})
 t.after(stop)
 const field=()=>root.querySelector('[data-order-print]')
 field().value='printer:'+p.id
 const pending=field().onchange()
 root.querySelector('#orders-query').dispatchEvent(new window.Event('input',{bubbles:true}))
 assert.equal(field().disabled,true)
 field().value='done'
 await field().onchange()
 assert.equal(calls,1)
 finish(false)
 await pending
 assert.equal(field().value,'')
 assert.equal(field().disabled,false)
 await setPrinterStatus(db,p.id,'repair',save)
 assert.equal(field().options.length,3)
 await setPrinterStatus(db,p.id,'active',save)
 assert.equal(field().options.length,4)
 assert.throws(()=>validateDB({...base(),orderPrinting:{x:{done:true,completedOn:{}}}}))
})
