// The ledger has a private day cache. A push updates the shared database, so
// compare on every draw as well as when an outstanding request completes.
export function newestDay(candidate,previous){
  if(!candidate)return previous
  if(!previous)return candidate
  const clocks=Object.entries(candidate.sourceTimes||{}).filter(([name])=>Number.isFinite(previous.sourceTimes?.[name]))
  if(clocks.length)return clocks.some(([name,at])=>at<previous.sourceTimes[name])?previous:candidate
  return Date.parse(previous.updatedAt)>Date.parse(candidate.updatedAt)?previous:candidate
}

export function dayResult(result,previous,stored,source,recent){
  if(!result)throw Error('Нет данных за день')
  // Historical buyout parsers can stamp the phone's import time. Do not
  // label it as a source refresh when the archive has no source clock.
  if(!recent&&!source.includes('-'))return {...result,archiveTimeUnknown:true}
  if(recent&&(!Number.isFinite(Date.parse(result.updatedAt))||
     source==='ozon'&&(!Array.isArray(result.buyouts)||!Array.isArray(result.refunds))))throw Error('Неполный день')
  // Mirror mergeOzonDays: an empty replacement of a populated day
  // is inconclusive, even if its publication timestamp moved forward.
  if(source==='wb'&&!result.items?.length&&[previous,stored].some(day=>day?.items?.length))
    throw Error('Пустой ответ WB')
  if(source==='ozon'&&!result.buyouts.length&&!result.refunds.length&&
     [previous,stored].some(day=>day?.buyouts?.length||day?.refunds?.length))
    throw Error('Пустой ответ Ozon')
  if(newestDay(result,previous)!==result||recent&&newestDay(result,stored)!==result)
    throw Error('Получена более ранняя копия')
  return result
}

export function bindDaily({root,date,market,load,reset,loadDay,today,validDay,enabled}){
  function refresh(){
    date.max=today()
    if(validDay(date.value)&&date.value<=date.max)return loadDay(false)
  }
  root.refreshDay=()=>{
    if(enabled&&!root.hidden)return refresh()
  }
  load.onclick=refresh
  market.onchange=reset
  const pushed=()=>{
    if(Date.parse(today())-Date.parse(date.value)<=6*86400000)root.refreshDay()
  }
  window.addEventListener('workshop-live-refresh',pushed)
  return ()=>window.removeEventListener('workshop-live-refresh',pushed)
}
