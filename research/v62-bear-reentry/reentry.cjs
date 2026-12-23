'use strict';
const {rolling}=require('../v61-loss-fuse/fuse.cjs');
const LEVELS=['extreme','weak','range','mild','strong'],bull=s=>s==='mild'||s==='strong',DAY=86400000;
const shift=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10);
// Only completed EOD shadow marks, never a mark after asof. Independent of frozen portfolio.
function assess(shadow,asof,trigger,window,threshold){
 const end=shadow.curve.filter(q=>q.date<=asof);
 let a,b,ref={date:trigger,eq:1e6};
 if(window==='sessions'){
  if(end.length<30)return {ready:false,completed:end.length,needed:30};
  const p=end.length-30;a=end.slice(p,p+15);b=end.slice(p+15);if(p>0)ref=end[p-1];
 }else{
  if(Date.parse(asof)-Date.parse(trigger)<30*DAY)return {ready:false,elapsedDays:(Date.parse(asof)-Date.parse(trigger))/DAY,needed:30};
  const start=shift(asof,-30),mid=shift(asof,-15);
  ref=end.filter(x=>x.date<=start).at(-1)??ref;
  a=end.filter(q=>q.date>start&&q.date<=mid);b=end.filter(q=>q.date>mid);
 }
 if(a.length<3||b.length<3)return {ready:false,reason:'too few session marks',n1:a.length,n2:b.length};
 const e1=a.at(-1).eq,e2=b.at(-1).eq,r1=e1/ref.eq-1,r2=e2/e1-1,active1=a.filter(x=>x.open>0).length,active2=b.filter(x=>x.open>0).length;
 const active=active1>=3&&active2>=3;
 // If both periods are already non-negative there is no loss to slow. Otherwise compare loss rates.
 const pass=active&&(r1<0?r2>=r1*(1-threshold)&&r2>r1:r2>=0);
 const unresolved=shadow.ledger.filter(e=>e.date>ref.date&&e.date<=asof&&(!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||e.cashClaim>0&&!e.payDate||e.fractionalDiscarded>1e-8)).length;
 const jumps=shadow.jumps.filter(e=>e[0]>ref.date&&e[0]<=asof).length;
 return {ready:true,from:ref.date,mid:a.at(-1).date,to:b.at(-1).date,n1:a.length,n2:b.length,active1,active2,r1,r2,total:e2/ref.eq-1,pass,unresolved,jumps,eligible:pass&&!unresolved&&!jumps};
}
function create(market,dates,lo,{window='sessions',threshold=.5,horizon=10,shadowFor}){
 let locked=false,watch=null,trigger=null,paper=null,defensive=false,streak=0,events=[],daily=[];
 function at(i,eq,curve,base){
  const m=market[i-1],prev=market[i-2],s=m.state,old=LEVELS.indexOf(prev?.state),now=LEVELS.indexOf(s),down=old>=0&&now>=0&&now<old,up=old>=0&&now>old,r=rolling(dates,curve,lo,i,eq);
  if(down)watch={date:m.date,from:prev.state,to:s};
  if(!locked&&up&&bull(s))watch=null;
  let event=null,test=null;
  if(locked){
   test=assess(paper,m.date,trigger,window,threshold);
   // Extreme/unknown is still cash regardless of shadow skill. No bull confirmation is required for conservative re-entry.
   if(test.eligible&&['weak','range','mild','strong'].includes(s)){
    locked=false;defensive=true;streak=0;watch=null;event={kind:'recover_defense',signalDate:m.date,nextSession:dates[i],state:s,shadow:test,horizon,trigger};
   }
  }else if(watch&&r.known&&r.pnl<0){
   locked=true;defensive=false;streak=0;trigger=m.date;paper=shadowFor(i,horizon);event={kind:'trigger',signalDate:m.date,nextSession:dates[i],from:watch.from,to:s,downgradeDate:watch.date,rolling:r,horizon};
  }else if(defensive){
   // After defensive re-entry, bull attack is a separate subsequent confirmed upgrade or ten fresh qualified closes.
   streak=bull(m.raw)?streak+1:0;
   if(bull(s)&&(up||streak>=10)){defensive=false;watch=null;event={kind:'confirmed_bull',signalDate:m.date,nextSession:dates[i],state:s};}
  }
  if(event)events.push(event);
  daily.push({signalDate:m.date,nextSession:dates[i],state:s,raw:m.raw,locked,defensive,watch:watch?.date??null,rolling:r,shadow:test,event:event?.kind??null});
  if(locked||defensive&&['extreme','unknown'].includes(s))return {...base,state:'bear',group:'E',horizon:1,cap:0,reason:locked?'熔斷':'真正極端或未知，仍現金'};
  if(defensive)return {...base,state:'bear',group:'PULLBACK',horizon,cap:.20,reason:'30日虧損趨緩，先恢復熊市保守策略'};
  return base;
 }
 return {at,events,daily};
}
module.exports={assess,create};