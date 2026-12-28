import {wbRoute} from './order-route.js?v=0.2.595'
import {wbSellerId,wbEarningsDay} from './wb-analytics.js?v=0.2.535'

function wbKopecks(value){
  const text=String(value??'').trim()
  const amount=/^\d+(?:\.\d+)?$/.test(text)?Math.round(Number(text)*100):null
  return Number.isSafeInteger(amount)?amount:null
}

// One WB sales response covers both schemes. Group by the Moscow sale date,
// never by the order or change timestamp. A shorter refresh keeps older days.
export function collectBuyouts(rows,day,days,saved){
  const updatedAt=new Date(rows.liveAt??Date.now()).toISOString()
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
    // WB may send zero while the seller price is still being processed.
    entry.items.push({time:date,saleID:id,...wbRoute(sale),posting:String(sale.srid||''),name:sale.subject,
      warehouse:sale.warehouseName,warehouseType:sale.warehouseType,sku:sale.nmId,barcode:sale.barcode,
      article:String(sale.supplierArticle??'').trim(),quantity:1,
      paid:wbKopecks(sale.finishedPrice),sellerAmount:wbKopecks(sale.priceWithDisc)||null})
  }
  for(const old of saved?.days??(saved?.day?[saved]:[])){
    if(!byDay.has(old.day)||rows.liveAt&&Date.parse(old.updatedAt)>rows.liveAt)byDay.set(old.day,old)
  }
  const preview=saved?.preview
  if(rows.liveAt&&preview&&byDay.has(preview.day)&&Date.parse(preview.updatedAt)>rows.liveAt)
    byDay.set(preview.day,preview)
  return {day,updatedAt,days:[...byDay.values()],...(saved?.preview?{preview:saved.preview}:{})}
}

