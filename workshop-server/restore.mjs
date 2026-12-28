// The Firestore head is the sole commit point for a prepared report.
// An unreadable head is never permission to replace it.
export async function fetchPrepared({id,label,get,read,sha,names,now}){
 let head
 try{head=await get(id)}
 catch(e){
  if(e.status===404)return {status:'absent',condition:{exists:false}}
  throw e
 }
 const bad=()=>{throw Error('report verification')}
 if(!Number.isFinite(Date.parse(head.updateTime)))bad()
 const unpack=box=>{
  const entry=read(id,box)
  if(entry?.v!==1||typeof entry.name!=='string'||names(entry.name).id!==id||
   ![0,1].includes(entry.bank)||!Number.isSafeInteger(entry.at)||entry.at<0||entry.at>now()+300000)bad()
  return entry
 }
 let box=head.box,entry=unpack(box)
 if('chunks' in entry){
  if(!Number.isInteger(entry.chunks)||entry.chunks<1||entry.chunks>8||'data' in entry)bad()
  const pieces=[]
  for(let i=0;i<entry.chunks;i++){
   const part=await get(sha(label+':'+entry.bank+':'+i))
   pieces.push(part.box)
  }
  box=pieces.join('')
  const full=unpack(box)
  if(full.name!==entry.name||full.at!==entry.at||full.bank!==entry.bank||'chunks' in full)bad()
  entry=full
 }
 if(entry.data===null||typeof entry.data!=='object')bad()
 return {entry,box,status:'restored',condition:{updateTime:head.updateTime}}
}

function requireCoverage(ok){
 if(!ok)throw Error('incomplete history')
}
function sameRows(before,after,key){
 if(!before?.length)return
 requireCoverage(Array.isArray(after))
 const ids=new Map()
 for(const row of after){
  const id=key(row)
  ids.set(id,(ids.get(id)||0)+1)
 }
 for(const row of before){
  const id=key(row)
  requireCoverage(ids.get(id)>0)
  ids.set(id,ids.get(id)-1)
 }
}
function keepStamps(before,after,oldest){
 for(const [key,stamp] of Object.entries(before||{}))
  if(key>=oldest)requireCoverage(after?.[key]>=stamp)
}
// A later write time alone does not establish that the source snapshot
// was complete. Check coverage before queuing and again against the head.
export function guardReport(old,next){
 if(!old)return
 const {name,data,at}=next
 if(old.name!==name){
  if(!/-\d{4}-\d{2}$/.test(name)||old.name.slice(-7)>=name.slice(-7))throw Error('older month')
  return
 }
 const prior=old.data
 requireCoverage(at>=old.at)
 if(prior.at)requireCoverage(data.at>=prior.at)
 if(prior.today)requireCoverage(data.today>=prior.today)
 if(name==='orders-index'){
  for(const key of ['wbReportSales','wbReportOrders','wbOrders','accrualTypes'])
   if(prior[key])requireCoverage(data[key]>=prior[key])
  const oldest=new Date(at+10800000-729*86400000).toISOString().slice(0,7)
  for(const key of ['ozonFbo','ozonFbs'])keepStamps(prior[key],data[key],oldest)
 }
 if(name==='finance-index'&&prior.current)requireCoverage(data.current>=prior.current)
 if(name==='analytics-index'){
  const oldest=new Date(at+10800000-729*86400000).toISOString().slice(0,10)
  for(const key of ['wb','ozon'])keepStamps(prior[key],data[key],oldest)
 }
 if(!/-\d{4}-\d{2}$/.test(name))return
 if(prior.from)requireCoverage(data.from<=prior.from)
 for(const key of ['to','endTime'])if(prior[key])requireCoverage(data[key]>=prior[key])
 if(name.startsWith('orders-accrualDay-')){
  for(const [date,day] of Object.entries(prior.days)){
   const current=data.days?.[date]
   requireCoverage(Array.isArray(current?.rows)&&current.at>=day.at)
   sameRows(day.rows,current.rows,r=>String(r.accrual_id))
  }
 }else if(name.startsWith('orders-')){
  sameRows(prior.rows,data.rows,r=>String(r.order?.id??r.posting_number??(name.startsWith('orders-wbReportSales-')?r.saleID:r.srid)))
 }else if(name.startsWith('finance-')){
  sameRows(prior.rows,data.rows,r=>String(r.reportId))
  sameRows(prior.docs,data.docs,r=>r.serviceName)
  for(const key of Object.keys(prior.files||{}))requireCoverage(Object.hasOwn(data.files||{},key))
  if(prior.fileBase64)requireCoverage(data.fileBase64)
 }else if(name.startsWith('analytics-')){
  for(const [day,before] of Object.entries(prior)){
   const after=data[day]
   requireCoverage(after)
   if(before.byCampaign){
    if(before.account!==after.account)continue
    for(const [campaign,rows] of Object.entries(before.byCampaign))
     requireCoverage(after.byCampaign?.[campaign]?.length>=rows.length)
   }else{
    requireCoverage(Array.isArray(after.rows))
    sameRows(before.rows,after.rows,r=>String(r.product?.nmId??r.sku))
   }
  }
 }
}
