'use strict';
// V4.0 E frozen ledger/stop mechanics, new-entry adjustments only.
const {applyAction,atrAt}=require('../v44-regime-review/engine.cjs');
const {P}=require('../v52-regime/regime.cjs');const finite=Number.isFinite,key=(d,id)=>d+'|'+id;
const cap=b=>b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8;
const weight=(x,s,d)=>d?Math.min(cap(s.breadth)/10,.003/Math.max(.001,x.vol)):Math.min(.03,x.weight)*(s.scale===0?.5:1);
const stop=(p,v)=>p-Math.max(.03*p,Math.min(.12*p,2*v));
function simulate(db,act,signals,lo,hi,horizon,cfg,strategy,regimes,feature,{strict=false,dual=false,policy=null,overlay=null,variant='A'}={}){
 const group='E';
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const useStop='BE'.includes(group),trail='CE'.includes(group)||['H','R'].includes(group),dynamic='DE'.includes(group);
 const pos=new Map(),trades=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];
 const curve=[],trace=[];let addCount=0,addSpend=0,rotationDays=0,zeroCapitalDays=0,preferredEntries=0,fallbackEntries=0;
 let lastRotate=null;
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0;
 for(let i=lo;i<=hi;i++){
  const decision=policy?.[i-1];
  const date=dates[i],q=quotes[i],s=decision?signals[decision.group][i-1]:signals[i-1],events=act.byDate.get(date)||new Map(),sold=new Set();
  // Apply events to old holders only, prior to next-open trades. No future factor is used.
  for(const [id,e] of events)if(pos.has(id)){
   if(strict&&(!['verified','declinedSubscription','announcedTerms'].includes(e.quality)||(e.cash>0&&!e.payDate)||(e.kind==='rights'&&e.ratio!==1&&!e.shareDate)))throw Error('Unverified held action '+key(date,id));
   const h=pos.get(id),z=applyAction(h,e);if(strict&&z.fractionalDiscarded>1e-8)throw Error('Unverified fractional payout '+key(date,id));ledger.push(z);
   if(z.cashClaim){receivable+=z.cashClaim;claims.push({value:z.cashClaim,date:z.payDate,paid:false,h,qty:z.beforeQty,finalCash:e.finalCash})}
  }
  for(const h of pos.values())h.locked=(h.locked||[]).filter(x=>!x.date||x.date>date);
  for(const c of claims)if(!c.paid&&c.date&&c.date<=date){const actual=c.finalCash==null?c.value:Math.floor(c.qty*c.finalCash),delta=actual-c.value;cash+=actual;paid+=actual;receivable-=c.value;c.paid=true;c.h.entitlements+=delta;if(c.h.tradeIndex!=null)trades[c.h.tradeIndex]+=delta;settlements.push({id:c.h.id,date,initial:c.value,actual,delta})}
  const rotate=decision?(lastRotate===null||i-lastRotate>=decision.horizon):(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;
  const state=regimes[i-1],isDual=decision?decision.group!=='A':dual,baseMultiplier=isDual?(state.cap*(s.vix?.stress?0.5:1)*(s.vix&&!s.vix.known?0:1)):['B','D','E'].includes(strategy)?state.cap:1;
  const multiplier=baseMultiplier*(decision?.scale??1);
  if(rotate){lastRotate=i;rotationDays++;if(multiplier===0)zeroCapitalDays++;}
  for(const [id,h] of pos){
   if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;
   if(!h.pending)continue;
   const o=q.get(id)?.[1];if(!o||o/h.mark<=.905){blocked++;continue}
   const available=Math.max(0,h.qty-h.locked.reduce((a,z)=>a+z.qty,0));if(!available){blocked++;continue}
   const net=available*o*sell;cash+=net;h.proceeds=(h.proceeds||0)+net;h.qty-=available;
   const done=h.qty<1e-8,pnl=done?h.proceeds+h.entitlements-h.cost:null;
   if(done){h.tradeIndex=trades.length;trades.push(pnl);pos.delete(id);sold.add(id);reasons[h.pending]=(reasons[h.pending]||0)+1;}
   orders.push({id,date,price:o,qty:available,reason:h.pending,pnl,partial:!done,synthetic:!!h.synthetic});
  }
  let room=dynamic?Math.max(0,eq*cap(s.breadth)*multiplier-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;
  if(rotate&&risk&&multiplier>0)for(const x of s.picks){
   if(x.entryAllowed===false||pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;
   const e=events.get(x.id),f=e?.factor||1,o=q.get(x.id)?.[1];
   if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
   const gate=overlay&&variant!=='A'?overlay(i-1,x.id):null;
   if(gate&&(!gate.pass||!(o>gate.stop*f)||((gate.target*f-o)/(o-gate.stop*f))<3||o>x.p*f*1.03))continue;
   const budget=eq*risk*weight(x,s,dynamic)*multiplier;
   const qty=Math.floor(Math.min(cash,room,budget)/(o*buy));
   if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   pos.set(x.id,{id:x.id,date,entry:o,mark:o,high:o,cost,qty,stop:useStop?Math.max(stop(o,x.atr*f),gate&&['C','D'].includes(variant)?gate.stop*f:-Infinity):null,line:null,entitlements:0,locked:[],proceeds:0,budget,originalWeight:weight(x,s,dynamic),added:false,entryIndex:i});
   if(x.preferred)preferredEntries++;else fallbackEntries++;
   trace.push({id:x.id,date,signalDate:dates[i-1],kind:"BUY",group:decision?.group??null,horizon:decision?.horizon??horizon,state:state.state,cap:multiplier,cost,budget,rank:x.originalRank??null});
   orders.push({id:x.id,date,price:o,qty,reason:'買進'});
  }
  if((strategy==='E'||isDual)&&risk===1&&state.state>=3&&multiplier>0&&(decision?.addAllowed??true))for(const [id,h] of pos){
   if(h.pending||h.added||h.entryIndex>=i||events.has(id)||!quotes[i-1].has(id)||h.mark<h.entry*(1+P.addGain))continue;
   if(variant==='D'&&overlay&&!overlay(i-1,id).pass)continue;
   const z=feature(i-1,id),kind=z.B?'B':z.C?'C':null,o=q.get(id)?.[1];
   if(!kind||!o||o<=h.entry||o>z.p*(1+P.maxChase)||o<z.support[kind]||Math.abs(o/z.p-1)>=.095)continue;
   const limit=Math.min(eq*P.addNameCap,eq*h.originalWeight*(decision?multiplier:state.cap)*(1+P.addFraction));
   const grossRoom=Math.max(0,limit-h.qty*o),budget=h.budget*P.addFraction;
   const qty=Math.floor(Math.min(cash,room,budget,grossRoom)/(o*buy));if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;h.cost+=cost;h.qty+=qty;h.added=true;addCount++;addSpend+=cost;
   trace.push({id,date,signalDate:dates[i-1],kind:'ADD_'+kind,group:decision?.group??null,horizon:decision?.horizon??horizon,state:state.state,cap:decision?multiplier:state.cap,cost,budget,priorGain:h.mark/h.entry-1,limit,grossAfter:h.qty*o});
   orders.push({id,date,price:o,qty,reason:'獲利加碼'});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id,h.mark,b[4]]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
    if(useStop){const v=atrAt(db,act,i,id);if(v!==null)h.stop=Math.max(h.stop,stop(h.entry,v));
     if(overlay&&['C','D'].includes(variant)){const g=overlay(i,id);if(g.swingStop!=null&&g.swingStop<h.mark)h.stop=Math.max(h.stop,g.swingStop);}}

    // Close-of-day breadth is available only after this session; pending sell executes next open.
    // H reproduces the previous A/C experiment. R is a fixed exploratory three-regime rule.
    if(trail&&group!=='H'&&group!=='R'&&h.high>=h.entry*1.10)h.line=h.high*.92;
    if(group==='H'||group==='R'){
     const breadth=signals[i].breadth;
     const retrace=group==='H'?(breadth<.5?.08:null):group==='R'?(breadth>=.65?null:breadth>=.35?.12:.08):.08;
     h.line=retrace!==null&&h.high>=h.entry*1.10?h.high*(1-retrace):null;
    }
    if(!h.pending){
     if(h.line!=null&&h.mark<=h.line)h.pending='移動停利';
     else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';
    }
   }else stale++;
   val+=h.qty*h.mark*sell;
  }
  eq=cash+val+receivable;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}
  if(eq/peak>.94)armed=true;
  curve.push({date,eq,invested:val/eq,open:pos.size});
  if(cash<-.001||receivable<-.001||!finite(eq)||entries!==trades.length+pos.size)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x>0),loss=trades.filter(x=>x<0),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 const years=(Date.parse(dates[hi])-Date.parse(dates[lo]))/86400000/365.25;
 const quality={};for(const z of ledger)quality[z.quality]=(quality[z.quality]||0)+1;
 return {entries,trace,addCount,addSpend,rotationDays,zeroCapitalDays,preferredEntries,fallbackEntries,realized:trades.reduce((a,b)=>a+b,0),trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,
  pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,blocked,stale,jumps,
  curve,reasons,positions:[...pos.values()],orders:orders.slice(-20),quality,ledger,settlements,receivable,paid,pass:null};
}

module.exports={simulate};
