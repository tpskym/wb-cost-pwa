import {wbSellerId} from './wb-analytics.js?v=0.2.535'

export function orderOwner(source,keys={}){
 const market=source?.split('-')[0]
 if(market==='wb'){
  const seller=wbSellerId(keys?.wbToken)
  return seller?'wb:'+seller:''
 }
 const client=id(keys?.ozonClient)
 return market==='ozon'&&client?'ozon:'+client:''
}

// An older backup has no owner. Keep its rows readable but never reuse
// them under a different known seller during this session.
const legacyOwners=new WeakMap()
export function ownedSnapshots(db,keys){
 return (db.orderSnapshots??[]).filter(s=>{
  const owner=orderOwner(s.source,keys)
  if(Object.hasOwn(s,'owner'))return !!owner&&owner===s.owner
  if(legacyOwners.has(s))return owner===legacyOwners.get(s)
  if(owner)legacyOwners.set(s,owner)
  return true
 })
}

// Use only the warehouse, region and cluster fields. Never derive a route
// from buyer details or another purchase of the same product.
export function routeName(value){
 if(typeof value!=='string')return ''
 const name=value.trim()
 if(!name||name.length>100||!/\p{L}/u.test(name)||/[\p{C}<>@/:\\]|\d{5}|(?:^|\s)(?:ул|просп|кв|д|дом|офис|улица|корпус|квартира)(?:\.|\s)/iu.test(name)||
    /^(?:null|undefined|unknown|нет данных|не указан[ао]?|не определ[её]н[ао]?)$/iu.test(name))return ''
 return name
}
const id=x=>typeof x==='string'||Number.isSafeInteger(x)?String(x).trim():''
function route(from,to){
 const origin=routeName(from),destination=routeName(to)
 return {...(origin&&{origin}),...(destination&&{destination})}
}
export const wbRoute=row=>route(row.warehouseName,row.regionName)
export function ozonRoute(posting,product){
 const sku=id(product.sku)
 return {...(sku&&{ozonSku:sku}),...route(posting.financial_data?.cluster_from,posting.financial_data?.cluster_to)}
}
export function routeText(row){
 const market=row.source?.split('-')[0]||row.m
 const wb=market==='wb'
 if(!wb&&market!=='ozon')return ''
 const from=routeName(row.origin)||(wb&&routeName(row.warehouse))
 const to=routeName(row.destination)||(wb&&routeName(row.region))
 return [from&&(wb?'Склад · ':'Кластер отгрузки · ')+from,
         to&&(wb?'Регион · ':'Кластер доставки · ')+to].filter(Boolean).join(' → ')
}

// FBS assembly IDs and statistics IDs are different. Require both the exact
// RID/SRID and article, rejecting conflicts within a statistics response.
export function wbRoutes(rows){
 const byRid=new Map()
 for(const row of rows){
  const key=id(row?.srid),sku=id(row?.supplierArticle)
  if(!key||!sku)continue
  const old=byRid.get(key),next=wbRoute(row)
  if(old===null)continue
  if(old&&(old.sku!==sku||Object.keys(next).some(k=>old.path[k]&&old.path[k]!==next[k])))byRid.set(key,null)
  else byRid.set(key,{sku,path:{...old?.path,...next}})
 }
 return row=>{
  const key=row.source==='wb-fbs'?row.wbRid:row.source==='wb-fbw'?row.orderId:null
  const entry=byRid.get(id(key))
  return entry&&entry.sku===id(row.sku)?entry.path:{}
 }
}
function compatible(a,b){
 return a.source===b.source&&a.orderId===b.orderId&&a.sku===b.sku&&
  (!a.wbRid||!b.wbRid||a.wbRid===b.wbRid)&&
  (!a.ozonSku||!b.ozonSku||id(a.ozonSku)===id(b.ozonSku))
}
export function carryRoute(updated,old,received){
 if(!old||!compatible(old,received))return updated
 const origin=routeName(received.origin)||routeName(old.origin)
 const destination=routeName(received.destination)||routeName(old.destination)
 const ozonSku=id(received.ozonSku)||id(old.ozonSku)
 if(!origin&&!destination&&!ozonSku)return updated
 return {...updated,...(origin&&{origin}),...(destination&&{destination}),...(ozonSku&&{ozonSku})}
}

export function matchingOrder(all,market,item,article){
 const posting=id(item.posting)
 if(!posting||!['wb','ozon'].includes(market))return
 let found
 for(const row of all){
  if(!row.source?.startsWith(market+'-'))continue
  if(id(row.source==='wb-fbs'?row.wbRid:row.orderId)!==posting)continue
  if(id(item.article)&&id(row.sku)&&id(item.article)!==id(row.sku))continue
  const bySku=market==='ozon'&&id(item.sku)&&id(row.ozonSku)
  if(bySku?id(item.sku)!==id(row.ozonSku):!id(article)||id(row.sku)!==id(article))continue
  if(found){
   if(!compatible(found,row)||found.id&&row.id&&found.id!==row.id)return
   found=carryRoute(found,row,found)
  }else found=row
 }
 return found
}
