// Adapt already formatted cells so missing days, rates and comparison deltas
// have precisely the same meaning as in the original marketplace report.
function node(tag,cls,text){
  const n=document.createElement(tag)
  if(cls)n.className=cls
  if(text!=null)n.textContent=text
  return n
}
const clean=n=>n?.textContent.trim().replace(/\s+/g,' ')||''
const dateKey=label=>label.split('.').reverse().join('-')
function value(cell){
  if(!cell)return '—'
  return [...cell.childNodes].map(n=>n.textContent.trim()).filter(Boolean).join(' · ')||'—'
}
function openDetail(button,title,subtitle,items){
  const top=window.scrollY
  const dialog=node('dialog','campaign-detail funnel-detail')
  dialog.setAttribute('aria-labelledby','funnel-detail-name')
  const bar=node('header','metric-toolbar'),back=node('button','','← Назад')
  back.type='button'
  back.dataset.funnelBack=''
  back.onclick=()=>dialog.close()
  const heading=node('h2','',title)
  heading.id='funnel-detail-name'
  bar.append(back,heading)
  const list=node('div','metric-days'),section=node('section','metric-date')
  if(subtitle)list.append(node('p','funnel-scope',subtitle))
  for(const [label,amount] of items){
    const row=node('div','report-value')
    row.append(node('span','',label),node('b','',amount))
    section.append(row)
  }
  list.append(section)
  dialog.append(bar,list)
  document.body.append(dialog)
  document.documentElement.classList.add('metric-open')
  dialog.onclose=()=>{
    dialog.remove()
    document.documentElement.classList.remove('metric-open')
    if(!button.isConnected||button.closest('[hidden]'))return
    button.focus({preventScroll:true})
    window.scrollTo({top,left:0,behavior:'instant'})
  }
  dialog.showModal()
  back.focus({preventScroll:true})
}
export function funnelCards(table){
  const daily=table.classList.contains('daily-funnel-table')
  if(!daily&&!table.classList.contains('wb-funnel-table'))return
  const wrap=table.closest('.analytics-cluster-results')
  if(!wrap||wrap.hidden||!table.tHead?.rows.length)return
  const labels=[...table.tHead.rows[0].cells].slice(1).map(clean)
  const source=wrap.closest('[data-funnel-results]')
  const scope=clean(source?.querySelector('.analytics-coverage'))
  const container=node('div','funnel-list')
  const groups=[]
  const select=(title,preview,items,subtitle=scope)=>{
    const button=node('button','funnel-open')
    button.type='button'
    button.dataset.funnelOpen=''
    button.setAttribute('aria-haspopup','dialog')
    button.append(node('span','',title))
    if(preview)button.append(node('small','',preview))
    button.onclick=()=>{
      if(source?.closest('[data-funnel-market-report],#funnel-market-report')?.querySelector('[data-funnel-stop]:not([hidden])'))return
      openDetail(button,title,subtitle,items())
    }
    return button
  }
  function group(title){
    const panel=node('details','funnel-group')
    panel.append(node('summary','',title))
    container.append(panel)
    groups.push(panel)
    return panel
  }
  const commands=node('div','funnel-fold')
  for(const expand of [false,true]){
    const b=node('button','',expand?'Развернуть все':'Свернуть все')
    b.type='button'
    b.dataset[expand?'funnelExpand':'funnelCollapse']=''
    b.onclick=()=>{for(const panel of groups)panel.open=expand}
    commands.append(b)
  }
  container.append(commands)
  const index=labels.findIndex(l=>l.startsWith('Заказали'))
  const values=row=>labels.map((label,i)=>[label,value(row.cells[i+1])])
  function dayButton(row){
    const preview=index<0?'':('Заказали · '+value(row.cells[index+1]))
    return select(clean(row.cells[0]),preview,()=>values(row))
  }
  if(daily){
    const rows=[...table.tBodies].flatMap(b=>[...b.rows])
      .sort((a,b)=>dateKey(clean(b.cells[0])).localeCompare(dateKey(clean(a.cells[0]))))
    const total=table.tFoot?.rows[0]
    if(total)container.append(dayButton(total))
    const metrics=group('Показатели по дням')
    labels.forEach((label,i)=>metrics.append(select(label,total?value(total.cells[i+1]):'',()=>
      (total?[total,...rows]:rows).map(row=>[clean(row.cells[0]),value(row.cells[i+1])]))))
    for(let i=0;i<rows.length;i+=7){
      const part=rows.slice(i,i+7)
      const title=[...new Set([clean(part.at(-1).cells[0]),clean(part[0].cells[0])])].join(' – ')
      const panel=group(title)
      for(const row of part)panel.append(dayButton(row))
    }
  }else{
    let singles
    for(const body of table.tBodies){
      const label=clean(body.querySelector('[scope=rowgroup]'))
      const rows=[...body.rows].filter(r=>r.querySelector('th[scope=row]'))
      if(!rows.length)continue
      const panel=label?group(label+' · '+rows.length):(singles??=group('Отдельные товары'))
      for(const row of rows){
        const header=row.cells[0]
        const sku=clean(header.querySelector('.wb-funnel-sku small'))
        const name=clean(header.querySelector('strong'))||clean(header)
        const id=clean(header.querySelector('.table-product-copy > small:last-child'))
        const line=node('div','funnel-product-row')
        const photo=header.querySelector('.table-product-image')
        if(photo)line.append(photo)
        const button=select(sku||name,sku?name:id,()=>values(row),[sku?name:'',id,scope].filter(Boolean).join(' · '))
        line.append(button)
        const copy=header.querySelector('.wb-funnel-sku [data-copy-sku]')
        if(copy)line.append(copy)
        panel.append(line)
      }
    }
  }
  if(!groups.length)return
  wrap.hidden=true
  wrap.after(container)
}
