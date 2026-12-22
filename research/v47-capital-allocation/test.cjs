'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../v44-regime-review/engine.cjs'),X=require('./simulator.cjs'),CAP=require('./policy.cjs');
const cfg={fee:.001425,tax:.003,slip:.001};
const ids=Array.from({length:11},(_,i)=>'上市:'+String(1101+i));
function fixture(limit,{rotate=60,changes=false,guard=false}={}){
 const dates=['2026-01-05','2026-01-06','2026-01-07','2026-01-08','2026-01-09'];
 const closes=changes?[100,100,120,120,120]:[100,100,100,100,100], opens=changes?[100,100,100,120,120]:closes;
 const quotes=dates.map((d,i)=>new Map(ids.map(id=>[id,[i,opens[i],Math.max(opens[i],closes[i]),Math.min(opens[i],closes[i]),closes[i],1e6]])));
 const signals=dates.map((d,i)=>({picks:(changes&&i>=2?ids.slice(1):ids.slice(0,10)).map(id=>({id,p:closes[i],weight:.03})),scale:1}));
 const targets=new Map(dates.slice(1).map((d,i)=>[i+1,{date:dates[1],sourceThrough:dates[0],targetA:1,targetC:0,reason:'fixture'}]));
 const guards=new Map(dates.slice(1).map((d,i)=>[i+1,{sourceThrough:dates[i],trigger:guard&&i>=1}]));
 return X.simulate(E,{dates,quotes},{byDate:new Map()},signals,1,dates.length-1,rotate,cfg,limit,targets,guards);
}
test('Maximum nominal per-name size scales with cap; no borrowing even with 100% cap',()=>{
 let prev=0;for(const cap of CAP.limits){const z=fixture(cap),first=z.capAudit[0];
 assert.equal(z.entries,10);assert.equal(z.maxNames,10);assert.ok(first.grossNew>prev);prev=first.grossNew;
 assert.ok(first.grossAfter<=first.grossCap+1e-6);assert.ok(first.grossNew/cap>990000,'large synthetic universe achieves each cap within costs');
 assert.ok(z.curve.every(d=>d.cash>=0));
 }
});
test('Existing appreciated holdings above new-purchase cap do not force liquidations; no new purchase until room exists',()=>{
 const z=fixture(.30,{rotate:2,changes:true}),r=z.capAudit[1];
 assert.ok(r.grossBefore>r.grossCap);assert.equal(r.grossNew,0);assert.ok(r.capLimited>0);
 assert.ok(z.orders.every(o=>!(o.date===r.date&&o.reason==='買進')));assert.equal(z.orders.filter(o=>o.reason==='換股').length,1);
 assert.equal(z.open,9);assert.ok(z.curve.some(d=>d.invested>.30));
});
test('Same V4.6 guard triggers once per episode; sells approximately one quarter at both allocation levels',()=>{
 for(const cap of [.30,1]){const z=fixture(cap,{guard:true}),a=z.adjustments.filter(x=>x.kind==='trigger'),b=z.orders.filter(o=>o.reason==='風險觸發減碼');
 assert.equal(a.length,1);assert.equal(b.length,10);
 for(const o of b){const entry=z.orders.find(p=>p.id===o.id&&p.reason==='買進');assert.equal(o.qty,Math.floor(entry.qty*.25));}
 }
});
test('Saved output: all 240 scenarios, 72 comparisons, two truncated replays; all account and cap checks',()=>{
 const path=require('node:path'),fs=require('node:fs'),dir=process.env.V47_OUTPUT||path.join(__dirname,'outputs');
 const r=JSON.parse(fs.readFileSync(path.join(dir,'summary.json')));assert.equal(r.rows.length,5);assert.equal(r.simulations,240);assert.equal(r.baselineChecks,72);assert.equal(r.prefixAudits.length,2);assert.ok(r.prefixAudits.every(x=>x.passed));assert.equal(r.inputVerification.normalizedMatches,36);
 for(const row of r.rows){const z=JSON.parse(fs.readFileSync(path.join(dir,row.group+'.json')));assert.equal(z.curve.length,486);assert.ok(z.curve.every(d=>d.cash>=-.001&&Math.abs(d.eq-d.A-d.C-d.cash-d.receivable)<1e-6));assert.ok(z.capAudit.every(d=>d.grossNew===0||d.grossAfter<=d.grossCap+1e-6));assert.ok(z.adjustments.every(d=>d.sourceThrough==null||d.sourceThrough<d.date));assert.equal(row.costs.length,4);assert.ok(row.costs.every(c=>Object.keys(c.periods).length===6));assert.equal(row.performance.pass,false);assert.equal(row.rolling.length,2);}
 const nums=Object.fromEntries(r.rows.map(x=>[x.group,x.costs[0].full.pnl]));
 assert.ok(Math.abs(nums.V46-499489.9880928197)<1e-7);
 assert.ok(Math.abs(nums.P30-509710.87080473313)<1e-7);assert.ok(Math.abs(nums.P50-681689.5230281781)<1e-7);assert.ok(Math.abs(nums.P70-294735.27362493915)<1e-7);assert.ok(Math.abs(nums.P100-359746.2235689461)<1e-7);
 assert.equal(fs.readFileSync(path.join(dir,'comparison.csv'),'utf8').trim().split(/\r?\n/).length,121);
});
