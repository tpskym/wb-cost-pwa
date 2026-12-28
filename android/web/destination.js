// Display only the coarse field supplied by the marketplace. Never derive it
// from a warehouse, an address, a product or another shipment of the same SKU.
export function place(value){
 if(typeof value!=='string')return ''
 const text=value.trim()
 if(!text||text.length>100||!/\p{L}/u.test(text)||/[\p{C}<>@/:\\]|\d{5}|(?:^|\s)(?:ул|просп|кв|д|дом|офис|улица|корпус|квартира)(?:\.|\s)/iu.test(text)||
    /^(?:null|undefined|unknown|нет данных|не указан[ао]?|не определ[её]н[ао]?)$/iu.test(text))return ''
 return text
}
export function locationLabel(row){
 const name=place(row?.destination)
 if(!name)return ''
 if(/^ozon(?:-|$)/.test(row.source))return 'Кластер · '+name
 if(/^wb(?:-|$)/.test(row.source))return 'Регион · '+name
 return ''
}
export function appendDestination(parent,rows){
 const labels=new Set(rows.map(locationLabel).filter(Boolean))
 if(labels.size!==1)return
 const el=parent.ownerDocument.createElement('small')
 el.className='order-destination'
 el.textContent=[...labels][0]
 parent.append(el)
}
export function linkedOrder(all,m,item,article){
 if(!item.posting)return
 let match
 for(const r of all){
  if(!r.source.startsWith(m+'-'))continue
  const key=r.source==='wb-fbs'?r.wbRid:r.orderId
  if(!key||String(key)!==String(item.posting))continue
  if(item.article&&r.sku&&item.article!==r.sku)continue
  const bySku=m==='ozon'&&item.sku&&r.ozonSku
  if(bySku?String(item.sku)!==String(r.ozonSku):!article||r.sku!==article)continue
  if(match)return
  match=r
 }
 return match
}
export function carryPlace(updated,old,received){
 const same=old?.source===updated.source&&old.orderId===updated.orderId&&old.sku===updated.sku&&
   (!old.wbRid||!updated.wbRid||old.wbRid===updated.wbRid)&&
   (!old.ozonSku||!updated.ozonSku||String(old.ozonSku)===String(updated.ozonSku))
 const destination=place(received.destination)||(same&&place(old.destination))
 if(destination)return {...updated,destination}
 if(!updated.destination)return updated
 const cleaned={...updated}
 delete cleaned.destination
 return cleaned
}

// A sales row can complement an order with no region, never replace its
// own value. Conflicting sales for one SRID have no usable destination.
export function saleRegions(sales){
 const byId=new Map()
 for(const sale of sales){
  const key=sale.srid
  if(!key||/продавца/i.test(sale.warehouseType||''))continue
  const region=place(sale.regionName),sku=sale.supplierArticle
  const prior=byId.get(key)
  if(prior===null)continue
  if(!sku||prior&&(prior.sku!==sku||region&&prior.region&&prior.region!==region))byId.set(key,null)
  else byId.set(key,{sku,region:region||prior?.region})
 }
 return row=>{
  const sale=byId.get(row.orderId)
  return sale&&sale.sku===row.sku?sale.region:''
 }
}

// A day opened manually may not be in the general order history yet. Keep
// these rows inside the mounted ledger, including earlier days of this visit.
export function ledgerOrders(snapshots,cache,live){
 const lines=new Map()
 function add(source,rows){
  for(const row of rows??[]){
   if(row.source!==source||!row.id)continue
   const key=source+':'+row.id
   const old=lines.get(key)
   lines.set(key,old?carryPlace(row,old,row):row)
  }
 }
 for(const s of snapshots)add(s.source,s.rows)
 for(const day of [...cache.values(),live]){
  for(const source of ['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo'])add(source,day[source]?.rows)
 }
 const lookup=new Map()
 for(const r of lines.values()){
  const posting=r.source==='wb-fbs'?r.wbRid:r.orderId
  if(!posting)continue
  const key=r.source.split('-')[0]+':'+posting
  if(!lookup.has(key))lookup.set(key,[])
  lookup.get(key).push(r)
 }
 return (market,item,article)=>linkedOrder(lookup.get(market+':'+item.posting)||[],market,item,article)
}
