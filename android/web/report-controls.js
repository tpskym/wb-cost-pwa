// Reuse the mounted controls so the reports keep their handlers and pending state.
function row(className,...nodes){
  const div=document.createElement('div')
  div.className=className
  div.append(...nodes)
  return div
}
function more(primary,actions){
  const toggle=document.createElement('button')
  toggle.type='button'
  toggle.className='report-more-toggle'
  toggle.textContent='Ещё'
  const list=row('report-commands',...actions)
  list.id='commands-'+primary.closest('[data-analytics-report-panel]').dataset.analyticsReportPanel
  toggle.setAttribute('aria-controls',list.id)
  function expand(open){
    list.hidden=!open
    toggle.setAttribute('aria-expanded',String(open))
  }
  expand(false)
  toggle.onclick=()=>expand(list.hidden)
  list.addEventListener('keydown',event=>{
    if(event.key==='Escape'){expand(false);toggle.focus()}
  })
  const bar=row('report-load')
  primary.before(bar,list)
  bar.append(primary,toggle)
}
export function organizeReport(panel){
  if(!panel||panel.classList.contains('compact-report'))return
  const report=panel.dataset.analyticsReportPanel
  if(!['promotion','accruals','clusters','funnel'].includes(report))return
  const find=s=>panel.querySelector(s)
  const form=find('.analytics-controls')
  if(!form)return
  panel.classList.add('compact-report')
  const heading=find('.analytics-heading'),access=heading.querySelector('button')
  // Compose already displays the report name.
  heading.hidden=true
  access.setAttribute('aria-label',access.textContent)
  access.title=access.textContent
  access.className='report-access'
  access.innerHTML='<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="7" cy="12" r="4"/><path d="M11 12h10m-1 0v4m-4-4v3"/></svg>'
  const labels={
    'analytics-market':{all:'Все'},
    'analytics-mode':{days:'Дни',weeks:'Недели',months:'Месяцы'},
    'promotion-tab':{queries:'Запросы',daily:'Оплата за клик'},
    'promotion-view':{summary:'Итоги',campaigns:'Кампании',products:'Товары'}
  }
  for(const [key,items] of Object.entries(labels)){
    for(const [value,title] of Object.entries(items)){
      const button=find('[data-'+key+'="'+value+'"]')
      if(button){button.title=button.textContent;button.textContent=title}
    }
  }
  const tabs=find('.analytics-market-view,[data-promotion-tab],.funnel-tabs')
  if(tabs){
    const group=tabs.closest('.analytics-view,.funnel-tabs')
    form.closest('.ozon-analytics').prepend(row('report-switch',group,access))
  }else{
    const scheme=form.elements.scheme.closest('label')
    const line=row('report-switch')
    scheme.before(line)
    line.append(scheme,access)
  }
  const dates=row('report-dates')
  const from=form.elements.from.closest('label'),to=form.elements.to.closest('label')
  from.before(dates)
  dates.append(from,to)
  if(report==='accruals'){
    more(find('#analytics-refresh'),[find('[data-queue-history=money]')])
  }
  if(report==='promotion'){
    const load=find('[data-load-performance]')
    load.before(find('.promotion-campaign-control'))
    more(load,[find('[data-promotion-month]'),find('[data-refresh-performance-last]'),
      find('[data-queue-history=ads]'),find('[data-toggle-archived]')])
  }
  if(report==='clusters'){
    const orders=find('#ozon-clusters-refresh'),stocks=find('[data-clusters-stocks]')
    if(orders.textContent==='Загрузить заказы'){
      const label=document.createElement('span')
      label.textContent='Обновить'
      const actions=orders.parentElement
      actions.prepend(label)
      actions.setAttribute('role','group')
      actions.setAttribute('aria-label','Обновить')
      orders.textContent='Заказы'
      stocks.textContent='Остатки FBO'
    }
  }
}
