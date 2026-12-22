'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const G=require('./regime.cjs'),R=require('./rank.cjs'),F=require('../v51-entry/signals.cjs'),S=require('./simulator.cjs'),L=require('../v49-volume-add/simulator.cjs'),V45=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),V=require('../../compare_v40.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs');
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
const wide=R.scan(db,act),rank=wide.map(({eligible,picks,...x})=>({...x,picks:picks.slice(0,10)})),states=G.scan(db,act),feature=F.cached(db,act);
assert.ok(rank.slice(lo-1,hi+1).every(r=>r.total>=500));
console.log('Initial candidate and market scan complete');
const adaptive=wide.map((x,i)=>({...rank[i],picks:G.select(x.picks,states[i],feature,i)}));
const counts={},dayRows=[];
for(let i=lo-1;i<=hi;i++){
 const z=states[i],x=wide[i],y=adaptive[i];
 assert.equal(y.picks.length,Math.min(10,x.eligible));assert.equal(new Set(y.picks.map(a=>a.id)).size,y.picks.length);
 assert.ok(y.picks.every(a=>x.picks.some(b=>a.id===b.id)));assert.ok(y.picks.every(a=>Number.isFinite(a.score)));
 if(i>=lo){const k=z.ready?G.names[z.state]:'未確認';counts[k]=(counts[k]||0)+1}
 dayRows.push({date:dates[i],state:z.ready?G.names[z.state]:'未確認',raw:z.raw==null?'':G.names[z.raw],cap:z.cap,coverage:z.coverage,breadth:z.breadth,adv5:z.adv5,vol20:z.vol20,vol60:z.vol60,turnRatio:z.turnRatio,relative:z.relative,trend:z.trend,eligible:x.eligible,candidates:y.picks.length,preferred:y.picks.filter(p=>p.preferred).length,fallback:y.picks.filter(p=>!p.preferred).length,ids:y.picks.map(p=>p.id).join('|')});
}
const end=lo+Math.floor((hi-lo)/2),prefix={dates:dates.slice(0,end+1),quotes:quotes.slice(0,end+1)};
const pAct=E.actions({...archive,rows:archive.rows.filter(x=>x.date<=dates[end])},I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),prefix.dates);
const pWide=R.scan(prefix,pAct),pStates=G.scan(prefix,pAct),pFeature=F.cached(prefix,pAct);
assert.deepEqual(pWide,wide.slice(0,end+1));assert.deepEqual(pStates,states.slice(0,end+1));
let prefixChecks=0;for(let i=lo-1;i<=end;i+=3){assert.deepEqual(G.select(pWide[i].picks,pStates[i],pFeature,i),adaptive[i].picks);prefixChecks++;}
console.log('Candidate/market prefix replay passed',prefixChecks);
const costs=C.costs(base.assumptions).slice(0,2),periods=[['full',lo],['calendar6m',calendarCut],['recent',cut]],v51=read('research/v51-entry/summary.json'),v49=read('research/v49-volume-add/outputs/summary.json');
const rows=[],groups=['A','B','C','D','E'],same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
const fields=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps'];
let baselineChecks=0,traceChecks=0,v49Checks=0;const check=(a,b,label)=>{for(const k of fields)assert.ok(same(a[k],b[k]),label+' '+k+' '+JSON.stringify([a[k],b[k]]));};
function stats(z,start){return {...C.compact(z,dates[start],dates[hi],base.capital),quality:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,synthetic:z.ledger.filter(e=>e.quality==='synthetic').length};}
for(const [mode,horizon] of Object.entries(C.HORIZONS))for(const [period,start] of periods)for(const cfg of costs){
 const ref=v51.rows.find(x=>x.mode===mode&&x.period===period&&x.cost===cfg.id&&x.group==='A');
 for(const group of groups){
  const sig=['A','B'].includes(group)?rank:adaptive;
  const z=S.simulate(db,act,sig,start,hi,horizon,cfg,group,states,feature),m=stats(z,start);
  if(group==='A'){check(m,ref,'V5.1 A');baselineChecks++;}
  for(const t of z.trace){assert.ok(t.signalDate<t.date&&t.cost<=t.budget+1e-7);if(t.kind.startsWith('ADD')){assert.equal(group,'E');assert.ok(t.priorGain>=.05-1e-10&&t.grossAfter<=t.limit+1e-7&&t.state>=3)}else{const j=dates.indexOf(t.signalDate);assert.ok(sig[j].picks.some(x=>x.id===t.id));assert.ok(t.cap>0)}traceChecks++;}
  rows.push({version:'V52',mode,horizon,period,cost:cfg.id,group,...m,realized:z.realized,unrealized:z.pnl-z.realized,addCount:z.addCount,addSpend:z.addSpend,rotationDays:z.rotationDays,zeroCapitalDays:z.zeroCapitalDays,preferredEntries:z.preferredEntries,fallbackEntries:z.fallbackEntries});
 }
 for(const x of v51.rows.filter(x=>x.mode===mode&&x.period===period&&x.cost===cfg.id&&groups.includes(x.group)))rows.push({...x,version:'V51'});
 console.log(mode,period,cfg.id,'complete');
}
const shadowA=V45.simulate(E,db,act,rank,lo,hi,60,costs[0],'A'),shadowC=V45.simulate(E,db,act,rank,lo,hi,60,costs[0],'C'),targets=V45.decisions(shadowA.curve,shadowC.curve,dates,lo,hi);
for(const [period,start] of periods)for(const cfg of costs)for(const group of groups){
 const z=L.simulate(E,db,act,rank,start,hi,60,cfg,'V45',targets,group),m=stats(z,start);
 if(period!=='calendar6m'){const ref=v49.rows.find(r=>r.group===group).costs.find(c=>c.id===cfg.id).periods[period==='full'?'full':'q25'];check(m,ref,'V49 original');v49Checks++;}
 const adds=z.orders.filter(x=>x.reason==='加碼');
 rows.push({version:'V49',mode:'long60',horizon:60,period,cost:cfg.id,group,...m,addCount:adds.length,addSpend:adds.reduce((a,b)=>a+b.cost,0)});
}
const coverage=dayRows.slice(1),periodCounts={};for(const [period,start] of periods){const a=dayRows.filter(x=>x.date>=dates[start]&&x.date<=dates[hi]);periodCounts[period]={days:a.length,tenDays:a.filter(x=>x.candidates===10).length,underTen:a.filter(x=>x.candidates<10).map(x=>({date:x.date,eligible:x.eligible})),min:Math.min(...a.map(x=>x.candidates)),avgPreferred:a.reduce((s,x)=>s+x.preferred,0)/a.length,avgFallback:a.reduce((s,x)=>s+x.fallback,0)/a.length,regimes:a.reduce((s,x)=>(s[x.state]=(s[x.state]||0)+1,s),{})};}
const result={version:'V52',researchOnly:true,formalDeployment:false,base:pins.base,periods:Object.fromEntries(periods.map(([id,start])=>[id,{from:dates[start],to:dates[hi],days:hi-start+1}])),capital:base.capital,costs,policy:G.P,source:{rawMatches,normalizedMatches,warmup:lo,quoteRows:quotes.reduce((n,q)=>n+q.size,0),archiveRows:archive.rows.length,archiveStart:archive.start,archiveEnd:archive.end},audit:{baselineChecks,v49Checks,prefixChecks,traceChecks,candidateChecks:dayRows.length,counts,periodCounts},latestHistorical:{...dayRows.at(-1),picks:adaptive[hi].picks},rows};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result)+'\n');
const cols=['version','mode','horizon','period','cost','group','from','to','pnl','return','cagr','dd','trades','win','payoffRatio','open','meanInvested','realized','unrealized','addCount','addSpend','quality','synthetic','jumps','stale','blocked','rotationDays','zeroCapitalDays','preferredEntries','fallbackEntries'];
const csv=(cols,a)=>'\ufeff'+[cols.join(','),...a.map(r=>cols.map(k=>r[k]??'').join(','))].join('\r\n')+'\r\n';
fs.writeFileSync(path.join(out,'comparison.csv'),csv(cols,rows));fs.writeFileSync(path.join(out,'daily-candidates.csv'),csv(Object.keys(dayRows.at(-1)),dayRows));
console.log('Finished',rows.length,'rows',baselineChecks,'V51 A checks',v49Checks,'V49 checks',traceChecks,'events',JSON.stringify(periodCounts),dayRows.at(-1));
