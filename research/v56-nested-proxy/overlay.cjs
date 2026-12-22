'use strict';
// V5.6 daily-resolution proxy, NOT 60min/5min backtest. Freeze thresholds before first run.
const P=Object.freeze({history:55,depthMin:.01,depthMax:.10,quiet:.85,impulse:1.2,minRR:3,atrBuffer:.25});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function evaluate(db,act,i,id){
 const a=[];let f=1,last=null;
 for(let j=i;j>=Math.max(0,i-P.history+1);j--){
  const b=db.quotes[j]?.get(id);if(!b||!b.slice(1,5).every(v=>Number.isFinite(v)&&v>0)||!(b[5]>0))break;
  const z={o:b[1]*f,h:b[2]*f,l:b[3]*f,c:b[4]*f,v:b[4]*b[5]};
  if(last!==null&&Math.abs(last/z.c-1)>.2)break;
  a.push(z);last=z.c;f*=act.byDate.get(db.dates[j])?.get(id)?.factor||1;
 }
 a.reverse();
 const fail={pass:false,stop:null,target:null,swingStop:null};
 if(a.length<45)return fail;
 const n=a.length,now=a[n-1],prev=a[n-2];
 const atr=mean(a.slice(-14).map((b,k)=>{const p=a[n-15+k].c;return Math.max(b.h-b.l,Math.abs(b.h-p),Math.abs(b.l-p));}));
 // Trailing stop changes only after a fully observed two-neighbor pivot; never lowers prior stop.
 let swingStop=null;
 const p=a[n-3];if(p.l<a[n-4].l&&p.l<a[n-5].l&&p.l<a[n-2].l&&p.l<a[n-1].l)swingStop=p.l-P.atrBuffer*atr;
 const pre=a.slice(-45,-25),recent=a.slice(-25,-5);
 const trend=Math.max(...recent.map(b=>b.h))>Math.max(...pre.map(b=>b.h))&&Math.min(...recent.map(b=>b.l))>Math.min(...pre.map(b=>b.l))&&now.c>=mean(a.slice(-20).map(b=>b.c));
 if(!trend)return {...fail,swingStop};
 // Previous peak defines target (not a future high). Earlier peak precedes impulse and retest.
 for(let j=n-3;j>=n-6;j--){
  const impulse=a[j],before=a.slice(j-10,j),target=Math.max(...a.slice(j-12,j-4).map(b=>b.h));
  const pull=a.slice(j-4,j),low=Math.min(...pull.map(b=>b.l)),depth=1-low/target;
  if(depth<P.depthMin||depth>P.depthMax||mean(pull.map(b=>b.v))>P.quiet*mean(a.slice(j-14,j-4).map(b=>b.v)))continue;
  if(!(impulse.c>impulse.o&&impulse.c>a[j-1].h&&impulse.v>=P.impulse*mean(before.map(b=>b.v))))continue;
  const ret=a.slice(j+1,n-1);if(!ret.length||!ret.some((b,k)=>b.c<(k?ret[k-1]:impulse).c))continue;
  const retLow=Math.min(...ret.map(b=>b.l));
  if(retLow<=Math.min(low,impulse.l)||mean(ret.map(b=>b.v))>P.quiet*impulse.v)continue;
  if(now.c<=prev.h||now.c<=now.o||now.l<retLow)continue;
  const stop=retLow-P.atrBuffer*atr,risk=now.c-stop;
  if(!(risk>0&&target>now.c&&(target-now.c)/risk>=P.minRR))continue;
  return {pass:true,stop,target,swingStop,rr:(target-now.c)/risk};
 }
 return {...fail,swingStop};
}
function cached(db,act){const m=new Map();return (i,id)=>{const k=i+'|'+id;if(!m.has(k))m.set(k,evaluate(db,act,i,id));return m.get(k);};}
module.exports={P,evaluate,cached};
