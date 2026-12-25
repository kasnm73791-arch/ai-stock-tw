'use strict';
// Research only; no network, writes to production, orders or notifications.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),Module=require('node:module');
const root=path.resolve(process.argv[2]||'repo'),out=path.resolve(process.argv[3]||path.join(__dirname,'outputs')),prior=path.resolve(process.argv[4]||path.join(__dirname,'../v62-market-universe-20261225')),reference=path.resolve(process.argv[5]||path.join(__dirname,'../v62-d5-listed-20261225/reproduced'));
const {load}=require(path.join(prior,'run.cjs'));
const lib=p=>require(path.join(root,'research-web/engine/research',p)),C=lib('v40-integrated-validation/policy.cjs'),E=lib('v44-regime-review/engine.cjs'),G=lib('v62-bear-reentry/reentry.cjs');
const capital=1e6,costs=C.costs(JSON.parse(fs.readFileSync(path.join(root,'research-web/engine/base.json'),'utf8')).assumptions).slice(0,2);
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Patch anchor missing/nonunique '+a);return s.replace(a,b)};
const specs={
 BASE:{},
 WEAK20:{weak:'W20'},
 WEAK60:{weak:'W60'},
 PROFIT15:{profit:{activate:.15,retrace:.10}},
 PROFIT20:{profit:{activate:.20,retrace:.12}},
 EXTREME:{extreme:true},
 COMBINED:{weak:'W20',profit:{activate:.15,retrace:.10}},
 ALL:{weak:'W20',profit:{activate:.15,retrace:.10},extreme:true}
};
function instrument(){
 const file=path.join(root,'research-web/engine/research/v44-regime-review/engine.cjs'),src=fs.readFileSync(file,'utf8');let s=src;
 s=replace(s,'group,{strict=false}={})','group,{strict=false,weak=null,profit=null,gate=null}={})');
 s=replace(s,'const pos=new Map(),trades=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];','const pos=new Map(),trades=[],tradeMeta=[],trace=[],protectSignals=[],saleTrace=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];');
 s=replace(s,'events=act.byDate.get(date)||new Map(),sold=new Set();','events=act.byDate.get(date)||new Map(),sold=new Set(),protectSold=new Set();');
 s=replace(s,'const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;','const rotate=(i-lo)%horizon===0,halt=gate?gate.at(i):false,risk=halt||i<cool?0:eq/peak<=.94?.5:1;');
 s=replace(s,"if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;","if(!h.pending){h.pending=halt?'極端市場熔斷':!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;if(h.pending)h.pendingDate=dates[i-1];}");
 s=replace(s,'trades.push(pnl);pos.delete(id);sold.add(id);','trades.push(pnl);tradeMeta.push({id,entryDate:h.date,exitDate:date,signalDate:h.pendingDate??dates[i-1],reason:h.pending});pos.delete(id);sold.add(id);if([\'個股轉弱\',\'獲利保護\'].includes(h.pending))protectSold.add(id);');
 s=replace(s,"orders.push({id,date,price:o,qty:available,reason:h.pending,pnl,partial:!done,synthetic:!!h.synthetic});","orders.push({id,date,price:o,qty:available,reason:h.pending,pnl,partial:!done,synthetic:!!h.synthetic});saleTrace.push({id,date,entryDate:h.date,signalDate:h.pendingDate??dates[i-1],reason:h.pending,price:o,qty:available,partial:!done,pnl});");
 s=replace(s,"pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id))","pos.size>=10||pos.has(x.id)||protectSold.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id))");
 s=replace(s,"orders.push({id:x.id,date,price:o,qty,reason:'買進'});","orders.push({id:x.id,date,price:o,qty,reason:'買進'});trace.push({id:x.id,date,signalDate:dates[i-1],qty,price:o,cost,rank:s.picks.findIndex(y=>y.id===x.id)+1,breadth:s.breadth,risk});");
 s=replace(s,"if(h.line!=null&&h.mark<=h.line)h.pending='移動停利';","if(profit&&h.high>=h.entry*(1+profit.activate)&&h.mark<=h.high*(1-profit.retrace)){h.pending='獲利保護';h.pendingDate=date;protectSignals.push({id,date,entryDate:h.date,kind:h.pending,entry:h.entry,high:h.high,close:h.mark,activate:profit.activate,retrace:profit.retrace});}\n     else if(weak&&weak[i].has(id)){h.pending='個股轉弱';h.pendingDate=date;protectSignals.push({id,date,entryDate:h.date,kind:h.pending,...weak[i].get(id)});}\n     else if(h.line!=null&&h.mark<=h.line)h.pending='移動停利';");
 s=replace(s,'return {entries,trades:trades.length,win:','return {trace,saleTrace,protectSignals,tradeDetails:tradeMeta.map((t,i)=>({...t,pnl:trades[i]})),gate:gate?{events:gate.events,daily:gate.daily}:null,entries,trades:trades.length,win:');
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(s,file);
 return {engine:m.exports,sourceSha:hash(src),patchedSha:hash(s)};
}
const {engine,sourceSha,patchedSha}=instrument();
function weakness(db,act,market){
 const h=new Map(),out={W20:[],W60:[]};
 for(let i=0;i<db.dates.length;i++){
  const a20=new Map(),a60=new Map(),q=db.quotes[i],m=market[i],m0=market[i-10];
  for(const [id,e] of act.byDate.get(db.dates[i])||[]){const x=h.get(id);if(x)x.a=x.a.map(p=>p*e.factor);}
  for(const [id,b] of q){
   const p=b[4];let x=h.get(id);
   if(!x||x.i!==i-1||Math.abs(p/x.a.at(-1)-1)>.2){x={i:i-1,a:[],st20:0,st60:0};h.set(id,x);}
   x.i=i;x.a.push(p);if(x.a.length>60)x.a.shift();
   if(x.a.length<20){x.st20=x.st60=0;continue;}
   const ma20=x.a.slice(-20).reduce((a,b)=>a+b,0)/20,ma60=x.a.length===60?x.a.reduce((a,b)=>a+b,0)/60:null;
   x.st20=p<ma20?x.st20+1:0;x.st60=ma60!==null&&p<ma60?x.st60+1:0;
   if(!m0?.close||!m.close)continue;
   const rStock=p/x.a.at(-11)-1,rIndex=m.close/m0.close-1,relative=rStock-rIndex;
   const info={close:p,ma20,ma60,st20:x.st20,st60:x.st60,rStock,rIndex,relative};
   if(x.st20>=2&&relative<=-.05)a20.set(id,info);
   if(x.st60>=2&&relative<=-.05)a60.set(id,info);
  }
  out.W20.push(a20);out.W60.push(a60);
 }
 return out;
}
function gateFor(dates,market,shadowFor){
 let locked=false,trigger=null,paper=null;const events=[],daily=[];
 function at(i){
  const m=market[i-1],asof=dates[i-1],date=dates[i];let test=null,event=null;
  if(!locked&&m.state==='extreme'){locked=true;trigger=asof;paper=shadowFor(i);event='trigger';}
  else if(locked){test=G.assess(paper,asof,trigger,'calendar',.5);
   if(!['extreme','unknown'].includes(m.state)&&test.eligible){locked=false;event='recover';}}
  if(event)events.push({kind:event,signalDate:asof,nextSession:date,state:m.state,trigger,test});
  daily.push({date,signalDate:asof,state:m.state,locked,event,test});
  return locked;
 }
 return {at,events,daily};
}
function simulate(db,act,signals,market,weak,lo,cfg,spec){
 const gate=spec.extreme?gateFor(db.dates,market,i=>engine.simulate(db,act,signals,i,db.hi,5,cfg,'D')):null;
 return engine.simulate(db,act,signals,lo,db.hi,5,cfg,'D',{weak:spec.weak?weak[spec.weak]:null,profit:spec.profit??null,gate});
}
const near=(a,b)=>a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b));
function audit(z,db,market,lo,cfg,spec,signals){
 assert.equal(z.entries,z.trades+z.open);assert.equal(z.curve.length,db.hi-lo+1);assert.equal(z.trace.length,z.entries);assert.equal(z.tradeDetails.length,z.trades);
 let peak=capital,dd=0;for(const c of z.curve){peak=Math.max(peak,c.eq);dd=Math.min(dd,c.eq/peak-1);}
 assert.equal(z.dd,dd);assert(near(z.pnl,z.curve.at(-1).eq-capital));
 assert(near(z.win,z.tradeDetails.length?z.tradeDetails.filter(t=>t.pnl>0).length/z.tradeDetails.length:null));
 const ix=new Map(db.dates.map((d,i)=>[d,i])),daily=new Map((z.gate?.daily??[]).map(t=>[t.date,t]));
 for(const t of z.trace){const i=ix.get(t.date);assert(t.id.startsWith('上市:')&&t.signalDate===db.dates[i-1]);assert.equal((i-lo)%5,0);assert.equal(t.id,signals[i-1].picks[t.rank-1].id);assert(!daily.get(t.date)?.locked);}
 const purchases=new Set(z.trace.map(t=>t.date+'|'+t.id));
 for(const t of z.saleTrace){assert(t.id.startsWith('上市:')&&t.signalDate<t.date);if(!t.partial&&['個股轉弱','獲利保護'].includes(t.reason))assert(!purchases.has(t.date+'|'+t.id));}
 for(const t of z.protectSignals){if(t.kind==='個股轉弱'){assert(t.relative<=-.05);assert(spec.weak==='W20'?t.st20>=2&&t.close<t.ma20:t.st60>=2&&t.close<t.ma60);}else{assert(t.high>=t.entry*(1+t.activate)&&t.close<=t.high*(1-t.retrace));}}
}
function summary(z,market,db,lo){
 const reg={};let last=capital;for(let i=0;i<z.curve.length;i++){const s=market[i+lo-1].state,o=reg[s]??={sessions:0,pnl:0};o.sessions++;o.pnl+=z.curve[i].eq-last;last=z.curve[i].eq;}
 const cut=z.curve.find(q=>q.date==='2026-06-23');
 return {pnl:z.pnl,win:z.win,dd:z.dd,cagr:z.cagr,entries:z.entries,trades:z.trades,open:z.open,meanInvested:z.meanInvested,reasons:z.reasons,early:cut?cut.eq-capital:null,late:cut?z.pnl-(cut.eq-capital):null,weakSignals:z.protectSignals.filter(t=>t.kind==='個股轉弱').length,profitSignals:z.protectSignals.filter(t=>t.kind==='獲利保護').length,extremeDays:z.gate?.daily.filter(t=>t.state==='extreme').length??0,lockedDays:z.gate?.daily.filter(t=>t.locked).length??0,blocked:z.blocked,stale:z.stale,jumps:z.jumps.length,unresolved:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||e.cashClaim>0&&!e.payDate||e.fractionalDiscarded>1e-8).length,regimes:reg};
}
function syntheticGateTest(){
 const dates=Array.from({length:45},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
 const market=dates.map((date,i)=>({date,state:i<34?'extreme':'weak'}));
 const shadowFor=i=>({curve:dates.slice(i).map((date,j)=>({date,eq:1e6+j*10,open:1})),ledger:[],jumps:[]});
 const g=gateFor(dates,market,shadowFor);
 for(let i=1;i<dates.length;i++){const locked=g.at(i);if(i<=34)assert(locked);else assert(!locked);}
 assert.deepEqual(g.events.map(v=>v.kind),['trigger','recover']);
 assert(Date.parse(g.events[1].signalDate)-Date.parse(g.events[0].signalDate)>=30*86400000);
 return {test:'synthetic dates, not historical backtest',events:g.events};
}
function main(){
 const full=load(),{act,market}=full,db={...full.db,quotes:full.db.quotes.map(q=>new Map([...q].filter(([id])=>id.startsWith('上市:'))))};
 const momentum=E.scan(db,act);assert(momentum.slice(db.lo-1).every(s=>s.total>0&&s.picks.every(x=>x.id.startsWith('上市:'))));
 const weak=weakness(db,act,market);const periods={twoYear:db.dates.indexOf('2024-12-24'),halfYear:db.dates.indexOf('2026-06-24')};
 fs.mkdirSync(out,{recursive:true});const result={researchOnly:true,sourceBase:'5321f6d058068287ad6d466d17dcd7dea3ab5a5f',priorResearch:'0ed76b633466e7714e75e00e65d970e74c06ba09',sourceSha,patchedSha,capital,costs,specs,coverage:full.coverage,periods:Object.fromEntries(Object.entries(periods).map(([k,i])=>[k,{from:db.dates[i],to:db.dates[db.hi],sessions:db.hi-i+1,extremeSessions:market.slice(i-1,db.hi).filter(m=>m.state==='extreme').length}])),results:{},checks:[syntheticGateTest()]};
 const cutScan=db.dates.indexOf('2026-10-30'),shortScan={...db,dates:db.dates.slice(0,cutScan+1),quotes:db.quotes.slice(0,cutScan+1),hi:cutScan};
 assert.deepEqual(E.scan(shortScan,act),momentum.slice(0,cutScan+1));const ws=weakness(shortScan,act,market.slice(0,cutScan+1));for(const w of Object.keys(ws))assert.deepEqual(ws[w],weak[w].slice(0,cutScan+1));result.checks.push({kind:'strict truncated input scan and weakness',sessions:cutScan+1});
 for(const cfg of costs)for(const [period,lo] of Object.entries(periods)){
  let baseline=null,combo=null;
  for(const [variant,spec] of Object.entries(specs)){
   const z=simulate(db,act,momentum,market,weak,lo,cfg,spec);audit(z,db,market,lo,cfg,spec,momentum);const row=summary(z,market,db,lo);
   if(variant==='BASE'){
    const original=E.simulate(db,act,momentum,lo,db.hi,5,cfg,'D'),prev=JSON.parse(fs.readFileSync(path.join(reference,'D5_ALL-'+period+'-'+cfg.id+'.json'),'utf8'));
    for(const k of ['pnl','win','dd','entries','trades','open','meanInvested','payoffRatio','blocked','stale'])assert.equal(original[k],z[k],k);
    assert.deepEqual(original.curve,z.curve);assert.deepEqual(prev.curve,z.curve);assert(near(prev.metrics.pnl,z.pnl));baseline=z;result.checks.push({kind:'native exact original and previous research',period,cost:cfg.id,sessions:z.curve.length});
   }
   if(variant==='COMBINED')combo=z;
   if(variant==='EXTREME'&&result.periods[period].extremeSessions===0){assert.deepEqual(z.curve,baseline.curve);assert.deepEqual(z.trace,baseline.trace);}
   if(variant==='ALL'&&result.periods[period].extremeSessions===0){assert.deepEqual(z.curve,combo.curve);assert.deepEqual(z.trace,combo.trace);}
   if(variant!=='BASE'&&cfg.id==='base'){
    const cut=db.dates.indexOf(period==='twoYear'?'2025-12-18':'2026-10-30'),short={...db,hi:cut};const t=simulate(short,act,momentum,market,weak,lo,cfg,spec);
    assert.deepEqual(t.curve,z.curve.slice(0,cut-lo+1));assert.deepEqual(t.trace,z.trace.filter(q=>q.date<=db.dates[cut]));assert.deepEqual(t.protectSignals,z.protectSignals.filter(q=>q.date<=db.dates[cut]));assert.deepEqual(t.saleTrace,z.saleTrace.filter(q=>q.date<=db.dates[cut]));result.checks.push({kind:'prefix',period,variant,sessions:t.curve.length});
   }
   (result.results[variant]??={})[period]??={};result.results[variant][period][cfg.id]=row;
   fs.writeFileSync(path.join(out,variant+'-'+period+'-'+cfg.id+'.json'),JSON.stringify({variant,period,cost:cfg.id,metrics:row,...z})+'\n');
   console.log(variant,period,cfg.id,JSON.stringify(row));
  }
 }
 // Synthetic integration check on actual prices but intentionally injected market labels; NOT a historical scenario.
 const lo=periods.twoYear,b=JSON.parse(fs.readFileSync(path.join(out,'BASE-twoYear-base.json'),'utf8')),i=lo+b.curve.findIndex((q,j)=>j>=10&&q.open>0&&q.invested>.1);
 const mock=market.map((m,j)=>j>=i-1&&j<i+4?{...m,state:'extreme'}:m);
 const z=simulate(db,act,momentum,mock,weak,lo,costs[0],{extreme:true});
 assert(z.gate.events.some(e=>e.kind==='trigger'));assert(z.saleTrace.some(t=>t.reason==='極端市場熔斷'));audit(z,db,mock,lo,costs[0],{extreme:true},momentum);
 assert(z.gate.daily.filter(d=>d.locked).length>=5);result.checks.push({kind:'synthetic integration (actual quotes, artificial market labels; not historical performance)',trigger:db.dates[i],events:z.gate.events,sales:z.saleTrace.filter(t=>t.reason==='極端市場熔斷').length});
 const fields=['variant','period','cost','pnl','win','dd','early','late','trades','entries','open','meanInvested','weakSignals','profitSignals','lockedDays','unresolved','jumps'];
 const rows=[fields.join(',')];for(const [variant,pp] of Object.entries(result.results))for(const [period,cc] of Object.entries(pp))for(const [cost,z] of Object.entries(cc))rows.push(fields.map(k=>({variant,period,cost,...z})[k]??'').join(','));
 fs.writeFileSync(path.join(out,'comparison.csv'),rows.join('\n')+'\n');fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');console.log('PASS',result.checks.length);
}
if(require.main===module)main();
