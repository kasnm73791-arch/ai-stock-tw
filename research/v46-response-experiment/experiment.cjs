'use strict';
// Adapted from V4.5 portfolio.cjs; original variant uses the unmodified upstream simulator.
const POLICY=require('./policy.cjs');
const SUM=a=>a.reduce((s,x)=>s+x,0);
function simulate(E,db,act,signals,lo,hi,horizon,cfg,kind,targets,guards){
 if(!['R21','Risk'].includes(kind))throw Error('Invalid experiment');
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax),legs=['A','C'];
 const pos=new Map(),trades=[],ledger=[],claims=[],jumps=[],curve=[],orders=[],rotations=[],adjustments=[];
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
   const o=price(h),net=qty*o*sell;cash+=net;h.proceeds+=net;h.qty-=qty;
   orders.push({leg:h.leg,id:h.id,date,price:o,qty,reason,pnl:null,partial:true,net});return net;};
  const actual=()=>{let A=0,C=0;for(const h of pos.values()){if(h.leg==='A')A+=h.qty*h.mark*sell;else C+=h.qty*h.mark*sell;}return {A,C,shareC:A+C?C/(A+C):null};};
  const g=guards.get(i);if(!g||g.sourceThrough&&g.sourceThrough>=date)throw Error('Future risk data '+date);
  if(kind==='Risk'){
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
  if(kind==='R21'&&t.date===date&&!rotate){
   const pre=actual(),book=pre.A+pre.C;
   const want=pre.shareC==null?0:t.targetC-pre.shareC;
   const donor=want>0?'A':'C',receiver=want>0?'C':'A';
   const maxNotional=Math.min(book*POLICY.rebalanceMaxBookShift,eq*POLICY.rebalanceMaxEquityTurnover,book*Math.abs(want));
   let remaining=maxNotional,net=0,spent=0,filled=0;
   const pairs=[...pos.values()].filter(h=>h.leg===donor).map(h=>[h,pos.get(pk(receiver,h.id))]).filter(([h,r])=>r&&canSell(h)&&canBuy(r)).sort((a,b)=>a[0].id.localeCompare(b[0].id));
   // Existing pairs only; do not re-enter exited C positions or select additional stocks.
   // Allocate proportionally to previous-close sellable value, capped by each existing leg's original entry size.
   const eligibleValue=SUM(pairs.map(([h])=>Math.min(available(h),Math.ceil(h.qty)-1)*h.mark*sell));
   if(risk===1&&book&&Math.abs(want)>=POLICY.rebalanceTolerance&&eligibleValue>0){
    for(const [h,r] of pairs){
     const o=price(h),priorUnit=h.mark*sell,w=receiver==='A'?t.targetA:t.targetC;
     const cap=Math.max(0,eq*risk*r.stockWeight*w-r.qty*r.mark*sell);
     const recvQty=Math.floor(cap/(o*buy));
     const budget=Math.min(remaining,maxNotional*Math.min(available(h),Math.ceil(h.qty)-1)*priorUnit/eligibleValue);
     // Bound by both marked notional and actual gross sale notional; no borrowing or extra cash.
     const qty=Math.min(available(h),Math.ceil(h.qty)-1,Math.floor(budget/Math.max(o,priorUnit)),recvQty);
     const add=Math.floor(qty*sell/buy);
     if(qty<=0||add<=0)continue;
     const proceeds=trim(h,qty,'21日有限度轉出'),cost=add*o*buy;
     if(cost>proceeds+1e-8)throw Error('Unfunded rebalance');
     cash-=cost;r.cost+=cost;r.qty+=add;
     // New shares inherit the existing lot's entry/high/trailing rule; not a fresh entry signal.
     orders.push({leg:r.leg,id:r.id,date,price:o,qty:add,reason:'21日有限度轉入',cost});
     remaining-=qty*Math.max(o,priorUnit);net+=proceeds;spent+=cost;filled++;
    }
   }
   const after=actual();
   adjustments.push({date,kind:'review',sourceThrough:t.sourceThrough,targetC:t.targetC,risk,before:pre,after,eligiblePairs:pairs.length,maxNotional,filled,net,spent,usedCap:maxNotional-remaining,reason:!book?'無持股':risk!==1?'原組合保護優先':Math.abs(want)<POLICY.rebalanceTolerance?'偏差未達門檻':filled?'配對轉移':'無合格或可成交配對'});
  }
  // Allocation is a target budget for new positions, not an undisclosed forced exit.
  // A and C can hold separate lots of one symbol; max 10 unique stocks across legs.
  const budgets={A:eq*t.targetA,C:eq*t.targetC},newSpend={A:0,C:0};
  for(const h of pos.values())budgets[h.leg]-=h.qty*h.mark*sell;
  const held=names();
  if(rotate&&risk)for(const x of s.picks){
   if(held.size>=10&&!held.has(x.id))continue;
   for(const leg of legs){const k=pk(leg,x.id),w=leg==='A'?t.targetA:t.targetC;
    if(!w||pos.has(k)||(leg==='C'&&sold.has(k))||(kind==='Risk'&&g.trigger&&leg==='A'))continue;
    const e=events.get(x.id),f=e?.factor||1,o=q.get(x.id)?.[1];if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
    const stockWeight=Math.min(.03,x.weight)*(s.scale===0?.5:1);
    const qty=Math.floor(Math.min(cash,Math.max(0,budgets[leg]),eq*risk*stockWeight*w)/(o*buy));if(!qty)continue;
    const cost=qty*o*buy;cash-=cost;budgets[leg]-=cost;newSpend[leg]+=cost;entries++;
    pos.set(k,{leg,id:x.id,date,entry:o,mark:o,high:o,cost,qty,stockWeight,line:null,entitlements:0,locked:[],proceeds:0});held.add(x.id);
    orders.push({leg,id:x.id,date,price:o,qty,reason:'買進'});
   }
  }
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
  curve.push({date,eq,invested:val/eq,open:pos.size,closed,targetA:t.targetA,A:vals.A,C:vals.C,cash,receivable});
  if(cash<-.001||receivable<-.001||!Number.isFinite(eq)||entries!==trades.length+pos.size||held.size>10)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x.pnl>0),loss=trades.filter(x=>x.pnl<0),avg=a=>SUM(a.map(x=>x.pnl))/a.length,years=(Date.parse(dates[hi])-Date.parse(dates[lo]))/86400000/365.25;
 return {entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,blocked,stale,jumps,curve,ledger,rotations,orders,adjustments,tradesDetail:trades,maxNames,maxLots,paid,receivable};
}

module.exports={simulate};
