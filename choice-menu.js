// Keep the form control as the source of truth, including dynamically rendered forms.
export function installChoiceMenus(doc=document){
 const win=doc.defaultView;
 let active=null,sequence=0;
 const field=node=>node?.closest?.('select,input[data-suggestions]');
 const dropdown=el=>el?.tagName==='SELECT'&&!el.multiple&&el.size<=1;
 const enabled=el=>el&&!el.matches(':disabled')&&!el.readOnly;
 function close(restore=false){
  if(!active)return;
  const {control,box,observer,previous}=active;
  active=null;
  observer.disconnect();
  box.remove();
  for(const [key,value] of previous)value===null?control.removeAttribute(key):control.setAttribute(key,value);
  if(restore&&control.isConnected)control.focus({preventScroll:true});
 }
 function open(control,initial=''){
  close();
  const select=dropdown(control);
  const source=select?control:doc.getElementById(control.dataset.suggestions);
  if(!source||!enabled(control))return;
  const box=doc.createElement('div'),list=doc.createElement('div');
  box.className='choice-popup';
  list.className='choice-options';
  list.id='workshop-choices-'+(++sequence);
  list.setAttribute('role','listbox');
  list.setAttribute('aria-label',control.getAttribute('aria-label')||control.labels?.[0]?.firstChild?.textContent?.trim()||'Варианты');
  const searchable=select&&(source.options.length>=10||!!source.querySelector('optgroup'));
  let search;
  if(searchable){
   search=doc.createElement('input');
   search.type='text';search.autocomplete='off';search.placeholder='Поиск по списку';
   search.setAttribute('aria-label',search.placeholder);
   search.setAttribute('role','combobox');
   box.append(search);
  }
  box.append(list);
  const host=control.closest('dialog[open]')||doc.body;
  if(box.showPopover)box.setAttribute('popover','manual');
  host.append(box);
  if(box.showPopover)box.showPopover();
  const previous=['aria-expanded','aria-controls','aria-activedescendant'].map(key=>[key,control.getAttribute(key)]);
  const observer=new win.MutationObserver(records=>{
   if(!control.isConnected||!enabled(control)||!box.isConnected||control.closest('[hidden]')||select&&!dropdown(control))return close();
   if(records.some(r=>source.contains(r.target)))draw();
  });
  const session=active={box,control,observer,previous};
  observer.observe(doc.body,{childList:true,subtree:true});
  observer.observe(control,{attributes:true,attributeFilter:['disabled','hidden','multiple','size']});
  observer.observe(source,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled','hidden','label','selected','value','size','multiple']});
  const owner=search||control;
  for(const node of new Set([owner,control])){
   node.setAttribute('aria-expanded','true');
   node.setAttribute('aria-controls',list.id);
  }
  let rows=[],index=-1,typed='',lastKey=Date.now();
  function highlight(i,scroll=true){
   rows[index]?.node.classList.remove('is-current');
   index=i;
   const node=rows[i]?.node;
   if(!node){owner.removeAttribute('aria-activedescendant');return;}
   node.classList.add('is-current');
   owner.setAttribute('aria-activedescendant',node.id);
   if(scroll){
    const item=node.getBoundingClientRect(),area=list.getBoundingClientRect();
    if(item.top<area.top)list.scrollTop+=item.top-area.top;
    else if(item.bottom>area.bottom)list.scrollTop+=item.bottom-area.bottom;
   }
  }
  function position(){
   const rect=control.getBoundingClientRect(),view=win.visualViewport;
   const scale=box.currentCSSZoom||parseFloat(doc.documentElement.style.zoom)||1;
   const w=view?.width||win.innerWidth,h=view?.height||win.innerHeight;
   const x=view?.offsetLeft||0,y=view?.offsetTop||0;
   const below=y+h-rect.bottom-14,above=rect.top-y-14;
   box.style.maxWidth=Math.max(0,(w-16)/scale)+'px';
   box.style.minWidth=Math.min(Math.max(240,rect.width/scale),(w-16)/scale)+'px';
   const up=below<Math.min(340,box.scrollHeight)*scale&&above>below;
   box.style.maxHeight=Math.min(440,Math.max(96,(up?above:below)/scale))+'px';
   box.style.left=Math.max(x+8,Math.min(rect.left,x+w-box.offsetWidth*scale-8))/scale+'px';
   box.style.top=Math.max(y+8,Math.min(up?rect.top-6-box.offsetHeight*scale:rect.bottom+6,y+h-box.offsetHeight*scale-8))/scale+'px';
  }
  function choose(row){
   if(!row||!enabled(control)||!source.contains(row.option)||row.option.matches(':disabled'))return;
   const option=row.option,changed=select?control.selectedIndex!==option.index:control.value!==option.value;
   close(true);
   if(!changed)return;
   if(select)control.selectedIndex=option.index;
   else control.value=option.value;
   for(const name of ['input','change'])control.dispatchEvent(new win.Event(name,{bubbles:true}));
  }
  function draw(){
   const query=(select?search?.value||'':control.value).trim().toLowerCase();
   const fragment=doc.createDocumentFragment();
   let group=null;
   rows=[];index=-1;
   for(const option of source.options){
    const label=select?option.label:option.value;
    if(option.hidden||option.style.display==='none'||option.closest('optgroup[hidden]'))continue;
    if(query&&!label.toLowerCase().includes(query)&&!option.closest('optgroup')?.label.toLowerCase().includes(query))continue;
    const parent=option.parentElement;
    if(parent.tagName==='OPTGROUP'&&parent!==group){
     group=parent;
     const heading=doc.createElement('div');
     heading.className='choice-caption';heading.textContent=group.label;fragment.append(heading);
    }
    const node=doc.createElement('div');
    node.className='choice-option';node.textContent=label||'—';
    node.id=list.id+'-'+fragment.childElementCount;
    node.setAttribute('role','option');
    node.setAttribute('aria-selected',String(select?option.selected:control.value===option.value));
    if(option.disabled||parent.disabled&&parent.tagName==='OPTGROUP')node.setAttribute('aria-disabled','true');
    else{
     const i=rows.length,row={node,option,label};
     rows.push(row);
     node.onpointermove=e=>{if(e.pointerType==='mouse'&&index!==i)highlight(i,false);};
     node.onclick=()=>choose(row);
    }
    fragment.append(node);
   }
   if(!fragment.childElementCount){
    if(!select)return close();
    const empty=doc.createElement('div');
    empty.className='choice-caption';empty.textContent='Ничего не найдено';fragment.append(empty);
   }
   list.replaceChildren(fragment);
   list.scrollTop=0;
   position();
   const selected=rows.findIndex(r=>r.node.getAttribute('aria-selected')==='true');
   highlight(select?Math.max(0,selected):selected);
  }
  session.redraw=draw;
  session.position=position;
  session.key=e=>{
   const k=e.key;
   if(e.isComposing)return;
   if(k==='Tab'){close(search!=null);return;}
   if(k==='Escape')close(true);
   else if(k==='Enter'||(k===' '&&select&&!search)){
    if(index<0&&!select){close();return;}
    choose(rows[index]);
   }else if(k==='ArrowDown'||k==='ArrowUp'){
    if(rows.length)highlight(index<0?(k==='ArrowDown'?0:rows.length-1):(index+(k==='ArrowDown'?1:-1)+rows.length)%rows.length);
   }else if(select&&(k==='PageUp'||k==='PageDown')){
    const count=Math.max(1,Math.floor(list.clientHeight/44));
    highlight(Math.min(rows.length-1,Math.max(0,index+(k==='PageUp'?-count:count))));
   }else if(select&&(k==='Home'||k==='End')&&(!search||e.target!==search))highlight(k==='Home'?0:rows.length-1);
   else if(select&&search&&e.target===control&&k.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    search.focus({preventScroll:true});search.value+=k;draw();
   }else if(select&&!search&&k.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    typed=(Date.now()-lastKey>800?'':typed)+k.toLowerCase();lastKey=Date.now();
    const i=rows.findIndex(row=>row.label.toLowerCase().startsWith(typed));
    if(i>=0)highlight(i);
   }else return;
   e.preventDefault();e.stopPropagation();
  };
  list.onmousedown=e=>e.preventDefault();
  box.onclick=e=>e.stopPropagation();
  if(search){search.value=initial;search.oninput=draw;}
  draw();
  if(search&&!win.matchMedia?.('(pointer: coarse)').matches)search.focus({preventScroll:true});
 }
 const inside=node=>active&&(node===active.control||active.box.contains(node));
 doc.addEventListener('pointerdown',e=>{
  if(!inside(e.target))close();
  const el=field(e.target);
  if(e.button===0&&dropdown(el)&&enabled(el)){
   e.preventDefault();
   el.focus({preventScroll:true});
  }
 },true);
 doc.addEventListener('mousedown',e=>{
  if(dropdown(field(e.target))&&e.button===0)e.preventDefault();
 },true);
 doc.addEventListener('click',e=>{
  const el=field(e.target);
  if(!inside(e.target))close();
  if(!enabled(el))return;
  if(dropdown(el)){
   e.preventDefault();
   if(active?.control===el)close(true);
   else{el.focus({preventScroll:true});open(el);}
  }else if(el.dataset.suggestions&&active?.control!==el)open(el);
 },true);
 doc.addEventListener('input',e=>{
  const el=e.target;
  if(!el.matches?.('input[data-suggestions]')||!e.isTrusted)return;
  if(active?.control===el)active.redraw();else open(el);
 },true);
 doc.addEventListener('keydown',e=>{
  if(inside(e.target))return active.key(e);
  const el=field(e.target);
  if(!enabled(el)||e.ctrlKey||e.metaKey)return;
  const select=dropdown(el);
  const printable=select&&e.key.length===1&&e.key!==' '&&!e.altKey;
  if(!(select&&['Enter',' ','F4','Home','End','PageDown','PageUp'].includes(e.key))&&!printable&&
   !((select||el.dataset.suggestions)&&['ArrowDown','ArrowUp'].includes(e.key)))return;
  e.preventDefault();e.stopPropagation();
  open(el,printable?e.key.toLowerCase():'');
  if(active&&(!select||(!active.box.querySelector('input')&&printable)||['Home','End','PageUp','PageDown'].includes(e.key)))active.key(e);
 },true);
 doc.addEventListener('focusin',e=>{if(!inside(e.target))close();},true);
 doc.addEventListener('scroll',e=>{if(active&&!active.box.contains(e.target))active.position();},true);
 doc.addEventListener('close',e=>{if(active&&e.target.contains(active.control))close();},true);
 win.addEventListener('blur',()=>close());
 win.addEventListener('resize',()=>active?.position());
 win.visualViewport?.addEventListener('resize',()=>active?.position());
}
