'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),P=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),X=require('./experiment.cjs'),K=require('./policy.cjs');
const cfg={fee:.001425,tax:.003,slip:.001};
function fixture(kind,{prices=[100,100,100,100,100,100,100,100],trigger=[2,3,4],reviewAt=2,action=null}={}){
 const id='上市:1234',dates=prices.map((_,i)=>'2026-01-'+String(i+1).padStart(2,'0'));
 const quotes=prices.map((o,i)=>new Map([[id,[i,o,o,o,o,1e6]]]));
 const signals=prices.map(p=>({picks:[{id,p,weight:.03}],scale:1}));
 const targets=new Map(dates.slice(1).map((d,i)=>{const k=i+1,t=k>=reviewAt?.25:.5;return [k,{date:k>=reviewAt?dates[reviewAt]:dates[1],sourceThrough:k>=reviewAt?dates[reviewAt-1]:dates[0],targetA:t,targetC:1-t,reason:'fixture'}]}));
 const guards=new Map(dates.slice(1).map((d,i)=>[i+1,{trigger:trigger.includes(i+1),sourceThrough:dates[i]}]));
 const act={byDate:action?new Map([[dates[action.index],new Map([[id,{id,date:dates[action.index],kind:'cash',quality:'verified',ratio:1,cash:action.cash,factor:1,payDate:dates[action.index],reference:100,previous:100}]])]]):new Map()};
 return {z:X.simulate(E,{dates,quotes},act,signals,1,dates.length-1,60,cfg,kind,targets,guards),dates};
}
test('21d transfer only existing pair, limited turnover, funded with net proceeds, no reopening',()=>{
 const {z,dates}=fixture('R21');const r=z.adjustments[0];assert.equal(r.date,dates[2]);assert.equal(r.filled,1);assert.ok(r.after.shareC>r.before.shareC);
 assert.ok(r.usedCap<=r.maxNotional+1e-8);assert.ok(r.maxNotional<=1e6*K.rebalanceMaxEquityTurnover);
 assert.ok(r.spent<=r.net);assert.equal(z.entries,2);assert.equal(z.open,2);assert.equal(z.maxNames,1);assert.ok(z.curve.every(d=>d.cash>=0));
 const out=z.orders.find(o=>o.reason==='21日有限度轉出'),inn=z.orders.find(o=>o.reason==='21日有限度轉入');assert.ok(out.qty>inn.qty);assert.equal(out.id,inn.id);
 assert.equal(z.adjustments.length,1);
});
test('Risk episode trims once, leaves cash, and respects unavailable open retry',()=>{
 const {z,dates}=fixture('Risk',{prices:[100,100,90,90,90,90,90,90],trigger:[2,3,4]});
 assert.equal(z.adjustments.filter(x=>x.kind==='trigger').length,1);
 const a=z.adjustments.filter(x=>x.kind==='riskTrim');
 assert.equal(a[0].date,dates[2]);assert.equal(a[0].filled,0);assert.equal(a[0].blockedLots,1);assert.equal(a[1].date,dates[3]);assert.equal(a[1].filled,1);
 const entry=z.orders.find(o=>o.reason==='買進'&&o.leg==='A'),sell=z.orders.filter(o=>o.reason==='風險觸發減碼');assert.equal(sell.length,1);assert.equal(sell[0].qty,Math.floor(entry.qty*K.riskTrim));assert.equal(z.entries,2);assert.ok(z.curve[2].cash>z.curve[1].cash);
});
test('Risk guard rearm requires five clear sessions and does not repeatedly trim on a brief signal break',()=>{
 const {z}=fixture('Risk',{prices:Array(14).fill(100),trigger:[2,4,5,11,12]});
 assert.equal(z.adjustments.filter(x=>x.kind==='trigger').length,2);assert.equal(z.orders.filter(o=>o.reason==='風險觸發減碼').length,2);
});
test('Partial risk sale preserves corporate action entitlement for remaining shares; no future share claim',()=>{
 const {z}=fixture('Risk',{trigger:[2],action:{index:3,cash:2}});
 const initial=z.orders.find(o=>o.reason==='買進'&&o.leg==='A'),sale=z.orders.find(o=>o.reason==='風險觸發減碼'),led=z.ledger.find(o=>o.leg==='A');
 assert.equal(led.beforeQty,initial.qty-sale.qty);assert.equal(led.cashClaim,led.beforeQty*2);assert.equal(z.curve[2].receivable,0);
});
test('Report baseline, output completeness, controls, and prefix audits',()=>{
 const fs=require('node:fs'),path=require('node:path');const p=process.env.V46_REPORT||path.join(__dirname,'outputs/report.json');
 const r=JSON.parse(fs.readFileSync(p,'utf8'));assert.equal(r.rows.length,3);assert.equal(r.simulations,144);assert.equal(r.baselineChecks,72);assert.equal(r.prefixAudits.length,2);assert.ok(r.prefixAudits.every(a=>a.passed));assert.equal(r.inputVerification.normalizedMatches,36);
 for(const row of r.rows){assert.equal(row.costs.length,4);assert.ok(row.costs.every(c=>Object.keys(c.periods).length===6));
  assert.ok(row.curve.every(d=>d.cash>=0&&d.open<=20&&Math.abs(d.eq-d.A-d.C-d.cash-d.receivable)<1e-6));assert.equal(row.curve.length,486);
  assert.ok(row.adjustments.every(a=>a.sourceThrough==null||a.sourceThrough<a.date));
  assert.equal(row.performance.pass,false);
 }
 assert.ok(Math.abs(r.rows[0].costs[0].full.pnl-476579.50127702067)<1e-8);
 assert.equal(r.rows[0].rotations.filter(x=>x.targetC===.75).length,0);
 assert.equal(r.rows[1].adjustments.filter(x=>x.targetC===.75&&x.filled>0).length,0);
 assert.equal(r.rows[2].adjustments.filter(x=>x.kind==='trigger').length,3);
});
