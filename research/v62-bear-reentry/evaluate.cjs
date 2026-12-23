'use strict';
function evaluate({C,E,S,U,V61,G,db,base,archive,terms,indexCache,chips,storedChoices,old60,old61}){
 const {dates,hi}=db,act=E.actions(archive,terms,dates),market=S.market(dates,indexCache),byDate=new Map(storedChoices.map(x=>[x.date,x])),policy=market.map(m=>byDate.get(m.date)?.tech??S.decision('unknown','E-1')),check=(x,m)=>{if(!x)throw Error(m)};
 for(const m of market){const p=byDate.get(m.date);if(p)check(p.state===m.state&&p.raw===m.raw&&p.dd===m.dd,'market mismatch')}
 const {signals}=S.scan(db,act,market,chips,[]),costs=C.costs(base.assumptions).slice(0,2);
 const pols={AUTO_TECH:policy,FLOW_BULL_PULLBACK10:market.map(m=>S.decision(m.state,S.family(m.state)==='bull'?'BULL_FLOW-15':S.family(m.state)==='defense'?'PULLBACK-10':'E-1')),FIXED_A5:S.choose(market,{},0,'fixed')};
 const periods=[['index252',dates.indexOf(old60.from)],['calendar6m',dates.indexOf(old60.half)],['last25',dates.indexOf(old60.last25)],['last63',dates.indexOf(old60.last63)]];
 const variants=[{id:'bear10_30sessions_half',window:'sessions',threshold:.5,horizon:10},{id:'bear5_30sessions_half',window:'sessions',threshold:.5,horizon:5},{id:'bear10_30sessions_any',window:'sessions',threshold:0,horizon:10},{id:'bear10_30calendar_half',window:'calendar',threshold:.5,horizon:10}];
 const rows=[],logs=[],curves=[],audit={baselineChecks:0,prefixChecks:0,shadowPrefixChecks:0,triggerChecks:0,recoveryChecks:0,zeroBuyChecks:0},cache=new Map();
 const summar=(z)=>({pnl:z.pnl,dd:z.dd,trades:z.trades,entries:z.entries,win:z.win,meanInvested:z.meanInvested,open:z.open,jumps:z.jumps.length,unresolved:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,blocked:z.blocked,lockedDays:z.fuse?.daily.filter(x=>x.locked).length??0,defensiveRecoveryDays:z.fuse?.daily.filter(x=>x.defensive).length??0,events:z.fuse?.events??[]});
 function shadowFor(cfg,end){return (start,horizon)=>{const key=[cfg.id,start,horizon,end].join('|');if(!cache.has(key)){const pol=market.map(()=>({state:'bear',group:'PULLBACK',horizon,cap:.20}));const z=U.simulate(db,act,signals,pol,start,end,cfg);cache.set(key,z);}return cache.get(key);};}
 for(const [name,pol] of Object.entries(pols))for(const [period,a] of periods)for(const cfg of costs){
  const baseZ=U.simulate(db,act,signals,pol,a,hi,cfg),oldZ=U.simulate(db,act,signals,pol,a,hi,cfg,V61.create('persistent',market,dates,a));
  for(const [mode,z] of [['none',baseZ],['V61',oldZ]]){const prior=old61.rows.find(x=>x.name===name&&x.period===period&&x.cost===cfg.id&&x.mode===(mode==='V61'?'persistent':'none'));check(prior&&Math.abs(z.pnl-prior.pnl)<1e-6&&Math.abs(z.dd-prior.dd)<1e-10,'baseline '+name+' '+period);audit.baselineChecks++;rows.push({name,period,mode,cost:cfg.id,...summar(z),deltaV61:z.pnl-oldZ.pnl});}
  for(const v of variants){
   const gov=G.create(market,dates,a,{...v,shadowFor:shadowFor(cfg,hi)}),z=U.simulate(db,act,signals,pol,a,hi,cfg,gov);
   for(const t of z.trace){const k=dates.indexOf(t.date)-a,day=gov.daily[k];check(!day.locked,'buy in cash freeze');if(day.defensive)check(t.group==='PULLBACK'&&t.cap<=.20,'bad defensive recovery');audit.zeroBuyChecks++;}
   for(const event of gov.events){if(event.kind==='trigger'){check(event.rolling.known&&event.rolling.pnl<0,'invalid trigger');audit.triggerChecks++;}
    if(event.kind==='recover_defense'){check(event.shadow.eligible&&event.shadow.to<=event.signalDate&&event.shadow.active1>=3&&event.shadow.active2>=3&&event.state!=='extreme','invalid recovery');if(v.window==='sessions')check(event.shadow.n1+event.shadow.n2===30,'30-day mismatch');audit.recoveryChecks++;
     const start=dates.indexOf(event.trigger)+1,cut=dates.indexOf(event.signalDate),full=shadowFor(cfg,hi)(start,v.horizon),prefix=shadowFor(cfg,cut)(start,v.horizon);check(JSON.stringify(full.curve.slice(0,cut-start+1))===JSON.stringify(prefix.curve),'shadow lookahead');audit.shadowPrefixChecks++;
    }
   }
   if(name==='AUTO_TECH'&&period==='index252'){const end=dates.indexOf(old60.half)-1,part=U.simulate(db,act,signals,pol,a,end,cfg,G.create(market,dates,a,{...v,shadowFor:shadowFor(cfg,end)}));check(JSON.stringify(part.curve)===JSON.stringify(z.curve.slice(0,end-a+1))&&JSON.stringify(part.fuse.daily)===JSON.stringify(gov.daily.slice(0,end-a+1)),'future-dependent decision');audit.prefixChecks++;}
   rows.push({name,period,mode:v.id,cost:cfg.id,...summar(z),deltaV61:z.pnl-oldZ.pnl,deltaV60:z.pnl-baseZ.pnl});
   if(name==='AUTO_TECH')logs.push({name,period,mode:v.id,cost:cfg.id,daily:gov.daily,events:gov.events});
   if(name==='AUTO_TECH'&&['index252','calendar6m'].includes(period))curves.push({name,period,mode:v.id,cost:cfg.id,curve:z.curve});
  }
 }
 return {version:'6.2',from:old60.from,to:old60.to,half:old60.half,variants,audit,rows,logs,curves};
}
module.exports={evaluate};