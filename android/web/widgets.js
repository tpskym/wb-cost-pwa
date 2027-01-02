import {buyoutWeek,financeSnapshots} from './finance.js'
import {cartSnapshot} from './cart.js'
import {createdOrders,completeToday} from './cards.js'
import {dailyOrderCounts} from 'pwa/marketplace-orders.js'
import {adRatio,promotionSummaryDays,shiftDay} from 'pwa/ozon-promotion.js'
import {dayKey} from 'pwa/ozon-analytics.js'

const round=(n,p=1)=>Number(n.toFixed(p))
// A failed source keeps its last successful rows. Never put response bodies or credentials on the launcher.
const issues=new Map(),success=new Map()
export function recentWidgetSource(id,now=Date.now()){
  const time=success.get(id)
  return time!=null&&now>=time&&now-time<(id.startsWith('wb')?61000:15000)&&dayKey(new Date(time))===dayKey(new Date(now))
}
export function widgetResult(id,error){
  if(!error){issues.delete(id);success.set(id,Date.now());return}
  success.delete(id)
  const text=String(error.message||'')
  const status=error.status||Number(text.match(/HTTP (\d{3})/)?.[1])
  let reason='нет ответа',retry=0
  if(id==='wb-money'&&error.code==='REPORT_MISSING')reason='нет отчёта'
  else if(text==='missing')reason='нет ключа'
  else if(text==='performance')reason='нужен Performance'
  else if(text==='partial')reason='не все кампании'
  else if(text==='empty')reason='нет данных'
  else if(text==='retained')reason='не обновлено'
  else if(status===401||status===403)reason='нет доступа'
  else if(status===429){
    reason='лимит'
    retry=Math.max(65,Number(error.retryAfter)||0,Number(error.retryAfterMs)/1000||0)
  }else if(error.name==='TimeoutError'||/не ответил|не завершена/.test(text)){
    reason='таймаут';retry=65
  }else if(error.message==='storage'||/сохранить|хранения/.test(text))reason='память'
  else if(error.message==='busy'){reason='идёт загрузка';retry=65}
  else if(!status||status>=500)retry=65
  else reason='ошибка '+status
  issues.set(id,{reason,retry})
}
// Only return fixed labels, never a marketplace response or an order ID.
export function orderIssues(ids){
  const names={'wb-fbs':'WB FBS','wb-fbw':'WB FBW','ozon-fbs':'Ozon FBS','ozon-fbo':'Ozon FBO'}
  return ids.filter(id=>names[id]&&issues.has(id)).map(id=>names[id]+' · '+issues.get(id).reason).join('\n')
}
export function widgetRetrySeconds(ids=issues.keys()){
  const delay=Math.max(0,...[...ids].map(id=>issues.get(id)?.retry||0))
  return delay<900?Math.ceil(delay):0
}
function health(ids){
  const failed=ids.filter(id=>issues.has(id))
  if(!failed.length)return {}
  const name=id=>id.startsWith('wb')?'WB':'Ozon'
  const source=new Set(failed.map(name)).size>1?'WB + Ozon':name(failed[0])
  const reasons=new Set(failed.map(id=>issues.get(id).reason))
  return {partial:true,failed:failed.length===ids.length,reason:source+' · '+(reasons.size===1?[...reasons][0]:'ошибки')}
}
const updated=sources=>Math.max(0,...sources.map(s=>Date.parse(s.updatedAt)).filter(Number.isFinite))
export function salesMetrics(snapshots,expected){
  const sources=snapshots.filter(s=>expected.includes(s.source))
  if(!sources.length)return health(expected)
  const start=sources.map(s=>s.from).sort().at(-1)
  // A late report must not shift the entire chart back to yesterday.
  const day=sources.map(s=>s.to).sort().at(-1)
  if(!start||!day||start>day)return {}
  const stamp=updated(sources.filter(s=>s.to===day))
  const counts=new Map(dailyOrderCounts(sources.flatMap(s=>s.rows)).map(s=>[s.day,s.wb+s.ozon]))
  const n=1+(Date.parse(day)-Date.parse(start))/86400000
  const days=Array.from({length:n},(_,i)=>counts.get(shiftDay(start,i))??0)
  // Match sharedOrderPeriod in the report. Keep today's graph when one feed
  // is a day late, but don't include that partial day in the historical mean.
  const through=sources.map(s=>s.to).sort()[0]
  const complete=expected.every(id=>sources.some(s=>s.source===id))
  const covered=complete&&through>=start?days.slice(0,1+(Date.parse(through)-Date.parse(start))/86400000):[]
  const total=covered.length?covered.reduce((a,b)=>a+b,0):null,today=days.at(-1)
  const bars=days.slice(-14)
  const smooth=bars.map((_,i)=>{
    const end=n-bars.length+i+1
    return end<5||end>covered.length?null:days.slice(end-5,end).reduce((a,b)=>a+b,0)/5
  })
  return {day,start,through,days:covered.length,stamp,partial:covered.length!==n||n<5,...health(expected),total,today,avg:covered.length?Math.round(total*100/covered.length)/100:null,rank:n>1&&covered.length===n?1+days.filter(v=>v>today).length:null,
    bars,smooth,rolling:smooth.at(-1)}
}

export function snapshot(db,credentials,now=new Date()){
  const today=dayKey(now)
  const wb=credentials.wbToken?['wb-fbs','wb-fbw']:[]
  const ozon=credentials.ozonKey?['ozon-fbs','ozon-fbo']:[]
  const rows=db.ozonPromotion.products.flatMap(p=>p.performance?.rows??[]).filter(r=>r.day===today)
  const ad=promotionSummaryDays(rows).get(today)
  const rate=adRatio(ad?.totals)
  const ads={day:db.adsStamp?dayKey(new Date(db.adsStamp)):today,stamp:db.adsStamp??0,partial:!!db.adsPartial,
    ...ad?.totals,...health(['ads']),ratio:rate==null?null:round(rate,2)}
  if(ads.stamp&&now.getTime()-ads.stamp>2*3600000&&!ads.reason){
    ads.partial=true
    ads.reason='Сервер · старые данные'
  }
  const sales=ids=>salesMetrics(db.orderSnapshots,ids)
  const orders=createdOrders(db,today)
  const ids=[...wb,...ozon]
  const current=db.orderSnapshots.filter(s=>ids.includes(s.source)&&s.to>=today&&s.from<=today)
  const count=market=>current.some(s=>s.source.startsWith(market+'-'))?
    orders.filter(o=>o.rows[0].source.startsWith(market+'-')).length:null
  const created={day:today,stamp:updated(current),partial:!completeToday(db,credentials,today),...health(ids),
    total:current.length?orders.length:null,wb:count('wb'),ozon:count('ozon')}
  const all=sales(ids)
  return {created,ads,all,buyouts:buyoutWeek(db,credentials,today,health),...financeSnapshots(db,credentials,today,health),wb:sales(wb),ozon:sales(ozon),...cartSnapshot(db,today,all,health)}
}
