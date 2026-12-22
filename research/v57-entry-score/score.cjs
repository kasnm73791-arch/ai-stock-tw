'use strict';
// Independent daily-resolution entry scoring; no V5.5 candidate ranking, no mandatory six-signal resonance.
const P=Object.freeze({weights:{trend:25,relative:20,pullback:15,momentum:15,confirmation:10,rewardRisk:15},priceMin:10,turnMin:3e7,history:66,thresholds:[0,50,60,70,80],horizons:[15,60],atrBuffer:.25});
const clamp=x=>Math.min(1,Math.max(0,x)),mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function score(a,marketReturn){
 const n=a.length;if(n<P.history||!Number.isFinite(marketReturn))return null;
 const b=a[n-1],c=b[4],prev=a[n-2][4];
 const ma20=mean(a.slice(-20).map(x=>x[4])),ma60=mean(a.slice(-60).map(x=>x[4])),oldMA20=mean(a.slice(-25,-5).map(x=>x[4]));
 const turn=mean(a.slice(-20).map(x=>x[6]));if(c<P.priceMin||turn<P.turnMin)return null;
 let tr=0,sum=0,sq=0;
 for(let k=n-20;k<n;k++){const x=a[k],p=a[k-1][4];const r=x[4]/p-1;sum+=r;sq+=r*r;if(k>=n-14)tr+=Math.max(x[2]-x[3],Math.abs(x[2]-p),Math.abs(x[3]-p));}
 const atr=tr/14,vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
 const relative=c/a[n-21][4]-1-marketReturn;
 const trend=10*clamp((c/ma20-.98)/.04)+8*clamp((ma20/ma60-.98)/.04)+7*clamp((ma20/oldMA20-.995)/.01);
 const rs=20*clamp((relative+.10)/.20);
 const peak=Math.max(...a.slice(-13,-3).map(x=>x[2])),low=Math.min(...a.slice(-4,-1).map(x=>x[3])),depth=1-low/peak;
 const quiet=mean(a.slice(-4,-1).map(x=>x[6]))/mean(a.slice(-14,-4).map(x=>x[6]));
 const pullback=5*clamp(1-Math.abs(depth-.04)/.04)+5*clamp((1.20-quiet)/.50)+5*clamp((c/ma20-.96)/.06);
 const high5=Math.max(...a.slice(-6,-1).map(x=>x[2])),ratio=b[6]/mean(a.slice(-11,-1).map(x=>x[6]));
 const momentum=5*clamp((c/prev-.99)/.03)+5*clamp((c/high5-.98)/.04)+5*clamp((ratio-.8)/1.0);
 const first=a.slice(-8,-4),second=a.slice(-4,-1),firstLow=Math.min(...first.map(x=>x[3])),secondLow=Math.min(...second.map(x=>x[3]));
 // Approximate two observed lows and a rebound with daily bars only; not a verified intraday double-bottom.
 const confirm=4*clamp((secondLow/firstLow-.98)/.04)+3*clamp((1.2-mean(second.map(x=>x[6]))/mean(first.map(x=>x[6])))/.5)+3*clamp((c/a[n-2][2]-.99)/.03);
 const target=Math.max(...a.slice(-21,-1).map(x=>x[2])),support=Math.min(...a.slice(-5).map(x=>x[3]))-P.atrBuffer*atr,risk=c-support;
 const rr=target>c&&risk>0?(target-c)/risk:null;
 // No known overhead resistance => unknown RR, zero RR points (never extrapolate future highs).
 const rewardRisk=rr===null?0:15*clamp(rr/3);
 const parts={trend,relative:rs,pullback,momentum,confirmation:confirm,rewardRisk};
 const total=Object.values(parts).reduce((s,x)=>s+x,0);
 return {p:c,atr,vol,turn,weight:Math.min(.05,.0015/Math.max(.001,vol)),parts,score:total,rr,mom:c/a[n-61][4]-1};
}
function scan(db,act,states){
 const hist=new Map(),rank=[],distributions=[];
 for(let i=0;i<db.dates.length;i++){
  const ev=act.byDate.get(db.dates[i]);for(const [id,e] of ev||[]){const a=hist.get(id);if(a)for(const b of a)for(let k=1;k<=4;k++)b[k]*=e.factor;}
  const z=states[i],prior=states[i-20],marketReturn=z?.ready&&prior?.ready?z.proxy/prior.proxy-1:null,rows=[];
  for(const [id,b] of db.quotes[i]){
   let a=hist.get(id);
   if(!a||a.at(-1)[0]!==i-1||Math.abs(b[4]/a.at(-1)[4]-1)>.2){a=[];hist.set(id,a);}
   a.push([...b,b[4]*b[5]]);if(a.length>P.history)a.shift();
   const x=score(a,marketReturn);if(x)rows.push({...x,id});
  }
  const scoreRank=[...rows].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,10);
  const mRank=[...rows].sort((a,b)=>b.mom-a.mom||a.id.localeCompare(b.id)).slice(0,10);
  const s={breadth:Number.isFinite(z.breadth)?z.breadth:0,scale:z.breadth<.35?0:z.breadth<.5?.5:1};
  rank.push({date:db.dates[i],s,scoreRank,mRank});
  distributions.push({date:db.dates[i],universe:rows.length,qualified:Object.fromEntries(P.thresholds.map(t=>[t,rows.filter(x=>x.score>=t).length])),top10:Object.fromEntries(P.thresholds.map(t=>[t,scoreRank.filter(x=>x.score>=t).length]))});
 }
 return {rank,distributions};
}
function signals(rank,group){const threshold=group==='M'?null:Number(group.slice(1));return rank.map(r=>({...r.s,picks:(group==='M'?r.mRank:r.scoreRank).map((x,j)=>({...x,originalRank:j+1,entryAllowed:threshold===null||x.score>=threshold}))}));}
module.exports={P,score,scan,signals};
