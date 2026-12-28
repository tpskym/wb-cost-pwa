import {dayKey} from 'pwa/ozon-analytics.js'
import {absentWbDates,absentWbNote,monthRange} from './finance.js'
import {financeCoverage} from 'pwa/daily-finance.js'

const monthName=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'Europe/Moscow'})
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'})
const label={wb:'Начисления WB','wb-buyouts':'Выкупы WB',ozon:'Начисления и выкупы Ozon'}
const dateText=date=>date.slice(8)+'.'+date.slice(5,7)

export function financePlan(db,keys,range,replace,sources=financeCoverage(db,keys,range)){
  const parts=[]
  for(const {id:source,missing} of sources){
    const dates=replace?range.dates:missing
    if(!dates.length)continue
    if(source==='ozon'){
      for(const date of dates)parts.push({source,from:date,to:date,days:1})
    }else{
      // WB returns a range in one call. Only merge the selected dates.
      parts.push({source,from:dates[0],to:dates.at(-1),dates,days:dates.length})
    }
  }
  return {kind:'finance',order:'asc',from:range.from,to:range.to,parts,
    total:parts.reduce((sum,p)=>sum+p.days,0),done:0,paused:false}
}

export function financePage(db,keys,start,refresh){
  const page=document.createElement('main')
  page.className='finance-history'
  page.hidden=true
  document.body.append(page)
  page.innerHTML='<p>Виджеты обновляют вчерашний день по Москве. Догрузите пропуски для проверки старых возвратов Ozon. При совпадении с выкупом считаем товар пригодным для повторной продажи.</p>'+
    ['Текущий месяц','Прошлый месяц'].map((title,i)=>`<section>
      <header><span>${title}</span><small></small></header>
      <h2></h2><strong></strong><div class="finance-coverage"></div>
      <p class="finance-note"></p><button class="primary" data-month="${i}"></button>
    </section>`).join('')+
    '<p>Итог за день — начисления за вычетом удержаний, себестоимости выкупов и налога 4%. При пропусках показана сумма по доступным дням.</p>'
  const sections=[...page.querySelectorAll('section')]
  function draw(data){
    if(page.hidden)return
    const today=dayKey(new Date())
    for(const [index,card] of sections.entries()){
      const range=monthRange(today,index===1)
      const n=range.dates.length
      const result=index?data.financePrevious:data.financeCurrent
      const sources=financeCoverage(db,keys,range)
      const missing=sources.some(s=>s.missing.length)
      const count=sources.reduce((sum,s)=>sum+s.loaded,0)
      const month=monthName.format(new Date(range.from))
      card.querySelector('h2').textContent=month[0].toUpperCase()+month.slice(1)
      card.querySelector('small').textContent=n?dateText(range.from)+' — '+dateText(range.to):''
      card.querySelector('strong').classList.toggle('loss',result.subtotal!=null&&result.subtotal<0)
      card.querySelector('strong').textContent=result.subtotal==null?'—':rub.format(result.subtotal/100)
      card.querySelector('.finance-coverage').innerHTML=n?sources.map(({id,loaded})=>
        `<div><span>${label[id]}</span><b>${loaded} / ${n}</b></div><progress max="${n}" value="${loaded}"></progress>`).join(''):''
      const button=card.querySelector('button')
      const job=db.history?.parts.length?db.history:null
      const active=job?.kind==='finance'&&job.from===range.from
      const note=card.querySelector('.finance-note')
      note.textContent=!n?'Первый итог появится завтра':!sources.length?'Подключите WB или Ozon в настройках':
        active?(job.paused?'Загрузка на паузе':'Загрузка в фоне'):job?'Сначала завершите задание в очереди':
        result.reason==='Проверьте возвраты Ozon'?'Предварительно · проверьте возвраты Ozon':
        result.reason==='Проверьте себестоимость'?'Проверьте файл себестоимости':
        !count?'Данные ещё не загружены':missing?'Сохранено частично · итог за '+result.covered+' из '+n+' дн.':
        'Данные на телефоне · '+result.covered+' из '+n+' дн.'
      const absent=absentWbDates(db,keys)
      const missingDay=range.dates.filter(date=>absent.has(date)).at(-1)
      if(missingDay&&!active)note.textContent+=' · '+absentWbNote(missingDay)
      button.hidden=!n||!sources.length
      button.disabled=!!job
      button.textContent=active?'В очереди':!count?'Загрузить месяц':missing?'Догрузить пропуски':'Обновить месяц'
      button.onclick=()=>{
        if(today!==dayKey(new Date()))return refresh()
        start(financePlan(db,keys,range,!missing))
      }
    }
  }
  return {page,draw}
}
