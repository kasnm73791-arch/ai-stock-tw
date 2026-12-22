'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const G=require('./gates.cjs'),S=require('./simulator.cjs'),E=require('../v44-regime-review/engine.cjs'),V=require('../../compare_v40.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs');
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
const {dates,quotes,lo,hi,cut}=db,act=E.actions(archive,I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),dates);
const rank=E.scan(db,act);assert.ok(rank.slice(lo-1,hi).every(r=>r.total>=500));
console.log('Adjusted ranking calculated',dates.length,'sessions');
const gates=G.scan(db,act,rank,ctx.profiles);
console.log('Timing features calculated');
// Prefix test: change future data by truncating and remove complete-file future corporate actions.
const end=lo+Math.floor((hi-lo)/2),prefix={dates:dates.slice(0,end+1),quotes:quotes.slice(0,end+1)};
const pAct=E.actions({...archive,rows:archive.rows.filter(x=>x.date<=dates[end])},I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),prefix.dates);
const pRank=E.scan(prefix,pAct);assert.deepEqual(pRank,rank.slice(0,end+1));
const pGates=G.scan(prefix,pAct,pRank,null);
for(let i=0;i<=end;i++){
 const noStatic=({date,state,candidates})=>({date,state,candidates:Object.fromEntries(Object.entries(candidates).map(([id,{sector,...v}])=>[id,v]))});
 assert.deepEqual(noStatic(pGates[i]),noStatic(gates[i]));
}
console.log('Prefix/no modern industry dependency verified');
const oldRank=V.scan(quotes),rows=[],costs=C.costs(base.assumptions).slice(0,2);
let checks=0,oldChecks=0;
const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
function metrics(z,start){const quality=z.ledger?.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length??null;
 return {...C.compact(z,dates[start],dates[hi],base.capital),realized: z.positions?.length===0?z.pnl:null,
   quality,synthetic:z.ledger?.filter(e=>e.quality==='synthetic').length??null,opportunities:z.opportunities??null,gated:z.gated??null,reduced:z.reduced??null,reasons:z.reasons};}
const fields=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps'];
function check(a,b,label){for(const k of fields)assert.ok(same(a[k],b[k]),label+' '+k+':'+JSON.stringify([a[k],b[k]]))}
for(const [mode,horizon] of Object.entries(C.HORIZONS))for(const [period,start] of [['full',lo],['recent',cut]])for(const cfg of costs){
 const raw=metrics(V.simulate(db,oldRank,start,hi,horizon,cfg,'E'),start);
 const prior=base.strategies[mode][period==='full'?'full':'test'][cfg.id==='base'?'groups':'stress'].E;
 check(raw,{...prior,jumps:prior.jumps.length},'official E');oldChecks++;
 rows.push({mode,horizon,period,cost:cfg.id,group:'V40_E_raw',...raw});
 const expected=metrics(E.simulate(db,act,rank,start,hi,horizon,cfg,'E'),start);
 for(const group of ['A','B','C','D','D_static']){
  const z=S.simulate(db,act,rank,start,hi,horizon,cfg,'E',{entryGate:(i,x)=>G.multiplier(group,gates,i,x)});
  const m=metrics(z,start);
  if(group==='A'){check(m,expected,'corrected E');checks++}
  assert.equal(z.entries,z.trades+z.open);
  rows.push({mode,horizon,period,cost:cfg.id,group,...m});
 }
 console.log(mode,period,cfg.id,'done');
}
const audit={};for(const m of ['上市','上櫃']){
 const a=gates.slice(lo-1,hi).map(x=>x.state[m]);
 audit[m]={minUniverse:Math.min(...a.map(x=>x.n)),minFeatureUniverse:Math.min(...a.map(x=>x.features)),marketFactorCounts:{},sentimentFactorCounts:{}};
 for(const x of a){for(const [k,v] of [['marketFactorCounts',x.marketFactor],['sentimentFactorCounts',x.sentimentFactor]])audit[m][k][v]=(audit[m][k][v]||0)+1}
}
const result={researchOnly:true,formalDeployment:false,base:pins.base,periods:{full:{from:dates[lo],to:dates[hi],days:hi-lo+1},recent:{from:dates[cut],to:dates[hi],days:hi-cut+1}},capital:base.capital,costs,params:G.P,
  source:{rawMatches,normalizedMatches,quoteRows:quotes.reduce((n,q)=>n+q.size,0),warmup:lo,archiveStart:archive.start,archiveEnd:archive.end,archiveRows:archive.rows.length,industryAsOf:Object.fromEntries(Object.entries(ctx.profiles).map(([k,v])=>[k,v.asof])),indexDays:Object.fromEntries(Object.entries(ctx.market13||{}).map(([k,v])=>[k,Object.keys(v).length]))},
  audit:{officialBaselineChecks:oldChecks,adjustedBaselineChecks:checks,prefixInvariant:true,modernIndustryIndependent:true,coverage:audit},rows};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');
const cols=['mode','horizon','period','cost','group','from','to','pnl','return','win','cagr','dd','trades','entries','open','meanInvested','payoffRatio','quality','synthetic','jumps','stale','blocked','opportunities','gated','reduced'];
fs.writeFileSync(path.join(out,'comparison.csv'),'\ufeff'+[cols.join(','),...rows.map(r=>cols.map(k=>r[k]??'').join(','))].join('\r\n')+'\r\n');
console.log('Completed',rows.length,'rows',checks,oldChecks,'baseline checks');
