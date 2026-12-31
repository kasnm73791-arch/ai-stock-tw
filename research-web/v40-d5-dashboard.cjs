'use strict';
// Production D5-only adapter; forward-only Top20 and volume-price protection; pinned engine unchanged.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const E=require('./engine/research/v44-regime-review/engine.cjs');
const L=require('./v40-d5-lot.cjs'),R=require('./v40-d5-retention.cjs');
const CAPITAL=1e6,HORIZON=5,AFTER='2026-12-20',LEGACY_AFTER='2026-12-26',REPLAY_THROUGH='2026-12-30';
const HISTORICAL={from:'2024-12-24',to:'2026-12-24',split:'2026-06-23',fullPnl:738337.605284248,earlyPnl:845336.3423336451,halfPnl:-106998.73704939708,win:.4312267657992565,dd:.1652687116797067,slip2Pnl:718357.4733570649,source:'fbfbf7cf026562205a1749757afef9a83e3304eb'};
const cap=b=>b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8;
const qualified=id=>/^上市:\d{4}$/.test(id);
const idName=(names,id)=>names.get(id)||id;
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function nextRisk(curve,lo){
 let peak=CAPITAL,cool=0,armed=true,equity=CAPITAL;
 for(const [j,q] of curve.entries()){
  const i=lo+j;equity=q.eq;peak=Math.max(peak,equity);
  if(equity/peak<=.90&&q.open&&i>=cool&&armed){cool=i+11;armed=false}
  if(equity/peak>.94)armed=true;
 }
 const next=lo+curve.length;
 return {peak,drawdown:1-equity/peak,cooldownRemaining:Math.max(0,cool-next),risk:next<cool?0:equity/peak<=.94?.5:1};
}
function compute({db:all,act,names,cfg,after=AFTER}){
 const db={...all,quotes:all.quotes.map(q=>new Map([...q].filter(([id])=>qualified(id))))};
 const {dates,hi}=db,date=dates[hi],signals=(after===AFTER?R:E).scan(db,act),scan=signals[hi],prior=signals[hi-1];
 assert(Number.isFinite(scan.breadth)&&scan.total>=500&&db.quotes[hi].size>=500,'純上市行情或121日暖機不足');
 assert(scan.picks.length<=10&&scan.picks.every(x=>qualified(x.id)&&[x.p,x.mom,x.vol,x.atr].every(Number.isFinite)&&x.p>0&&x.atr>0),'D5 ranking invalid');
 const start=dates.findIndex(d=>d>after);const authorized=start>=0&&start<=hi;
 const sim=authorized?(after===AFTER?R:L).simulate(db,act,signals,start,hi,HORIZON,cfg,'D'):null;
 const curve=sim?.curve??[],n=curve.length,risk=nextRisk(curve,authorized?start:hi+1),rotation=n%HORIZON===0;
 const rows=scan.picks.map((x,i)=>({rank:i+1,id:x.id,name:idName(names,x.id),price:x.p,momentum:x.mom,atr:x.atr,weight:Math.min(cap(scan.breadth)/10,.003/Math.max(.001,x.vol))*risk.risk}));
 const limit=after===AFTER?R.retentionLimitNext(date):10,retention=new Set((limit===20?scan.watch20:scan.picks).map(x=>x.id));
 const set=new Set(rows.map(x=>x.id)),prev=new Set(prior.picks.map(x=>x.id));
 const added=rows.filter(x=>!prev.has(x.id)).map(({id,name,rank})=>({id,name,rank}));
 const removed=prior.picks.flatMap((x,i)=>set.has(x.id)?[]:[{id:x.id,name:idName(names,x.id),rank:i+1}]);
 const positions=(sim?.positions??[]).map(h=>({id:h.id,name:idName(names,h.id),entryDate:h.date,qty:h.qty,entry:h.entry,mark:h.mark,pending:h.pending??null,nextExit:h.pending||(!risk.risk?'組合保護':rotation&&!retention.has(h.id)?'換股':null)}));
 const orders=(sim?.orders??[]).filter(x=>x.date===date).map(x=>({...x,name:idName(names,x.id)}));
 const paper={authorizedAfter:after,start:authorized?dates[start]:null,equity:CAPITAL+(sim?.pnl??0),pnl:sim?.pnl??0,dd:Math.abs(sim?.dd??0),win:sim?.win??null,trades:sim?.trades??0,open:sim?.open??0,entries:sim?.entries??0,unresolved:sim?.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||e.cashClaim>0&&!e.payDate||e.fractionalDiscarded>1e-8).length??0,curve:curve.map(q=>({date:q.date,equity:q.eq,invested:q.invested,open:q.open})),positions,orders};
 const tail=curve.slice(-20),beforeTail=n>20?curve[n-21].eq:CAPITAL;paper.last20={sessions:tail.length,from:tail[0]?.date??null,pnl:tail.length?tail.at(-1).eq-beforeTail:0,complete:tail.length===20};
 const lotPaper=L.replay({db,act,names,cfg,start:authorized?start:-1,hi,orders:sim?.allOrders??[],after,ranks:rows});
 if(after===AFTER){const replay={from:'2026-12-21',through:REPLAY_THROUGH,rebasedOn:'2026-12-31',previousAuthorizedAfter:LEGACY_AFTER,paperOnly:true};paper.replay=replay;lotPaper.replay=replay;}
 const result={version:'4.0',strategyId:'D5_NATIVE',date,complete:true,paperOnly:true,source:{quotes:db.quotes[hi].size,eligible:scan.total,actionsThrough:date},selection:{version:'4.0',group:'D',scope:'上市',date,horizon:5,mode:'independent'},strategy:{group:'D',horizon:5,breadth:scan.breadth,cap:cap(scan.breadth),nextRisk:risk.risk,rotationNext:rotation,cooldownRemaining:risk.cooldownRemaining,drawdown:risk.drawdown,locked:risk.risk===0},ranks:rows,rankChanges:{previousDate:dates[hi-1],added,removed},paper,lotPaper,historical:HISTORICAL};
 if(after===AFTER){Object.assign(result.strategy,{retentionAfter:R.EFFECTIVE_AFTER,entryLimit:R.ENTRY_LIMIT,retentionLimit:R.RETENTION_LIMIT,retentionLimitNext:limit,ruleRevision:R.RULE_REVISION,distribution:{...R.DISTRIBUTION,signalFrom:R.DISTRIBUTION_FROM,enabled:date>=R.DISTRIBUTION_FROM,signals:(sim?.distributionSignals??[]).filter(x=>x.date===date)}});
  // Reference account decides trading, one-lot remains a faithful execution/replay.
  // Latest pending early exit is reflected in both consumers, without rewriting daily ledgers.
  const dist=new Set(positions.filter(h=>h.pending==='量價背離').map(h=>h.id));for(const h of lotPaper.positions)if(!h.pending&&dist.has(h.id))h.pending='量價背離';
  result.watch20=scan.watch20.map((x,i)=>({rank:i+1,id:x.id,name:idName(names,x.id),price:x.p,momentum:x.mom}));assert.deepEqual(result.watch20.slice(0,10),rows.map(({atr,weight,...r})=>r));}
 assert(paper.positions.length===paper.open);assert(paper.entries===paper.trades+paper.open);
 // Append-only EOD equity and ranks record; no next-session price or signal used.
 const records={};for(let i=Math.max(1,dates.findIndex(d=>d>=(after===AFTER?'2026-12-21':'2026-12-24')));i<=hi;i++){
  const q=authorized&&i>=start?curve[i-start]:null,sg=signals[i];if(dates[i]<(after===AFTER?'2026-12-21':'2026-12-24'))continue;
  records[dates[i]]={date:dates[i],strategyId:result.strategyId,ranks:sg.picks.map(x=>({id:x.id,price:x.p,momentum:x.mom})),equity:q?.eq??CAPITAL,open:q?.open??0,invested:q?.invested??0,paperStarted:!!q};
 }
 return {result,records};
}
function generate({root,db,act,names,cfg,write}){
 const out=path.join(root,'data/v40-d5'),date=db.dates[db.hi],jdir=path.join(out,'journal');
 try{
  const {result,records}=compute({db,act,names,cfg});
  if(fs.existsSync(jdir))for(const f of fs.readdirSync(jdir).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x))){
   const prev=read(path.join(jdir,f));assert.deepEqual(records[prev.date],prev,'已封存 D5 排名或淨值異動 '+prev.date);
  }
  const ldir=path.join(out,'lot-journal'),lotRecords=Object.fromEntries(result.lotPaper.daily.map(r=>[r.date,{...r,orders:r.orders.map(({name,...o})=>o)}]));
  if(fs.existsSync(ldir))for(const f of fs.readdirSync(ldir).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x))){
   const prev=read(path.join(ldir,f));assert.deepEqual(lotRecords[prev.date],prev,'已封存每張制損益異動 '+prev.date);
  }
  for(const [d,r] of Object.entries(lotRecords))if(!fs.existsSync(path.join(ldir,d+'.json')))write(path.join(ldir,d+'.json'),r);
  for(const [d,r] of Object.entries(records))if(!fs.existsSync(path.join(jdir,d+'.json')))write(path.join(jdir,d+'.json'),r);
  write(path.join(out,'latest.json'),result);write(path.join(out,'status.json'),{version:'4.0',strategyId:'D5_NATIVE',ok:true,date,requested:date,ruleRevision:R.RULE_REVISION});
  console.log('V4.0 D5 native verified',date,'ranks',result.ranks.length,'paper sessions',result.paper.curve.length);return result;
 }catch(e){write(path.join(out,'status.json'),{version:'4.0',strategyId:'D5_NATIVE',ok:false,requested:date,reason:String(e.message).slice(0,240)});console.error('D5 withheld',e.message);return null;}
}
module.exports={compute,generate,nextRisk,cap,AFTER,LEGACY_AFTER,REPLAY_THROUGH,HISTORICAL};

