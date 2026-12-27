// Display the time of the source report, rather than the time of a cache read.
export function markLiveWidgets(widget,keys,snapshot,now=Date.now()){
  const parts=snapshot?.parts
  if(!parts)return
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
    const issue=limited?(limited.startsWith('wb')?'Лимит WB':'Лимит Ozon'):snapshot.offline?'Нет связи с сервером':
      names.some(k=>k in (snapshot.errors??{}))||now-stamp>25*60000?'Сервер · старые данные':''
    if(issue&&!d.reason){
      d.partial=true
      d.reason=issue+' · '+new Date(stamp+10800000).toISOString().slice(11,16)
    }
  }
  mark(widget.wb,wb)
  mark(widget.ozon,ozon)
  mark(widget.all,[...wb,...ozon])
  mark(widget.created,[...wb,...ozon])
  mark(widget.buyouts,[...(wb.length?['wbReportSales']:[]),...(ozon.length?['ozonDays']:[])])
  if(widget.combined)widget.combined.ordersStamp=widget.all?.refreshedAt||widget.all?.stamp||0
}
