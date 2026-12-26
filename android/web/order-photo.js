// Use the same image as the card, without a second marketplace lookup.
export function installOrderPhoto(){
  const dialog=document.createElement('dialog')
  dialog.className='order-photo'
  dialog.setAttribute('aria-label','Фото товара')
  dialog.innerHTML='<div class="photo-stage"><img alt="Фото товара"></div><footer><button aria-label="Уменьшить">−</button><button aria-label="Вписать фото">100%</button><button aria-label="Увеличить">+</button><button autofocus>Закрыть</button></footer>'
  document.body.append(dialog)
  const stage=dialog.firstChild,img=stage.firstChild
  const [minus,reset,plus,close]=dialog.querySelectorAll('button')
  const fingers=new Map()
  let scale,x,y,start,lastTap,moved,ratio
  function draw(){
    const clamp=(n,max)=>Math.min(max,Math.max(-max,n))
    x=clamp(x,Math.max(0,(img.offsetWidth*scale-stage.clientWidth)/2))
    y=clamp(y,Math.max(0,(img.offsetHeight*scale-stage.clientHeight)/2))
    img.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')'
    reset.textContent=Math.round(scale*100)+'%'
    minus.disabled=scale<=1
    plus.disabled=scale>=5
  }
  function size(){
    img.style.width=Math.min(stage.clientWidth,stage.clientHeight*ratio)+'px'
    draw()
  }
  function fit(){scale=1;x=y=0;draw()}
  function zoom(value,at={x:0,y:0},from=at){
    const next=Math.max(1,Math.min(5,value))
    x=at.x+(x-from.x)*next/scale
    y=at.y+(y-from.y)*next/scale
    scale=next
    draw()
  }
  plus.onclick=()=>zoom(scale+.5)
  minus.onclick=()=>zoom(scale-.5)
  reset.onclick=fit
  close.onclick=()=>dialog.close()
  dialog.onclose=()=>{if(!dialog.open){Android.photoVisible?.(false);img.removeAttribute('src');fingers.clear();lastTap=null}}
  window.addEventListener("resize",()=>{if(dialog.open)size()})
  function point(){
    const [a,b=a]=fingers.values(),rect=stage.getBoundingClientRect()
    return {x:(a.clientX+b.clientX)/2-rect.left-rect.width/2,
      y:(a.clientY+b.clientY)/2-rect.top-rect.height/2,
      distance:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))}
  }
  stage.onpointerdown=e=>{
    if(fingers.size>=2)return
    stage.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId,e)
    start=point()
    moved=fingers.size>1
  }
  stage.onpointermove=e=>{
    if(!fingers.has(e.pointerId))return
    const before=point()
    fingers.set(e.pointerId,e)
    const after=point()
    moved ||= Math.hypot(after.x-start.x,after.y-start.y)>8
    zoom(scale*after.distance/before.distance,after,before)
  }
  stage.onpointerup=e=>{
    if(!fingers.delete(e.pointerId))return
    if(moved){lastTap=null;return}
    if(lastTap&&e.timeStamp-lastTap.time<320&&Math.hypot(start.x-lastTap.x,start.y-lastTap.y)<40){
      zoom(scale>1?1:2.5,start);lastTap=null
    }else lastTap={...start,time:e.timeStamp}
  }
  stage.onpointercancel=e=>{fingers.delete(e.pointerId);moved=true;lastTap=null}
  const selector=':is(.day-card,#orders-table,.today-item) img'
  document.addEventListener('load',e=>{
    if(!e.target.matches?.(selector))return
    const photo=e.target
    photo.tabIndex=0
    photo.setAttribute('role','button')
    photo.setAttribute('aria-label','Увеличить фото товара')
  },true)
  function open(e){
    const photo=e.target
    if(!photo.matches?.(selector)||photo.hidden||!photo.naturalWidth)return
    e.preventDefault()
    e.stopPropagation()
    img.src=photo.currentSrc||photo.src
    ratio=photo.naturalWidth/photo.naturalHeight
    dialog.showModal()
    Android.photoVisible?.(true)
    fit()
    size()
  }
  document.addEventListener('click',open,true)
  document.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')open(e)},true)
}
