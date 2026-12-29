import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {bonusRows,showBonuses} from '../ozon-bonuses.js';
const header=['Дата списания','ID кампании','Название кампании','Тип продвижения','Бонусы, ₽','Бонусы на товар, ₽'];
const day='2025-01-01';
const data=[[],header,[day,'10','<img>','CPC','1,05','2.3'],[day,'10','test','CPC','','0.01']];
test('promo amounts in kopecks, per campaign, same day replacement',()=>{
 const rows=bonusRows(data);
 assert.equal(rows[day][10].amount,336);
 assert.deepEqual({...rows,...bonusRows(data)},rows);
 const corrected=bonusRows([[],header,[day,'10','abc','CPC','0','0']]);
 assert.deepEqual({...rows,...corrected}[day],{});
 for(const bad of ['-1','1.001','NaN'])assert.throws(()=>bonusRows([[],header,[day,'1','test','CPC',bad]]));
 assert.throws(()=>bonusRows([[],['bonus'],data[2]]));
});
test('promo display is scoped to account and selected days, escapes campaign, leaves profit intact',()=>{
 const dom=new JSDOM('<main><b>100</b><div class="profit-scroll"></div></main>',{url:'https://example.test'});
 globalThis.document=dom.window.document;
 globalThis.localStorage=dom.window.localStorage;
 localStorage.setItem('ozon-promo-bonuses-v1:1',JSON.stringify(bonusRows(data)));
 const root=document.querySelector('main');
 for(const [client,dates,found] of [['1',[day],true],['2',[day],false],['1',[],false]]){
  root.querySelector('details')?.remove();
  showBonuses(root,dates,()=>({ozonClient:client}));
  assert.equal(root.querySelector('summary').textContent.includes('3,36'),found);
  assert.equal(root.querySelector('img'),null);
  assert.equal(root.querySelector('b').textContent,'100');
 }
 dom.window.close();
});
