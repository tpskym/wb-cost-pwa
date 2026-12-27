// Server-only adapter. The caller supplies credentials from Keychain and the
// operation comes from an encrypted request. There is no client-supplied URL.
import {validateRead} from './relay-policy.js'
import {marketRequest} from './marketplace-api.js'
import {orderRequest} from './marketplace-orders.js'
import {requestWbFinanceReport} from './wb-analytics.js'

const failure=(status=502,code='unavailable')=>Object.assign(Error('Чтение недоступно'),{status,code})
function scalar(row,fields){
 const out={}
 for(const key of fields.split(' ')){
  const value=row?.[key]
  if(value===null||typeof value==='boolean'||typeof value==='string'||Number.isFinite(value))out[key]=value
 }
 return out
}
function mapRows(items,select){
 if(!Array.isArray(items))throw failure()
 return items.map(select)
}
function posting(row){
 const data=scalar(row,'posting_number order_id order_number status substatus shipment_date created_at in_process_at')
 if(row.financial_data)data.financial_data=scalar(row.financial_data,'cluster_to')
 if(row.products)data.products=mapRows(row.products,p=>{
  const product=scalar(p,'sku offer_id name quantity price currency_code is_marketplace_buyout')
  if(p.price&&typeof p.price==='object')product.price=scalar(p.price,'amount currency')
  return product
 })
 return data
}
function orderData(op,raw){
 if(op==='wbReportSales'||op==='wbReportOrders')
  return mapRows(raw,row=>scalar(row,'date lastChangeDate nmId barcode warehouseName warehouseType supplierArticle subject totalPrice discountPercent spp finishedPrice priceWithDisc srid isCancel cancelDate saleID forPay'))
 if(op==='wbOrders')return {...scalar(raw,'next'),orders:mapRows(raw.orders,row=>scalar(row,
  'id article createdAt nmId rid convertedPrice price convertedCurrencyCode currencyCode'))}
 if(op==='wbStatuses')return {orders:mapRows(raw.orders,row=>scalar(row,'id supplierStatus wbStatus'))}
 if(op.endsWith('Get'))return {result:posting(raw.result)}
 return {...scalar(raw,'cursor has_next'),postings:mapRows(raw.postings,posting)}
}
function accrualData(raw){
 const amount=x=>scalar(x,'amount currency')
 const fee=x=>({...scalar(x,'type_id'),accrued:amount(x.accrued)})
 const product=p=>{
  const item=scalar(p,'sku offer_id quantity')
  if(p.commission){
   const c=item.commission={}
   for(const name of ['sale_price','sale_amount','bonus','coinvestment','commission','sale_commission','seller_price']){
    if(p.commission[name]!=null)c[name]=amount(p.commission[name])
   }
  }
  if(p.delivery){
   const d=item.delivery={}
   if(p.delivery.services)d.services=mapRows(p.delivery.services,fee)
   if(p.delivery.total_accrued!=null)d.total_accrued=amount(p.delivery.total_accrued)
  }
  return item
 }
 return {...scalar(raw,'last_id'),accruals:mapRows(raw.accruals,x=>{
  const row=scalar(x,'date accrual_id sku quantity')
  row.total_amount=amount(x.total_amount)
  if(x.posting)row.posting={...scalar(x.posting,'posting_number number'),products:mapRows(x.posting.products??[],product)}
  if(x.item_fees?.fees)row.item_fees={fees:mapRows(x.item_fees.fees,entry=>({fees:mapRows(entry.fees??[],fee)}))}
  if(x.container_fees?.fees)row.container_fees={fees:mapRows(x.container_fees.fees,fee)}
  if(x.non_item_fee)row.non_item_fee=fee(x.non_item_fee)
  return row
 })}
}
function wbFinance(raw){
 return mapRows(raw,row=>scalar(row,'dateFrom dateTo reportType reportId currency retailAmountSum forPaySum bankPaymentSum deliveryServiceSum paidStorageSum paidAcceptanceSum deductionSum penaltySum additionalPaymentSum cashbackAmountSum cashbackCommissionChangeSum'))
}
async function fileBody(response){
 const chunks=[]
 let size=0
 for await(const chunk of response.body){
  size+=chunk.byteLength
  if(size>16*1024*1024)throw failure(413)
  chunks.push(chunk)
 }
 if(!size)throw failure()
 return Buffer.concat(chunks).toString('base64')
}
const options=()=>({cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(35000)})
async function reportInfo(raw,fetcher){
 const {status,file}=raw.result||{}
 if(status!=='success')return {result:{status}}
 // Resolve the short-lived URL here. Never forward a signed link to a client.
 const url=new URL(file)
 if(url.protocol!=='https:'||url.port||url.username||url.password||!/(^|\.)(ozon|ozone)\.ru$/.test(url.hostname))throw failure()
 const response=await fetcher(url.href,options())
 if(!response.ok)throw failure(response.status)
 return {result:{status,fileBase64:await fileBody(response)}}
}

