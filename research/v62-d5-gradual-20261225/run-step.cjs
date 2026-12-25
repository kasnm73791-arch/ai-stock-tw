'use strict';
// Research-only: no production writes, networks, notification, or brokerage.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),Module=require('node:module');
const root=path.resolve(process.argv[2]||'repo'),out=path.resolve(process.argv[3]||path.join(__dirname,'outputs')),prior=path.resolve(process.argv[4]||path.join(__dirname,'../v62-market-universe-20261225')),attackResults=path.resolve(process.argv[5]||path.join(__dirname,'../v62-d5-listed-20261225/reproduced'));
const {load}=require(path.join(prior,'run.cjs')),read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8')),lib=p=>require(path.join(root,'research-web/engine/research',p));
const C=lib('v40-integrated-validation/policy.cjs'),S=lib('v60-five-regimes/strategy.cjs'),E=lib('v44-regime-review/engine.cjs'),G=lib('v62-bear-reentry/reentry.cjs'),Original=lib('v61-loss-fuse/simulator.cjs'),V40=require(path.join(root,'compare_v40.cjs'));
const capital=1e6,assumptions=read('research-web/engine/base.json').assumptions,costs=C.costs(assumptions).slice(0,2),flowGroups=['FLOW','BULL_FLOW','STABLE'],DNative='V40_D5_NATIVE',DSignal='V40_D5_ATR';
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,'Patch anchor missing/nonunique '+a);return s.replace(a,b)};
function patchSimulator(){const file=path.join(root,'research-web/engine/research/v61-loss-fuse/simulator.cjs'),src=fs.readFileSync(file,'utf8');let s=src;
 s=replace(s,'const defensiveStop=',"const dCap=b=>b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8;\nconst defensiveStop=");
 s=replace(s,'trades=[],curve=[],trace=[]','trades=[],tradeMeta=[],curve=[],trace=[]');
 s=replace(s,"defensive=d.state!=='bull',rotate=", "defensive=d.state!=='bull',native=d.group==='V40_D5_NATIVE',rotate=");
 s=replace(s,'const risk=i<cool?0:eq/peak<=.96?.5:1;','const risk=i<cool?0:eq/peak<=(native?.94:.96)?.5:1;');
 s=replace(s,'trades.push(h.proceeds+h.entitlements-h.cost);pos.delete(id);','trades.push(h.proceeds+h.entitlements-h.cost);tradeMeta.push({id,entryDate:h.date,exitDate:date,reason:h.pending,group:h.group});pos.delete(id);');
 s=replace(s,'const cap=d.cap*risk;let room=Math.max(0,eq*cap-[...pos.values()].reduce((v,h)=>v+h.qty*(q.get(h.id)?.[1]||h.mark),0));','const cap=native?dCap(s.breadth):d.cap*risk;let room=Math.max(0,eq*cap-[...pos.values()].reduce((v,h)=>v+h.qty*(native?h.mark:(q.get(h.id)?.[1]||h.mark)),0));');
 s=replace(s,'if(d.cap>0&&risk&&(rotate||defensive||pos.size===0))','if(d.cap>0&&risk&&(rotate||!native&&(defensive||pos.size===0)))');
 s=replace(s,'pos.has(x.id)||sold.has(x.id)||x.entryAllowed===false','pos.has(x.id)||!native&&sold.has(x.id)||x.entryAllowed===false');
 s=replace(s,'const qty=Math.floor(Math.min(cash,room,budget)/(o*buy));','const maxBudget=native?eq*risk*Math.min(cap/10,.003/Math.max(.001,x.vol)):budget;\n   const qty=Math.floor(Math.min(cash,room,maxBudget)/(o*buy));');
 s=replace(s,'stop:(defensive?defensiveStop:bullStop)(o,x.atr*f),','stop:native?null:(defensive?defensiveStop:bullStop)(o,x.atr*f),native,group:d.group,');
 s=replace(s,'cap,cost,rank:x.originalRank','cap,cost,rank:x.originalRank,breadth:native?s.breadth:null,risk,weight:native?Math.min(cap/10,.003/Math.max(.001,x.vol)):null,budget:maxBudget');
 s=replace(s,'const v=atrAt(db,act,i,id);if(v!==null)h.stop=Math.max(h.stop,(h.defensive?defensiveStop:bullStop)(h.entry,v));','const v=h.native?null:atrAt(db,act,i,id);if(v!==null)h.stop=Math.max(h.stop,(h.defensive?defensiveStop:bullStop)(h.entry,v));');
 s=replace(s,'if(!h.defensive&&h.high>=h.entry*1.10)','if(!h.native&&!h.defensive&&h.high>=h.entry*1.10)');
 s=replace(s,"if(h.mark<=h.stop)h.pending='ATR停損';","if(!h.native&&h.mark<=h.stop)h.pending='ATR停損';");
 s=replace(s,'return {fuse:fuse?','return {tradeDetails:tradeMeta.map((t,i)=>({...t,pnl:trades[i]})),fuse:fuse?');

 // d.scale is separate from the strategy key: a haircut never restarts D5 rotation or exits on a policy key change.
 s=replace(s,'ledger=[],claims=[],settlements=[],trades=[],tradeMeta=[],curve=[],trace=[]','ledger=[],claims=[],settlements=[],trades=[],tradeMeta=[],curve=[],trace=[],trims=[]');
 s=replace(s,'const cap=native?dCap(s.breadth):d.cap*risk;let room=',`const scale=native?(d.scale??1):1,originalCap=native?dCap(s.breadth):null;
  const cap=native?originalCap*scale:d.cap*risk;
  // Proportional reduction to an exposure ceiling based on yesterday's equity and action-adjusted marks.
  // Open prices are execution only; no future close used. A blocked order stays invested, no borrowing.
  if(native&&scale<1){
   const gross=[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0);
   const frac=gross>0?Math.max(0,1-eq*cap/gross):0;
   if(frac>0)for(const [id,h] of pos){
    if(h.key!==k||h.pending)continue;
    const o=q.get(id)?.[1],available=Math.max(0,h.qty-h.locked.reduce((a,x)=>a+x.qty,0));
    const wanted=Math.min(available,Math.ceil(h.qty*frac));
    if(wanted<=0)continue;
    if(!o||o/h.mark<=.905){blocked++;trims.push({date,id,kind:'blocked',wanted,scale,cap});continue;}
    const net=wanted*o*sell;
    cash+=net;h.proceeds+=net;h.qty-=wanted;
    const done=h.qty<1e-8;
    trims.push({date,id,kind:'trim',qty:wanted,price:o,net,scale,cap,done});
    if(done){h.tradeIndex=trades.length;trades.push(h.proceeds+h.entitlements-h.cost);
      tradeMeta.push({id,entryDate:h.date,exitDate:date,reason:'震盪減碼全出',group:h.group});
      pos.delete(id);sold.add(id);reasons['震盪減碼全出']=(reasons['震盪減碼全出']||0)+1;}
   }
  }
  let room=`);
 s=replace(s,'eq*risk*Math.min(cap/10,.003/Math.max(.001,x.vol))','eq*risk*Math.min(originalCap/10,.003/Math.max(.001,x.vol))*scale');
 s=replace(s,'weight:native?Math.min(cap/10,.003/Math.max(.001,x.vol)):null','weight:native?Math.min(originalCap/10,.003/Math.max(.001,x.vol))*scale:null,scale');
 s=replace(s,'horizon:d.horizon,cap});','horizon:d.horizon,cap,scale,originalCap});');

 s=replace(s,'lastKey=null,cool=0','lastKey=null,priorNativeScale=1,cool=0');
 s=replace(s,'const h=pos.get(id),z=applyAction(h,e);ledger.push(z);','const h=pos.get(id),oldQty=h.qty,z=applyAction(h,e);if(h.trimTarget!=null&&oldQty>0)h.trimTarget=Math.floor(h.trimTarget*h.qty/oldQty+1e-9);ledger.push(z);');
 s=replace(s,'const frac=gross>0?Math.max(0,1-eq*cap/gross):0;','const frac=gross>0?Math.max(0,1-eq*cap/gross):0;\n   const step=d.trimMode===\'step\',stepDown=step&&scale<(change?1:priorNativeScale);');
 s=replace(s,'if(frac>0)for(const [id,h] of pos){','if(step||frac>0)for(const [id,h] of pos){');
 s=replace(s,'const wanted=Math.min(available,Math.ceil(h.qty*frac));','if(stepDown)h.trimTarget=Math.floor(Math.min(h.qty,h.trimTarget??h.qty)*scale/(change?1:priorNativeScale));\n    const wanted=Math.min(available,step?Math.max(0,Math.ceil(h.qty-(h.trimTarget??h.qty))):Math.ceil(h.qty*frac));');
 s=replace(s,'  let room=Math.max(0,eq*cap-', '  if(!native||scale===1)for(const h of pos.values())delete h.trimTarget;\n  priorNativeScale=native?scale:1;\n  let room=Math.max(0,eq*cap-');
 s=replace(s,'return {tradeDetails:','return {trims,tradeDetails:');
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(s,file);return {U:m.exports,sourceSha:hash(src),patchedSha:hash(s)};}
const {U,sourceSha,patchedSha}=patchSimulator();
// Add observation-only fields to the original adjusted D simulator, with a strict per-run reconciliation.
function instrumentStandalone(){const file=path.join(root,'research-web/engine/research/v44-regime-review/engine.cjs'),original=fs.readFileSync(file,'utf8');let s=original;
 s=replace(s,'const pos=new Map(),trades=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];','const pos=new Map(),trades=[],tradeMeta=[],trace=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];');
 s=replace(s,'trades.push(pnl);pos.delete(id);sold.add(id);','trades.push(pnl);tradeMeta.push({id,entryDate:h.date,exitDate:date,group,reason:h.pending});pos.delete(id);sold.add(id);');
 s=replace(s,"orders.push({id:x.id,date,price:o,qty,reason:'買進'});","orders.push({id:x.id,date,price:o,qty,reason:'買進'});trace.push({id:x.id,date,signalDate:dates[i-1],kind:'BUY',state:'all',group:'D5_ALL',horizon,cap:cap(s.breadth),cost,rank:s.picks.findIndex(p=>p.id===x.id)+1});");
 s=replace(s,'return {entries,trades:trades.length,win:', 'return {trace,tradeDetails:tradeMeta.map((t,i)=>({...t,pnl:trades[i]})),entries,trades:trades.length,win:');
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(s,file);return {engine:m.exports,sha:hash(original),instrumentedSha:hash(s)};}
const standalone=instrumentStandalone();
function historyFor(db,act,signals,market,first,cfg){const h={};for(const s of S.TIERS){if(s==='extreme')continue;h[s]={};const candidates=(S.family(s)==='bull'?S.bull:S.defense).filter(c=>!S.proxy.has(c));for(const c of candidates){const z=Original.simulate(db,act,signals,S.shadow(market,c,s),first,db.hi,cfg),a=[],entries={};let prev=capital;for(const t of z.trace)entries[t.date]=(entries[t.date]??0)+1;for(let i=first;i<=db.hi;i++){const q=z.curve[i-first];a[i]={log:Math.log(q.eq/prev),entries:entries[q.date]??0,invested:q.invested};prev=q.eq;}h[s][c]=a;}}return h;}
function account(db,act,signals,dist,market,base,lo,cost,variant,engine=U){const cache=new Map(),shadowFor=(i,horizon)=>{const k=i+'|'+horizon;if(i>db.hi)return {curve:[],ledger:[],jumps:[]};if(!cache.has(k))cache.set(k,Original.simulate(db,act,signals,market.map(()=>({state:'bear',group:'PULLBACK',horizon,cap:.20})),i,db.hi,cost));return cache.get(k)};
 const gov=G.create(market,db.dates,lo,{window:'calendar',threshold:.5,horizon:10,shadowFor});
 const adapt={events:gov.events,daily:gov.daily,at(i,eq,curve,p){let z=gov.at(i,eq,curve,p);if(db.dates[i-1]>'2026-12-18'&&flowGroups.includes(z.group)&&dist[i-1].flowCovered<.6*dist[i-1].eligible)z={...z,state:'bear',group:'E',horizon:1,cap:0,reason:'法人資料覆蓋不足，暫停新增候選'};
 // Never override a locked account, defensive re-entry, or a non-bull market.
 if(z.state==='bull'&&z.cap>0&&['mild','strong'].includes(market[i-1].state)&&variant!=='V62')z={...z,group:variant,horizon:5,cap:variant===DNative?.8:z.cap,reason:'牛市固定V4.0 D5'};return z;}};
 return engine.simulate(db,act,signals,base,lo,db.hi,cost,adapt);}
