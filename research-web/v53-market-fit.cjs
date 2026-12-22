'use strict';
// Research-only profit-first walk-forward overlay. Does not edit the five frozen strategies.
const assert=require('node:assert/strict'),S=require('./engine/research/v53-dual-mode/simulator.cjs');
const groups=['A','B','C','D','E'],LOOKBACK=252,MIN=20,ANNUAL=252;
const annual=(log,n)=>n>=MIN?Math.expm1(log*ANNUAL/n):null;
function analyze({db,act,all,states,feature,cfg,hi,capital,historical}){
 const lo=db.lo, cut=db.dates.findIndex(d=>d===historical.periods.calendar6m.from);
 const replay=(g,l,h,s=all[g])=>S.simulate(db,act,s,l,hi,h,cfg,'E',states,feature,{dual:g!=='A'});
 const rows=[],fits=[];
 for(const horizon of [5,15,60,120]){
  const full=Object.fromEntries(groups.map(g=>[g,replay(g,lo,horizon)]));
  for(const g of groups){const ref=historical.rows.find(r=>r.group===g&&r.period==='full'&&r.horizon===horizon&&r.cost==='base');assert(Math.abs(full[g].pnl-ref.pnl)<.001,'Frozen result mismatch '+g+' '+horizon)}
  const choices=rollingChoices({db,states,full,capital}),combo=choices.map((x,i)=>all[x.group][i]);
  for(const [period,start] of [['full',lo],['calendar6m',cut]]){
   const sims=period==='full'?full:Object.fromEntries(groups.map(g=>[g,replay(g,start,horizon)]));
   for(let state=0;state<=4;state++){
    let n=0;const totals=Object.fromEntries(groups.map(g=>[g,0]));
    for(let i=start;i<=hi;i++)if(states[i-1].ready&&states[i-1].state===state){
     n++;for(const g of groups){const c=sims[g].curve,j=i-start;totals[g]+=Math.log(c[j].eq/(j?c[j-1].eq:capital))}
    }
    rows.push({period,horizon,state,n,groups:Object.fromEntries(groups.map(g=>[g,{return:Math.expm1(totals[g]),annual:annual(totals[g],n)}]))});
   }
   const z=S.simulate(db,act,combo,start,hi,horizon,cfg,'E',states,feature,{dual:true});
   const selected=Object.fromEntries(groups.map(g=>[g,0]));for(let i=start;i<=hi;i+=horizon)selected[choices[i-1].group]++;
   fits.push({period,horizon,group:'AUTO',pnl:z.pnl,cagr:z.cagr,dd:z.dd,win:z.win,trades:z.trades,open:z.open,selected,quality:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length});
  }
  if(horizon===60)var asof=choices[hi];
 }
 return {date:db.dates[hi],lookback:LOOKBACK,minSamples:MIN,rows,fits,asof,method:'前一交易日已確認環境歸因；獲利優先、滾動252交易日、同環境至少20日、僅換股日執行，原風控保留；多頭規則相同與樣本不足用A，極端空頭不新倉。條件年化為數學推算，非可獨立交易績效。'};
}
function rollingChoices({db,states,full,capital}){
 const lo=db.lo;
 const logs=Object.fromEntries(groups.map(g=>[g,full[g].curve.map((c,j)=>Math.log(c.eq/(j?full[g].curve[j-1].eq:capital)))]));
 function choose(i){
   const state=states[i].state;
   if(!states[i].ready||state===0)return {group:'A',n:0,reason:'極端空頭：原策略新倉資金乘數 0%'};
   if(state>=3)return {group:'A',n:0,reason:'多頭五組新倉規則相同，使用 A 對照組'};
   const a=Math.max(lo,i-LOOKBACK+1),s={};let n=0;for(const g of groups)s[g]=0;
   for(let j=a;j<=i;j++)if(states[j-1].ready&&states[j-1].state===state){n++;for(const g of groups)s[g]+=logs[g][j-lo]}
   if(n<MIN)return {group:'A',n,reason:'歷史同環境樣本不足，使用 A'};
   const ranked=[...groups].sort((a,b)=>s[b]-s[a]||a.localeCompare(b));
   return {group:ranked[0],n,reason:'僅用當時前252交易日同環境累計報酬排序',scores:Object.fromEntries(groups.map(g=>[g,annual(s[g],n)]))};
  }
 const choices=db.dates.map((_,i)=>i<lo?{group:'A',n:0}:choose(i));
 return choices;
}
module.exports={analyze,rollingChoices};
