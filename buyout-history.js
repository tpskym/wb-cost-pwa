import {financeReports,closedOzonDay} from './daily-finance.js?v=0.2.546'
import {dayKey,validDay} from './ozon-analytics.js?v=0.2.542'

const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
function pieces(items){
  if(!Array.isArray(items)||items.some(i=>!Number.isSafeInteger(i.quantity)||i.quantity<1))return null
  return items.reduce((sum,i)=>sum+i.quantity,0)
}

// Both clients pass the selected account's sales. The chart window must never
// limit the total. Count returns on the original sale using daily profit rules.
export function buyoutHistory(db,keys,today=dayKey(new Date()),windowDays=7){
  const {sales,ozon}=financeReports(db,keys,today)
  const markets=[keys.wbToken&&'wb',keys.ozonKey&&'ozon'].filter(Boolean)
  const valid=d=>validDay(d)&&d>='2022-01-01'&&d<=today
  const recorded=[...(keys.wbToken?sales.keys():[]),...(keys.ozonKey?ozon.keys():[])].filter(valid).sort()
  const starts=(db.orderSnapshots??[]).filter(s=>markets.includes(s.source?.split('-')[0])).flatMap(s=>[s.from,s.historyStart]).filter(valid).sort()
  const limit=shift(today,-89)
  const requested=[starts[0]||limit,recorded[0],shift(today,-6)].filter(Boolean).sort()[0]
  const from=requested<limit?limit:requested
  const start=[from,recorded[0],shift(today,1-windowDays)].filter(Boolean).sort()[0]
  const days=[]
  for(let day=start;day<=today;day=shift(day,1)){
    const sale=day===today?(db.wbBuyouts?.preview?.day===day?db.wbBuyouts.preview:null):sales.get(day)
    const oz=ozon.get(day)
    const wb=keys.wbToken?pieces(sale?.items):null
    const ozCount=keys.ozonKey&&oz&&(day===today||closedOzonDay(oz,day))&&!oz.needsRefunds?pieces(oz.buyouts):null
    const missing=(keys.wbToken&&wb==null)||(keys.ozonKey&&ozCount==null)||(wb==null&&ozCount==null)
    const stamp=Math.max(wb!=null&&Date.parse(sale.updatedAt)||0,ozCount!=null&&Date.parse(oz.updatedAt)||0)
    const row={day,wb,ozon:ozCount,total:missing?null:(wb??0)+(ozCount??0),stamp,review:!!(keys.ozonKey&&oz?.unmatchedRefunds)}
    days.push(row)
    const five=days.slice(-5)
    row.rolling=five.length===5&&five.every(d=>d.total!=null)?five.reduce((n,d)=>n+d.total,0)/5:null
  }
  const visible=days.slice(-7)
  const loaded=days.filter(d=>d.wb!=null||d.ozon!=null)
  const full=days.filter(d=>d.total!=null)
  const last=days.at(-1)
  const todayCount=last.total
  const total=loaded.length?loaded.reduce((n,d)=>n+(d.wb??0)+(d.ozon??0),0):null
  const avg=full.length?Math.round(full.reduce((n,d)=>n+d.total,0)*100/full.length)/100:null
  const rank=todayCount==null?null:1+full.filter(d=>d.total>todayCount).length
  const history=days.filter(d=>d.day>=from)
  const missing=history.filter(d=>d.total==null).length
  const first=loaded[0]?.day
  const span=first?1+(Date.parse(today)-Date.parse(first))/86400000:0
  return {days,markets,summary:{total,avg,rank,today:todayCount,rolling:last.rolling,covered:full.length,
    first,span,partial:full.length<span,review:days.some(d=>d.review)},visible,history,missing}
}

export function buyoutSources(days,keys){
  return [['wb','wb-buyouts',keys.wbToken],['ozon','ozon',keys.ozonKey]].filter(([, ,enabled])=>enabled)
    .map(([key,id])=>({id,missing:days.filter(d=>d[key]==null).map(d=>d.day)}))
}
