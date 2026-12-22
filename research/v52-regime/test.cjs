'use strict';
const assert=require('node:assert/strict'),G=require('./regime.cjs');
const z={ready:true,trend:3,breadth:.65,adv5:.6,vol20:.01,vol60:.02,turnRatio:1,drawdown60:0};
assert.equal(G.classify(z),4);
assert.equal(G.classify({...z,trend:2}),3);
assert.equal(G.classify({...z,trend:1,breadth:.48}),2);
assert.equal(G.classify({...z,trend:1,breadth:.4}),1);
assert.equal(G.classify({...z,trend:0,breadth:.2,adv5:.3,drawdown60:-.11}),0);
assert.equal(G.classify({...z,ready:false}),null);
let prior=G.transition(null,4);assert.equal(prior.state,2);prior=G.transition(prior,4);assert.equal(prior.state,4);prior=G.transition(prior,0);assert.equal(prior.state,0);prior=G.transition(prior,4);assert.equal(prior.state,0);prior=G.transition(prior,4);assert.equal(prior.state,4);
const pool=Array.from({length:30},(_,i)=>({id:'上市:'+i,vol:.01+i*.001,p:100})),original=JSON.stringify(pool),none=()=>({B:false,C:false,D:false}),feature=(i,id)=>({B:id==='上市:10',C:false,D:false});
for(let state=0;state<=4;state++){
 const p=G.select(pool,{...z,state,relative:0},none,0);assert.equal(p.length,10);assert.ok(p.every(a=>!a.preferred));assert.equal(new Set(p.map(x=>x.id)).size,10);
}
assert.equal(G.select(pool.slice(0,7),{...z,state:2,relative:0},none,0).length,7);
assert.deepEqual(G.select(pool,{ready:false},none,0).map(x=>x.id),pool.slice(0,10).map(x=>x.id));
assert.ok(G.select(pool,{...z,state:4,relative:0},feature,0).some(x=>x.id==='上市:10'&&x.preferred));
assert.equal(JSON.stringify(pool),original);
console.log('V5.2 regime, two-day confirmation, extreme entry, soft ranking, fallback and source immutability passed');
