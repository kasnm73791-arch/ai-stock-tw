'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),E=require('./engine.cjs'),fixtures=require('./fixtures.json'),terms=require('./terms.json'),result=require('./comparison.json');
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,`${a} vs ${b}`);
const arc=rows=>({complete:true,start:'2024-12-18',end:'2026-12-18',rows});
for(const f of fixtures)test('Official case '+f.event.id+' '+f.event.date,()=>{
 const e=E.actions(arc([f.event]),terms).all.values().next().value;
 assert.equal(e.quality,'verified');near(f.prior.bar[4],e.previous);
 const h={qty:1000,mark:e.previous,entry:e.previous,high:e.previous,stop:e.previous*.9,line:e.previous*.92,cost:1000*e.previous};
 const z=E.applyAction(h,e);near(h.qty,1000*e.ratio);near(h.mark,e.reference);near(h.entry,e.reference);near(h.stop,e.reference*.9);near(h.cost,1000*e.previous);near(z.cashClaim,1000*e.cash);
 near(h.qty*e.reference+z.cashClaim,1000*e.previous,10);assert.ok(f.effective.bar[0]>f.prior.bar[0]);
});
const id='上市:1234',row=(i,p)=>[i,p,p,p,p,1e6],dates=['2025-01-02','2025-01-03','2025-01-06','2025-01-07','2025-01-08'];
const ev=(date,previous,reference,type='息',source='TWSE TWT49U')=>({id,date,previous,reference,factor:reference/previous,type,source});
const cfg={fee:0,tax:0,slip:0},sig=(p,pick=true)=>({breadth:1,scale:1,picks:pick?[{id,p,atr:1,vol:.02,weight:.05}]:[]});
function simple(prices){return {dates:dates.slice(0,prices.length),quotes:prices.map((v,i)=>new Map([[id,row(i,v)]]))}}
test('Cash dividend old holder; no cash before payment; realized PnL includes dividend once',()=>{
 const event=ev(dates[2],100,90),d={[dates[2]+'|'+id]:{ratio:1,cash:10,payDate:dates[3],source:'fixture'}},a=E.actions(arc([event]),d),db=simple([100,100,90,90,90]),s=[sig(100),sig(100,false),sig(90,false),sig(90,false)];
 const early=E.simulate(db,a,s,1,2,1,cfg,'A');near(early.receivable,3000);near(early.paid,0);near(early.pnl,0);assert.equal(early.trades,1);near(early.orders.at(-1).pnl,0);
 const late=E.simulate(db,a,s,1,4,1,cfg,'A');near(late.receivable,0);near(late.paid,3000);near(late.pnl,0);
});
test('Same-session buyer receives no historical dividend',()=>{
 const event=ev(dates[2],100,90),a=E.actions(arc([event])),db=simple([100,100,90,90]),s=[sig(100,false),sig(100),sig(90,false)];
 const z=E.simulate(db,a,s,1,3,1,cfg,'A');assert.equal(z.ledger.length,0);near(z.receivable,0);near(z.pnl,0);
});
test('Paid subscription does not create free shares',()=>{
 const a=E.actions(arc([ev(dates[2],100,90,'權')]),{[dates[2]+'|'+id]:{declineSubscription:true,source:'fixture'}}),h={qty:100,mark:100},z=E.applyAction(h,a.all.values().next().value);assert.equal(h.qty,100);assert.equal(z.cashClaim,0);
});
test('Bonus stock unavailable until delivery; partial exits leave entitlement open',()=>{
 const event=ev(dates[2],100,100/1.1,'權'),d={[dates[2]+'|'+id]:{ratio:1.1,cash:0,shareDate:dates[4],source:'fixture'}},a=E.actions(arc([event]),d),db=simple([100,100,100/1.1,100/1.1,100/1.1]),s=[sig(100),sig(100,false),sig(90,false),sig(90,false)];
 const early=E.simulate(db,a,s,1,3,1,cfg,'A');assert.equal(early.trades,0);assert.equal(early.positions[0].qty,30);assert.equal(early.positions[0].locked[0].qty,30);assert.equal(early.orders.at(-1).partial,true);
 const late=E.simulate(db,a,s,1,4,1,cfg,'A');assert.equal(late.trades,1);near(late.pnl,0);
});
test('Cash estimate is revised on settlement date only',()=>{
 const event=ev(dates[2],100,90),d={[dates[2]+'|'+id]:{ratio:1,cash:10,estimatedCash:true,payDate:dates[4],finalCash:12,finalCashKnown:dates[3],source:'fixture',finalCashSource:'fixture'}},a=E.actions(arc([event]),d),db=simple([100,100,90,90,90]),s=[sig(100),sig(100,false),sig(90,false),sig(90,false)];
 const early=E.simulate(db,a,s,1,3,1,cfg,'A');near(early.pnl,0);near(early.receivable,3000);
 const late=E.simulate(db,a,s,1,4,1,cfg,'A');near(late.pnl,600);near(late.paid,3600);near(late.settlements[0].delta,600);
});
test('Holiday event shifts to next session; strict refuses unresolved held rights',()=>{
 const event=ev('2025-01-04',100,80,'權'),a=E.actions(arc([event]),{},dates);assert.equal(a.shifted[0].to,dates[2]);assert.equal(a.byDate.get(dates[2]).get(id).announcedDate,'2025-01-04');
 const db=simple([100,100,80,80]),s=[sig(100),sig(100,false),sig(80,false)];assert.throws(()=>E.simulate(db,a,s,1,3,1,cfg,'A',{strict:true}),/Unverified held action/);
});
test('ATR adjusts only after split; future event cannot change prefix',()=>{
 const ds=Array.from({length:140},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
 const quotes=ds.map((d,i)=>{const p=i<130?100+i*.1:(100+i*.1)/10;return new Map([[id,[i,p*.99,p*1.01,p*.98,p,1e6]]])});
 const event=ev(ds[130],112.9,11.29,null,'TWSE TWTB8U'),a=E.actions(arc([event]),{},ds),empty=E.actions(arc([]),{},ds),db={dates:ds,quotes};
 assert.deepEqual(E.scan(db,a).slice(0,130),E.scan({dates:ds.slice(0,130),quotes:quotes.slice(0,130)},empty));assert.ok(E.atrAt(db,a,130,id)<1);assert.ok(E.atrAt(db,empty,130,id)>5);
});
test('Published replay checked 640 fields and 80 corrected scenarios',()=>{
 assert.equal(result.audit.baselineChecks,640);assert.equal(result.audit.prefixInvariant,true);assert.equal(result.audit.nonSession,19);
 assert.equal(result.audit.syntheticHeld.length,0);assert.equal(Object.values(result.strategies).flatMap(v=>Object.values(v)).flatMap(v=>Object.values(v)).flatMap(v=>Object.values(v)).length,80);
});
