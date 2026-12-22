// The reports pass either a catalogue id or a seller SKU. Return it unchanged.
export function openFunnelProductPicker({button,products,selectedId,allLabel,onSelect}){
  const doc=button.ownerDocument
  const dialog=doc.createElement('dialog')
  dialog.className='product-sheet'
  dialog.setAttribute('aria-label','Выберите товар')
  dialog.innerHTML=`
    <header>
      <h2 tabindex="-1" autofocus>Выберите товар</h2>
      <button type="button" aria-label="Поиск" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg>
      </button>
      <button type="button" aria-label="Закрыть">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </header>
    <input type="search" aria-label="Поиск по каталогу" placeholder="Поиск по каталогу" autocomplete="off" hidden>
    <div class="product-list"></div>
    <p role="status" hidden>Товары не найдены</p>`
  const [toggle,close]=dialog.querySelectorAll('header button')
  const search=dialog.querySelector('input'),list=dialog.querySelector('.product-list')
  const empty=dialog.querySelector('p')
  const entries=[]
  function option(id,label,detail,photo,terms){
    const row=doc.createElement('button')
    row.type='button'
    row.className='product-option'
    const selected=id===selectedId
    if(selected)row.setAttribute('aria-current','true')
    const tile=doc.createElement('span')
    tile.className='product-tile'
    tile.setAttribute('aria-hidden','true')
    tile.textContent=id?label.slice(0,1).toUpperCase():'▦'
    if(photo?.startsWith('https://')){
      const img=doc.createElement('img')
      img.loading='lazy'
      img.alt=''
      img.onerror=()=>img.remove()
      img.src=photo
      tile.append(img)
    }
    const copy=doc.createElement('span')
    const name=doc.createElement('strong')
    name.textContent=label
    copy.append(name)
    if(detail){
      const sub=doc.createElement('small')
      sub.textContent=detail
      copy.append(sub)
    }
    row.append(tile,copy)
    row.onclick=()=>{dialog.close();onSelect(id)}
    list.append(row)
    entries.push({row,terms:terms.toLocaleLowerCase('ru-RU')})
  }
  if(allLabel)option('',allLabel,'',null,'')
  const sorted=[...products].sort((a,b)=>(a.name||a.sku).localeCompare(b.name||b.sku,'ru',{numeric:true})||a.sku.localeCompare(b.sku,'ru'))
  for(const p of sorted){
    const label=p.name||p.sku
    option(p.id,label,[p.variantNote,p.sku!==label?p.sku:''].filter(Boolean).join(' · '),
      p.imageUrl||p.product?.imageUrl||p.marketplaceImageUrl||p.product?.marketplaceImageUrl,
      [label,p.sku,p.variantNote,p.productGroup].join(' '))
  }
  search.oninput=()=>{
    const terms=search.value.toLocaleLowerCase('ru-RU').split(/\s+/).filter(Boolean)
    for(const entry of entries)entry.row.hidden=!terms.every(t=>entry.terms.includes(t))
    empty.hidden=entries.some(e=>!e.row.hidden)
    list.scrollTop=0
  }
  toggle.onclick=()=>{
    search.hidden=!search.hidden
    toggle.setAttribute('aria-expanded',String(!search.hidden))
    if(search.hidden){search.value='';search.oninput()}
    else search.focus()
  }
  close.onclick=()=>dialog.close()
  dialog.addEventListener('close',()=>{
    dialog.remove()
    if(button.isConnected&&!button.disabled)button.focus({preventScroll:true})
  },{once:true})
  doc.body.append(dialog)
  dialog.showModal()
  list.querySelector('[aria-current]')?.scrollIntoView?.({block:'nearest'})
  return dialog
}
