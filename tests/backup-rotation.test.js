import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {retainedHistory,rotationSummary,rotationInfo} from '../backup-rotation.js';
import {createFullBackup} from '../full-backup.js';
import {blankProduct} from '../calc.js';

function copy(date,content=date){return {date,content,size:1048576};}
function select(now,dates){
 const history=dates.map(date=>copy(date));
 return [...retainedHistory(copy(now),history,now)].map(item=>item.date);
}
test('three previous days, two Monday-based weeks and previous calendar month, newest in each',()=>{
 const now='2026-03-26T14:00Z';
 const wanted=['2026-03-25T18:00Z','2026-03-24','2026-03-23','2026-03-22','2026-03-15','2026-02-28'];
 assert.deepEqual(select(now,['2026-03-25','2026-03-26','2026-02-01','2026-01-30','2026-03-11',...wanted.slice().reverse()]),wanted);
 assert.match(rotationSummary(copy(now),[],{warning:'Ошибка чтения.'}),/количество копий не подтверждено.*Ошибка чтения/);
 assert.match(rotationSummary(copy(now),wanted.map(date=>copy(date))),/26.03.(20)?26.*1 МиБ.*7 из 7/);
});
test('Moscow midnight, New Year and overlapping slots count each file once',()=>{
 const now='2026-01-04T21:00:00Z';
 assert.deepEqual(select(now,['2026-01-04T20:59Z','2026-01-04T21:00Z','2025-12-31','2025-12-28','2025-12-27','2025-11-30']),
 ['2026-01-04T20:59Z','2025-12-31','2025-12-28']);
 assert.deepEqual(select('2024-03-01',['2024-02-29']),['2024-02-29']);
});
test('latest and repeated content never use redundant slots, invalid dates prevent cleanup',()=>{
 const now='2026-03-26',history=[copy('2026-03-25','a'),copy('2026-03-24','b'),copy('2026-03-23','b')];
 assert.deepEqual([...retainedHistory(copy(now,'a'),history,now)],[history[1]]);
 for(const date of ['bad','2026-03-28'])assert.throws(()=>retainedHistory(copy(now),[copy(date)],now));
});
test('repeated daily and intraday uploads stay bounded throughout year and month transitions',()=>{
 let history=[];
 for(let i=0;i<800;i++){
  const now=new Date(Date.UTC(2024,0,1,12*i)).toISOString(),latest=copy(now);
  history=[latest,...retainedHistory(latest,history,now)];
  assert.ok(history.length<=7);
 }
});
test('fingerprint ignores local revision but includes attachment bytes, product values and file names',async()=>{
 const p=blankProduct(),db={schema:1,id:'fake',products:[p],templates:[]};
 const run=async(byte=0,name='test.3mf')=>{
  let snapshot;
  const blob=new Blob([new Uint8Array(2**21),new Uint8Array([byte])]);
  const zip=await createFullBackup(db,[{name,id:'file',category:'model',owner:db.id+':'+p.id,blob}],{mode:'new-skus',onSnapshot:data=>snapshot=data});
  const result=await rotationInfo(zip,snapshot);
  assert.equal(result.sha256,createHash('sha256').update(new Uint8Array(await zip.arrayBuffer())).digest('hex'));
  return result.content;
 };
 const before=await run();
 db.revision=5;db.updatedAt=new Date().toISOString();
 assert.equal(await run(),before);
 assert.notEqual(await run(1),before);
 assert.notEqual(await run(0,'new.3mf'),before);
 p.name='Изменено';
 assert.notEqual(await run(),before);
 await assert.rejects(rotationInfo(new Blob(['x']),{database:db,files:[],blobs:[]},{signal:AbortSignal.abort()}),{name:'AbortError'});
});
