// Keep the register on this Mac. A physical return (including a refusal)
// never creates a financial reversal. Only signed accruals can do that.
const text=value=>typeof value==='string'?value.trim():Number.isSafeInteger(value)?String(value):''
const number=value=>/^\d+-\d+-\d+$/.test(text(value))?text(value):''
const valid=ok=>{if(!ok)throw Error('returns format')}

export async function fetchReturns(keys,request=fetch){
 const entries=new Map(),seen=new Set()
 let last_id=0
 const signal=AbortSignal.timeout(12000)
 for(let page=0;page<50;page++){
  const res=await request('https://api-seller.ozon.ru/v1/returns/list',{
   method:'POST',redirect:'error',signal,
   headers:{'Client-Id':keys.ozonClient,'Api-Key':keys.ozonKey,'Content-Type':'application/json'},
   body:JSON.stringify({filter:{},limit:500,last_id})
  })
  if(!res.ok)throw Object.assign(Error('returns'),{status:res.status})
  const data=await res.json()
  valid(Array.isArray(data?.returns)&&typeof data.has_next==='boolean')
  for(const row of data.returns){
   const id=text(row?.id),posting=number(row?.posting_number),sku=text(row?.product?.sku)
   const quantity=Number(row?.product?.quantity)
   valid(/^\d+$/.test(id)&&Number.isSafeInteger(+id)&&+id>0)
   if(!posting||!sku||!Number.isSafeInteger(quantity)||quantity<=0)continue
   const item={id,posting,sku,quantity,article:text(row.product.offer_id)}
   valid(!entries.has(id)||JSON.stringify(entries.get(id))===JSON.stringify(item))
   entries.set(id,item)
  }
  if(!data.has_next)return [...entries.values()]
  last_id=Number(data.returns.at(-1)?.id)
  valid(Number.isSafeInteger(last_id)&&last_id>0&&!seen.has(last_id))
  seen.add(last_id)
 }
 throw Error('returns limit')
}

export function returnIndex(rows=[]){
 const index=new Map()
 for(const row of rows){
  const key=row.posting+'|'+row.sku
  const old=index.get(key)
  index.set(key,old?{quantity:old.quantity+row.quantity,article:row.article===old.article?row.article:''}:row)
 }
 return index
}

export function linkAccruals(data,index){
 for(const row of data.accruals??[]){
  const p=row.posting
  if(!Array.isArray(p?.products))continue
  const unit=number(row.unit_number)
  const direct=text(p.posting_number)||text(p.number)
  // unit_number can also be a service/contract identifier on non-posting rows.
  if(!direct&&unit&&(!row.accrued_category||row.accrued_category==='POSTING'))p.posting_number=unit
  const posting=direct||p.posting_number
  if(!posting)continue
  for(const item of p.products){
   const single=p.products.length===1
   const sku=text(item.sku??(single?row.sku:null))
   const match=index.get(posting+'|'+sku)
   if(!match||!item.commission)continue
   const quantity=Math.abs(Number(item.quantity??(single?row.quantity:null)))
   if(!text(item.offer_id)&&match.article&&quantity>0&&quantity<=match.quantity)item.offer_id=match.article
  }
 }
 return data
}

// Old push IDs lacked the shipment and sometimes the article. Preserve
// their delivery watermark and any pending recipient acknowledgements.
export function upgradeWatch(watch,days){
 if(!watch?.days)return
 for(const day of days){
  const slot='ozon:'+day.date
  if(!watch.days[slot])continue
  const seen=new Map(watch.days[slot])
  for(const item of day.buyouts){
   if(!item.accrualId)continue
   const key=JSON.stringify([item.accrualId,item.posting,item.sku,item.article])
   for(const old of seen.keys()){
    if(old===key)continue
    let parts
    try{parts=JSON.parse(old)}catch{continue}
    if(!Array.isArray(parts)||parts[0]!==item.accrualId||parts[2]!==item.sku)continue
    if(!item.sku&&parts[3]!==item.article)continue
    if(parts[1]&&item.posting&&parts[1]!==item.posting)continue
    seen.set(key,Math.max(seen.get(key)||0,seen.get(old)))
    for(const entry of watch.queue??[])if(entry.market==='ozon'&&entry.date===day.date&&entry.sale===old)entry.sale=key
   }
  }
  watch.days[slot]=[...seen]
 }
}
