'use strict';
// Node 22+. Independent research. Output path must not exist. No network/trading/production writes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const P=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),Y=require('../v47-capital-allocation/simulator.cjs'),Z=require('./simulator.cjs'),POLICY=require('../v46-response-experiment/policy.cjs'),CAP=require('./policy.cjs'),pins=require('./pins.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2],normalized=process.argv.includes('--normalized-cache');
if(!out||fs.existsSync(out))throw Error('Supply NEW output directory');
const bytes=p=>fs.readFileSync(path.join(root,p)),read=p=>JSON.parse(bytes(p));
const hash=(b,git=false)=>{const h=crypto.createHash('sha1');if(git)h.update('blob '+b.length+'\0');return h.update(b).digest('hex')};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
for(const [p,sha] of Object.entries(pins.inputs))assert.equal(hash(bytes(p),true),sha,'Pin '+p);
const raw={};let rawMatches=0,normalizedMatches=0;
for(const [p,v] of Object.entries(pins.quotes)){
 const buf=bytes(p),o=JSON.parse(buf);
 if(hash(buf,true)===v.sourceSha)rawMatches++;
 else if(!normalized)throw Error('Quote blob mismatch '+p+'; --normalized-cache only for independently verified name-stripped cache');
 assert.equal(hash(norm(o)),v.normalizedSha,p+' normalized input fingerprint');normalizedMatches++;
 for(const [d,rows] of Object.entries(o)){assert.ok(!Object.hasOwn(raw,d),'Duplicate date '+d);raw[d]=rows}
}
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),prior=read('research/v47-capital-allocation/outputs/summary.json');
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base);
for(const d of Object.keys(raw))delete raw[d];
const details=I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive);
const costs=C.costs(base.assumptions),{lo,hi,dates}=db,groups=['P30','P50','DYN','DYN_ADD','DYN_ADD_NEUTRAL'],periods=prior.periods;
assert.equal(periods[0].start,lo);for(const p of periods){assert.equal(p.from,dates[p.start]);assert.equal(p.to,dates[hi]);assert.equal(p.sessions,hi-p.start+1);}
function prepare(d,end){const act=E.actions(archive,details,d.dates),sig=E.scan(d,act);if(sig.slice(lo-1,end).some(s=>s.total<500))throw Error('Insufficient universe');
 const a=P.simulate(E,d,act,sig,lo,end,60,costs[0],'A'),c=P.simulate(E,d,act,sig,lo,end,60,costs[0],'C'),targets=P.decisions(a.curve,c.curve,d.dates,lo,end),guards=new Map();
 for(let i=lo;i<=end;i++){const n=i-lo,A=P.stats(a.curve,n,POLICY.riskGuardSessions),C=P.stats(c.curve,n,POLICY.riskGuardSessions);guards.set(i,{sourceThrough:n?d.dates[i-1]:null,trigger:!!(A&&C&&A.dd<=POLICY.riskGuardDD&&A.return<C.return-POLICY.riskGuardGap),A,C})}
 return {d,act,sig,targets,guards,a,c};}
