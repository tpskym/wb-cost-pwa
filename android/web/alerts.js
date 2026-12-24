import {orderTotal} from './inbox.js'
import {marketRequest} from 'pwa/marketplace-api.js'
import {enrichRowPhotos,mainPhoto} from 'pwa/marketplace-metrics.js'

// Commit the delivery queue together with the sales snapshot. If Android stops the
// process during photo lookup, a later worker can deliver without replaying history.
export function orderAlerts(db,keys){
  let previous=db.orderSnapshots
  const pending=new Set(),sending=new Set()
  db.alertsSince??=Date.now()
  db.orderOutbox??=[]
  const timestamp=r=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(r.orderedAt)?r.orderedAt:r.orderedAt+'+03:00')
  const cancelled=r=>/отмен|возврат|не принят|cancel|return|not_accepted/i.test([r.status,r.substatus,r.rawStatus].join(' '))
  const key=(source,id)=>source+':'+id
  const orderEpoch=()=>Android.orderEpoch?.()??1
  function prepare(){
    const before=db.orderOutbox
    const epoch=orderEpoch()
    db.orderOutbox=before.filter(item=>(item.epoch??1)===epoch)
    if(previous!==db.orderSnapshots && Android.ordersEnabled?.()){
      const queue=new Map(db.orderOutbox.map(item=>[item.key,item]))
      for(const s of db.orderSnapshots){
        const prior=previous.find(p=>p.source===s.source)
        if(prior===s)continue
        const seen=new Set(prior?.rows.map(r=>r.orderId))
        for(const row of s.rows){
          if(!row.orderedAt||seen.has(row.orderId)||cancelled(row))continue
          const time=timestamp(row)
          if(!(time>=Math.max(db.alertsSince,epoch)&&time<=Date.now()))continue
          const id=key(s.source,row.orderId)
          if(!queue.has(id))queue.set(id,{epoch,key:id,source:s.source,id:row.orderId})
        }
      }
      db.orderOutbox=[...queue.values()]
    }
    return ()=>{db.orderOutbox=before}
  }
  function delivered(id,ok){
    sending.delete(id)
    const watch=db.buyoutWatch
    if(watch?.queue.some(o=>o.key===id)){
      if(!ok)return
      const next={...watch,queue:watch.queue.filter(o=>o.key!==id)}
      if(Android.save(JSON.stringify({...db,buyoutWatch:next})))db.buyoutWatch=next
      return
    }
    if(!ok||!db.orderOutbox.some(o=>o.key===id))return
    const next=db.orderOutbox.filter(o=>o.key!==id)
    // Do not call save() here: it also starts deliveries.
    if(Android.save(JSON.stringify({...db,orderOutbox:next})))db.orderOutbox=next
  }
  const photos=(...urls)=>[...new Set(urls.flat().map(mainPhoto).filter(Boolean))]
  async function send(source,orders,epoch){
    const market=source.split('-')[0]
    const catalogue=new Map(db.products.map(p=>[p.sku,p]))
    const items=new Map()
    for(const rows of orders.values())for(const row of rows){
      const p=catalogue.get(row.sku)
      const urls=photos(p?.photos?.[market],row.imageUrl,p?.imageUrl)
      items.set(row.sku,{sku:row.sku,name:p?.name||row.name||row.sku,imageUrl:urls[0],photos:urls})
    }
    const missing=[...items.values()].filter(p=>!p.imageUrl)
    if(missing.length){
      const signal=AbortSignal.timeout(10000)
      const fetcher=(url,options)=>fetch(url,{...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))})
      await enrichRowPhotos(market,missing,[],(op,body)=>marketRequest(market,op,keys,body,fetcher)).catch(()=>{})
    }
    for(const [id,rows] of orders){
      const lines=rows.map(r=>({...items.get(r.sku),quantity:r.quantity,price:r.price,currency:r.currency,
        status:r.status,substatus:r.substatus,shipmentAt:r.shipmentAt,eventAt:r.eventAt}))
      const total=rows[0].fromReport?orderTotal([{price:rows[0].reportTotal,quantity:1,currency:'RUB'}]):orderTotal(rows)
      const token=key(source,id)
      try{
        Android.orderNotice(JSON.stringify({source,id,total,lines,epoch,fromReport:rows[0].fromReport,orderedAt:rows[0].orderedAt,dateLabel:rows[0].dateLabel}))
        if(!Android.noticeAck?.())delivered(token,true)
      }catch{sending.delete(token)}
    }
  }
  function flush(changed,checked){
    if(!db.orderOutbox.length||!Android.ordersEnabled?.())return
    for(const s of changed){
      if(checked?.source!==s.source)continue
      // An archive chunk can change the same snapshot without rechecking this order.
      const ids=new Set(checked.rows.map(row=>row.orderId))
      const orders=new Map()
      for(const o of db.orderOutbox){
        if(o.source!==s.source||sending.has(o.key)||!ids.has(o.id))continue
        const rows=s.rows.filter(row=>row.orderId===o.id&&!cancelled(row))
        if(!rows.length){delivered(o.key,true);continue}
        sending.add(o.key)
        orders.set(o.id,rows)
      }
      if(!orders.size)continue
      const task=send(s.source,orders,orderEpoch()).catch(()=>{
        for(const id of orders.keys())sending.delete(key(s.source,id))
      }).finally(()=>pending.delete(task))
      pending.add(task)
    }
  }
  function buyouts(events){
    for(const market of ['wb','ozon']){
      const orders=new Map()
      for(const event of events){
        if(event.market!==market||sending.has(event.key))continue
        sending.add(event.key)
        orders.set(event.id,[event.row])
      }
      if(!orders.size)continue
      const source=market+'-buyout'
      const task=send(source,orders,events[0].epoch).catch(()=>{
        for(const id of orders.keys())sending.delete(key(source,id))
      }).finally(()=>pending.delete(task))
      pending.add(task)
    }
  }
  return {prepare,delivered,buyouts,saved(checked){
    if(previous===db.orderSnapshots)return
    const changed=db.orderSnapshots.filter(s=>!previous.includes(s))
    previous=db.orderSnapshots
    flush(changed,checked)
  },drain:()=>Promise.allSettled([...pending])}
}
