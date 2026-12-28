import {wbSellerId} from 'pwa/wb-analytics.js'
import {buyoutHistory} from 'pwa/buyout-history.js'
import {collectBuyouts,dailyReader,taxRate} from 'pwa/daily-finance.js'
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

export function absentWbDates(db,keys){
  return new Set(db.wbAnalytics?.missing?.[wbSellerId(keys.wbToken)]??[])
}
export function absentWbNote(date){
  return 'В Firebase нет отчёта WB за '+date.split('-').reverse().join('.')
}

export function financeSnapshots(db,keys,today,health){
  const status=health(['wb-money','ozon-money','wb-buyouts'].filter(id=>id.startsWith('wb')?keys.wbToken:keys.ozonKey))
  const read=dailyReader(db,keys,status)
  const result={finance:read(financeDay(today))}
  if(result.finance.reason==='Ждём отчёт WB')result.finance.reason='WB · нет отчёта'
  for(const [key,previous] of [['financeCurrent',false],['financePrevious',true]]){
    const range=monthRange(today,previous)
    // An error refreshing yesterday is unrelated to an earlier month.
    result[key]=monthSummary(range,read,range.dates.includes(financeDay(today))?status:{})
  }
  return result
}

export function buyoutWeek(db,keys,today,health){
  const {days:history,visible:days,summary:s,missing}=buyoutHistory(db,keys,today)
  const ids=[keys.wbToken&&'wb-buyouts',keys.ozonKey&&'ozon-money',keys.ozonKey&&'ozon-today',keys.ozonKey&&days.slice(0,-2).some(d=>d.ozon==null)&&'ozon-week'].filter(Boolean)
  const status=health(ids)
  const bars=days.map(d=>d.total)
  // The totals cover older days too. Make clear when only the archive
  // needs review and date the most recent unresolved accounting event.
  const review=history.filter(d=>d.review).at(-1)?.day
  const label=review?.slice(5).split('-').reverse().join('.')
  const alert=review?(review<days[0].day?'Архив · возврат ':'Сверить возврат ')+label:''
  const reason=status.reason||alert||(missing?'Догрузить историю':s.partial?'Пропуски в архиве':'')
  return {day:today,bars,stamp:days.at(-1).stamp,...status,partial:!!reason,reason,
    today:s.today,days:s.covered,rank:s.rank,avg:s.avg,total:s.total,rolling:s.rolling,from:s.first}
}