const prep=prepare(db,hi);console.log('Loaded',db.dates.length,'sessions,',archive.rows.length,'action events');
const sim=(g,s,e,cfg,p=prep)=>g.startsWith('P')?Y.simulate(E,p.d,p.act,p.sig,s,e,60,cfg,Number(g.slice(1))/100,p.targets,p.guards):Z.simulate(E,p.d,p.act,p.sig,s,e,60,cfg,g,p.targets,p.guards);
function stats(z,s,e,g){const m=C.compact(z,dates[s],dates[e],base.capital),orders=z.orders;
 const gross=orders.reduce((a,o)=>a+o.qty*o.price,0),buys=orders.filter(o=>['買進','21日有限度轉入','續漲加倉'].includes(o.reason)),sells=orders.filter(o=>!['買進','21日有限度轉入','續漲加倉'].includes(o.reason));
 const cap=g.startsWith('P')?Number(g.slice(1))/100:null, maxInvested=Math.max(...z.curve.map(d=>d.invested)),averageCashFraction=z.curve.reduce((a,d)=>a+d.cash/d.eq,0)/z.curve.length;
 const adds=orders.filter(o=>o.reason==='續漲加倉');
 return {...m,addCount:adds.length,addSpend:adds.reduce((a,o)=>a+o.cost,0),addCandidateCount:z.addSignals?.length??0,highCapDays:z.regimes?.filter(x=>x.limit===CAP.high).length??null,capSwitches:z.regimes?.filter(x=>x.changed).length??null,maxInvested,averageCashFraction,sessionsCloseAboveCap:z.curve.filter(d=>d.invested>(cap??d.limit)+1e-8).length,capLimitedOrders:z.capAudit?.reduce((a,d)=>a+d.capLimited,0)??null,firstBuySpend:z.rotations[0].newSpendA+z.rotations[0].newSpendC,estimatedOpeningExposure:z.capAudit?.[0].grossAfter,synthetic:z.ledger.filter(x=>x.quality==='synthetic').length,unverified:z.ledger.filter(x=>!['verified','announcedTerms','declinedSubscription'].includes(x.quality)||(x.cashClaim>0&&!x.payDate)||x.fractionalDiscarded>1e-8).length,maxNames:z.maxNames,maxLots:z.maxLots,grossTurnoverNT:gross,grossTurnoverMultiple:gross/base.capital,buyOrders:buys.length,sellOrders:sells.length,overlayOrders:orders.filter(o=>['21日有限度轉出','21日有限度轉入','風險觸發減碼'].includes(o.reason)).length,overlayGrossNT:orders.filter(o=>['21日有限度轉出','21日有限度轉入','風險觸發減碼'].includes(o.reason)).reduce((a,o)=>a+o.qty*o.price,0),estimatedExecutionCosts:buys.reduce((a,o)=>a+o.qty*o.price*((1+z.cfg.slip)*(1+z.cfg.fee)-1),0)+sells.reduce((a,o)=>a+o.qty*o.price*(1-(1-z.cfg.slip)*(1-z.cfg.fee-z.cfg.tax)),0)};
}
const same=(a,b)=>a===b||(typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
let sims=0,checks=0,rows=[],fullResults={};
function run(g,s,e,cfg){const z=sim(g,s,e,cfg);z.cfg=cfg;sims++;return {z,m:stats(z,s,e,g)}}

function check(got,want,label){for(const k of Object.keys(want)){if(!same(got[k],want[k]))throw Error('Baseline mismatch '+label+' '+k+' '+JSON.stringify([got[k],want[k]]))}checks++}
function continuous(z,p){const k=p.start-lo,start=k===0?base.capital:z.curve[k-1].eq,end=z.curve.at(-1).eq;let peak=start,dd=0;for(const x of z.curve.slice(k)){peak=Math.max(peak,x.eq);dd=Math.min(dd,x.eq/peak-1)}return {pnl:end-start,return:end/start-1,dd,startEquity:start,endEquity:end}}
for(const g of groups){
 const row={group:g,costs:[],rolling:[],mismatches:[]};
 for(const cfg of costs){const full=run(g,lo,hi,cfg),cr={id:cfg.id,label:cfg.label,periods:{},continuous:{},full:full.m};
  for(const p of periods){const z=p.id==='full'?full:run(g,p.start,hi,cfg);cr.periods[p.id]=z.m;cr.continuous[p.id]=continuous(full.z,p);
   if(g.startsWith('P')){const ref=prior.rows.find(x=>x.group===g);check(z.m,ref.costs.find(c=>c.id===cfg.id).periods[p.id],cfg.id+p.id);
    check(cr.continuous[p.id],ref.costs.find(c=>c.id===cfg.id).continuous[p.id],cfg.id+p.id+' continuous');}}
  cr.recent=cr.periods.q25;row.costs.push(cr);
  if(cfg.id==='base'){fullResults[g]=full.z;assert.ok(full.z.curve.every(d=>d.cash>=-.001&&Math.abs(d.eq-d.A-d.C-d.cash-d.receivable)<1e-6));assert.ok((full.z.capAudit??[]).every(a=>a.grossNew===0||a.grossAfter<=a.grossCap+1e-6));}
 }
 for(const {length,step} of C.POLICY.windows){const windows=C.windows(lo,hi,length,step).map(([s,e])=>({from:dates[s],to:dates[e],base:run(g,s,e,costs[0]).m,slip2:run(g,s,e,costs[1]).m}));
  if(g.startsWith('P')){const saved=prior.rows.find(x=>x.group===g).rolling.find(x=>x.length===length);windows.forEach((w,i)=>{check(w.base,saved.windows[i].base,length+' base '+i);check(w.slip2,saved.windows[i].slip2,length+' slip2 '+i)})}
  row.rolling.push({length,step,windows,summary:C.summarize(windows,C.POLICY)});
 }
 row.performance=C.grade(row,{...C.POLICY,maxDrawdown:.10});rows.push(row);console.log('Completed',g,JSON.stringify(row.costs[0].full));
}
const audits=[];
for(const cutoff of ['2025-12-16','2026-10-30']){
 const end=dates.indexOf(cutoff),short={...db,dates:dates.slice(0,end+1),quotes:db.quotes.slice(0,end+1),hi:end};
 assert.ok(end>lo);const p=prepare(short,end);
 assert.deepEqual(prep.sig.slice(0,end+1),p.sig,'Causal signal prefix');
 for(const key of ['a','c'])assert.deepEqual(prep[key].curve.slice(0,end-lo+1),p[key].curve,'Shadow prefix');
 for(let i=lo;i<=end;i++){assert.deepEqual(p.targets.get(i),prep.targets.get(i));assert.deepEqual(p.guards.get(i),prep.guards.get(i));}
 for(const g of groups){const z=sim(g,lo,end,costs[0],p),f=fullResults[g];assert.deepEqual(f.curve.slice(0,end-lo+1),z.curve,g+' curve prefix');assert.deepEqual(f.orders.filter(o=>o.date<=cutoff),z.orders,g+' order prefix');assert.deepEqual((f.adjustments??[]).filter(o=>o.date<=cutoff),z.adjustments??[],g+' overlay prefix');assert.deepEqual((f.capAudit??[]).filter(o=>o.date<=cutoff),z.capAudit??[],g+' cap prefix');assert.deepEqual((f.regimes??[]).filter(o=>o.date<=cutoff),z.regimes??[],g+' regime prefix');assert.deepEqual((f.addSignals??[]).filter(o=>o.date<=cutoff),z.addSignals??[],g+' add signal prefix');}
 audits.push({cutoff,passed:true,groups,signalAndShadow:true});console.log('Passed truncated replay',cutoff);
}
const result={version:'48-trend-add',status:'historical-research-only',inputCommit:pins.inputCommit,baseBranch:pins.baseBranch,inputVerification:{rawMatches,normalizedMatches,normalizedCache:normalized,verifiedOtherFiles:Object.keys(pins.inputs).length,archiveRows:archive.rows.length,warmupCovered:archive.start<=dates[0],archiveStart:archive.start,warmupStart:dates[0]},costs,capital:base.capital,periods,policy:CAP,originalRiskPolicy:POLICY,priorPolicy:P.POLICY,simulations:sims,baselineChecks:checks,prefixAudits:audits,reviews:[...new Map([...prep.targets.values()].map(t=>[t.date,t])).values()],dailyGuards:[...prep.guards].map(([i,g])=>({date:dates[i],...g})),rows};
const hdr=['group','cost','period','from','to','pnl','return','cagr','dd','trades','win','payoffRatio','meanInvested','maxInvested','averageCashFraction','sessionsCloseAboveCap','capLimitedOrders','firstBuySpend','addCount','addSpend','addCandidateCount','highCapDays','capSwitches','grossTurnoverNT','overlayOrders','overlayGrossNT','estimatedExecutionCosts','unverified','synthetic','continuousPnl','continuousReturn','continuousDD'];
const csv=[hdr.join(',')];for(const r of rows)for(const c of r.costs)for(const p of periods){const m=c.periods[p.id],n=c.continuous[p.id];csv.push([r.group,c.id,p.id,m.from,m.to,m.pnl,m.return,m.cagr,m.dd,m.trades,m.win,m.payoffRatio,m.meanInvested,m.maxInvested,m.averageCashFraction,m.sessionsCloseAboveCap,m.capLimitedOrders,m.firstBuySpend,m.addCount,m.addSpend,m.addCandidateCount,m.highCapDays,m.capSwitches,m.grossTurnoverNT,m.overlayOrders,m.overlayGrossNT,m.estimatedExecutionCosts,m.unverified,m.synthetic,n.pnl,n.return,n.dd].join(','));}
fs.mkdirSync(out,{recursive:false});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result)+'\n');fs.writeFileSync(path.join(out,'comparison.csv'),'\ufeff'+csv.join('\r\n')+'\r\n');
for(const g of groups){const z=fullResults[g];fs.writeFileSync(path.join(out,g+'.json'),JSON.stringify({group:g,version:result.version,cfg:z.cfg,curve:z.curve,orders:z.orders,rotations:z.rotations,ledger:z.ledger,trades:z.tradesDetail,adjustments:z.adjustments,capAudit:z.capAudit??[],regimes:z.regimes??[],addSignals:z.addSignals??[]})+'\n');}
const add=['DYN_ADD','DYN_ADD_NEUTRAL'].flatMap(group=>fullResults[group].addSignals.map(x=>({group,...x}))),signalHeader=['group','date','sourceThrough','id','leg','gain','close','previousHigh','marketBreadth','limit','risk','guard','qty','cost','price','reason'];fs.writeFileSync(path.join(out,'add-signals.csv'),'\ufeff'+[signalHeader.join(','),...add.map(x=>signalHeader.map(k=>x[k]??'').join(','))].join('\r\n')+'\r\n');console.log('Done',sims,'strategy scenarios,',checks,'baseline comparisons,',audits.length,'prefix audits. Output',out);
