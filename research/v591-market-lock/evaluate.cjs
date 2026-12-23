'use strict';
function evaluate({C,E,I,S,U,L,db,base,archive,terms,indexCache,old}){
 const {dates,quotes,lo,hi,cut}=db,act=E.actions(archive,terms,dates),originalMarket=S.market(dates,indexCache),first=originalMarket.findIndex(x=>x.full),start=first+1,recent=dates.indexOf('2026-06-18'),trainingStart=originalMarket.findIndex(x=>x.close!==null)+1;
 const {signals}=S.scan(db,act,originalMarket),costs=C.costs(base.assumptions).slice(0,2),periods=[['index252',start],['calendar6m',recent],['last25',cut]],stateNames=['bull','range','correction','bear'],results=[],choices={},marketDays={},audit={quoteRows:quotes.reduce((n,q)=>n+q.size,0),shadowRuns:0,simulations:0,tradeChecks:0,baselineChecks:0,prefixChecks:0,upgradeChecks:0};
 const check=(x,msg)=>{if(!x)throw Error(msg)};
 const summary=(z,market,from)=>{let prev=1e6;const states={},rawStates={};for(let i=from;i<=hi;i++){const q=z.curve[i-from];for(const [bins,key] of [[states,market[i-1].state],[rawStates,originalMarket[i-1].raw]]){const b=bins[key]??={days:0,pnl:0,invested:0,entries:0};b.days++;b.pnl+=q.eq-prev;b.invested+=q.invested;}prev=q.eq;}
 for(const t of z.trace){const i=dates.indexOf(t.signalDate);check(dates[i+1]===t.date&&signals[t.group]?.[i]?.picks.some(x=>x.id===t.id),'bad buy');states[market[i].state].entries++;rawStates[originalMarket[i].raw].entries++;audit.tradeChecks++;}
 for(const b of [...Object.values(states),...Object.values(rawStates)])b.meanInvested=b.invested/b.days;
 check(Math.abs(Object.values(states).reduce((s,x)=>s+x.pnl,0)-z.pnl)<1e-6,'pnl mismatch');
 return {pnl:z.pnl,cagr:z.cagr,dd:z.dd,trades:z.trades,entries:z.entries,win:z.win,payoffRatio:z.payoffRatio,meanInvested:z.meanInvested,open:z.open,maxLossStreak:z.maxLossStreak,switches:z.switches,rotations:z.rotations,blocked:z.blocked,unresolvedActions:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,jumps:z.jumps.length,states,rawStates};
 };
 for(const n of [0,5,10,15]){
  const variant=n?'lock'+n:'original2',market=n?L.lockMarket(originalMarket,n):originalMarket,history={};if(n){const prefix=L.lockMarket(originalMarket.slice(0,recent),n);check(JSON.stringify(prefix)===JSON.stringify(market.slice(0,recent)),'lock prefix');audit.prefixChecks++;
   for(let i=1;i<market.length;i++){const m=market[i],prev=market[i-1];if(m.lockEvent==='升一級'){check(L.TIERS.indexOf(m.state)===L.TIERS.indexOf(prev.state)+1,'jump');const level=L.TIERS.indexOf(m.state);check(market.slice(i-n+1,i+1).every(x=>L.TIERS.indexOf(x.raw)>=level),'unstable upgrade');audit.upgradeChecks++;}if(m.raw!=='unknown'&&prev.state!=='unknown'&&L.TIERS.indexOf(m.raw)<L.TIERS.indexOf(prev.state))check(m.state===m.raw,'late downgrade');}
  }
  for(const state of stateNames){history[state]={};const candidates=state==='bull'?S.bullCandidates:S.defensiveCandidates;
   for(const c of candidates){const pol=S.shadowPolicy(market,c,state),z=U.simulate(db,act,signals,pol,trainingStart,hi,costs[0]);audit.shadowRuns++;const a=[],count={};let prev=1e6;for(const t of z.trace)count[t.date]=(count[t.date]??0)+1;
    for(let i=trainingStart;i<=hi;i++){const q=z.curve[i-trainingStart];a[i]={log:Math.log(q.eq/prev),entries:count[q.date]??0,invested:q.invested};prev=q.eq;}history[state][S.id(c)]=a;
   }
  }
  const auto=S.choose(market,history,trainingStart);check(JSON.stringify(S.choose(market.slice(0,recent),history,trainingStart))===JSON.stringify(auto.slice(0,recent)),'selector prefix');audit.prefixChecks++;
  const pols={AUTO:auto,FIXED_A:S.fixedPolicy(market,'fixedA'),BULL_CASH:S.fixedPolicy(market,'bullOnly')};
  choices[variant]=market.slice(start-1).map((m,j)=>({date:m.date,raw:m.raw,state:m.state,dd:m.dd,upgradeStreak:m.upgradeStreak??null,lockEvent:m.lockEvent??null,group:auto[start-1+j].group,horizon:auto[start-1+j].horizon,cap:auto[start-1+j].cap,why:auto[start-1+j].why}));
  marketDays[variant]={};for(const [p,a] of periods){let days={},changes=0;for(let i=a;i<=hi;i++){let m=market[i-1];days[m.state]=(days[m.state]??0)+1;if(i>a&&m.state!==market[i-2].state)changes++;}marketDays[variant][p]={days,changes};}
  for(const [name,pol] of Object.entries(pols))for(const [period,from] of periods)for(const cfg of costs){const z=U.simulate(db,act,signals,pol,from,hi,cfg),r=summary(z,market,from);audit.simulations++;
   if(period==='index252'){const x=U.simulate(db,act,signals,pol,from,recent-1,cfg);check(JSON.stringify(x.curve)===JSON.stringify(z.curve.slice(0,recent-from)),'portfolio prefix');audit.prefixChecks++;}
   if(!n){const x=old.rows.find(x=>x.name===name&&x.period===period&&x.cost===cfg.id);for(const k of ['pnl','dd','trades','entries','win','meanInvested','switches']){check(x[k]===r[k]||Math.abs(x[k]-r[k])<1e-7,'baseline mismatch '+k);audit.baselineChecks++;}}
   results.push({variant,confirmDays:n||2,name,period,cost:cfg.id,...r});
  }
 }
 return {version:'5.9.1',scope:'Recovery lock only. Original 252-session raw state, immediate downgrade, sequential 5/10/15 completed closes. Daily close, next-open. Primary predeclared 10 days.',from:dates[start],half:dates[recent],last25:dates[cut],to:dates[hi],capital:1e6,primary:'lock10',marketDays,audit,rows:results,choices};
}
module.exports={evaluate};
