import {wbSellerId,wbEarningsDay} from './wb-analytics.js?v=0.2.535'

// One WB sales response covers both schemes. Group by the Moscow sale date,
// never by the order or change timestamp. A shorter refresh keeps older days.
export function collectBuyouts(rows,day,days,saved){
  const updatedAt=new Date().toISOString()
  const byDay=new Map(days.map(date=>[date,{day:date,updatedAt,items:[]}]))
  const seen=new Set()
  for(const sale of rows){
    const id=String(sale?.saleID??'')
    if(!id.startsWith('S')||seen.has(id))continue
    const date=String(sale.date??'')
    const stamp=Date.parse(date+(/Z$|[+-]\d\d:\d\d$/.test(date)?'':'+03:00'))
    if(!Number.isFinite(stamp))return null
    const entry=byDay.get(new Date(stamp+10800000).toISOString().slice(0,10))
    if(!entry)continue
    seen.add(id)
    const price=String(sale.finishedPrice??'').trim()
    const paid=/^\d+(?:\.\d+)?$/.test(price)?Math.round(Number(price)*100):null
    entry.items.push({article:String(sale.supplierArticle??'').trim(),quantity:1,
      paid:Number.isSafeInteger(paid)?paid:null})
  }
  for(const old of saved?.days??(saved?.day?[saved]:[])){
    if(!byDay.has(old.day))byDay.set(old.day,old)
  }
  return {day,updatedAt,days:[...byDay.values()]}
}

function priceList(db){
  const items=db.unitCosts?.items??[]
  const prices=new Map(items.map(p=>[p.article,p.costKop]))
  const lookup=new Map()
  function index(ids,article){
    for(const id of ids??[]){
      const key=String(id)
      lookup.set(key,lookup.has(key)&&lookup.get(key)!==article?null:article)
    }
  }
  for(const p of items)index(p.ozonSkus,p.article)
  for(const p of db.products??[])index(p.skus,p.sku)
  return {prices,lookup}
}
function costs({prices,lookup},wb,ozon){
  let missing=0,cost=0
  for(const {article,sku,quantity} of [...wb,...ozon]){
    if(!Number.isSafeInteger(quantity)||quantity<1)return {cost:null,costLabel:'Неизвестно количество выкупов'}
    const price=prices.get(article||lookup.get(sku))
    if(price==null)missing+=quantity
    else cost+=price*quantity
  }
  if(missing)return {cost:null,costLabel:'Нет себестоимости · '+missing+' шт.'}
  return {cost:Number.isSafeInteger(cost)?cost:null,costLabel:'Себестоимость выкупов'}
}

// Both sources are in kopecks, before commissions. Ozon revenue already
// covers the whole sold line, including multiple units, excluding loyalty.
export function ozonPaid(day){
  if(!day?.buyouts?.length)return 0
  // Older reports only retained nonzero display rows.
  return day.buyoutRevenue??day.rows?.find(row=>row.group==='sales'&&row.label==='Выручка')?.amount
}
export const taxRate=4
function buyoutTax(sales,ozon){
  let base=0
  for(const item of sales?.items??[]){
    if(!Number.isSafeInteger(item.paid)||item.paid<0)return null
    base+=item.paid
  }
  const revenue=ozonPaid(ozon)
  if(!Number.isSafeInteger(revenue)||revenue<0)return null
  base+=revenue
  return Number.isSafeInteger(base*taxRate)?Math.round(base*taxRate/100):null
}

function totals(day){
  if(!day)return [null,null]
  let {credited,held}=day
  if(credited==null||held==null){
    // Compatibility with reports downloaded before the finance widget.
    credited=held=0
    for(const {amount} of day.rows??[])if(amount>0)credited+=amount;else held-=amount
  }
  return credited-held===day.total?[credited,held]:[null,null]
}

// An Ozon report opened on the day itself is provisional. It must not
// contribute to a closed day until refreshed after midnight in Moscow.
export function closedOzonDay(row,date){
  return Date.parse(row?.updatedAt)>=Date.parse(date+'T00:00:00+03:00')+86400000
}

