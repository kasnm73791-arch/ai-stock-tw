'use strict';
const assert=require('node:assert/strict'),{features,choose,week}=require('./signals.cjs');
const id='上市:1234';
const dates=[];const start=new Date('2025-01-06T00:00:00Z');
for(let d=new Date(start);dates.length<160;d.setUTCDate(d.getUTCDate()+1))if(d.getUTCDay()!==0&&d.getUTCDay()!==6)dates.push(d.toISOString().slice(0,10));
function dbFor(rows){return {dates:dates.slice(0,rows.length),quotes:rows.map((r,i)=>new Map([[id,[i,...r]]]))}}
const empty={byDate:new Map()},flat=Array.from({length:160},()=>[100,101,99,100,1000]);
flat[157]=[102,105,102,104,2000];flat[158]=[104,107,103,105,1000];flat[159]=[105,108,104,106,1000];
const db=dbFor(flat);
assert.equal(features(db,empty,157,id).B,false);
assert.equal(features(db,empty,158,id).B,false);
const z=features(db,empty,159,id);assert.equal(z.B,true);assert.equal(z.support.B,101);
assert.equal(choose('E',z),'B');
const quiet=Array.from({length:160},(_,i)=>{const c=80+i*.2;return [c,c+1,c-1,c,1000]});
quiet[157]=[110,111,108,109,400];quiet[158]=[109,110,107.5,108.5,400];quiet[159]=[109,111,108,110,400];
// Quiet bounce on rising MA, after a mild pullback, with low turnover.
assert.equal(features(dbFor(quiet),empty,159,id).C,true);
const rising=Array.from({length:160},(_,i)=>{const c=80+i*.2;return [c-.2,c+.2,c-.5,c,1000]});
assert.equal(features(dbFor(rising),empty,159,id).D,true);
assert.equal(features(dbFor(rising.slice(0,80)),empty,79,id).D,false);
// Falsify future; exact feature equality at earlier point.
rising[159]=[999,1000,998,999,1];
assert.deepEqual(features(dbFor(rising),empty,155,id),features(dbFor(rising.slice(0,156)),empty,155,id));
// Corporate action factor rebases historical price at event, not before it.
const split=flat.map(x=>x.slice());for(let j=157;j<160;j++)for(let k=0;k<4;k++)split[j][k]/=2;for(let j=157;j<160;j++)split[j][4]*=2;
const act={byDate:new Map([[dates[157],new Map([[id,{factor:.5,ratio:2}]])]])};
const a=features(dbFor(split),act,159,id);assert.equal(a.B,true);assert.equal(a.support.B,50.5);
assert.equal(week('2025-01-05'),'2024-12-30');assert.equal(week('2025-01-06'),'2025-01-06');
console.log('Synthetic breakout, contraction, completed weeks, prefix, and split tests passed');
