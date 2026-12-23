'use strict';
const LEVELS=['extreme','weak','range','mild','strong'];
const bull=s=>s==='mild'||s==='strong';
function monthBefore(date,n=2){
 const t=new Date(date+'T00:00:00Z'),day=t.getUTCDate();t.setUTCDate(1);t.setUTCMonth(t.getUTCMonth()-n);const last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();t.setUTCDate(Math.min(day,last));return t.toISOString().slice(0,10);
}
// Equity at the last completed session on or before the exact two-calendar-month cutoff.
function rolling(dates,curve,lo,i,eq){
 const date=dates[i-1],cutoff=monthBefore(date),initialDate=dates[lo-1];if(initialDate>cutoff)return {cutoff,known:false};
 let ref={date:initialDate,eq:1e6};for(let j=curve.length-1;j>=0;j--){if(curve[j].date<=cutoff){ref=curve[j];break;}}
 return {cutoff,known:true,refDate:ref.date,refEq:ref.eq,eq,pnl:eq-ref.eq,ret:eq/ref.eq-1};
}
function create(mode,market,dates,lo){
 if(!['persistent','event'].includes(mode))throw Error('fuse mode');
 let locked=false,watch=null,bullStreak=0,events=[],daily=[];
 function at(i,eq,curve,base){
  const m=market[i-1],prev=market[i-2],s=m.state,prior=prev?.state,old=LEVELS.indexOf(prior),now=LEVELS.indexOf(s),down=old>=0&&now>=0&&now<old,up=old>=0&&now>old;
  const r=rolling(dates,curve,lo,i,eq);
  if(down)watch={date:m.date,from:prior,to:s};
  // A past downgrade stops qualifying after a newly confirmed bull upgrade.
  if(!locked&&up&&bull(s))watch=null;
  let event=null;
  if(locked){
   bullStreak=bull(m.raw)?bullStreak+1:0;
   if(bull(s)&&bullStreak>=10){locked=false;watch=null;bullStreak=0;event={kind:'recover',signalDate:m.date,nextSession:dates[i],state:s,rolling:r};}
  }else if((mode==='event'?down:!!watch)&&r.known&&r.pnl<0){
   locked=true;bullStreak=0;event={kind:'trigger',signalDate:m.date,nextSession:dates[i],from:watch?.from??prior,to:s,downgradeDate:watch?.date??m.date,rolling:r};
  }
  if(event)events.push(event);
  daily.push({signalDate:m.date,nextSession:dates[i],state:s,raw:m.raw,down,watch:watch?.date??null,locked,bullStreak,rolling:r,event:event?.kind??null});
  return locked?{...base,state:'bear',group:'E',horizon:1,cap:0,reason:'兩個月累計淨虧＋市場降級，熔斷'}:base;
 }
 return {at,events,daily};
}
module.exports={monthBefore,rolling,create};
