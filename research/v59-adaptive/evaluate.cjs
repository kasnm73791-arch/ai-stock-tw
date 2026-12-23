'use strict';
function evaluate({C,E,I,S,U,V58,Vsim,G,db,base,archive,terms,indexCache,old}){
 const {dates,quotes,lo,hi,cut}=db,act=E.actions(archive,terms,dates),market=S.market(dates,indexCache),first=market.findIndex(x=>x.full),start=first+1,recent=dates.indexOf('2026-06-18');
 const check=(x,msg)=>{if(!x)throw Error(msg)};
 check(first>=lo&&recent>start&&hi>=recent,'Index warmup not satisfied');
 for(let i=market.findIndex(x=>x.close!==null);i<=hi;i++)check(market[i].close!==null,'Index date gap '+dates[i]);
 const {signals,dist}=S.scan(db,act,market),costs=C.costs(base.assumptions).slice(0,2);
 const audit={quoteRows:quotes.reduce((n,q)=>n+q.size,0),quoteDays:dates.length,firstFullIndex:dates[first],indexSessions:market.filter(x=>x.close!==null).length,shadowRuns:0,tradeChecks:0,prefixChecks:0,priorChecks:0};
 const history={},shadowResults=[],stateNames=['bull','range','correction','bear'],firstIndex=market.findIndex(x=>x.close!==null),trainingStart=firstIndex+1;
 const periods=[['index252',start],['calendar6m',recent],['last25',cut]];
 const summarize=(z,a,b)=>{let prev=1e6;const state={};for(let i=a;i<=b;i++){const n=market[i-1].state,q=z.curve[i-a],v=state[n]??={days:0,pnl:0,invested:0,entries:0,activeDays:0};v.days++;v.pnl+=q.eq-prev;v.invested+=q.invested;v.activeDays+=+(q.open>0);prev=q.eq;}
  for(const t of z.trace){const i=dates.indexOf(t.signalDate);check(dates[i+1]===t.date&&signals[t.group]?.[i]?.picks.some(x=>x.id===t.id),'signal lookahead');state[market[i].state].entries++;audit.tradeChecks++;}
  for(const v of Object.values(state))v.meanInvested=v.invested/v.days;
  check(Math.abs(Object.values(state).reduce((n,x)=>n+x.pnl,0)-z.pnl)<1e-6,'state P&L reconciliation');
  return {pnl:z.pnl,cagr:z.cagr,dd:z.dd,trades:z.trades,entries:z.entries,win:z.win,payoffRatio:z.payoffRatio,meanInvested:z.meanInvested,open:z.open,realized:z.realized,unrealized:z.unrealized,maxLossStreak:z.maxLossStreak,blocked:z.blocked,stale:z.stale,jumps:z.jumps.length,unresolvedActions:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,rotations:z.rotations,switches:z.switches,state,reasons:z.reasons};
 };
 for(const state of stateNames){history[state]={};const candidates=state==='bull'?S.bullCandidates:S.defensiveCandidates;
  for(const c of candidates){
   const pol=S.shadowPolicy(market,c,state),z=U.simulate(db,act,signals,pol,trainingStart,hi,costs[0]);audit.shadowRuns++;
   const a=[];let prev=1e6;const entryCount={};for(const t of z.trace)entryCount[t.date]=(entryCount[t.date]??0)+1;
   for(let i=trainingStart;i<=hi;i++){const q=z.curve[i-trainingStart];a[i]={log:Math.log(q.eq/prev),entries:entryCount[q.date]??0,invested:q.invested};prev=q.eq;}
   history[state][S.id(c)]=a;
   // Isolated state-only strategy tested with fresh capital from each evaluation start.
   for(const [period,from] of periods.slice(0,2))for(const cfg of costs){const x=U.simulate(db,act,signals,pol,from,hi,cfg);shadowResults.push({regime:state,group:c.group,horizon:c.horizon,period,cost:cfg.id,...summarize(x,from,hi)});audit.shadowRuns++;}
  }
 }
 const auto=S.choose(market,history,trainingStart);
 // Prefix invariance: recompute official market from cache truncated before evaluation boundary.
 const mm=Object.fromEntries(Object.entries(indexCache).map(([m,days])=>[m,Object.fromEntries(Object.entries(days).filter(([d])=>d<dates[recent]))]).filter(([,days])=>Object.keys(days).length));
 check(JSON.stringify(S.market(dates.slice(0,recent),mm))===JSON.stringify(market.slice(0,recent)),'index prefix');audit.prefixChecks++;
 const shorter=S.choose(market.slice(0,recent),history,trainingStart);check(JSON.stringify(shorter)===JSON.stringify(auto.slice(0,recent)),'selector prefix');audit.prefixChecks++;
 const policies={AUTO:auto,ALWAYS_M:S.fixedPolicy(market,'alwaysM'),BULL_CASH:S.fixedPolicy(market,'bullOnly')};
 for(const g of ['A','B','C','D'])policies['FIXED_'+g]=S.fixedPolicy(market,'fixed'+g);
 for(const cap of [.1,.3,.5])policies['FIXED_A_cap'+Math.round(cap*100)]=S.fixedPolicy(market,'fixedA',cap);
 const rows=[],promotedPolicy=auto.map((d,i)=>({date:dates[i],state:d.state,group:d.group,horizon:d.horizon,cap:d.cap,why:d.why,scores:d.scores??[]}));
 for(const [name,policy] of Object.entries(policies))for(const [period,from] of periods)for(const cfg of costs){const z=U.simulate(db,act,signals,policy,from,hi,cfg);
  if(period==='index252'){const part=U.simulate(db,act,signals,policy,from,recent-1,cfg);check(JSON.stringify(part.curve)===JSON.stringify(z.curve.slice(0,recent-from)),'portfolio prefix '+name);audit.prefixChecks++;}
  rows.push({name,period,cost:cfg.id,...summarize(z,from,hi)});
 }
 // Exact V5.8 M60 benchmark (old sizing) for matched periods; no mixing of capital budgets in new-engine comparison.
 const stateProxy=G.scan(db,act),reference=V58.scan(db,act,stateProxy).signals.M,original=[];
 for(const [period,from] of periods)for(const cfg of costs){const z=Vsim.simulate(db,act,reference,from,hi,60,cfg,'S',stateProxy,()=>{throw Error('unexpected add')},{fiveATR:true});
  if(period!=='index252'){const p=old.rows.find(x=>x.group==='M'&&x.horizon===60&&x.period===period&&x.cost===cfg.id);check(Math.abs(p.pnl-z.pnl)<1e-6,'V58 original mismatch');audit.priorChecks++;}
  original.push({name:'V58_M60',period,cost:cfg.id,pnl:z.pnl,cagr:z.cagr,dd:z.dd,trades:z.trades,entries:z.entries,win:z.win,payoffRatio:z.payoffRatio,meanInvested:z.meanInvested,open:z.open});
 }
 const marketDays={};for(const [p,a] of periods){const d={};for(let i=a;i<=hi;i++){const n=market[i-1].state;d[n]=(d[n]??0)+1;}marketDays[p]=d;}
 const latest={market:market[hi],decision:promotedPolicy[hi],picks:signals[auto[hi].group][hi].picks.map(x=>({id:x.id,p:x.p,atr:x.atr,relative:x.relative,volumeRatio:x.volumeRatio,rsi:x.rsi}))};
 const grade=[];for(const name of Object.keys(policies)){const rr=rows.filter(x=>x.name===name),f=rr.find(x=>x.period==='calendar6m'&&x.cost==='base'),m=rr.find(x=>x.period==='index252'&&x.cost==='base'),cash=rows.find(x=>x.name==='BULL_CASH'&&x.period==='calendar6m'&&x.cost==='base'),fail=[];
 if(rr.some(x=>x.pnl<0))fail.push('至少一個期間或成本情境虧損');if(rr.some(x=>x.dd<-.15))fail.push('最大回撤超過15%');if(f.pnl<cash.pnl)fail.push('半年不及牛市動能／非牛市現金對照');
 if((f.state.bear?.pnl??0)<0||rr.some(x=>(x.state.bear?.pnl??0)<0))fail.push('熊市日淨值出現負貢獻');if((f.state.bear?.days??0)<30)fail.push('近半年確認熊市日不足30日');if(rr.some(x=>x.unresolvedActions||x.jumps))fail.push('持股權息或跳價需核實');
 fail.push('指數完整252日暖機只覆蓋本測試起點後；未接觸前瞻樣本未具備');grade.push({name,deploy:false,fail,half:f.pnl,fullIndex:m.pnl});
 }
 return {version:'5.9',scope:'official index-cache based 252-session closing drawdown; daily end-of-day, next-open; no VWAP proxy or intraday; no orders',from:dates[start],to:dates[hi],half:dates[recent],last25:dates[cut],trainingFrom:dates[trainingStart],capital:1e6,policy:S.P,marketDays,audit,rows,original,shadowResults,grade,latestHistorical:latest,market:market.filter(x=>x.close!==null),choices:promotedPolicy.slice(trainingStart-1,hi+1)};
}
module.exports={evaluate};