const closeEnough=(a,b)=>a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b));
function audit(z,db,market,lo,variant){assert.equal(z.entries,z.trades+z.open);assert.equal(z.curve.length,db.hi-lo+1);assert(Math.abs(z.curve.at(-1).eq-capital-z.pnl)<1e-6);let peak=capital,dd=0;for(const q of z.curve){peak=Math.max(peak,q.eq);dd=Math.min(dd,q.eq/peak-1);}assert.equal(z.dd,dd);if(z.trace){assert.equal(z.trace.length,z.entries);assert(z.trace.every(t=>t.id.startsWith('上市:')&&t.signalDate<t.date));const byDate=new Map(db.dates.map((d,i)=>[d,i]));for(const t of z.trace){const i=byDate.get(t.date);assert.equal(t.signalDate,db.dates[i-1]);const state=market[i-1].state;if(variant!== 'V62'&&variant!=='D5_ALL'){if(t.group===DNative||t.group===DSignal)assert(['mild','strong'].includes(state));if(['extreme','unknown'].includes(state))assert.fail('New entry in cash state');}if(t.group===DNative){assert(t.cost<=t.budget+1e-6);assert(t.cap>=.1&&t.cap<=.8);assert(t.horizon===5);}if(variant!=='D5_ALL'&&t.state!=='bull')assert(t.cap<=.2+1e-9);}}
 if(z.fuse){for(const t of z.trace){const day=z.fuse.daily.find(d=>d.nextSession===t.date);assert(day&&!day.locked,'Locked new entry '+t.date);if(day.defensive)assert(t.group==='PULLBACK'&&t.horizon===10&&t.cap<=.2);}}
}
function summarize(z,db,market,lo){const regimes=Object.fromEntries([...S.TIERS,'unknown'].map(s=>[s,{sessions:0,pnl:0,entries:0,trades:0,wins:0,exposure:0}]));let p=capital;for(let i=0;i<z.curve.length;i++){const q=z.curve[i],r=regimes[market[lo+i-1].state];r.sessions++;r.pnl+=q.eq-p;r.exposure+=q.invested;p=q.eq;}for(const t of z.trace||[]){const i=db.dates.indexOf(t.date);regimes[market[i-1].state].entries++;}for(const t of z.tradeDetails||[]){const i=db.dates.indexOf(t.entryDate),r=regimes[market[i-1].state];r.trades++;r.wins+=+(t.pnl>0);}
 for(const r of Object.values(regimes)){r.meanInvested=r.sessions?r.exposure/r.sessions:null;r.win=r.trades?r.wins/r.trades:null;}
 assert(Math.abs(Object.values(regimes).reduce((a,b)=>a+b.pnl,0)-z.pnl)<1e-6);return {pnl:z.pnl,win:z.win,dd:z.dd,cagr:z.cagr,trades:z.trades,entries:z.entries,open:z.open,meanInvested:z.meanInvested,payoffRatio:z.payoffRatio,blocked:z.blocked,stale:z.stale,jumps:z.jumps.length,unresolved:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||e.cashClaim>0&&!e.payDate||e.fractionalDiscarded>1e-8).length,rotations:z.rotations??null,switches:z.switches??null,fuseEvents:z.fuse?.events.length??0,fuseDays:z.fuse?.daily.filter(d=>d.locked).length??0,regimes};}
