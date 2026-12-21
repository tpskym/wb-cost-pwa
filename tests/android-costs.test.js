import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankProduct} from '../calc.js';
import {androidCosts} from '../cost-report.js';

function product(sku){
 const p=blankProduct();
 p.sku=sku;
 p.values={...p.values,yield:1,grams:20,kgPrice:1000,box:4.25};
 p.filamentSlots=[{code:'01',material:'PLA'}];
 return p;
}

test('Android transfer matches configured unit costs and keeps seller data out of the clipboard',()=>{
 const p=product(' Белый '),q=product('black');
 p.custom=[{id:'secret',name:'secret',mode:'unit',amount:3}];
 p.listingDrafts={ozon:{mode:'update',loadedId:'Белый',productURL:'https://www.ozon.ru/product/7123/'}};
 const db={products:[p,q],costPrices:{filaments:[{key:'["PLA","01"]',price:1200,spoolKg:1}]},
  ozonPromotion:{products:[{id:p.id,performance:{lookup:{skus:['999']}}},{id:q.id,performance:{lookup:{skus:['888','888']}}}]},
  credentials:{ozonKey:'secret',wbToken:'secret'}};
 const before=structuredClone(db),out=androidCosts(db);
 assert.deepEqual(JSON.parse(out.text),{format:'workshop-costs-v1',items:[
  {article:'Белый',costKop:3125,ozonSkus:['7123']},{article:'black',costKop:2825,ozonSkus:['888']}
 ]});
 assert.equal(out.partial,2);
 assert.equal(out.skipped,0);
 assert.deepEqual(before,db);
});
test('Android transfer skips ambiguous articles and incomplete identifiers without a false zero',()=>{
 const p=product('a'),q=product('b'),bad=product('bad');
 bad.values.defect=100;
 const db={products:[p,q,product('x'),product('x '),product(''),bad,{...blankProduct(),sku:'zero'}],
  ozonPromotion:{products:[p,q].map(row=>({id:row.id,performance:{lookup:{skus:['42']}}}))}};
 const out=androidCosts(db);
 assert.equal(out.skipped,5);
 assert.deepEqual(JSON.parse(out.text).items,[{article:'a',costKop:2425,ozonSkus:[]},{article:'b',costKop:2425,ozonSkus:[]}]);
 assert.throws(()=>androidCosts({products:[blankProduct()]}),/артикулом/);
});
