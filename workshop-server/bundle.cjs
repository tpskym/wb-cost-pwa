const esbuild=require('../node_modules/esbuild'),path=require('node:path'),fs=require('node:fs')
esbuild.build({
 entryPoints:['server.mjs'],bundle:true,platform:'node',format:'esm',outfile:'build/server.mjs',
 plugins:[{name:'workshop',setup(build){
 build.onResolve({filter:/^fflate$/},()=>({path:path.resolve('../node_modules/fflate/esm/browser.js')}))
 build.onResolve({filter:/^pwa\/|\?v=/},a=>({path:path.resolve(a.resolveDir,a.path.replace(/^pwa\//,path.resolve('..')+'/').split('?')[0])}))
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
 .replace('orderId:String(posting.posting_number),sku:',"orderId:String(posting.posting_number),ozonSku:String(product.sku??''),sku:")
 if(contents===s)throw Error('Проверить формат заказов и выкупов')
 return {contents}
 })
 }}]
})
