'use strict';
function evaluate({C,E,S,U,Old,F,db,base,archive,terms,indexCache,chips,storedChoices,oldSummary}){
 const {dates,hi,cut}=db,act=E.actions(archive,terms,dates),market=S.market(dates,indexCache),idx=new Map(storedChoices.map(x=>[x.date,x])),old=oldSummary;
 const check=(x,m)=>{if(!x)throw Error(m)};
 // Reconcile market state and the exact strategy decisions that were already frozen for V6.0.
 for(const m of market){const x=idx.get(m.date);if(x)check(m.state===x.state&&m.raw===x.raw&&m.dd===x.dd,'market/pin mismatch '+m.date);}
 const policy=market.map(m=>idx.get(m.date)?.tech??S.decision('unknown','E-1'));
 const {signals}=S.scan(db,act,market,chips,[]),costs=C.costs(base.assumptions).slice(0,2);
 const fixed=S.choose(market,{},0,'fixed'),cash=S.choose(market,{},0,'bullcash');
 const choices={AUTO_TECH:policy,FIXED_A5:fixed,BULL_CASH:cash,FLOW_BULL_CASH:market.map(m=>S.decision(m.state,S.family(m.state)==='bull'?'BULL_FLOW-15':'E-1')),FLOW_BULL_PULLBACK10:market.map(m=>S.decision(m.state,S.family(m.state)==='bull'?'BULL_FLOW-15':S.family(m.state)==='defense'?'PULLBACK-10':'E-1')),ALWAYS_M:market.map(()=>({state:'bull',group:'M',horizon:60,cap:.60}))};
 const periods=[['index252',dates.indexOf(old.from)],['calendar6m',dates.indexOf(old.half)],['last25',dates.indexOf(old.last25)],['last63',dates.indexOf(old.last63)]];
 const audit={baseReconciliations:0,prefixChecks:0,triggerChecks:0,zeroEntryChecks:0},rows=[],logs=[],curves=[];
 const compact=(z,a,b)=>({pnl:z.pnl,dd:z.dd,entries:z.entries,trades:z.trades,win:z.win,payoff:z.payoffRatio,meanInvested:z.meanInvested,open:z.open,jumps:z.jumps.length,unresolved:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,blocked:z.blocked,stale:z.stale,lockedDays:z.fuse?.daily.filter(x=>x.locked).length??0,lockedWithPositions:z.fuse?.daily.filter((x,j)=>x.locked&&z.curve[j].open>0).length??0,events:z.fuse?.events??[]});
 for(const [name,pol] of Object.entries(choices))for(const [period,a] of periods)for(const cfg of costs){
  const raw=Old.simulate(db,act,signals,pol,a,hi,cfg),oldRow=old.rows.find(x=>x.name===name&&x.period===period&&x.cost===cfg.id);
  if(oldRow){check(Math.abs(raw.pnl-oldRow.pnl)<1e-6&&Math.abs(raw.dd-oldRow.dd)<1e-10,'baseline mismatch '+name+' '+period+' '+cfg.id);audit.baseReconciliations++;}
  for(const mode of ['none','persistent','event']){
   const gov=mode==='none'?null:F.create(mode,market,dates,a),z=U.simulate(db,act,signals,pol,a,hi,cfg,gov);
   if(!gov)check(z.pnl===raw.pnl&&JSON.stringify(z.curve)===JSON.stringify(raw.curve),'unmodified engine mismatch');
   if(gov){for(const t of z.trace){const k=dates.indexOf(t.date)-a;check(!gov.daily[k].locked,'buy during lock');audit.zeroEntryChecks++;}
    for(const e of gov.events)if(e.kind==='trigger'){check(e.rolling.known&&e.rolling.pnl<0&&e.downgradeDate<=e.signalDate&&dates[dates.indexOf(e.signalDate)+1]===e.nextSession,'trigger failure');audit.triggerChecks++;}
    if(period==='index252'){let h=dates.indexOf(old.half)-1;const truncated=U.simulate(db,act,signals,pol,a,h,cfg,F.create(mode,market,dates,a));check(JSON.stringify(truncated.curve)===JSON.stringify(z.curve.slice(0,h-a+1))&&JSON.stringify(truncated.fuse.daily)===JSON.stringify(gov.daily.slice(0,h-a+1)),'future change '+name+' '+mode);audit.prefixChecks++;}
   }
   let row={name,period,mode,cost:cfg.id,from:dates[a],to:dates[hi],...compact(z,a,hi),improvement:z.pnl-raw.pnl};
   if(period==='index252'){const h=dates.indexOf(old.half)-a;const ref=z.curve[h-1]?.eq??1e6;row.continuousHalfPnl=z.curve.at(-1).eq-ref;row.continuousHalfReturn=z.curve.at(-1).eq/ref-1;}
   rows.push(row);if(gov)logs.push({name,period,cost:cfg.id,mode,events:gov.events,daily:gov.daily});if(name==='AUTO_TECH'&&['index252','calendar6m'].includes(period))curves.push({name,period,mode,cost:cfg.id,curve:z.curve});
  }
 }
 const marketTransitions=market.filter(m=>m.full&&m.prior!==m.state).map(m=>({date:m.date,from:m.prior,to:m.state,raw:m.raw,dd:m.dd}));
 return {version:'6.1',mode:'research only; no orders, no production, no messages sent',from:old.from,to:old.to,half:old.half,last63:old.last63,criteria:{months:2,negative:'net liquidation equity incl unrealized, costs, corporate actions',downgrade:'persistent until new confirmed bull upgrade, event alternative same-day only',initial:'no trigger until two full calendar months of measured portfolio history',recovery:'10 post-trigger raw mild/strong closes and confirmed mild/strong regime; no auto-trade',execution:'close signal, next session liquidation subject to execution constraints'},audit,marketTransitions,rows,logs,curves};
}
module.exports={evaluate};