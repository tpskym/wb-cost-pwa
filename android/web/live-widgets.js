// Display the time of the source report, rather than the time of a cache read.
export function markLiveWidgets(widget,keys,snapshot,now=Date.now(),db){
  const parts=snapshot?.parts
  if(!parts&&!globalThis.Android?.liveKey)return
  if(parts)widget.server=serverSummary(snapshot,now)
  // Firebase may publish a newer envelope with one older report. Only the
  // clocks of the rows actually committed to the phone date the totals.
  const orders=new Map(db?.orderSnapshots?.map(o=>[o.source,o]))
  const preview=db?.wbBuyouts?.preview
  const days=db?.ozonAnalytics?.accounts?.find(a=>a.clientId===keys.ozonClient)?.days
  function stored(name,day){
    if(name==='wbReportSales')return preview?.day===day?Date.parse(preview.updatedAt):0
    if(name==='ozonDays')return Date.parse(days?.find(d=>d.date===day)?.updatedAt)
    const source=name==='wbReportOrders'?'wb-fbw':name.startsWith('wb')?'wb-fbs':name
    const saved=orders.get(source)
    if(!saved||saved.to<day||saved.from>day)return 0
    return saved.sourceTimes?.[name]??(name==='wbStatuses'?0:Date.parse(saved.updatedAt))
  }
  const wb=keys.wbToken?['wbOrders','wbStatuses','wbReportOrders']:[]
  const ozon=keys.ozonKey?['ozon-fbs','ozon-fbo']:[]
  function mark(d,names){
    if(!d?.day||!names.length||!d.stamp)return
    const withTime=(issue,stamp)=>{
      const date=new Date(stamp+10800000).toISOString()
      const today=new Date(now+10800000).toISOString().slice(0,10)
      const day=date.slice(0,10)===today?'':date.slice(8,10)+'.'+date.slice(5,7)+' '
      return issue+' · '+day+date.slice(11,16)
    }
    const clocks=names.map(name=>stored(name,d.day))
    const times=clocks.filter(at=>Number.isFinite(at)&&at>0)
    if(times.length){
      d.refreshedAt=d.stamp
      d.stamp=Math.min(...times)
    }
    const error=d.failed||/^(WB|Ozon)( \+ Ozon)? · /.test(d.reason)
    if(error&&d.reason)d.reason=withTime(d.reason,d.stamp)
    if(!parts)return
    const feeds=names.map(name=>parts[name])
    if(feeds.some(p=>!p?.at||p.to<d.day||p.from>d.day))return
    const older=feeds.some((p,i)=>{
      const local=clocks[i]||(!db?d.stamp:0)
      const day=names[i]==='ozonDays'&&p.rows?.find(row=>row.date===d.day)
      return p.at<local||day&&Date.parse(day.updatedAt)<local
    })
    const stamp=d.stamp
    if(!older&&Math.min(...feeds.map(p=>p.at))>stamp)return
    d.live=true
    const failure=k=>snapshot.errors?.[k]||snapshot.errors?.[k.startsWith('wb')?'wb':'ozon']
    const limited=names.find(k=>Number(failure(k))===429)
    const issue=snapshot.offline?'Нет связи':older?'Старая копия':limited?(limited.startsWith('wb')?'Лимит WB':'Лимит Ozon'):
      names.some(failure)||now-stamp>20*60000?'Задержка':''
    if(issue&&(!error||snapshot.offline)){
      d.partial=true
      d.reason=withTime(issue,stamp)
    }
  }
  mark(widget.wb,wb)
  mark(widget.ozon,ozon)
  mark(widget.all,[...wb,...ozon])
  mark(widget.created,[...wb,...ozon])
  mark(widget.buyouts,[...(wb.length?['wbReportSales']:[]),...(ozon.length?['ozonDays']:[])])
  if(widget.combined)widget.combined.ordersStamp=widget.all?.stamp||0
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
