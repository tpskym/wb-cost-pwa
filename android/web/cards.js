import {appendDestination} from './destination.js'
import {funnelCards} from './funnel.js'
import {dayKey} from 'pwa/ozon-analytics.js'

const el=(tag,cls,text)=>{
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text!=null)node.textContent=text
  return node
}
const metric=(label,value)=>{
  const cell=el('div','report-value')
  cell.append(el('span','',label),el('b','',value))
  return cell
}
function keepPosition(container){
  const first=[...container.querySelectorAll('article[data-key]')].find(node=>node.getBoundingClientRect().bottom>0&&node.getBoundingClientRect().top<innerHeight)
  if(!first)return
  const top=first.getBoundingClientRect().top
  return ()=>restore(container,first.dataset.key,top)
}
function restore(container,key,top,focus=false){
  const card=[...container.querySelectorAll('article[data-key]')].find(c=>c.dataset.key===key)
  if(!card||card.closest('[hidden]'))return
  const button=card.querySelector('[data-refresh-performance-day]')
  if(focus)(button&&!button.disabled?button:card).focus({preventScroll:true})
  const delta=card.getBoundingClientRect().top-top
  if(delta)window.scrollTo({top:Math.max(0,window.scrollY+delta),behavior:'instant'})
}
function article(key,head,grid){
  const card=el('article','report-card')
  card.dataset.key=key;card.tabIndex=-1
  card.append(head,grid)
  return card
}
function expandable(grid,label='Все показатели'){
  const more=el('details','report-more')
  more.append(el('summary','',label),grid)
  return more
}
function rememberOpen(root){
  const old=new Set([...root.querySelectorAll('[data-key] details[open]')].map(d=>JSON.stringify([d.closest('[data-key]').dataset.key,d.firstChild.firstChild?.textContent])))
  return node=>{for(const d of node.querySelectorAll('[data-key] details'))
    d.open=old.has(JSON.stringify([d.closest('[data-key]').dataset.key,d.firstChild.firstChild?.textContent]))}
}
const keyMetrics=new Set(['Показы','Клики','Расход с НДС','Заказы из рекламы','ДРР'])
const shortDate=day=>day.slice(5).split('-').reverse().join('.')
const fullDate=day=>day.split('-').reverse().join('.')
const periodLabel=dates=>dates.length>1?shortDate(dates[0])+' — '+shortDate(dates.at(-1)):shortDate(dates[0])
// This chart is independent of the selected campaign. Use just the two
// weeks ending on the report's last date, without fetching older days.
export function promotionCart(to,summary){
  const first=Date.parse(to)-13*86400000
  const days=Array.from({length:14},(_,i)=>new Date(first+i*86400000).toISOString().slice(0,10))
  const values=days.map(day=>summary.get(day)?.totals?.cart??null)
  const known=values.filter(n=>n!=null),peak=Math.max(1,...known)
  const total=known.length?known.reduce((a,b)=>a+b,0).toLocaleString('ru-RU'):'—'
  const chart=el('section','promotion-cart-chart fortnight')
  chart.dataset.cartSeries='cart'
  chart.setAttribute('aria-label','Добавили в корзину за 14 дней')
  const header=el('header')
  header.append(el('h2','','Добавили в корзину'),el('strong','',total))
  chart.append(header,el('p','','Все кампании · '+periodLabel(days)+' · '+known.length+' из 14 дн.'))
  const list=el('ol','cart-rows')
  for(let i=days.length-1;i>=0;i--){
    const n=values[i],day=days[i]
    const cell=el('li','promotion-cart-day')
    const track=el('div','promotion-cart-track')
    const time=el('time','',shortDate(day))
    time.dateTime=day
    const value=el('span','promotion-chart-value',n==null?'—':String(n))
    cell.setAttribute('aria-label',fullDate(day)+' · '+(n==null?'нет данных':n+' шт.'))
    if(n>0){
      const column=el('span','cart-column')
      column.style.setProperty('--cart-share',n/peak*100+'%')
      if(n>=1000)value.classList.add('large')
      track.append(column)
    }else cell.classList.add(n===0?'zero':'missing')
    cell.append(time,track,value)
    list.append(cell)
  }
  chart.append(list)
  if(known.length<14)chart.append(el('small','','Прочерк — нет данных. Сумма за доступные дни.'))
  return chart.outerHTML
}

