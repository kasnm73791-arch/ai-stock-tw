'use strict';
// Research-only combined V4.0 corporate-action + stricter validator.
// Exact same scopes, capital and policy for before and after.
function near(a,b){return a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b)));}
function assertSame(a,b,fields,label){const diff=fields.filter(f=>!near(a[f],b[f]));if(diff.length)throw Error(label+': '+diff.join(','));}
function compactWithQuality(C,z,from,to,capital){
 const q={};let incomplete=0,unverified=0,fractional=0,unpaid=0;
 for(const e of z.ledger){
  q[e.quality]=(q[e.quality]||0)+1;
  if(!['verified','declinedSubscription','announcedTerms'].includes(e.quality))unverified++;
  if(e.cashClaim>0&&!e.payDate)unpaid++;
  if(e.fractionalDiscarded>1e-8)fractional++;
  if((e.cashClaim>0&&!e.payDate)||(e.afterQty>e.beforeQty&&e.kind==='rights'&&!e.shareDate))incomplete++;
 }
 return {...C.compact(z,from,to,capital),dataQuality:{events:z.ledger.length,quality:q,unverified,incomplete,fractional,unpaid,
   synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,paid:z.paid,receivable:z.receivable},eventKeys:[...new Set(z.ledger.map(e=>e.date+'|'+e.id))]};
}
function mergeTerms(base,supplement,archive){
 const result={...base},keys=new Set(archive.rows.map(e=>e.date+'|'+e.id));
 for(const [k,t] of Object.entries(supplement)){
  const date=k.slice(0,10);
  if(Object.hasOwn(result,k)||!keys.has(k)||!t.source||!/^\d{4}-\d{2}-\d{2}$/.test(t.observedAt)||t.observedAt>date)throw Error('Invalid or future-known supplement '+k);
  if(t.shareDate&&(!t.shareKnownAt||t.shareKnownAt>t.shareDate||!t.shareSource))throw Error('Unverified share delivery '+k);
  result[k]=t;
 }return result;
}
function run(db,base,archive,terms,oldEngine,E,C,verified,oldValidation,provenance){
 const {dates,quotes,lo,hi,cut}=db,act=E.actions(archive,terms,dates);
 if(!archive.complete||archive.start>dates[lo]||archive.end<dates[hi])throw Error('Action archive missing evaluation period');
 const before=C.run(db,base,oldEngine,provenance);
 if(before.rows.some(r=>r.mismatches.length))throw Error('V4.0 baseline mismatch');
 const fields=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps'];
 let beforeChecks=0,correctedChecks=0,previousValidatorChecks=0;
 const prior=new Map(oldValidation.rows.map(r=>[r.mode+'|'+r.group,r]));
 for(const r of before.rows){
  const p=prior.get(r.mode+'|'+r.group);if(!p)throw Error('Prior validator row missing');
  for(let i=0;i<r.costs.length;i++)for(const period of ['full','recent']){
   assertSame(r.costs[i][period],p.costs[i][period],fields,'Previous validator costs '+r.mode+r.group);
   previousValidatorChecks++;
   if(i<2)beforeChecks++;
  }
  for(let k=0;k<r.rolling.length;k++)for(let j=0;j<r.rolling[k].windows.length;j++)for(const id of ['base','slip2']){
   const a=r.rolling[k].windows[j],b=p.rolling[k].windows[j];
   if(a.from!==b.from||a.to!==b.to)throw Error('Rolling windows differ');
   assertSame(a[id],b[id],fields,'Previous validator rolling '+r.mode+r.group);
   previousValidatorChecks++;
  }
 }
 const signals=E.scan(db,act);if(signals.slice(lo-1,hi).some(s=>s.total<500))throw Error('Adjusted eligible universe insufficient');
 // Prefix invariance: future effective actions cannot influence past signals.
 const checkAt=lo+Math.floor((hi-lo)/2),prefixDb={dates:dates.slice(0,checkAt+1),quotes:quotes.slice(0,checkAt+1)},prefixAct=E.actions({...archive,rows:archive.rows.filter(x=>x.date<=dates[checkAt])},terms,prefixDb.dates);
 const prefix=E.scan(prefixDb,prefixAct);
 if(JSON.stringify(prefix)!==JSON.stringify(signals.slice(0,checkAt+1)))throw Error('Future action prefix mismatch');
 const warmupCovered=archive.start<=dates[0],qualityGlobal={archiveComplete:archive.complete,archiveStart:archive.start,archiveEnd:archive.end,warmupStart:dates[0],warmupCovered,archiveRows:archive.rows.length,eligibleActionRows:act.all.size,actionCounts:act.counts,shiftedEvents:act.shifted,exactLedgerComplete:false};
 const scenarios=C.costs(base.assumptions),rows=[],allHeld=new Map();
 const addHeld=z=>{for(const e of z.ledger){const k=e.date+'|'+e.id;let a=allHeld.get(k);if(!a){a={...e,encounters:0};allHeld.set(k,a)}a.encounters++;}};
 for(const r of before.rows){
  const {mode,horizon,group}=r;
  const sim=(a,b,c)=>{const z=E.simulate(db,act,signals,a,b,horizon,c,group);addHeld(z);return compactWithQuality(C,z,dates[a],dates[b],base.capital);};
  const costs=scenarios.map(c=>({id:c.id,label:c.label,fee:c.fee,tax:c.tax,slip:c.slip,full:sim(lo,hi,c),recent:sim(cut,hi,c)}));
  // Confirm against the previous independently run corporate-action experiment, not the uncorrected baseline.
  for(const [i,key] of [[0,'groups'],[1,'stress']])for(const [period,which] of [['full','full'],['test','recent']]){
   const expected=verified.strategies[mode][period][key][group].after;
   assertSame(costs[i][which],expected,E.fields,'Verified actions replay '+mode+group+key+period);correctedChecks++;
  }
  const rolling=C.POLICY.windows.map(({length,step})=>{
   const windows=C.windows(lo,hi,length,step).map(([a,b])=>({from:dates[a],to:dates[b],base:sim(a,b,scenarios[0]),slip2:sim(a,b,scenarios[1])}));
   return {length,step,summary:C.summarize(windows,C.POLICY),windows};
  });
  const after={mode,horizon,group,costs,rolling,mismatches:[]};
  after.performanceVerdict=C.grade(after);
  const metrics=[...costs.flatMap(c=>[c.full,c.recent]),...rolling.flatMap(w=>w.windows.flatMap(x=>[x.base,x.slip2]))];
  const dataIssues=[];
  if(!warmupCovered)dataIssues.push('公司行動快照未涵蓋暖機開始日，早期動能訊號不能證實完全還原');
  if(metrics.some(x=>x.dataQuality.unverified))dataIssues.push('持倉有參考價差、推算面額、未核實權息條款或估算匯率');
  if(metrics.some(x=>x.dataQuality.incomplete))dataIssues.push('持倉有未確認付款日或配股入帳日');
  if(metrics.some(x=>x.dataQuality.fractional))dataIssues.push('存在未核實的畸零股補償');
  if(metrics.some(x=>x.dataQuality.synthetic))dataIssues.push('存在 synthetic 等值部位（不代表真實股票股數）');
  if(act.shifted.length)dataIssues.push('休市事件按下一交易日套用，未核實逐筆改期公告');
  const p=after.performanceVerdict;after.verdict={...p,tier:p.tier==='C'?'C':dataIssues.length?'U':p.tier,pass:p.pass&&!dataIssues.length,missing:[...new Set([...p.missing,...dataIssues])]};
  const b=r.costs[0].full,a=after.costs[0].full;
  const delta=Object.fromEntries(['trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open'].map(k=>[k,Number.isFinite(b[k])&&Number.isFinite(a[k])?a[k]-b[k]:null]));
  rows.push({mode,horizon,group,before:r,after,delta});
 }
 const held=[...allHeld.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));let counts={};for(const e of held)counts[e.quality]=(counts[e.quality]||0)+1;
 return {version:'40-actions-validation-1.0',researchOnly:true,actualFrom:base.actualFrom,actualEnd:base.actualEnd,split:base.split,days:base.days,warmup:base.warmup,capital:base.capital,policy:C.POLICY,assumptions:base.assumptions,
  provenance,audit:{beforeChecks,previousValidatorChecks,correctedChecks,prefixInvariant:true,quoteDays:dates.length,quoteRows:quotes.reduce((n,q)=>n+q.size,0),heldDistinct:held.length,heldQualityCounts:counts,syntheticHeld:held.filter(e=>e.quality==='synthetic')},qualityGlobal,held,rows};
}
module.exports={run,near,assertSame,compactWithQuality,mergeTerms};
