import {appendDestination} from './destination.js'
// Source + order number is the same key used by the outbox and Android notification.
const node=(tag,cls='',text)=>{
  const e=document.createElement(tag)
  e.className=cls
  if(text!=null)e.textContent=text
  return e
}
const stamp=value=>{
  if(!value)return ''
  const date=new Date(typeof value==='number'||/(Z|[+-]\d\d:\d\d)$/.test(value)?value:value+'+03:00')
  return Number.isNaN(date.getTime())?'':date.toLocaleString('ru-RU',{timeZone:'Europe/Moscow',
    day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК'
}
const market=source=>(source.startsWith('wb-')?'Wildberries':'Ozon')+' · '+source.split('-')[1].toUpperCase()
const rub=(price,currency)=>Number.isFinite(price)&&currency?
  price.toLocaleString('ru-RU',{maximumFractionDigits:2})+' '+(currency==='RUB'?'₽':currency):''
export function orderTotal(rows){
  const currency=rows[0]?.currency
  return currency&&rows.every(r=>r.currency===currency&&Number.isFinite(r.price))?
    rub(rows.reduce((n,r)=>n+Math.round(r.price*100)*r.quantity,0)/100,currency):'Сумма не указана'
}
function product(line){
  const item=node('span','today-item')
  if(line.imageUrl?.startsWith('https://')){
    const photo=node('img')
    photo.alt='';photo.loading='lazy';photo.onerror=()=>photo.remove();photo.src=line.imageUrl
    item.append(photo)
  }
  const text=node('span','notice-copy')
  text.append(node('strong','',line.name||line.sku||'Товар'))
  if(line.sku&&line.sku!==line.name)text.append(node('small','',line.sku))
  const price=rub(line.price,line.currency)
  text.append(node('small','',[line.quantity+' шт.',price].filter(Boolean).join(' × ')))
  item.append(text)
  return item
}
function noticeCard(order){
  const card=node('button','report-card inbox-notice')
  card.type='button'
  card.dataset.read=String(order.read)
  card.onclick=()=>Android.openOrder(order.source+':'+order.id)
  const head=node('span','report-heading')
  head.append(node('b',order.source.startsWith('wb')?'wb':'oz',market(order.source)),node('b','',order.total))
  const meta=node('span','notice-meta')
  meta.append(node('span','notice-read',order.read?'Прочитано':'Не прочитано'),node('time','',stamp(order.sentAt)))
  card.append(head,meta,product(order.lines[0]))
  const footer=node('span','notice-footer')
  footer.append(node('span','','№ '+order.id),node('b','',(order.positions>order.lines.length?'Показано '+order.lines.length+' из '+order.positions+' · ':order.lines.length>1?'Ещё '+(order.lines.length-1)+' · ':'')+'Открыть ›'))
  card.append(footer)
  return card
}

export function orderPages(db,sales){
  const section=node('section','order-pages')
  section.hidden=true
  sales.before(section)
  let current='',pages=1,origin='',scroll=0,filter='all'
  function history(){
    const list=node('div','report-list')
    const more=node('button','queue-button','Показать ещё')
    const all=node('button','queue-button','К заказам')
    all.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11"/></svg>')
    all.onclick=()=>Android.orders()
    const filters=node('div','notice-filters')
    filters.id='inbox-status'
    filters.setAttribute('role','group')
    filters.setAttribute('aria-label','Статус уведомлений')
    for(const [id,title] of [['all','Все'],['unread','Непрочитанные'],['read','Прочитанные']]){
      const button=node('button','',title)
      button.setAttribute('aria-pressed',String(filter===id))
      button.onclick=()=>{filter=id;pages=1;history()}
      filters.append(button)
    }
    const actions=node('div','notice-actions')
    const mark=node('button','queue-button','Прочитать все')
    mark.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m2 12 5 5L17 7m-6 8 2 2L23 7"/></svg>')
    mark.hidden=Android.unreadCount?.()===0
    const error=node('p','notice-error')
    error.setAttribute('role','alert')
    error.hidden=true
    mark.onclick=()=>{
      if(!Android.markAllRead()){
        error.textContent='Не удалось отметить уведомления прочитанными. Попробуйте ещё раз.'
        error.hidden=false
        return
      }
      pages=1
      history()
    }
    actions.append(all,mark)
    section.replaceChildren(actions,filters,error,list,more)
    let cursor=0
    function append(){
      const batch=JSON.parse(Android.inboxPage(cursor,filter))
      more.hidden=!batch||batch.length<=25
      if(!batch){list.append(node('p','report-card','Не удалось открыть историю уведомлений'));return}
      if(!batch.length&&!cursor)list.append(node('p','report-card',filter==='read'?'Прочитанных уведомлений пока нет':filter==='unread'?'Нет непрочитанных уведомлений':'Здесь будут уведомления о новых заказах WB и Ozon. Они сохранятся, даже если смахнуть их на телефоне.'))
      for(const entry of batch.slice(0,25)){
        list.append(noticeCard(entry))
        cursor=entry.sequence
      }
    }
    for(let i=0;i<pages&&!more.hidden;i++)append()
    more.onclick=()=>{pages++;append()}
  }
  function detail(key){
    const source=key.split(':',1)[0],id=key.slice(source.length+1)
    const snapshot=db.orderSnapshots.find(s=>s.source===source)
    const rows=snapshot?.rows.filter(r=>String(r.orderId)===id)??[]
    // Android WebView maps a null String from the bridge to undefined.
    const raw=Android.savedOrder(key)
    const saved=raw?JSON.parse(raw):null
    const first=rows[0]??saved
    const all=node('button','queue-button','К списку заказов')
    all.onclick=()=>Android.orders()
    section.replaceChildren()
    if(!first){section.append(node('p','report-card','Заказ не найден в загруженных данных.'),all);return}
    const card=node('article','report-card order-view')
    const head=node('header','report-heading')
    head.append(node('b',source.startsWith('wb')?'wb':'oz',market(source)),node('b','',rows.length?orderTotal(rows):saved.total))
    card.append(head,node('h2','','№ '+id))
    const time=stamp(first.orderedAt)
    if(time)card.append(node('small','',(first.dateLabel||'Создано')+' · '+time))
    appendDestination(card,rows)
    if(!rows.length)card.append(node('p','','Сохранённые данные на момент уведомления'))
    const lines=rows.length?rows:saved.lines
    if(!rows.length&&saved.positions>lines.length)card.append(node('p','','Показано '+lines.length+' из '+saved.positions+' позиций. Обновите заказы для полного списка.'))
    const catalogue=new Map(db.products.map(p=>[p.sku,p]))
    for(const line of lines){
      const p=catalogue.get(line.sku),old=saved?.lines.find(r=>r.sku===line.sku)
      const item=product({...line,name:line.name&&line.name!==line.sku?line.name:p?.name||old?.name||line.name,
        imageUrl:line.imageUrl||old?.imageUrl||p?.imageUrl})
      const status=[...new Set([line.status,line.substatus].filter(Boolean))].join(' · ')
      const text=item.querySelector('.notice-copy')
      if(status)text.append(node('span','order-state',status))
      for(const [label,value] of [['Отгрузка',line.shipmentAt],['Событие',line.eventAt]]){
        const date=value&&!/^000[01]-/.test(value)&&stamp(value)
        if(date)text.append(node('small','order-event-cell',label+' · '+date))
      }
      if(line.rawStatus&&line.rawStatus!=='—'){
        const details=node('details','order-technical')
        details.append(node('summary','','Статус API'),node('small','order-api-status',line.rawStatus))
        text.append(details)
      }
      card.append(item)
    }
    if(rows.length&&snapshot.updatedAt)card.append(node('small','notice-footer','Данные на '+stamp(snapshot.updatedAt)))
    section.append(card,all)
    if(saved){
      const toggle=node('button','notice-toggle')
      const label=()=>{toggle.textContent=saved.read?'Отметить непрочитанным':'Отметить прочитанным'}
      toggle.onclick=()=>{
        if(Android.markNotice(key,!saved.read)){saved.read=!saved.read;label()}
        else toggle.textContent='Не удалось изменить статус'
      }
      label()
      section.append(toggle)
    }
  }
  sales.addEventListener('click',event=>{
    const button=event.target.closest('[data-open-order]')
    if(button)Android.openOrder(button.dataset.openOrder)
  })
  function update(){
    if(current==='inbox')history()
    else if(current.startsWith('order:'))detail(current.slice(6))
  }
  function show(next){
    const returning=current.startsWith('order:')&&next===origin
    if(next.startsWith('order:')&&!current.startsWith('order:')){
      origin=current
      scroll=window.scrollY
    }
    if(!returning&&next==='inbox')pages=1
    const changed=current!==next
    current=next
    sales.querySelector('.orders-analytics').hidden=next==='orders'
    section.hidden=next!=='inbox'&&!next.startsWith('order:')
    if(next.startsWith('order:'))Android.markNotice(next.slice(6),true)
    if(!section.hidden)update()
    if(changed)window.scrollTo(0,returning?scroll:0)
    return !section.hidden
  }
  return {show,update}
}
