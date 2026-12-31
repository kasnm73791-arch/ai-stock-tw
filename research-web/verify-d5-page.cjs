'use strict';
// Verify the actual Pages artifact against source snapshots, without needing live market data.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const site=process.argv[2]||'_site';
for(const p of ['v40-d5.html','v40-d5-ui.js','data/v40-d5/latest.json','data/v40-d5/status.json','data/v40-d5/backtest-one-lot.json'])assert.deepEqual(fs.readFileSync(path.join(site,p)),fs.readFileSync(p),'artifact mismatch '+p);
const read=p=>JSON.parse(fs.readFileSync(path.join(site,'data/v40-d5',p),'utf8'));
const v=read('latest.json'),s=read('status.json'),b=read('backtest-one-lot.json'),l=v.lotPaper;
assert.equal(v.strategyId,'D5_NATIVE');if(v.date>='2026-12-31'&&s.ok){assert.equal(v.strategy.ruleRevision,'D5_PV_20261231');assert.equal(s.ruleRevision,v.strategy.ruleRevision);assert.equal(v.strategy.distribution.enabled,true);assert.equal(v.strategy.distribution.signalFrom,'2026-12-31');}assert.equal(l.mode,'D5_ONE_LOT');assert.equal(l.lotSize,1000);assert.equal(l.capitalLimit,null);assert.equal(l.daily.length,v.paper.curve.length);assert.equal(l.start,v.paper.start);assert.equal(s.strategyId,'D5_NATIVE');
for(const [i,r] of l.daily.entries()){assert.equal(r.date,v.paper.curve[i].date);assert(r.date>l.authorizedAfter&&r.date<=v.date);assert(r.orders.filter(o=>o.side==='buy').every(o=>o.qty===1000));}
assert(Math.abs(l.daily.reduce((a,r)=>a+r.pnl,0)-l.pnl)<1e-5);assert(Math.abs(l.equity-l.contributed-l.pnl)<1e-5);assert.equal(b.mode,'D5_ONE_LOT_BACKTEST');assert.equal(b.lotSize,1000);assert.equal(b.days.length,b.total.sessions);
assert(Math.abs(b.days.reduce((a,r)=>a+r.pnl,0)-b.total.pnl)<1e-5);assert(Math.abs(b.total.pnl-b.early.pnl-b.half.pnl)<1e-5);assert(Math.abs(b.total.equity-b.total.contributed-b.total.pnl)<1e-5);
assert.match(fs.readFileSync(path.join(site,'v40-d5.html'),'utf8'),/id="backtestCal"/);
console.log('D5 Pages artifact verified',v.date,'live sessions',l.daily.length,'historical sessions',b.days.length,'status',s.ok?'verified':'withheld');


// Ensure the retired fixed-ten tab and its data are not in the published artifact.
assert.equal(l.start,'2026-12-21');assert.equal(l.authorizedAfter,'2026-12-20');assert.equal(l.replay.through,'2026-12-30');
assert(!/id="fixedCal"/.test(fs.readFileSync(path.join(site,'v40-d5.html'),'utf8')));
assert(!fs.existsSync(path.join(site,'data/v40-d5/fixed10-history.json')));
assert.deepEqual(read('holdings-baseline.json'),{schema:1,date:v.date,codes:l.positions.map(p=>p.id.slice(3))});
