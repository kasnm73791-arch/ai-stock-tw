'use strict';
// Independent derivative of pinned V4.5 portfolio.cjs. Only overlay changes; original entry/exit preserved.
const S=require('../v49-volume-add/signals.cjs');
const POLICY=Object.freeze({horizon:60,reviewEvery:21,windows:Object.freeze([{days:21,weight:.20},{days:63,weight:.40},{days:126,weight:.30},{days:252,weight:.10}].map(Object.freeze)),minHistory:63,minClosed:10,sampleWindow:126,scoreGap:.03,drawdownPenalty:.5,winWeight:.025,payoffWeight:.005,guardDD:-.04,guardGap:.02,lowA:.25,neutralA:.5,highA:.75});
const FIXED=Object.freeze({A:1,C:0,F50:.5,F25:.25,F75:.75});
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const SUM=a=>a.reduce((s,x)=>s+x,0);
function stats(curve,n,days,capital=1e6){
 if(days<=0||n<days||n>curve.length)return null;
 const start=n-days,begin=start===0?capital:curve[start-1].eq,vals=curve.slice(start,n);
 let peak=begin,dd=0;for(const x of vals){peak=Math.max(peak,x.eq);dd=Math.min(dd,x.eq/peak-1)}
 const closes=vals.flatMap(x=>x.closed),wins=closes.filter(x=>x>0),loss=closes.filter(x=>x<0);
 return {return:vals.at(-1).eq/begin-1,dd,trades:closes.length,win:closes.length?wins.length/closes.length:null,payoff:wins.length&&loss.length?(SUM(wins)/wins.length)/(-SUM(loss)/loss.length):null};
}
function decide(a,c,n,p=POLICY){
 const w=p.windows.map(x=>({days:x.days,weight:x.weight,A:stats(a,n,x.days),C:stats(c,n,x.days)})),available=w.filter(x=>x.A&&x.C);
 const sA=stats(a,n,Math.min(n,p.sampleWindow)),sC=stats(c,n,Math.min(n,p.sampleWindow));
 const score=g=>{if(!available.length)return null;const z=SUM(available.map(x=>x.weight));let v=SUM(available.map(x=>x.weight*(x[g].return+p.drawdownPenalty*x[g].dd)))/z;const t=g==='A'?sA:sC;if(t&&t.trades>=p.minClosed){v+=p.winWeight*(t.win-.5);if(t.payoff!=null)v+=p.payoffWeight*clamp(Math.log(t.payoff),-1,1)}return v};
 const aScore=score('A'),cScore=score('C'),guard=w.find(x=>x.days===21);
 let targetA=p.neutralA,reason='樣本不足，維持均分';
 if(guard?.A&&guard?.C&&guard.A.dd<=p.guardDD&&guard.A.return<guard.C.return-p.guardGap){targetA=p.lowA;reason='近21日A回撤及相對虧損預警'}
 else if(n>=p.minHistory&&sA?.trades>=p.minClosed&&sC?.trades>=p.minClosed){
  if(aScore-cScore>=p.scoreGap){targetA=p.highA;reason='近期風險調整後A占優'}
  else if(cScore-aScore>=p.scoreGap){targetA=p.lowA;reason='近期風險調整後C占優'}
  else reason='兩組相對績效差距未達門檻';
 }
 return {targetA,targetC:1-targetA,reason,knownSessions:n,sourceThrough:n?a[n-1].date:null,sampleA:sA?.trades??0,sampleC:sC?.trades??0,scoreA:aScore,scoreC:cScore,windows:w};
}
function decisions(a,c,dates,lo,hi,p=POLICY){
 if(a.length!==c.length||a.some((x,i)=>x.date!==c[i].date||x.date!==dates[lo+i]))throw Error('Shadow curves misaligned');
 const out=new Map();let d;
 for(let i=lo;i<=hi;i++){if(i===lo||(i-lo)%p.reviewEvery===0){d={date:dates[i],...decide(a,c,i-lo,p)};if(d.sourceThrough&&d.sourceThrough>=d.date)throw Error('Future source');}
  out.set(i,d);
 }return out;
}
function simulate(E,db,act,signals,lo,hi,horizon,cfg,kind,targets=null,overlay='A',K=S.POLICY,freezeAt=hi,observe=null){
 if(!['A','B','C','D','E'].includes(overlay))throw Error('Invalid add overlay');
 if(!Object.hasOwn(FIXED,kind)&&kind!=='V45')throw Error('Invalid portfolio');
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax),legs=['A','C'];
 const pos=new Map(),trades=[],ledger=[],claims=[],jumps=[],curve=[],orders=[],rotations=[],addSignals=[];
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0,maxNames=0,maxLots=0;
 const pk=(g,id)=>g+'|'+id,names=()=>new Set([...pos.values()].map(h=>h.id));
 for(let i=lo;i<=hi;i++){
  const date=dates[i],q=quotes[i],s=signals[i-1],events=act.byDate.get(date)||new Map(),sold=new Set(),closed=[],rotate=(i-lo)%horizon===0;
  const t=kind==='V45'?targets?.get(i):{targetA:FIXED[kind],targetC:1-FIXED[kind],reason:'固定配置',sourceThrough:null,date:null};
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
   if(done){h.tradeIndex=trades.length;trades.push({leg:h.leg,id:h.id,date,entryDate:h.date,pnl,cost:h.cost});closed.push(pnl/h.cost);pos.delete(k);sold.add(k)}
   orders.push({leg:h.leg,id:h.id,date,price:o,qty:available,reason:h.pending,pnl,partial:!done});
  }
  // Allocation is a target budget for new positions, not an undisclosed forced exit.
  // A and C can hold separate lots of one symbol; max 10 unique stocks across legs.
  const budgets={A:eq*t.targetA,C:eq*t.targetC},newSpend={A:0,C:0};
  for(const h of pos.values())budgets[h.leg]-=h.qty*h.mark*sell;
  const held=names();
  if(i<=freezeAt&&rotate&&risk)for(const x of s.picks){
   if(held.size>=10&&!held.has(x.id))continue;
   for(const leg of legs){const k=pk(leg,x.id),w=leg==='A'?t.targetA:t.targetC;
    if(!w||pos.has(k)||(leg==='C'&&sold.has(k)))continue;
    const e=events.get(x.id),f=e?.factor||1,o=q.get(x.id)?.[1];if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
    const stockWeight=Math.min(.03,x.weight)*(s.scale===0?.5:1);
    const qty=Math.floor(Math.min(cash,Math.max(0,budgets[leg]),eq*risk*stockWeight*w)/(o*buy));if(!qty)continue;
    const cost=qty*o*buy;cash-=cost;budgets[leg]-=cost;newSpend[leg]+=cost;entries++;
    pos.set(k,{leg,id:x.id,date,entry:o,mark:o,high:o,cost,qty,line:null,entitlements:0,locked:[],proceeds:0});held.add(x.id);
    orders.push({leg,id:x.id,date,price:o,qty,reason:'買進'});
   }
  }
  // Overlay after original sells and rotation buys. No new symbol, no borrow, no averaging down.
  // Original stock/leg holdings can drift above nominal limits; extra orders cannot breach limits.
  if(i<=freezeAt&&overlay!=='A'){
   const marks=h=>q.get(h.id)?.[1]||h.mark;
   const gross=()=>SUM([...pos.values()].map(h=>h.qty*marks(h)));
   const openEq=()=>cash+gross()*sell+receivable;
   for(const [k,h] of pos){
    if(h.date===date||h.pending||h.added||h.proceeds>0||events.has(h.id))continue;
    const b=quotes[i-1]?.get(h.id);if(!b||b[4]/h.entry-1<K.minGain)continue;
    const z=S.signal(db,act,i,h.id,overlay,K);if(!z)continue;
    const trace={date,id:h.id,leg:h.leg,group:overlay,gain:b[4]/h.entry-1,...z,reason:null};
    addSignals.push(trace);
    if(risk!==1||s.breadth<K.minBreadth){trace.reason='risk';continue;}
    const o=q.get(h.id)?.[1];
    if(!o||o/z.close-1>K.maxOpenGap||Math.abs(o/z.close-1)>=.095||o<z.support||o<=h.entry){trace.reason='open';continue;}
    if(z.pattern&&(o<=z.pattern.c.value||(z.pattern.target-o)/(o-z.pattern.c.value)<K.abcRR)){trace.reason='abc-open';continue;}
    const ev=openEq(),g=gross(),ng=SUM([...pos.values()].filter(x=>x.id===h.id).map(x=>x.qty*marks(x)));
    const lg=SUM([...pos.values()].filter(x=>x.leg===h.leg).map(x=>x.qty*marks(x)));
    const w=h.leg==='A'?t.targetA:t.targetC;
    const qty=Math.min(Math.floor(h.qty*K.addFraction),Math.floor(Math.max(0,Math.min(cash/(o*buy),(ev*K.maxGross-g)/o,(ev*K.maxNameGross-ng)/o,(ev*w-lg)/o))));
    if(!qty){trace.reason='budget';continue;}
    const cost=qty*o*buy;
    cash-=cost;h.qty+=qty;h.cost+=cost;h.added=true;
    Object.assign(trace,{reason:'filled',price:o,qty,cost,preGross:g,preNameGross:ng,preOpenEq:ev,preLegGross:lg,legLimit:w});
    orders.push({leg:h.leg,id:h.id,date,price:o,qty,cost,sourceThrough:z.sourceThrough,reason:'加碼',overlay});
    if(gross()>ev*K.maxGross+1e-6||ng+qty*o>ev*K.maxNameGross+1e-6||lg+qty*o>ev*w+1e-6||cash<-.001)throw Error('Add cap breach '+date);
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
  if(observe&&i>=freezeAt){
   const lots=[...pos.values()].map(h=>({...h,locked:h.locked.map(x=>({...x})),pnl:h.qty*h.mark*sell+h.proceeds+h.entitlements-h.cost}));
   const closedTrades=trades.map(x=>({...x})),closedPnl=SUM(closedTrades.map(x=>x.pnl));
   const livePnl=SUM(lots.map(x=>x.pnl));
   if(Math.abs(closedPnl+livePnl-(eq-1e6))>1e-5)throw Error('Pnl ledger mismatch '+date);
   observe(i,{date,cash,eq,peak,cool,armed,receivable,pnl:eq-1e6,closedPnl,livePnl,lots,closedTrades,
    unsettledClaims:claims.filter(c=>!c.paid).map(c=>({id:c.h.id,leg:c.h.leg,entryDate:c.h.date,value:c.value,date:c.date,qty:c.qty,finalCash:c.finalCash})),risk});
  }
  if(cash<-.001||receivable<-.001||!Number.isFinite(eq)||entries!==trades.length+pos.size||held.size>10)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x.pnl>0),loss=trades.filter(x=>x.pnl<0),avg=a=>SUM(a.map(x=>x.pnl))/a.length,years=(Date.parse(dates[hi])-Date.parse(dates[lo]))/86400000/365.25;
 return {entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,blocked,stale,jumps,curve,ledger,rotations,orders,tradesDetail:trades,maxNames,maxLots,paid,receivable,addSignals};
}
module.exports={POLICY,FIXED,stats,decide,decisions,simulate};