// Cache the bearer in process memory only. A change of credentials invalidates
// it immediately. Identical concurrent calls share the in-flight token request.
let session
async function performanceData(op,b,keys,fetcher){
 if(op==='ping')return {version:2}
 const {adsId,adsSecret}=keys
 if(![adsId,adsSecret].every(v=>typeof v==='string'&&v.length&&v.length<=2048&&!/\s/.test(v)))
  throw failure(403,'PERFORMANCE_ACCESS_DENIED')
 async function call(path,payload,bearer){
  const res=await fetcher('https://api-performance.ozon.ru/api/client/'+path,{
   ...options(),method:payload?'POST':'GET',headers:{
    ...(payload?{'Content-Type':'application/json'}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{})
   },...(payload?{body:JSON.stringify(payload)}:{})
  })
  if(!res.ok){
   await res.body?.cancel()
   const denied=[401,403].includes(res.status)||!bearer&&res.status===400
   if(denied&&session?.adsId===adsId&&session.adsSecret===adsSecret)session=undefined
   throw failure(res.status,denied?'PERFORMANCE_ACCESS_DENIED':'PERFORMANCE_UNAVAILABLE')
  }
  return path.startsWith('statistics/report?')?fileBody(res):res.json()
 }
 if(!session||session.adsId!==adsId||session.adsSecret!==adsSecret||session.until<=Date.now()||session.fetcher!==fetcher){
  const state=session={adsId,adsSecret,fetcher,until:Date.now()+45000}
  state.pending=call('token',{client_id:adsId,client_secret:adsSecret,grant_type:'client_credentials'}).then(data=>{
   const token=data.access_token
   if(typeof token!=='string'||!token||/\s/.test(token))throw failure()
   state.until=Date.now()+Math.min(3300,Math.max(0,(Number(data.expires_in)||120)-60))*1000
   return token
  }).catch(error=>{if(session===state)session=undefined;throw error})
 }
 const bearer=await session.pending
 if(op==='token')return {access_token:'native-session'}
 if(op==='campaigns'){
  const {list}=await call('campaign?advObjectType=SKU&pageSize=100&page='+b.page,null,bearer)
  return {list:mapRows(list,row=>scalar(row,'id title paymentType advObjectType state createdAt toDate archivedAt archived_at'))}
 }
 if(op==='recent'){
  const {rows}=await call('statistics/products/sku',b,bearer)
  return {rows:mapRows(rows,row=>scalar(row,'campaignId sku date views clicks toCart expense orders sales modelOrders modelSales totalSales'))}
 }
 if(op==='submit')return scalar(await call('statistics',{...b,groupBy:'DATE'},bearer),'UUID')
 if(op==='status')return scalar(await call('statistics/'+b.uuid,null,bearer),'state')
 if(op==='report')return call('statistics/report?UUID='+b.uuid,null,bearer)
 throw failure(400)
}

