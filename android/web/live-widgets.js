// Display the time of the source report, rather than the time of a cache read.
export function markLiveWidgets(widget,keys,snapshot,now=Date.now()){
  const parts=snapshot?.parts
  if(!parts)return
  widget.server=serverSummary(snapshot,now)
  const wb=keys.wbToken?['wbOrders','wbStatuses','wbReportOrders']:[]
  const ozon=keys.ozonKey?['ozon-fbs','ozon-fbo']:[]
  function mark(d,names){
    if(!d?.day||!names.length||!d.stamp)return
    const feeds=names.map(name=>parts[name])
    if(feeds.some(p=>!p?.at||p.to<d.day||p.from>d.day))return
    // A snapshot can cover both accounts even when updating just one widget.
    // Never mark untouched older local data as newly refreshed.
    const stamp=Math.min(...feeds.map(p=>p.at))
    if(stamp>d.stamp||d.stamp>snapshot.at+1000)return
    d.refreshedAt=d.stamp
    d.stamp=stamp
    d.live=true
    const limited=names.find(k=>snapshot.errors?.[k]===429)
    const issue=limited?(limited.startsWith('wb')?'Лимит WB':'Лимит Ozon'):snapshot.offline?'Нет связи':
      names.some(k=>k in (snapshot.errors??{}))||now-stamp>20*60000?'Задержка':''
    if(issue&&!d.reason){
      d.partial=true
      const date=new Date(stamp+10800000).toISOString()
      const label=date.slice(0,10)===d.day?date.slice(11,16):date.slice(8,10)+'.'+date.slice(5,7)
      d.reason=issue+' · '+label
    }
  }
  mark(widget.wb,wb)
  mark(widget.ozon,ozon)
  mark(widget.all,[...wb,...ozon])
  mark(widget.created,[...wb,...ozon])
  mark(widget.buyouts,[...(wb.length?['wbReportSales']:[]),...(ozon.length?['ozonDays']:[])])
  if(widget.combined)widget.combined.ordersStamp=widget.all?.refreshedAt||widget.all?.stamp||0
}

// Only transfer clock and progress fields to the account-scoped widget file.
export function serverSummary(snapshot,now=Date.now()){
  const source=snapshot.server
  const time=t=>Number.isSafeInteger(t)&&t>0&&t<=now+300000?t:0
  const out={at:time(source?.at)||time(snapshot.at),wb:time(source?.wb),ozon:time(source?.ozon),
    offline:snapshot.offline===true}
  if(!out.at)return
  const r=source?.recovery
  const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
    Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
  // The Mac selects up to 30 days after downtime, or 60 after database loss.
  if(r&&validDay(r.from)&&validDay(r.to)&&Number.isInteger(r.total)&&r.total>0&&r.total<=60&&
    Date.parse(r.to)-Date.parse(r.from)===(r.total-1)*86400000&&Number.isInteger(r.done)&&r.done>=0&&r.done<=r.total){
    out.recovery={from:r.from,to:r.to,total:r.total,done:r.done,
      complete:r.complete===true&&r.done===r.total,truncated:r.truncated===true}
  }
  return out
}
