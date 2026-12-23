'use strict';
const {applyAction,atrAt}=require('../v44-regime-review/engine.cjs');
const defensiveStop=(p,v)=>p-Math.max(.02*p,Math.min(.05*p,1.5*v));
const bullStop=(p,v)=>p-Math.max(.03*p,Math.min(.12*p,2*v));
function simulate(db,act,signals,policy,lo,hi,cfg,fuse=null){
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax),pos=new Map(),ledger=[],claims=[],settlements=[],trades=[],curve=[],trace=[],reasons={},jumps=[];
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,blocked=0,stale=0,receivable=0,paid=0,entries=0,lastRotate=null,lastKey=null,cool=0,armed=true,rotations=0,switches=0;
 for(let i=lo;i<=hi;i++){
  const d=fuse?fuse.at(i,eq,curve,policy[i-1]):policy[i-1],date=dates[i],q=quotes[i],s=signals[d.group]?.[i-1],events=act.byDate.get(date)||new Map(),sold=new Set();
  if(!s||!Number.isFinite(d.cap)||d.cap<0||d.cap>1||d.horizon<1)throw Error('Bad policy '+date);
  const k=[d.state,d.group,d.horizon,d.cap].join('|'),change=lastKey!==null&&lastKey!==k,defensive=d.state!=='bull',rotate=lastRotate===null||change||i-lastRotate>=d.horizon;
  if(change)switches++;if(rotate){lastRotate=i;rotations++;}lastKey=k;
  // Frozen corporate-action ledger mechanics; old holders only.
  for(const [id,e] of events)if(pos.has(id)){
   const h=pos.get(id),z=applyAction(h,e);ledger.push(z);
   if(z.cashClaim){receivable+=z.cashClaim;claims.push({value:z.cashClaim,date:z.payDate,paid:false,h,qty:z.beforeQty,finalCash:e.finalCash})}
  }
  for(const h of pos.values())h.locked=(h.locked||[]).filter(x=>!x.date||x.date>date);
  for(const c of claims)if(!c.paid&&c.date&&c.date<=date){const actual=c.finalCash==null?c.value:Math.floor(c.qty*c.finalCash),delta=actual-c.value;cash+=actual;paid+=actual;receivable-=c.value;c.paid=true;c.h.entitlements+=delta;if(c.h.tradeIndex!=null)trades[c.h.tradeIndex]+=delta;settlements.push({id:c.h.id,date,initial:c.value,actual,delta})}
  const risk=i<cool?0:eq/peak<=.96?.5:1;
  for(const [id,h] of pos){
   if(!h.pending)h.pending=!risk?'組合保護':d.cap===0?'現金防守':h.key!==k?'策略切換':h.defensive&&i-h.entryIndex>=h.horizon?'短線到期':!h.defensive&&rotate&&!s.picks.some(x=>x.id===id)?'換股':null;
   if(!h.pending)continue;
   const o=q.get(id)?.[1];if(!o||o/h.mark<=.905){blocked++;continue}
   const available=Math.max(0,h.qty-h.locked.reduce((a,x)=>a+x.qty,0));if(!available){blocked++;continue}
   const net=available*o*sell;cash+=net;h.proceeds+=net;h.qty-=available;
   if(h.qty<1e-8){h.tradeIndex=trades.length;trades.push(h.proceeds+h.entitlements-h.cost);pos.delete(id);sold.add(id);reasons[h.pending]=(reasons[h.pending]||0)+1;}
  }
  // Cash and gross exposure ceiling based on prior closing equity; no borrowing.
  const cap=d.cap*risk;let room=Math.max(0,eq*cap-[...pos.values()].reduce((v,h)=>v+h.qty*(q.get(h.id)?.[1]||h.mark),0));
  const budget=eq*cap/10;
  if(d.cap>0&&risk&&(rotate||defensive||pos.size===0))for(const x of s.picks){
   if(pos.size>=10||pos.has(x.id)||sold.has(x.id)||x.entryAllowed===false)continue;
   // Stuck old positions cannot be compounded with a newly switched book.
   if([...pos.values()].some(h=>h.key!==k))break;
   const f=events.get(x.id)?.factor||1,o=q.get(x.id)?.[1];
   if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(cash,room,budget)/(o*buy));if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   pos.set(x.id,{id:x.id,date,entry:o,mark:o,high:o,cost,qty,stop:(defensive?defensiveStop:bullStop)(o,x.atr*f),line:null,entitlements:0,locked:[],proceeds:0,entryIndex:i,key:k,defensive,horizon:d.horizon});
   trace.push({id:x.id,date,signalDate:dates[i-1],kind:'BUY',state:d.state,group:d.group,horizon:d.horizon,cap,cost,rank:x.originalRank});
  }
  let val=0;
  for(const [id,h] of pos){const b=q.get(id);if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id,h.mark,b[4]]);h.mark=b[4];h.high=Math.max(h.high,h.mark);
    const v=atrAt(db,act,i,id);if(v!==null)h.stop=Math.max(h.stop,(h.defensive?defensiveStop:bullStop)(h.entry,v));
    if(!h.defensive&&h.high>=h.entry*1.10)h.line=h.high*.92;
    if(!h.pending){if(h.mark<=h.stop)h.pending='ATR停損';else if(h.defensive&&h.mark>=h.entry*1.05)h.pending='短線5%停利';else if(h.line!==null&&h.mark<=h.line)h.pending='移動停利';}
   }else stale++;
   val+=h.qty*h.mark*sell;
  }
  eq=cash+val+receivable;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}if(eq/peak>.94)armed=true;
  curve.push({date,eq,invested:val/eq,open:pos.size,state:d.state,group:d.group,horizon:d.horizon,cap});
  if(cash<-.001||receivable<-.001||!Number.isFinite(eq)||eq<=0||entries!==trades.length+pos.size)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x>0),loss=trades.filter(x=>x<0),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 let maxLossStreak=0,streak=0;for(const t of trades){streak=t<0?streak+1:0;maxLossStreak=Math.max(streak,maxLossStreak);}
 const years=(Date.parse(dates[hi])-Date.parse(dates[lo]))/86400000/365.25,realized=trades.reduce((a,b)=>a+b,0);
 return {fuse:fuse?{events:fuse.events,daily:fuse.daily}:null,entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,realized,unrealized:eq-1e6-realized,maxLossStreak,blocked,stale,jumps,curve,trace,reasons,ledger,settlements,receivable,paid,rotations,switches};
}
module.exports={simulate};
