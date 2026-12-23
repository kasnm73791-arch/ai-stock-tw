'use strict';
// Each indicator serves one purpose. No weighted entry score or all-indicator AND condition.
const P=Object.freeze({history:66,priceMin:10,turnMin:3e7,fast:20,slow:60,rsi:14,volumeLookback:20,breakoutRatio:1.2,proxyPremium:.02,horizons:[15,60],groups:['A','B','C','D','E','M']});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const EMA=(old,x,n)=>old+(x-old)*2/(n+1);
const calcRSI=(g,l)=>l===0?(g===0?50:100):100-100/(1+g/l);
function fresh(){return {bars:[],count:0,fast:null,slow:null,g:0,l:0,lastRSI:null}}
function rebase(h,e){
 for(const b of h.bars){for(let k=1;k<=4;k++)b[k]*=e.factor;if(e.kind==='par'||e.kind==='reduction')b[5]*=e.ratio;}
 if(h.fast!==null)h.fast*=e.factor;if(h.slow!==null)h.slow*=e.factor;
 h.g*=e.factor;h.l*=e.factor;
}
function update(h,b){
 const a=h.bars,prev=a.at(-1),p=b[4],priorRSI=h.lastRSI;
 if(prev){const d=p-prev[4],g=Math.max(0,d),l=Math.max(0,-d),n=h.count;
  if(n<=P.rsi){h.g+=g/P.rsi;h.l+=l/P.rsi}else{h.g=(h.g*(P.rsi-1)+g)/P.rsi;h.l=(h.l*(P.rsi-1)+l)/P.rsi;}
 }
 const price=p;h.count++;
 a.push([...b,p*b[5]]);if(a.length>P.history)a.shift();
 if(h.count===P.fast)h.fast=mean(a.slice(-P.fast).map(x=>x[4]));else if(h.count>P.fast)h.fast=EMA(h.fast,price,P.fast);
 if(h.count===P.slow)h.slow=mean(a.slice(-P.slow).map(x=>x[4]));else if(h.count>P.slow)h.slow=EMA(h.slow,price,P.slow);
 if(h.count>P.rsi)h.lastRSI=calcRSI(h.g,h.l);
 if(a.length<P.history||price<P.priceMin)return null;
 const turn=mean(a.slice(-20).map(x=>x[6]));if(turn<P.turnMin)return null;
 const n=a.length;let tr=0,sum=0,sq=0;
 for(let k=n-20;k<n;k++){const x=a[k],pc=a[k-1][4],r=x[4]/pc-1;sum+=r;sq+=r*r;if(k>=n-14)tr+=Math.max(x[2]-x[3],Math.abs(x[2]-pc),Math.abs(x[3]-pc));}
 const atr=tr/14,vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2)),rsi=h.lastRSI;
 const prior20=a.slice(-21,-1),volumeRatio=b[5]/mean(prior20.map(x=>x[5])),breakout=price>Math.max(...prior20.map(x=>x[2]));
 const trend=price>h.fast&&h.fast>h.slow,emaStrength=h.fast/h.slow-1;
 const rsiPreferred=rsi>=50&&rsi<=75&&rsi>=priorRSI;
 const weakBreakout=breakout&&volumeRatio<P.breakoutRatio;
 const typical=(b[2]+b[3]+b[4])/3; // HLC3, explicitly NOT VWAP.
 return {p:price,atr,vol,turn,weight:Math.min(.05,.0015/Math.max(.001,vol)),ema20:h.fast,ema60:h.slow,emaStrength,trend,rsi,rsiPreferred,volumeRatio,breakout,weakBreakout,typical,mom:price/a[n-61][4]-1};
}
const cmpEMA=(a,b)=>b.emaStrength-a.emaStrength||a.id.localeCompare(b.id);
const cmpRSI=(a,b)=>Number(b.rsiPreferred)-Number(a.rsiPreferred)||cmpEMA(a,b);
function select(rows,group){
 let r;
 if(group==='M')r=[...rows].sort((a,b)=>b.mom-a.mom||a.id.localeCompare(b.id));
 else if(group==='A')r=rows.filter(x=>x.trend).sort(cmpEMA);
 else if(group==='B')r=rows.filter(x=>x.trend).sort(cmpRSI);
 else if(['C','D','E'].includes(group))r=rows.filter(x=>x.trend&&!x.weakBreakout).sort(cmpRSI);
 else throw Error('Unknown group');
 return r.slice(0,10).map((x,i)=>({...x,originalRank:i+1,entryAllowed:true,...(['D','E'].includes(group)?{maxBuyPrice:x.typical*(1+P.proxyPremium)}:{})}));
}
function scan(db,act,states){
 const history=new Map(),signals=Object.fromEntries(P.groups.map(g=>[g,[]])),counts=[];
 for(let i=0;i<db.dates.length;i++){
  const ev=act.byDate.get(db.dates[i]);for(const [id,e] of ev||[]){const h=history.get(id);if(h)rebase(h,e);}
  const rows=[];
  for(const [id,b] of db.quotes[i]){
   let h=history.get(id);
   if(!h||h.bars.at(-1)?.[0]!==i-1||Math.abs(b[4]/h.bars.at(-1)[4]-1)>.2){h=fresh();history.set(id,h);}
   const x=update(h,b);if(x)rows.push({...x,id});
  }
  const z=states[i],breadth=Number.isFinite(z.breadth)?z.breadth:0,scale=breadth<.35?0:breadth<.5?.5:1;
  for(const g of P.groups)signals[g].push({breadth,scale,picks:select(rows,g)});
  counts.push({date:db.dates[i],universe:rows.length,trend:rows.filter(x=>x.trend).length,rsiPreferred:rows.filter(x=>x.trend&&x.rsiPreferred).length,weakBreakouts:rows.filter(x=>x.trend&&x.weakBreakout).length});
 }
 return {signals,counts};
}
module.exports={P,fresh,rebase,update,calcRSI,select,scan};
