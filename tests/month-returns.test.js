import assert from 'node:assert/strict';
import test from 'node:test';
import {matchReturns,readReturns} from '../month-returns.js';

const day='2025-01-02';
const sale={saleID:'S1',srid:'demo',date:'2024-12-29T10:00:00',supplierArticle:'A',finishedPrice:12.34};
const refund={...sale,saleID:'R1',date:'2025-01-01T21:00:00Z',finishedPrice:-12.34};
const expected={day,article:'A',paid:1234,quantity:1,matched:true};
test('WB · возврат по московской дате события, продажа в прошлом месяце и повторы',()=>{
 assert.deepEqual(matchReturns([refund,sale,refund,sale],[day]),[expected]);
 assert.deepEqual(matchReturns([sale,refund],['2025-01-01']),[]);
 assert.deepEqual(matchReturns([sale,{...refund,date:day+'T00:00:00',finishedPrice:'12.34'}],[day]),[expected]);
});
test('WB · нет повторного возврата одной продажи и подстановки неизвестной цены',()=>{
 const [first,second]=matchReturns([sale,refund,{...refund,saleID:'R2'}],[day]);
 assert.deepEqual(first,expected);
 assert.equal(second.matched,false);
 for(const change of [{srid:''},{supplierArticle:'B'},{finishedPrice:-45},{finishedPrice:null},{finishedPrice:''},{finishedPrice:0}]){
  const [x]=matchReturns([sale,{...refund,...change}],[day]);
  assert.equal(x.matched,false);
  if('finishedPrice' in change&&!change.finishedPrice)assert.equal(x.paid,null);
 }
 assert.equal(matchReturns([{...sale,date:day+'T00:00:01'},refund],[day])[0].matched,false);
});
test('WB · повреждённый или урезанный отчёт не равен нулю возвратов',()=>{
 for(const rows of [null,Array(80000),[{}],[{...refund,date:'2025-02-31T12:00:00'}],[refund,{...refund,srid:'x'}]])
  assert.throws(()=>matchReturns(rows,[day]));
});
test('WB · один запрос исторических дней с контекстом штатного чтения',async()=>{
 let calls=0;
 const keys={wbToken:'demo'},signal=new AbortController().signal;
 const result=await readReturns(keys,[day,'2024-12-29',day],signal,async(op,k,body,fetcher,context)=>{
  calls++;
  assert.equal(op,'wbReportSales');
  assert.equal(k,keys);
  assert.deepEqual(body,{dateFrom:'2024-12-29T00:00:00.000',flag:0});
  assert.deepEqual(context,{dates:['2024-12-29',day],signal});
  return Object.assign([sale,refund],{liveAt:Date.now()});
 });
 assert.equal(calls,1);
 assert.deepEqual(result,[expected]);
});
test('WB · ошибка, смена кабинета, давность истории, отмена',async()=>{
 const keys={wbToken:'demo'};
 await assert.rejects(readReturns(keys,[day],undefined,async()=>{throw Error('offline')}),/offline/);
 await assert.rejects(readReturns(keys,[day],undefined,async()=>[]),/архивная/);
 await assert.rejects(readReturns(keys,[day],undefined,async()=>{keys.wbToken='other';return []}),/Кабинет/);
 await assert.rejects(readReturns(keys,[day],AbortSignal.abort(),()=>assert.fail()),{name:'AbortError'});
});
