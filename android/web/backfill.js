import {orderTimes} from './order-times.js'
import {accrualArchive,relayRead,relayEnabled} from 'pwa/relay.js'
import {readLiveOzonDay,orderScope,liveEvidence} from 'pwa/live-orders.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {marketRequest} from 'pwa/marketplace-api.js'
import {loadOrderSource,mergeOrderRows,orderPeriod,orderRequest} from 'pwa/marketplace-orders.js'
import {validDay,summarizeAccruals,dateRange,fetchAccrualDay,parseAccrualTypes,dayKey} from 'pwa/ozon-analytics.js'
import {wbSellerId,requestWbFinanceReport,loadWbAccrualDays} from 'pwa/wb-analytics.js'
import {loadOzonPerformance} from 'pwa/ozon-performance.js'
import {campaignSnapshot,groupCampaignProducts} from 'pwa/ozon-promotion.js'
import {mergeDailyReport} from 'pwa/ozon-promotion-ui.js'
import {financeReports,closedOzonDay,wbBuyouts} from './finance.js'
import {orderPause} from './network.js'

const fetchWith=signal=>(url,options)=>fetch(url,{...options,signal:AbortSignal.any([signal,options.signal].filter(Boolean))})
const redraw=name=>document.querySelector('[data-analytics-report-panel="'+name+'"]')?.mobileDraw?.()

