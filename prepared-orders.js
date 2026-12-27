// The Mac prepares these documents on a schedule. The reader below only
// filters complete cached ranges, including when a day legitimately has no rows.
import {validDay,summarizeAccruals,parseAccrualTypes} from './ozon-analytics.js?v=0.2.392'

const hour=3600000,day=24*hour,shift=(d,n)=>new Date(Date.parse(d)+n*day).toISOString().slice(0,10)
const month=d=>d.slice(0,7)
const local=ms=>new Date(ms+3*hour).toISOString().slice(0,10)
const time=value=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(value)?value:value+'+03:00')
const start=d=>time(d+'T00:00:00')
const key=(op,m)=>'orders-'+op+'-'+m
const unavailable=()=>{throw Error('Сервер Mac ещё не подготовил заказы или выкупы за этот период. Сохранённые данные не изменены.')}
function check(value){if(!value)throw Error('Неполный ответ при подготовке истории заказов')}
function months(from,to){
 check(validDay(from)&&validDay(to)&&from<=to&&Date.parse(to)-Date.parse(from)<=731*day)
 const periods=[]
 for(let a=from;a<=to;){
  const next=shift(month(a)+'-01',32).slice(0,7)+'-01'
  periods.push({month:month(a),from:a,to:next>to?to:shift(next,-1)})
  a=next
 }
 return periods
}
function pick(row,fields){
 const out={}
 for(const name of fields.split(' ')){
  const value=row?.[name]
  if(value===null||typeof value==='string'||typeof value==='boolean'||Number.isFinite(value))out[name]=value
 }
 return out
}
const wbFields='date lastChangeDate nmId barcode warehouseName warehouseType supplierArticle subject totalPrice discountPercent spp finishedPrice priceWithDisc srid isCancel cancelDate saleID forPay'
const orderFields='id article createdAt nmId rid convertedPrice price convertedCurrencyCode currencyCode'
const cash=x=>x==null?x:pick(x,'amount currency')
function posting(p){
 check(p?.posting_number&&p.status&&Array.isArray(p.products)&&Number.isFinite(time(p.created_at||p.in_process_at)))
 return {...pick(p,'posting_number order_number order_id status substatus created_at in_process_at shipment_date'),
  financial_data:pick(p.financial_data,'cluster_to'),
  products:p.products.map(r=>({...pick(r,'sku offer_id name quantity currency_code is_marketplace_buyout'),
   price:typeof r.price==='object'?cash(r.price):r.price}))}
}
function accrual(r){
 const fee=f=>({...pick(f,'type_id'),accrued:cash(f.accrued)})
 const out={...pick(r,'date accrual_id sku quantity'),total_amount:cash(r.total_amount)}
 if(r.posting)out.posting={...pick(r.posting,'posting_number number'),products:(r.posting.products||[]).map(p=>{
  const product=pick(p,'sku offer_id quantity')
  if(p.commission){
   product.commission={}
   for(const name of ['sale_price','sale_amount','bonus','coinvestment','commission','sale_commission','seller_price']){
    if(p.commission[name]!=null)product.commission[name]=cash(p.commission[name])
   }
  }
  if(p.delivery)product.delivery={total_accrued:cash(p.delivery.total_accrued),services:p.delivery.services?.map(fee)}
  return product
 })}
 if(r.item_fees)out.item_fees={fees:r.item_fees.fees?.map(x=>({fees:x.fees?.map(fee)}))}
 if(r.container_fees)out.container_fees={fees:r.container_fees.fees?.map(fee)}
 if(r.non_item_fee)out.non_item_fee=fee(r.non_item_fee)
 return out
}
async function pages(next,load){
 const seen=new Set(),rows=[]
 while(true){
  check(!seen.has(String(next))&&seen.size<1000)
  seen.add(String(next))
  const page=await load(next)
  check(Array.isArray(page.rows))
  rows.push(...page.rows)
  if(!page.next)return rows
  check(page.rows.length)
  next=page.next
 }
}
async function postings(op,range,call){
 const filter={since:new Date(start(range.from)).toISOString(),to:new Date(start(range.to)+day-1).toISOString()}
 const rows=await pages('',async cursor=>{
  const res=await call({kind:'order',market:'ozon',op,body:{filter,cursor,limit:100,sort_dir:'ASC',with:{analytics_data:false,financial_data:true}}})
  check(Array.isArray(res?.postings)&&typeof res.has_next==='boolean'&&(!res.has_next||res.cursor))
  return {rows:res.postings.map(posting),next:res.has_next&&res.cursor}
 })
 return {...range,rows}
}
async function wbFbs(from,to,call){
 const rows=new Map(),statuses=new Map()
 for(let sec=start(from);sec<=start(to);sec+=29*day){
  const dateFrom=sec/1000,dateTo=Math.min(sec+29*day,start(to)+day)/1000-1
  const part=await pages(0,async next=>{
   const res=await call({kind:'order',market:'wb',op:'wbOrders',body:{dateFrom,dateTo,limit:1000,next}})
   check(Array.isArray(res?.orders)&&/^\d+$/.test(String(res.next??0)))
   return {rows:res.orders,next:String(res.next??0)==='0'?null:res.next}
  })
  for(const row of part){
   check(row?.id&&Number.isFinite(time(row.createdAt)))
   rows.set(String(row.id),pick(row,orderFields))
  }
 }
 const ids=Array.from(rows.values(),r=>r.id)
 for(let i=0;i<ids.length;i+=1000){
  const res=await call({kind:'order',market:'wb',op:'wbStatuses',body:{orders:ids.slice(i,i+1000)}})
  check(Array.isArray(res?.orders))
  for(const state of res.orders)statuses.set(String(state.id),pick(state,'id supplierStatus wbStatus'))
 }
 return Array.from(rows,([id,order])=>({order,state:statuses.get(id)}))
}
const rowDate=(op,r)=>op==='wbOrders'?r.order.createdAt:op.startsWith('wb')?r.date:r.created_at||r.in_process_at

