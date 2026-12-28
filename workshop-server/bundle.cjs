const esbuild=require('../node_modules/esbuild'),path=require('node:path'),fs=require('node:fs')
esbuild.build({
 entryPoints:['server.mjs'],bundle:true,platform:'node',format:'esm',outfile:'build/server.mjs',
 plugins:[{name:'workshop',setup(build){
 build.onResolve({filter:/^server:wb-daily$/},()=>({path:path.resolve('wb-daily.mjs')}))
 build.onResolve({filter:/^fflate$/},()=>({path:path.resolve('../node_modules/fflate/esm/browser.js')}))
 build.onResolve({filter:/^pwa\/|\?v=/},a=>({path:path.resolve(a.resolveDir,a.path.replace(/^pwa\//,path.resolve('..')+'/').split('?')[0])}))
 // Change only the Mac scheduler. Desktop direct reads and Android readers
 // still use the same document schema and exact date boundaries.
 build.onLoad({filter:/prepared-(finance|analytics)[.]js$/},({path})=>{
  let contents=fs.readFileSync(path,'utf8')
  function change(before,after){
   if(!contents.includes(before))throw Error('Проверить планировщик '+path)
   contents=contents.replace(before,after)
  }
  if(path.endsWith('prepared-finance.js')){
   const start=contents.indexOf('  const m=!synced(index.current)')
   const end=contents.indexOf('  const docMonth=',start)
   if(start<0||end<=start)throw Error('Проверить загрузку отчётов WB')
   contents="import {wbDaily} from 'server:wb-daily'\n"+contents.slice(0,start)+
    `  try{await wbDaily({index,request,load,save,now,today,yesterday,focus,last,month,cursor,synced})}
  catch(e){if(e.code==='budget')throw e;errors.push('wb-finance')}
`+contents.slice(end)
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
  if(contents===original)throw Error('Проверить поля начислений Ozon')
  return {contents}
 })
 // Upgrade cached pre-shipment days through the normal bounded history queue.
 build.onLoad({filter:/prepared-orders[.]js$/},({path})=>{
  const original=fs.readFileSync(path,'utf8')
  const contents=original.replace('if(prior&&(date===today?', 'if(prior&&(prior.shipmentVersion===1||!prior.rows.some(r=>r.posting?.products?.some(p=>p.commission)&&!r.posting.posting_number&&!r.posting.number))&&(date===today?')
   .replace('data.days[date]={at,rows}', 'data.days[date]={at,rows,shipmentVersion:1}')
  if(!contents.includes('prior.shipmentVersion')||!contents.includes('shipmentVersion:1'))throw Error('Проверить формат истории Ozon')
  return {contents}
 })
 build.onLoad({filter:/(ozon-analytics|marketplace-orders)\.js$/},({path})=>{
 const s=fs.readFileSync(path,'utf8')
 const contents=s.replace('function mergeOrderRows','export function mergeOrderRows').replace('buyouts.push({...line,paid:revenue,','buyouts.push({...line,accrualId:id,paid:revenue,')
 .replace('refunds.push({...line,quantity:', 'refunds.push({...line,accrualId:id,quantity:')
 .replace('orderId:String(posting.posting_number),sku:',"orderId:String(posting.posting_number),ozonSku:String(product.sku??''),sku:")
 if(contents===s)throw Error('Проверить формат заказов и выкупов')
 return {contents}
 })
 }}]
})