export function historyLoader({db,keys,commit,commitAds,commitDay,commitWbDays,sales}){
  async function orders({source,from,to,background,remoteOnly=false,ordersOnly=false,narrow=false},signal){
    const period=orderPeriod(from,to)
    const scoped=orderScope(keys)
    period.credentials=scoped
    period.ordersOnly=ordersOnly
    if(source==='wb-fbw')period.known=new Set(db.orderSnapshots.find(s=>s.source===source)?.rows.map(row=>row.id))
    const request=(op,body)=>orderRequest(op,scoped,body,remoteOnly&&!relayEnabled()?()=>{throw Error('Для обновления нужны данные Firebase')}:fetchWith(signal))
    // A failed optional sales report must not discard a valid WB orders feed.
    if(background)period.salesUnavailable=error=>{
      period.ordersOnly=true
      window.widgetResult('wb-buyouts',error)
    }
    const rows=await loadOrderSource(source,period,request,undefined,orderPause)
    signal.throwIfAborted()
    const saved=db.orderSnapshots.find(s=>s.source===source)
    const {at,sourceTimes,older}=orderTimes(source,saved,liveEvidence(scoped))
    // Appending older months must not advance the live feed clock.
    const historical=saved?.to>to||relayEnabled()&&(!at||to<dayKey(new Date()))
    if(!historical&&older){
      // A stale live tail must not mark missing archive days as imported.
      if(!background&&(saved?.from>from||saved?.to<to||saved?.resumeFrom))throw Error('pending')
      return
    }
    const {merged}=mergeOrderRows(saved?.rows??[],rows,new Map())
    if(merged.length>100000)throw Error('capacity')
    const entry={...saved,source,sourceTimes:historical?saved?.sourceTimes:sourceTimes,rows:merged,from:saved?.from<from?saved.from:from,
      to:saved?.to>to?saved.to:to,updatedAt:historical?saved?.updatedAt??null:new Date(at??Date.now()).toISOString()}
    // A narrow widget refresh must not turn a gap in history into zero orders.
    if(saved?.resumeFrom&&from<=saved.resumeFrom&&to>=saved.from){
      entry.from=saved.historyStart<from?saved.historyStart:from
      delete entry.historyStart
      delete entry.resumeFrom
    }else if(narrow&&(!saved||saved.resumeFrom||Date.parse(from)-Date.parse(saved.to)>86400000)){
      entry.resumeFrom=saved?.resumeFrom||saved?.to||shiftDay(to,-29)
      entry.historyStart=saved?.historyStart||saved?.from||entry.resumeFrom
      entry.from=saved?.resumeFrom&&saved.from<from?saved.from:from
    }
    if(source==='wb-fbs')entry.wbOrderIdsRefreshed=true
    if(source==='wb-fbw'&&!period.ordersOnly)entry.wbSellerPricesRefreshed=true
    if(!commit('orderSnapshots',[...db.orderSnapshots.filter(s=>s.source!==source),entry],{source,rows}))throw Error('storage')
    if(!background)sales.mobileDraw?.()
  }
  async function money({source,from,to,remoteOnly=false,types={},dates:selected},signal){
    if(source==='ozon'){
      const call=(op,body)=>marketRequest('ozon',op,keys,body,fetchWith(signal))
      const started=dayKey(new Date())
      let day=await readLiveOzonDay(keys,from)
      if(!day&&remoteOnly&&!relayEnabled())throw Error('Для обновления нужны данные Firebase')
      if(!day){
        types.value??=parseAccrualTypes(await call('accrualTypes',{}))
        day=await fetchAccrualDay(from,call,types.value,{signal})
      }
      if(from===started&&started!==dayKey(new Date()))throw Error('busy')
      signal.throwIfAborted()
      if(!commitDay(keys.ozonClient,day))throw Error('storage')
    }else{
      const seller=wbSellerId(keys.wbToken)
      if(!seller)throw Object.assign(Error('access'),{status:403})
      const dates=selected??dateRange(from,to)
      let days
      try{
        days=await loadWbAccrualDays(dates,body=>requestWbFinanceReport(keys.wbToken,body,signal),{signal})
      }catch(error){
        if(!signal.aborted&&error.code==='REPORT_MISSING'&&dates.length===1)commitWbDays(seller,dates,[])
        throw error
      }
      signal.throwIfAborted()
      if(!commitWbDays(seller,dates,days))throw Error('storage')
    }
    redraw('accruals')
  }
  // The directory is reusable within this account, but never serialize the Map.
  const financeTypes={}
  async function finance(part,signal){
    if(part.source!=='wb-buyouts')return money({...part,types:financeTypes},signal)
    const started=dayKey(new Date())
    // A queued request can resume days later. Never overwrite expired dates
    // with an empty response, or let them block the rest of the batch.
    const limit=shiftDay(started,-89)
    const dates=(part.dates??dateRange(part.from,part.to)).filter(day=>day>=limit)
    const skipped=part.days-dates.length
    if(!dates.length)return {skipped}
    const filter={dateFrom:dates[0]+'T00:00:00.000',flag:0}
    const rows=await orderRequest('wbReportSales',keys,filter,fetchWith(signal))
    if(started!==dayKey(new Date()))throw Error('busy')
    signal.throwIfAborted()
    if(!Array.isArray(rows)||rows.length>=80000)throw Error('empty')
    const report=wbBuyouts(rows,dates.at(-1),dates[0],db.wbBuyouts,dates)
    if(!report)throw Error('empty')
    if(!commit('wbBuyouts',report))throw Error('storage')
    return {skipped}
  }
  async function ads(part,signal,checkpoint){
    const {from,to,remaining}=part,today=dayKey(new Date())
    let history
    const tickets=part.tickets??={}
    const call=async(op,body)=>{
      signal.throwIfAborted()
      // Resume the same archive after a process restart or a long wait at Ozon.
      const key=op==='submit'&&!relayEnabled()?JSON.stringify([body.dateFrom,body.dateTo,...body.campaigns.slice().sort()]):null
      if(key&&tickets[key])return {UUID:tickets[key]}
      const forget=()=>{for(const k in tickets)if(tickets[k]===body.uuid)delete tickets[k]}
      try{
        const result=await window.adsRequest(op,body,signal)
        signal.throwIfAborted()
        if(key&&result.UUID){tickets[key]=result.UUID;checkpoint()}
        if(op==='status'&&result.state==='ERROR')forget()
        return result
      }catch(error){
        if([404,410].includes(error.status))forget()
        throw error
      }
    }
    const report=await loadOzonPerformance(null,{from,to},window.mobileAds,call,{
      signal,today,allowArchiveFallback:false,onlyCampaigns:remaining,
      onCampaigns:cs=>{history=campaignSnapshot(db.ozonPromotion.campaignHistory,keys.adsId,cs,today)}
    })
    signal.throwIfAborted()
    const grouped=groupCampaignProducts(report,db.products)
    const entries=new Map(db.ozonPromotion.products.map(p=>[p.id,p]))
    const unavailable=new Set(report.lookup.unavailable.map(String))
    for(const id of new Set([...entries.keys(),...grouped.keys()])){
      const p=entries.get(id)??{id,notes:[],rows:[]},next=grouped.get(id)
      const old=p.performance
      const rows=old?.rows.filter(r=>r.day<from||r.day>to||unavailable.has(String(r.campaignId))||
        (remaining&&!remaining.includes(String(r.campaignId))))
      const previous=old&&{...old,rows}
      entries.set(id,{...p,performance:next?mergeDailyReport(previous,next,true):previous})
    }
    const partial=!!(report.limited||unavailable.size)
    if(!commitAds({products:[...entries.values()],campaignHistory:history},to===today?{partial}:null))throw Error('storage')
    redraw('promotion')
    if(partial){
      part.remaining=[...unavailable]
      throw Object.assign(Error('partial'),{status:report.limited?429:undefined})
    }
  }
  return (kind,part,signal,checkpoint)=>({sales:orders,money,finance,ads})[kind](part,signal,checkpoint)
}