export async function prepareOrders({keys,today,call,save,load,previous,statsNext,now=Date.now()}){
 const at=typeof now==='function'?now():now
 const index={...previous,today}
 const errors=[]
 const end=shift(today,-729),wbFrom=shift(today,-89)
 const periods=months(end,today).reverse()
 const due=(stamp,h)=>!stamp||at-stamp>=h*hour||local(stamp)!==today
 const attempt=async(name,fn)=>{
  try{await fn()}catch(error){
   if(error?.code==='budget')throw error
   errors.push({name,status:Number(error?.status)||0})
  }
 }
 if(keys.wbToken){
  for(const op of ['wbReportSales','wbReportOrders','wbOrders']){
   if(!due(index[op],6))continue
   if(op!=='wbOrders'&&statsNext){
    const remaining=(await statsNext())-Date.now()
    // The main process handles the same two WB methods every 10/20 min.
    if(!Number.isFinite(remaining)||remaining<90000||remaining>510000)continue
   }
   await attempt(op,async()=>{
    let rows
    if(op==='wbOrders')rows=await wbFbs(wbFrom,today,call)
    else{
     const received=await call({kind:'order',market:'wb',op,body:{dateFrom:wbFrom+'T00:00:00',flag:0}})
     check(Array.isArray(received)&&received.length<80000)
     rows=received.map(r=>pick(r,wbFields))
    }
    const grouped=new Map()
    for(const row of rows){
     const date=local(time(rowDate(op,row)))
     if(!grouped.has(month(date)))grouped.set(month(date),[])
     grouped.get(month(date)).push(row)
    }
    for(const range of months(wbFrom,today)){
     const name=key(op,range.month),data={...range,rows:grouped.get(range.month)||[]}
     if(range.from.slice(-2)!=='01'){
      const old=await load(name)
      if(old?.from<range.from&&old.to>=shift(range.from,-1)){
       data.from=old.from
       data.rows.push(...old.rows.filter(r=>time(rowDate(op,r))<start(range.from)))
      }
     }
     await save(name,data)
    }
    index[op]=at
   })
  }
 }
 if(keys.ozonKey&&keys.ozonClient){
  for(const op of ['ozonFbs','ozonFbo']){
   const stamps=index[op]={...(index[op]||{})}
   for(const m of Object.keys(stamps))if(m<month(end))delete stamps[m]
   let backfill=1
   for(const range of periods){
    const recent=range.to>=shift(today,-31)
    if(recent?!due(stamps[range.month],4):stamps[range.month]||backfill--<=0)continue
    await attempt(op,async()=>{
     const data=await postings(op,range,call)
     await save(key(op,range.month),data)
     stamps[range.month]=at
    })
   }
  }
  await attempt('accrualTypes',async()=>{
   let types=await load('orders-accrualTypes')
   if(!types||due(index.accrualTypes,24)){
    const raw=await call({kind:'market',market:'ozon',op:'accrualTypes',body:{}})
    check(Array.isArray(raw?.accrual_types))
    types={accrual_types:raw.accrual_types.map(r=>pick(r,'id name description'))}
    await save('orders-accrualTypes',types)
    index.accrualTypes=at
   }
   const dictionary=parseAccrualTypes(types)
   let left=8
   for(const range of periods){
    if(!left)break
    const name=key('accrualDay',range.month)
    const existing=await load(name)
    const data={days:{...existing?.days}}
    let changed=false
    for(let date=range.to;date>=range.from&&left;date=shift(date,-1)){
     const prior=data.days[date]
     if(prior&&(date===today?at-prior.at<6*hour:local(prior.at)===today||date<shift(today,-31)))continue
     left--
     await attempt('accrualDay',async()=>{
      const rows=await pages('',async last_id=>{
       const raw=await call({kind:'market',market:'ozon',op:'accrualDay',body:{date,last_id}})
       check(Array.isArray(raw?.accruals)&&typeof raw.last_id==='string')
       return {rows:raw.accruals.map(accrual),next:raw.last_id}
      })
      summarizeAccruals(date,rows,dictionary)
      data.days[date]={at,rows}
      changed=true
     })
    }
    if(changed)await save(name,data)
   }
  })
 }
 if(JSON.stringify(previous)!==JSON.stringify(index))await save('orders-index',index)
 return {errors}
}