function clean(z){return {curve:z.curve,trace:z.trace||[],trades:z.tradeDetails||[],ledger:z.ledger,jumps:z.jumps,events:z.fuse?.events||[],daily:(z.fuse?.daily||[]).map(q=>({signalDate:q.signalDate,nextSession:q.nextSession,state:q.state,raw:q.raw,locked:q.locked,defensive:q.defensive,watch:q.watch,event:q.event,rollingPnl:q.rolling?.pnl??null,shadowEligible:q.shadow?.eligible??null})),reasons:z.reasons};}

const bearState=s=>s==='weak'||s==='extreme';
const trimSchemes={
 STEP_LIGHT:[1,.90,.80],
 STEP_MEDIUM:[1,.80,.60],
 STEP_HEAVY:[1,.70,.40]
};
function scopedGovernor(){
 const file=path.join(root,'research-web/engine/research/v62-bear-reentry/reentry.cjs');
 let s=fs.readFileSync(file,'utf8');
 s=replace(s,'if(down)watch={date:m.date,from:prev.state,to:s};','if(down||i===lo)watch={date:m.date,from:prev?.state??s,to:s};');
 s=replace(s,'}else if(watch&&r.known&&r.pnl<0){','}else if(s===\'extreme\'||watch&&r.known&&r.pnl<0){');
 s=replace(s,'from:watch.from,to:s,downgradeDate:watch.date','from:watch?.from??prev?.state??s,to:s,downgradeDate:watch?.date??m.date');
 const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(s,file);return m.exports;
}
const Scoped=scopedGovernor();
function gradual(db,act,signals,dist,market,base,lo,cfg,scheme){
 const cache=new Map(),shadowFor=(i,horizon)=>{const k=i+'|'+horizon;if(i>db.hi)return {curve:[],ledger:[],jumps:[]};if(!cache.has(k))cache.set(k,Original.simulate(db,act,signals,market.map(()=>({state:'bear',group:'PULLBACK',horizon,cap:.20})),i,db.hi,cfg));return cache.get(k)};
 const events=[],daily=[];let governor=null,priorRangeScale=1;
 const adapt={events,daily,at(i,eq,curve,p){
  const m=market[i-1],state=m.state;let z,locked=false,defensive=false,source=null;const date=db.dates[i];
  if(bearState(state)){
   if(!governor)governor=Scoped.create(market,db.dates,lo,{window:'calendar',threshold:.5,horizon:10,shadowFor});
   const n=governor.events.length;z=governor.at(i,eq,curve,p);
   events.push(...governor.events.slice(n));source=governor.daily.at(-1);locked=source.locked;defensive=source.defensive;
   priorRangeScale=1;
  }else{
   if(governor){events.push({kind:'confirmed_exit_bear',signalDate:m.date,nextSession:date,state});governor=null;}
   if(['mild','strong','range'].includes(state)){
    if(state==='range'){
     const dd=-m.dd,step=dd>=.15?2:dd>=.10?1:0;
     priorRangeScale=Math.min(priorRangeScale,scheme[step]);
    }else priorRangeScale=1;
    z={state:'bull',group:DNative,horizon:5,cap:.8,scale:priorRangeScale,trimMode:'step',reason:state==='range'?'震盪期D組階梯減碼':'牛市D組完整原規則'};
   }else{priorRangeScale=1;z={state:'bear',group:'E',horizon:1,cap:0,reason:'未知現金'};}
  }
  if(m.date>'2026-12-18'&&flowGroups.includes(z.group)&&dist[i-1].flowCovered<.6*dist[i-1].eligible)z={...z,state:'bear',group:'E',horizon:1,cap:0,reason:'法人資料覆蓋不足'};
  daily.push({signalDate:m.date,nextSession:date,state,raw:m.raw,locked,defensive,scale:z.scale??null,dd:m.dd,watch:source?.watch??null,event:source?.event??null,rollingPnl:source?.rolling?.pnl??null,shadowEligible:source?.shadow?.eligible??null});
  return z;
 }};
 return U.simulate(db,act,signals,base,lo,db.hi,cfg,adapt);
}
function validate(z,db,market,lo,scheme){
 assert.equal(z.entries,z.trades+z.open);assert.equal(z.curve.length,db.hi-lo+1);assert(Math.abs(z.curve.at(-1).eq-capital-z.pnl)<1e-8);
 let peak=capital,dd=0,prior=1;const daily=new Map(z.fuse.daily.map(d=>[d.nextSession,d]));
 for(const q of z.curve){const d=daily.get(q.date);peak=Math.max(peak,q.eq);dd=Math.min(dd,q.eq/peak-1);
  if(['mild','strong'].includes(d.state)){assert.equal(q.group,DNative);assert.equal(q.scale,1);assert(!d.locked);}
  if(d.state==='range'){assert.equal(q.group,DNative);assert(scheme.includes(q.scale));assert(q.scale<=prior);assert(!d.locked);prior=q.scale;}else prior=1;
  if(bearState(d.state)){assert.notEqual(q.group,DNative);assert(q.cap<=.2);}
  if(['extreme','unknown'].includes(d.state)||d.locked)assert.equal(q.cap,0);
 }
 assert.equal(z.dd,dd);
 for(const t of z.trace){const d=daily.get(t.date);assert(t.id.startsWith('上市:'));assert(t.signalDate===d.signalDate);assert(!d.locked);assert(!['extreme','unknown'].includes(d.state));
  if(t.group===DNative){assert(['range','mild','strong'].includes(d.state));assert.equal(t.scale,d.scale);assert(t.cost<=t.budget+1e-6);assert.equal(t.horizon,5);}else{assert(bearState(d.state));assert(t.cap<=.2);}}
 for(const t of z.trims){const d=daily.get(t.date);assert(d.state==='range'&&d.scale<1);assert(t.id.startsWith('上市:'));}
 assert.equal(z.tradeDetails.length,z.trades);
}

