import {collectBuyouts,financeReports} from 'pwa/daily-finance.js'
import {dayKey} from 'pwa/ozon-analytics.js'
import {shiftDay} from 'pwa/ozon-promotion.js'

// The driver already wakes at 2 min by day, 20 min at night. Keep the more
// expensive Statistics calls on a separate persistent clock across restarts.
export function nextStatistics(ms){
 const midnight=Date.parse(dayKey(new Date(ms))+'T00:00:00+03:00')
 const morning=midnight+7*3600000
 return ms<morning?Math.min(morning,ms+1200000):ms+600000
}
const report='date lastChangeDate nmId barcode warehouseName warehouseType supplierArticle subject totalPrice discountPercent spp finishedPrice priceWithDisc srid isCancel cancelDate saleID forPay'
const fields={
 wbReportOrders:report,wbReportSales:report,
 wbOrders:'id article createdAt nmId rid convertedPrice price convertedCurrencyCode currencyCode',
 wbStatuses:'id supplierStatus wbStatus',
 normalized:'id source orderId sku ozonSku name orderedAt dateLabel eventAt shipmentAt quantity price sellerPrice currency wbRid status substatus rawStatus warehouseType buyoutByMarketplace',
 day:'date updatedAt count total credited held buyoutRevenue breakdownVersion',
 item:'sku article posting quantity accrualId paid sellerAmount calculated points'
}
const masks=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.split(' ')]))
function pick(row,keys){
 const selected={}
 for(const key of keys){
  const value=row[key]
  if(value===null||typeof value==='boolean'||typeof value==='string'||Number.isFinite(value))selected[key]=value
 }
 return selected
}
function dayRecord(day){
 return {...pick(day,masks.day),
  buyouts:day.buyouts.map(row=>pick(row,masks.item)),
  refunds:day.refunds.map(row=>pick(row,masks.item)),
  rows:day.rows.map(row=>pick(row,['group','label','amount']))}
}
const photo=url=>{
 try{
  const u=new URL(url)
  if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/\.(?:ozone\.ru|wbbasket\.ru|wbstatic\.net|wb\.ru|wildberries\.ru)$/i.test(u.hostname))
   return u.origin+u.pathname
 }catch{}
}
export function liveWindow(db,today){
 const from=shiftDay(today,-6)
 const previous=db.live?.version===1?db.live:{}
 const parts=previous.parts??{},errors=previous.errors??{}
 const covers=part=>part&&part.to>=from&&part.to<=today
 for(const [id,part] of Object.entries(parts))if(!covers(part))delete parts[id]
 const images=new Map()
 for(const id of ['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo']){
  for(const row of parts[id]?.rows??[]){
   const url=photo(row.imageUrl)
   if(url&&row.sku)images.set(id.split('-')[0]+':'+row.sku,url)
  }
 }
 function commit(id,rows){
  const keys=masks[id]??masks.normalized
  parts[id]={from,to:today,at:Date.now(),rows:rows.map(row=>pick(row,keys))}
  delete errors[id]
 }
 function fail(ids,e){
  for(const id of ids)errors[id]=e.wait?429:Number.isInteger(e.status)?e.status:503
 }
 const retained=(parts.ozonDays?.rows??[]).filter(day=>day.date>=from&&day.date<=today)
 const days=new Map(retained.map(day=>[day.date,day]))
 function commitDays(){
  if(!days.size)return
  const rows=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date))
  parts.ozonDays={from:rows[0].date,to:rows.at(-1).date,at:Math.max(...rows.map(d=>Date.parse(d.updatedAt))),rows}
 }
 commitDays()
 function saveDay(day){
  days.set(day.date,dayRecord(day))
  commitDays()
 }
 function snapshot(events){
  for(const event of events)for(const line of event.lines){
   const url=photo(line.imageUrl)
   if(url&&line.sku)images.set(event.source.split('-')[0]+':'+line.sku,url)
  }
  for(const id of ['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo']){
   for(const row of parts[id]?.rows??[]){
    const url=images.get(id.split('-')[0]+':'+row.sku)
    if(url)row.imageUrl=url
   }
  }
  return {version:1,at:Date.now(),from,today,parts,errors}
 }
 return {from,parts,errors,days,saveDay,commit,fail,snapshot}
}
function orderDay(row){
 if(!row.orderedAt)return
 const when=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(row.orderedAt)?row.orderedAt:row.orderedAt+'+03:00')
 if(Number.isFinite(when))return dayKey(new Date(when))
}
export function pushSummary(snapshot,db,keys){
 const {at,today,parts,errors}=snapshot
 const dates=[today,shiftDay(today,-1)]
 const good=(id,date)=>parts[id]?.from<=date&&parts[id].to>=date&&!(id in errors)
 const oz=financeReports(db,keys,today).ozon
 const wb=collectBuyouts(parts.wbReportSales?.rows??[],today,dates)
 const days=dates.map(date=>{
  const day={date}
  for(const market of ['wb','ozon']){
   const ids=market==='wb'?['wb-fbs','wb-fbw']:['ozon-fbs','ozon-fbo']
   const value={}
   if(ids.every(id=>good(id,date))){
    const all=ids.flatMap(id=>parts[id].rows).filter(r=>orderDay(r)===date)
    const rows=all.filter(r=>r.dateLabel!=='Начало обработки')
    // Same unit as the Android "created" widget, including later cancellations.
    value.orders=new Set(rows.map(r=>r.source+':'+r.orderId)).size
    const rawOrders=new Set(all.map(r=>r.source+':'+r.orderId)).size
    if(rawOrders!==value.orders)value.rawOrders=rawOrders
    if(rows.every(r=>Number.isFinite(r.price)&&r.currency==='RUB'))
     value.amount=rows.reduce((n,r)=>n+Math.round(r.price*100)*r.quantity,0)/100
   }
   const items=market==='wb'?(good('wbReportSales',date)&&wb?.days.find(d=>d.day===date)?.items)
    :(good('ozonDays',date)&&!oz.get(date)?.needsRefunds&&oz.get(date)?.buyouts)
   if(Array.isArray(items)&&items.every(i=>Number.isSafeInteger(i.quantity)&&i.quantity>0)){
    value.buyouts=items.reduce((n,i)=>n+i.quantity,0)
    if(items.every(i=>Number.isSafeInteger(i.paid)))value.paid=items.reduce((n,i)=>n+i.paid,0)/100
   }
   if(Object.keys(value).length)day[market]=value
  }
  return day
 })
 return {at,days}
}
