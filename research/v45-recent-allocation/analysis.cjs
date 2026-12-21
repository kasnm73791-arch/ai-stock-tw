'use strict';
const GROUPS=['A','C','F25','F50','F75','H','R','V45'];
function extractBaseline(r){return {periods:r.periods,rows:r.rows.filter(x=>x.mode==='long60'&&['A','C','H','R'].includes(x.group)).map(x=>({group:x.group,costs:x.costs.map(c=>({id:c.id,periods:Object.fromEntries(Object.entries(c.periods).map(([k,v])=>[k,metrics(v)]))})),rolling:x.rolling.map(w=>({length:w.length,windows:w.windows.map(w=>[metrics(w.base),metrics(w.slip2)])}))}))};}
const metrics=q=>[q.pnl,q.trades,q.dd,q.win,q.payoffRatio,q.entries,q.meanInvested,q.open,q.blocked,q.stale,q.jumps];
const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b)));
const eqJSON=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function run(P,E,C,db,base,archive,terms,baseline,inputCommit,onProgress=()=>{}){
 const {lo,hi,cut,dates}=db,act=E.actions(archive,terms,dates),sig=E.scan(db,act),scenarios=C.costs(base.assumptions);
 if(sig.slice(lo-1,hi).some(s=>s.total<500))throw Error('Insufficient universe');
 const periods=baseline.periods;
 if(periods.some(p=>p.from!==dates[p.start]||p.to!==dates[hi]||p.sessions!==hi-p.start+1)||periods[0].start!==lo||periods.find(p=>p.id==='q25').start!==cut)throw Error('Pinned window mismatch');
 let simulations=0,checks=0,rows=[];const prefixEnd=lo+Math.floor((hi-lo)/2);
 const shadow=(g,end)=>{simulations++;return P.simulate(E,db,act,sig,lo,end,60,scenarios[0],g)};
 const a=shadow('A',hi),c=shadow('C',hi),targets=P.decisions(a.curve,c.curve,dates,lo,hi);
 const pa=shadow('A',prefixEnd),pc=shadow('C',prefixEnd),pt=P.decisions(pa.curve,pc.curve,dates,lo,prefixEnd);
 if(!eqJSON(a.curve.slice(0,pa.curve.length),pa.curve)||!eqJSON(c.curve.slice(0,pc.curve.length),pc.curve)||[...pt].some(([i,v])=>!eqJSON(v,targets.get(i))))throw Error('Prefix invariance failed');
 const px=P.simulate(E,db,act,sig,lo,prefixEnd,60,scenarios[0],'V45',pt);simulations++;
 const compact=(z,s,e)=>({...C.compact(z,dates[s],dates[e],base.capital),synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,unverified:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,maxNames:z.maxNames??null,maxLots:z.maxLots??null});
 const sim=(g,s,e,cfg)=>{let z;if(cfg.id==='base'&&s===lo&&e===hi&&g==='A')z=a;else if(cfg.id==='base'&&s===lo&&e===hi&&g==='C')z=c;else{simulations++;z=['H','R'].includes(g)?E.simulate(db,act,sig,s,e,60,cfg,g):P.simulate(E,db,act,sig,s,e,60,cfg,g,targets)}return {z,metrics:compact(z,s,e)}};
 const check=(z,ref,label)=>{const got=metrics(z),bad=got.map((v,i)=>same(v,ref[i])?null:i).filter(x=>x!==null);if(bad.length)throw Error('Baseline mismatch '+label+' '+bad+' '+JSON.stringify([got,ref]));checks++};
 for(const g of GROUPS){
  const prior=baseline.rows.find(x=>x.group===g),row={group:g,mode:'long60',costs:[],rolling:[],mismatches:[]};
  for(const cfg of scenarios){
   const full=sim(g,lo,hi,cfg),cost={id:cfg.id,label:cfg.label,full:full.metrics,periods:{},continuous:{}};
   if(cfg.id==='base'&&g==='V45'&&!eqJSON(full.z.curve.slice(0,px.curve.length),px.curve))throw Error('Adaptive prefix mismatch');
   for(const p of periods){const result=p.id==='full'?full:sim(g,p.start,hi,cfg),z=result.metrics;cost.periods[p.id]=z;
    const i=p.start-lo,begin=i===0?base.capital:full.z.curve[i-1].eq,end=full.z.curve.at(-1).eq;let peak=begin,dd=0;for(const d of full.z.curve.slice(i)){peak=Math.max(peak,d.eq);dd=Math.min(dd,d.eq/peak-1)}cost.continuous[p.id]={pnl:end-begin,return:end/begin-1,dd,startEquity:begin,endEquity:end};
    if(prior)check(z,prior.costs.find(c=>c.id===cfg.id).periods[p.id],g+cfg.id+p.id);
   }
   cost.recent=cost.periods.q25;
   if(cfg.id==='base'){row.curve=full.z.curve.map(d=>({date:d.date,eq:d.eq,invested:d.invested,...(d.targetA===undefined?{}:{targetA:d.targetA,A:d.A,C:d.C,cash:d.cash,receivable:d.receivable})}));row.rotations=full.z.rotations??[];row.trades=full.z.tradesDetail??[];row.heldSynthetic=full.z.ledger.filter(e=>e.quality==='synthetic').map(e=>({date:e.date,id:e.id}));}
   row.costs.push(cost)
  }
  for(const {length,step} of C.POLICY.windows){const windows=C.windows(lo,hi,length,step).map(([s,e])=>({from:dates[s],to:dates[e],base:sim(g,s,e,scenarios[0]).metrics,slip2:sim(g,s,e,scenarios[1]).metrics}));
   if(prior){const ref=prior.rolling.find(w=>w.length===length);windows.forEach((w,i)=>{check(w.base,ref.windows[i][0],g+length+i+'base');check(w.slip2,ref.windows[i][1],g+length+i+'stress')})}
   row.rolling.push({length,step,windows,summary:C.summarize(windows,C.POLICY)});
  }
  row.performance=C.grade(row,{...C.POLICY,maxDrawdown:.10});
  const f=row.costs[0].full;row.targets={profit:f.pnl>=500000,cagr:f.cagr>=.20,fullDD:f.dd>=-.1,allPeriods:Object.fromEntries(periods.filter(p=>p.id!=='full').map(p=>{const zs=row.costs.map(c=>c.periods[p.id]);return [p.id,{positiveAllCosts:zs.every(z=>z.pnl>0),minClosed:Math.min(...zs.map(z=>z.trades)),sufficient:zs.every(z=>z.trades>=10),maxDDAllCosts:Math.min(...zs.map(z=>z.dd))}]})),formalPass:false};
  rows.push(row);onProgress(rows.length,g);
 }
 const reviews=[...new Map([...targets.values()].map(v=>[v.date,v])).values()];
 return {version:'45-research',inputCommit,capital:base.capital,periods,policy:P.POLICY,checks,simulations,audit:{prefixInvariant:true,prefixEnd:dates[prefixEnd],shadowCosts:'base',maxNames:10,archiveStart:archive.start,warmupStart:dates[0],warmupCovered:archive.start<=dates[0],syntheticCases:rows.flatMap(x=>x.costs.flatMap(c=>Object.entries(c.periods).filter(([p,z])=>z.synthetic).map(([p,z])=>({group:x.group,cost:c.id,period:p,count:z.synthetic}))))},reviews,rows};
}
module.exports={run,extractBaseline,metrics};
