import {financeReports,closedOzonDay,collectBuyouts,dailyReader,taxRate} from 'pwa/daily-finance.js'
export {financeReports,ozonPaid,closedOzonDay} from 'pwa/daily-finance.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {dateRange,dayKey} from 'pwa/ozon-analytics.js'

// The desktop export is a full replacement for one local account. Do not retain
// the raw file or accept a credentials backup as a price list.
export function readCosts(text){
  const payload=JSON.parse(text.trim())
  const rows=payload?.items
  if(payload?.format!=='workshop-costs-v1'||!Array.isArray(rows)||!rows.length||rows.length>20000)throw Error('format')
  const seen=new Set()
  const items=rows.map(({article,costKop,ozonSkus=[]})=>{
    if(typeof article!=='string'||!article||article.trim()!==article||article.length>512||/[\x00-\x1f\x7f]/.test(article)||
      seen.has(article)||!Number.isSafeInteger(costKop)||costKop<=0||!Array.isArray(ozonSkus)||
      ozonSkus.some(s=>typeof s!=='string'||!/^[1-9]\d{0,19}$/.test(s)))throw Error('item')
    seen.add(article)
    return {article,costKop,ozonSkus}
  })
  return {items,stamp:Date.now()}
}

export const financeDay=(today=dayKey(new Date()))=>shiftDay(today,-1)

export function monthRange(today,previous=false){
  const first=today.slice(0,7)+'-01'
  const to=shiftDay(previous?first:today,-1)
  const from=previous?to.slice(0,7)+'-01':first
  return {from,to,dates:from>to?[]:dateRange(from,to)}
}

export function wbBuyouts(rows,day,from,saved,selected){
  const first=monthRange(shiftDay(day,1),true).from
  // Never promote a partial WB day to closed financial history at midnight.
  const today=dayKey(new Date())
  const dates=selected??dateRange(from<first?first:from,day)
  const report=collectBuyouts(rows,day,dates,saved)
  if(!report)return null
  const preview=report.days.find(d=>d.day===today)??saved?.preview
  if(preview?.day===today)report.preview=preview
  report.days=report.days.filter(d=>d.day<today)
  if(report.day===today)report.day=financeDay(today)
  return report
}

// A missing date breaks the running balance. The subtotal is explicitly
// labelled with its coverage, and each later daily result remains available.
function monthSummary(range,read,status){
  let subtotal=0,covered=0,stamp=0,missingPrice=false,missingSale=false,refundPending=false
  const rows=range.dates.map((date,i)=>{
    const item=read(date)
    stamp=Math.max(stamp,item.stamp)
    if(item.noPrice)missingSale=true
    if(item.refundPending)refundPending=true
    if(item.net!=null){covered++;subtotal+=item.net}
    if(item.cost==null&&!item.costLabel.startsWith('Ждём'))missingPrice=true
    return {date,net:item.net,running:covered===i+1?subtotal:null}
  })
  const partial=covered<rows.length
  const reason=status.reason||(missingSale?'Нет цены выкупа':missingPrice?'Проверьте себестоимость':partial?'Догрузите месяц':refundPending?'Проверьте возвраты Ozon':'')
  return {taxRate,from:range.from,to:range.to,covered,subtotal:covered?subtotal:null,rows,stamp,
    partial:partial||!!reason,reason,failed:!!status.failed}
}

export function financeSnapshots(db,keys,today,health){
  const status=health(['wb-money','ozon-money','wb-buyouts'].filter(id=>id.startsWith('wb')?keys.wbToken:keys.ozonKey))
  const read=dailyReader(db,keys,status)
  const result={finance:read(financeDay(today))}
  for(const [key,previous] of [['financeCurrent',false],['financePrevious',true]]){
    const range=monthRange(today,previous)
    // An error refreshing yesterday is unrelated to an earlier month.
    result[key]=monthSummary(range,read,range.dates.includes(financeDay(today))?status:{})
  }
  return result
}

// Count pieces on the Moscow sale day using the same
// Ozon refund matching and WB sale IDs as the daily profit report.
function pieces(items){
  if(!Array.isArray(items)||items.some(i=>!Number.isSafeInteger(i.quantity)||i.quantity<1))return null
  return items.reduce((sum,i)=>sum+i.quantity,0)
}

export function buyoutDays(db,keys,end,length,today=dayKey(new Date())){
  const {sales,ozon}=financeReports(db,keys,today)
  return dateRange(shiftDay(end,1-length),end).map(day=>{
    const sale=day===today?(db.wbBuyouts?.preview?.day===day?db.wbBuyouts.preview:null):sales.get(day)
    const oz=ozon.get(day)
    const wb=keys.wbToken?pieces(sale?.items):null
    const ozCount=keys.ozonKey&&oz&&(day===today||closedOzonDay(oz,day))&&!oz.needsRefunds?pieces(oz.buyouts):null
    const missing=(keys.wbToken&&wb==null)||(keys.ozonKey&&ozCount==null)||(wb==null&&ozCount==null)
    const stamp=Math.max(wb!=null&&Date.parse(sale.updatedAt)||0,ozCount!=null&&Date.parse(oz.updatedAt)||0)
    return {day,wb,ozon:ozCount,total:missing?null:(wb??0)+(ozCount??0),stamp,
      review:!!(keys.ozonKey&&oz?.unmatchedRefunds)}
  })
}

export function buyoutWeek(db,keys,today,health){
  const days=buyoutDays(db,keys,today,7,today)
  const ids=[keys.wbToken&&'wb-buyouts',keys.ozonKey&&'ozon-money',keys.ozonKey&&'ozon-today',keys.ozonKey&&days.slice(0,-2).some(d=>d.ozon==null)&&'ozon-week'].filter(Boolean)
  const status=health(ids)
  const stamp=days.at(-1).stamp,review=days.some(d=>d.review)
  const bars=days.map(d=>d.total)
  const values=bars.filter(n=>n!=null),complete=values.length===7
  const total=complete?values.reduce((sum,n)=>sum+n,0):null
  const reason=status.reason||(values.length&&!complete?'Есть пропуски':review?'Проверить возвраты':'')
  const last=bars.at(-1)
  const rolling=bars.slice(-5).every(n=>n!=null)?bars.slice(-5).reduce((a,b)=>a+b,0)/5:null
  return {day:days.at(-1).day,bars,stamp,...status,partial:!complete||!!reason,reason,
    today:last,days:7,rank:complete?1+values.filter(v=>v>last).length:null,
    avg:complete?Math.round(total*100/7)/100:null,total,rolling}
}