// A legacy refund may itself lack a posting. Refresh its exact accounting
// date first. Only the server-issued posting can select an earlier sale.
// The shared finance code validates SKU, quantity, unit price and chronology.
export async function repairReturns(db,keys,today,commit,signal){
  const first=shiftDay(today,-89),end=shiftDay(today,-7)
  const pending=()=>{
    const reports=financeReports(db,keys,today).ozon
    return [...reports.values()].filter(d=>d.unmatchedRefunds&&d.date>=first&&d.date<=today)
      .flatMap(d=>d.refunds.filter(r=>r.posting||d.date<=end).map(r=>[d.date,r.posting,r.sku,r.quantity,r.paid]))
  }
  let lines=pending()
  if(!lines.length)return
  const key=()=>JSON.stringify([2,keys.ozonClient,today,lines])
  const prior=db.refundSearch
  if(prior?.key===key()&&prior.until>Date.now())return
  const last=lines.map(r=>r[0]).sort().at(-1)
  let types,failed=false
  for(let month=(last<end?last:end).slice(0,7);month>=first.slice(0,7);month=shiftDay(month+'-01',-1).slice(0,7)){
    const refunds=new Set(lines.filter(([date,id])=>!id&&date.startsWith(month)).map(r=>r[0]))
    if(!refunds.size&&!lines.some(([date,id])=>id&&date.slice(0,7)>=month))continue
    try{
      const data=await accrualArchive(month,signal)
      const days=Object.entries(data).filter(([date,d])=>validDay(date)&&date.startsWith(month)&&date>=first&&
        date<=end&&date<=last&&Number.isSafeInteger(d?.at)&&d.at<=Date.now()+300000&&Array.isArray(d.rows))
      async function summary(date,{rows,at}){
        types??=parseAccrualTypes(await relayRead({kind:'market',market:'ozon',op:'accrualTypes',body:{}},signal))
        return summarizeAccruals(date,rows,types,new Date(at).toISOString())
      }
      const corrected=[]
      for(const [date,entry] of days){
        if(!refunds.has(date))continue
        const day=await summary(date,entry)
        if(closedOzonDay(day,date)&&day.refunds.some(r=>r.posting))corrected.push(day)
      }
      if(corrected.length){
        signal.throwIfAborted()
        if(!commit(corrected))return
        lines=pending()
        if(!lines.length)return
      }
      const ids=new Set(lines.filter(([date,id])=>id&&date.slice(0,7)>=month).map(r=>r[1]))
      if(!ids.size)continue
      const found=[]
      for(const [date,entry] of days){
        if(!entry.rows.some(r=>ids.has(String(r.posting?.posting_number??r.posting?.number??'').trim())))continue
        const day=await summary(date,entry)
        if(closedOzonDay(day,date)&&day.buyouts.some(r=>ids.has(r.posting)))found.push(day)
      }
      signal.throwIfAborted()
      if(found.length&&!commit(found))return
      lines=pending()
      if(!lines.length)return
    }catch(error){
      failed=true
      if(signal.aborted||[401,403,429].includes(error.status))break
    }
  }
  // Persist the retry window across background WebView restarts.
  if(!signal.aborted)commit([], {key:key(),until:Date.now()+(failed?20:360)*60000})
}
