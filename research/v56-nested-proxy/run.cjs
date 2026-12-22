'use strict';
// Reproduce the frozen daily-proxy experiment; no network, workflow, notification or trading.
/* An existing output directory is never overwritten. The checked-in result is the first run. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const C=require('../v40-integrated-validation/policy.cjs'),E=require('../v44-regime-review/engine.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),G=require('../v52-regime/regime.cjs'),R=require('../v52-regime/rank.cjs'),F=require('../v51-entry/signals.cjs'),D=require('../v53-dual-mode/signals.cjs'),P=require('../v55-unified/policy.cjs'),U=require('../v55-unified/simulator.cjs'),N=require('./simulator.cjs'),O=require('./overlay.cjs');
const root=path.resolve(__dirname,'../..'),out=process.argv[2],frozen=require('./verified/summary.json');
if(!out||fs.existsSync(out))throw Error('Supply a new output directory; never use a production path');
const read=p=>fs.readFileSync(path.join(root,p)),json=p=>JSON.parse(read(p));
const gitSha=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const quotePins=json('research/v49-volume-add/pins.json').quotes;
for(const [p,h] of Object.entries(frozen.hashes))if(!Object.hasOwn(quotePins,p))assert.equal(gitSha(read(p)),h,'Pinned dependency '+p);
const base=json('data/v40/backtest.json'),progress=json('data/v12/progress.json'),archive=json('data/v37/actions.json'),prior=json('research/v55-unified/verified/summary.json'),raw={};
for(const [p,h] of Object.entries(quotePins)){const b=read(p);assert.equal(gitSha(b),h.sourceSha,p);assert.equal(h.sourceSha,frozen.hashes[p]);const month=JSON.parse(b);assert.equal(Object.keys(month).length,h.days);for(const [d,r] of Object.entries(month)){assert.ok(!Object.hasOwn(raw,d));raw[d]=r}}
const db=C.buildDb(raw,new Set(progress.closed),base);for(const d of Object.keys(raw))delete raw[d];
const {dates,quotes,lo,hi}=db,recent=dates.indexOf('2026-06-18'),act=E.actions(archive,I.mergeTerms(json('research/v40-actions/terms.json'),json('research/v40-integrated-validation/supplement.json'),archive),dates);
assert.equal(dates.length,706);assert.equal(quotes.reduce((n,q)=>n+q.size,0),frozen.audit.quoteRows);
const wide=R.scan(db,act),states=G.scan(db,act),feature=F.cached(db,act),original=wide.map((x,i)=>({...x,picks:G.select(x.picks,states[i],feature,i)})),defensive=D.scan(db,act,states),signals=Object.fromEntries(['A','B','D'].map(g=>[g,original.map((o,i)=>D.select(g,o,defensive[i],states[i],dates[i],null,null))]));
const structure=P.structures(db,states),policy=P.policies(states,structure,{},'B'),overlay=O.cached(db,act);
const periods=[['full',lo],['calendar6m',recent]],costs=C.costs(base.assumptions).slice(0,2),rows=[],curves={};
const audit={quoteRows:quotes.reduce((n,q)=>n+q.size,0),quoteMonths:Object.keys(quotePins).length,rawBlobPins:Object.keys(quotePins).length,archiveRows:archive.rows.length,bars:dates.length,baselineChecks:0,prefixChecks:0,variantChecks:0,gateCoverage:{}};
const fields=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale','addCount','realized'];
const close=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
function verify(z,e,label){for(const k of fields){assert.ok(close(z[k],e[k]),label+' '+k+': '+z[k]+' != '+e[k]);audit.baselineChecks++}}
function summarize(z){const {entries,trades,win,payoffRatio,pnl,cagr,dd,meanInvested,open,addCount,addSpend,realized,blocked,stale,rotationDays,quality}=z;return {entries,trades,win,payoffRatio,pnl,cagr,dd,meanInvested,open,addCount,addSpend,realized,unrealized:pnl-realized,blocked,stale,rotationDays,jumps:z.jumps.length,quality,unresolvedActions:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length}}
for(const cfg of costs)for(const [period,start] of periods){
 const a=U.simulate(db,act,signals.A,start,hi,60,cfg,'E',states,feature,{});
 verify(a,prior.rows.find(r=>r.group==='A'&&r.period===period&&r.cost===cfg.id),'V55 fixed A');
 rows.push({group:'V55_A',period,cost:cfg.id,...summarize(a)});
 const b=U.simulate(db,act,signals,start,hi,60,cfg,'E',states,feature,{policy});
 verify(b,prior.rows.find(r=>r.group==='B'&&r.period===period&&r.cost===cfg.id),'V55 adaptive B');
 for(const variant of ['A','B','C','D']){
  const z=N.simulate(db,act,signals,start,hi,60,cfg,'E',states,feature,{policy,overlay,variant});
  if(variant==='A')verify(z,b,'patched baseline');
  for(const t of z.trace){assert.ok(t.signalDate<t.date);if(variant!=='A'&&t.kind==='BUY')assert.ok(overlay(dates.indexOf(t.signalDate),t.id).pass);if(variant==='D'&&t.kind.startsWith('ADD'))assert.ok(overlay(dates.indexOf(t.signalDate),t.id).pass);audit.variantChecks++}
  if(period==='full'){const end=recent-1,part=N.simulate(db,act,signals,start,end,60,cfg,'E',states,feature,{policy,overlay,variant});assert.deepEqual(part.curve,z.curve.slice(0,end-start+1));audit.prefixChecks++}
  rows.push({group:variant,period,cost:cfg.id,...summarize(z)});curves[[variant,period,cfg.id].join('|')]=z.curve;
 }
 console.log(cfg.id,period,'done')
}
let checked=0,passed=0;for(let i=lo-1;i<=hi;i++)for(const x of signals[policy[i].group][i].picks){if(x.entryAllowed!==false){checked++;if(overlay(i,x.id).pass)passed++}}
audit.gateCoverage={checked,passed};assert.deepEqual(audit,frozen.audit);
for(const [i,row] of rows.entries()){const ref=frozen.rows[i];assert.equal(row.group,ref.group);assert.equal(row.period,ref.period);assert.equal(row.cost,ref.cost);for(const k of Object.keys(row)){if(typeof row[k]==='number'||row[k]===null)assert.ok(close(row[k],ref[k]),'Frozen result mismatch: '+k);else assert.deepEqual(row[k],ref[k]);}}
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({...frozen,audit,rows},null,2)+'\n');fs.writeFileSync(path.join(out,'equity.json'),JSON.stringify(curves)+'\n');console.log('Verified original first run',audit);
