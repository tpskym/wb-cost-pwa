// Fixed report names keep the document count independent of searches and SKUs.
// All arguments to call() are generated on the Mac. Local filtering never sends
// a query to the marketplace or writes a document on a client.
const minute=60000
const text=x=>String(x??'').trim()
const num=x=>/^\d+$/.test(text(x))&&Number(x)>0
const name=(market,op)=>'catalog-'+market+'-'+op
const all=(rows,step=100)=>Array.from({length:Math.ceil(rows.length/step)},(_,i)=>rows.slice(i*step,(i+1)*step))
const list=a=>{if(!Array.isArray(a))throw Error('Неполный ответ каталога');return a}
const select=(values,key)=>!values?.length||values.some(v=>text(v)===text(key))
const unique=values=>[...new Set(values)]
const items=d=>list(d.items??d.result?.items)
const offers=rows=>unique(rows.map(x=>text(x.offer_id)).filter(Boolean))
const ozFilter=offer_id=>({filter:{offer_id,visibility:'ALL'},limit:100})
async function pages(next){
 const seen=new Set(),rows=[]
 let cursor
 for(let page=0;page<50;page++){
  const [values,more,after]=await next(cursor,page)
  rows.push(...list(values))
  if(!more)return rows
  if(!after||seen.has(JSON.stringify(after)))break
  cursor=after
  seen.add(JSON.stringify(after))
 }
 throw Error('Неполная выдача справочника')
}
async function batches(ids,read,size=100){
 const rows=[]
 for(const batch of all(ids,size))rows.push(...list(await read(batch)))
 return rows
}
const idsFor=row=>[row.description_category_id,row.type_id]
const categoryKey=(market,row)=>market==='wb'?text(row.subjectID):idsFor(row).map(text).join('-')
const choose=(arr,field,values)=>list(arr).filter(r=>select(values,r[field]))

