'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const G=require('../v52-regime/regime.cjs'),R=require('../v52-regime/rank.cjs'),F=require('../v51-entry/signals.cjs'),S=require('./simulator.cjs'),L=require('../v49-volume-add/simulator.cjs'),V45=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),V=require('../../compare_v40.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs');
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
const D=require('./signals.cjs'),fp=require('./fundamental-pins.json'),docs=[];
for(const [file,p] of Object.entries(fp)){
 const b=bytes(file),x=JSON.parse(b),projected={kind:x.kind,period:x.period,available:x.available,market:x.market,rows:Object.fromEntries(Object.entries(x.rows).map(([k,v])=>[k,v!==null&&typeof v==='object'?(x.kind==='revenue'?v.revYoY??null:v.eps??null):v]))};
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(projected)).digest('hex'),p.projectionSha,'Archive projection '+file);
 if(!normalized)assert.equal(hash(b,true),p.sourceSha,'Archive blob '+file);
 docs.push(projected);
}
const macroBytes=bytes('data/v32/macro.json');assert.equal(hash(macroBytes,true),'894a10570e80cb854eb214239f6e17132429a55a');
const fund=D.fundamentalBook(docs),vix=D.vixBook(JSON.parse(macroBytes));
console.log('Pinned price, fundamental, macro inputs checked; market scan complete');
const original=wide.map((x,i)=>({...rank[i],picks:G.select(x.picks,states[i],feature,i)}));
const defensive=D.scan(db,act,states);console.log('Defensive candidate scan complete');
const groups=['A','B','C','D','E'],signals=Object.fromEntries(groups.map(g=>[g,original.map((o,i)=>D.select(g,o,defensive[i],states[i],dates[i],fund,vix))]));
const csv=(cols,a)=>'\ufeff'+[cols.join(','),...a.map(r=>cols.map(k=>r[k]??'').join(','))].join('\r\n')+'\r\n';
const dayRows=[],periods=[['full',lo],['calendar6m',calendarCut]],counts={};
for(let i=lo-1;i<=hi;i++){
 const z=states[i];for(const group of groups){
 const s=signals[group][i],p=s.picks;
 assert.equal(new Set(p.map(x=>x.id)).size,p.length);assert.ok(p.length<=10);
 if(group==='E'&&z.state<=2&&z.ready)for(const x of p.filter(x=>x.entryAllowed)){assert.ok(x.fundamental.pass&&x.fundamental.revAvailable<dates[i]&&x.fundamental.incomeAvailable<dates[i]&&s.vix.known&&s.vix.date<=new Date(Date.parse(dates[i])-2*864e5).toISOString().slice(0,10))}
 dayRows.push({date:dates[i],group,regime:z.ready?G.names[z.state]:'未確認',cap:z.cap,candidates:p.length,signalEligible:p.filter(x=>x.entryAllowed).length,defensePool:defensive[i].length,vix:s.vix?.value,vixDate:s.vix?.date,ids:p.map(x=>x.id).join('|'),eligibleIds:p.filter(x=>x.entryAllowed).map(x=>x.id).join('|')});
 }}
