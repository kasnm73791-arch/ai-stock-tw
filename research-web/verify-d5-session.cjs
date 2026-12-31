'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const day=Object.keys(read('data/v03/history.json').days).sort().at(-1),s=read('data/v40-d5/status.json'),v=read('data/v40-d5/latest.json');
if(process.env.EXPECTED_SESSION)assert.equal(day,process.env.EXPECTED_SESSION);
assert.equal(s.ok,true,s.reason);assert.equal(s.date,day);assert.equal(s.requested,day);
const R=require('./v40-d5-retention.cjs');if(day>=R.DISTRIBUTION_FROM){assert.equal(s.ruleRevision,R.RULE_REVISION);assert.equal(v.strategy.ruleRevision,R.RULE_REVISION);assert.equal(v.strategy.distribution.enabled,true);assert.equal(v.strategy.distribution.signalFrom,R.DISTRIBUTION_FROM);for(const z of v.strategy.distribution.signals){assert.equal(z.date,day);assert(v.paper.positions.some(h=>h.id===z.id&&h.pending==='量價背離'));}}
assert.equal(v.date,day);assert.equal(v.version,'4.0');assert.equal(v.strategyId,'D5_NATIVE');assert.equal(v.complete,true);assert.equal(v.paperOnly,true);assert.equal(v.source.actionsThrough,day);
assert(v.ranks.length<=10&&v.ranks.every(r=>/^上市:\d{4}$/.test(r.id)));
assert.equal(read('data/v40-d5/journal/'+day+'.json').date,day);
assert.equal(v.paper.authorizedAfter,'2026-12-20');assert.equal(v.paper.start,'2026-12-21');assert.equal(v.paper.replay.from,'2026-12-21');assert.equal(v.lotPaper.replay.through,'2026-12-30');assert(!v.paper.start||v.paper.start>v.paper.authorizedAfter);
const l=v.lotPaper;assert.equal(l.mode,'D5_ONE_LOT');assert.equal(l.lotSize,1000);assert.equal(l.capitalLimit,null);assert.equal(l.start,v.paper.start);assert.equal(l.daily.length,v.paper.curve.length);assert(Math.abs(l.equity-l.contributed-l.pnl)<1e-5);
for(const [i,r] of l.daily.entries()){assert.equal(r.date,v.paper.curve[i].date);assert(r.date>l.authorizedAfter);assert.deepEqual(read('data/v40-d5/lot-journal/'+r.date+'.json'),{...r,orders:r.orders.map(({name,...o})=>o)});assert(r.orders.filter(x=>x.side==='buy').every(o=>o.qty===1000));}
console.log('V4.0 D5 accepted',day,'candidates',v.ranks.length,'paper sessions',v.paper.curve.length);

