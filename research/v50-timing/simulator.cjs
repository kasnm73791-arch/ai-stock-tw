'use strict';
// Frozen research copy of v44-regime-review/engine.cjs simulate, adding only new-entry multiplier.
const {applyAction,atrAt}=require('../v44-regime-review/engine.cjs');
const finite=Number.isFinite,key=(d,id)=>d+'|'+id;
const cap=b=>b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8;
const weight=(x,s,d)=>d?Math.min(cap(s.breadth)/10,.003/Math.max(.001,x.vol)):Math.min(.03,x.weight)*(s.scale===0?.5:1);
const stop=(p,v)=>p-Math.max(.03*p,Math.min(.12*p,2*v));
function simulate(db,act,signals,lo,hi,horizon,cfg,group,{strict=false,entryGate=()=>1}={}){
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const useStop='BE'.includes(group),trail='CE'.includes(group)||['H','R'].includes(group),dynamic='DE'.includes(group);
 const pos=new Map(),trades=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];
 const curve=[];
 let gated=0, reduced=0, opportunities=0;
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0;
 for(let i=lo;i<=hi;i++){
  const date=dates[i],q=quotes[i],s=signals[i-1],events=act.byDate.get(date)||new Map(),sold=new Set();
  // Apply events to old holders only, prior to next-open trades. No future factor is used.
  for(const [id,e] of events)if(pos.has(id)){
   if(strict&&(!['verified','declinedSubscription','announcedTerms'].includes(e.quality)||(e.cash>0&&!e.payDate)||(e.kind==='rights'&&e.ratio!==1&&!e.shareDate)))throw Error('Unverified held action '+key(date,id));
   const h=pos.get(id),z=applyAction(h,e);if(strict&&z.fractionalDiscarded>1e-8)throw Error('Unverified fractional payout '+key(date,id));ledger.push(z);
   if(z.cashClaim){receivable+=z.cashClaim;claims.push({value:z.cashClaim,date:z.payDate,paid:false,h,qty:z.beforeQty,finalCash:e.finalCash})}
  }
  for(const h of pos.values())h.locked=(h.locked||[]).filter(x=>!x.date||x.date>date);
  for(const c of claims)if(!c.paid&&c.date&&c.date<=date){const actual=c.finalCash==null?c.value:Math.floor(c.qty*c.finalCash),delta=actual-c.value;cash+=actual;paid+=actual;receivable-=c.value;c.paid=true;c.h.entitlements+=delta;if(c.h.tradeIndex!=null)trades[c.h.tradeIndex]+=delta;settlements.push({id:c.h.id,date,initial:c.value,actual,delta})}
  const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;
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
  let room=dynamic?Math.max(0,eq*cap(s.breadth)-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;
  if(rotate&&risk)for(const x of s.picks){
   if(pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;
   opportunities++;const multiplier=entryGate(i-1,x);if(!finite(multiplier)||multiplier<0||multiplier>1)throw Error("Invalid gate");if(multiplier===0){gated++;continue}if(multiplier<1)reduced++;
   const e=events.get(x.id),f=e?.factor||1,o=q.get(x.id)?.[1];
   if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(cash,room,eq*risk*weight(x,s,dynamic)*multiplier)/(o*buy));
   if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   pos.set(x.id,{id:x.id,date,entry:o,mark:o,high:o,cost,qty,stop:useStop?stop(o,x.atr*f):null,line:null,entitlements:0,locked:[],proceeds:0});
   orders.push({id:x.id,date,price:o,qty,reason:'買進'});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id,h.mark,b[4]]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
    if(useStop){const v=atrAt(db,act,i,id);if(v!==null)h.stop=Math.max(h.stop,stop(h.entry,v))}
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
 return {opportunities,gated,reduced,entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,
  pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,blocked,stale,jumps,
  curve,reasons,positions:[...pos.values()],orders:orders.slice(-20),quality,ledger,settlements,receivable,paid,pass:null};
}
module.exports={simulate};