// Prefix check: complete independent replay of feature scan on a cut in the historical window.
const end=lo+Math.floor((hi-lo)/2),prefix={dates:dates.slice(0,end+1),quotes:quotes.slice(0,end+1)};
const pAct=E.actions({...archive,rows:archive.rows.filter(x=>x.date<=dates[end])},I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),prefix.dates);
const pStates=G.scan(prefix,pAct),pDef=D.scan(prefix,pAct,pStates),pWide=R.scan(prefix,pAct),pFeature=F.cached(prefix,pAct);
let prefixChecks=0;for(let i=lo-1;i<=end;i+=3){const orig={...rank[i],picks:G.select(pWide[i].picks,pStates[i],pFeature,i)};assert.deepEqual(pDef[i],defensive[i]);for(const g of groups){assert.deepEqual(D.select(g,orig,pDef[i],pStates[i],dates[i],fund,vix),signals[g][i]);prefixChecks++}}
console.log('Prefix replay',prefixChecks,'checks passed');
// Standardized false breakout: only BUYs whose signal close exceeds prior 20-day high.
// Five subsequent complete consecutive sessions, using action factors to compare prices.
// Any close below the signal level within five days counts as false breakout; incomplete horizon excluded.
function breakout(trace,hi){
 let signals=0,valid=0,fail=0,incomplete=0;for(const t of trace){if(t.kind!=='BUY')continue;const i=dates.indexOf(t.signalDate),id=t.id,b=quotes[i].get(id);let factor=1,level=0,ok=true;
 for(let j=i-1;j>=i-20;j--){factor*=act.byDate.get(dates[j+1])?.get(id)?.factor||1;const c=quotes[j]?.get(id);if(!c){ok=false;break}level=Math.max(level,c[2]*factor)}
 if(!ok||b[4]<=level)continue;signals++;
 if(i+5>hi){incomplete++;continue}
 let broken=false,prior=b[4];factor=1;
 for(let j=i+1;j<=i+5;j++){const c=quotes[j].get(id),f=act.byDate.get(dates[j])?.get(id)?.factor||1;factor*=f;if(!c||Math.abs(c[4]/(prior*f)-1)>.2){ok=false;break}if(c[4]<level*factor)broken=true;prior=c[4]}
 if(!ok){incomplete++;continue}valid++;fail+=+broken;
 }return {breakoutSignals:signals,breakoutN:valid,falseBreakouts:fail,breakoutIncomplete:incomplete,falseBreakoutRate:valid?fail/valid:null}
}
const ref=read('research/v52-regime/results-v52.json'),costs=C.costs(base.assumptions).slice(0,2),rows=[];let baselineChecks=0,traceChecks=0;
const fields=['entries','trades','win','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps','addCount','realized','unrealized'];
const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
for(const [mode,horizon] of Object.entries(C.HORIZONS))for(const [period,start] of periods)for(const cfg of costs){
 for(const group of groups){
 const sig=signals[group],z=S.simulate(db,act,sig,start,hi,horizon,cfg,'E',states,feature,{dual:group!=='A'});
 const stats={...C.compact(z,dates[start],dates[hi],base.capital),addCount:z.addCount,realized:z.realized,unrealized:z.pnl-z.realized,quality:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,...breakout(z.trace,hi),bearEntries:z.trace.filter(t=>t.kind==='BUY'&&t.state<=1).length,neutralEntries:z.trace.filter(t=>t.kind==='BUY'&&t.state===2).length};
 if(group==='A'){const x=ref.find(r=>r.mode===mode&&r.period===period&&r.cost===cfg.id&&r.group==='E');for(const k of fields)assert.ok(same(stats[k],x[k]),'Baseline '+[mode,period,cfg.id,k,stats[k],x[k]]);baselineChecks++}
 for(const t of z.trace){assert.ok(t.signalDate<t.date&&t.cost<=t.budget+1e-7&&t.cap>0);if(t.kind==='BUY')assert.ok(sig[dates.indexOf(t.signalDate)].picks.some(x=>x.id===t.id&&x.entryAllowed!==false));else assert.ok(t.state>=3);traceChecks++}
 rows.push({version:'V53',mode,horizon,period,cost:cfg.id,group,...stats});
 }console.log(mode,period,cfg.id,'completed');
}
for(const [period,start] of periods)for(const g of groups){const a=dayRows.filter(r=>r.group===g&&r.date>=dates[start]);counts[period+'_'+g]={days:a.length,tenDays:a.filter(r=>r.candidates===10).length,min:Math.min(...a.map(r=>r.candidates)),avgEligible:mean(a.map(r=>r.signalEligible)),zeroEligible:a.filter(r=>!r.signalEligible).length}}
function mean(a){return a.reduce((s,v)=>s+v,0)/a.length}
const summary={version:'V53',researchOnly:true,formalDeployment:false,base:'ff5e67414a7fcc977ab4459c43b3d04a06cc6f37',capital:base.capital,periods:Object.fromEntries(periods.map(([id,start])=>[id,{from:dates[start],to:dates[hi],days:hi-start+1}])),costs,policy:D.P,audit:{baselineChecks,prefixChecks,traceChecks,rawMatches,normalizedMatches,archiveRows:archive.rows.length,fundamentalFiles:docs.length,quoteRows:quotes.reduce((n,q)=>n+q.size,0),vixReady:dates.slice(lo-1,hi+1).filter(d=>vix(d).known).length,vixStressDays:dates.slice(lo,hi+1).filter(d=>vix(d).stress).length,vixRecoverDays:dates.slice(lo,hi+1).filter(d=>vix(d).recover).length,counts},latestHistorical:Object.fromEntries(groups.map(g=>[g,signals[g][hi].picks.map(x=>({id:x.id,p:x.p,eligible:x.entryAllowed,atr:x.atr,indicativeStop:x.p-Math.max(.03*x.p,Math.min(.12*x.p,2*x.atr)),trailActivation:x.p*1.10,trailRetrace:.08,relative:x.rel,pressure:x.pressure}))])),rows};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary)+'\n');fs.writeFileSync(path.join(out,'comparison.csv'),csv(Object.keys(rows[0]),rows));fs.writeFileSync(path.join(out,'daily-candidates.csv'),csv(Object.keys(dayRows[0]),dayRows));console.log('Completed',rows.length,'rows',JSON.stringify(summary.audit));
