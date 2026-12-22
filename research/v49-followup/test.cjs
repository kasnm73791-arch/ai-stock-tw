'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),path=require('node:path'),fs=require('node:fs'),Z=require('./frozen-simulator.cjs'),O=require('../v49-volume-add/simulator.cjs'),E=require('../v44-regime-review/engine.cjs'),S=require('../v49-volume-add/signals.cjs');
const cfg={fee:.001425,tax:.003,slip:.001};
function fixture(n=90){
 const dates=Array.from({length:n},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10)),id='上市:1234',newId='上市:2345';
 const prices=dates.map((_,i)=>i<28?100:i<=30?115:104),
 quotes=dates.map((d,i)=>new Map([[id,[i,prices[i],prices[i],prices[i],prices[i],100000]],[newId,[i,100,100,100,100,100000]]]));
 const signals=dates.map((d,i)=>({breadth:.6,scale:1,picks:[{id:i<84?id:newId,p:i<84?prices[i]:100,weight:.02}]}));
 const targets=new Map(dates.map((d,i)=>[i,{targetA:.5,targetC:.5,sourceThrough:dates[i-1]??null,date:d,reason:'fixture'}]));
 return {db:{dates,quotes},act:{byDate:new Map()},signals,targets};
}
test('Freeze is exactly original before cutoff; trailing C and rotation A sell, no new name or add',()=>{
 const f=fixture();let first,last,atCut;
 const orig=O.simulate(E,f.db,f.act,f.signals,25,30,60,cfg,'V45',f.targets,'A');
 const z=Z.simulate(E,f.db,f.act,f.signals,25,89,60,cfg,'V45',f.targets,'A',S.POLICY,30,(i,x)=>{if(i===30)first=x;last=x;});
 Z.simulate(E,f.db,f.act,f.signals,25,30,60,cfg,'V45',f.targets,'A',S.POLICY,30,(_,x)=>atCut=x);
 assert.deepEqual(z.curve.slice(0,6),orig.curve);assert.deepEqual(first,atCut);
 assert.equal(first.lots.length,2);assert.equal(last.lots.length,0);assert.ok(z.orders.some(x=>x.leg==='C'&&x.reason==='移動停利'));assert.ok(z.orders.some(x=>x.leg==='A'&&x.reason==='換股'));
 assert.ok(z.orders.every(x=>x.id==='上市:1234'));assert.ok(z.orders.every(x=>x.date<=first.date||!['買進','加碼'].includes(x.reason)));
});
test('Saved five groups: immutable original snapshot, 95 legs/10 names, exact analogue and unresolved counts',()=>{
 const out=process.env.V49_FOLLOWUP_OUTPUT||path.join(__dirname,'outputs'),read=name=>JSON.parse(fs.readFileSync(path.join(out,name))),r=read('report.json'),snap=read('snapshot.json');
 const baseline=require('../v49-volume-add/outputs/summary.json');
 assert.equal(r.cutoff,'2026-12-18');assert.equal(r.sessionsSinceCutoff,0);assert.equal(r.verification.normalizedMatches,36);
 for(const [i,g] of ['A','B','C','D','E'].entries()){
  const s=snap.groups[i],q=r.current[i],h=read('history-'+g+'.json'),x=r.exactDailyStats[g],m=baseline.rows[i].costs[0].periods.m6;
  assert.equal(s.group,g);assert.equal(s.snapshot.lots.length,19);assert.equal(new Set(s.snapshot.lots.map(h=>h.id)).size,10);
  assert.deepEqual(s.snapshot,q.snapshot);assert.ok(Math.abs(s.first.pnl-m.pnl)<1e-6);assert.equal(s.snapshot.closedTrades.length,35);
  assert.equal(x.screenedWindows,362);assert.equal(h.grid.length,18);assert.equal(h.exactDaily.length,x.comparable);assert.equal(x.finished+x.unresolved,x.comparable);
  assert.ok(h.exactDaily.every(v=>v.first.pnl<0&&v.first.closedPnl<0&&v.first.livePnl>0&&v.cutoff<r.cutoff));
  assert.equal(h.exactDaily.filter(v=>v.allClosed&&v.allClosed.pnl>0).length,x.positive);
  assert.equal(h.exactDaily.filter(v=>v.allClosed).length,x.finished);
 }
 assert.equal(r.exactDailyStats.C.positive,25);assert.equal(r.exactDailyStats.C.finished,30);assert.equal(r.exactDailyStats.C.unresolved,15);
});
