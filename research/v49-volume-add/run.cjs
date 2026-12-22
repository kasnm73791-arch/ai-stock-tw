'use strict';
// Research only; reproduce V4.5 with pinned inputs before comparing overlays.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const P=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),Z=require('./simulator.cjs'),S=require('./signals.cjs'),pins=require('./pins.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2],normalized=process.argv.includes('--normalized-cache');
if(!out||fs.existsSync(out))throw Error('Supply NEW output directory');
const bytes=p=>fs.readFileSync(path.join(root,p)),read=p=>JSON.parse(bytes(p));
const hash=(b,git=false)=>{const h=crypto.createHash('sha1');if(git)h.update('blob '+b.length+'\0');return h.update(b).digest('hex')};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
for(const [p,sha] of Object.entries(pins.inputs))assert.equal(hash(bytes(p),true),sha,'Pin '+p);
const raw={};let rawMatches=0,normalizedMatches=0;
for(const [p,v] of Object.entries(pins.quotes)){
 const buf=bytes(p),o=JSON.parse(buf);
 if(hash(buf,true)===v.sourceSha)rawMatches++;else if(!normalized)throw Error('Quote blob mismatch '+p);
 assert.equal(hash(norm(o)),v.normalizedSha,p+' normalized input fingerprint');normalizedMatches++;
 for(const [d,rows] of Object.entries(o)){assert.ok(!Object.hasOwn(raw,d),'Duplicate date '+d);raw[d]=rows}
}
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),prior=read('research/v45-recent-allocation/report.json'),saved=prior.rows.find(x=>x.group==='V45');
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base);
for(const d of Object.keys(raw))delete raw[d];
const details=I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive);
const costs=C.costs(base.assumptions),{lo,hi,dates}=db,groups=['A','B','C','D','E'],periods=prior.periods;
assert.equal(periods[0].start,lo);for(const p of periods){assert.equal(p.from,dates[p.start]);assert.equal(p.to,dates[hi]);assert.equal(p.sessions,hi-p.start+1);}
function prepare(d,end){
 const act=E.actions(archive,details,d.dates),sig=E.scan(d,act);
 if(sig.slice(lo-1,end).some(s=>s.total<500))throw Error('Insufficient universe');
 const a=P.simulate(E,d,act,sig,lo,end,60,costs[0],'A'),c=P.simulate(E,d,act,sig,lo,end,60,costs[0],'C'),targets=P.decisions(a.curve,c.curve,d.dates,lo,end);
 return {d,act,sig,targets,a,c};
}
console.log('Input verification complete:',rawMatches,'raw blobs,',normalizedMatches,'normalized month fingerprints; scanning market.');
const prep=prepare(db,hi);console.log('Market scan complete',db.dates.length,'sessions',archive.rows.length,'actions');
const same=(a,b)=>a===b||(typeof a==='number'&&typeof b==='number'&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
let sims=0,checks=0,rows=[],fullResults={};
function check(got,want,label){for(const k of Object.keys(want))assert.ok(same(got[k],want[k]),'Baseline mismatch '+label+' '+k+' '+JSON.stringify([got[k],want[k]]));checks++;}
function stats(z,s,e){
 const adds=z.orders.filter(o=>o.reason==='加碼');
 return {...C.compact(z,dates[s],dates[e],base.capital),synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,
 unverified:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,maxNames:z.maxNames,maxLots:z.maxLots,
 addCount:adds.length,addSpend:adds.reduce((a,o)=>a+o.cost,0),distinctAddNames:new Set(adds.map(o=>o.id)).size,
 candidateCount:z.addSignals.length,blockedReasons:z.addSignals.reduce((a,o)=>(a[o.reason]=(a[o.reason]||0)+1,a),{}),maxInvested:Math.max(...z.curve.map(d=>d.invested))};
}
function sim(g,s,e,cfg,p=prep,K=S.POLICY){sims++;const z=Z.simulate(E,p.d,p.act,p.sig,s,e,60,cfg,'V45',p.targets,g,K);return {z,m:stats(z,s,e)};}
function continuous(z,p){const i=p.start-lo,begin=i===0?base.capital:z.curve[i-1].eq,end=z.curve.at(-1).eq;let peak=begin,dd=0;for(const d of z.curve.slice(i)){peak=Math.max(peak,d.eq);dd=Math.min(dd,d.eq/peak-1)}return {pnl:end-begin,return:end/begin-1,dd,startEquity:begin,endEquity:end};}
for(const g of groups){
 const row={group:g,costs:[],rolling:[],mismatches:[]};
 for(const cfg of costs){
  const full=sim(g,lo,hi,cfg),cr={id:cfg.id,label:cfg.label,periods:{},continuous:{},full:full.m};
  for(const p of periods){
   const z=p.id==='full'?full:sim(g,p.start,hi,cfg);cr.periods[p.id]=z.m;cr.continuous[p.id]=continuous(full.z,p);
   if(g==='A'){const ref=saved.costs.find(c=>c.id===cfg.id);check(z.m,ref.periods[p.id],cfg.id+p.id);check(cr.continuous[p.id],ref.continuous[p.id],cfg.id+p.id+' continuous');}
  }
  cr.recent=cr.periods.q25;row.costs.push(cr);
  if(cfg.id==='base'){
   fullResults[g]=full.z;
   assert.ok(full.z.curve.every(d=>d.cash>=-.001&&Math.abs(d.eq-d.A-d.C-d.cash-d.receivable)<1e-6));
   assert.ok(full.z.addSignals.every(x=>x.sourceThrough<x.date));assert.equal(full.m.addCount,full.z.addSignals.filter(x=>x.reason==='filled').length);
   if(g==='A'){const old=P.simulate(E,db,prep.act,prep.sig,lo,hi,60,cfg,'V45',prep.targets);const {addSignals,...rest}=full.z;assert.deepEqual(rest,old,'Exact no-overlay reproduction');checks++;}
  }
 }
 for(const {length,step} of C.POLICY.windows){
  const windows=C.windows(lo,hi,length,step).map(([s,e])=>({from:dates[s],to:dates[e],base:sim(g,s,e,costs[0]).m,slip2:sim(g,s,e,costs[1]).m}));
  if(g==='A'){const ref=saved.rolling.find(x=>x.length===length);windows.forEach((w,i)=>{check(w.base,ref.windows[i].base,length+' base');check(w.slip2,ref.windows[i].slip2,length+' slip2')})}
  row.rolling.push({length,step,windows,summary:C.summarize(windows,C.POLICY)});
 }
 row.performance=C.grade(row,{...C.POLICY,maxDrawdown:.10});rows.push(row);console.log('Completed',g,JSON.stringify(row.costs[0].full));
}
// Sensitivity runs specified before execution: one-variable-at-a-time, not selected as winner.
const sensitivity=[];
for(const g of ['B','C','D','E'])for(const [name,value] of [['minGain',.03],['minGain',.10],['addFraction',.50],...(g==='B'?[]:[['lowVol',.50],['lowVol',.80]])]){
 const K={...S.POLICY,[name]:value};const {m}=sim(g,lo,hi,costs[0],prep,K);const recent=sim(g,periods.find(p=>p.id==='m6').start,hi,costs[0],prep,K).m;
 sensitivity.push({group:g,parameter:name,value,full:m,recent});}
const audits=[];
for(const cutoff of ['2025-12-16','2026-10-30']){
 const end=dates.indexOf(cutoff),short={...db,dates:dates.slice(0,end+1),quotes:db.quotes.slice(0,end+1),hi:end};
 assert.ok(end>lo);const p=prepare(short,end);
 assert.deepEqual(prep.sig.slice(0,end+1),p.sig,'Causal signal prefix');
 for(const key of ['a','c'])assert.deepEqual(prep[key].curve.slice(0,end-lo+1),p[key].curve,'Shadow prefix');
 for(let i=lo;i<=end;i++)assert.deepEqual(p.targets.get(i),prep.targets.get(i));
 for(const g of groups){
  const {z}=sim(g,lo,end,costs[0],p),f=fullResults[g];
  assert.deepEqual(f.curve.slice(0,end-lo+1),z.curve,g+' curve prefix');
  assert.deepEqual(f.orders.filter(o=>o.date<=cutoff),z.orders,g+' orders prefix');
  assert.deepEqual(f.addSignals.filter(o=>o.date<=cutoff),z.addSignals,g+' add signal prefix');
 }
 audits.push({cutoff,passed:true,groups});console.log('Passed truncated replay',cutoff);
}
const result={version:'49-volume-add',status:'historical-research-only',inputCommit:pins.inputCommit,inputVerification:{rawMatches,normalizedMatches,normalizedCache:normalized,verifiedOtherFiles:Object.keys(pins.inputs).length,archiveRows:archive.rows.length,warmupCovered:archive.start<=dates[0]},costs,capital:base.capital,periods,policy:S.POLICY,simulations:sims,baselineChecks:checks,prefixAudits:audits,rows,sensitivity};
fs.mkdirSync(out);
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result)+'\n');
const hdr=['group','cost','period','from','to','pnl','return','cagr','dd','trades','win','payoffRatio','meanInvested','maxInvested','addCount','addSpend','candidateCount','distinctAddNames','unverified','synthetic','continuousPnl','continuousDD'];
const csv=[hdr.join(',')];
for(const r of rows)for(const c of r.costs)for(const p of periods){const m=c.periods[p.id],n=c.continuous[p.id];csv.push([r.group,c.id,p.id,...hdr.slice(3,-2).map(k=>m[k]),n.pnl,n.dd].join(','));}
fs.writeFileSync(path.join(out,'comparison.csv'),'\ufeff'+csv.join('\r\n')+'\r\n');
for(const g of groups){const z=fullResults[g];fs.writeFileSync(path.join(out,g+'.json'),JSON.stringify(z)+'\n');}
const signalRows=['group,date,sourceThrough,id,leg,close,gain,volumeRatio,quiet,reason,price,qty,cost,abcTarget'];
for(const g of groups)for(const x of fullResults[g].addSignals)signalRows.push([g,x.date,x.sourceThrough,x.id,x.leg,x.close,x.gain,x.volumeRatio,x.quiet,x.reason,x.price??'',x.qty??'',x.cost??'',x.pattern?.target??''].join(','));
fs.writeFileSync(path.join(out,'add-signals.csv'),'\ufeff'+signalRows.join('\r\n')+'\r\n');
console.log('Done:',sims,'simulations,',checks,'baseline checks,',audits.length,'truncation audits');