export function financeReports(db,keys){
  const wb=db.wbAnalytics?.accounts?.[wbSellerId(keys.wbToken)]??[]
  const ozon=db.ozonAnalytics?.accounts?.find(a=>a.clientId===keys.ozonClient)?.days??[]
  const sales=db.wbBuyouts?.days??(db.wbBuyouts?[db.wbBuyouts]:[])
  return {wb:new Map(wb.map(r=>[r.date,wbEarningsDay(r)])),ozon:new Map(ozon.map(r=>[r.date,r])),
    sales:new Map(sales.map(r=>[r.day,r]))}
}

function daily(data,prices,keys,day,status){
  const wb=keys.wbToken?data.wb.get(day):null
  const ozon=keys.ozonKey&&closedOzonDay(data.ozon.get(day),day)?data.ozon.get(day):null
  const sales=keys.wbToken?data.sales.get(day):null
  const [wbCredit,wbHeld]=totals(wb),[ozonCredit,ozonHeld]=totals(ozon)
  const pending=[keys.wbToken&&wbCredit==null?'WB':'',keys.ozonKey&&ozonCredit==null?'Ozon':''].filter(Boolean)
  const missing=[keys.wbToken&&!sales?'WB':'',keys.ozonKey&&!ozon?.buyouts?'Ozon':''].filter(Boolean)
  const connected=keys.wbToken||keys.ozonKey
  const value=connected&&!missing.length?costs(prices,sales?.items??[],ozon?.buyouts??[]):
    {cost:null,costLabel:connected?'Ждём выкупы · '+missing.join(' + '):'Себестоимость выкупов'}
  const tax=connected&&!missing.length?buyoutTax(sales,ozon):null
  const noPrice=!!connected&&!missing.length&&tax==null
  const reason=status.reason||(pending.length?'Ждём отчёт '+pending.join(' + '):noPrice?'Нет цены выкупа':'')
  const stamp=Math.max(0,...[wb,ozon,sales].map(d=>Date.parse(d?.updatedAt)||0))
  // Calculate in integer kopecks, including only the connected accounts.
  const gross=connected&&!pending.length?(wbCredit??0)-(wbHeld??0)+(ozonCredit??0)-(ozonHeld??0):null
  let net=null
  if(connected&&!pending.length&&value.cost!=null&&tax!=null){
    const amount=gross-value.cost-tax
    if(Number.isSafeInteger(amount))net=amount
  }
  return {day,gross,net,tax,taxRate,noPrice,stamp,wbCredit,wbHeld,ozonCredit,ozonHeld,...value,reason,
    partial:!!reason||value.cost==null,failed:!stamp||!!status.failed}
}


export function dailyReader(db,keys,status={}){
  const prices=priceList(db),data=financeReports(db,keys)
  return day=>daily(data,prices,keys,day,status)
}

export function profitReport(db,keys,dates){
  const read=dailyReader(db,keys)
  const rows=dates.map(read).reverse()
  const complete=rows.filter(row=>row.net!=null)
  const totals={}
  for(const key of ['wbCredit','wbHeld','ozonCredit','ozonHeld','gross','cost','tax','net']){
    totals[key]=complete.length&&complete.every(row=>row[key]!=null)?
      complete.reduce((sum,row)=>sum+row[key],0):null
  }
  return {rows,totals,covered:complete.length}
}

export function pendingReason(row){
  if(row.net!=null)return ''
  return row.reason||(row.cost==null?row.costLabel:'Нет данных')
}

// Coverage is independent of the cost list. A missing unit cost needs an
// import, not another request. A same-day provisional report still needs closing.
export function financeCoverage(db,keys,range){
  const reports=financeReports(db,keys)
  const sources=[]
  function add(id,ready){
    const missing=range.dates.filter(date=>!ready(date))
    sources.push({id,missing,loaded:range.dates.length-missing.length})
  }
  if(keys.wbToken){
    add('wb',date=>reports.wb.has(date))
    add('wb-buyouts',date=>reports.sales.get(date)?.items?.every(i=>Number.isSafeInteger(i.paid)))
  }
  if(keys.ozonKey)add('ozon',date=>{
    const row=reports.ozon.get(date)
    return Array.isArray(row?.buyouts)&&ozonPaid(row)!=null&&
      closedOzonDay(row,date)
  })
  return sources
}
