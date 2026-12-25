'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('./engine/research/v44-regime-review/engine.cjs'),{listedD5}=require('./v62-dashboard.cjs');
function fixture(n=510){
 const dates=Array.from({length:131},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10)),quotes=dates.map((date,i)=>{
  const m=new Map();
  for(const [market,count] of [['上市',n],['上櫃',20]])for(let j=0;j<count;j++){
   const p=(25+j/100)*Math.pow(1.003,i),o=p/(1+(market==='上櫃'?.05:.002+j*.000012));
   m.set(market+':'+String(1000+j),[i,o,p*1.01,o*.99,p,4e6]);
  }
  return m;
 });
 return {db:{dates,quotes,hi:dates.length-1},act:{byDate:new Map()}};
}
test('V4.0 D selection scans whole listed universe before taking ten, not mixed top ten',()=>{
 const {db,act}=fixture(),filtered={...db,quotes:db.quotes.map(q=>new Map([...q].filter(([id])=>id.startsWith('上市:'))))};
 const result=listedD5(db,act,{cap:.2});
 assert.deepEqual(result.rank,E.scan(filtered,act)[db.hi].picks);
 assert.equal(result.rank.length,10);assert(result.rank.every(x=>x.id.startsWith('上市:')));
 assert(E.scan(db,act)[db.hi].picks.every(x=>x.id.startsWith('上櫃:')));
 assert.equal(result.selection.group,'D');assert.equal(result.selection.mode,'ranking-only');assert.equal(result.selection.paperAccount,'V6.2-original');
});
test('zero-exposure gate is unchanged and no low-coverage relaxation',()=>{
 const {db,act}=fixture();assert.deepEqual(listedD5(db,act,{cap:0,locked:true}).rank,[]);
 const small=fixture(499);assert.throws(()=>listedD5(small.db,small.act,{cap:.2}),/暖機不足/);
});
