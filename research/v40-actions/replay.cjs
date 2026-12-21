'use strict';
function build(db,archive,base,original,details,manifest,E,V,M,names={}){
 const {dates,quotes}=db,oldSig=V.scan(quotes);let checks=0;
 for(const [m,h] of Object.entries(E.periods))for(const [p,lo] of [['full',base.warmup],['test',dates.indexOf(base.split)]])for(const [k,f] of [['groups',1],['stress',2]])for(const g of 'ABCDE'){
  const z=M.measure(V.simulate(db,oldSig,lo,dates.length-1,h,{...base.assumptions,slip:base.assumptions.slip*f},g),dates[lo],dates.at(-1),true),old=original.strategies[m][p][k][g];
  for(const field of E.fields){const a=z[field],b=old[field];if(!(a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7)))throw Error('Baseline mismatch '+[m,p,k,g,field,a,b]);checks++}
 }
 const report=E.comparison(db,archive,base,original,details),signals=report.signals;delete report.signals;
 const prefixDates=dates.slice(0,300),prefix=E.scan({dates:prefixDates,quotes:quotes.slice(0,300)},E.actions({...archive,rows:archive.rows.filter(z=>z.date<=prefixDates.at(-1))},details,prefixDates));
 if(JSON.stringify(signals.slice(0,300).map(({date,...s})=>s))!==JSON.stringify(prefix))throw Error('Prefix invariance failed');
 const dayRank=dates.map((d,i)=>{const a=oldSig[i],b=signals[i],oldIds=a.picks.map(x=>x.id),newIds=b.picks.map(x=>x.id);return {date:d,beforeTotal:a.total,afterTotal:b.total,beforeBreadth:a.breadth,afterBreadth:b.breadth,before:oldIds,after:newIds,overlap:oldIds.filter(id=>newIds.includes(id)).length,rankChanged:oldIds.join()!==newIds.join()}});
 const tested=dayRank.slice(base.warmup-1,-1),latest={before:{...oldSig.at(-1),picks:oldSig.at(-1).picks.map(x=>({...x,name:names[x.id]}))},after:{...signals.at(-1),picks:signals.at(-1).picks.map(x=>({...x,name:names[x.id]}))}};
 report.audit={inputCommit:manifest.commit,baselineChecks:checks,rows:quotes.reduce((s,q)=>s+q.size,0),firstDate:dates[0],prefixInvariant:true,nonSession:report.archive.shifted.length,rankDays:tested.length,changed:tested.filter(x=>x.rankChanged).length,changedMembership:tested.filter(x=>x.overlap<10).length,meanOverlap:tested.reduce((s,x)=>s+x.overlap,0)/tested.length};
 const compact={...report,strategies:{}},ledger={},csv=['mode,period,slippage,group,version,trades,win,payoffRatio,pnl,cagr,dd,meanInvested,open,receivable,paid'],unique={},table=[];
 for(const [m,z] of Object.entries(report.strategies)){compact.strategies[m]={};for(const [p,v] of Object.entries(z)){compact.strategies[m][p]={};for(const [k,rr] of Object.entries(v)){compact.strategies[m][p][k]={};for(const [g,x] of Object.entries(rr)){
  const tag=[m,p,k,g].join('/'),a=x.after;ledger[tag]={events:a.ledger,settlements:a.settlements,positions:a.positions,orders:a.orders,jumps:a.jumps};
  for(const e of a.ledger)unique[e.date+'|'+e.id]=e;
  const y={...a};for(const k of ['ledger','settlements','positions','orders','jumps'])delete y[k];y.jumpCount=a.jumps.length;compact.strategies[m][p][k][g]={before:x.before,after:y,delta:x.delta};
  for(const [version,v] of [['before',x.before],['after',a]])csv.push([m,p,k,g,version,...E.fields.map(f=>v[f]??''),v.receivable??'',v.paid??''].join(','));
  if(p==='full'&&k==='groups')table.push([m,g,...E.fields.map(f=>[x.before[f],a[f]]),z.test.groups[g].after.pnl,z.full.stress[g].after.pnl]);
 }}}}
 const qcounts={};for(const e of Object.values(unique))qcounts[e.quality]=(qcounts[e.quality]||0)+1;compact.audit.heldUnique=qcounts;compact.audit.syntheticHeld=Object.values(unique).filter(x=>x.quality==='synthetic');
 const ids=['上市:4763','上櫃:5314','上市:6919','上市:6949','上市:2371'];
 const fixtures=archive.rows.filter(e=>ids.includes(e.id)&&/TWTB8U|pvChgRslt|TWTAUU/.test(e.source)).map(e=>{const i=dates.indexOf(e.date);let j=i-1;while(j>=0&&!quotes[j].has(e.id))j--;return {event:e,prior:{date:dates[j],bar:quotes[j].get(e.id)},effective:{date:dates[i],bar:quotes[i].get(e.id)}}});
 return {compact,ledger,csv:csv.join('\n')+'\n',ranking:{latest,audit:compact.audit,days:dayRank},fixtures,table};
}
module.exports={build};
