'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const E=require('./engine/research/v44-regime-review/engine.cjs'),D=require('./v40-d5-dashboard.cjs');
test('native cooldown and reductions reproduce original thresholds without market policy',()=>{
 const a=[{eq:1000000,open:1},{eq:939000,open:1}];assert.equal(D.nextRisk(a,100).risk,.5);
 const b=[...a,{eq:899000,open:1}];assert.equal(D.nextRisk(b,100).risk,0);assert.equal(D.nextRisk(b,100).cooldownRemaining,10);
 assert.equal(D.nextRisk([...b,...Array.from({length:10},()=>({eq:899000,open:0}))],100).risk,.5);
});
test('synthetic forward and cutover: exact native E.simulate, prefix continuity, pure listed rank',()=>{
 const dates=Array.from({length:147},(_,i)=>new Date(Date.UTC(2026,7,10+i)).toISOString().slice(0,10)),names=new Map(),quotes=dates.map((d,i)=>new Map(Array.from({length:505},(_,k)=>{
  const id=(k===504?'上櫃:':'上市:')+String(1000+k),p=100+i*.2+(k%13)*.005*i;names.set(id,id);return [id,[i,p*(1-.005-(k%9)*.0002),p*1.01,p*.98,p,1e6]];
 })));
 const db={dates,quotes,hi:dates.length-1,lo:0},act={byDate:new Map()},cfg={slip:.001,fee:.001425,tax:.003};
 const x=D.compute({db,act,names,cfg}).result,lo=dates.findIndex(d=>d>D.AFTER);
 assert.equal(x.paper.start,dates[lo]);assert(x.ranks.every(r=>r.id.startsWith('上市:')));
 const listed={...db,quotes:quotes.map(q=>new Map([...q].filter(([id])=>id.startsWith('上市:'))))},sig=E.scan(listed,act),z=E.simulate(listed,act,sig,lo,db.hi,5,cfg,'D');
 assert.equal(x.paper.pnl,z.pnl);assert.equal(x.paper.open,z.open);assert.equal(x.paper.trades,z.trades);assert.deepEqual(x.paper.curve.map(q=>q.equity),z.curve.map(q=>q.eq));
 const hi=lo-1,short={...db,hi,dates:dates.slice(0,hi+1),quotes:quotes.slice(0,hi+1)};
 const prefix=D.compute({db:short,act,names,cfg}).result;assert.equal(prefix.paper.start,null);assert.equal(prefix.paper.pnl,0);assert.equal(prefix.paper.orders.length,0);
});
