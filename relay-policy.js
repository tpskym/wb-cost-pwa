// Expose operation names, never a generic proxy. Creating a downloadable
// financial/statistics report does not change seller or listing data.
const reads={
 market:{
  wb:'npdSalesReports npdDocuments npdDocument salesFunnel salesFunnelHistory commission pricesAll warehouseReport prices warehouses stocks list errors categories attributes',
  ozon:'npdRealizationList npdRealizationCreate npdRealizationInfo productQueries salesFunnel sellerInfo accrualDay accrualTypes warehouses warehouseFbs warehouseFbo pictures prices stocks quality roles list info details status categories attributes values searchValues'
 },
 order:{wb:'wbOrders wbStatuses wbReportOrders wbReportSales',ozon:'ozonFbs ozonFbsGet ozonFbo ozonFboGet'},
 wbAnalytics:{wb:'npdSalesReports'},
 performance:{ozon:'ping token campaigns recent submit status report'}
}
const writes={
 wb:'setStocks merge setPrice barcodes create update pictures',
 ozon:'importPictures richText updateAttributes setStocks setPrice barcodes create update'
}
function includes(table,market,op){
 return typeof market==='string'&&typeof op==='string'&&Object.hasOwn(table,market)&&table[market].split(' ').includes(op)
}
export function isWrite(kind,market,op){
 return kind==='market'&&includes(writes,market,op)
}
function check(ok){
 if(!ok)throw Object.assign(Error('Недопустимый запрос чтения'),{status:400})
}
const record=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
const privateKey=/^(?:__proto__|prototype|constructor|toJSON|authorization|headers?|cookie|credentials?|url|host|path|method|endpoint|password|(?:[a-z0-9_-]*)(?:token|secret|api[_-]?key)|ozonKey|ozonClient|client[_-]?id|service|private[_-]?key|buyer|customer|recipient|phone|email|address)$/i
function inspect(value,depth=0){
 check(depth<16)
 if(value===null||typeof value==='boolean'||Number.isFinite(value))return
 if(typeof value==='string'){
  check(value.length<=32768&&!/(?:[a-z][a-z0-9.+-]*:\/\/|^\s*\/\/|^\s*Bearer\s+|-----BEGIN [^-]+KEY-----|\beyJ[\w-]{8,}\.[\w-]{8,}\.)/i.test(value))
  return
 }
 if(Array.isArray(value)){
  check(value.length<=10000)
  for(const entry of value)inspect(entry,depth+1)
  return
 }
 check(record(value))
 for(const [key,entry] of Object.entries(value)){
  check(/^[a-zA-Z][a-zA-Z0-9_]{0,80}$/.test(key)&&!privateKey.test(key))
  if(entry!==undefined)inspect(entry,depth+1)
 }
}
function only(body,keys){
 check(Object.keys(body).every(key=>keys.includes(key)))
}
const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const id=s=>typeof s==='string'&&/^\d{1,20}$/.test(s)
function ads(op,b){
 if(op==='ping'||op==='token')return only(b,[])
 if(op==='campaigns'){
  only(b,['page'])
  return check(Number.isSafeInteger(b.page)&&b.page>0)
 }
 if(op==='report'||op==='status'){
  only(b,['uuid'])
  return check(typeof b.uuid==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b.uuid))
 }
 const field=op==='recent'?'campaignIds':'campaigns'
 only(b,[field,'dateFrom','dateTo'])
 const ids=b[field]
 check(Array.isArray(ids)&&ids.length>0&&ids.length<=10&&ids.every(id))
 check(date(b.dateFrom)&&date(b.dateTo)&&b.dateFrom<=b.dateTo&&Date.parse(b.dateTo)-Date.parse(b.dateFrom)<=61*86400000)
}
export function validateRead(req){
 check(record(req))
 only(req,['kind','market','op','body'])
 const {kind,market,op,body}=req
 check(typeof kind==='string'&&Object.hasOwn(reads,kind)&&includes(reads[kind],market,op))
 check(record(body))
 inspect(body)
 check(JSON.stringify(body).length<=256*1024)
 if(kind==='performance')ads(op,body)
 if(kind==='order'){
  if(op==='wbOrders')only(body,['dateFrom','dateTo','limit','next'])
  else if(op==='wbStatuses')only(body,['orders'])
  else if(op.startsWith('wbReport'))only(body,['dateFrom','flag'])
  else if(op.endsWith('Get'))only(body,['posting_number'])
  else{
   only(body,['cursor','limit','sort_dir','filter','with'])
   if(body.with!==undefined){
    check(record(body.with))
    only(body.with,['analytics_data','financial_data'])
   }
  }
 }
 return req
}
