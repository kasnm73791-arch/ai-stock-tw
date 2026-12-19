'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const ctx=vm.createContext({console,setTimeout});
vm.runInContext(script+'\n;globalThis.engine={regime,adaptiveGate,gates,contextAt,sectorContext,trackingSignal,prepare,compare,simulate,TYPES};',ctx);
const e=ctx.engine;
const bull={count:900,breadth:.57,median20:.03};
const mixed={count:900,breadth:.48,median20:.03};
const bear={count:900,breadth:.40,median20:-.03};
const x={p:104,m5:102,m20:100,m60:98,atr:2,r:59,dayret:1,ret5:.02,ret20:.10,turnover:3e7,contiguous:true,contiguous21:true,jumps:false,rise:true,vr:1.3,hist:.1,dif:1,priorHigh:103,volume:500000,sectorMedian:null};
test('graded market risk is deterministic and fails safely for insufficient coverage',()=>{
 assert.equal(e.regime(bull).allocation,1);
 assert.equal(e.regime(mixed).allocation,.4);
 assert.equal(e.regime(bear).allocation,0);
 assert.equal(e.regime({...bull,count:300}).allocation,0);
 assert.equal(e.regime({...bull,breadth:NaN}).allocation,0);
});
test('adaptive strategy checks both modes, rejects weak markets and chase',()=>{
 for (const mode of ['short','swing']){
  const candidate=e.adaptiveGate(x,mixed,mode);
  assert.equal(candidate.pass,true);
  assert.equal(candidate.contextCount,0);
  assert.equal(candidate.score,100);
  assert.equal(e.adaptiveGate(x,bear,mode).pass,false);
  assert.equal(e.adaptiveGate({...x,p:130},bull,mode).pass,false);
  assert.equal(e.adaptiveGate({...x,contiguous21:false},bull,mode).pass,false);
 }
});
test('market-free comparison marks ignored market, not a passed condition',()=>{
 const g=e.gates(x,bear,'short','relative');
 assert.equal(g.pass,true);assert.equal(g.score,5);assert.equal(g.total,5);assert.equal(g.parts[0][1],null);
});
test('optional context is dated and no missing information is presented as zero',()=>{
 const raw={context:{'2026-01-01':{'上市:1234':{sector:'測試',foreign:100,trust:-20,marginDelta:0,shortDelta:0}}}};
 assert.equal(e.contextAt(raw,'2026-01-01','上市:1234').foreign,100);
 assert.equal(e.contextAt(raw,'2026-01-02','上市:1234').foreign,undefined);
 assert.equal(e.adaptiveGate({...x,sectorMedian:.06,foreign:100,trust:50,marginDelta:0,shortDelta:0},bull,'short').contextCount,3);
 assert.equal(e.adaptiveGate({...x,sectorMedian:.06,foreign:-100,trust:-50,marginDelta:0,shortDelta:0},bull,'short').score<100,true);
});
test('neutral regime allocates at most 40% in a new cohort, bearish regime stays cash',()=>{
 const id='上市:1234',n=7;
 const quotes=Array.from({length:n},(_,i)=>new Map([[id,[i,100,101,99,100,10000]]]));
 const snapshot=m=>({market:m,candidates:{short:{adaptive:[id],adaptiveFixed:[id]}},atrById:{[id]:2}});
 const db={dates:Array.from({length:n},(_,i)=>String(i)),quotes,snapshots:Array.from({length:n},()=>snapshot(mixed))};
 const cfg={slots:1,fee:0,tax:0,slip:0};
 const a=e.simulate(db,'short','adaptive',1,6,cfg);
 assert.equal(a.trades,1);
 assert.ok(Math.abs(a.avgAllocation-1/3)<1e-9);
 db.snapshots=Array.from({length:n},()=>snapshot(bear));
 assert.equal(e.simulate(db,'short','adaptive',1,6,cfg).trades,0);
 assert.equal(e.simulate(db,'short','adaptive',1,6,cfg).ret,0);
});
test('adaptive trailing exit acts at following open, not a same-day fabricated price',()=>{
 const id='上市:1234',n=7,closes=[100,104,106,101,100,100,100];
 const quotes=closes.map((c,i)=>new Map([[id,[i,i===0?100:closes[i-1],Math.max(c,105),Math.min(c,99),c,10000]]]));
 const snap={market:bull,candidates:{short:{adaptive:[id],adaptiveFixed:[id]}},atrById:{[id]:2}};
 const db={dates:Array.from({length:n},(_,i)=>String(i)),quotes,snapshots:Array.from({length:n},()=>snap)};
 const r=e.simulate(db,'short','adaptive',1,6,{slots:1,fee:0,tax:0,slip:0});
 assert.equal(r.tradeLog[0].sell,'4');
 assert.match(r.tradeLog[0].reason,/ATR/);
 assert.ok(Math.abs(r.tradeLog[0].ret-.01)<1e-9);
});
test('adaptive checks intervening sessions after a flat day, without future signals',()=>{
 const id='上市:1234',n=8;
 const quotes=Array.from({length:n},(_,i)=>new Map([[id,[i,100,101,99,100,10000]]]));
 const db={dates:Array.from({length:n},(_,i)=>String(i)),quotes,snapshots:Array.from({length:n},(_,i)=>({market:bull,candidates:{short:{adaptive:i===1?[id]:[],adaptiveFixed:i===1?[id]:[]}},atrById:{[id]:2}}))};
 for(const type of ['adaptive','adaptiveFixed']){
  const r=e.simulate(db,'short',type,1,7,{slots:1,fee:0,tax:0,slip:0});
  assert.equal(r.trades,1);
  assert.equal(r.tradeLog[0].buy,'2');
 }
});
test('holding tracker uses pre-entry ATR, confirmed closes and moving high',()=>{
 const id='上市:1234',n=20,dates=Array.from({length:n},(_,i)=>String(i));
 const values=[...Array(16).fill(100),100,108,104,103];
 const bars=values.map((v,i)=>[i,v,v+1,v-1,v,10000]);
 const db={dates,book:new Map([[id,{bars}]])};
 const r=e.trackingSignal(db,{id,date:'16',price:100,mode:'short'});
 assert.equal(r.available,true);assert.equal(r.peak,108);assert.equal(r.stop,104);
 assert.equal(r.alert,true);assert.match(r.reason,/ATR/);
});
test('holding tracker does not invent ATR or history when entry is outside data',()=>{
 const id='上市:1234',db={dates:['0'],book:new Map([[id,{bars:[[0,100,101,99,100,50000]]}]])};
 assert.equal(e.trackingSignal(db,{id,date:'0',price:100,mode:'short'}).available,false);
 assert.equal(e.trackingSignal(db,{id,date:'not-in-history',price:100,mode:'short'}).available,false);
});
test('integrated prep and all comparisons produce finite values',async()=>{
 const fixture={version:3,complete:true,days:{}};
 const date=new Date("2025-01-02T00:00:00Z");
 for(let i=0;i<100;date.setUTCDate(date.getUTCDate()+1)){
  if([0,6].includes(date.getUTCDay()))continue;
  const rows=[];
  for(let j=0;j<520;j++){
   const close=(50+j%23)*(1+(j<280?.0010:-.0012))**i*(1+.012*Math.sin(i/5+j));
   const open=close*(1-.002*Math.cos(i+j));
   rows.push([String(1000+j),"測試股"+j,j<300?"上市":"上櫃",open,Math.max(open,close)*1.013,Math.min(open,close)*.988,close,900000+(j%50)*10000]);
  }
  fixture.days[date.toISOString().slice(0,10)]=rows;i++;
 }
 const db=await e.prepare(fixture);
 assert.equal(db.dates.length,100);
 assert.equal(db.latestFeatures.length,520);
 for (const mode of ['short','swing'])for(const scope of ['all','early','recent']){
  const result=e.compare(db,mode,scope);
  assert.equal(Object.keys(result.strategies).length,Object.keys(e.TYPES).length);
  for(const s of Object.values(result.strategies)){
   assert.ok(Number.isFinite(s.ret));
   assert.ok(s.equity.every(Number.isFinite));
   assert.ok(s.dd<=0&&s.avgAllocation>=0&&s.avgAllocation<=1);
  }
 }
});
