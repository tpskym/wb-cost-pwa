// A widget may read WB orders alone. Only compare each clock with its own
// predecessor, even when a full refresh also includes the earlier sales report.
const feeds={
 'wb-fbw':['wbReportOrders','wbReportSales','wb-fbw'],
 'wb-fbs':['wbOrders','wbStatuses','wb-fbs'],
 'ozon-fbs':['ozon-fbs'],'ozon-fbo':['ozon-fbo']
}
export function orderTimes(source,saved,evidence){
 const names=feeds[source]
 const current={...evidence.times}
 // A normalized feed is committed after its inputs. Newer raw reports
 // may belong to a later, incomplete cycle and cannot date these rows.
 if(names.length>1&&Number.isFinite(current[source])){
  for(const name of names.slice(0,-1)){
   const raw=evidence.parts?.[name]?.at
   if(Number.isFinite(raw)&&raw<=current[source])current[name]??=raw
  }
 }
 const previous=saved?.sourceTimes||{}
 const clocks={...previous}
 const primary=current[names[0]]??current[source]
 const legacy=Date.parse(saved?.updatedAt)
 const older=[]
 if(names.length>1&&names.some(name=>previous[name]>current[source]&&name!==source))older.push(source)
 for(const name of names){
  if(!Number.isFinite(current[name]))continue
  if(current[name]<previous[name])older.push(name)
  clocks[name]=current[name]
 }
 // Old clients stored a single timestamp. For FBW this is a lower bound
 // on orders, never a reliable comparison point for the sales report.
 if(!names.some(name=>Number.isFinite(previous[name])&&Number.isFinite(current[name]))&&primary<legacy)older.push(names[0])
 return {at:primary??evidence.at,sourceTimes:clocks,older:older.length>0}
}

export function orderNotice(snapshot,used){
 const now=new Date(Date.now()+10800000).toISOString()
 const show=at=>{
  const date=new Date(at+10800000).toISOString()
  return (date.slice(0,10)===now.slice(0,10)?'':date.slice(8,10)+'.'+date.slice(5,7)+' ')+date.slice(11,16)
 }
 const lines=[]
 for(const [market,fields] of [
  ['WB',[['FBS','wbOrders','wb-fbs'],['Статусы','wbStatuses'],['FBW','wbReportOrders','wb-fbw'],['Выкупы','wbReportSales']]],
  ['Ozon',[['FBS','ozon-fbs'],['FBO','ozon-fbo']]]
 ]){
  const parts=[]
  for(const [label,...names] of fields){
   const key=names.find(n=>used.includes(n))
   const at=snapshot.parts[key]?.at
   if(!Number.isFinite(at))continue
   if(key==='wbStatuses'&&used.includes('wbOrders')&&show(snapshot.parts.wbOrders.at)===show(at))continue
   parts.push(label+' '+show(at))
  }
  if(parts.length)lines.push(market+' '+parts.join(' · '))
 }
 return ['Сервер Mac · МСК',...lines].join('\n')
}
