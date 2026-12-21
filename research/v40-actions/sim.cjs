'use strict';
const C=require('./corporate.cjs');
const cap=b=>b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8;
function weight(x,s,dynamic){return dynamic?Math.min(cap(s.breadth)/10,.003/Math.max(.001,x.vol)):Math.min(.03,x.weight)*(s.scale===0?.5:1)}
function stop(price,v){return price-Math.max(.03*price,Math.min(.12*price,2*v))}
function simulate(db,signals,lo,hi,horizon,cfg,group,mode="strict"){
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const useStop='BE'.includes(group),trail='CE'.includes(group),dynamic='DE'.includes(group);
 const pos=new Map(),trades=[],reasons={},jumps=[],orders=[],events=[],receivables=[];
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0;
 for(let i=lo;i<=hi;i++){
  const date=dates[i],q=quotes[i],s=signals[i-1],sold=new Set();
  for(const [id,h] of pos){
   const e=C.eventAt(db,i,id);if(!e)continue;
   const result=C.applyHolding(h,e,{mode});
   if(result.cash)receivables.push({amount:result.cash,payDate:e.payDate});
   events.push({date,id,key:e.key,sourceDate:e.date,kind:e.kind,quality:e.quality,...result});
  }
  for(let j=receivables.length-1;j>=0;j--)if(receivables[j].payDate&&receivables[j].payDate<=date){cash+=receivables[j].amount;receivables.splice(j,1)}
  const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;
  for(const [id,h] of pos){
   if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;
   if(!h.pending)continue;
   const o=q.get(id)?.[1];
   if(!o||o/h.mark<=.905){blocked++;continue}
   const net=h.qty*o*sell,pnl=net+(h.income||0)-h.cost;
   cash+=net;trades.push(pnl);pos.delete(id);sold.add(id);
   reasons[h.pending]=(reasons[h.pending]||0)+1;
   orders.push({id,date,price:o,qty:h.qty,reason:h.pending,pnl});
  }
  let room=dynamic?Math.max(0,eq*cap(s.breadth)-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;
  if(rotate&&risk)for(const x of s.picks){
   if(pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;
   const o=q.get(x.id)?.[1],f=C.eventAt(db,i,x.id)?.factor||1;
   if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(cash,room,eq*risk*weight(x,s,dynamic))/(o*buy));
   if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   pos.set(x.id,{id:x.id,date,entry:o,mark:o,high:o,cost,qty,stop:useStop?stop(o,x.atr*f):null,line:null});
   orders.push({id:x.id,date,price:o,qty,reason:'買進'});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);
   if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id,h.mark,b[4]]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
    if(useStop){
     const v=C.atr(db,i,id);
     if(v!==null)h.stop=Math.max(h.stop,stop(h.entry,v));
    }
    if(trail&&h.high>=h.entry*1.10)h.line=h.high*.92;
    if(!h.pending){
     if(h.line!=null&&h.mark<=h.line)h.pending='移動停利';
     else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';
    }
   }else stale++;
   val+=h.qty*h.mark*sell;
  }
  eq=cash+val+receivables.reduce((a,r)=>a+r.amount,0);peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}
  if(eq/peak>.94)armed=true;
  if(cash<-.001||!Number.isFinite(eq)||entries!==trades.length+pos.size)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x>0),loss=trades.filter(x=>x<0),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 return {entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,
  payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,pnl:eq-1e6,dd,meanInvested:invest/(hi-lo+1),
  open:pos.size,blocked,stale,jumps,reasons,events,unresolved:events.filter(e=>e.proxy),receivable:receivables.reduce((a,r)=>a+r.amount,0),positions:[...pos.values()],orders:orders.slice(-20)};
}

module.exports={simulate};
