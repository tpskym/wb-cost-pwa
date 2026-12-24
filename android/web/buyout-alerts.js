import {financeReports} from 'pwa/daily-finance.js'
import {dayKey} from 'pwa/ozon-analytics.js'
import {shiftDay} from 'pwa/ozon-promotion.js'

// A report is authoritative only for days actually refreshed in this cycle.
// Keep a high-water mark per sale, even if a later report omits or refunds it.
export function buyoutCycle(db,keys,today,epoch){
  const yesterday=shiftDay(today,-1)
  const observed=new Map()
  function wb(rows){
    const days=new Map([[today,new Map()],[yesterday,new Map()]])
    const returned=new Set(rows.filter(r=>r?.srid&&String(r.saleID).startsWith('R')).map(r=>r.srid))
    for(const sale of rows){
      const id=String(sale?.saleID??'')
      if(returned.has(sale?.srid)||!id.startsWith('S'))continue
      const time=String(sale.date)
      const day=dayKey(new Date(/Z$|[+-]\d\d:\d\d$/.test(time)?time:time+'+03:00'))
      const items=days.get(day)
      if(!items||items.has(id))continue
      items.set(id,{article:sale.supplierArticle,posting:sale.srid,quantity:1,
        paid:sale.finishedPrice>0?Math.round(sale.finishedPrice*100):null})
    }
    for(const [date,items] of days)observed.set('wb:'+date,[...items])
  }
  function ozon(date){
    if(date===today||date===yesterday)observed.set('ozon:'+date,null)
  }
  function finish(){
    if(epoch!==Android.buyoutEpoch()||dayKey(new Date())!==today||!observed.size)return []
    const previous=db.buyoutWatch?.epoch===epoch?db.buyoutWatch:{epoch,days:{},queue:[]}
    const days={...previous.days}
    for(const slot of Object.keys(days))if(slot.slice(-10)<yesterday)delete days[slot]
    const queue=new Map(previous.queue.filter(item=>item.date>=yesterday).map(item=>[item.key,item]))
    const last={...previous.last}
    const ready=[]
    const reports=financeReports(db,keys,today).ozon
    for(const [slot,wbItems] of observed){
      const [market,date]=slot.split(':')
      const report=reports.get(date)
      if(!wbItems&&(!report?.buyouts||report.needsRefunds))continue
      const items=wbItems??report.buyouts.map(item=>[
        JSON.stringify([item.accrualId,item.posting,item.sku,item.article]),item])
      const baseline=!previous.days[slot]&&!(date===today&&last[market]===yesterday&&previous.days[market+':'+yesterday])
      if(date===today)last[market]=today
      const seen=new Map(previous.days[slot]??[])
      const totals=new Map()
      for(const [id,item] of items){
        if(!Number.isSafeInteger(item.quantity)||item.quantity<1)continue
        const quantity=(totals.get(id)||0)+item.quantity
        totals.set(id,quantity)
        const prior=seen.get(id)||0
        if(quantity<=prior)continue
        seen.set(id,quantity)
        if(baseline)continue
        const token=JSON.stringify([date,id,quantity])
        const key=market+'-buyout:'+token
        queue.set(key,{key,date,market,sale:id,through:quantity,id:token,quantity:quantity-prior,item})
      }
      days[slot]=[...seen]
      for(const event of queue.values()){
        if(event.market!==market||event.date!==date)continue
        if((totals.get(event.sale)||0)<event.through)queue.delete(event.key)
        else ready.push(event)
      }
    }
    const next={epoch,last,days,queue:[...queue.values()]}
    if(!Android.save(JSON.stringify({...db,buyoutWatch:next})))return []
    db.buyoutWatch=next
    return ready.map(event=>({...event,epoch,row:buyoutLine(db,event)}))
  }
  return {wb,ozon,finish,hasWB:()=>observed.has('wb:'+today)}
}

function buyoutLine(db,{market,item,quantity}){
  const matches=new Set()
  if(item.sku){
    for(const p of db.products)if(p.skus?.some(s=>String(s)===item.sku))matches.add(p.sku)
    for(const p of db.unitCosts?.items??[])if(p.ozonSkus?.some(s=>String(s)===item.sku))matches.add(p.article)
  }
  const article=String(item.article||'').trim()||(matches.size===1?[...matches][0]:'')
  const rows=item.posting?db.orderSnapshots.filter(s=>s.source.startsWith(market+'-'))
    .flatMap(s=>s.rows.filter(row=>(s.source==='wb-fbs'?row.wbRid:row.orderId)===item.posting&&
      (!article||row.sku===article)&&(!item.sku||!row.ozonSku||item.sku===row.ozonSku))):[]
  const order=rows.length===1?rows[0]:null
  const sku=article||order?.sku||item.sku||''
  const exact=!!order?.orderedAt&&Number.isFinite(order.price)&&!!order.currency
  const price=exact?order.price:Number.isSafeInteger(item.paid)?item.paid/(100*item.quantity):null
  const reportTotal=!exact&&Number.isSafeInteger(item.paid)?Math.round(item.paid*quantity/item.quantity)/100:null
  return {sku,name:order?.name||sku,imageUrl:order?.imageUrl,quantity,price,reportTotal,
    currency:exact?order.currency:'RUB',fromReport:!exact}
}