export function priceList(db){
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
function costs({prices,lookup},wb,ozon,buyouts){
  let missing=0,cost=0,unknownQuantity=false
  for(const [market,items] of [['wb',wb],['ozon',ozon]]){
    for(const {article,sku,quantity,sellerAmount,calculated,points} of items){
      const resolved=article||lookup.get(sku)
      const price=prices.get(resolved)
      const valid=Number.isSafeInteger(quantity)&&quantity>0
      // Detail and calculation share the same SKU resolution and unit cost in kopecks.
      buyouts?.push({market,article:resolved,sku,quantity:valid?quantity:null,price:price??null,
        sellerAmount:Number.isSafeInteger(sellerAmount)&&sellerAmount>0?sellerAmount:null,
        calculated:calculated===true,points:Number.isSafeInteger(points)&&points>0?points:0})
      if(!valid)unknownQuantity=true
      else if(price==null)missing+=quantity
      else cost+=price*quantity
    }
  }
  if(unknownQuantity)return {cost:null,costLabel:'Неизвестно количество выкупов'}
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
function buyoutBase(sales,ozon){
  let base=0
  for(const item of sales?.items??[]){
    if(!Number.isSafeInteger(item.paid)||item.paid<0)return null
    base+=item.paid
  }
  const revenue=ozonPaid(ozon)
  if(!Number.isSafeInteger(revenue)||revenue<0)return null
  base+=revenue
  return Number.isSafeInteger(base*taxRate)?base:null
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

// Money, including the reversal and logistics, stays on the settlement date.
// Only the units and estimated tax base change on the original sale date.
function sameProduct(item,refund){
  if(item.article&&refund.article&&item.article!==refund.article)return false
  return item.sku&&refund.sku?item.sku===refund.sku:!!item.article&&item.article===refund.article
}

function ozonSales(days,previewDay){
  const index=new Map(days.map(day=>[day.date,{...day}]))
  const closed=[...index.values()].filter(day=>day.date===previewDay||closedOzonDay(day,day.date)).sort((a,b)=>a.date.localeCompare(b.date))
  const postings=new Map()
  for(const day of closed){
    if(!Array.isArray(day.refunds)&&day.rows?.some(r=>r.group==='returns'&&r.amount<0))day.needsRefunds=true
    for(const item of day.buyouts??[]){
      if(!item.posting)continue
      if(!postings.has(item.posting))postings.set(item.posting,new Set())
      postings.get(item.posting).add(day)
    }
  }
  for(const day of closed){
    for(const refund of Array.isArray(day.refunds)?day.refunds:[]){
      const {posting,quantity,paid}=refund
      const candidates=[]
      if(Number.isSafeInteger(quantity)&&quantity>0&&Number.isSafeInteger(paid)&&paid>=0){
        // Without a posting number only a reversal on the same day at
        // the same unit price can be paired. Never guess across shipments.
        for(const sale of posting?postings.get(posting)??[]:[day]){
          if(sale.date>day.date||!(ozonPaid(sale)>=paid))continue
          for(const item of sale.buyouts??[]){
            if((posting||'')!==(item.posting||''))continue
            if(!sameProduct(item,refund))continue
            if(!Number.isSafeInteger(item.quantity)||item.quantity<quantity||!Number.isSafeInteger(item.paid))continue
            if(!Number.isSafeInteger(item.paid*quantity)||item.paid*quantity!==paid*item.quantity)continue
            candidates.push({sale,item})
          }
        }
      }
      // Before refund details were saved, posting numbers were absent.
      // Flag possible original sale dates for a reload, never for a deduction.
      if(posting&&!candidates.length){
        for(const sale of closed){
          if(sale.date>day.date)break
          if(Array.isArray(sale.refunds))continue
          if(sale.buyouts?.some(item=>!item.posting&&sameProduct(item,refund)&&item.quantity>=quantity&&
             (item.paid==null||item.paid*quantity===paid*item.quantity)))sale.needsRefunds=true
        }
      }
      const first=candidates[0]
      if(!first||candidates.some(({sale,item})=>sale!==first.sale||item.sku!==first.item.sku||
        item.article!==first.item.article||item.sellerAmount!==first.item.sellerAmount||item.points!==first.item.points)){
        day.unmatchedRefunds=(day.unmatchedRefunds??0)+1
        continue
      }
      const {sale,item}=first
      const left=item.quantity-quantity
      const portion=value=>value==null?value:Math.round(value*left/item.quantity)
      sale.buyoutRevenue=ozonPaid(sale)-paid
      sale.buyouts=sale.buyouts.flatMap(line=>line!==item?[line]:left?[{...item,quantity:left,paid:item.paid-paid,
        sellerAmount:portion(item.sellerAmount),points:portion(item.points)}]:[])
      sale.returned=(sale.returned??0)+quantity
      if(sale!==day)day.priorReturns=(day.priorReturns??0)+quantity
    }
  }
  return index
}

function refundNote(day){
  if(!day)return ''
  return [
    day.needsRefunds?'Ozon · для сверки возвратов нажмите «Догрузить пропуски».':'',
    day.returned?'Возврат Ozon · '+day.returned+' шт. вернули в запас. Себестоимость и база 4% уменьшены.':'',
    day.priorReturns?'Возврат Ozon · '+day.priorReturns+' шт. учтены в день продажи.':'',
    day.unmatchedRefunds?'Возвраты Ozon без точного совпадения с продажей · '+day.unmatchedRefunds+'. Проверьте и обновите день продажи в «Начислениях».':''
  ].filter(Boolean).join(' ')
}

export function financeReports(db,keys,previewDay){
  const wb=db.wbAnalytics?.accounts?.[wbSellerId(keys.wbToken)]??[]
  const ozon=db.ozonAnalytics?.accounts?.find(a=>a.clientId===keys.ozonClient)?.days??[]
  const sales=db.wbBuyouts?.days??(db.wbBuyouts?[db.wbBuyouts]:[])
  return {wb:new Map(wb.map(r=>[r.date,wbEarningsDay(r)])),ozon:ozonSales(ozon,previewDay),
    sales:new Map(sales.map(r=>[r.day,r]))}
}

function daily(data,prices,keys,day,status,buyouts){
  const wb=keys.wbToken?data.wb.get(day):null
  const ozon=keys.ozonKey&&closedOzonDay(data.ozon.get(day),day)?data.ozon.get(day):null
  const sales=keys.wbToken?data.sales.get(day):null
  const [wbCredit,wbHeld]=totals(wb),[ozonCredit,ozonHeld]=totals(ozon)
  const pending=[keys.wbToken&&wbCredit==null?'WB':'',keys.ozonKey&&ozonCredit==null?'Ozon':''].filter(Boolean)
  const missing=[keys.wbToken&&!sales?'WB':'',keys.ozonKey&&!ozon?.buyouts?'Ozon':''].filter(Boolean)
  const connected=keys.wbToken||keys.ozonKey
  const value=connected&&!missing.length?costs(prices,sales?.items??[],ozon?.buyouts??[],buyouts):
    {cost:null,costLabel:connected?'Ждём выкупы · '+missing.join(' + '):'Себестоимость выкупов'}
  const base=connected&&!missing.length?buyoutBase(sales,ozon):null
  if(buyouts&&connected&&!missing.length){
    value.buyouts=buyouts
    value.taxBase=base
  }
  const tax=base==null?null:Math.round(base*taxRate/100)
  const noPrice=!!connected&&!missing.length&&tax==null
  const refundPending=!!(ozon?.needsRefunds||ozon?.unmatchedRefunds)
  const reason=status.reason||(pending.length?'Ждём отчёт '+pending.join(' + '):noPrice?'Нет цены выкупа':refundPending?'Проверьте возвраты Ozon':'')
  const stamp=Math.max(0,...[wb,ozon,sales].map(d=>Date.parse(d?.updatedAt)||0))
  // Calculate in integer kopecks, including only the connected accounts.
  const gross=connected&&!pending.length?(wbCredit??0)-(wbHeld??0)+(ozonCredit??0)-(ozonHeld??0):null
  let net=null
  if(connected&&!pending.length&&value.cost!=null&&tax!=null){
    const amount=gross-value.cost-tax
    if(Number.isSafeInteger(amount))net=amount
  }
  const note=refundNote(ozon)
  return {day,gross,net,tax,taxRate,noPrice,stamp,wbCredit,wbHeld,ozonCredit,ozonHeld,...value,reason,...(note?{refundNote:note,refundPending}:{}),
    partial:!!reason||value.cost==null,failed:!stamp||!!status.failed}
}


export function dailyReader(db,keys,status={}){
  const prices=priceList(db),data=financeReports(db,keys)
  return day=>daily(data,prices,keys,day,status)
}

export function profitReport(db,keys,dates,{includeBuyouts=false}={}){
  const prices=priceList(db),data=financeReports(db,keys)
  const rows=dates.map(day=>{
    const row=daily(data,prices,keys,day,{})
    const wb=keys.wbToken?daily(data,prices,{wbToken:keys.wbToken},day,{},includeBuyouts?[]:undefined):null
    const ozon=keys.ozonKey?daily(data,prices,{ozonKey:keys.ozonKey},day,{},includeBuyouts?[]:undefined):null
    if(includeBuyouts){
      // Older days only have buyer payments, never substitute them for seller prices.
      row.purchases={wb:wb?.buyouts,ozon:ozon?.buyouts}
      row.taxBases={wb:wb?.taxBase,ozon:ozon?.taxBase}
      if((wb||ozon)&&(!wb||wb.buyouts)&&(!ozon||ozon.buyouts)){
        row.buyouts=[...(wb?.buyouts??[]),...(ozon?.buyouts??[])]
      }
    }
    // Round the joint tax once, as in the widgets. Assign any residual kopeck
    // to Ozon so the two results add up exactly on fully reported days.
    const wbNet=wb?.net??null
    const ozonNet=row.net!=null&&wbNet!=null&&ozon?.net!=null?row.net-wbNet:ozon?.net??null
    return {...row,wbNet,ozonNet}
  }).reverse()
  const complete=rows.filter(row=>row.net!=null)
  const totals={}
  if(includeBuyouts&&complete.length)totals.buyouts=complete.flatMap(row=>row.buyouts)
  for(const key of ['wbCredit','wbHeld','ozonCredit','ozonHeld','gross','cost','tax','net']){
    totals[key]=complete.length&&complete.every(row=>row[key]!=null)?
      complete.reduce((sum,row)=>sum+row[key],0):null
  }
  const coverage={}
  for(const key of ['wbNet','ozonNet']){
    const known=rows.filter(row=>row[key]!=null)
    coverage[key]=known.length
    totals[key]=known.length?known.reduce((sum,row)=>sum+row[key],0):null
  }
  return {rows,totals,coverage,covered:complete.length}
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
    return Array.isArray(row?.buyouts)&&!row.needsRefunds&&ozonPaid(row)!=null&&
      closedOzonDay(row,date)
  })
  return sources
}

// Resolve the cursor separately for each source from saved days, including
// days with zero sales. A widget may already have filled yesterday ahead of
// an older gap. Do not fetch a closed date again just because prices changed.
export function financeUpdates(db,keys,last,{backfillWbBuyouts=false}={}){
  const reports=financeReports(db,keys)
  const earliestWbSale=Date.parse(last)-88*86400000
  const previous=new Map()
  for(const [id,index] of [['wb',reports.wb],['ozon',reports.ozon],['wb-buyouts',reports.sales]]){
    const latest=[...index.keys()].filter(d=>d<last&&d>='2022-01-01'&&Date.parse(d)<earliestWbSale).sort().at(-1)
    if(latest)previous.set(id,latest)
  }
  // Recover a long offline interval too. WB's sales feed has a shorter
  // retention window than Ozon accruals. Never rewrite older sales as zero.
  const start=Math.min(earliestWbSale,...[...previous.values()].map(d=>Date.parse(d)+86400000))
  const dates=Array.from({length:1+(Date.parse(last)-start)/86400000},(_,i)=>new Date(start+i*86400000).toISOString().slice(0,10))
  const sources=financeCoverage(db,keys,{dates})
  // The web accruals report can predate the first sales import. Include its
  // first day too, plus the intervening days covered by this same update.
  const wbStart=backfillWbBuyouts&&(previous.get('wb')||dates.find(day=>reports.wb.has(day)))
  const plan=sources.map(({id,missing})=>{
    const absent=new Set(missing)
    const first=previous.get(id)||dates.find(day=>!absent.has(day))
    const pending=missing.filter(day=>{
      if(id==='wb-buyouts'){
        if(Date.parse(day)<earliestWbSale)return false
        if(wbStart&&day>=wbStart)return true
      }
      return first?day>first:day===last
    })
    return {id,missing:pending}
  })
  const pending=[...new Set(plan.flatMap(source=>source.missing))].sort()
  return {sources:plan,dates:pending}
}