function showCampaignDay(root,opener,date,groups,index){
  const scroll=window.scrollY
  const dialog=el('dialog','campaign-detail campaign-day-detail')
  dialog.setAttribute('aria-labelledby','campaign-metric-name')
  const bar=el('header','metric-toolbar'),back=el('button','','← Назад')
  back.type='button'
  back.dataset.campaignBack=''
  const title=el('h2','',fullDate(date))
  title.id='campaign-metric-name'
  const heading=el('div'),day=el('small','',fullDate(date))
  day.hidden=true
  heading.append(title,day)
  bar.append(back,heading)
  const menu=el('div','campaign-menu'),detail=el('div','metric-days')
  detail.hidden=true
  let selected,position=0
  function goBack(){
    if(!selected){dialog.close();return}
    title.textContent=fullDate(date)
    day.hidden=true
    detail.hidden=true
    detail.replaceChildren()
    menu.hidden=false
    selected.focus({preventScroll:true})
    dialog.scrollTop=position
    selected=null
  }
  back.onclick=goBack
  dialog.oncancel=e=>{e.preventDefault();goBack()}
  for(const group of groups){
    const label=group.querySelector('[scope=rowgroup]').textContent
    const button=el('button','metric-button')
    button.type='button'
    button.dataset.campaignMetric=label
    button.classList.toggle('primary-metric',keyMetrics.has(label))
    button.append(el('span','',label))
    const rows=[...group.rows].map(row=>[row.querySelector('[scope=row]').textContent,row.querySelectorAll('td')[index]?.textContent??'—'])
    if(rows.length===1)button.append(el('b','',rows[0][1]))
    button.onclick=()=>{
      selected=button
      position=dialog.scrollTop
      title.textContent=label
      day.hidden=false
      const section=el('section','metric-date')
      section.dataset.date=date
      if(rows.every(([,value])=>value.trim()==='—'))section.append(el('small','','Нет данных за этот день'))
      for(const [name,value] of rows)section.append(metric(name,value))
      detail.replaceChildren(section)
      menu.hidden=true
      detail.hidden=false
      dialog.scrollTop=0
      back.focus({preventScroll:true})
    }
    menu.append(button)
  }
  dialog.append(bar,menu,detail)
  document.body.append(dialog)
  document.documentElement.classList.add('metric-open')
  dialog.onclose=()=>{
    dialog.remove()
    document.documentElement.classList.remove('metric-open')
    if(!root.isConnected||root.closest('[hidden]'))return
    const current=opener.isConnected?opener:root.querySelector('[data-campaign-day="'+date+'"]')
    if(!current||current.closest('[hidden]'))return
    current.focus({preventScroll:true})
    window.scrollTo({left:0,top:scroll,behavior:'instant'})
  }
  dialog.showModal()
  back.focus({preventScroll:true})
}
function campaignMenu(root,list,groups,columns){
  const days=columns.map((header,index)=>({header,index,date:header.querySelector('time')?.dateTime}))
    .filter(x=>x.date).sort((a,b)=>b.date.localeCompare(a.date))
  const count=groups[0]?.rows.length??0
  const heading=el('header')
  heading.append(el('h2','','По дням'),el('small','',count+' камп.'))
  list.append(heading)
  const buttons=el('div','campaign-menu campaign-days')
  const sorted=[...groups].sort((a,b)=>Number(keyMetrics.has(b.querySelector('[scope=rowgroup]').textContent))-Number(keyMetrics.has(a.querySelector('[scope=rowgroup]').textContent)))
  for(const {date,index} of days){
    const button=el('button','metric-button')
    button.type='button'
    button.dataset.campaignDay=date
    button.setAttribute('aria-haspopup','dialog')
    const time=el('time','',fullDate(date))
    time.dateTime=date
    button.append(time)
    if(!groups.some(group=>[...group.rows].some(row=>row.querySelectorAll('td')[index]?.textContent.trim()!=='—')))
      button.append(el('small','','Нет данных'))
    button.onclick=()=>showCampaignDay(root,button,date,sorted,index)
    buttons.append(button)
  }
  list.append(buttons)
  const actions=el('div','campaign-actions')
  for(const header of [...columns].reverse()){
    const date=header.querySelector('time')?.dateTime
    if(!date||!header.querySelector('[data-refresh-performance-day]'))continue
    const head=el('header','report-heading')
    // Keep the original day controls, feedback and delegated refresh handler.
    head.append(...header.cloneNode(true).childNodes)
    const card=article('campaigns-'+date,head,el('div'))
    paintUpdate(card,states.get(root)?.get(date))
    actions.append(card)
  }
  if(actions.childElementCount){
    const details=expandable(actions,'Обновить отдельный день')
    details.dataset.campaignActions=''
    details.open=!!root.querySelector('[data-campaign-actions][open]')
    list.append(details)
  }
}

