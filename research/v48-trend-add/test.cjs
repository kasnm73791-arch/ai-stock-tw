'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../v44-regime-review/engine.cjs'),P=require('./policy.cjs'),S=require('./signals.cjs'),X=require('./simulator.cjs');
const cfg={fee:.001425,tax:.003,slip:.001};
test('Market regime uses only prior three closes, hysteresis and existing risk gates',()=>{
 const sig=[.7,.7,.7,.55,.49,.7,.7,.7].map(breadth=>({breadth}));
 assert.equal(S.regime(sig,2,.30,1,false).limit,.30);
 assert.equal(S.regime(sig,3,.30,1,false).limit,.50);
 assert.equal(S.regime(sig,4,.50,1,false).limit,.50);
 assert.equal(S.regime(sig,5,.50,1,false).limit,.30);
 assert.equal(S.regime(sig,8,.50,.5,false).limit,.30);
 assert.equal(S.regime(sig,8,.50,1,true).limit,.30);
});
test('Breakout uses exactly previous 20 consecutive adjusted closes and ignores future quotes',()=>{
 const id='上市:1234',dates=Array.from({length:23},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
 const quotes=dates.map((d,i)=>new Map([[id,[i,100,100,100,i<20?100:51,10000]]]));
 const act={byDate:new Map([[dates[20],new Map([[id,{factor:.5}]])],[dates[21],new Map([[id,{factor:10}]])]])};
 const db={dates,quotes},v=S.breakout(db,act,21,id);assert.equal(v.sourceThrough,dates[20]);assert.equal(v.previousHigh,50);assert.equal(v.close,51);assert.equal(v.breakout,true);
 quotes[22].get(id)[4]=999999;assert.deepEqual(S.breakout(db,act,21,id),v);
 quotes[2].delete(id);assert.equal(S.breakout(db,act,21,id),null);
});
function fixture(mode,{guard=false,neutral=false,failedOpen=false}={}){
 const dates=Array.from({length:34},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10)),id='上市:1234';
 const prices=dates.map((_,i)=>i<=20?100:100+2*(i-20));
 const quotes=dates.map((d,i)=>{const p=prices[i],o=i===21?100:(failedOpen&&i>=24?prices[i-1]*1.04:prices[Math.max(i-1,0)]);return new Map([[id,[i,o,Math.max(o,p),Math.min(o,p),p,1e5]]]);});
 const signals=dates.map((_,i)=>({breadth:!neutral&&i>=23?.70:.55,picks:[{id,p:prices[i],weight:i<=20?.015:.03}],scale:1}));
 const targets=new Map(),guards=new Map();for(let i=21;i<dates.length;i++){targets.set(i,{date:dates[21],sourceThrough:dates[20],targetA:1,targetC:0,reason:'fixture'});guards.set(i,{sourceThrough:dates[i-1],trigger:guard&&i>=24});}
 return X.simulate(E,{dates,quotes},{byDate:new Map()},signals,21,dates.length-1,60,cfg,mode,targets,guards);
}
test('Winner add only once per original lot, next open, funded by cash and capped; existing entry count stays fixed',()=>{
 const z=fixture('DYN_ADD'),add=z.orders.filter(o=>o.reason==='續漲加倉'),entry=z.orders.find(o=>o.reason==='買進');
 assert.equal(add.length,1);assert.equal(z.entries,1);assert.equal(z.open,1);
 assert.ok(add[0].qty>0&&add[0].qty<=Math.floor(entry.qty*.25));assert.ok(add[0].sourceThrough<add[0].date);
 assert.ok(z.capAudit.every(x=>x.grossNew===0||x.grossAfter<=x.grossCap+1e-6));assert.ok(z.curve.every(x=>x.cash>=0));
 assert.equal(fixture('DYN').orders.filter(o=>o.reason==='續漲加倉').length,0);
});
test('Neutral follow-up allows individual winner add without strong market; risk guard or chasing opening prevents adds',()=>{
 assert.equal(fixture('DYN_ADD',{neutral:true}).orders.filter(o=>o.reason==='續漲加倉').length,0);
 assert.equal(fixture('DYN_ADD_NEUTRAL',{neutral:true}).orders.filter(o=>o.reason==='續漲加倉').length,1);
 assert.equal(fixture('DYN_ADD_NEUTRAL',{neutral:true,guard:true}).orders.filter(o=>o.reason==='續漲加倉').length,0);
 assert.equal(fixture('DYN_ADD',{failedOpen:true}).orders.filter(o=>o.reason==='續漲加倉').length,0);
});
test('Actual output: baseline/strict preserved; 240 scenarios, 144 comparisons and all signal/account/cap audits',()=>{
 const fs=require('node:fs'),path=require('node:path'),dir=process.env.V48_OUTPUT||path.join(__dirname,'outputs'),r=JSON.parse(fs.readFileSync(path.join(dir,'summary.json')));
 assert.equal(r.rows.length,5);assert.equal(r.simulations,240);assert.equal(r.baselineChecks,144);assert.equal(r.prefixAudits.length,2);assert.ok(r.prefixAudits.every(a=>a.passed));assert.equal(r.inputVerification.normalizedMatches,36);
 for(const row of r.rows){const z=JSON.parse(fs.readFileSync(path.join(dir,row.group+'.json')));assert.equal(z.curve.length,486);assert.ok(z.curve.every(d=>d.cash>=-.001&&Math.abs(d.eq-d.A-d.C-d.cash-d.receivable)<1e-6));
  assert.ok(z.capAudit.every(d=>d.grossNew===0||d.grossAfter<=d.grossCap+1e-6));assert.ok(z.addSignals.every(d=>d.sourceThrough<d.date));assert.ok(z.regimes.every(d=>d.sourceThrough<d.date));
  assert.equal(row.costs.length,4);assert.ok(row.costs.every(c=>Object.keys(c.periods).length===6));assert.equal(row.performance.pass,false);assert.equal(row.rolling.length,2);
 }
 const strict=r.rows.find(x=>x.group==='DYN_ADD'),neutral=r.rows.find(x=>x.group==='DYN_ADD_NEUTRAL'),dyn=r.rows.find(x=>x.group==='DYN');
 assert.equal(strict.costs[0].full.addCount,0);assert.equal(strict.costs[0].full.pnl,dyn.costs[0].full.pnl);
 assert.equal(neutral.costs[0].full.addCount,4);assert.ok(Math.abs(neutral.costs[0].full.pnl-550025.348199005)<1e-7);
 const firstPath=path.join(dir,'strict-first-run-summary.json');if(fs.existsSync(firstPath)){const f=JSON.parse(fs.readFileSync(firstPath));assert.equal(f.rows.length,4);for(const row of f.rows)assert.deepEqual(row,r.rows.find(x=>x.group===row.group));}
});
