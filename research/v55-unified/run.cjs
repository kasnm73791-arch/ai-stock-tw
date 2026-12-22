'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const G=require('../v52-regime/regime.cjs'),R=require('../v52-regime/rank.cjs'),F=require('../v51-entry/signals.cjs'),S=require('../v53-dual-mode/simulator.cjs'),U=require('./simulator.cjs'),P=require('./policy.cjs'),L=require('../v49-volume-add/simulator.cjs'),V45=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),V=require('../../compare_v40.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs');
const pins=require('../v53-dual-mode/input-pins.json'),quotePins=require('../v49-volume-add/pins.json').quotes;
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
const groups=['A','B','C','D','E'],signals=Object.fromEntries(groups.map(g=>[g,original.map((o,i)=>D.select(g,o,defensive[i],states[i],dates[i],fund,vix))]));
const source=read('research/v53-dual-mode/summary.json'),costs=C.costs(base.assumptions).slice(0,2);
const periods=[['full',lo],['calendar6m',calendarCut]],rows=[],schedule=[],daily=[],latest={};
const structure=P.structures(db,states);
const sourceFields=['entries','trades','win','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps','addCount','realized','unrealized'];
const almost=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
let checked=0,prefixChecks=0,entryChecks=0,curvePrefixChecks=0;
let baseRefs=null;
function stats(z,start){
 return {...C.compact(z,dates[start],dates[hi],base.capital),addCount:z.addCount,realized:z.realized,unrealized:z.pnl-z.realized,
  unresolvedActions:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,
  synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,rotationDays:z.rotationDays};
}
for(const cfg of costs){
 const refs={};
 for(const g of groups)for(const [mode,horizon] of Object.entries(C.HORIZONS)){
  const old=S.simulate(db,act,signals[g],lo,hi,horizon,cfg,'E',states,feature,{dual:g!=='A'});
  const expected=source.rows.find(r=>r.mode===mode&&r.period==='full'&&r.cost===cfg.id&&r.group===g);
  const a=stats(old,lo);for(const k of sourceFields){assert.ok(almost(a[k],expected[k]),'Reference mismatch '+[g,mode,cfg.id,k,a[k],expected[k]]);checked++;}
  const cut=calendarCut-1,part=S.simulate(db,act,signals[g],lo,cut,horizon,cfg,'E',states,feature,{dual:g!=='A'});
  assert.deepEqual(part.curve,old.curve.slice(0,cut-lo+1));curvePrefixChecks++;
  const rets=[];
  for(let n=0;n<old.curve.length;n++)rets[lo+n]=Math.log(old.curve[n].eq/(n?old.curve[n-1].eq:base.capital));
  refs[g+'-'+horizon]=rets;
 }
 if(!baseRefs)baseRefs=refs; // Freeze the base-cost choice schedule for stressed-cost replay.
 for(const group of ['A','B','C','D','E']){
  const policy=group==='A'?null:P.policies(states,structure,baseRefs,group);
  if(policy){
   for(const end of [lo+50,lo+120,calendarCut,hi-10]){
    const pp=P.policies(states.slice(0,end+1),structure.slice(0,end+1),Object.fromEntries(Object.entries(baseRefs).map(([k,a])=>[k,a.slice(0,end+1)])),group);
    assert.deepEqual(pp,policy.slice(0,end+1));prefixChecks++;
   }
   const t=policy[hi];if(cfg===costs[0])latest[group]={...t,date:dates[hi],picks:signals[t.group][hi].picks.map(x=>({id:x.id,price:x.p,entryAllowed:x.entryAllowed,indicativeStop:x.p-Math.max(.03*x.p,Math.min(.12*x.p,2*x.atr)),trailActivation:x.p*1.10,trailRetrace:.08}))};
   for(let i=lo-1;i<=hi;i++)if(cfg===costs[0])schedule.push({date:dates[i],variant:group,...policy[i],cap:states[i].cap*policy[i].scale,candidates:signals[policy[i].group][i].picks.length,eligible:signals[policy[i].group][i].picks.filter(x=>x.entryAllowed&&states[i].cap>0).length});
  }
  for(const [period,start] of periods){
   const z=U.simulate(db,act,policy?signals:signals.A,start,hi,60,cfg,'E',states,feature,{policy});
   const a=stats(z,start);
   if(period==='full'){const end=calendarCut-1,part=U.simulate(db,act,policy?signals:signals.A,start,end,60,cfg,'E',states,feature,{policy});assert.deepEqual(part.curve,z.curve.slice(0,end-start+1));curvePrefixChecks++;}
   if(group==='A'){
    const expected=source.rows.find(r=>r.mode==='long60'&&r.period===period&&r.cost===cfg.id&&r.group==='A');
    for(const k of sourceFields){assert.ok(almost(a[k],expected[k]),'Baseline mismatch '+[group,period,cfg.id,k,a[k],expected[k]]);checked++}
   }
   for(const t of z.trace){
    const j=dates.indexOf(t.signalDate);assert.ok(t.signalDate<t.date&&t.cap>0&&t.cost<=t.budget+1e-7);
    if(t.kind==='BUY')assert.ok(signals[policy?.[j].group??'A'][j].picks.some(x=>x.id===t.id&&x.entryAllowed!==false));
    else {assert.ok(t.state>=3);if(policy)assert.ok(policy[j].addAllowed);}
    entryChecks++;
   }
   rows.push({version:'V55-exploratory',group,period,cost:cfg.id,...a});
   for(const c of z.curve)daily.push({variant:group,period,cost:cfg.id,...c});
  }
  console.log(cfg.id,group,'done');
 }
}
const csv=(cols,a)=>'\ufeff'+[cols.join(','),...a.map(r=>cols.map(k=>r[k]??'').join(','))].join('\r\n')+'\r\n';
const summary={version:'V55-exploratory',base:'05be3b0191819beb511959ba1acf9e25db81bd92',researchOnly:true,formalDeployment:false,capital:base.capital,periods:Object.fromEntries(periods.map(([id,start])=>[id,{from:dates[start],to:dates[hi],days:hi-start+1}])),costs,policy:P.P,audit:{checked,prefixChecks,curvePrefixChecks,entryChecks,rawMatches,normalizedMatches,files:Object.keys(pins.files).length,fundamentalFiles:docs.length,quoteRows:quotes.reduce((n,q)=>n+q.size,0),archiveRows:archive.rows.length},latestHistorical:latest,rows};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');fs.writeFileSync(path.join(out,'comparison.csv'),csv(Object.keys(rows[0]),rows));fs.writeFileSync(path.join(out,'daily-policy.csv'),csv(Object.keys(schedule[0]),schedule));fs.writeFileSync(path.join(out,'daily-equity.csv'),csv(Object.keys(daily[0]),daily));console.log('Complete',JSON.stringify(summary.audit));
