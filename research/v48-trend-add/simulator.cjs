'use strict';
// V4.7 capital-cap derivative: causal market regime and optional existing-lot winner add.
const POLICY=require('../v46-response-experiment/policy.cjs'),CAP=require('./policy.cjs'),S=require('./signals.cjs');
const SUM=a=>a.reduce((s,x)=>s+x,0);
function simulate(E,db,act,signals,lo,hi,horizon,cfg,mode,targets,guards){
 if(!CAP.modes.includes(mode))throw Error('Invalid mode');
 let limit=CAP.low;
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax),legs=['A','C'];
 const pos=new Map(),trades=[],ledger=[],claims=[],jumps=[],curve=[],orders=[],rotations=[],adjustments=[],capAudit=[],regimes=[],addSignals=[];
 let active=false,clearCount=0,riskPending=new Set();
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0,maxNames=0,maxLots=0;
 const pk=(g,id)=>g+'|'+id,names=()=>new Set([...pos.values()].map(h=>h.id));
 for(let i=lo;i<=hi;i++){
  const date=dates[i],q=quotes[i],s=signals[i-1],events=act.byDate.get(date)||new Map(),sold=new Set(),closed=[],rotate=(i-lo)%horizon===0;
  const t=targets.get(i);
  if(!t||t.targetA<0||t.targetA>1||Math.abs(t.targetA+t.targetC-1)>1e-9||(t.sourceThrough&&t.sourceThrough>=date))throw Error('Invalid dated allocation '+date);
  for(const h of pos.values()){const e=events.get(h.id);if(!e)continue;const z=E.applyAction(h,e);ledger.push({...z,leg:h.leg});if(z.cashClaim){receivable+=z.cashClaim;claims.push({value:z.cashClaim,date:z.payDate,paid:false,h,qty:z.beforeQty,finalCash:e.finalCash})}}
  for(const h of pos.values())h.locked=(h.locked||[]).filter(x=>!x.date||x.date>date);
  for(const c of claims)if(!c.paid&&c.date&&c.date<=date){const actual=c.finalCash==null?c.value:Math.floor(c.qty*c.finalCash),delta=actual-c.value;cash+=actual;paid+=actual;receivable-=c.value;c.paid=true;c.h.entitlements+=delta;if(c.h.tradeIndex!=null)trades[c.h.tradeIndex].pnl+=delta;}
  const risk=i<cool?0:eq/peak<=.94?.5:1;
  for(const [k,h] of pos){
   if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===h.id)?'換股':null;
   if(!h.pending)continue;
   const o=q.get(h.id)?.[1];if(!o||o/h.mark<=.905){blocked++;continue}
   const available=Math.max(0,h.qty-h.locked.reduce((a,z)=>a+z.qty,0));if(!available){blocked++;continue}
   const net=available*o*sell;cash+=net;h.proceeds=(h.proceeds||0)+net;h.qty-=available;
   const done=h.qty<1e-8,pnl=done?h.proceeds+h.entitlements-h.cost:null;
   if(done){h.tradeIndex=trades.length;trades.push({leg:h.leg,id:h.id,date,pnl,cost:h.cost});closed.push(pnl/h.cost);pos.delete(k);sold.add(k)}
   orders.push({leg:h.leg,id:h.id,date,price:o,qty:available,reason:h.pending,pnl,partial:!done});
  }
  // Supplemental overlay runs AFTER original priority exits and BEFORE ordinary buys.
  // Decision and sizing use previous close (adjusted for today's action), only fill at today's open.
  const available=h=>Math.max(0,Math.floor(h.qty-h.locked.reduce((a,z)=>a+z.qty,0)+1e-9));
  const price=h=>q.get(h.id)?.[1];
  const canSell=h=>!h.pending&&available(h)>0&&price(h)>0&&price(h)/h.mark>.905;
  const canBuy=h=>!h.pending&&price(h)>0&&Math.abs(price(h)/h.mark-1)<.095;
  // Supplemental sells are partial, preserving one original ledger lot and its exit state.
  // Never sell the final share via an overlay; original strategy retains exit control.
  const trim=(h,qty,reason)=>{if(!Number.isInteger(qty)||qty<=0||qty>available(h)||qty>=h.qty)throw Error('Bad trim '+date);
   const o=price(h),net=qty*o*sell;cash+=net;h.proceeds+=net;h.qty-=qty;h.trimmed=true;
   orders.push({leg:h.leg,id:h.id,date,price:o,qty,reason,pnl:null,partial:true,net});return net;};
  const actual=()=>{let A=0,C=0;for(const h of pos.values()){if(h.leg==='A')A+=h.qty*h.mark*sell;else C+=h.qty*h.mark*sell;}return {A,C,shareC:A+C?C/(A+C):null};};
  const g=guards.get(i);if(!g||g.sourceThrough&&g.sourceThrough>=date)throw Error('Future risk data '+date);
  {
   if(g.trigger){
    clearCount=0;
    if(!active){active=true;riskPending=new Set([...pos.values()].filter(h=>h.leg==='A'&&!h.pending));
     adjustments.push({date,kind:'trigger',sourceThrough:g.sourceThrough,guard:g,existingA:riskPending.size});}
    // Retry blocked lots during the active signal, not after it has cleared. No repeated trimming per episode.
    let net=0,filled=0,blockedLots=0;const pre=actual();
    for(const h of [...riskPending]){
     if(pos.get(pk(h.leg,h.id))!==h||h.pending){riskPending.delete(h);continue}
     if(!canSell(h)){blockedLots++;continue;}
     const qty=Math.min(available(h),Math.floor(h.qty*POLICY.riskTrim),Math.ceil(h.qty)-1);
     if(qty>0){net+=trim(h,qty,'風險觸發減碼');filled++;}riskPending.delete(h);
    }
    if(filled||blockedLots)adjustments.push({date,kind:'riskTrim',sourceThrough:g.sourceThrough,filled,blockedLots,net,before:pre,after:actual()});
   }else{
    if(riskPending.size){adjustments.push({date,kind:'cancelRiskPending',sourceThrough:g.sourceThrough,cancelled:riskPending.size});riskPending.clear();}
    if(active&&++clearCount>=POLICY.riskRearmClearSessions){active=false;clearCount=0;adjustments.push({date,kind:'rearm',sourceThrough:g.sourceThrough});}
   }
  }
  const rg=S.regime(signals,i,limit,risk,g.trigger);const priorLimit=limit;limit=rg.limit;
  regimes.push({date,sourceThrough:dates[i-1],...rg,changed:limit!==priorLimit,risk,guard:g.trigger});
  // Allocation is a target budget for new positions, not an undisclosed forced exit.
  // A and C can hold separate lots of one symbol; max 10 unique stocks across legs.
  const budgets={A:eq*t.targetA,C:eq*t.targetC},newSpend={A:0,C:0};
  for(const h of pos.values())budgets[h.leg]-=h.qty*h.mark*sell;
  const held=names();
  // Preserve A/C original sleeve budgets; cap total additional buy exposure and scale original volatility weight.
  const grossBefore=SUM([...pos.values()].map(h=>h.qty*h.mark)), grossCap=eq*limit;
  let grossNew=0, capLimited=0;
  if(rotate&&risk)for(const x of s.picks){
   if(held.size>=10&&!held.has(x.id))continue;
   for(const leg of legs){const k=pk(leg,x.id),w=leg==='A'?t.targetA:t.targetC;
    if(!w||pos.has(k)||(leg==='C'&&sold.has(k))||(g.trigger&&leg==='A'))continue;
    const e=events.get(x.id),f=e?.factor||1,o=q.get(x.id)?.[1];if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
    const stockWeight=Math.min(CAP.baseSlotCap,x.weight)*(s.scale===0?.5:1)*(limit/CAP.referenceLimit);
    const unconstrained=Math.min(cash,Math.max(0,budgets[leg]),eq*risk*stockWeight*w);
    const room=Math.max(0,grossCap-grossBefore-grossNew);
    const qty=Math.floor(Math.min(unconstrained,room*buy)/(o*buy));if(qty<Math.floor(unconstrained/(o*buy)))capLimited++;if(!qty)continue;
    const cost=qty*o*buy;cash-=cost;budgets[leg]-=cost;newSpend[leg]+=cost;entries++;grossNew+=qty*o;
    if(grossBefore+grossNew>grossCap+1e-6)throw Error('New purchase gross cap violated '+date);
    pos.set(k,{leg,id:x.id,date,entry:o,mark:o,high:o,cost,qty,stockWeight,line:null,entitlements:0,locked:[],proceeds:0});held.add(x.id);
    orders.push({leg,id:x.id,date,price:o,qty,reason:'買進'});
   }
  }
  // Ordinary rotation has priority. Optional adds only to already-held winners, never
  // to new stocks or newly opened legs, and preserve the original entry/high/exit state.
  let addSpend=0,addFilled=0;
  if(mode!=='DYN'){
   const grossByName=new Map();for(const h of pos.values())grossByName.set(h.id,(grossByName.get(h.id)||0)+h.qty*h.mark);
   const candidates=[...pos.values()].filter(h=>h.date<date&&!h.pending&&!h.added&&!h.trimmed)
    .sort((a,b)=>s.picks.findIndex(x=>x.id===a.id)-s.picks.findIndex(x=>x.id===b.id)||a.leg.localeCompare(b.leg)||a.id.localeCompare(b.id));
   for(const h of candidates){
    const x=s.picks.find(x=>x.id===h.id);if(!x)continue;
    const signal=S.breakout(db,act,i,h.id);const gain=h.mark/h.entry-1;
    if(!signal?.breakout||gain<CAP.minGain)continue;
    const event={date,sourceThrough:signal.sourceThrough,id:h.id,leg:h.leg,gain,close:signal.close,previousHigh:signal.previousHigh,marketBreadth:rg.breadth,limit,risk,guard:g.trigger,qty:0,cost:0,reason:'not filled'};
    addSignals.push(event);
    const marketOK=mode==='DYN_ADD'?limit===CAP.high&&rg.strong:rg.breadth>=CAP.exitBreadth;
    if(!marketOK||risk!==1||g.trigger){event.reason='market or risk gate';continue;}
    const e=events.get(h.id),f=e?.factor||1,o=q.get(h.id)?.[1];if(!(o>0)||o<signal.previousHigh*f||o/h.mark-1>CAP.maxOpenChase||Math.abs(o/h.mark-1)>=.095){event.reason='open fill guard';continue;}
    const w=h.leg==='A'?t.targetA:t.targetC,weight=Math.min(CAP.baseSlotCap,x.weight)*(s.scale===0?.5:1)*(limit/CAP.referenceLimit);
    const lotRoom=Math.max(0,eq*weight*w-h.qty*h.mark*sell);
    const nameRoom=Math.max(0,eq*limit/CAP.maxNames-grossByName.get(h.id));
    const room=Math.max(0,grossCap-grossBefore-grossNew);
    const maxCash=Math.min(cash,Math.max(0,budgets[h.leg]),lotRoom,room*buy,nameRoom*buy);
    const qty=Math.min(Math.floor(h.qty*CAP.addQtyFraction),Math.floor(maxCash/(o*buy)));
    if(qty<=0){event.reason='cash or position budget';continue;}
    const cost=qty*o*buy;cash-=cost;budgets[h.leg]-=cost;h.qty+=qty;h.cost+=cost;h.added=true;
    grossNew+=qty*o;grossByName.set(h.id,grossByName.get(h.id)+qty*o);addSpend+=cost;addFilled++;
    event.qty=qty;event.cost=cost;event.reason='filled';event.price=o;
    if(grossBefore+grossNew>grossCap+1e-6||grossByName.get(h.id)>eq*limit/CAP.maxNames+1e-6)throw Error('Add cap violated '+date);
    orders.push({leg:h.leg,id:h.id,date,price:o,qty,reason:'續漲加倉',cost,sourceThrough:signal.sourceThrough});
   }
  }
  if(rotate||addFilled)capAudit.push({date,limit,priorEquity:eq,grossBefore,grossNew,grossAfter:grossBefore+grossNew,grossCap,capLimited,risk,addSpend,addFilled});
  if(rotate)rotations.push({date,targetA:t.targetA,targetC:t.targetC,reviewDate:t.date,sourceThrough:t.sourceThrough,reason:t.reason,newSpendA:newSpend.A,newSpendC:newSpend.C,risk});
  const vals={A:0,C:0};
  for(const h of pos.values()){
   const b=q.get(h.id);if(b){if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,h.id,h.mark,b[4],h.leg]);h.mark=b[4];h.high=Math.max(h.high,h.mark);
    if(h.leg==='C'&&h.high>=h.entry*1.10)h.line=h.high*.92;
    if(!h.pending&&h.line!=null&&h.mark<=h.line)h.pending='移動停利';
   }else stale++;
   vals[h.leg]+=h.qty*h.mark*sell;
  }
  const val=vals.A+vals.C;eq=cash+val+receivable;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}if(eq/peak>.94)armed=true;
  maxNames=Math.max(maxNames,held.size);maxLots=Math.max(maxLots,pos.size);
  curve.push({date,eq,invested:val/eq,open:pos.size,closed,targetA:t.targetA,A:vals.A,C:vals.C,cash,receivable,limit});
  if(cash<-.001||receivable<-.001||!Number.isFinite(eq)||entries!==trades.length+pos.size||held.size>10)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x.pnl>0),loss=trades.filter(x=>x.pnl<0),avg=a=>SUM(a.map(x=>x.pnl))/a.length,years=(Date.parse(dates[hi])-Date.parse(dates[lo]))/86400000/365.25;
 return {entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,blocked,stale,jumps,curve,ledger,rotations,orders,adjustments,capAudit,regimes,addSignals,tradesDetail:trades,maxNames,maxLots,paid,receivable};
}

module.exports={simulate};
