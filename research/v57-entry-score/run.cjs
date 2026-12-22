'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const C=require('../v40-integrated-validation/policy.cjs'),E=require('../v44-regime-review/engine.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),G=require('../v52-regime/regime.cjs'),U=require('../v55-unified/simulator.cjs'),S=require('./score.cjs'),frozen=require('./verified/summary.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2];if(!out||fs.existsSync(out))throw Error('Supply a new output directory; no production changes');
const read=p=>fs.readFileSync(path.join(root,p)),j=p=>JSON.parse(read(p)),gitSha=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins=j('research/v49-volume-add/pins.json').quotes;for(const [p,h] of Object.entries(frozen.hashes))if(!Object.hasOwn(pins,p))assert.equal(gitSha(read(p)),h,p);
const base=j('data/v40/backtest.json'),archive=j('data/v37/actions.json'),raw={};
for(const [p,x] of Object.entries(pins)){const b=read(p);assert.equal(gitSha(b),x.sourceSha,p);assert.equal(x.sourceSha,frozen.hashes[p]);const m=JSON.parse(b);assert.equal(Object.keys(m).length,x.days);for(const [d,rows] of Object.entries(m)){assert.ok(!Object.hasOwn(raw,d));raw[d]=rows}}
const db=C.buildDb(raw,new Set(j('data/v12/progress.json').closed),base);for(const d of Object.keys(raw))delete raw[d];
const {dates,quotes,lo,hi,cut}=db,recent=dates.indexOf('2026-06-18'),act=E.actions(archive,I.mergeTerms(j('research/v40-actions/terms.json'),j('research/v40-integrated-validation/supplement.json'),archive),dates);
const states=G.scan(db,act),{rank,distributions}=S.scan(db,act,states);
const groups=['M',...S.P.thresholds.map(x=>'S'+x)],periods=[['full',lo],['calendar6m',recent],['last25',cut]],costs=C.costs(base.assumptions).slice(0,2),rows=[],rolling=[],latest={};
const audit={quoteRows:quotes.reduce((n,q)=>n+q.size,0),quoteMonths:Object.keys(pins).length,rawBlobPins:Object.keys(pins).length,bars:dates.length,archiveRows:archive.rows.length,signalCheck:0,tradeCheck:0,prefixChecks:0,rollingRuns:0};
const summarize=z=>({entries:z.entries,trades:z.trades,win:z.win,payoffRatio:z.payoffRatio,pnl:z.pnl,cagr:z.cagr,dd:z.dd,meanInvested:z.meanInvested,open:z.open,addCount:z.addCount,jumps:z.jumps.length,blocked:z.blocked,stale:z.stale,realized:z.realized,unrealized:z.pnl-z.realized,unresolvedActions:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length});
let totalCandidates=0;const distribution={observations:0,averageUniverse:0,qualifying:{},averageTop10:{}};
for(let i=lo-1;i<=hi;i++){const z=distributions[i];assert.ok(z.universe>=100);distribution.observations++;totalCandidates+=z.universe;
 for(const t of S.P.thresholds){distribution.qualifying[t]=(distribution.qualifying[t]??0)+z.qualified[t];distribution.averageTop10[t]=(distribution.averageTop10[t]??0)+z.top10[t]}
 for(const x of rank[i].scoreRank){assert.ok(x.score>=0&&x.score<=100+1e-10&&Object.values(x.parts).every(Number.isFinite)&&Math.abs(Object.values(x.parts).reduce((a,b)=>a+b,0)-x.score)<1e-8);audit.signalCheck++}}
distribution.averageUniverse=totalCandidates/distribution.observations;for(const t of S.P.thresholds)distribution.averageTop10[t]/=distribution.observations;
const noFeature=()=>{throw Error('Unexpected original add feature invocation')};
for(const group of groups){const sig=S.signals(rank,group);latest[group]=sig[hi].picks.map(({id,p,entryAllowed,score,parts,rr})=>({id,p,entryAllowed,score,parts,rr}));
 for(const h of S.P.horizons){const simulate=(a,b,cfg)=>U.simulate(db,act,sig,a,b,h,cfg,'S',states,noFeature,{});
  for(const cfg of costs)for(const [period,start] of periods){const z=simulate(start,hi,cfg);assert.equal(z.addCount,0);assert.ok(z.trace.every(t=>t.kind==='BUY'&&t.signalDate<t.date));
   for(const t of z.trace){assert.ok(sig[dates.indexOf(t.signalDate)].picks.some(x=>x.id===t.id&&x.entryAllowed));audit.tradeCheck++}
   if(period==='full'){const part=simulate(start,recent-1,cfg);assert.deepEqual(part.curve,z.curve.slice(0,recent-start));audit.prefixChecks++}
   rows.push({group,horizon:h,period,cost:cfg.id,...summarize(z)})}
  const windows=C.windows(lo,hi,126,63).map(([a,b])=>{const normal=summarize(simulate(a,b,costs[0])),stress=summarize(simulate(a,b,costs[1]));audit.rollingRuns+=2;return {from:dates[a],to:dates[b],base:normal,stress}});
  const eligible=windows.filter(w=>w.base.trades>=5&&w.stress.trades>=5&&!w.base.jumps&&!w.stress.jumps);rolling.push({group,horizon:h,windows,eligible:eligible.length,positive:eligible.filter(w=>w.base.pnl>0&&w.stress.pnl>0).length,worstDD:Math.min(...windows.flatMap(w=>[w.base.dd,w.stress.dd]))})
 }
 console.log(group,'done')
}
// Verify the frozen source result numerically; tiny cross-runtime floating point variation is permitted.
function same(a,b,k='root'){if(typeof a==='number'){assert.ok(typeof b==='number'&&(a===b||Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b))),k);return}if(a===null||typeof a!=='object'){assert.equal(a,b,k);return}assert.ok(b!==null&&typeof b==='object',k);assert.deepEqual(Object.keys(a),Object.keys(b),k);for(const key of Object.keys(a))same(a[key],b[key],k+'.'+key)}
same(audit,frozen.audit);same(distribution,frozen.distribution);same(rows,frozen.rows);same(rolling,frozen.rolling);same({date:dates[hi],groups:latest},frozen.latestHistorical);
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({...frozen,audit,distribution,rows,rolling,latestHistorical:{date:dates[hi],groups:latest}},null,2)+'\n');console.log('Frozen first-run result verified',audit)
