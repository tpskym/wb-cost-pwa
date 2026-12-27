import {analyticsAt} from 'pwa/relay.js'
import {relayEnabled} from 'pwa/relay.js'
import {marketRequest} from 'pwa/marketplace-api.js'
import {loadWbFunnelReport,loadWbDailyFunnel} from 'pwa/sales-funnel.js'
import {shiftDay,promotionSummaryDays} from 'pwa/ozon-promotion.js'
import {dayKey} from 'pwa/ozon-analytics.js'

const dates=day=>Array.from({length:7},(_,i)=>shiftDay(day,i-6))
const count=n=>Number.isSafeInteger(n)&&n>=0
const sixHours=6*3600000

// Match the desktop "Поиск и продвижение" chart, including unlinked SKUs.
// Never add Performance to Seller data or splice these two series across dates.
export function campaignCarts(db,week){
  const rows=(db.ozonPromotion?.products??[]).flatMap(p=>p.performance?.rows??[]).filter(r=>week.includes(r.day))
  const result={}
  for(const [date,summary] of promotionSummaryDays(rows)){
    if(count(summary.totals.cart))result[date]=summary.totals.cart
  }
  return result
}
async function ozonCartSource(db,keys,call){
  if(!keys.ozonKey)return 'ads'
  const cache=db.cartWeek?.ozon
  if(cache?.source&&Date.now()-cache.checkedAt<sixHours)return cache.source
  const info=await call('sellerInfo',{}).catch(()=>null)
  const tier=info?.subscription?.type??info?.result?.subscription?.type
  if(/^PREMIUM_(PLUS|PRO)$/i.test(tier??''))return 'seller'
  if(keys.adsId)return 'ads'
  if(tier)throw Error('performance')
  return 'seller'
}

async function ozonDays(week,call){
  const response=await call('salesFunnel',{
    date_from:week[0],date_to:week.at(-1),dimension:['day'],metrics:['hits_tocart'],
    filters:[],sort:[{key:'hits_tocart',order:'DESC'}],limit:1000,offset:0
  })
  const rows=response.result?.data
  if(!Array.isArray(rows))throw Error('format')
  const result={}
  for(const row of rows){
    const date=String(row.dimensions?.[0]?.id).replace(/(?:T| )00:00:00(?:Z)?$/,'')
    const raw=row.metrics?.[0],value=typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):raw
    if(!week.includes(date)||date in result||!count(value))throw Error('format')
    result[date]=value
  }
  return result
}
async function wbDays(week,call,saved,signal,checkpoint){
  const today=week.at(-1)
  const cached=week.slice(0,-1).every(d=>count(saved?.days?.[d]))&&Date.now()-saved?.weeklyStamp<sixHours&&
    dayKey(new Date(saved.weeklyStamp))===today
  const filters={from:cached?today:week[0],to:today,firstHistoryDay:week[0]}
  const summary=saved?.byDate&&!cached?null:await loadWbFunnelReport(filters,call,{signal})
  function sum(report){
    const values=report.rows.map(r=>r.totals?.cart)
    return values.length&&values.every(count)?values.reduce((sum,n)=>sum+n,0):null
  }
  if(cached)return {[today]:sum(summary)}
  // Above 100 SKUs, daily account totals take fewer calls than 20-SKU history batches.
  if(!summary||summary.rows.length>100){
    // Pagination may take longer than a worker run. Reuse only complete past days of this run.
    const values=saved?.resumeDay===today?{...saved.resume}:{}
    let pause=!!summary
    for(const date of week.slice().reverse()){
      if(date!==today&&count(values[date]))continue
      if(pause&&!relayEnabled())await new Promise(resolve=>setTimeout(resolve,20000))
      pause=true
      signal.throwIfAborted()
      values[date]=sum(await loadWbFunnelReport({from:date,to:date},call,{signal}))
      if(count(values[date]))checkpoint(values)
    }
    return values
  }
  const complete=new Set(week)
  const history=async(op,body)=>{
    const rows=await call(op,body)
    if(!Array.isArray(rows))throw Error('format')
    const products=new Map(rows.map(r=>[Number(r.product?.nmId??r.product?.nmID),r.history]))
    for(const id of body.nmIds){
      const valid=new Set((products.get(id)??[]).filter(r=>count(r.cartCount)).map(r=>r.date))
      for(const date of complete)if(!valid.has(date))complete.delete(date)
    }
    return rows
  }
  const report=await loadWbDailyFunnel(filters,history,{signal,summary})
  return Object.fromEntries(report.days.filter(d=>complete.has(d.date)&&count(d.totals?.cart)).map(d=>[d.date,d.totals.cart]))
}
export async function syncCart(db,keys,commit,record,loadCampaigns,markets=['wb','ozon']){
  if(!Android.cartWidgets?.())return
  const week=dates(dayKey(new Date()))
  await Promise.all(markets.map(async market=>{
    const id=market+'-cart'
    if(!(market==='wb'?keys.wbToken:keys.ozonKey||keys.adsId)){record(id,Error('missing'));return}
    const signal=AbortSignal.timeout(180000)
    const call=(op,body)=>marketRequest(market,op,keys,body,(url,opts)=>fetch(url,{
      ...opts,signal:AbortSignal.any([signal,opts.signal].filter(Boolean))
    }))
    try{
      const cached=db.cartWeek?.[market]
      let sellerDays
      if(market==='ozon'){
        let source=await ozonCartSource(db,keys,call)
        if(source==='seller'){
          try{sellerDays=await ozonDays(week,call)}
          catch(error){
            if(error.status!==400&&!/\(HTTP 400\)/.test(error.message))throw error
            if(!keys.adsId)throw Error('performance')
            source='ads'
          }
        }
        if(source==='ads'){
          const checkedAt=cached?.source==='ads'&&Date.now()-cached.checkedAt<sixHours?cached.checkedAt:Date.now()
          if(!commit('cartWeek',{...db.cartWeek,ozon:{source,checkedAt}}))throw Error('storage')
          await loadCampaigns(week)
          const carts=campaignCarts(db,week)
          record(id,week.every(d=>count(carts[d]))?null:Error('empty'))
          return
        }
      }
      let fetchedToday
      function checkpoint(values){
        const today=week.at(-1),days={}
        for(const date of week){
          const n=values[date]??cached?.days?.[date]
          if(count(n))days[date]=n
        }
        if(count(values[today]))fetchedToday??=analyticsAt(market,today)??Date.now()
        const next={days,stamp:fetchedToday||cached?.stamp||0,
          byDate:true,resumeDay:today,resume:{...values}}
        if(!commit('cartWeek',{...db.cartWeek,wb:next}))throw Error('storage')
      }
      const rows=market==='wb'?await wbDays(week,call,cached,signal,checkpoint):sellerDays
      signal.throwIfAborted()
      const full=week.every(date=>count(rows[date]))
      const today=count(rows[week.at(-1)])
      const days={}
      for(const date of week){
        const n=rows[date]??cached?.days?.[date]
        if(count(n))days[date]=n
      }
      const updated=Date.now()
      const weekly=market==='wb'&&Object.keys(rows).length===1&&today&&cached?.weeklyStamp&&
        dayKey(new Date(cached.weeklyStamp))===week.at(-1)&&updated-cached.weeklyStamp<sixHours
      const next={days,stamp:today?(fetchedToday??analyticsAt(market,week.at(-1))??updated):cached?.stamp||0,weeklyStamp:full?updated:weekly?cached.weeklyStamp:0,
        byDate:market==='wb'&&!weekly&&!full}
      if(market==='ozon'){
        next.source='seller'
        next.checkedAt=cached?.source==='seller'&&updated-cached.checkedAt<sixHours?cached.checkedAt:updated
      }
      if(!commit('cartWeek',{...db.cartWeek,[market]:next}))throw Error('storage')
      record(id,full||weekly?null:Error('empty'))
    }catch(error){record(id,signal.aborted?signal.reason:error)}
  }))
}

