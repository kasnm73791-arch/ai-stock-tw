'use strict';
function evaluate({C,E,I,S,U,Macro,db,base,archive,terms,indexCache,chips,financial,macroRaw}){
 const {dates,quotes,lo,hi,cut}=db,act=E.actions(archive,terms,dates),market=S.market(dates,indexCache),first=market.findIndex(x=>x.full),start=first+1,recent=dates.indexOf('2026-06-18'),training=market.findIndex(x=>x.close!==null)+1;
 const check=(x,m)=>{if(!x)throw Error(m)};
 check(first>=lo&&recent>start&&hi>=recent,'index warmup');
 for(let i=training-1;i<=hi;i++)check(market[i].close!==null,'index date gap '+dates[i]);
 const {signals,dist}=S.scan(db,act,market,chips,financial),costs=C.costs(base.assumptions).slice(0,2),history={},isolated=[],rows=[],audit={quoteRows:quotes.reduce((n,q)=>n+q.size,0),quoteDays:dates.length,firstFullIndex:dates[first],shadowRuns:0,tradeChecks:0,prefixChecks:0};
 const periods=[['index252',start],['calendar6m',recent],['last25',cut],['last63',hi-62],['earlyBearOnly',training]];
 const summary=(z,a,b,pol,actualSignals=signals)=>{let prev=1e6;const state={};for(let i=a;i<=b;i++){const n=market[i-1].state,q=z.curve[i-a],v=state[n]??={days:0,pnl:0,entries:0,activeDays:0};v.days++;v.pnl+=q.eq-prev;v.activeDays+=+(q.open>0);prev=q.eq;}
 for(const t of z.trace){const i=dates.indexOf(t.signalDate);check(dates[i+1]===t.date&&actualSignals[t.group][i].picks.some(x=>x.id===t.id&&x.entryAllowed!==false)&&pol[i].group===t.group,'invalid entry '+t.date);state[market[i].state].entries++;audit.tradeChecks++;}
 check(Math.abs(Object.values(state).reduce((n,x)=>n+x.pnl,0)-z.pnl)<1e-6,'pnl attribution');
 return {pnl:z.pnl,cagr:z.cagr,dd:z.dd,trades:z.trades,entries:z.entries,win:z.win,payoff:z.payoffRatio,meanInvested:z.meanInvested,open:z.open,realized:z.realized,unrealized:z.unrealized,blocked:z.blocked,stale:z.stale,jumps:z.jumps.length,unresolved:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,switches:z.switches,state};
 };
 for(const s of S.TIERS){
 const candidates=s==='extreme'?['E-1']:S.family(s)==='bull'?[...S.bull,'E-1']:[...S.defense,'E-1'];history[s]={};
 for(const c of candidates){const pol=S.shadow(market,c,s),z=U.simulate(db,act,signals,pol,training,hi,costs[0]);audit.shadowRuns++;const a=[],entries={};for(const t of z.trace)entries[t.date]=(entries[t.date]??0)+1;let prev=1e6;
 for(let i=training;i<=hi;i++){const q=z.curve[i-training];a[i]={log:Math.log(q.eq/prev),entries:entries[q.date]??0,invested:q.invested};prev=q.eq;}history[s][c]=a;
 for(const [period,from] of periods.slice(0,2))for(const cfg of costs){const zz=U.simulate(db,act,signals,pol,from,hi,cfg);isolated.push({s,c,period,cost:cfg.id,...summary(zz,from,hi,pol)});audit.shadowRuns++;}
 if(s==='weak'||s==='extreme'){for(const cfg of costs){const zz=U.simulate(db,act,signals,pol,training,first,cfg);isolated.push({s,c,period:'partial2025',cost:cfg.id,...summary(zz,training,first,pol)});audit.shadowRuns++;}}
 }
 }
 const policies={AUTO_TECH:S.choose(market,history,training,'tech'),AUTO_PROXY:S.choose(market,history,training,'proxy'),FIXED_A5:S.choose(market,history,training,'fixed'),BULL_CASH:S.choose(market,history,training,'bullcash'),ALWAYS_M:market.map(()=>({state:'bull',group:'M',horizon:60,cap:.60,regime:'unconditional'}))};
 policies.FLOW_BULL_CASH=market.map(x=>S.decision(x.state,S.family(x.state)==='bull'?'BULL_FLOW-15':'E-1'));
 policies.FLOW_BULL_LOW=market.map(x=>S.decision(x.state,S.family(x.state)==='bull'?'BULL_FLOW-15':S.family(x.state)==='defense'?'LOW-5':'E-1'));
 const macro=Macro.create(macroRaw),risk=dates.map(d=>macro.assess(d)),guarded=Object.fromEntries(Object.entries(signals).map(([g,days])=>[g,days.map((s,i)=>risk[i].risk==='red'?{...s,picks:s.picks.map(x=>({...x,entryAllowed:false}))}:s)]));policies.AUTO_TECH_MACRO=policies.AUTO_TECH;
 const idxPrefix=Object.fromEntries(Object.entries(indexCache).map(([m,days])=>[m,Object.fromEntries(Object.entries(days).filter(([d])=>d<dates[recent]))]));check(JSON.stringify(S.market(dates.slice(0,recent),idxPrefix))===JSON.stringify(market.slice(0,recent)),'market prefix');audit.prefixChecks++;
 for(const kind of ['tech','proxy']){check(JSON.stringify(S.choose(market.slice(0,recent),history,training,kind))===JSON.stringify(policies['AUTO_'+kind.toUpperCase()].slice(0,recent)),'selector prefix');audit.prefixChecks++;}
 for(const [name,pol] of Object.entries(policies))for(const [period,from] of periods.slice(0,4))for(const cfg of costs){const sig=name.endsWith('MACRO')?guarded:signals,z=U.simulate(db,act,sig,pol,from,hi,cfg);if(period==='index252'){const part=U.simulate(db,act,sig,pol,from,recent-1,cfg);check(JSON.stringify(part.curve)===JSON.stringify(z.curve.slice(0,recent-from)),'portfolio prefix');audit.prefixChecks++;}
 rows.push({name,period,cost:cfg.id,...summary(z,from,hi,pol,sig)});}
 const marketDays={};for(const [p,a] of periods.slice(0,4)){const d={};for(let i=a;i<=hi;i++){const n=market[i-1].state;d[n]=(d[n]??0)+1;}marketDays[p]=d;}
 const winners={};for(const s of S.TIERS){winners[s]={};for(const period of ['index252','calendar6m','partial2025']){const a=isolated.filter(x=>x.s===s&&x.period===period&&x.cost==='base').sort((a,b)=>b.pnl-a.pnl||a.c.localeCompare(b.c));if(a.length)winners[s][period]=a.slice(0,3).map(x=>({...x,stress:isolated.find(y=>y.s===s&&y.period===period&&y.c===x.c&&y.cost==='slip2').pnl}));}}
 const robustness=[];const weakDays=market.map((x,i)=>({x,i})).filter(({x,i})=>i>=recent-1&&i<hi&&x.state==='weak').map(({i})=>i+1);
 for(const c of ['PULLBACK-5','PULLBACK-10','PULLBACK-1','A-5'])for(const cfg of costs){
  const pol=S.shadow(market,c,'weak');
  for(const [name,a,b] of [['weakFirst15',weakDays[0],weakDays[14]],['weakLast15',weakDays[15],weakDays.at(-1)]]){
   if(a!=null&&b!=null){const z=U.simulate(db,act,signals,pol,a,b,cfg);robustness.push({name,c,cost:cfg.id,from:dates[a],to:dates[b],...summary(z,a,b,pol)});}
  }
  const defPol=market.map(x=>S.decision(x.state,S.family(x.state)==='defense'?c:'E-1'));
  const combined=market.map(x=>S.decision(x.state,S.family(x.state)==='defense'?c:S.family(x.state)==='bull'?'BULL_FLOW-15':'E-1'));
  for(const [name,p] of [['defenseFamily',defPol],['combinedFlowPullback',combined]])for(const [period,a] of periods.slice(0,2)){const z=U.simulate(db,act,signals,p,a,hi,cfg);robustness.push({name,c,period,cost:cfg.id,from:dates[a],to:dates[hi],...summary(z,a,hi,p)});}
 }
 const latest=Object.fromEntries(Object.entries(policies).filter(([n])=>n!=='ALWAYS_M').map(([n,p])=>[n,{...p[hi],picks:signals[p[hi].group][hi].picks.map(x=>({id:x.id,p:x.p,atr:x.atr,relative:x.relative,flow:x.flow,revYoY:x.revYoY,epsTTM:x.epsTTM}))}]));
 const coverage={};for(const [p,a] of periods.slice(0,4)){const d=dist.slice(a-1,hi);coverage[p]={eligible:d.reduce((n,x)=>n+x.eligible,0),flow:d.reduce((n,x)=>n+x.flowCovered,0),revenue:d.reduce((n,x)=>n+x.revenueCovered,0),eps:d.reduce((n,x)=>n+x.epsCovered,0),macro:risk.slice(a-1,hi).reduce((o,x)=>(o[x.risk]=(o[x.risk]??0)+1,o),{})};}
 const grades=Object.keys(policies).map(name=>{const a=rows.filter(x=>x.name===name),f=a.find(x=>x.period==='calendar6m'&&x.cost==='base'),b=rows.find(x=>x.name==='BULL_CASH'&&x.period==='calendar6m'&&x.cost==='base'),fail=[];if(a.some(x=>x.pnl<=0))fail.push('至少一個檢驗期間或成本情境非正獲利');if(a.some(x=>x.dd<-.15))fail.push('最大回撤超過15%');if(f.pnl<b.pnl)fail.push('半年不及牛市動能／現金基準');if(a.some(x=>(x.state.weak?.pnl??0)<0))fail.push('弱勢熊市淨值負貢獻');if(a.some(x=>x.jumps||x.unresolved))fail.push('存在未核實權息或跳價');if((f.state.weak?.days??0)<30)fail.push('半年弱勢熊市不足30交易日');if(name.includes('PROXY')||name.includes('MACRO'))fail.push('非歷史時點資料僅供研究');if(name.includes('FLOW_BULL'))fail.push('第二輪事後對照，非前瞻驗收');fail.push('尚無未接觸的前瞻驗收樣本');return {name,deploy:false,fail};});
 return {version:'6.0',from:dates[start],to:dates[hi],half:dates[recent],last25:dates[cut],last63:dates[hi-62],training:dates[training],earlyPartialTo:dates[first],capital:1e6,costs,policy:S.P,marketDays,coverage,audit,winners,rows,isolated,robustness,grades,latestMarket:market[hi],latest,choices:market.slice(training-1,hi+1).map((x,k)=>{const i=training-1+k;return {...x,tech:policies.AUTO_TECH[i],proxy:policies.AUTO_PROXY[i],macro:risk[i].risk};})};
}
module.exports={evaluate};