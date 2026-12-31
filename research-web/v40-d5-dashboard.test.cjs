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
 assert.equal(x.paper.start,dates[lo]);assert.equal(x.paper.replay.from,'2026-12-21');assert(x.ranks.every(r=>r.id.startsWith('上市:')));
 const listed={...db,quotes:quotes.map(q=>new Map([...q].filter(([id])=>id.startsWith('上市:'))))},sig=E.scan(listed,act),z=E.simulate(listed,act,sig,lo,db.hi,5,cfg,'D');
 const trace=L.simulate(listed,act,sig,lo,db.hi,5,cfg,'D'),{allOrders,...native}=trace;assert.deepEqual(native,z);assert(allOrders.length>=z.orders.length);assert.equal(x.lotPaper.daily.length,z.curve.length);assert.equal(x.paper.pnl,z.pnl);assert.equal(x.paper.open,z.open);assert.equal(x.paper.trades,z.trades);assert.deepEqual(x.paper.curve.map(q=>q.equity),z.curve.map(q=>q.eq));
 const hi=lo-1,short={...db,hi,dates:dates.slice(0,hi+1),quotes:quotes.slice(0,hi+1)};
 const prefix=D.compute({db:short,act,names,cfg}).result;assert.equal(prefix.paper.start,null);assert.equal(prefix.paper.pnl,0);assert.equal(prefix.paper.orders.length,0);
 const mid=lo+3,partial=D.compute({db:{...db,hi:mid,dates:dates.slice(0,mid+1),quotes:quotes.slice(0,mid+1)},act,names,cfg}).result;assert.deepEqual(partial.lotPaper.daily,x.lotPaper.daily.slice(0,4));
});
const L=require('./v40-d5-lot.cjs');
test('one lot per native entry, no capital cap, no contributions counted as profit, sale and re-entry reuse cash',()=>{
 const id='上市:1234',other='上市:5678',dates=['2026-12-28','2026-12-29','2026-12-30','2026-12-31'];
 const quotes=[[100,200],[110,210],[120,220],[115,230]].map(([a,b],i)=>new Map([[id,[i,a,a,a,a,1e6]],[other,[i,b,b,b,b,1e6]]]));
 const orders=[{id,date:dates[0],qty:7,price:100,reason:'買進'},{id:other,date:dates[0],qty:15,price:200,reason:'買進'},{id,date:dates[2],qty:7,price:120,reason:'換股'},{id,date:dates[3],qty:4,price:115,reason:'買進'}];
 const inp={db:{dates,quotes},act:{byDate:new Map()},names:new Map(),cfg:{fee:0,slip:0,tax:0},start:0,hi:3,orders,after:D.AFTER};
 const p=L.replay(inp);assert.equal(p.contributed,300000);assert.deepEqual(p.daily.map(d=>d.pnl),[0,20000,20000,10000]);
 assert.equal(p.pnl,50000);assert.equal(p.realized,20000);assert.equal(p.unrealized,30000);assert.equal(p.daily[0].orders[0].qty,1000);assert.equal(p.daily[2].orders[0].qty,1000);assert.equal(p.positions.length,2);
 assert.deepEqual(L.replay({...inp,hi:1,orders:orders.slice(0,2)}).daily,p.daily.slice(0,2));
 const f=L.replay({...inp,cfg:{fee:.001425,tax:.003,slip:.001}});assert(f.daily[0].pnl<0);assert(f.contributed>300000);assert(Math.abs(f.equity-f.contributed-f.pnl)<1e-6);
});
test('dividend marked once as claim, settlement is not a new profit',()=>{
 const id='上市:1234',dates=['2026-12-28','2026-12-29','2026-12-30'],quotes=[100,95,95].map((p,i)=>new Map([[id,[i,p,p,p,p,1e6]]]));
 const e={id,date:dates[1],kind:'cash',ratio:1,cash:5,factor:.95,quality:'verified',payDate:dates[2]};
 const p=L.replay({db:{dates,quotes},act:{byDate:new Map([[dates[1],new Map([[id,e]])]])},names:new Map(),cfg:{fee:0,tax:0,slip:0},start:0,hi:2,orders:[{id,date:dates[0],qty:10,price:100,reason:'買進'}],after:D.AFTER});
 assert.deepEqual(p.daily.map(x=>x.pnl),[0,0,0]);assert.equal(p.daily[1].receivable,5000);assert.equal(p.daily[2].cash,5000);assert.equal(p.daily[2].receivable,0);
});


