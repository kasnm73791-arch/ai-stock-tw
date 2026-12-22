'use strict';
const assert=require('node:assert/strict'),X=require('./indicators.cjs');
const id='上市:1101',dates=Array.from({length:61},(_,i)=>'D'+i);
const db={dates,quotes:dates.map((_,i)=>new Map([[id,[i,100,102,98,100,1000]]]))},act={byDate:new Map()};
let z=X.metrics(db,act,59,id);
assert.equal(z.ema5,100);assert.equal(z.ema20,100);assert.equal(z.vwapProxy,100);
db.quotes[60].get(id)[4]=9999;assert.deepEqual(X.metrics(db,act,59,id),z);
assert.deepEqual(X.confirmation({p:100},z,4),{ema:true,proxy:true});
assert.equal(X.scale({ema:false,proxy:false},'COMBINED'),.7*.7);
assert.equal(X.scale({ema:null,proxy:null},'COMBINED'),1);
assert.equal(X.stop(100,4,4),90);assert.equal(X.stop(100,4,1),94);
assert.equal(X.trail(110,4,4),100);assert.equal(X.trail(110,4,1),104);
for(let i=58;i<=59;i++){db.quotes[i].set(id,[i,50,51,49,50,2000]);}
act.byDate.set('D58',new Map([[id,{factor:.5}]]));
z=X.metrics(db,act,59,id);assert.equal(z.ema20,50);assert.equal(z.vwapProxy,null);
console.log('Indicator unit tests passed (including future rejection and corporate action)');
