'use strict';
// Prespecified ablation. Daily 8-field quote schema has no actual matched turnover.
// HLC3-volume proxy is NOT intraday VWAP, nor actual daily traded-value/volume.
const P=Object.freeze({emaWarmup:60,emaFast:5,emaSlow:20,proxyDays:5,weakScale:.7,atrBull:2.5,atrNeutral:2,atrBear:1.5,stopMin:.03,stopMax:.12,trailMin:.04,trailMax:.10});
function metrics(db,act,i,id){
 let factors=1,prior=null,a=[],amount=0,vol=0,proxyOK=true;
 for(let j=i;j>=i-P.emaWarmup+1;j--){
  const b=db.quotes[j]?.get(id);
  if(!b)break;
  const f=act.byDate.get(db.dates[j])?.get(id)?.factor||1;
  const p=b[4]*factors;
  if(prior!==null&&Math.abs(prior/p-1)>.2)break;
  if(i-j<P.proxyDays){if(i-j<P.proxyDays-1&&f!==1)proxyOK=false;amount+=(b[2]+b[3]+b[4])/3*factors*b[5];vol+=b[5];}
  a.push(p);prior=p;factors*=f;
 }
 const vwapProxy=proxyOK&&a.length>=P.proxyDays&&vol>0?amount/vol:null;
 if(a.length!==P.emaWarmup)return {ema5:null,ema20:null,prev5:null,prev20:null,vwapProxy};
 a.reverse();let ema5=a[0],ema20=a[0],prev5=null,prev20=null;
 for(const x of a.slice(1)){prev5=ema5;prev20=ema20;ema5+=2/(P.emaFast+1)*(x-ema5);ema20+=2/(P.emaSlow+1)*(x-ema20);}
 return {ema5,ema20,prev5,prev20,vwapProxy};
}
function confirmation(x,z,state){
 const p=x.p,bull=state>=3;
 return {ema:z.ema20===null?null:bull?p>=z.ema20&&z.ema20>=z.prev20:p>=z.ema20||(p>=z.ema5&&z.ema5>=z.prev5),proxy:z.vwapProxy===null?null:p>=z.vwapProxy};
}
function scale(z,variant){return (['EMA','COMBINED'].includes(variant)&&z.ema===false?P.weakScale:1)*(['PROXY','COMBINED'].includes(variant)&&z.proxy===false?P.weakScale:1);}
const mult=s=>s>=3?P.atrBull:s===2?P.atrNeutral:P.atrBear;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const stop=(p,a,s)=>p-clamp(mult(s)*a,P.stopMin*p,P.stopMax*p);
const trail=(p,a,s)=>p-clamp(mult(s)*a,P.trailMin*p,P.trailMax*p);
module.exports={P,metrics,confirmation,scale,stop,trail};
