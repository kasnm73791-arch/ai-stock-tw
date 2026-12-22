'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const G=require('./signals.cjs'),S=require('./simulator.cjs'),E=require('../v44-regime-review/engine.cjs'),V=require('../../compare_v40.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs');
const pins=require('./input-pins.json'),quotePins=require('../v49-volume-add/pins.json').quotes;
const root=path.resolve(__dirname,'../..'),out=process.argv[2],normalized=process.argv.includes('--normalized-cache');
if(!out||fs.existsSync(out))throw Error('Supply NEW output directory (never production)');
const bytes=p=>fs.readFileSync(path.join(root,p)),read=p=>JSON.parse(bytes(p));
const hash=(b,git=false)=>{const h=crypto.createHash('sha1');if(git)h.update('blob '+b.length+'\0');return h.update(b).digest('hex')};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
for(const [p,sha] of Object.entries(pins.files))assert.equal(hash(bytes(p),true),sha,'Pin '+p);
const raw={};let rawMatches=0,normalizedMatches=0;
for(const [p,v] of Object.entries(quotePins)){
 const b=bytes(p),o=JSON.parse(b);if(hash(b,true)===v.sourceSha)rawMatches++;else assert.ok(normalized,'Quote blob mismatch '+p);
 assert.equal(hash(norm(o)),v.normalizedSha,p+' normalized fingerprint');normalizedMatches++;
 for(const [d,rows] of Object.entries(o)){assert.ok(!Object.hasOwn(raw,d));raw[d]=rows}
}
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),ctx=read('data/v07/context.json');
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base);
for(const d of Object.keys(raw))delete raw[d];
const {dates,quotes,lo,hi,cut}=db,calendarCut=dates.findIndex(d=>d>='2026-06-18'),act=E.actions(archive,I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),dates);
const rank=E.scan(db,act);assert.ok(rank.slice(lo-1,hi).every(r=>r.total>=500));
console.log('Adjusted ranking calculated',dates.length,'sessions');
const feature=G.cached(db,act);
// Prefix test: change future data by truncating and remove complete-file future corporate actions.
const end=lo+Math.floor((hi-lo)/2),prefix={dates:dates.slice(0,end+1),quotes:quotes.slice(0,end+1)};
const pAct=E.actions({...archive,rows:archive.rows.filter(x=>x.date<=dates[end])},I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),prefix.dates);
const pRank=E.scan(prefix,pAct);assert.deepEqual(pRank,rank.slice(0,end+1));
let prefixChecks=0;
for(let i=Math.max(0,lo-1);i<=end;i+=3)for(const x of rank[i].picks){
 assert.deepEqual(G.features(prefix,pAct,i,x.id),feature(i,x.id));prefixChecks++;
}
console.log('Prefix/no future data verified',prefixChecks);
const rows=[],costs=C.costs(base.assumptions).slice(0,2);
let checks=0,traceChecks=0;
const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
function metrics(z,start){const quality=z.ledger?.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length??null;
 return {...C.compact(z,dates[start],dates[hi],base.capital),realized: z.positions?.length===0?z.pnl:null,
   quality,synthetic:z.ledger?.filter(e=>e.quality==='synthetic').length??null,opportunities:z.opportunities??null,gated:z.gated??null,reduced:z.reduced??null,reasons:z.reasons};}
const fields=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps'];
function check(a,b,label){for(const k of fields)assert.ok(same(a[k],b[k]),label+' '+k+':'+JSON.stringify([a[k],b[k]]))}
for(const [mode,horizon] of Object.entries(C.HORIZONS))for(const [period,start] of [['full',lo],['recent',cut],['calendar6m',calendarCut]])for(const cfg of costs){
 const expected=metrics(E.simulate(db,act,rank,start,hi,horizon,cfg,'E'),start);
 for(const group of ['A','B','C','D','E','E_noadd']){
  const z=S.simulate(db,act,rank,start,hi,horizon,cfg,group,feature);
  const m=metrics(z,start);
  if(group==='A'){check(m,expected,'corrected E');checks++}
  assert.equal(z.entries,z.trades+z.open);
  for(const t of z.trace){
   assert.ok(t.signalDate<t.date);
   if(t.kind.startsWith('ADD_')){assert.equal(group,'E');assert.ok(t.priorGain>=.05-1e-10&&t.cost<=t.limit+1e-7);}
   else {assert.ok(t.rankDate<t.date&&t.delay>=0&&t.delay<Math.min(10,horizon));const j=dates.indexOf(t.rotation);assert.ok(rank[j-1].picks.some(x=>x.id===t.id))}
   traceChecks++;
  }
  rows.push({mode,horizon,period,cost:cfg.id,group,...m,realized:z.realized,unrealized:z.pnl-z.realized,addCount:z.addCount,addCost:z.addCost,delayed:z.delayed,meanDelay:z.meanDelay,weeklyMissing:z.weeklyMissing,entrySignals:z.entrySignals});
 }
 console.log(mode,period,cfg.id,'done');
}
const result={researchOnly:true,formalDeployment:false,base:pins.base,periods:{full:{from:dates[lo],to:dates[hi],days:hi-lo+1},recent:{from:dates[cut],to:dates[hi],days:hi-cut+1},calendar6m:{from:dates[calendarCut],to:dates[hi],days:hi-calendarCut+1}},capital:base.capital,costs,params:G.P,
  source:{rawMatches,normalizedMatches,quoteRows:quotes.reduce((n,q)=>n+q.size,0),warmup:lo,archiveStart:archive.start,archiveEnd:archive.end,archiveRows:archive.rows.length,industryAsOf:Object.fromEntries(Object.entries(ctx.profiles).map(([k,v])=>[k,v.asof])),indexDays:Object.fromEntries(Object.entries(ctx.market13||{}).map(([k,v])=>[k,Object.keys(v).length]))},
  audit:{adjustedBaselineChecks:checks,prefixChecks,traceChecks,prefixInvariant:true},rows};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');
const cols=['mode','horizon','period','cost','group','from','to','pnl','return','win','cagr','dd','trades','entries','open','meanInvested','payoffRatio','quality','synthetic','jumps','stale','blocked','opportunities','gated','reduced','realized','unrealized','addCount','addCost','delayed','meanDelay','weeklyMissing'];
fs.writeFileSync(path.join(out,'comparison.csv'),'\ufeff'+[cols.join(','),...rows.map(r=>cols.map(k=>r[k]??'').join(','))].join('\r\n')+'\r\n');
console.log('Completed',rows.length,'rows',checks,'baseline checks');