// Take the calculated cells directly from the shared reports, keeping their rounding and totals.
export function promotionCards(root,markup){
  const position=keepPosition(root),reopen=rememberOpen(root)
  const template=document.createElement('template')
  template.innerHTML=markup
  for(const table of template.content.querySelectorAll('table[data-promotion-table]')){
    const view=table.dataset.promotionTable,campaigns=view==='campaigns',products=view==='products'
    const list=el('div','report-list')
    list.dataset.promotionTable=view
    const columns=[...table.tHead.rows[0].cells].slice(campaigns?2:1)
    const groups=[...table.tBodies]
    if(campaigns){
      campaignMenu(root,list,groups,columns)
      table.replaceWith(list)
      continue
    }
    for(let i=0;i<columns.length;i++){
      const header=columns[i],day=header.querySelector('time')?.dateTime||'total'
      const head=el('header','report-heading')
      head.append(...header.childNodes)
      const grid=el('div','report-blocks')
      const card=article(view+'-'+day,head,grid)
      if(day==='total')card.classList.add('report-total')
      for(const body of groups){
        const heading=body.querySelector('.promotion-product-row th')
        const name=heading&&[heading.querySelector('strong'),heading.querySelector('small')].map(n=>n?.textContent.trim()).filter(Boolean).join(' · ')
        const cells=el('div','report-grid'),extras=el('div','report-grid')
        const note=body.querySelector('.promotion-notes-row')?.cells[i+1]?.querySelector('button')
        for(const row of body.rows){
          if(row.matches('.promotion-product-row,.promotion-notes-row'))continue
          const label=row.cells[0].textContent
          const primary=/^(Показы|Клики|Добавили в корзину|Заказы из рекламы|Заказы других вариантов|ДРР|Расход с НДС|Продажи из рекламы)$/.test(label)
          const target=name||primary?cells:extras
          target.append(metric(label,row.cells[i+1].textContent))
        }
        if(note)cells.append(note)
        if(!cells.childElementCount&&!extras.childElementCount)continue
        const part=el('div')
        if(products)part.dataset.promotionRows=body.dataset.promotionRows
        part.append(name?expandable(cells,name):cells)
        if(extras.childElementCount)part.append(expandable(extras))
        grid.append(part)
      }
      paintUpdate(card,states.get(root)?.get(day))
      // Preserve source column indices. Show newest dates first and the period total last.
      if(day==='total')list.append(card)
      else list.prepend(card)
    }
    table.replaceWith(list)
  }
  reopen(template.content)
  root.dataset.reportCards=''
  root.replaceChildren(template.content)
  position?.()
}