export function cartSnapshot(db,day,orders,health){
  const week=dates(day),{wb,ozon}=db.cartWeek??{}
  const campaignMode=ozon?.source==='ads'
  const ozonDays=campaignMode?campaignCarts(db,week):ozon?.days
  const bars=week.map(date=>{
    const a=wb?.days?.[date],b=ozonDays?.[date]
    return count(a)&&count(b)?a+b:null
  })
  const available=bars.filter(count),total=available.reduce((a,b)=>a+b,0)
  const stamp=Math.min(wb?.stamp||0,(campaignMode?db.adsStamp:ozon?.stamp)||0)
  const info=health(['wb-cart','ozon-cart'])
  const archive=db.cartArchive
  const pending=archive?.day===day&&(!archive.yesterday||archive.part)
  const cart={day,bars,stamp,campaignMode,today:bars[6],yesterday:bars[5],total:available.length===7?total:null,
    avg:available.length===7?Number((total/7).toFixed(1)):null,peak:available.length===7?Math.max(...available):null,
    partial:available.length!==7||!!(campaignMode&&(db.adsPartial||pending)),...info}
  if(stamp&&Date.now()-stamp>2*3600000&&!cart.reason){
    cart.partial=true
    cart.reason='Сервер · старые данные'
  }
  // Align by Moscow calendar date, not array index. Never slide yesterday's orders into today.
  const orderBars=week.map(date=>{
    if(!orders.day||!orders.bars||!orders.days||date>orders.through)return null
    const age=(Date.parse(orders.day)-Date.parse(date))/86400000
    return age>=0&&age<orders.bars.length?orders.bars.at(-1-age):null
  })
  const combined={...cart,orderBars,dates:week,stamp:Math.max(stamp,orders.stamp||0),
    partial:!!(cart.partial||orders.partial||orderBars.includes(null)),
    reason:cart.reason||orders.reason,failed:!!(cart.failed&&orders.failed)}
  return {cart,combined}
}
