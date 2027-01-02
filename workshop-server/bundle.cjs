const esbuild=require('../node_modules/esbuild'),path=require('node:path'),fs=require('node:fs')
esbuild.build({
 entryPoints:['server.mjs'],bundle:true,platform:'node',format:'esm',outfile:'build/server.mjs',
 plugins:[{name:'workshop',setup(build){
 build.onResolve({filter:/^server:destination$/},()=>({path:path.resolve('destination.mjs')}))
 build.onResolve({filter:/^server:emergency-orders$/},()=>({path:path.resolve('catchup.mjs')}))
 build.onResolve({filter:/^server:wb-daily$/},()=>({path:path.resolve('wb-daily.mjs')}))
 build.onResolve({filter:/^fflate$/},()=>({path:path.resolve('../node_modules/fflate/esm/browser.js')}))
 build.onResolve({filter:/^pwa\/|\?v=/},a=>({path:path.resolve(a.resolveDir,a.path.replace(/^pwa\//,path.resolve('..')+'/').split('?')[0])}))
 // Expose the same photo lookup and amount formatter only in the server bundle.
 build.onLoad({filter:/[/]alerts[.]js$/},({path})=>{
  const original=fs.readFileSync(path,'utf8')
  const contents=original.replace('return {prepare,delivered,buyouts,','return {exceptions:send,prepare,delivered,buyouts,')
  if(contents===original)throw Error('Проверить отправку уведомлений')
  return {contents}
 })
 // Change only the Mac scheduler. Desktop direct reads and Android readers
 // still use the same document schema and exact date boundaries.
 build.onLoad({filter:/prepared-(finance|analytics)[.]js$/},({path})=>{
  let contents=fs.readFileSync(path,'utf8')
  function change(before,after){
   if(!contents.includes(before))throw Error('Проверить планировщик '+path)
   contents=contents.replace(before,after)
  }
  if(path.endsWith('prepared-finance.js')){
   change('prepareFinance({keys,today,call,save,load,previous={}})','prepareFinance({keys,today,call,save,load,previous={},plan})')
   const start=contents.indexOf('  const m=!synced(index.current)')
   const end=contents.indexOf('  const docMonth=',start)
   if(start<0||end<=start)throw Error('Проверить загрузку отчётов WB')
   contents="import {wbDaily} from 'server:wb-daily'\n"+contents.slice(0,start)+
    `  try{await wbDaily({index,request,load,save,now,today,yesterday,focus,last,month,cursor,synced,plan})}
  catch(e){if(e.code==='budget')throw e;errors.push('wb-finance')}
`+contents.slice(end)
   change(" if(keys.wbToken){", " if(plan?.emergency&&!keys.wbToken)return {errors}\n if(keys.wbToken){")
   change('  const docMonth=',`  if(plan?.emergency){
   if(JSON.stringify(previous)!==JSON.stringify(index))await save('finance-index',index)
   return {errors}
  }
  const docMonth=`)
   change('if(index.job||!old?.at&&!synced(index.checked[m]))',`const absent=index.absent??={}
  for(const k of Object.keys(absent))if(k<month(today,24)||absent[k]<=now)delete absent[k]
  if(index.job||!old?.at&&!absent[m]&&!synced(index.checked[m]))`)
   change('   try{\n    if(!index.job){\n     let list', '   let list\n   try{\n    if(!index.job){')
   change("   }catch{\n    if(index.job&&", "   }catch(error){\n    if(index.job&&")
   change("    errors.push('ozon-docs')",`    if(Array.isArray(list?.reports)&&!list.reports.length){
     // No document is not a zero-valued report. Do not write a placeholder.
     if(m<month(today,2))absent[m]=now+7*86400000
    }else{
     if(!index.job&&(!list||error.status===429))delete index.checked[m]
     errors.push('ozon-docs')
    }`)
  }else{
   change('const target=dueDay(history,today,365)','const target=ctx.plan?.funnel.wb||dueDay(history,today,365)')
   change('const prior=dueDay(history,today,730)','const prior=ctx.plan?.funnel.ozon||dueDay(history,today,730)')
   // The order of SKUs on a live week can change between paginated calls.
   // Keep one request per scheduled pass and publish only a complete day.
   change(" const stage=index.ozPage?await load('analytics-ozon-stage'):null",` const pending=index.ozPage?await load('analytics-ozon-stage'):null
 const stage=pending?.from===pending?.to&&(!pending||pending.to===today||history[today])?pending:null
 if(!stage)delete index.ozPage`)
   change("  to=!history[today]||!index.older||prior>=shiftDay(today,-6)?today:prior","  to=!history[today]||!index.older?today:prior")
   change("  from=to===today?shiftDay(today,-6):[shiftDay(today,-729),shiftDay(to,-13)].sort().at(-1)","  from=to")
   change(" const seen=new Set(rows.map(r=>r.sku+'/'+r.day))"," if(stage)delete index.ozPage\n const seen=new Set(rows.map(r=>r.sku+'/'+r.day))")
   change(' if(!skus.length)return',` if(!skus.length)return
 const start=skus.indexOf(index.queryNext)
 if(start>0)skus.push(...skus.splice(0,start))`)
   change(' index.queries=from',` if(!bySales)index.queryNext=skus[(skus.indexOf(batch.at(-1))+1)%skus.length]
 index.queries=from`)
  }
  return {contents}
 })
 build.onLoad({filter:/relay-execute[.]js$/},({path})=>{
  const original=fs.readFileSync(path,'utf8')
  const contents=original.replace("scalar(x,'date accrual_id sku quantity')","scalar(x,'date accrual_id sku quantity unit_number accrued_category')")
   .replace('date lastChangeDate nmId barcode warehouseName','regionName date lastChangeDate nmId barcode warehouseName')
  if(!contents.includes('regionName date')||!contents.includes('unit_number accrued_category'))throw Error('Проверить поля начислений Ozon и регион WB')
  return {contents}
 })
 // Upgrade cached pre-shipment days through the normal bounded history queue.
 build.onLoad({filter:/prepared-orders[.]js$/},({path})=>{
  let original=fs.readFileSync(path,'utf8')
  // Reuse normal pagination, rate windows and the eight-day cap. Refresh
  // already closed accruals again once the requested holes have been filled.
  for(const [before,after] of [
   ["const wbFields='date ", "const wbFields='regionName date "],
   ["financial_data:pick(p.financial_data,'cluster_to')","financial_data:{cluster_to:locationLabel(p.financial_data?.cluster_to)}"],
   ['rows=received.map(r=>pick(r,wbFields))','rows=received.map(r=>pick({...r,regionName:locationLabel(r.regionName)},wbFields))'],
   ['    const grouped=new Map()', "    if(op==='wbOrders')await archiveDestinations(rows,months(wbFrom,today),load)\n    const grouped=new Map()"],
   ['previous,statsNext,now=','previous,statsNext,plan,now='],
   [' const errors=[]', ` const errors=[]
 const emergency=emergencyOrders(index,plan,at)`],
   ['if(!due(index[op],6))','if(emergency?(!plan.orders.has(op)||!emergency.ready(op)):(!plan?.orders.has(op)&&!due(index[op],6)))'],
   ['   await attempt(op,async()=>{',`   emergency?.mark(op)
   const firstMonth=emergency?[...plan.wbMonths[op]].sort()[0]:null
   const first=firstMonth?([wbFrom,firstMonth+'-01'].sort()[1]):wbFrom
   await attempt(op,async()=>{`],
   ['rows=await wbFbs(wbFrom,today,call)',`{
     if(!emergency)rows=await wbFbs(wbFrom,today,call)
     else{
      rows=[]
      for(const m of months(first,today))if(plan.wbMonths[op].has(m.month))
       rows.push(...await wbFbs(m.from,m.to,call))
     }
    }`],
   ["dateFrom:wbFrom+'T00:00:00'", "dateFrom:first+'T00:00:00'"],
   ['for(const range of months(wbFrom,today)){',`for(const range of months(first,today)){
     if(emergency&&!plan.wbMonths[op].has(range.month))continue`],
   ['if(recent?!due(stamps[range.month],4):stamps[range.month]||backfill--<=0)',
    `const slot=op+'-'+range.month
    if(emergency&&!emergency.selected(op,slot))continue
    emergency?.mark(slot)
    if(!emergency&&!plan?.orders.has(slot)&&(recent?!due(stamps[range.month],4):stamps[range.month]||backfill--<=0))`],
   ["  await attempt('accrualTypes',async()=>{",`  if(!emergency||(plan.types||plan.batch.size)&&(!plan.types||emergency.ready('types')))await attempt('accrualTypes',async()=>{`],
   ['if(!types||due(index.accrualTypes,24)){',`if(!types||!emergency&&due(index.accrualTypes,24)){
    emergency?.mark('types')`],
   ['let left=8',`let left=8
   const pendingDays=new Set(plan?.batch)
   if(pendingDays.size)index.recoveryCursor=[...pendingDays].at(-1)
   else delete index.recoveryCursor`],
   ['const prior=data.days[date]',`const prior=data.days[date]
     if(emergency){
      if(!pendingDays.has(date)||!emergency.ready(date))continue
      emergency.mark(date)
     }
     if(!pendingDays.delete(date)&&(left<=pendingDays.size||plan?.accrual.has(date)))continue`],
   ['if(prior&&(date===today?', 'if(!plan?.accrual.has(date)&&prior&&(date===today?']
  ]){
   if(!original.includes(before))throw Error('Проверить приоритет истории заказов')
   original=original.replace(before,after)
  }
  const contents="import {archiveDestinations,locationLabel} from 'server:destination'\nimport {emergencyOrders} from 'server:emergency-orders'\n"+original.replace('prior&&(date===today?', 'prior&&(prior.shipmentVersion===1||!prior.rows.some(r=>r.posting?.products?.some(p=>p.commission)&&!r.posting.posting_number&&!r.posting.number))&&(date===today?')
   .replace('data.days[date]={at,rows}', 'data.days[date]={at,rows,shipmentVersion:1}')
  if(!contents.includes('prior.shipmentVersion')||!contents.includes('shipmentVersion:1'))throw Error('Проверить формат истории Ozon')
  return {contents}
 })
 build.onLoad({filter:/(ozon-analytics|marketplace-orders)\.js$/},({path})=>{
 const s=fs.readFileSync(path,'utf8')
 const contents=("import {locationLabel} from 'server:destination'\n"+s).replace('function mergeOrderRows','export function mergeOrderRows').replace('buyouts.push({...line,paid:revenue,','buyouts.push({...line,accrualId:id,paid:revenue,')
 .replace('refunds.push({...line,quantity:', 'refunds.push({...line,accrualId:id,quantity:')
 .replace('readOzonPostingPages(source,period,request,{onProgress,pause})','readOzonPostingPages(source,period,request,{financialData:true,onProgress,pause})')
 .replace('orderId:String(posting.posting_number),sku:',"orderId:String(posting.posting_number),ozonSku:String(product.sku??''),destination:locationLabel(posting.financial_data?.cluster_to),sku:")
 if(path.endsWith('marketplace-orders.js')?
  !contents.includes('destination:locationLabel(')||!contents.includes('financialData:true,onProgress,pause')||!contents.includes('export function mergeOrderRows'):
  !contents.includes('buyouts.push({...line,accrualId:id,paid:revenue,')||!contents.includes('refunds.push({...line,accrualId:id,quantity:'))throw Error('Проверить формат заказов и выкупов')
 return {contents}
 })
 }}]
})
