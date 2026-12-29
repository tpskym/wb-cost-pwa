import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {lowStockReport,mountWarehouseStocks} from '../warehouse-stocks.js';
import {installNumberControls} from '../number-controls.js';

const row=(sku,available,source='wb-fbs')=>({sku,name:sku,available,source,warehouse:'Склад',catalogActive:true});
const rows=[row('A',4),row('A',7,'ozon-fbo'),row('B',0),row('B',3,'ozon-fbs'),
 row('C',2),row('C',3,'wb-fbw'),row('D',null),row('E',1),row('E',null),
 row('F',5),row('G',-1),row('H',4,'ozon-fbo'),row('H',1,'ozon-fbs')];
test('low stock uses strict totals within each market, counts zero, skips missing and partial values',()=>{
 const {matches,wb,ozon}=lowStockReport(rows,5);
 assert.deepEqual([...matches.keys()],['A','B']);
 assert.deepEqual(matches.get('A'),{wb:true,ozon:false});
 assert.deepEqual([wb,ozon],[2,1]);
 assert.deepEqual([...lowStockReport(rows,5,'both').matches.keys()],['B']);
 assert.deepEqual([...lowStockReport(rows,6,'ozon').matches.keys()],['B','H']);
 assert.deepEqual([...lowStockReport(rows,1,'wb').matches.keys()],['B']);
});

test('low stock view keeps threshold across visits and switches filters without changing stock',()=>{
 const dom=new JSDOM('<main></main>',{url:'https://test.local/'});
 const doc=dom.window.document,root=doc.querySelector('main'),q=s=>root.querySelector(s);
 const database={products:[],stockSnapshots:[...new Set(rows.map(r=>r.source))].map(source=>({source,rows:rows.filter(r=>r.source===source)}))};
 const before=JSON.stringify(database.stockSnapshots);
 const mount=()=>mountWarehouseStocks({root,database,getCredentials:()=>({}),save:()=>assert.fail()});
 let close=mount();
 const stop=installNumberControls(doc);
 try{
  q('#stock-source').value='wb-fbs';
  q('#stock-view-low').click();
  assert.equal(q('#stock-limit').value,'5');
  assert.equal(root.querySelectorAll('.stock-low-flag').length,3);
  q('[data-low-market="both"]').click();
  assert.equal(q('.stock-sku').textContent,'B');
  q('[data-low-market="any"]').click();
  q('#stock-low-controls [data-delta="1"]').click();
  assert.equal(root.querySelectorAll('.stock-item-row').length,5);
  q('#stock-view-clusters').click();
  assert.equal(q('#stock-low-controls').hidden,true);
  q('#stock-view-articles').click();
  assert.equal(q('#stock-source').value,'wb-fbs');
  assert.equal(q('.stock-low-flag'),null);
  close();close=mount();
  q('#stock-view-low').click();
  assert.equal(q('#stock-limit').value,'6');
  assert.equal(JSON.stringify(database.stockSnapshots),before);
 }finally{stop();close();dom.window.close();}
});
