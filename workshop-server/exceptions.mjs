import {createHash} from 'node:crypto'

const hour=3600000,day=24*hour
const hash=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const msk=ms=>new Date(ms+3*hour).toISOString().slice(0,10)
const stamp=time=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(time)?time:time+'+03:00')
const iso=time=>{
 const ms=time?stamp(time):NaN
 return Number.isFinite(ms)?new Date(ms).toISOString():''
}
const cancelStatuses=new Set(['cancelled','canceled','cancel','cancel_carrier','canceled_by_client',
 'declined_by_client','defect','canceled_by_carrier','not_accepted','posting_canceled','isCancel=true'])
const wbId=row=>row.source==='wb-fbs'?row.wbRid||'fbs:'+row.orderId:row.orderId

// Only successful reads of the fast worker count as observations. The first
// complete response per feed after installation or an outage seeds its cursor.
export function exceptionCycle(db,now){
 const orders=new Map(),reports=new Map()
 const yesterday=msk(now-day),today=msk(now)
 const watch=db.exceptionWatch??={last:{},seen:{},queue:[]}
 watch.queue=watch.queue.filter(e=>now-e.at<hour)
 for(const [key,value] of Object.entries(watch.seen))if(now-value.at>8*day)delete watch.seen[key]
 function observe(feed){
  const previous=watch.last[feed]
  watch.last[feed]=now
  return !!previous&&now>=previous&&now-previous<hour
 }
 const count=(source,key)=>watch.seen[hash(source,key)]?.quantity||0
 const product=(posting,sku,article)=>posting&&(sku||article)?JSON.stringify([posting,sku||'article:'+article]):null
 function record(source,key,through,active,lines,lookup){
  const cursor=hash(source,key)
  const prior=watch.seen[cursor]?.quantity||0
  watch.seen[cursor]={at:now,quantity:Math.max(prior,through)}
  if(!active||through<=prior)return
  const id=hash(source,key,through)
  for(const line of lines)line.orderedAt=iso(line.orderedAt)
  watch.queue.push({key:source+':'+id,source,id,at:now,lines,lookup})
 }
 function finish(){
  const history=market=>db.orderSnapshots.filter(s=>s.source.startsWith(market+'-')).flatMap(s=>s.rows)
  const wb=new Map(history('wb').map(row=>[wbId(row),row]))
  const ozon=history('ozon')

  if(reports.has('wb')){
   const active=observe('wb-sales')
   for(const sale of reports.get('wb')){
    if(!/^R./.test(sale.saleID))continue
    // Mark cancellation as covered even during faster FBS ticks without sales.
    if(sale.srid)record('wb-cancel',sale.srid,1,false)
    const time=stamp(sale.date)
    if(!Number.isFinite(time)||msk(time)<yesterday||msk(time)>today)continue
    const order=wb.get(sale.srid)
    const sku=sale.supplierArticle||order?.sku||''
    const price=Number(sale.finishedPrice)
    record('wb-return',sale.saleID,1,active,[{
     sku,name:order?.name||sale.subject||sku,imageUrl:order?.imageUrl,quantity:1,
     price:order?.price??(Number.isFinite(price)&&price!==0?Math.abs(price):null),
     currency:order?.currency||'RUB',orderedAt:order?.orderedAt||sale.date
    }],sku?undefined:{market:'wb',sale:String(sale.saleID)})
   }
  }
  // An hourly refresh of yesterday must not reset its baseline on each pass.
  // Today is the heartbeat. Yesterday is only eligible once it has been seen.
  const continuous=reports.has(today)&&observe('ozon')
  for(const date of [yesterday,today]){
   if(!reports.has(date))continue
   const active=continuous&&(date===today||watch.dates?.includes(date))
   const groups=new Map()
   for(const item of reports.get(date)){
    if(!item.accrualId||!Number.isSafeInteger(item.quantity)||item.quantity<1)continue
    // The returns registry can later add an article or shipment identifier.
    const key=JSON.stringify([item.accrualId,item.sku||item.article])
    const group=groups.get(key)??{...item,quantity:0,paid:0}
    group.quantity+=item.quantity
    group.paid+=item.paid
    groups.set(key,group)
   }
   for(const [key,item] of groups){
    const seen=count('ozon-return',key)
    let quantity=item.quantity-seen
    const matches=item.posting?ozon.filter(row=>row.orderId===item.posting&&
      (!item.sku||!row.ozonSku||String(row.ozonSku)===item.sku)&&
      (!item.article||item.article===row.sku)):[]
    const order=matches.length===1?matches[0]:null
    const sku=item.article||order?.sku||''
    if(order&&item.quantity>=order.quantity&&ozon.filter(row=>row.orderId===item.posting).length===1)
     record('ozon-cancel',item.posting,1,false)
    if(quantity<=0)continue
    // Each accrual advances once. A warehouse notice may have covered some
    // or all of these units already, including several partial reversals.
    const ref=product(item.posting,item.sku||order?.ozonSku,sku)
    if(ref){
     const through=count('ozon-paid',ref)+quantity
     record('ozon-paid',ref,through,false)
     quantity=Math.min(quantity,through-count('ozon-warehouse',ref))
     if(quantity<=0){
      record('ozon-return',key,item.quantity,false)
      continue
     }
    }
    const reportTotal=Number.isSafeInteger(item.paid)&&item.paid>0?Math.round(item.paid*quantity/item.quantity)/100:null
    record('ozon-return',key,item.quantity,active,[{
     sku,name:order?.name||sku,imageUrl:order?.imageUrl,quantity,
     price:order?.price??(reportTotal===null?null:reportTotal/quantity),
     currency:order?.currency||'RUB',orderedAt:order?.orderedAt||'',
     fromReport:order?.price==null,reportTotal
    }],sku||!item.sku?undefined:{market:'ozon',item:{sku:item.sku}})
   }
  }
  if(reports.has(today)){
   const dates=continuous?watch.dates??[]:[]
   watch.dates=[...new Set([...dates,...reports.keys()])].filter(d=>d===today||d===yesterday)
  }
  for(const [source,rows] of orders){
   const active=observe(source)
   const market=source.split('-')[0]
   const groups=new Map()
   for(const row of rows){
    const states=row.rawStatus.split(' / ')
    if(!states.some(s=>cancelStatuses.has(s)||s==='posting_returned_to_warehouse'))continue
    // An assembly id is available before WB attaches its statistics rid.
    const id=source==='wb-fbs'?'fbs:'+row.orderId:row.orderId
    if(!groups.has(id))groups.set(id,[])
    groups.get(id).push(row)
   }
   for(const [id,rows] of groups){
    const lines=rows.map(({sku,name,imageUrl,quantity,price,currency,orderedAt,eventAt})=>
     ({sku,name,imageUrl,quantity,price,currency,orderedAt:orderedAt||eventAt}))
    if(market==='ozon'&&rows.some(r=>r.rawStatus.split(' / ').includes('posting_returned_to_warehouse'))){
     const uncovered=[]
     for(const [i,row] of rows.entries()){
      const ref=product(id,row.ozonSku,row.sku)
      const quantity=row.quantity-Math.max(count('ozon-paid',ref),count('ozon-warehouse',ref))
      if(ref)record('ozon-warehouse',ref,row.quantity,false)
      if(quantity>0)uncovered.push({...lines[i],quantity})
     }
     // A later logistics substatus on a previously notified cancellation
     // does not generate another alert. A return wins on first observation.
     record('ozon-return',['warehouse',id],1,active&&uncovered.length&&!count('ozon-cancel',id),uncovered)
     record('ozon-cancel',id,1,false)
     continue
    }
    const rid=source==='wb-fbs'&&rows[0].wbRid
    record(market+'-cancel',id,1,active&&!(rid&&count('wb-cancel',rid)),lines)
    if(rid)record('wb-cancel',rid,1,false)
   }
  }
  return watch.queue
 }
 return {orders,reports,finish}
}
