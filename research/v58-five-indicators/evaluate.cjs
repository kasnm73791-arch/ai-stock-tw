'use strict';
function evaluate({C,E,I,G,S,U,db,base,archive,terms,prior}){
 const {dates,quotes,lo,hi,cut}=db,recent=dates.indexOf('2026-06-18'),act=E.actions(archive,terms,dates);
 const states=G.scan(db,act),{signals,counts}=S.scan(db,act,states);
 const rows=[],rolling=[],latest={},audit={quoteRows:quotes.reduce((n,q)=>n+q.size,0),quoteDays:dates.length,actionRows:archive.rows.length,signalChecks:0,tradeChecks:0,prefixChecks:0,rollingRuns:0,benchmarkChecks:0};
 const check=(x,msg)=>{if(!x)throw Error(msg)};
 const costs=C.costs(base.assumptions).slice(0,2),periods=[['full',lo],['calendar6m',recent],['last25',cut]];
 const summarize=z=>({entries:z.entries,trades:z.trades,win:z.win,payoffRatio:z.payoffRatio,pnl:z.pnl,cagr:z.cagr,dd:z.dd,meanInvested:z.meanInvested,open:z.open,realized:z.realized,unrealized:z.pnl-z.realized,blocked:z.blocked,stale:z.stale,jumps:z.jumps.length,unresolvedActions:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,reasons:z.reasons});
 const distribution={observations:hi-lo+2,averageUniverse:0,averageTrend:0,averageRSIPreferred:0,averageWeakBreakouts:0,averagePicks:{}};
 for(let i=lo-1;i<=hi;i++){let c=counts[i];check(c.universe>100,'low coverage '+dates[i]);distribution.averageUniverse+=c.universe/distribution.observations;distribution.averageTrend+=c.trend/distribution.observations;distribution.averageRSIPreferred+=c.rsiPreferred/distribution.observations;distribution.averageWeakBreakouts+=c.weakBreakouts/distribution.observations;
  for(const g of S.P.groups){const p=signals[g][i].picks;distribution.averagePicks[g]=(distribution.averagePicks[g]??0)+p.length/distribution.observations;
   for(const x of p){check(x.rsi>=0&&x.rsi<=100&&x.atr>=0&&x.vol>=0&&Number.isFinite(x.emaStrength),'bad signal');if(g!=='M')check(x.trend,'trend');if(['C','D','E'].includes(g))check(!x.weakBreakout,'volume');if(['D','E'].includes(g))check(x.maxBuyPrice===x.typical*(1+S.P.proxyPremium),'proxy limit');audit.signalChecks++}
  }
  check(JSON.stringify(signals.C[i].picks.map(x=>x.id))===JSON.stringify(signals.D[i].picks.map(x=>x.id))&&JSON.stringify(signals.D[i].picks)===JSON.stringify(signals.E[i].picks),'isolation');
 }
 for(const group of S.P.groups){const sig=signals[group];latest[group]=sig[hi].picks;
  for(const h of S.P.horizons){
   const sim=(a,b,c)=>U.simulate(db,act,sig,a,b,h,c,'S',states,()=>{throw Error('Unexpected addition')},{fiveATR:group==='E'||group==='M'});
   for(const cfg of costs)for(const [period,start] of periods){
    const z=sim(start,hi,cfg),r=summarize(z);check(z.addCount===0,'unexpected add');
    for(const t of z.trace){const j=dates.indexOf(t.signalDate),k=dates.indexOf(t.date),x=sig[j].picks.find(x=>x.id===t.id);check(t.kind==='BUY'&&k===j+1&&x?.entryAllowed,'lookahead signal');if(x.maxBuyPrice!=null)check(quotes[k].get(t.id)[1]<=x.maxBuyPrice*(act.byDate.get(t.date)?.get(t.id)?.factor||1),'proxy fill');audit.tradeChecks++}
    if(period==='full'){const part=sim(start,recent-1,cfg);check(JSON.stringify(part.curve)===JSON.stringify(z.curve.slice(0,recent-start)),'prefix mismatch');audit.prefixChecks++;}
    if(group==='M'){const p=prior.rows.find(x=>x.group==='M'&&x.horizon===h&&x.period===period&&x.cost===cfg.id);for(const key of ['entries','trades','win','pnl','cagr','dd','meanInvested','open']){check(p[key]===r[key]||Math.abs(p[key]-r[key])<=1e-8*Math.max(1,Math.abs(p[key])),'M benchmark mismatch '+h+' '+period+' '+key);audit.benchmarkChecks++}}
    rows.push({group,horizon:h,period,cost:cfg.id,...r});
   }
   for(const length of [126,252]){const windows=C.windows(lo,hi,length,63).map(([a,b])=>{const base=summarize(sim(a,b,costs[0])),stress=summarize(sim(a,b,costs[1]));audit.rollingRuns+=2;return {from:dates[a],to:dates[b],base,stress}});
    const eligible=windows.filter(w=>w.base.trades>=5&&w.stress.trades>=5&&!w.base.jumps&&!w.stress.jumps);rolling.push({group,horizon:h,length,windows,total:windows.length,eligible:eligible.length,positive:eligible.filter(w=>w.base.pnl>0&&w.stress.pnl>0).length,worstDD:Math.min(...windows.flatMap(w=>[w.base.dd,w.stress.dd]))});
   }
  }
 }
 const acceptance=[];
 for(const group of S.P.groups)for(const horizon of S.P.horizons){const rr=rows.filter(r=>r.group===group&&r.horizon===horizon),ww=rolling.filter(r=>r.group===group&&r.horizon===horizon),f=rr.find(r=>r.period==='full'&&r.cost==='base'),half=rr.find(r=>r.period==='calendar6m'&&r.cost==='base'),bench=rows.find(r=>r.group==='M'&&r.horizon===horizon&&r.period==='full'&&r.cost==='base'),fail=[];
 if(rr.some(x=>x.pnl<=0))fail.push('有期間/成本情境非正獲利');if(rr.some(x=>x.dd<-.15))fail.push('回撤超15%');
 if(rr.some(x=>x.trades<(x.period==='full'?30:10)))fail.push('平倉樣本不足');
 if(f.cagr<.2)fail.push('年化不足20%');if(f.pnl<bench.pnl)fail.push('兩年不及同週期M組');
 if(ww.some(w=>w.eligible/w.total<.75||w.positive/Math.max(1,w.eligible)<.75||w.worstDD<-.15))fail.push('滾動窗口未達標');
 if(rr.some(x=>x.jumps||x.unresolvedActions)||ww.some(w=>w.windows.some(x=>x.base.jumps||x.stress.jumps||x.base.unresolvedActions||x.stress.unresolvedActions)))fail.push('持倉權息或價格品質尚待核實');
 if(['D','E'].includes(group))fail.push('只有HLC3代理，未驗證盤中VWAP');
 if(group==='M')fail.push('原對照組，不是V5.8部署候選');
 // Historical windows were already used to research previous strategies.
 fail.push('尚無未接觸的前瞻驗證');
 acceptance.push({group,horizon,eligibleForDeployment:fail.length===0,fail,halfPnl:half.pnl,fullPnl:f.pnl,fullCagr:f.cagr});
 }
 return {version:'5.8',scope:'A-C daily OHLCV, D/E previous-session HLC3 proxy only (not VWAP), M unchanged reference',from:dates[lo],to:dates[hi],calendar6mFrom:dates[recent],last25From:dates[cut],capital:1e6,policy:S.P,distribution,audit,rows,rolling,acceptance,latestHistorical:{date:dates[hi],groups:latest}};
}
module.exports={evaluate};
