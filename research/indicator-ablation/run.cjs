'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const G=require('../v52-regime/regime.cjs'),R=require('../v52-regime/rank.cjs'),F=require('../v51-entry/signals.cjs'),S=require('./simulator.cjs'),L=require('../v49-volume-add/simulator.cjs'),V45=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),V=require('../../compare_v40.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs');
const pins=require('../v53-dual-mode/input-pins.json'),quotePins=require('../v49-volume-add/pins.json').quotes;
const root=path.resolve(__dirname,'../..'),out=process.argv[2],normalized=process.argv.includes('--normalized-cache');
if(!out||fs.existsSync(out))throw Error('Supply NEW output directory (never production)');
const bytes=p=>fs.readFileSync(path.join(root,p)),read=p=>JSON.parse(bytes(p));
const hash=(b,git=false)=>{const h=crypto.createHash('sha1');if(git)h.update('blob '+b.length+'\0');return h.update(b).digest('hex')};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const extra={'signals.cjs':'557d4ede27568929e9cdea0bff14f128e19f9a6f','simulator.cjs':'4830668b261e52e0fd88fb440838ac17a91ae098','summary.json':'a4726c438f05cd5077e5d38b8bece2855aaed164','run.cjs':'8a4d8330ccbfb4d29c42e4e08af025675e123aa4','fundamental-pins.json':'0ecae7646fd1bcebb9d47960053e73ddccdad4bf','input-pins.json':'4e2fe345bcce2af47f2708c162a126f6a89112c4'};
for(const [p,sha] of Object.entries(extra))assert.equal(hash(bytes('research/v53-dual-mode/'+p),true),sha,p);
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
const D=require('../v53-dual-mode/signals.cjs'),fp=require('../v53-dual-mode/fundamental-pins.json'),docs=[];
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
const X=require('./indicators.cjs'),reference=read('research/v53-dual-mode/summary.json');
const group='E',variants=['BASE','EMA','PROXY','ATR','COMBINED'];
const sig=original.map((o,i)=>D.select(group,o,defensive[i],states[i],dates[i],fund,vix));
const datesOut=[],book=sig.map((s,i)=>s.picks.map(x=>{const z=X.metrics(db,act,i,x.id);return {...X.confirmation(x,z,states[i].state),...z}}));
const signals=Object.fromEntries(variants.map(v=>[v,sig.map((s,i)=>({...s,picks:s.picks.map((x,j)=>({...x,indicatorScale:X.scale(book[i][j],v)}))}))]));
let prefixChecks=0;const end=lo+Math.floor((hi-lo)/2),prefix={dates:dates.slice(0,end+1),quotes:quotes.slice(0,end+1)};
const pAct=E.actions({...archive,rows:archive.rows.filter(x=>x.date<=dates[end])},I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive),prefix.dates);
for(let i=lo-1;i<=end;i+=3)for(const [j,x] of sig[i].picks.entries()){assert.deepEqual(X.metrics(prefix,pAct,i,x.id),Object.fromEntries(Object.entries(book[i][j]).filter(([k])=>!['ema','proxy'].includes(k))));prefixChecks++}
for(let i=lo-1;i<=hi;i++){
 for(const v of variants){assert.deepEqual(signals[v][i].picks.map(x=>[x.id,x.entryAllowed]),sig[i].picks.map(x=>[x.id,x.entryAllowed]));}
 for(const [j,p] of sig[i].picks.entries())datesOut.push({date:dates[i],regime:states[i].state,rank:j+1,id:p.id,close:p.p,entryAllowed:p.entryAllowed,ema:book[i][j].ema,proxy:book[i][j].proxy,ema5:book[i][j].ema5,ema20:book[i][j].ema20,hlc3v5:book[i][j].vwapProxy,atr:p.atr,combinedScale:X.scale(book[i][j],'COMBINED')});
}
const periods=[['full',lo],['calendar6m',calendarCut]],costs=C.costs(base.assumptions).slice(0,2),rows=[],equity=[];let baselineChecks=0,traceChecks=0;
const fields=['entries','trades','win','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps','addCount','realized','unrealized'];
const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
for(const [mode,horizon] of Object.entries(C.HORIZONS))for(const [period,start] of periods)for(const cfg of costs){
 for(const v of variants){
  const a=signals[v],z=S.simulate(db,act,a,start,hi,horizon,cfg,group,states,feature,{dual:true,adaptiveATR:['ATR','COMBINED'].includes(v)});
  const stats={...C.compact(z,dates[start],dates[hi],base.capital),addCount:z.addCount,realized:z.realized,unrealized:z.pnl-z.realized,quality:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,synthetic:z.ledger.filter(e=>e.quality==='synthetic').length};
  if(v==='BASE'){const r=reference.rows.find(x=>x.mode===mode&&x.period===period&&x.cost===cfg.id&&x.group===group);for(const k of fields)assert.ok(same(stats[k],r[k]),'Baseline '+[mode,period,cfg.id,k,stats[k],r[k]]);baselineChecks++;}
  for(const t of z.trace){assert.ok(t.signalDate<t.date&&t.cost<=t.budget+1e-7&&t.cap>0);if(t.kind==='BUY')assert.ok(a[dates.indexOf(t.signalDate)].picks.some(x=>x.id===t.id&&x.entryAllowed!==false));else assert.ok(t.state>=3);traceChecks++}
  rows.push({variant:v,group,mode,horizon,period,cost:cfg.id,...stats,stopExits:z.reasons['ATR 停損']||0,trailExits:z.reasons['移動停利']||0});
  if(cfg.id==='base')for(const x of z.curve)equity.push({variant:v,mode,period,...x});
 }console.log(mode,period,cfg.id,'completed');
}
const counts=Object.fromEntries(periods.map(([p,start])=>{const days=sig.slice(start,hi+1);const x=datesOut.filter(r=>r.date>=dates[start]);return [p,{days:days.length,tenDays:days.filter(d=>d.picks.length===10).length,eligible:x.filter(r=>r.entryAllowed).length,emaUnavailable:x.filter(r=>r.ema===null).length,proxyUnavailable:x.filter(r=>r.proxy===null).length,emaReduced:x.filter(r=>r.entryAllowed&&r.ema===false).length,proxyReduced:x.filter(r=>r.entryAllowed&&r.proxy===false).length}]}));
const summary={researchOnly:true,formalDeployment:false,baselineCommit:'05be3b0191819beb511959ba1acf9e25db81bd92',group,capital:base.capital,periods:reference.periods,costs,policy:X.P,proxy:'5-session HLC3*volume approximation, not true VWAP',audit:{baselineChecks,prefixChecks,traceChecks,rawMatches,normalizedMatches,archiveRows:archive.rows.length,fundamentalFiles:docs.length,quoteRows:quotes.reduce((n,q)=>n+q.size,0),counts},rows};
const csv=(a)=>'\ufeff'+[Object.keys(a[0]).join(','),...a.map(r=>Object.values(r).map(x=>x??'').join(','))].join('\r\n')+'\r\n';
fs.mkdirSync(out,{recursive:true});for(const [name,a] of [['comparison',rows],['daily-candidates',datesOut],['daily-equity',equity]])fs.writeFileSync(path.join(out,name+'.csv'),csv(a));fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary)+'\n');console.log('Completed',rows.length,'rows',JSON.stringify(summary.audit));
