'use strict';
// Fixed-cohort paper tracking, 124-session historical analogues; no orders or deployment.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const P=require('../v45-recent-allocation/portfolio.cjs'),E=require('../v44-regime-review/engine.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),Z=require('./frozen-simulator.cjs'),S=require('../v49-volume-add/signals.cjs'),pins=require('./pins.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2],normalized=process.argv.includes('--normalized-cache'),futureArg=process.argv.indexOf('--future');
if(!out||fs.existsSync(out))throw Error('Supply NEW output directory');
const bytes=p=>fs.readFileSync(path.join(root,p)),read=p=>JSON.parse(bytes(p));
const hash=(b,git=false)=>{const h=crypto.createHash('sha1');if(git)h.update('blob '+b.length+'\0');return h.update(b).digest('hex')};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
for(const [p,sha] of Object.entries(pins.inputs))assert.equal(hash(bytes(p),true),sha,'Pin '+p);
const raw={};let rawMatches=0,normalizedMatches=0;
for(const [p,v] of Object.entries(pins.quotes)){
 const buf=bytes(p),o=JSON.parse(buf);
 if(hash(buf,true)===v.sourceSha)rawMatches++;else if(!normalized)throw Error('Quote blob mismatch '+p);
 assert.equal(hash(norm(o)),v.normalizedSha,p+' normalized quote fingerprint');normalizedMatches++;
 for(const [d,rows] of Object.entries(o)){assert.ok(!Object.hasOwn(raw,d),'Duplicate date '+d);raw[d]=rows}
}
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),saved=read('research/v49-volume-add/outputs/summary.json');
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base);
for(const d of Object.keys(raw))delete raw[d];
const oldDetails=I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive);
const costs=C.costs(base.assumptions),{lo,hi:historicalHi,dates}=db,groups=['A','B','C','D','E'],basePeriod=saved.periods.find(p=>p.id==='m6'),cutoff=dates[historicalHi];
assert.equal(cutoff,'2026-12-18');assert.equal(basePeriod.sessions,124);assert.equal(basePeriod.start,historicalHi-123);
let extendedArchive=archive,details=oldDetails,provenance=null;
if(futureArg>=0){
 const f=JSON.parse(fs.readFileSync(process.argv[futureArg+1]));
 assert.ok(f.confirmedComplete===true&&f.provenance&&f.actionArchive?.complete===true&&f.actionArchive.start<=cutoff&&f.actionArchive.end>=f.through,'Complete official quotes, market calendar, actions and provenance required');
 assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(f.through)&&f.through>cutoff);
 const closed=new Set(f.closed),futureDates=Object.keys(f.quotes).sort();
 assert.ok(futureDates.length&&futureDates[0]>cutoff&&futureDates.at(-1)<=f.through);
 for(let d=new Date(cutoff+'T00:00:00Z'),end=new Date(f.through+'T00:00:00Z');d<end;){
  d.setUTCDate(d.getUTCDate()+1);const day=d.toISOString().slice(0,10);
  if(!Object.hasOwn(f.quotes,day)&&d.getUTCDay()!==0&&d.getUTCDay()!==6&&!closed.has(day))throw Error('Missing trading session '+day);
  if(Object.hasOwn(f.quotes,day)&&closed.has(day))throw Error('Quote on closed session '+day);
 }
 const isValid=r=>Array.isArray(r)&&r.length===8&&typeof r[0]==='string'&&/^[1-9]\d{3}$/.test(r[0])&&typeof r[1]==='string'&&['上市','上櫃'].includes(r[2])&&r.slice(3).every(Number.isFinite)&&r[7]>0&&r[5]>0&&r[5]<=Math.min(r[3],r[6])&&r[4]>=Math.max(r[3],r[6]);
 for(const d of futureDates){
  const i=db.dates.length,q=new Map();for(const r of f.quotes[d])if(isValid(r)){const id=r[2]+':'+r[0];if(q.has(id))throw Error('Duplicate '+d+' '+id);q.set(id,[i,r[3],r[4],r[5],r[6],r[7]]);}
  assert.ok(q.size>=500&&q.size>=.9*db.quotes.at(-1).size,'Incomplete quote universe '+d);
  db.dates.push(d);db.quotes.push(q);
 }
 const add=f.actionArchive.rows.filter(x=>x.date>cutoff&&x.date<=f.through);
 extendedArchive={...archive,end:f.through,rows:[...archive.rows,...add]};
 const terms=f.terms??{};for(const [k,t] of Object.entries(terms)){assert.ok(k.slice(0,10)>cutoff&&add.some(x=>x.date+'|'+x.id===k)&&t.source,'Only future action terms');}
 details={...oldDetails,...terms};provenance={...f.provenance,through:f.through,actionRows:add.length};
}
const hi=dates.length-1;db.hi=hi;
const act=E.actions(extendedArchive,details,dates),sig=E.scan(db,act);
assert.ok(sig.slice(lo-1,hi).every(s=>s.total>=500),'Insufficient scan');
const a=P.simulate(E,db,act,sig,lo,historicalHi,60,costs[0],'A'),c=P.simulate(E,db,act,sig,lo,historicalHi,60,costs[0],'C'),t=P.decisions(a.curve,c.curve,dates,lo,historicalHi);
// Freeze after the cutoff: no further buys/adds, so only the last already-known allocation is needed.
// Original exit logic uses daily rankings, 60-session rotation clock from each cohort start,
// C trailing exit and portfolio protection of the frozen account (not hypothetical new holdings).
for(let i=historicalHi+1;i<=hi;i++)t.set(i,t.get(historicalHi));
const key=x=>x.leg+'|'+x.id+'|'+(x.entryDate??x.date),milestones=[10,20,40,60];
function replay(group,start,end,through){
 let first=null,last=null,allClosed=null,marks={},firstPositive=null;
 let z=Z.simulate(E,db,act,sig,start,through,60,costs[0],'V45',t,group,S.POLICY,end,(i,x)=>{
  if(i===end)first=x;
  last=x;
  if(i>end&&x.pnl>0&&!firstPositive)firstPositive={date:x.date,sessions:i-end,pnl:x.pnl};
  if(i>end&&x.lots.length===0&&!allClosed)allClosed={date:x.date,sessions:i-end,pnl:x.pnl,closedPnl:x.closedPnl};
  if(milestones.includes(i-end))marks[i-end]=x;
 });
 assert.ok(first&&last);assert.equal(first.lots.length+first.closedTrades.length,z.entries);
 assert.ok(z.orders.every(o=>o.date<=dates[end]||!['買進','加碼'].includes(o.reason)),'No new orders after freeze');
 assert.ok(last.lots.every(h=>first.lots.some(x=>key(x)===key(h))),'Changed frozen cohort');
 function summarize(x){
  const cohortClosed=x.closedTrades.filter(h=>first.lots.some(b=>key(b)===key(h))),cohortClosedPnl=cohortClosed.reduce((a,h)=>a+h.pnl,0);
  return {date:x.date,pnl:x.pnl,closedPnl:x.closedPnl,livePnl:x.livePnl,cohortPnl:x.livePnl+cohortClosedPnl,cohortClosedPnl,closedCount:cohortClosed.length,remainingCount:x.lots.length,receivable:x.receivable,eq:x.eq};
 }
 const remaining=first.lots.map(h=>{
  const q=last.closedTrades.find(x=>key(x)===key(h)),live=last.lots.find(x=>key(x)===key(h));
  assert.ok((!!q)!=(!!live),'Lot lost or duplicate');
  return {key:key(h),initial:h.pnl,initialCost:h.cost,initialQty:h.qty,initialMark:h.mark,entryDate:h.date,id:h.id,leg:h.leg,final:q?.pnl??live.pnl,exitDate:q?.date??null,open:!q};
 });
 return {group,start:dates[start],cutoff:dates[end],lastDate:last.date,first:summarize(first),last:summarize(last),milestones:Object.fromEntries(Object.entries(marks).map(([n,x])=>[n,summarize(x)])),firstPositive,allClosed,remaining,
  snapshot:first,finalSnapshot:last,sellOrders:z.orders.filter(o=>o.date>dates[end]),futureActions:z.ledger.filter(x=>x.date>dates[end]),finalTrades:last.closedTrades.filter(h=>first.lots.some(b=>key(b)===key(h)))};
}
const current=groups.map(g=>{
 const q=replay(g,basePeriod.start,historicalHi,hi),m=saved.rows.find(x=>x.group===g).costs[0].periods.m6;
 assert.ok(Math.abs(q.first.pnl-m.pnl)<1e-6&&q.snapshot.closedTrades.length===m.trades&&q.snapshot.lots.length===m.open,'Original V49 snapshot mismatch');
 if(futureArg>=0){
  const frozen=read('research/v49-followup/outputs/snapshot.json').groups.find(x=>x.group===g);
  assert.deepEqual(q.snapshot,frozen.snapshot,'Frozen lot state mismatch');
 }
 return q;
});
console.log('Frozen and reconciled',current.map(q=>[q.group,q.first.pnl,q.snapshot.lots.length,new Set(q.snapshot.lots.map(h=>h.id)).size]));
const history=[],dailyExact=[];
const gridEnds=new Set();
if(futureArg<0){
 for(let end=lo+123;end<historicalHi;end+=21)for(const g of groups){
  gridEnds.add(end);const q=replay(g,end-123,end,historicalHi);
  const comparable=q.first.pnl<0&&q.first.closedPnl<0&&q.first.livePnl>0;
  history.push({group:g,start:q.start,cutoff:q.cutoff,lastDate:q.lastDate,comparable,first:q.first,last:q.last,milestones:q.milestones,firstPositive:q.firstPositive,allClosed:q.allClosed,remaining:q.remaining});
 }
 // Second, explicitly exploratory pass because 21-session grid had few exactly comparable cases.
 // Screen every historical endpoint using only its own cutoff. Extend exact matches only.
 for(let end=lo+123;end<historicalHi;end++)for(const g of groups){
  const z=replay(g,end-123,end,end);
  if(!(z.first.pnl<0&&z.first.closedPnl<0&&z.first.livePnl>0))continue;
  const q=replay(g,end-123,end,historicalHi);
  dailyExact.push({group:g,start:q.start,cutoff:q.cutoff,lastDate:q.lastDate,comparable:true,first:q.first,last:q.last,milestones:q.milestones,firstPositive:q.firstPositive,allClosed:q.allClosed,remaining:q.remaining});
 }
 console.log('Daily exact matches',dailyExact.length);
}
function ratio(a,b){return b?a/b:null;}
function counts(items){
 const comparable=items.filter(x=>x.comparable),finished=comparable.filter(x=>x.allClosed),positive=finished.filter(x=>x.allClosed.pnl>0),ever=comparable.filter(x=>x.firstPositive);
 const broader=items.filter(x=>x.first.pnl<0&&x.first.closedPnl<0),bFinished=broader.filter(x=>x.allClosed),bPositive=bFinished.filter(x=>x.allClosed.pnl>0);
 const under=items.flatMap(x=>x.remaining.filter(h=>h.initial<0)),resolved=under.filter(h=>!h.open),won=resolved.filter(h=>h.final>0);
 const underComparable=comparable.flatMap(x=>x.remaining.filter(h=>h.initial<0)),resolvedComparable=underComparable.filter(h=>!h.open),wonComparable=resolvedComparable.filter(h=>h.final>0);
 return {windows:items.length,comparable:comparable.length,finished:finished.length,positive:positive.length,finalRatio:ratio(positive.length,finished.length),unresolved:comparable.length-finished.length,everPositive:ever.length,broader:{cases:broader.length,finished:bFinished.length,positive:bPositive.length,ratio:ratio(bPositive.length,bFinished.length),unresolved:broader.length-bFinished.length},
  milestones:Object.fromEntries(milestones.map(n=>{const obs=comparable.filter(x=>x.milestones[n]),pos=obs.filter(x=>x.milestones[n].pnl>0);return [n,{observed:obs.length,positive:pos.length,ratio:ratio(pos.length,obs.length)}]})),
  underwater:{total:under.length,resolved:resolved.length,positive:won.length,ratio:ratio(won.length,resolved.length),unresolved:under.length-resolved.length},
  underwaterComparable:{total:underComparable.length,resolved:resolvedComparable.length,positive:wonComparable.length,ratio:ratio(wonComparable.length,resolvedComparable.length),unresolved:underComparable.length-resolvedComparable.length}};
}
function episodes(g){
 const matches=dailyExact.filter(x=>x.group===g);const out=[];
 for(const x of matches){const prev=out.at(-1);if(prev&&dates.indexOf(x.cutoff)===dates.indexOf(prev.at(-1).cutoff)+1)prev.push(x);else out.push([x]);}
 return out.map(xs=>{const {remaining,...representative}=xs[0];return {start:xs[0].cutoff,end:xs.at(-1).cutoff,count:xs.length,representative};});
}
const result={version:'49-fixed-cohort-followup',sourceCommit:'8f113a43b1053c12020c19ce5534b186c1811e5a',cutoff,through:dates[hi],sessionsSinceCutoff:hi-historicalHi,verification:{normalizedMatches,rawMatches,files:Object.keys(pins.inputs).length},provenance,policy:{window:124,step:21,milestones,freeze:'no new buys or adds; same sell rules/rotation clock; no forced liquidation; frozen account risk',comparable:'total<0, closed<0, open>0',final:'first all holdings closed; positive total net equity pnl including accrued entitlements'},current,historyFilePattern:'history-GROUP.json',exactDailyStats:Object.fromEntries(groups.map(g=>[g,{...counts(dailyExact.filter(x=>x.group===g)),screenedWindows:futureArg<0?historicalHi-(lo+123):0,episodes:episodes(g)}])),statistics:Object.fromEntries(groups.map(g=>[g,counts(history.filter(x=>x.group===g))]))};
fs.mkdirSync(out);
fs.writeFileSync(path.join(out,'snapshot.json'),JSON.stringify({cutoff,sourceCommit:result.sourceCommit,groups:current.map(x=>({group:x.group,start:x.start,first:x.first,snapshot:x.snapshot}))})+'\n');
fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(result)+'\n');
if(futureArg<0)for(const group of groups){
 fs.writeFileSync(path.join(out,'history-'+group+'.json'),JSON.stringify({group,grid:history.filter(x=>x.group===group),exactDaily:dailyExact.filter(x=>x.group===group)})+'\n');
}
const header=['group','stock','leg','entryDate','shares','adjustedEntry','cost','lastClose','netPnl','pending','high','trailLine'];
const csv=[header.join(',')];for(const q of current)for(const h of q.snapshot.lots)csv.push([q.group,h.id,h.leg,h.date,h.qty,h.entry,h.cost,h.mark,h.pnl,h.pending??'',h.high,h.line??''].join(','));
fs.writeFileSync(path.join(out,'frozen-holdings.csv'),'\ufeff'+csv.join('\r\n')+'\r\n');
console.log(JSON.stringify(result.statistics,null,2));
