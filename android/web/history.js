import {dayKey,dateRange} from 'pwa/ozon-analytics.js'
import {shiftDay} from 'pwa/ozon-promotion.js'
import {performanceStart} from 'pwa/ozon-performance.js'
import {orderSources} from 'pwa/marketplace-orders.js'

const fmt=s=>s.split('-').reverse().join('.')
const labels={...orderSources,'wb-buyouts':'Выкупы WB',ads:'Реклама Ozon',wb:'Начисления WB',ozon:'Начисления Ozon'}
const today=()=>dayKey(new Date())
const title={finance:'Финансы виджетов',sales:'Заказы',ads:'Реклама Ozon',money:'Начисления'}
function plan(kind,from,to,choice,keys){
  const dates=dateRange(from,to)
  if(to>today())throw Error('Выберите дату не позже сегодняшней')
  if(kind==='sales'&&from<shiftDay(today(),-89))throw Error('Для заказов доступны последние 90 дней')
  if(kind==='ads'&&from<performanceStart)throw Error('Реклама доступна с 01.02.2025')
  const sources=(kind==='sales'?Object.keys(orderSources):kind==='money'?['ozon','wb']:['ads'])
    .filter(id=>(choice==='all'||id===choice)&&(id==='ads'?keys.adsId:id.startsWith('wb')?keys.wbToken:keys.ozonKey))
  if(!sources.length)throw Error('Подключите '+(kind==='ads'?'Ozon Performance':'площадку')+' в настройках')
  const parts=[]
  // The live performance API accepts the last two days as separate queries.
  const firstLive=dates.findIndex(d=>d>=shiftDay(today(),-1))
  for(const source of sources){
    const step=source==='wb-fbw'?90:source==='wb'?31:source==='ozon'?1:7
    for(let start=0;start<dates.length;){
      const cut=source==='ads'&&firstLive>=0?(start<firstLive?firstLive:start+1):dates.length
      const end=Math.min(start+step,cut)
      parts.push({source,from:dates[start],to:dates[end-1],days:end-start})
      start=end
    }
  }
  parts.sort(oldest)
  return {order:'asc',kind,from,to,parts,total:dates.length*sources.length,done:0,paused:false}
}
const oldest=(a,b)=>a.from.localeCompare(b.from)||a.to.localeCompare(b.to)
function splitSlowPart(job,part){
  if(job.kind==='finance'||part.days<=1||part.source==='wb-fbw'||part.remaining||Object.keys(part.tickets??{}).length)return false
  const days=Math.ceil(part.days/2)
  job.parts.splice(0,1,{...part,tickets:{},to:shiftDay(part.from,days-1),days},
    {...part,tickets:{},from:shiftDay(part.from,days),days:part.days-days})
  job.parts.sort(oldest)
  job.attempts=0
  job.note='Повторим меньшими периодами'
  return true
}

