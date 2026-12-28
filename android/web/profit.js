import {dayKey} from 'pwa/ozon-analytics.js'
import {profitReport,pendingReason,financeReports,financeUpdates} from 'pwa/daily-finance.js'
import {absentWbDates,absentWbNote,monthRange,financeDay} from './finance.js'
import {financePlan} from './finance-history.js'

const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'})
const monthTitle=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'Europe/Moscow'})
const dateTitle=new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'long',timeZone:'Europe/Moscow'})
const money=value=>value==null?'—':rub.format(value/100)
const lastDate=today=>financeDay(today).slice(5).split('-').reverse().join('.')
const title=text=>text[0].toUpperCase()+text.slice(1)
const label=n=>n==null?'Нет итога':n<0?'Убыток':n>0?'Прибыль':'Итог'
const line=(text,value)=>`<div><dt>${text}</dt><dd>${money(value)}</dd></div>`

const marketNet=n=>`<div class="market-net ${n<0?'loss':''}"><span>${label(n)}</span><strong>${money(n)}</strong></div>`
function card(row,older,absent){
  const reason=absent.has(row.day)&&row.wbCredit==null?absentWbNote(row.day):pendingReason(row)
  return `<article data-profit-day="${row.day}">
    <h2>${title(dateTitle.format(new Date(row.day)))}</h2>
    <div class="profit-markets">
     <section><h3>Wildberries</h3><span>Начислено</span><b>${money(row.wbCredit)}</b><span>Удержано</span><b>${money(row.wbHeld)}</b>${marketNet(row.wbNet)}</section>
     <section><h3>Ozon</h3><span>Начислено</span><b>${money(row.ozonCredit)}</b><span>Удержано</span><b>${money(row.ozonHeld)}</b>${marketNet(row.ozonNet)}</section>
    </div>
    <dl>${line('После удержаний',row.gross)}${line('Себестоимость выкупов',row.cost)}${line('Налог 4%',row.tax)}
     <div class="profit-out ${row.net<0?'loss':''}"><dt>${label(row.net)}</dt><dd>${money(row.net)}</dd></div>
    </dl>${reason?`<p>${reason}</p>`:''}
    ${row.refundNote?`<p>${older?row.refundNote.replace('нажмите «Догрузить пропуски»','обновите день в «Начислениях»'):row.refundNote}</p>`:''}
  </article>`
}

export function profitPage(db,keys,start){
  const page=document.createElement('main')
  page.hidden=true
  page.className='profit-page'
  document.body.append(page)
  page.innerHTML=`<div class="profit-nav"><button aria-label="Предыдущий месяц">‹</button><strong></strong><button aria-label="Следующий месяц">›</button></div>
   <div class="profit-banner"></div>
   <div class="profit-quick">
    <button class="primary" data-profit-yesterday>Обновить вчера</button>
    <button data-profit-since>С последнего обновления</button>
   </div>
   <button class="profit-data">Загрузка данных за месяц</button><div class="profit-days"></div>`
  const [prev,next,yesterday,since,load]=page.querySelectorAll('button')
  const heading=page.querySelector('strong'),summary=page.querySelector('.profit-banner'),list=page.querySelector('.profit-days')
  let selected
  load.onclick=()=>Android.financeHistory()
  function draw(){
    if(page.hidden)return
    const today=dayKey(new Date()),first=today.slice(0,7)+'-01'
    const previous=monthRange(today,true)
    const reports=financeReports(db,keys)
    const months=new Set([first,previous.from])
    for(const source of Object.values(reports))for(const day of source.keys()){
      if(typeof day==='string' && /^20\d\d-(0[1-9]|1[012])-\d\d$/.test(day)&&day<first)months.add(day.slice(0,7)+'-01')
    }
    const choices=[...months].sort()
    if(!months.has(selected))selected=today===first?previous.from:first
    const index=choices.indexOf(selected)
    prev.disabled=index===0
    next.disabled=index===choices.length-1
    prev.onclick=()=>{selected=choices[index-1];draw()}
    next.onclick=()=>{selected=choices[index+1];draw()}
    const end=new Date(selected)
    end.setUTCMonth(end.getUTCMonth()+1)
    const range=selected===first?monthRange(today):monthRange(end.toISOString().slice(0,10),true)
    const {rows,totals,covered,coverage}=profitReport(db,keys,range.dates)
    const scope=[keys.wbToken?'WB':'',keys.ozonKey?'Ozon':''].filter(Boolean).join(' + ')
    heading.textContent=title(monthTitle.format(new Date(selected)))
    summary.classList.toggle('loss',totals.net<0)
    summary.innerHTML=`<span>${label(totals.net)} · ${scope||'Нет подключения'}</span><strong>${money(totals.net)}</strong>
     <span>${!scope?'Подключите WB или Ozon в настройках':!rows.length?'Первый итог появится завтра':
       'В итоге '+covered+' из '+rows.length+' дн. · '+(selected===first?'по '+lastDate(today)+', МСК':'закрытые дни, МСК')}</span>`
    if(keys.wbToken&&keys.ozonKey){
      summary.insertAdjacentHTML('beforeend',`<div class="market-summary">${[['WB','wbNet'],['Ozon','ozonNet']].map(([name,key])=>
        `<div><span>${name} · ${coverage[key]}/${rows.length} дн.</span><b>${money(totals[key])}</b></div>`).join('')}</div>`+
        (coverage.wbNet!==covered||coverage.ozonNet!==covered?'<small>В общий итог вошли только дни с данными обеих площадок.</small>':''))
    }
    if(rows.some(row=>row.refundPending))summary.insertAdjacentHTML('beforeend','<small>Итог предварительный · проверьте возвраты Ozon</small>')
    const last=financeDay(today)
    const updates=financeUpdates(db,keys,last)
    const queued=!!db.history?.parts?.length
    yesterday.disabled=!scope||queued
    since.disabled=!scope||queued||!updates.dates.length
    since.textContent=updates.dates.length?'С последнего обновления · '+updates.dates.length+' дн.':'Новых дней нет'
    function update(single){
      if(today!==dayKey(new Date())){draw();return (single?yesterday:since).click()}
      const dates=single?[last]:updates.dates
      if(!dates.length)return
      const range={from:dates[0],to:dates.at(-1),dates}
      selected=range.to.slice(0,7)+'-01'
      start(financePlan(db,keys,range,single,single?undefined:updates.sources))
    }
    yesterday.onclick=()=>update(true)
    since.onclick=()=>update(false)
    load.hidden=selected<previous.from
    const absent=absentWbDates(db,keys)
    list.innerHTML=scope?rows.map(row=>card(row,load.hidden,absent)).join(''):''
  }
  return {page,draw}
}