test('rank advice follows native D5 account, not just daily ranks; stale or mismatched data suppresses signals',()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const nodes=new Map(),doc={getElementById(id){if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',addEventListener(){},querySelectorAll(){return []}});return nodes.get(id)},addEventListener(){}};
 // The actual browser script is loaded, with only startup network/timers stubbed.
 const ctx=vm.createContext({document:doc,setInterval(){},fetch:()=>new Promise(()=>{})});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../v40-d5-ui.js'),'utf8'),ctx);
 const advice=vm.runInContext('rankAdvice',ctx);
 const date='2026-12-30',start='2026-12-21',h=id=>({id:'上市:'+id,name:id,pending:null,nextExit:null}),r=id=>({...h(id),weight:.02});
 const v={date,version:'4.0',strategyId:'D5_NATIVE',complete:true,paperOnly:true,source:{actionsThrough:date},strategy:{group:'D',horizon:5,rotationNext:false,locked:false,nextRisk:1},paper:{start,curve:[{date}],positions:[h('1234'),h('5678')]},lotPaper:{start,mode:'D5_ONE_LOT',reference:'D5_NATIVE',paperOnly:true,daily:[{date}],positions:[h('1234'),h('5678')]},ranks:[r('1234'),r('9999')]};
 const st={strategyId:'D5_NATIVE',ok:true,date,requested:date},labels=(v,st)=>Array.from(advice(v,st).rows,x=>x.label);
 assert.deepEqual(labels(v,st),['續抱','等待']);
 v.strategy.rotationNext=true;v.paper.positions[1].nextExit='換股';
 assert.deepEqual(labels(v,st),['續抱','買進候選']);
 assert.equal(advice(v,st).exits[0].id,'上市:5678');
 v.paper.positions[0].nextExit='組合保護';v.strategy.locked=true;v.strategy.nextRisk=0;
 assert.deepEqual(labels(v,st),['賣出','等待']);
 assert.deepEqual(labels(v,{...st,ok:false}),['待確認','待確認']);
 assert.deepEqual(labels(v,{...st,requested:'2026-12-31'}),['待確認','待確認']);
 v.lotPaper.daily[0].date='2026-12-29';assert.deepEqual(labels(v,st),['待確認','待確認']);
});

test('forward-only Top20 retention: prior trades and ledgers exact, rank 11 held, rank 21 exits, only Top10 enters; protection overrides',()=>{
 const R=require('./v40-d5-retention.cjs'),ids=Array.from({length:25},(_,i)=>'上市:'+String(2000+i));
 const dates=['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-04','2027-01-05','2027-01-06','2027-01-07','2027-01-08'];
 const quotes=dates.map((d,i)=>new Map(ids.map(id=>[id,[i,100,100,100,100,1e6]])));
 const ranks0=ids.slice(),ranks1=[...ids.slice(1,11),ids[0],...ids.slice(11)];
 const ranks2=[...ids.slice(3,13),ids[1],...ids.slice(13,22),ids[2],...ids.slice(22),ids[0]];
 const signal=order=>{const w=order.map(id=>({id,p:100,mom:.2,vol:.01,atr:2}));return {breadth:.8,scale:1,picks:w.slice(0,10),watch20:w.slice(0,20)};};
 const signals=dates.map((d,i)=>signal(i<5?ranks0:i<10?ranks1:ranks2));
 const db={dates,quotes},act={byDate:new Map()},cfg={slip:0,fee:0,tax:0},simulate=(fn,hi=12,q=quotes)=>fn({...db,quotes:q},act,signals,1,hi,5,cfg,'D');
 const orig=simulate(L.simulate),next=simulate(R.simulate),prefix=simulate(L.simulate,7);
 assert.deepEqual(next.curve.slice(0,prefix.curve.length),prefix.curve);
 assert.deepEqual(next.allOrders.filter(o=>o.date<='2026-12-31'),prefix.allOrders);
 assert(next.allOrders.some(o=>o.date===dates[6]&&o.id===ids[0]&&o.reason==='換股'),'pre-cutoff still Top10');
 assert(orig.allOrders.some(o=>o.date===dates[11]&&o.id===ids[1]&&o.reason==='換股'));
 assert(next.positions.some(h=>h.id===ids[1]),'rank 11 must be retained');
 assert(next.allOrders.some(o=>o.date===dates[11]&&o.id===ids[2]&&o.reason==='換股'),'rank 21 exits');
 assert(next.allOrders.filter(o=>o.date===dates[11]&&o.reason==='買進').every(o=>ranks2.slice(0,10).includes(o.id)));
 assert(next.positions.length<=10);
 assert.equal(R.retentionLimitNext('2026-12-30'),10);assert.equal(R.retentionLimitNext('2026-12-31'),20);
 const crash=quotes.map((q,i)=>i<9?q:new Map(ids.map(id=>[id,[i,70,70,70,70,1e6]])));
 const protectedResult=simulate(R.simulate,12,crash);
 assert(protectedResult.allOrders.some(o=>o.id===ids[1]&&o.reason==='組合保護'),'buffer cannot override portfolio protection');
});
