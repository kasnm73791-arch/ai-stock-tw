'use strict';
// All windows are independent paper portfolios with identical assumptions. Also
// compare continuous portfolios marked at the closing equity preceding each period.
function run(E,C,db,base,archive,terms,baselines,inputCommit,onProgress=()=>{}){
 const {dates,lo,hi,cut}=db,act=E.actions(archive,terms,dates),sig=E.scan(db,act);
 if(sig.slice(lo-1,hi).some(s=>s.total<500))throw Error('Insufficient universe');
 const cutoff=m=>{const d=new Date(dates[hi]+'T00:00:00Z'),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-m);d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return d.toISOString().slice(0,10)};
 const start=m=>dates.findIndex((d,i)=>i>=lo&&d>cutoff(m));
 const periods=[{id:'full',label:'兩年',start:lo},{id:'m12',label:'近12個月',start:start(12)},{id:'q25',label:'後25%',start:cut},{id:'m6',label:'近6個月',start:start(6)},{id:'m3',label:'近3個月',start:start(3)},{id:'m1',label:'近1個月',start:start(1)}];
 if(periods.some(p=>p.start<lo||p.start>hi))throw Error('invalid window');
 const scenarios=C.costs(base.assumptions),rows=[];
 const metrics=q=>[q.pnl,q.trades,q.dd,q.win],same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b)));
 let checks=0,simulations=0;
 function check(a,b,label){if(!metrics(a).every((v,i)=>same(v,b[i])))throw Error('Baseline mismatch '+label);checks++;}
 function simulate(mode,g,s,e,c){simulations++;const z=E.simulate(db,act,sig,s,e,C.HORIZONS[mode],c,g);return {metrics:{...C.compact(z,dates[s],dates[e],base.capital),synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,unverified:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length},curve:z.curve};}
 for(const [mode,g] of [...baselines.map(o=>[o.mode,o.group]),['long60','H'],['long60','R']]){
  const prior=baselines.find(x=>x.mode===mode&&x.group===g),row={mode,group:g,costs:[],rolling:[],mismatches:[]};
  for(const c of scenarios){
   const a=simulate(mode,g,lo,hi,c),cr={id:c.id,label:c.label,full:a.metrics,periods:{},continuous:{}};
   for(const pe of periods){const z=pe.id==='full'?a:simulate(mode,g,pe.start,hi,c);cr.periods[pe.id]=z.metrics;const i=pe.start-lo,begin=i===0?base.capital:a.curve[i-1].eq;let peak=begin,dd=0;for(const d of a.curve.slice(i)){peak=Math.max(peak,d.eq);dd=Math.min(dd,d.eq/peak-1)}const end=a.curve.at(-1).eq;cr.continuous[pe.id]={from:dates[pe.start],to:dates[hi],startEquity:begin,endEquity:end,pnl:end-begin,return:end/begin-1,dd};}
   cr.recent=cr.periods.q25;
   if(prior){const b=prior.costs.find(x=>x.id===c.id);for(const k of ['full','recent'])check(cr[k],b[k],mode+g+c.id+k)}
   row.costs.push(cr)
  }
  for(const {length,step} of C.POLICY.windows){
   const windows=C.windows(lo,hi,length,step).map(([s,e])=>({from:dates[s],to:dates[e],base:simulate(mode,g,s,e,scenarios[0]).metrics,slip2:simulate(mode,g,s,e,scenarios[1]).metrics}));
   if(prior){const p=prior.rolling.find(x=>x.length===length);for(let i=0;i<windows.length;i++){check(windows[i].base,p.windows[i][0],mode+g+length+i+'base');check(windows[i].slip2,p.windows[i][1],mode+g+length+i+'slip2')}}
   row.rolling.push({length,step,windows,summary:C.summarize(windows,C.POLICY)});
  }
  row.originalPerformance=C.grade(row);row.strictPerformance=C.grade(row,{...C.POLICY,maxDrawdown:.10});
  const f=row.costs[0].full;
  row.extended={targets:{twoYearProfit:f.pnl>=500000,annualReturn:f.cagr>=.20,fullMaxDrawdown:f.dd>=-.1},periods:Object.fromEntries(periods.filter(x=>x.id!=='full').map(p=>{const arr=row.costs.map(c=>c.periods[p.id]);return [p.id,{allCostsPositive:arr.every(z=>z.pnl>0),anyCostDrawdownExceeds10:arr.some(z=>z.dd<-.1),minimumCloses:Math.min(...arr.map(z=>z.trades)),sufficient:arr.every(z=>z.trades>=10)}]})),quality:'U (warmup corporate actions incomplete; no independent unseen period)'};
  rows.push(row);onProgress(rows.length);
 }
 return {version:'44-research',scope:'research only; no orders; original main untouched',inputCommit,capital:base.capital,periods:periods.map(p=>({...p,from:dates[p.start],to:dates[hi],sessions:hi-p.start+1})),checks,simulations,rows,quality:{warmupCovered:archive.start<=dates[0],archiveStart:archive.start,warmupStart:dates[0],heldSynthetic:rows.flatMap(r=>r.costs.flatMap(c=>Object.values(c.periods))).reduce((s,z)=>s+z.synthetic,0)}};
}
module.exports={run};