function main(){const full=load(),{act,market,chips,coverage}=full,db={...full.db,quotes:full.db.quotes.map(q=>new Map([...q].filter(([id])=>id.startsWith('上市:'))))};assert(db.quotes.every(q=>q.size>500));fs.mkdirSync(out,{recursive:true});
 const periods={twoYear:db.dates.indexOf('2024-12-24'),halfYear:db.dates.indexOf('2026-06-24')},priorSummary=JSON.parse(fs.readFileSync(path.join(prior,'outputs/summary.json'),'utf8')),affected=new Set();for(const gap of coverage){const j=db.dates.indexOf(gap.date);for(let i=j+1;i<=j+5&&i<=db.hi;i++)affected.add(i)}
 console.log('Input dates',db.dates[db.lo],db.dates[db.hi], 'prior fund gate',coverage);const {signals,dist}=S.scan(db,act,market,chips,[]);for(const g of flowGroups)for(const i of affected)signals[g][i]={picks:[]};
 const momentum=E.scan(db,act);assert(momentum.slice(db.lo-1).every(s=>s.total>0&&s.picks.every(x=>x.id.startsWith('上市:'))));const attack=momentum.map(s=>({...s,picks:s.picks.map((x,i)=>({...x,originalRank:i+1,entryAllowed:true}))}));signals[DNative]=attack;signals[DSignal]=attack;
 // Baseline learning uses only V6.2 candidates and known prior days, with unchanged listed-only settings.
 const h=historyFor(db,act,signals,market,db.lo,costs[0]),base=S.choose(market,h,db.lo,'tech');

 const result={version:'D5-gradual-step-research',capital,sourceBase:'5321f6d058068287ad6d466d17dcd7dea3ab5a5f',prior:'9cfaf732d0cb51f681ab8d5d69456c16300e60f8',costs,coverage,sourceSha,patchedSha,schemes:trimSchemes,periods:Object.fromEntries(Object.entries(periods).map(([k,i])=>[k,{from:db.dates[i],to:db.dates[db.hi],sessions:db.hi-i+1}])),results:{},checks:[]};
 for(const cfg of costs)for(const [period,lo] of Object.entries(periods)){
  // Neutral D5 replay verifies that the new trim-cap engine has not changed the original bull rules.
  const constant=db.dates.map(()=>({state:'bull',group:DNative,horizon:5,cap:.8,scale:1})),control=U.simulate(db,act,signals,constant,lo,db.hi,cfg),old=standalone.engine.simulate(db,act,momentum,lo,db.hi,5,cfg,'D');
  for(const k of ['pnl','win','dd','entries','trades','open','meanInvested','payoffRatio','blocked','stale'])assert.equal(control[k],old[k],'Native exact '+k);
  assert.deepEqual(control.curve.map(q=>q.eq),old.curve.map(q=>q.eq));assert.equal(control.trims.length,0);result.checks.push({period,cost:cfg.id,kind:'native exact curve',sessions:control.curve.length});
  // Read-only reproduction of previous V6.2 and aggressive all-market controls (same market, data and costs).
  for(const variant of ['D5_ALL','V62','V40_D5_NATIVE']){
   const z=variant==='D5_ALL'?old:account(db,act,signals,dist,market,base,lo,cfg,variant);
   const prev=JSON.parse(fs.readFileSync(path.join(attackResults,variant+'-'+period+'-'+cfg.id+'.json'),'utf8'));
   for(const k of ['pnl','win','dd','entries','trades','open','meanInvested'])assert(closeEnough(z[k],prev.metrics[k]),variant+' '+k);
   assert.deepEqual(z.curve.map(q=>q.eq),prev.curve.map(q=>q.eq));
   const row=summarize(z,db,market,lo);const cut=z.curve.find(q=>q.date==='2026-06-23');
   if(cut){row.early=cut.eq-capital;row.late=z.pnl-row.early;}
   (result.results[variant]??={})[period]??={};result.results[variant][period][cfg.id]=row;
  }
  for(const [variant,scheme] of Object.entries(trimSchemes)){
   const z=gradual(db,act,signals,dist,market,base,lo,cfg,scheme);validate(z,db,market,lo,scheme);
   const row=summarize(z,db,market,lo);const cut=z.curve.find(q=>q.date==='2026-06-23');
   if(cut){row.early=cut.eq-capital;row.late=z.pnl-row.early;}
   row.trimTrades=z.trims.filter(t=>t.kind==='trim').length;row.trimProceeds=z.trims.reduce((a,t)=>a+(t.net??0),0);row.blockedTrims=z.trims.filter(t=>t.kind==='blocked').length;
   row.rangeDays=z.fuse.daily.filter(t=>t.state==='range').length;row.bearDays=z.fuse.daily.filter(t=>bearState(t.state)).length;row.bullDays=z.fuse.daily.filter(t=>['mild','strong'].includes(t.state)).length;
   (result.results[variant]??={})[period]??={};result.results[variant][period][cfg.id]=row;
   fs.writeFileSync(path.join(out,variant+'-'+period+'-'+cfg.id+'.json'),JSON.stringify({variant,period,cost:cfg.id,metrics:row,...clean(z),daily:z.fuse.daily,trims:z.trims})+'\n');
   if(cfg.id==='base'){
     const cut=db.dates.indexOf(period==='twoYear'?'2025-12-18':'2026-10-30'),short={...db,hi:cut};const t=gradual(short,act,signals,dist,market,base,lo,cfg,scheme);
     assert.deepEqual(t.curve,z.curve.slice(0,cut-lo+1));assert.deepEqual(t.trace,z.trace.filter(q=>q.date<=db.dates[cut]));assert.deepEqual(t.trims,z.trims.filter(q=>q.date<=db.dates[cut]));result.checks.push({variant,period,kind:'prefix',sessions:t.curve.length});
   }
   console.log(variant,period,cfg.id,JSON.stringify({pnl:row.pnl,win:row.win,dd:row.dd,early:row.early,late:row.late,trimTrades:row.trimTrades,fuseDays:row.fuseDays,unresolved:row.unresolved}));
  }
 }
 const ci=db.dates.indexOf('2026-10-30'),short={...db,dates:db.dates.slice(0,ci+1),quotes:db.quotes.slice(0,ci+1),hi:ci};assert.deepEqual(E.scan(short,act),momentum.slice(0,ci+1));result.checks.push({kind:'momentum truncated scan prefix',sessions:ci+1});
 const headers=['variant','period','cost','pnl','win','dd','early','late','trades','entries','open','meanInvested','unresolved','jumps','trimTrades','trimProceeds','blockedTrims','fuseDays','rangeDays','bearDays','bullDays'];
 const rows=[headers.join(',')];for(const [variant,pp] of Object.entries(result.results))for(const [period,cc] of Object.entries(pp))for(const [cost,z] of Object.entries(cc))rows.push(headers.map(k=>({variant,period,cost,...z})[k]??'').join(','));
 fs.writeFileSync(path.join(out,'comparison.csv'),'\ufeff'+rows.join('\n')+'\n');fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');console.log('PASS',JSON.stringify(result.checks));
}
if(require.main===module)main();
