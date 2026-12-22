'use strict';
const P=Object.freeze({wait:10,breakoutLookback:20,confirmDays:3,breakoutPct:.03,breakoutAmount:1.5,pullbackMin:.01,pullbackMax:.08,quietAmount:.8,weeklyFast:5,weeklySlow:20,weeklyHistory:155,maxChase:.03,dailyMaxDeviation:.12,starter:.75,addGain:.05});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const week=d=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));return x.toISOString().slice(0,10)};
function features(db,act,i,id){
 const a=[];let f=1,last=null;
 for(let j=i;j>=Math.max(0,i-P.weeklyHistory+1);j--){
  const b=db.quotes[j].get(id);if(!b||!b.slice(1,5).every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(b[5])||b[5]<0)break;
  const close=b[4]*f;if(last!==null&&Math.abs(last/close-1)>.2)break;
  a.push({date:db.dates[j],close,high:b[2]*f,low:b[3]*f,amt:b[4]*b[5]});
  last=close;f*=act.byDate.get(db.dates[j])?.get(id)?.factor||1;
 }
 a.reverse();const now=a.at(-1),none={B:false,C:false,D:false,p:now?.close??null,support:{B:null,C:null,D:null},weeklyReady:false};
 if(a.length<24)return none;
 const recent=a.slice(-3),pre=a.slice(-23,-3),level=Math.max(...pre.map(x=>x.high));
 const B=recent.every(x=>x.close>=level)&&now.close>=level*(1+P.breakoutPct)&&recent[0].amt>=P.breakoutAmount*mean(pre.map(x=>x.amt))&&mean(pre.map(x=>x.amt))>0;
 const ma=mean(a.slice(-20).map(x=>x.close)),prevMA=mean(a.slice(-21,-1).map(x=>x.close));
 const peak=Math.max(...a.slice(-8,-3).map(x=>x.high)),low=Math.min(...recent.map(x=>x.low)),depth=1-low/peak;
 const C=depth>=P.pullbackMin&&depth<=P.pullbackMax&&mean(recent.map(x=>x.amt))<=P.quietAmount*mean(pre.map(x=>x.amt))&&ma>=prevMA&&now.close>=ma&&now.close>a.at(-2).close;
 // Exclude current calendar week, even on a Friday. Only completed weeks used.
 const weeks=new Map(),current=week(now.date);
 for(const b of a){const w=week(b.date);if(w===current)continue;const old=weeks.get(w);weeks.set(w,{close:b.close,low:Math.min(old?.low??Infinity,b.low)});}
 const w=[...weeks.values()],weeklyReady=w.length>=21;
 let D=false;
 if(weeklyReady){
  const wma=(n,offset=0)=>mean(w.slice(w.length-offset-n,w.length-offset).map(x=>x.close));
  const bullish=wma(5)>wma(20)&&wma(5)>wma(5,1)&&wma(20)>=wma(20,1);
  D=bullish&&now.close>=ma&&now.close<=ma*(1+P.dailyMaxDeviation)&&now.close>a.at(-2).close;
 }
 return {B,C,D,p:now.close,support:{B:level,C:low,D:ma},weeklyReady};
}
function choose(group,z){
 if(group==='A')return 'A';
 if(group==='E'||group==='E_noadd')return ['B','C','D'].find(k=>z[k])||null;
 return z[group]?group:null;
}
function cached(db,act){const m=new Map();return (i,id)=>{const k=i+'|'+id;if(!m.has(k))m.set(k,features(db,act,i,id));return m.get(k)}}
module.exports={P,features,choose,cached,week};
