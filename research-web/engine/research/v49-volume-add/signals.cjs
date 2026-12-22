'use strict';
// All signal observations end at i-1 (close); no same-day close information.
const POLICY=Object.freeze({minGain:.05,addFraction:.25,lowVol:.70,highVol:1.50,minBreadth:.50,
  maxNameGross:.03,maxGross:.50,maxOpenGap:.03,ma:20,breakout:20,pattern:60,
  maxPullback:.08,minPullback:.01,consolidationRange:.04,abcRR:1.5});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function history(db,act,i,id,n){
 const first=i-n;if(first<0)return null;
 // For volume comparability, exclude any event in the observation window, even cash ex-date.
 // No need for future-adjusted shares/volume. This is deliberately conservative.
 const rows=[];
 for(let j=first;j<i;j++){
  if(act.byDate.get(db.dates[j])?.has(id))return null;
  const b=db.quotes[j]?.get(id);
  if(!b||!b.slice(1,6).every(x=>Number.isFinite(x)&&x>0))return null;
  if(rows.length&&Math.abs(b[4]/rows.at(-1).close-1)>.2)return null;
  rows.push({date:db.dates[j],close:b[4],high:b[2],low:b[3],volume:b[5]});
 }
 return rows;
}
function abc(rows){
 // A pivot is only known after two subsequent closes. Keep alternating confirmed pivots.
 const swings=[];
 for(let j=2;j<rows.length-2;j++){
  const v=rows[j].close,near=[rows[j-2],rows[j-1],rows[j+1],rows[j+2]].map(x=>x.close);
  const type=near.every(x=>v<x)?'L':near.every(x=>v>x)?'H':null;
  if(!type)continue;
  const p={type,value:v,date:rows[j].date,confirmed:rows[j+2].date};
  const old=swings.at(-1);
  if(old?.type===type){if(type==='L'?v<old.value:v>old.value)swings[swings.length-1]=p;}
  else swings.push(p);
 }
 // Latest confirmed L-H-L structure, may have a later confirmed H but never a lower close after C.
 for(let j=swings.length-1;j>=2;j--){
  const [a,b,c]=swings.slice(j-2,j+1);
  if(a.type!=='L'||b.type!=='H'||c.type!=='L')continue;
  if(!(c.value>a.value&&b.value>c.value))return null;
  if(rows.some(x=>x.date>c.date&&x.close<c.value))return null;
  return {a,b,c,target:b.value*c.value/a.value};
 }
 return null;
}
function signal(db,act,i,id,group,K=POLICY){
 // 25 completed consecutive sessions: 20-day trend and volume baselines exclude signal day.
 const rows=history(db,act,i,id,25);if(!rows)return null;
 const t=rows.at(-1),prev=rows.at(-2),ma=mean(rows.slice(-20).map(r=>r.close)),priorMa=mean(rows.slice(-21,-1).map(r=>r.close));
 if(t.close<=ma||ma<=priorMa)return null;
 const avg=mean(rows.slice(-21,-1).map(r=>r.volume)),volumeRatio=t.volume/avg;
 const before20=Math.max(...rows.slice(-21,-1).map(r=>r.close));
 const last3=rows.slice(-4,-1),baseVol=mean(rows.slice(-24,-4).map(r=>r.volume)),quiet=mean(last3.map(r=>r.volume))/baseVol;
 const high3=Math.max(...last3.map(r=>r.close)),low3=Math.min(...last3.map(r=>r.low));
 const recent=rows.slice(-6,-1),peak=Math.max(...recent.map(r=>r.close)),pullback=1-t.close/peak;
 const lowRecent=Math.min(...recent.slice(-3).map(r=>r.low));
 let support,pattern=null;
 if(group==='B'){
  if(!(t.close>before20&&volumeRatio>=K.highVol))return null;
  support=before20;
 }else if(group==='C'){
  // Quiet pullback and first up close, still below old high; avoid continued decline.
  if(!(pullback>=K.minPullback&&pullback<=K.maxPullback&&t.close>prev.close&&t.low>=lowRecent&&quiet<=K.lowVol&&volumeRatio<=1))return null;
  support=lowRecent;
 }else if(group==='D'||group==='E'){
  // Prior 3-session narrow quiet range, signal close clears prior closes without high-volume chasing.
  if(!(high3/Math.min(...last3.map(r=>r.close))-1<=K.consolidationRange&&quiet<=K.lowVol&&t.close>high3&&volumeRatio<=1))return null;
  support=high3;
  if(group==='E'){
   const longer=history(db,act,i,id,K.pattern);
   if(!longer)return null;
   pattern=abc(longer);
   if(!pattern||t.close<=pattern.c.value||(pattern.target-t.close)/(t.close-pattern.c.value)<K.abcRR)return null;
  }
 }else return null;
 return {sourceThrough:t.date,close:t.close,ma,priorMa,volumeRatio,quiet,priorHigh:before20,pullback,support,pattern};
}
module.exports={POLICY,history,abc,signal};
