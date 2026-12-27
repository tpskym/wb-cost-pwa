import {npdMonth,selectOzonNpdReport,isWbBuyoutNotice} from './npd-tax-data.js?v=0.2.587'
const month=(today,n)=>new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)-1-n,1)).toISOString().slice(0,7)
const name=(market,m)=>'finance-'+market+'-'+m
const unavailable=()=>Object.assign(Error('Сервер ещё не подготовил финансовый отчёт за этот период.'),{code:'REPORT_MISSING'})
export async function prepareFinance({keys,today,call,save,load,previous={}}){
 const index={...previous},now=Date.now(),errors=[]
 const request=(market,op,body)=>call({kind:'market',market,op,body})
 const cursor=(index.cursor||0)%25
 const yesterday=new Date(Date.parse(today)-86400000).toISOString().slice(0,10)
 const focus=month(yesterday,0),last=month(today,1)
 const synced=stamp=>stamp&&new Date(stamp+10800000).toISOString().slice(0,10)===today
 if(keys.wbToken){
  const m=!synced(index.current)?focus:month(today,1+cursor%24)
  const {from,to}=npdMonth(m),through=to<today?to:today
  const wb=await load(name('wb',m))||{}
  if(!synced(wb.at)&&(!wb.at||m===focus||m===last||wb.to!==through)){
   try{
    const rows=await request('wb','npdSalesReports',{dateFrom:from,dateTo:through,period:'daily',limit:1000,offset:0})
    if(!Array.isArray(rows)||rows.length>=1000||(!rows.length&&wb.rows?.length))throw unavailable()
    const reports=new Map(rows.map(r=>[String(r.reportId),r]))
    for(const row of wb.rows||[])if(!reports.has(String(row.reportId)))reports.set(String(row.reportId),row)
    await save(name('wb',m),{rows:[...reports.values()],from,to:through,at:now})
    if(m===focus)index.current=now
   }catch{errors.push('wb-finance')}
  }
  const docMonth=month(today,cursor)
  const old=await load(name('docs',docMonth))||{}
  if(!old.at||!synced(old.at)&&cursor<=1||old.pending){
   try{
    const {from,to}=npdMonth(docMonth)
    const end=new Date(Date.parse(to)+7*86400000).toISOString().slice(0,10)
    const endTime=end<today?end:today
    const list=await request('wb','npdDocuments',{beginTime:from,endTime,limit:50,offset:0})
    const docs=list.data.documents
    if(docs.length>=50||!docs.length&&old.docs?.length)throw unavailable()
    const files={...old.files},needed=docs.filter(d=>isWbBuyoutNotice(d)||/отч[её]т.*реализац/iu.test(d.category||''))
    const missing=needed.filter(d=>d.serviceName&&!Object.hasOwn(files,d.serviceName))
    for(const d of missing.slice(0,1)){
     const extension=d.extensions.find(x=>x==='zip')||d.extensions[0]
     const raw=await request('wb','npdDocument',{serviceName:d.serviceName,extension})
     if(!raw?.data?.document)throw unavailable()
     Object.defineProperty(files,d.serviceName,{value:raw,enumerable:true})
    }
    await save(name('docs',docMonth),{docs,files,from,endTime,at:now,pending:missing.length>1})
   }catch{errors.push('wb-docs')}
  }
 }
 if(keys.ozonKey){
  const m=index.job?.m||month(today,cursor||1)
  const old=await load(name('ozon',m))
  index.checked={...index.checked}
  for(const k of Object.keys(index.checked))if(k<month(today,24))delete index.checked[k]
  if(index.job||!old?.at&&!synced(index.checked[m])){
   index.checked[m]=now
   try{
    if(!index.job){
     let list
     const {number}=await selectOzonNpdReport(npdMonth(m),async(...args)=>(list=await request(...args)))
     const {code}=await request('ozon','npdRealizationCreate',{number})
     if(!code)throw unavailable()
     index.job={m,number,code,list,at:now}
    }
    const {result}=await request('ozon','npdRealizationInfo',{code:index.job.code})
    if(result?.status==='success'&&result.fileBase64){
     const {list,number}=index.job
     await save(name('ozon',m),{list,number,fileBase64:result.fileBase64,at:now})
     delete index.job
    }else if(!['processing','waiting'].includes(result?.status))throw unavailable()
   }catch{
    if(index.job&&now-index.job.at>3600000)delete index.job
    errors.push('ozon-docs')
   }
  }
 }
 index.cursor=(cursor+1)%25
 await save('finance-index',index)
 return {errors}
}
const monthOf=s=>String(s||'').slice(0,7)
export async function financeRead(req,get){
 const {market,op,body:b}=req
 if(!op.startsWith('npd'))return
 if(market==='wb'){
  if(op==='npdSalesReports'){
   const from=b.dateFrom.slice(0,10),to=b.dateTo.slice(0,10)
   const all=[]
   if(!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||to<from)throw unavailable()
   for(let i=0;;i++){
    if(i>24)throw unavailable()
    const m=month(from,-i)
    const data=await get(name('wb',m))
    if(!data||data.from>(i?m+'-01':from)||data.to<(m===monthOf(to)?to:npdMonth(m).to))throw unavailable()
    all.push(...data.rows.filter(r=>r.dateFrom.slice(0,10)>=from&&r.dateFrom.slice(0,10)<=to))
    if(m===monthOf(to))break
   }
   return all.slice(b.offset||0,(b.offset||0)+(b.limit||1000))
  }
  if(op==='npdDocuments'){
   const data=await get(name('docs',monthOf(b.beginTime)))
   if(!data||data.endTime<b.endTime)throw unavailable()
   return {data:{documents:data.docs.slice(b.offset,b.offset+b.limit)}}
  }
  if(op==='npdDocument'){
   const now=new Date(Date.now()+10800000).toISOString().slice(0,10)
   for(let n=0;n<25;n++){
    const data=await get(name('docs',month(now,n)))
    if(data?.files&&Object.hasOwn(data.files,b.serviceName))return data.files[b.serviceName]
   }
   throw unavailable()
  }
 }
 if(op==='npdRealizationList'){
  const data=await get(name('ozon',monthOf(b.from)))
  if(!data)throw unavailable()
  return data.list
 }
 if(op==='npdRealizationCreate'||op==='npdRealizationInfo'){
  const now=new Date(Date.now()+10800000).toISOString().slice(0,10)
  const code=String(b.code||'')
  for(let n=1;n<25;n++){
   const m=month(now,n)
   if(code&&code!==m)continue
   const data=await get(name('ozon',m))
   if(!data)continue
   if(op==='npdRealizationCreate'&&data.number===b.number)return {code:m}
   if(code===m)return {result:{status:'success',fileBase64:data.fileBase64}}
  }
  throw unavailable()
 }
}