export async function refreshCard(button,run){
  const card=button.closest('article'),results=card.closest('[data-report-cards]')
  const key=card.dataset.key,top=card.getBoundingClientRect().top
  // The tab panel itself is re-created during each redraw.
  let moved=false
  const leave=()=>{moved=true}
  for(const e of ['touchmove','wheel','pointerdown','keydown'])window.addEventListener(e,leave,{passive:true})
  try{await run()}finally{
    for(const e of ['touchmove','wheel','pointerdown','keydown'])window.removeEventListener(e,leave)
    if(!moved&&results.isConnected)restore(results,key,top,true)
  }
}
export function accrualCards(table,periods=[]){
  const root=table.parentElement
  const position=keepPosition(root),reopen=rememberOpen(root)
  const list=el('div','report-list')
  list.classList.add('money-list')
  const peak=Math.max(1,...periods.map(p=>Math.abs(p.total)))
  const headers=[...table.tHead.rows[0].cells]
  for(let i=headers.length-1;i>0;i--){
    const head=el('header','report-heading')
    const [title,coverage]=headers[i].childNodes
    head.append(el('strong','',title.textContent))
    if(coverage)head.append(coverage)
    const block=el('div','report-blocks')
    const card=article('money-'+head.firstChild.textContent,head,block)
    if(i===headers.length-1)card.classList.add('report-total')
    let items
    for(const row of table.tBodies[0].rows){
      const label=row.cells[0].textContent.replace(/^[⌄›]/,'')
      const value=row.cells[i].textContent
      if(row.hasAttribute('data-analytics-detail'))items.append(metric(label,value))
      else if(row.querySelector('[data-analytics-group]')){
        items=el('div','report-grid')
        const section=expandable(items,label)
        section.firstChild.append(el('b','',value))
        block.append(section)
      }else block.append(metric(label,value))
    }
    const period=periods[i-1]
    if(period?.loaded){
      const track=el('div','money-track'+(period.total<0?' negative':''))
      track.setAttribute('aria-hidden','true')
      const bar=el('i')
      bar.style.width=Math.abs(period.total)/peak*100+'%'
      track.append(bar)
      block.lastElementChild?.append(track)
    }
    list.append(card)
  }
  reopen(list)
  table.hidden=true
  root.querySelector('.report-list')?.remove()
  root.append(list)
  position?.()
}

function dailyTrack(row,d,peak,complete,today){
  const track=el('span','h-track')
  track.setAttribute('aria-hidden','true')
  if(d.day===today)row.setAttribute('aria-current','date')
  const sum=(d.wb??0)+(d.ozon??0)
  if(!complete&&!sum)return track
  const fill=el('span','h-fill')
  fill.style.width=sum/peak*100+'%'
  for(const market of ['wb','ozon']){
    const bar=el('i',market)
    bar.style.width=sum?(d[market]??0)/sum*100+'%':'0%'
    fill.append(bar)
  }
  if(complete)fill.classList.add('has-total')
  track.append(fill)
  return track
}

export function horizontalOrders(chart,items,averages,period){
  chart.replaceChildren()
  if(!items.length){chart.textContent='Загрузите заказы, чтобы увидеть динамику';return}
  const peak=Math.max(1,...items.map(d=>d.wb+d.ozon))
  const averagePeak=Math.max(1,...averages.map(d=>d.average))
  const heading=el('header','bar-head')
  heading.append(el('strong','','Динамика заказов'),el('b','',items.reduce((sum,d)=>sum+d.wb+d.ozon,0)+' шт.'))
  const legend=el('div','bar-legend')
  legend.append(el('span','wb','WB'),el('span','oz','Ozon'),el('span','','Всего'),el('span','avg','Ср. 5 дн.'))
  chart.append(heading,legend)
  const today=dayKey(new Date())
  for(let i=items.length-1;i>=0;i--){
    const d=items[i],v=averages[i]?.average??0
    const name=period==='months'?d.day.slice(5,7)+'.'+d.day.slice(2,4):d.day.slice(5).split('-').reverse().join('.')
    const row=el('div','h-order'),track=dailyTrack(row,d,peak,true,period==='days'?today:null)
    row.title=d.day
    const avg=el('span','h-average',v.toLocaleString('ru-RU'))
    avg.style.setProperty('--avg',v/averagePeak*100+'%')
    row.append(el('time','',name),track,el('span','wb',d.wb),el('span','oz',d.ozon),el('b','',d.wb+d.ozon),avg)
    chart.append(row)
  }
  chart.append(el('small','','Новые заказы до вычета возвратов. Среднее за 5 дней — на конец периода.'))
}

