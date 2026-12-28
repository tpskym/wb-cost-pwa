// Only the marketplace's regional field may supply a location. Never infer it
// from warehouses, coordinates, names or customer addresses.
export function locationLabel(value){
 if(typeof value!=='string')return
 const text=value.trim()
 if(!text||text.length>100||!/\p{L}/u.test(text)||/[\p{C}<>@/:\\]|\d{5}|(?:^|\s)(?:ул|просп|кв|д|дом|офис|улица|корпус|квартира)(?:\.|\s)/iu.test(text)||
    /^(?:null|undefined|unknown|нет данных|не указан[ао]?|не определ[её]н[ао]?)$/iu.test(text))return
 return text
}

const id=value=>typeof value==='string'?value.trim():''
function set(row,key,value){
 if(value)row[key]=value
 else delete row[key]
}

// WB API orders and the Statistics report have different numeric IDs. Match
// RID/SRID exactly, reject contradictory product or destination information.
export function wbDestinations(reports){
 const entries=new Map()
 for(const rows of reports)for(const r of rows){
  const key=id(r.srid),sku=id(r.supplierArticle),place=locationLabel(r.regionName)
  if(!key)continue
  const old=entries.get(key)
  if(old===null)continue
  if(old&&(sku&&old.sku&&old.sku!==sku||place&&old.place&&old.place!==place))entries.set(key,null)
  else entries.set(key,{sku:sku||old?.sku,place:place||old?.place})
 }
 return (rid,article)=>{
  const entry=entries.get(id(rid))
  if(entry&&(!entry.sku||!id(article)||entry.sku===id(article)))return entry.place
 }
}

// The loader is the account-specific encrypted local reportStore, never HTTP.
export async function archiveDestinations(rows,months,load){
 const reports=[]
 for(const {month} of months)for(const op of ['wbReportOrders','wbReportSales']){
  const doc=await load('orders-'+op+'-'+month)
  if(Array.isArray(doc?.rows))reports.push(doc.rows)
 }
 const wb=wbDestinations(reports)
 for(const {order} of rows)set(order,'regionName',wb(order.rid,order.article))
}

export function assignLiveDestinations(parts,snapshots){
 const wb=wbDestinations([parts.wbReportOrders?.rows??[],parts.wbReportSales?.rows??[]])
 for(const row of parts.wbOrders?.rows??[])set(row,'regionName',wb(row.rid,row.article))
 for(const row of parts['wb-fbs']?.rows??[])set(row,'destination',wb(row.wbRid,row.sku))
 for(const row of parts['wb-fbw']?.rows??[])set(row,'destination',wb(row.orderId,row.sku))

 // Sales may be completed long after orders leave the seven-day live window.
 const postings=new Map()
 for(const source of snapshots){
  if(source.source!=='ozon-fbs'&&source.source!=='ozon-fbo')continue
  for(const row of source.rows){
   const key=id(row.orderId)
   if(!key)continue
   if(!postings.has(key))postings.set(key,[])
   postings.get(key).push(row)
  }
 }
 for(const day of parts.ozonDays?.rows??[])for(const sale of day.buyouts??[]){
  const candidates=postings.get(id(sale.posting))
  const matches=candidates?.filter(r=>{
   const sku=id(sale.sku)&&id(r.ozonSku),article=id(sale.article)&&id(r.sku)
   return (sku||article)&&(!sku||sku===id(sale.sku))&&(!article||article===id(sale.article))
  })
  if(candidates)set(sale,'destination',matches.length===1?locationLabel(matches[0].destination):undefined)
  else set(sale,'destination',id(sale.posting)&&(id(sale.sku)||id(sale.article))?locationLabel(sale.destination):undefined)
 }
}