export async function ordersRead(req,get){
 const {kind,market,op,body={}}=req
 if(kind==='market'&&market==='ozon'){
  if(op==='accrualTypes')return get('orders-accrualTypes')
  if(op==='accrualDay'){
   if(!validDay(body.date)||body.last_id)unavailable()
   const doc=await get(key('accrualDay',month(body.date)))
   const accruals=doc?.days?.[body.date]?.rows
   if(!Array.isArray(accruals))unavailable()
   return {accruals,last_id:''}
  }
 }
 if(kind!=='order')return
 async function rangeRows(from,to){
  const rows=[]
  for(const period of months(from,to)){
   const doc=await get(key(op,period.month))
   if(!doc||!Array.isArray(doc.rows)||!validDay(doc.from)||!validDay(doc.to)||doc.from>period.from||doc.to<period.to)unavailable()
   rows.push(...doc.rows)
  }
  return rows
 }
 if(op==='wbOrders'||op==='ozonFbo'||op==='ozonFbs'){
  const wb=op==='wbOrders'
  const from=wb?body.dateFrom*1000:time(body.filter?.since)
  const to=wb?body.dateTo*1000+999:time(body.filter?.to)
  if(!Number.isFinite(from)||!Number.isFinite(to)||from>to||body.cursor||Number(body.next||0)!==0)unavailable()
  const rows=await rangeRows(local(from),local(to))
  const selected=rows.filter(r=>{
   const t=time(rowDate(op,r))
   return t>=from&&t<=to
  })
  // Each response combines all source pages in the requested interval.
  if(wb)return {orders:selected.map(r=>r.order),next:0}
  return {postings:selected,has_next:false,cursor:''}
 }
 if(op==='wbReportOrders'||op==='wbReportSales'){
  const date=String(body.dateFrom).slice(0,10),byDay=Number(body.flag)===1
  const lower=body.dateFrom===date?start(date):time(body.dateFrom)
  const index=byDay?null:await get('orders-index')
  const live=!byDay&&get.live?await get.live():null
  const part=live?.parts?.[op]
  const until=byDay?date:live?.today??index?.today
  if(!validDay(date)||!validDay(until)||until<date||!Number.isFinite(lower))unavailable()
  if(!byDay&&get.live&&(!part||!Array.isArray(part.rows)||!validDay(part.from)||part.to!==until||
      part.from>until||part.from<shift(until,-6)))unavailable()
  // WB flag=0 returns changes through today even for a historical start.
  // Never apply old monthly values to dates already covered by the live feed.
  const archivedTo=part?shift(part.from,-1):until
  const archived=archivedTo>=date?await rangeRows(date,archivedTo):[]
  const rows=archived.filter(r=>byDay?local(time(r.date))===date:time(r.lastChangeDate||r.date)>=lower&&local(time(r.date))<=archivedTo)
  if(!part)return rows
  const identity=r=>op==='wbReportSales'?r.saleID:r.srid
  const changes=part.rows.filter(r=>time(r.lastChangeDate||r.date)>=lower)
  const updated=new Set(changes.map(identity).filter(Boolean))
  return [...rows.filter(r=>!updated.has(identity(r))),...changes]
 }
 if(op==='wbStatuses'||op==='ozonFbsGet'||op==='ozonFboGet'){
  const wb=op==='wbStatuses',name=wb?'wbOrders':op.slice(0,-3)
  const today=(await get('orders-index'))?.today
  if(!validDay(today))unavailable()
  const wanted=new Set(wb?body.orders.map(String):[body.posting_number]),orders=[]
  for(const p of months(shift(today,-89),today).reverse()){
   if(!wanted.size)break
   const doc=await get(key(name,p.month))
   if(!doc?.rows)continue
   for(const row of doc.rows){
    if(wb){
     if(wanted.delete(String(row.order.id))&&row.state)orders.push(row.state)
    }else if(row.posting_number===body.posting_number)return {result:row}
   }
  }
  if(!wb||wanted.size)unavailable()
  return {orders}
 }
}
