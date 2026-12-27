// Only allowlisted diagnostics are passed to the GUI. No URLs, payloads or credentials.
export function reason(e){
 const code=Number(e?.status)||Number(/^(?:API (?:WB|Ozon) · HTTP |FCM )(\d{3})\b/.exec(e?.message)?.[1])
 if(Number.isInteger(code)&&code>=400&&code<600){
  const detail=({400:'ошибка запроса',401:'проверьте ключ',403:'нет доступа',404:'не найдено',429:'лимит запросов'})[code]||(code>=500?'сбой сервиса':'запрос отклонён')
  return 'HTTP '+code+' · '+detail
 }
 if(e?.name==='TimeoutError'||/не ответил за/.test(e?.message))return 'истекло время ожидания'
 if(e?.cause?.code==='ENOTFOUND'||e?.cause?.code==='EAI_AGAIN')return 'ошибка DNS'
 if(e?.message==='fetch failed'||/Не удалось подключиться/.test(e?.message))return 'ошибка сети'
 if(e instanceof SyntaxError)return 'ответ не в формате JSON'
 return safe(e)
}
function safe(e){
 const known=new Map([['format','неверный формат отчёта'],['limit','отчёт достиг 80 000 строк'],['oauth','ошибка авторизации Google'],['size','слишком большой пуш'],['storage','ошибка записи на диск']])
 return known.get(e?.message)||'ошибка обработки данных'
}
export function delay(headers,now=Date.now()){
 const raw=headers.get('X-Ratelimit-Retry')||headers.get('Retry-After')||headers.get('X-Ratelimit-Reset')
 const sec=Number(raw)>0?Number(raw):raw?(Date.parse(raw)-now)/1000:0
 return Math.max(61,Math.ceil(Number.isFinite(sec)?sec:0))
}
export function monitoredRead(read,db,save,transport=fetch){
 return async(op,keys,body)=>{
  const sales=op==='wbReportSales'
  const wb=op.startsWith('wb')
  const after=sales?db.salesAfter:db.wbAfter?.[op]
  if(wb&&after>Date.now())throw Object.assign(Error(),{wait:true,status:429,after})
  let fault
  try{
   const data=await read(op,keys,body,async(url,opt)=>{
    let res
    try{res=await transport(url,opt)}catch(e){fault=e;throw e}
    if(!res.ok){
     fault=Object.assign(Error(),{status:res.status})
     if(res.status===429)fault.after=Date.now()+delay(res.headers)*1000
    }
    return res
   })
   if(wb&&db.wbAfter)delete db.wbAfter[op]
   if(sales||op==='wbReportOrders'){
    if(!Array.isArray(data))throw Error('format')
    if(data.length>=80000)throw Error('limit')
    if(sales){delete db.salesAfter;db.salesOK=Date.now()}
   }
   return data
  }catch(e){
   const issue=fault||e
   if(wb&&issue.status===429){
    issue.after??=Date.now()+Math.max(61000,e.retryAfterMs||0)
    if(sales)db.salesAfter=issue.after
    else (db.wbAfter??={})[op]=issue.after
    save(JSON.stringify(db))
   }
   throw issue
  }
 }
}