export function todayList(db,keys){
  const box=el('section','today-list')
  const content=el('div')
  const back=el('button','queue-button','Все продажи')
  back.onclick=()=>Android.allSales()
  box.append(back,content)
  box.hidden=true
  document.getElementById('sales-workspace').before(box)
  return (visible)=>{
    box.hidden=!visible
    if(!visible)return
    const day=dayKey(new Date()),orders=createdOrders(db,day)
    const complete=completeToday(db,keys,day)
    content.replaceChildren(el('h2','','Созданы сегодня · '+orders.length))
    content.append(el('p','',day.split('-').reverse().join('.')+' · Москва'+(complete?'':' · Неполные данные')))
    if(!orders.length)content.append(el('p','report-card',complete?'Сегодня заказов пока нет':'Пока нет загруженных заказов за сегодня'))
    const catalogue=new Map(db.products.map(p=>[p.sku,p]))
    for(const {date,rows} of orders){
      const first=rows[0],wb=first.source.startsWith('wb')
      const card=el('article','report-card')
      const head=el('header','report-heading')
      head.append(el('b',wb?'wb':'oz',(wb?'Wildberries':'Ozon')+' · '+first.source.split('-')[1].toUpperCase()),
        el('time','',date.toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'})))
      card.append(head,el('small','','№ '+first.orderId+' · '+first.status))
      appendDestination(card,rows)
      for(const row of rows){
        const product=catalogue.get(row.sku)
        const line=el('div','today-item')
        const image=product?.imageUrl||row.imageUrl
        if(image?.startsWith('https://')){
          const img=el('img');img.loading='lazy';img.src=image;img.alt='';img.onerror=()=>img.remove();line.append(img)
        }
        const text=el('div')
        text.append(el('strong','',product?.name||row.name||row.sku),el('small','',row.sku))
        line.append(text,el('b','',row.quantity+' шт.'))
        card.append(line)
      }
      const open=el('button','open-order','Открыть заказ')
      open.onclick=()=>Android.openOrder(first.source+':'+first.orderId)
      card.append(open)
      content.append(card)
    }
    content.append(el('small','','Учитываются только заказы с известной датой создания, включая отменённые.'))
  }
}
export function createdOrders(db,day){
  const map=new Map()
  for(const snapshot of db.orderSnapshots)for(const row of snapshot.rows){
    if(!row.orderedAt||row.dateLabel==='Начало обработки')continue
    const date=new Date(/(Z|[+-]\d\d:\d\d)$/.test(row.orderedAt)?row.orderedAt:row.orderedAt+'+03:00')
    if(!Number.isFinite(date.getTime())||dayKey(date)!==day)continue
    const key=row.source+':'+row.orderId
    if(!map.has(key))map.set(key,{date,rows:[]})
    map.get(key).rows.push(row)
  }
  return [...map.values()].sort((a,b)=>b.date-a.date)
}
export function completeToday(db,keys,day){
  const expected=[...(keys.wbToken?['wb-fbs','wb-fbw']:[]),...(keys.ozonKey?['ozon-fbs','ozon-fbo']:[])]
  return !!expected.length&&expected.every(source=>db.orderSnapshots.some(s=>s.source===source&&s.to>=day&&s.from<=day))
}

// Secondary reports retain their original controls and event handlers.
export function watchReports(root){
  new MutationObserver(()=>{
    for(const table of root.querySelectorAll('table:not([hidden])')){
      if(table.classList.contains('campaign-compare')||!table.tHead||table.closest('[hidden]')||table.dataset.promotionTable)continue
      if(table.matches(".daily-funnel-table,.wb-funnel-table")){funnelCards(table);continue}
      const labels=[...table.tHead.rows[table.tHead.rows.length-1].cells].map(c=>c.textContent.trim())
      if(!labels.length)continue
      table.classList.add('mobile-results')
      for(const body of table.tBodies)for(const row of body.rows){
        let col=0
        for(const cell of row.cells){
          if(cell.tagName==='TD'&&cell.colSpan===1&&labels[col]&&cell.dataset.caption!==labels[col])cell.dataset.caption=labels[col]
          col+=cell.colSpan
        }
      }
    }
  }).observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']})
}

// Results belong to the current report instance. Keep them through redraws, never through an account switch.
const states=new WeakMap()
function paintUpdate(card,feedback){
  const button=card.querySelector('[data-refresh-performance-day]')
  if(!button)return
  let node=card.querySelector('.refresh-result')
  if(!feedback){node?.remove();button.setAttribute('aria-busy','false');return}
  if(!node){
    node=el('div','refresh-result')
    node.setAttribute('role','status')
    card.firstElementChild.after(node)
  }
  node.dataset.state=feedback.kind
  node.textContent=feedback.caption
  button.setAttribute('aria-busy',String(feedback.kind==='loading'))
}
export function reportFeedback(results,status,day,kind,detail=''){
  const clear=kind==='success'||kind==='stopped'
  const prefix={loading:'Обновляем…',partial:'Обновлено частично',empty:'Новых данных нет',error:'Не обновлено'}
  const buttons=[...results.querySelectorAll('[data-refresh-performance-day]')]
  const inline=day&&buttons.some(b=>b.dataset.refreshPerformanceDay===day&&!b.closest('[hidden]'))
  const caption=prefix[kind]+(detail?' — '+detail:'')
  if(clear||inline){
    status.hidden=true
    status.textContent=''
  }else if(kind!=='loading'){
    status.hidden=false
    status.textContent=detail?caption:status.textContent||caption
  }
  if(clear)delete status.dataset.state
  else status.dataset.state=kind
  if(!states.has(results))states.set(results,new Map())
  const map=states.get(results)
  if(!day)map.clear()
  else if(clear)map.delete(day)
  else map.set(day,{kind,caption})
  for(const button of buttons){
    const date=button.dataset.refreshPerformanceDay
    if(!day||date===day)paintUpdate(button.closest('article'),map.get(date))
  }
}

export function weeklyReport(){
  const section=el('section','today-list week-list')
  section.hidden=true
  const back=el('button','queue-button','Все продажи')
  back.onclick=()=>Android.allSales()
  const content=el('div')
  section.append(back,el('h2','','Заказы и корзина · WB + Ozon'),content)
  document.getElementById('sales-workspace').before(section)
  return data=>{
    section.hidden=!data
    if(!data)return
    const {dates,orderBars,bars,reason,partial}=data
    content.replaceChildren(el('small','','7 дней · время московское'))
    if(data.campaignMode)content.append(el('p','report-card','Корзина · все товары WB и рекламные кампании Ozon из «Поиска и продвижения». Органические добавления Ozon сюда не входят.'))
    if(reason?.includes('нужен Performance'))content.append(el('p','report-card','Для корзины Ozon подключите Ozon Performance в настройках. Вставьте набор ключей из «Мастерской» с доступом к рекламе.'))
    if(partial)content.append(el('p','report-card',(reason?reason+'. ':'')+'Данные неполные. Прочерк означает, что нет данных для расчёта.'))
    for(let i=dates.length-1;i>=0;i--){
      const day=dates[i]
      const card=el('article','report-card')
      const head=el('header','report-heading')
      const date=day.split('-').reverse().join('.')
      head.append(el('strong','',i===6?'Сегодня · '+date:date))
      const cells=el('div','report-grid')
      cells.append(metric('Заказы',orderBars[i]??'—'),metric('Добавили в корзину',bars[i]??'—'))
      card.append(head,cells)
      content.append(card)
    }
    content.append(el('small','',data.campaignMode?'Заказы по всем товарам до вычета возвратов.':'Заказы до вычета возвратов. Добавления в корзину по всем товарам из воронки продаж.'))
  }
}

// Shares the order chart's grid, colours and newest-first direction. A dash
// means that a source is missing, including inside the five-day moving mean.
export function buyoutChart(root,read,load){
  const chart=el('section','orders-daily-chart')
  chart.id='buyout-chart'
  const controls=el('div','buyout-controls')
  const earlier=el('button','','← Раньше'),later=el('button','','Позже →')
  const refresh=el('button','queue-button','Обновить')
  const content=el('div')
  let offset=0
  earlier.onclick=()=>{offset+=7;draw()}
  later.onclick=()=>{offset-=7;draw()}
  const history=el('button','buyout-history','Догрузить историю')
  const coverage=el('small','buyout-coverage')
  const windowRows=days=>days.slice(Math.max(0,days.length-offset-11),days.length-offset)
  refresh.onclick=()=>load(windowRows(read().days))
  history.onclick=()=>load(read().history,true)
  controls.append(earlier,refresh,later)
  chart.append(content,controls,coverage,history)
  root.after(chart)
  function draw(){
    const report=read(),s=report.summary
    if(offset>=report.days.length)offset=0
    const days=windowRows(report.days),items=days.slice(-7)
    const sum=rows=>rows.some(d=>d.total==null)?null:rows.reduce((s,d)=>s+d.total,0)
    const total=sum(items)
    const peak=Math.max(1,...items.map(d=>(d.wb??0)+(d.ozon??0)))
    const heading=el('header','bar-head')
    heading.append(el('strong','','Динамика выкупов'),el('b','',total==null?'—':total+' шт.'))
    const legend=el('div','bar-legend')
    legend.append(el('span','wb','WB'),el('span','oz','Ozon'),el('span','','Всего'),el('span','avg','Ср. 5 дн.'))
    const date=day=>day.split('-').reverse().join('.')
    content.replaceChildren(heading,el('small','',date(items[0].day)+' — '+date(items.at(-1).day)+' · Москва'),legend)
    const today=dayKey(new Date())
    for(let i=days.length-1;i>=Math.max(0,days.length-7);i--){
      const d=days[i],row=el('div','h-order'),track=dailyTrack(row,d,peak,d.total!=null,today)
      const v=d.rolling
      const avg=el('span','h-average',v?.toLocaleString('ru-RU')??'—')
      avg.style.setProperty('--avg',Math.min(100,(v??0)/peak*100)+'%')
      row.append(el('time','',date(d.day).slice(0,5)),track,el('span','wb',d.wb??'—'),
        el('span','oz',d.ozon??'—'),el('b','',d.total??'—'),avg)
      content.append(row)
    }
    const review=report.days.filter(d=>d.review).reverse()
    const issues=review.length?'Проверьте возвраты Ozon за '+review.map(d=>date(d.day)).join(', ')+'. ':''
    const note=(offset?'По дате выкупа. ':'Сегодня — предварительные данные. ')+issues
    content.append(el('small','',note+(total==null?'Прочерк означает, что данных нет.':'Среднее за 5 дней показано при полной загрузке.')))
    const count=s.total==null?'—':s.total+' шт.'
    const start=report.history[0].day
    const through=report.history.at(-1).day
    coverage.textContent=!report.markets.length?'Подключите WB или Ozon в настройках':
      'Всего по загруженным данным · '+count+(s.first?' с '+date(s.first):'')+
      '. Полных дней · '+s.covered+'. Место и среднее за день считаются по полным дням.'+
      (report.missing?' Догрузка с '+date(start)+' по '+date(through)+' · '+report.missing+' дн.':s.partial?' Есть пропуски старше 90 дней.':'')
    history.hidden=!report.markets.length||!report.missing
    history.textContent='Догрузить историю · '+report.missing+' дн.'
    refresh.disabled=!report.markets.length||items.at(-1).day<report.days.at(-90).day
    earlier.disabled=offset+7>=report.days.length
    later.disabled=offset===0
    refresh.textContent=days.some(d=>d.total==null)?'Догрузить':'Обновить'
  }
  let cancelScroll
  function open(){
    offset=0
    draw()
    cancelScroll?.()
    // A worker can construct the view before attachment. Let the viewport
    // settle, but release the scroll position at the first user interaction.
    const input=['touchstart','pointerdown','wheel','keydown']
    const timers=[]
    let frame
    const cancel=()=>{
      cancelAnimationFrame(frame)
      timers.forEach(clearTimeout)
      input.forEach(type=>window.removeEventListener(type,cancel))
      cancelScroll=null
    }
    cancelScroll=cancel
    input.forEach(type=>window.addEventListener(type,cancel,{passive:true}))
    function align(){
      if(chart.closest('[hidden]'))return cancel()
      if(!chart.clientWidth)return
      const top=chart.getBoundingClientRect().top
      if(top<0||top>32)chart.scrollIntoView?.({block:'start',behavior:'instant'})
    }
    frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(align)})
    for(const delay of [180,480,1000])timers.push(setTimeout(align,delay))
    timers.push(setTimeout(cancel,1100))
  }
  return {draw,open,leave:()=>cancelScroll?.()}
}