export function mountHistory({db,keys,save,run,busy,notice}){
  let active
  const panel=document.createElement('section')
  panel.className='history-job'
  panel.innerHTML='<strong></strong><progress></progress><div role="status"></div><footer><button type="button"></button><button type="button">Отменить задание</button></footer>'
  document.getElementById('notice').after(panel)
  const [toggle,cancel]=panel.querySelectorAll('button')
  const settings=document.createElement('button')
  settings.type='button'
  settings.textContent='Уведомления отключены · Настроить'
  settings.onclick=()=>Android.historySettings()
  panel.append(settings)
  function showNotice(ask=false){
    const job=db.history
    const visible=job?.parts.length&&!job.paused
    settings.hidden=!visible||Android.historyNotificationsEnabled?.()!==false
    Android.historyNotice?.(visible?job.id:'',job?.kind||'',job?.done||0,job?.total||0,
      panel.querySelector('[role=status]').textContent,ask)
  }
  function draw(ask=false){
    const job=db.history
    panel.hidden=!job?.parts.length&&!job?.expiredWb
    if(!job){showNotice();return}
    const p=job.parts[0],finished=!p
    const bar=panel.querySelector('progress')
    bar.max=job.total;bar.value=job.done
    panel.querySelector('strong').textContent=title[job.kind]+' · '+fmt(job.from)+' — '+fmt(job.to)
    const status=finished?'Загрузка завершена':job.paused?'Приостановлено':active?'Загружаем':'В очереди'
    panel.querySelector('[role=status]').textContent=status+' · '+Math.floor(100*job.done/job.total)+'%'+
      (p?' · '+labels[p.source]+' · '+fmt(p.from)+(p.from===p.to?'':' — '+fmt(p.to)):'')+
      (job.note?' · '+job.note:'')
    toggle.textContent=finished?'Закрыть':job.paused?'Продолжить':'Пауза'
    cancel.hidden=finished
    showNotice(ask)
  }
  function persist(){
    draw()
    if(!save())throw Error('storage')
  }
  function showJob(){panel.scrollIntoView?.({block:'start'})}
  function start(kind){
    if(db.history?.parts.length)return showJob()
    const form=document.querySelector(kind==='ads'?'[data-promotion-filters]':'[data-analytics-report-panel=accruals] .ozon-analytics form')
    try{
      const sales=kind==='sales'
      const from=sales?document.querySelector('#orders-from').value:form.elements.from.value
      const to=sales?today():form.elements.to.value
      const choice=sales?document.querySelector('#orders-source').value:kind==='ads'?'all':
        document.querySelector('[data-analytics-market][aria-pressed=true]')?.dataset.analyticsMarket||'all'
      enqueue(plan(kind,from,to,choice,keys))
    }catch(error){notice(error.message)}
  }
  function enqueue(job){
    if(db.history?.parts.length)return showJob()
    if(!job.parts.length)return
    db.history={...job,id:crypto.randomUUID()}
    notice('')
    if(!save()){delete db.history;draw();return}
    draw(true);Android.scheduleHistory(true)
    showJob()
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-queue-history]')
    if(button)start(button.dataset.queueHistory)
  })
  cancel.onclick=()=>{
    active?.controller.abort()
    Android.cancelHistory?.()
    delete db.history
    notice('')
    draw();save()
  }
  function pauseHistory(id){
    const job=db.history
    if(!job?.parts.length||job.id!==id||job.paused)return
    job.paused=true
    job.note='Загруженные данные сохранены'
    active?.controller.abort()
    Android.cancelHistory?.()
    draw();save()
  }
  toggle.onclick=()=>{
    const job=db.history
    if(!job.parts.length){delete db.history;draw();save();return}
    if(!job.paused){pauseHistory(job.id);return}
    job.paused=false;job.note='';job.attempts=0;job.id=crypto.randomUUID()
    if(!save()){job.paused=true;draw();return}
    draw(true);Android.scheduleHistory(true)
  }
  async function step(id){
    const job=db.history,part=job?.parts[0]
    if(!part||job.paused)return 0
    if(Android.historyStopped?.(job.id)){pauseHistory(job.id);return 0}
    if(active||busy(job.kind))return 20
    const controller=new AbortController()
    active={id,controller,kind:job.kind}
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(210000)])
    job.note='';draw()
    try{
      const result=await run(job.kind,part,signal,persist)
      signal.throwIfAborted()
      if(result?.skipped)job.expiredWb=(job.expiredWb||0)+result.skipped
      job.parts.shift();job.done+=part.days
      job.attempts=0
      if(!job.parts.length)job.note=job.expiredWb?'WB · за пределами 90 дней пропущено дат — '+job.expiredWb:''
      return job.parts.length?2:0
    }catch(e){
      if(controller.signal.aborted)return -1
      const denied=[401,403].includes(e.status)||/HTTP (401|403)/.test(e.message)
      const limited=e.status===429||/Лимит|ограничил|HTTP 429/i.test(e.message)
      job.attempts=(job.attempts||0)+1
      const slow=signal.aborted||/timeout|тайм.?аут|не ответил|HTTP (408|504)/i.test(e.name+' '+e.message)
      // Keep other dates moving when one report is temporarily unavailable.
      if(job.kind==='finance'&&!denied&&job.parts.length>1&&!part.deferred&&
        (!limited||part.source==='wb-buyouts')){
        part.deferred=true
        job.parts.push(job.parts.shift())
        job.attempts=0
        job.note='Вернёмся к пропуску после остальных дат'
        return 2
      }
      if(!denied&&!limited&&slow&&splitSlowPart(job,part))return 5
      job.paused=denied||job.attempts>=6
      const delay=Math.max(Math.min(3600,(limited?120:60)*2**(job.attempts-1)),Math.ceil((e.retryAfterMs||0)/1000),Math.ceil(Number(e.retryAfter)||0))
      job.note=denied?'Проверьте права ключа в настройках':(limited?'Лимит запросов':e.message==='partial'?'Получена часть кампаний':e.message==='pending'?'Отчёт ещё готовится':'Не удалось получить данные')+
        (job.paused?'. Можно продолжить вручную':'. Повтор через '+Math.ceil(delay/60)+' мин')
      return job.paused?0:delay
    }finally{
      active=null
      if(db.history===job)persist()
    }
  }
  if(db.history?.parts.length&&db.history.order!=='asc'){
    const job=db.history,current=job.parts[0]
    job.parts.sort(oldest)
    if(current!==job.parts[0]){job.attempts=0;job.note=''}
    job.order='asc'
    save()
  }
  if(db.history?.parts.length&&!db.history.id){db.history.id=crypto.randomUUID();save()}
  if(db.history?.id&&Android.historyStopped?.(db.history.id))pauseHistory(db.history.id)
  draw()
  // A push or a widget can start the WebView while no screen is open.
  // Leave the existing WorkManager job alone until the user returns.
  let deferred=!!Android.scopedRefresh?.()
  function resumePending(){
    deferred=false
    if(db.history?.parts.length&&!db.history.paused)Android.scheduleHistory(false)
  }
  if(!deferred)resumePending()
  return {
    enqueue,pauseHistory,refreshHistoryNotice:()=>{if(deferred&&!Android.inBackground?.())resumePending();showNotice()},
    historyStep:id=>step(id).then(delay=>Android.historyDone(id,delay),()=>Android.historyDone(id,-1)),
    interruptHistory:id=>{if(active?.id===id)active.controller.abort()},
    running:kind=>active?.kind===kind,
    revealIfRunning(kind){
      if(active?.kind!==kind&&!(active?.kind==='finance'&&kind==='money'))return false
      showJob()
      return true
    }
  }
}
