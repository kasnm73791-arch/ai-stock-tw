'use strict';
const {atrAt}=require('../v44-regime-review/engine.cjs');
const G=require('../v52-regime/regime.cjs');
const P=Object.freeze({minPrice:10,minTurn:3e7,relativeMin:.02,maxVol:.035,quiet:.8,panic:1.8,divergence:3,bearCap:.3,neutralCap:.5,extremeCap:0,vixLevel:35,vixLagDays:2});
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function rsi(a,j){if(j<14)return null;let up=0,down=0;for(let k=j-13;k<=j;k++){const d=a[k][4]-a[k-1][4];up+=Math.max(d,0);down+=Math.max(-d,0)}return up+down===0?50:100*up/(up+down)}
function divergence(a){
 const j=a.length-1;
 if(j<45)return {signal:false,div:false,quiet:false,panic:false};
 // Both lows have already occurred and the newer low is at least two sessions old.
 let recent=j-2,prior=j-11;
 for(let k=j-10;k<=j-2;k++)if(a[k][3]<a[recent][3])recent=k;
 for(let k=j-30;k<=j-11;k++)if(a[k][3]<a[prior][3])prior=k;
 const r0=rsi(a,prior),r1=rsi(a,recent),b=a[recent];
 const div=b[3]<a[prior][3]*.995&&r0<=40&&r1>=r0+P.divergence&&r1<=50;
 const pre=mean(a.slice(j-22,j-2).map(b=>b[6])),quiet=pre>0&&mean(a.slice(j-2).map(b=>b[6]))<=pre*P.quiet;
 const panic=pre>0&&b[6]>=pre*P.panic&&b[2]>b[3]&&(Math.min(b[1],b[4])-b[3])/(b[2]-b[3])>=.45;
 const reclaim=a[j][4]>Math.max(a[j-1][2],a[j-2][2])&&a[j][4]>b[3]*1.02;
 return {signal:div&&reclaim&&(quiet||panic),div,quiet,panic,reclaim,rsi:rsi(a,j),low:b[3],priorLow:a[prior][3]};
}
function scan(db,act,states){
 const hist=new Map(),out=[];
 for(let i=0;i<db.dates.length;i++){
  for(const [id,e] of act.byDate.get(db.dates[i])||[]){const a=hist.get(id);if(a)for(const b of a)for(let k=1;k<=4;k++)b[k]*=e.factor;}
  const z=states[i],bear=z.ready&&z.state<=2,rows=[];
  const marketReturn=i>=20&&states[i-20].ready?z.proxy/states[i-20].proxy-1:0;
  for(const [id,b] of db.quotes[i]){
   let a=hist.get(id);if(!a||a.at(-1)[0]!==i-1||Math.abs(b[4]/a.at(-1)[4]-1)>.2){a=[];hist.set(id,a)}
   a.push([...b,b[4]*b[5]]);if(a.length>201)a.shift();
   if(!bear||a.length<121||b[4]<P.minPrice)continue;
   const recent=a.slice(-20),turn=mean(recent.map(x=>x[6]));if(turn<P.minTurn)continue;
   const close=b[4],ma20=mean(recent.map(x=>x[4])),ma60=mean(a.slice(-60).map(x=>x[4])),rel=close/a.at(-21)[4]-1-marketReturn;
   let sum=0,sq=0;for(let k=a.length-20;k<a.length;k++){const r=a[k][4]/a[k-1][4]-1;sum+=r;sq+=r*r}
   const vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
   const pressure=a.length>=201&&mean(a.slice(-200).map(x=>x[4]))<mean(a.slice(-201,-1).map(x=>x[4]))&&close<mean(a.slice(-200).map(x=>x[4]));
   const B=rel>=P.relativeMin&&close>=ma20&&vol<=P.maxVol&&close>=ma60*.95;
   const c=divergence(a),C=c.signal,atr=atrAt(db,act,i,id);if(!Number.isFinite(atr))continue;
   const base=clamp(rel/.2,-1,1)-clamp(vol/.05,0,1)*.5+(close>=ma60?.2:0)-(pressure?.15:0);
   const cScore=(c.div?.5:0)+(c.quiet||c.panic?.2:0)+(c.reclaim?.2:0)+base*.3;
   rows.push({id,p:close,vol,turn,atr,weight:Math.min(.05,.0015/Math.max(vol,.001)),mom:close/a.at(-121)[4]-1,B,C,base,cScore,pressure,rel,flags:c});
  }
  out.push(rows);
 }
 return out;
}
function fundamentalBook(docs){
 const sorted=[...docs].sort((a,b)=>a.period.localeCompare(b.period));
 const days=(a,b)=>(Date.parse(a)-Date.parse(b))/864e5;
 return (date,id)=>{
  const market=id.split(':')[0],find=(kind,max)=>sorted.findLast(d=>d.kind===kind&&d.market===market&&d.available<date&&days(date,d.period)<=max);
  const rev=find('revenue',85),inc=find('income',205),r=rev?.rows[id],e=inc?.rows[id],known=Number.isFinite(r)&&Number.isFinite(e);
  return {known,pass:known&&r>=0&&e>0,rev:r??null,eps:e??null,revAvailable:rev?.available??null,incomeAvailable:inc?.available??null};
 };
}
function vixBook(raw){
 const values=Object.entries(raw.series.VIXCLS).filter(([d,v])=>Number.isFinite(v)).sort((a,b)=>a[0].localeCompare(b[0]));
 return date=>{const cutoff=new Date(Date.parse(date)-P.vixLagDays*864e5).toISOString().slice(0,10),idx=values.findLastIndex(x=>x[0]<=cutoff);
  if(idx<5||(Date.parse(cutoff)-Date.parse(values[idx][0]))/864e5>7)return {known:false};
  const [d,value]=values[idx],change=value-values[idx-5][1];return {known:true,date:d,value,change,stress:value>=P.vixLevel&&change>=0,recover:value>=P.vixLevel&&change<0};
 };
}
function select(group,original,rows,state,date,fund,vix){
 if(group==='A'||!state.ready||state.state>=3||(['B','C'].includes(group)&&state.state===2))return {...original,picks:original.picks.map(x=>({...x,entryAllowed:state.ready&&state.cap>0}))};
 const mode=group==='C'?'C':group==='B'?'B':'D',v=group==='E'?vix(date):null;
 const pool=rows.map(x=>{
  const signal=mode==='B'?x.B:mode==='C'?x.C:x.B||x.C;
  const f=group==='E'?fund(date,x.id):null,entryAllowed=signal&&(!f||f.pass)&&(!v||v.known)&&state.state!==0;
  const score=mode==='B'?x.base:mode==='C'?x.cScore:Math.max(x.base,x.cScore);
  return {...x,score,preferred:signal,entryAllowed,fundamental:f};
 }).sort((a,b)=>+b.entryAllowed-+a.entryAllowed||+b.preferred-+a.preferred||b.score-a.score||a.id.localeCompare(b.id));
 // Observational fillers never become purchases.
 let picks=pool.slice(0,10),ids=new Set(picks.map(x=>x.id));
 for(const x of original.picks)if(picks.length<10&&!ids.has(x.id)){picks.push({...x,entryAllowed:false,preferred:false,fallback:true});ids.add(x.id)}
 return {...original,picks,vix:v};
}
module.exports={P,rsi,divergence,scan,select,fundamentalBook,vixBook};
