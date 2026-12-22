'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),S=require('./signals.cjs'),Z=require('./simulator.cjs'),E=require('../v44-regime-review/engine.cjs');
const id='上市:1234',dates=n=>Array.from({length:n},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
function fixture(prices,volumes){
 const ds=dates(prices.length),db={dates:ds,quotes:prices.map((p,i)=>new Map([[id,[i,p,p+.1,p-.1,p,volumes[i]]]]))};
 return {db,act:{byDate:new Map()}};
}
test('Breakout and quiet pullback are distinct; future bars cannot affect signal',()=>{
 const p=Array.from({length:26},(_,i)=>100+i*.4);p[24]=115;p[25]=500;
 const v=p.map(()=>100);v[24]=200;const {db,act}=fixture(p,v);
 const s=S.signal(db,act,25,id,'B');assert.ok(s&&s.volumeRatio===2);assert.equal(s.sourceThrough,db.dates[24]);
 db.quotes[25].get(id)[4]=1;assert.deepEqual(S.signal(db,act,25,id,'B'),s);
 assert.equal(S.signal(db,act,25,id,'C'),null);
 act.byDate.set(db.dates[9],new Map([[id,{factor:.5}]]));assert.equal(S.signal(db,act,25,id,'B'),null);
});
test('Quiet pullback/rebound and quiet range breakout use prior volume, not future rebound',()=>{
 let p=Array.from({length:19},(_,i)=>100+i*.5).concat([115,120,118,117,116,118,119]);
 let v=p.map((_,i)=>i>=21&&i<=23?40:i===24?60:100);let {db,act}=fixture(p,v);
 assert.ok(S.signal(db,act,25,id,'C'));assert.equal(S.signal(db,act,25,id,'B'),null);
 p=Array.from({length:21},(_,i)=>100+i*.5).concat([114,114.2,114.4,116,120]);
 v=p.map((_,i)=>i>=21&&i<=23?40:i===24?60:100);({db,act}=fixture(p,v));
 assert.ok(S.signal(db,act,25,id,'D'));assert.equal(S.signal(db,act,25,id,'E'),null);
});
test('ABC uses confirmed pivots only and rejects lower C / broken C',()=>{
 const rows=[110,106,100,105,110,120,115,112,110,113,115,116].map((close,i)=>({close,date:dates(12)[i]}));
 assert.equal(S.abc(rows.slice(0,10)),null);
 const z=S.abc(rows);assert.equal(z.a.value,100);assert.equal(z.b.value,120);assert.equal(z.c.value,110);assert.equal(z.target,132);assert.equal(z.c.confirmed,rows[10].date);
 assert.equal(S.abc([...rows,{close:109,date:'2025-01-13'}]),null);
});
function portfolio(overlay,{risk=false,gap=false}={}){
 const n=33,prices=Array.from({length:n},(_,i)=>i<25?100:106+(i-25)*2),vol=prices.map((_,i)=>i<25?100:200);
 const {db,act}=fixture(prices,vol);
 db.quotes[25].get(id)[1]=100;
 for(let i=26;i<n;i++)db.quotes[i].get(id)[1]=gap?prices[i-1]*1.04:prices[i-1];
 const sig=prices.map(p=>({breadth:risk?.4:.6,scale:1,picks:[{id,p,weight:.01}]}));
 const targets=new Map(db.dates.map((d,i)=>[i,{targetA:1,targetC:0,reason:'fixture',sourceThrough:db.dates[i-1]}]));
 return Z.simulate(E,db,act,sig,25,n-1,60,{fee:.001425,tax:.003,slip:.001},'V45',targets,overlay);
}
test('One add per existing winning leg, next open, cash-funded; risk and chase gates',()=>{
 const z=portfolio('B'),adds=z.orders.filter(o=>o.reason==='加碼'),entry=z.orders[0];assert.equal(adds.length,1);
 assert.equal(z.entries,1);assert.equal(z.open,1);assert.ok(adds[0].sourceThrough<adds[0].date);
 assert.ok(adds[0].qty<=Math.floor(entry.qty*.25));assert.ok(z.curve.every(d=>d.cash>=0));
 for(const opts of [{risk:true},{gap:true}])assert.equal(portfolio('B',opts).orders.filter(o=>o.reason==='加碼').length,0);
 assert.equal(portfolio('A').orders.filter(o=>o.reason==='加碼').length,0);
});
test('Saved outputs: 5 groups, all full/recent/cost/rolling runs, exact baseline, prefix and add limits',()=>{
 const fs=require('node:fs'),path=require('node:path'),dir=process.env.V49_OUTPUT||path.join(__dirname,'outputs'),r=JSON.parse(fs.readFileSync(path.join(dir,'summary.json')));
 assert.equal(r.rows.length,5);assert.equal(r.baselineChecks,73);assert.equal(r.simulations,286);assert.equal(r.sensitivity.length,18);assert.equal(r.inputVerification.normalizedMatches,36);
 assert.equal(r.prefixAudits.length,2);assert.ok(r.prefixAudits.every(x=>x.passed));assert.equal(r.rows[0].costs[0].full.pnl,476579.50127702067);
 for(const x of r.rows){
  assert.equal(x.costs.length,4);assert.ok(x.costs.every(c=>Object.keys(c.periods).length===6));assert.equal(x.rolling.length,2);assert.equal(x.performance.pass,false);
  const z=JSON.parse(fs.readFileSync(path.join(dir,x.group+'.json'))),f=z.addSignals.filter(o=>o.reason==='filled');
  assert.equal(f.length,x.costs[0].full.addCount);assert.equal(z.curve.length,486);
  assert.ok(z.curve.every(d=>d.cash>=-.001&&Math.abs(d.eq-d.A-d.C-d.cash-d.receivable)<1e-6));assert.ok(z.addSignals.every(d=>d.sourceThrough<d.date));
  assert.ok(f.every(d=>d.preGross+d.qty*d.price<=r.policy.maxGross*d.preOpenEq+1e-6&&d.preNameGross+d.qty*d.price<=r.policy.maxNameGross*d.preOpenEq+1e-6&&d.preLegGross+d.qty*d.price<=d.legLimit*d.preOpenEq+1e-6));
 }
});
