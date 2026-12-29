import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import readXlsxFile from 'read-excel-file/node';
import {mountOzonPromotion} from '../ozon-promotion-ui.js';
import {renderPromotionExport,promotionSheets} from '../promotion-export.js';
import {excelWorkbook} from '../excel-export.js';

function setup(ids=[]){
 const {window}=new JSDOM('<main/>',{url:'https://example.test/'});
 const root=window.document.querySelector('main');
 window.localStorage.setItem('workshop-ozon-performance-v1',JSON.stringify({id:'demo',secret:''}));
 const row={campaignId:'123',skus:['333','444'],views:10,clicks:2,cart:0,sales:80,modelSales:20,attributedSales:100,expense:12,orders:1,modelOrders:1,totalSales:null};
 const saved={products:[{id:'p',notes:[],rows:[],performance:{client:'demo',campaigns:[{id:'123',title:'=Example'}],rows:[
  {...row,day:'2026-03-01'}, {...row,day:'2026-03-02',orders:0,sales:0,modelSales:0,attributedSales:0},
  {...row,day:'2026-03-01',campaignId:'456',expense:10},
  {...row,day:'2026-04-04'}]}},
  {id:'x',notes:[],rows:[],performance:{client:'other',campaigns:[],rows:[{...row,day:'2026-02-01'}]}}]};
 let data;
 const dispose=mountOzonPromotion({root,state:{tab:'daily',dailyCampaignFilter:{client:'demo',ids},filters:{from:'2026-03-01'}},
  now:()=>new Date('2026-04-08T12:00:00Z'),getProducts:()=>[{id:'p',sku:'0001',name:'Образец'}],
  getSelectedProductId:()=>'',getCredentials:()=>({}),getPromotion:()=>saved,
  renderPromotionExport:(node,context)=>{data=context;renderPromotionExport(node,context);}});
 const to=root.querySelector('[name=to]');
 to.value='2026-03-31';to.dispatchEvent(new window.Event('input',{bubbles:true}));
 return {root,data,dispose};
}
test('one button uses actual report dates and selected campaign with no extra picker',()=>{
 const {root,data,dispose}=setup(['456']);
 try{
  assert.equal(root.querySelector('[data-promotion-excel]').disabled,false);
  assert.equal(root.querySelector('[data-excel-range]'),null);
  assert.equal(data.from,'2026-03-01');
  assert.equal(data.to,'2026-03-31');
  const [daily,campaigns,details]=promotionSheets(data);
  assert.equal(daily.rows.length,31);
  assert.equal(campaigns.rows.length,1);assert.equal(campaigns.rows[0][0],'456');
  assert.equal(details.rows.length,1);
  assert.equal(daily.rows[0][daily.columns.findIndex(c=>c.label==='Расход с НДС, ₽')],10);
 }finally{dispose();}
});
test('read back all report levels, no duplicate grouped SKUs, numeric ratios and real gaps',async()=>{
 const {data,dispose}=setup();
 try{
  const input=data;
  const sheets=promotionSheets(input);
  const bytes=Buffer.from(await (await excelWorkbook(sheets)).arrayBuffer());
  const read=sheet=>readXlsxFile(bytes,{sheet});
  const [header,first,,gap]=await read('Дни');
  assert.equal(first[header.indexOf('Клики')],4);
  assert.equal(first[header.indexOf('Добавили в корзину')],0);
  assert.equal(gap[1],'Нет данных');
  assert.equal(gap[header.indexOf('Клики')],null);
  const [cols,campaign]=await read('Кампании');
  assert.equal(campaign[0],'123');assert.equal(campaign[1],'=Example');
  assert.equal(campaign[cols.indexOf('ДРР, %')],0.24);
  assert.equal(campaign[cols.indexOf('CTR, %')],0.2);
  assert.equal(campaign[cols.indexOf('Общий ДРР, %')],null);
  const products=await read('Товары по дням');
  assert.equal(products.length,4);assert.deepEqual(products[1].slice(4,6),['0001','333, 444']);
  assert.equal((await read('Кампании по дням')).length,4);
  assert.ok((await read('Об отчёте')).length>2);
  const chosen=promotionSheets({...input,selection:new Set(['456'])});
  assert.equal(chosen[1].rows.length,1);assert.equal(chosen[3].rows.length,1);
  assert.throws(()=>promotionSheets({...input,from:'2026-03-20'}),/нет сохранённых/);
 }finally{dispose();}
});
