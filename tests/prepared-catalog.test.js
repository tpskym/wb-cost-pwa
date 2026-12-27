import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareCatalog,catalogRead} from '../prepared-catalog.js'
import {validateRead} from '../relay-policy.js'
import {readAllWBCards} from '../marketplace-api.js'
import {loadWarehouseStocks} from '../warehouse-stocks.js'

const today='2026-01-02',keys={wbToken:'fixture',ozonClient:'42',ozonKey:'fixture'}
const access=(market,store)=>(op,body={})=>catalogRead({kind:'market',market,op,body},k=>store.get(k))
const service=({market,op,body:b})=>{
 if(market==='wb')return {
  list:{cards:[{vendorCode:'sample',nmID:91,subjectID:8,sizes:[{chrtID:5,skus:['0123456789']}]}],cursor:{total:1}},
  pricesAll:{data:{listGoods:[{nmID:91,discount:20}]}},warehouses:[{id:7,name:'Тест'}],
  stocks:{stocks:[{chrtId:5,amount:8}]},warehouseReport:{data:{items:[{nmId:91,chrtId:5,quantity:3}]}},
  errors:{data:[]},commission:{report:[{subjectID:8}]},categories:{data:[{subjectID:8,subjectName:'Тест'}]},
  attributes:{data:[{charcID:88}]}
 }[op]
 const item={offer_id:'sample',product_id:22,sku:42,id:22,description_category_id:5,type_id:9}
 return {
  list:{result:{items:[item]}},info:{items:[item]},details:{result:[item]},
  stocks:{items:[{...item,stocks:[]}]},prices:{items:[{...item,price:{price:150}}]},
  quality:{products:[{sku:42,rating:100}]},warehouses:{warehouses:[{warehouse_id:3}]},
  warehouseFbs:{products:[{offer_id:'sample',warehouse_id:3,free_stock:5,reserved:2}]},
  warehouseFbo:{items:[{offer_id:'sample',warehouse_name:'А',available_stock_count:4}]},
  pictures:{items:[{product_id:22,images:[]}]},roles:{roles:[]},
  categories:{result:[{description_category_id:5}]},
  attributes:{result:[{name:'Тип',id:10,dictionary_id:777}]},
  values:{result:[{id:9,value:'Образец'}],has_next:false}
 }[op]
}
function fixture(){
 const store=new Map(),errors=[],calls=[]
 let time=Date.parse(today)
 const prepare=(read=service)=>prepareCatalog({keys,today,previous:store.get('catalog-index'),now:()=>time,
   call:async req=>{validateRead(req);calls.push(req.op);return read(req)},pause:async()=>{},
   save:async (k,data)=>store.set(k,structuredClone(data)),load:async k=>store.get(k),
   onError:(m,o)=>errors.push(m+'-'+o)})
 return {prepare,advance:minutes=>{time+=minutes*60000},store,errors,calls}
}
test('prepared WB and Ozon serve indexes, prices, catalogs, warehouses and dictionaries without client requests',async()=>{
 const {prepare,store,errors}=fixture()
 const products=await prepare()
 assert.deepEqual(errors,[])
 assert.deepEqual(products,[{sku:'sample',nmId:91,ozonId:'22',ozonSku:'42'}])
 const wb=access('wb',store),oz=access('ozon',store)
 assert.equal((await readAllWBCards(wb,'0123456789'))[0].vendorCode,'sample')
 assert.equal((await wb('prices',{nmID:91})).data.listGoods[0].discount,20)
 assert.equal((await wb('categories',{name:'тест'})).data.length,1)
 assert.equal((await wb('attributes',{subjectID:8})).data[0].charcID,88)
 assert.equal((await oz('info',{sku:['42']})).items[0].offer_id,'sample')
 assert.equal((await oz('info',{product_id:[777]})).items.length,0)
 assert.equal((await oz('prices',{filter:{offer_id:['sample']}})).items[0].price.price,150)
 assert.equal((await oz('details',{filter:{offer_id:['sample']}})).result[0].type_id,9)
 assert.equal((await oz('quality',{skus:['42']})).products[0].rating,100)
 assert.equal((await oz('searchValues',{description_category_id:5,type_id:9,attribute_id:10,value:'образ'})).result[0].id,9)
 assert.equal(await oz('values',{description_category_id:5,type_id:9,attribute_id:999}),null)
 for(const [kind,request,available] of [['wb-fbs',wb,8],['wb-fbw',wb,3],['ozon-fbs',oz,5],['ozon-fbo',oz,4]]){
  const rows=await loadWarehouseStocks(kind,request,{wait:async()=>{}})
  assert.equal(rows[0].available,available)
 }
 assert.equal(await wb('setPrice'),undefined)
 assert.equal(await oz('status'),undefined)
 assert.equal(await wb('stocks',{warehouseId:55,chrtIds:[1]}),null)
})
test('cadence, quota and invalid batches keep prior verified data',async()=>{
 const {prepare,advance,store,calls,errors}=fixture()
 const original=await prepare(),n=calls.length,before=structuredClone(store.get('catalog-ozon-prices'))
 advance(15)
 assert.deepEqual(await prepare(),original)
 assert.equal(calls.length,n)
 advance(15)
 await prepare(req=>req.market==='ozon'&&req.op==='prices'?{}:service(req))
 assert.deepEqual(errors,['ozon-prices'])
 assert.deepEqual(store.get('catalog-ozon-prices'),before)
 assert.ok(!calls.slice(n).includes('list'))
 advance(120)
 await prepare(()=>{throw Object.assign(Error('quota'),{status:429})})
 assert.deepEqual(store.get('catalog-index').products,original)
 assert.equal(calls.filter(k=>k==='list').length,4)
 await assert.rejects(prepare(()=>{throw Object.assign(Error('limit'),{code:'budget'})}),/limit/)
})
test('all pages are exposed, repeated page tokens do not replace the catalog',async()=>{
 const {prepare,advance,store,errors}=fixture()
 const cards=Array.from({length:100},(_,i)=>({vendorCode:'wb'+i,nmID:i+1}))
 const batch={cards,cursor:{total:100,nmID:100,updatedAt:'test'}}
 const read=req=>req.market==='wb'&&req.op==='list'?(req.body.settings.cursor.nmID?service(req):batch):service(req)
 await prepare(read)
 assert.equal((await readAllWBCards(access('wb',store))).length,101)
 advance(130)
 await prepare(req=>req.market==='wb'&&req.op==='list'?batch:service(req))
 assert.ok(errors.includes('wb-list'))
 assert.equal((await readAllWBCards(access('wb',store))).length,101)
})