export async function prepareCatalog({keys,today,call,save,load,previous,now=Date.now,
 pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onError=()=>{}}){
 const time=now(),at={...previous?.atByReport},products=new Map()
 let dirty=false
 const catalogs={}
 const add=(sku,obj)=>{if(text(sku))products.set(text(sku),{...products.get(text(sku)),sku:text(sku),...obj})}
 async function prepare(market){
  const wb=market==='wb'
  let attempts=0,stopped=false
  async function ask(op,body={}){
   if(stopped||attempts>=120)throw Error('Ожидание нового цикла')
   if(attempts++)await pause(op==='warehouseFbo'?1100:wb?750:350)
   try{return await call({kind:'market',market,op,body})}
   catch(e){if(e?.status===429||e?.status===401)stopped=true;throw e}
  }
  async function report(op,minutes,read){
   const id=name(market,op),fresh=at[id]>0&&time>=at[id]&&time-at[id]<minutes*minute
   if(!fresh&&!stopped){
    try{
     const rows=await read()
     if(rows===undefined)throw Error('Пустой ответ')
     await save(id,{at:time,today,rows})
     at[id]=time;dirty=true
     return rows
    }catch(error){
     if(error?.code==='budget')throw error
     onError(market,op)
    }
   }
   return (await load(id))?.rows
  }
  const cards=await report('list',120,()=>pages(async cursor=>{
   if(wb){
    const d=await ask('list',{settings:{sort:{ascending:true},filter:{withPhoto:-1},cursor:{limit:100,...cursor}}})
    const after=d.cursor?.updatedAt&&d.cursor?.nmID?{updatedAt:d.cursor.updatedAt,nmID:d.cursor.nmID}:null
    return [d.cards,d.cursor?.total>=100||(!d.cursor&&d.cards?.length>=100),after]
   }
   const d=await ask('list',{filter:{visibility:'ALL'},limit:100,last_id:cursor||''})
   return [items(d),items(d).length>=100,(d.result??d).last_id]
  }))
  if(!Array.isArray(cards))return
  catalogs[market]=cards
  let metadata=cards
  if(wb){
   for(const c of cards)if(num(c.nmID))add(c.vendorCode,{nmId:Number(c.nmID)})
   await report('pricesAll',30,()=>pages(async(_,i)=>{
    const rows=list((await ask('pricesAll',{offset:i*1000})).data?.listGoods)
    return [rows,rows.length>=1000,rows.at(-1)?.nmID]
   }))
   const warehouses=await report('warehouses',30,async()=>list(await ask('warehouses')))
   const ids=unique(cards.flatMap(c=>c.sizes||[]).map(s=>Number(s.chrtID)).filter(num))
   if(warehouses)await report('stocks',30,async()=>{
    const result={}
    for(const w of warehouses){
     if(!num(w.id))throw Error('Нет номера склада')
     result[w.id]=await batches(ids,async chrtIds=>(await ask('stocks',{warehouseId:Number(w.id),chrtIds})).stocks,1000)
    }
    return result
   })
   await report('warehouseReport',30,async()=>{
    const rows=list((await ask('warehouseReport',{offset:0,limit:250000})).data?.items)
    if(rows.length>=250000)throw Error('Не все склады')
    return rows
   })
   await report('errors',120,()=>pages(async cursor=>{
    const d=await ask('errors',{order:{ascending:true},cursor:{limit:100,...cursor}})
    const rows=list(Array.isArray(d.data)?d.data:d.data?.items??d.items)
    const next=d.cursor||d.data?.cursor
    return [rows,rows.length>=100,next?.batchUUID&&next?.updatedAt?{updatedAt:next.updatedAt,batchUUID:next.batchUUID}:null]
   }))
   await report('commission',1440,async()=>list((await ask('commission')).report))
   await report('categories',1440,()=>pages(async(_,i)=>{
    const rows=list((await ask('categories',{offset:i*1000})).data)
    return [rows,rows.length>=1000,rows.at(-1)?.subjectID]
   }))
  }else{
   const ids=offers(cards)
   const info=await report('info',120,()=>batches(ids,async offer_id=>items(await ask('info',{offer_id,product_id:[],sku:[]}))))
   const byOffer=new Map((info||[]).map(x=>[x.offer_id,x]))
   for(const c of cards){
    const item=byOffer.get(c.offer_id),ozonId=item?.id||item?.product_id||c.product_id
    add(c.offer_id,{...(num(ozonId)?{ozonId:text(ozonId)}:{}),...(num(item?.sku)?{ozonSku:text(item.sku)}:{})})
   }
   const skus=unique((info||[]).map(x=>text(x.sku)).filter(num))
   for(const op of ['prices','stocks'])await report(op,30,()=>batches(ids,async batch=>items(await ask(op,{...ozFilter(batch),cursor:''}))))
   await report('warehouses',30,()=>pages(async cursor=>{
    const d=await ask('warehouses',{limit:200,cursor:cursor||''})
    return [d.warehouses||d.result?.warehouses,d.has_next,d.cursor]
   }))
   const active=offers(cards.filter(c=>!c.archived&&!c.is_archived))
   await report('warehouseFbs',30,()=>batches(active,offer_id=>pages(async cursor=>{
    const d=await ask('warehouseFbs',{offer_id,limit:1000,cursor:cursor||''})
    return [d.products,d.has_next,d.cursor]
   })))
   if(skus.length){
    await report('warehouseFbo',30,()=>batches(skus,async batch=>{
     let rows
     try{rows=list((await ask('warehouseFbo',{skus:batch})).items)}
     catch(e){
      if(!(e.status>=500)||batch.length<2)throw e
      await pause(2500)
      rows=await batches(batch,async part=>list((await ask('warehouseFbo',{skus:part})).items),Math.ceil(batch.length/2))
     }
     return rows.map(r=>({...r,sku:r.sku||byOffer.get(r.offer_id)?.sku}))
    }))
    await report('quality',120,()=>batches(skus,async batch=>(await ask('quality',{skus:batch})).products))
   }
   const details=await report('details',120,()=>batches(ids,async batch=>{
    const d=await ask('details',ozFilter(batch))
    return d.result?.items??d.result
   }))
   metadata=details||info||[]
   const pids=unique(cards.map(x=>text(x.product_id||byOffer.get(x.offer_id)?.id)).filter(num))
   if(pids.length)await report('pictures',120,()=>batches(pids,async product_id=>items(await ask('pictures',{product_id}))))
   await report('roles',1440,()=>ask('roles'))
   await report('categories',1440,async()=>list((await ask('categories',{language:'DEFAULT'})).result))
  }
  const cats=new Map(metadata.filter(c=>wb?num(c.subjectID):idsFor(c).every(num)).map(c=>[categoryKey(market,c),c]))
  if(cats.size)await report('attributes',1440,async()=>{
   const out={}
   for(const [id,c] of cats){
    const d=await ask('attributes',wb?{subjectID:Number(c.subjectID)}:{description_category_id:Number(c.description_category_id),type_id:Number(c.type_id),language:'DEFAULT'})
    const rows=list(wb?d.data:d.result)
    const attr={rows}
    if(!wb){
     const type=rows.find(r=>text(r.name).toLowerCase()==='тип'&&num(r.id)&&num(r.dictionary_id))
     if(type){
      attr.type=type.id
      attr.values=await pages(async last=>{
       const d=await ask('values',{attribute_id:type.id,description_category_id:Number(c.description_category_id),type_id:Number(c.type_id),language:'DEFAULT',limit:100,last_value_id:last||0})
       const arr=list(d.result)
       return [arr,d.has_next,arr.at(-1)?.id]
      })
     }
    }
    out[id]=attr
   }
   return out
  })
 }
 if(keys.wbToken)await prepare('wb')
 if(keys.ozonClient&&keys.ozonKey)await prepare('ozon')
 for(const p of previous?.products||[]){
  if(keys.wbToken&&!catalogs.wb&&p.nmId)add(p.sku,{nmId:p.nmId})
  if(keys.ozonClient&&!catalogs.ozon&&p.ozonId)add(p.sku,{ozonId:p.ozonId,ozonSku:p.ozonSku})
 }
 const rows=[...products.values()]
 if(dirty)await save('catalog-index',{at:time,today,atByReport:at,products:rows})
 return rows
}
const supported={
 wb:'list prices pricesAll warehouses stocks warehouseReport categories attributes commission errors',
 ozon:'list prices warehouses stocks warehouseFbs warehouseFbo quality pictures roles info details categories attributes values searchValues'
}
function cursorIndex(value){
 if(!value)return 0
 if(!/^prepared-\d+$/.test(value))throw Error('Каталог обновился. Начните со страницы 1.')
 return Number(value.slice(9))
}
function offset(value){
 const n=Number(value)||0
 if(!Number.isSafeInteger(n)||n<0)throw Error('Неверный номер страницы')
 return n
}
const lower=s=>text(s).toLocaleLowerCase('ru').replace(/ё/g,'е')
function wbPage(rows,body){
 const query=lower(body.settings?.filter?.textSearch)
 const found=query?rows.filter(c=>[c.nmID,c.vendorCode,c.title,c.brand,...(c.sizes||[]).flatMap(s=>s.skus||[])].some(value=>lower(value).includes(query))):rows
 const cursor=body.settings?.cursor,start=cursorIndex(cursor?.updatedAt)
 const cards=found.slice(start,start+(offset(cursor?.limit)||100))
 return {cards,cursor:{total:cards.length,nmID:cards.at(-1)?.nmID,updatedAt:'prepared-'+(start+cards.length)}}
}
export async function catalogRead({kind,market,op,body:b={}},get){
 if(kind!=='market'||!Object.hasOwn(supported,market)||!supported[market].split(' ').includes(op))return undefined
 const wb=market==='wb'
 const source=wb&&op==='prices'?'pricesAll':['searchValues','values'].includes(op)?'attributes':op
 const data=await get(name(market,source))
 if(data?.rows==null)return null
 const rows=data.rows
 if(source==='attributes'){
  const group=rows[categoryKey(market,b)]
  if(!Array.isArray(group?.rows))return null
  if(op==='attributes')return wb?{data:group.rows}:{result:group.rows}
  if(!group.values||text(group.type)!==text(b.attribute_id))return null
  const values=op==='searchValues'?group.values.filter(r=>lower(r.value).includes(lower(b.value))):group.values
  const idx=b.last_value_id?values.findIndex(r=>text(r.id)===text(b.last_value_id))+1:0
  if(b.last_value_id&&!idx)return null
  const result=values.slice(idx,idx+(offset(b.limit)||100))
  return {result,has_next:idx+result.length<values.length}
 }
 if(wb){
  if(op==='list')return wbPage(rows,b)
  if(op==='commission')return {report:rows}
  if(op==='warehouses')return rows
  if(op==='stocks'){
   const stock=rows[b.warehouseId]
   if(!Array.isArray(stock))return null
   return {stocks:stock.filter(x=>select(b.chrtIds,x.chrtId??x.chrtID))}
  }
  if(op==='prices')return {data:{listGoods:choose(rows,'nmID',[b.nmID])}}
  if(op==='pricesAll')return {data:{listGoods:rows.slice(offset(b.offset),offset(b.offset)+1000)}}
  if(op==='warehouseReport')return {data:{items:rows.slice(offset(b.offset),offset(b.offset)+(offset(b.limit)||250000))}}
  if(op==='categories'){
   const selected=b.name?rows.filter(c=>lower(c.subjectName).includes(lower(b.name))):rows
   return {data:selected.slice(offset(b.offset),offset(b.offset)+1000)}
  }
  if(op==='errors'){
   const i=cursorIndex(b.cursor?.updatedAt),data=rows.slice(i,i+100)
   return {data,cursor:{updatedAt:'prepared-'+(i+data.length),batchUUID:'batch-'+(i+data.length)}}
  }
 }
 if(op==='roles')return rows
 if(op==='categories')return {result:rows}
 if(op==='info')return {items:rows.filter(r=>select(b.offer_id,r.offer_id)&&select(b.sku,r.sku)&&select(b.product_id,r.id??r.product_id))}
 if(op==='pictures')return {items:choose(rows,'product_id',b.product_id)}
 if(op==='warehouseFbo')return {items:choose(rows,'sku',b.skus)}
 if(op==='quality')return {products:choose(rows,'sku',b.skus)}
 if(op==='warehouseFbs'||op==='warehouses'){
  const data=op==='warehouses'?rows:choose(rows,'offer_id',b.offer_id)
  const start=cursorIndex(b.cursor),batch=data.slice(start,start+(offset(b.limit)||1000)),end=start+batch.length
  return {[op==='warehouses'?'warehouses':'products']:batch,has_next:end<data.length,cursor:'prepared-'+end}
 }
 const filter=b.filter||{}
 const selected=rows.filter(r=>select(filter.offer_id,r.offer_id)&&select(filter.product_id,r.product_id??r.id))
 const start=cursorIndex(b.last_id||b.cursor),batch=selected.slice(start,start+(offset(b.limit)||100))
 const next='prepared-'+(start+batch.length)
 if(op==='list')return {result:{items:batch,last_id:next,total:selected.length}}
 if(op==='details')return {result:batch,total:selected.length,last_id:next}
 return {items:batch,total:selected.length,cursor:next}
}
