const esbuild=require('../node_modules/esbuild'),path=require('node:path'),fs=require('node:fs')
esbuild.build({
 entryPoints:['server.mjs'],bundle:true,platform:'node',format:'esm',outfile:'build/server.mjs',
 plugins:[{name:'workshop',setup(build){
 build.onResolve({filter:/^fflate$/},()=>({path:path.resolve('../node_modules/fflate/esm/browser.js')}))
 build.onResolve({filter:/^pwa\/|\?v=/},a=>({path:path.resolve(a.resolveDir,a.path.replace(/^pwa\//,path.resolve('..')+'/').split('?')[0])}))
 build.onLoad({filter:/(ozon-analytics|marketplace-orders)\.js$/},({path})=>{
 const s=fs.readFileSync(path,'utf8')
 const contents=s.replace('function mergeOrderRows','export function mergeOrderRows').replace('buyouts.push({...line,paid:revenue,','buyouts.push({...line,accrualId:id,paid:revenue,')
 .replace('orderId:String(posting.posting_number),sku:',"orderId:String(posting.posting_number),ozonSku:String(product.sku??''),sku:")
 if(contents===s)throw Error('Проверить формат заказов и выкупов')
 return {contents}
 })
 }}]
})