const forbidden=/^(?:__proto__|constructor|prototype|toJSON|authorization|cookie|set-cookie|(?:.*)(?:token|secret|api[_-]?key)|private[_-]?key|password|customer.*|buyer.*|recipient.*|addressee.*|delivery[_-]?address|address|phone.*|email|passport.*|personal[_-]?data|full[_-]?name|first[_-]?name|last[_-]?name|middle[_-]?name|fio|contact.*|latitude|longitude|coordinates|geo[_-]?location)$/i
function clean(value,secrets){
 if(Array.isArray(value))return value.map(item=>clean(item,secrets))
 if(value&&typeof value==='object'){
  const result={}
  for(const [name,item] of Object.entries(value)){
   if(forbidden.test(name)||secrets.some(k=>name.includes(k)))continue
   const next=clean(item,secrets)
   if(next!==undefined)result[name]=next
  }
  return result
 }
 if(typeof value==='string'){
  if(secrets.some(k=>value.includes(k))||/(?:\bBearer\s+|-----BEGIN [^-]+KEY-----|\beyJ[\w-]{8,}\.[\w-]{8,}\.)/i.test(value))throw failure()
  // Only public product media can be linked from catalog metadata.
  if(/^\s*(?:[a-z][a-z0-9.+-]*:)?\/\//i.test(value)){
   let u
   try{u=new URL(value)}catch{return undefined}
   if(u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)(ozone\.ru|ozon\.ru|wb\.ru|wildberries\.ru|wbstatic\.net|wbbasket\.ru)$/.test(u.hostname)||
     [...u.searchParams.keys()].some(k=>/signature|token|key|auth|secret/i.test(k)))return undefined
  }
 }
 return value
}
async function selected(req,keys,fetcher){
 const {kind,market,op,body}=req
 if(kind==='performance')return performanceData(op,body,keys,fetcher)
 if(kind==='order')return orderData(op,await orderRequest(op,keys,body,fetcher))
 if(op==='npdSalesReports')return wbFinance(await requestWbFinanceReport(keys.wbToken,body,undefined,fetcher))
 const raw=await marketRequest(market,op,keys,body,fetcher)
 if(op==='sellerInfo')return {subscription:scalar(raw.subscription??raw.result?.subscription,'type')}
 if(op==='npdRealizationInfo')return reportInfo(raw,fetcher)
 if(op==='npdRealizationCreate')return scalar(raw,'code')
 if(op==='npdRealizationList')return {reports:mapRows(raw.reports,r=>scalar(r,'number from to'))}
 if(op==='accrualDay')return accrualData(raw)
 if(op==='accrualTypes')return {accrual_types:mapRows(raw.accrual_types,r=>scalar(r,'id name description'))}
 if(op==='npdDocument')return {data:scalar(raw.data,'document fileName')}
 if(op==='npdDocuments')return {data:{documents:mapRows(raw.data.documents,d=>({
  ...scalar(d,'category name serviceName creationTime'),extensions:Array.isArray(d.extensions)?d.extensions.filter(x=>typeof x==='string'):[]
 }))}}
 return raw
}

export async function executeRead(req,keys,request=fetch){
 validateRead(req)
 let status,retry
 const fetcher=async (url,options)=>{
  const response=await request(url,options)
  status=response.status
  retry=response.headers?.get('X-Ratelimit-Retry')||response.headers?.get('Retry-After')
  return response
 }
 try{
  const result=await selected(req,keys,req.kind==='performance'?request:fetcher)
  if(req.kind==="performance"&&req.op==="token")return {access_token:"native-session"}
  return clean(result,[keys.wbToken,keys.ozonKey,keys.adsSecret].filter(k=>typeof k==='string'&&k.length>=8))
 }catch(error){
  const code=error?.code==='PERFORMANCE_ACCESS_DENIED'?error.code:'unavailable'
  const safe=failure(status>=400?status:error?.status||502,code)
  const wait=Number(error?.retryAfterMs)||Number(retry)*1000
  if(Number.isFinite(wait)&&wait>0)safe.retryAfterMs=wait
  throw safe
 }
}
