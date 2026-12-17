import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountMarketplacePrices,normalizePrice} from '../marketplace-prices.js';
import {autoAddField,autoAddStatus,blockOzonAutoActions} from '../ozon-auto-actions.js';

const item=(sku,enabled=true)=>({offer_id:sku,product_id:sku.charCodeAt(0),
 price:{price:300,old_price:350,min_price:297,currency_code:'RUB',auto_action_enabled:true,
 auto_add_to_ozon_actions_list_enabled:enabled}});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function mount(){
 const dom=new JSDOM('<section></section>',{url:'https://example.com'});
 const {document,HTMLDialogElement}=dom.window;
 HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 HTMLDialogElement.prototype.close=function(){this.open=false;};
 const root=document.querySelector('section'),q=s=>document.querySelector(s);
 const items=[item('A'),item('B',false),item('C')],writes=[],reads=[];
 const rows=items.slice(0,2).map(i=>normalizePrice('ozon',structuredClone(i)));
 const database={products:[],priceSnapshots:[{market:'ozon',updatedAt:new Date().toISOString(),rows}]};
 const dispose=mountMarketplacePrices({root,database,getCredentials:()=>({}),save:()=>true,
  request:async(market,op,body)=>{
   assert.equal(market,'ozon');
   if(op==='prices'){
    reads.push(body);
    if(body.filter.offer_id)return {items:structuredClone(items.filter(i=>body.filter.offer_id.includes(i.offer_id)))};
    return body.cursor?{items:[items[2]]}:{items:items.slice(0,2),cursor:'next'};
   }
   assert.equal(op,'setPrice');
   writes.push(body);
   for(const {offer_id} of body.prices)items.find(i=>i.offer_id===offer_id).price[autoAddField]=false;
   return {result:body.prices.map(({offer_id})=>({offer_id,updated:true}))};
  }
 });
 const single=()=>q('#prices-rows').onclick({target:q('[data-ozon-block]')});
 const all=()=>q('#ozon-block-all').onclick({currentTarget:q('#ozon-block-all')});
 const modal=()=>new Promise(resolve=>{
  const observer=new dom.window.MutationObserver(()=>{
   if(q('.app-confirm')){observer.disconnect();resolve();}
  });
  observer.observe(document.body,{childList:true});
 });
 return {dispose,rows,q,writes,reads,single,all,items,modal};
}
test('single Ozon block needs confirmation, uses current seller price, verifies and preserves draft',async()=>{
 const {q,writes,rows,single,reads}=mount();
 const draft=q('[data-price-field=price]');
 draft.value='999';
 q('#prices-rows').oninput({target:draft});
 const cancel=single();
 await tick();
 assert.match(q('.app-confirm p').textContent,/Артикул A/);
 q('.confirm-actions button').click();
 await cancel;
 assert.equal(writes.length,0);
 const accept=single();
 await tick();
 assert.equal(writes.length,0);
 q('.confirm-accept').click();
 await accept;
 assert.deepEqual(writes,[{prices:[{offer_id:'A',currency_code:'RUB',price:'300.00',auto_add_to_ozon_actions_list_enabled:'DISABLED'}]}]);
 assert.ok(reads.every(read=>read.filter.offer_id.join()==='A'));
 assert.equal(autoAddStatus(rows[0]),false);
 assert.equal(rows[0].raw.auto_action_enabled,true);
 assert.equal(q('[data-price-field=price]').value,'999');
 assert.match(q('[data-allowed]').textContent,/Заблокированы/);
 assert.equal(q('[data-ozon-block]').disabled,false);
});
test('all pages including filtered and uncached offers, already blocked skipped, no writes on cancel',async()=>{
 const {q,all,writes,reads,modal}=mount();
 q('#prices-query').value='A';
 q('#prices-query').oninput();
 const cancel=all();
 await modal();
 assert.match(q('.app-confirm p').textContent,/Всего товаров — 3.*уже заблокировано — 1/i);
 q('.confirm-actions button').click();
 await cancel;
 assert.equal(writes.length,0);
 const accept=all();
 await modal();
 q('.confirm-accept').click();
 await accept;
 assert.equal(reads[0].filter.visibility,'ALL');
 assert.ok(reads.some(read=>read.cursor==='next'));
 assert.deepEqual(writes[0].prices.map(p=>p.offer_id),['A','C']);
 assert.match(q('#ozon-auto-actions [role=status]').textContent,/3 из 3/);
 assert.equal(q('#prices-query').value,'A');
 await all();
 assert.equal(writes.length,1);
 assert.equal(q('.app-confirm'),null);
 q('[data-prices-market=wb]').click();
 assert.equal(q('#ozon-auto-actions').hidden,true);
 assert.equal(q('[data-ozon-block]'),null);
});
test('no write after leaving the page or if the confirmed price changed',async()=>{
 for(const leave of [true,false]){
  const {dispose,single,writes,q,items}=mount();
  const run=single();
  await tick();
  if(leave)dispose();
  else items[0].price.price=310;
  q('.confirm-accept').click();
  await run;
  assert.equal(writes.length,0);
  if(!leave)assert.match(q('.price-cell .ozon-block-result').textContent,/Цена изменилась/);
 }
});
test('partial result, missing flags and lost responses never cause a second write or false success',async()=>{
 const rows=[item('A'),item('B'),item('C',null)].map(i=>normalizePrice('ozon',i));
 let writes=0;
 const result=await blockOzonAutoActions({read:async()=>structuredClone(rows),confirm:async()=>true,alive:()=>true,
  progress(){},observed(){},wait:async()=>{},request:async()=>{
   writes++;
   rows[0].raw[autoAddField]=false;
   throw Error('Нет ответа');
  }});
 assert.equal(writes,1);
 assert.match(result,/1 из 3/);
 assert.match(result,/B — Нет ответа/);
 assert.match(result,/C — Нет ответа/);
});
