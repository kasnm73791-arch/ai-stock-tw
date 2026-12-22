'use strict';
const P=Object.freeze({caps:[0,.3,.5,.7,1],confirm:2,universe:{上市:500,上櫃:300},pool:30,top:10,addGain:.05,addFraction:.25,maxChase:.03,addNameCap:.03});
const names=['極端空頭','弱勢空頭','震盪整理','溫和多頭','強勢多頭'];
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))};
function classify(z){
 if(!z.ready)return null;const {trend,breadth,adv5,vol20,vol60,drawdown60,turnRatio}=z;
 const stressed=vol20>Math.max(.012,1.3*vol60);
 if(trend===0&&breadth<.25&&adv5<=.4&&(stressed||drawdown60<=-.10))return 0;
 if(trend<=1&&breadth<.45||trend===0)return 1;
 if(trend===3&&breadth>=.55&&adv5>=.50&&turnRatio>=.9&&!stressed)return 4;
 if(trend>=2&&breadth>=.45&&!stressed)return 3;
 return 2;
}
function transition(previous,raw){
 let {state=2,pending=null,count=0}=previous||{};
 if(raw===null)return {state:2,pending:null,count:0}; // incomplete history is watchlist only; test checks none after warmup
 if(raw===state)return {state,pending:null,count:0};
 if(raw===0)return {state:0,pending:null,count:0}; // urgent risk reduction on observed extreme close
 count=raw===pending?count+1:1;pending=raw;
 if(count>=P.confirm)return {state:raw,pending:null,count:0};
 return {state,pending,count};
}
function scan(db,act){
 const h=new Map(),index={all:[],上市:[],上櫃:[]},ret=[],adv=[],turn=[],out=[];let prior;
 for(let i=0;i<db.dates.length;i++){
  const q=db.quotes[i],prev=db.quotes[i-1],events=act.byDate.get(db.dates[i]),rows={上市:[],上櫃:[]};
  let above=0,validBreadth=0;
  for(const [id,b] of q){
   const p=prev?.get(id),f=events?.get(id)?.factor||1,r=p?b[4]/(p[4]*f)-1:NaN;
   if(!Number.isFinite(r)||Math.abs(r)>.2){h.delete(id);continue}
   const market=id.split(':')[0];if(!rows[market])continue;
   rows[market].push({r,amt:b[4]*b[5]});
   let a=h.get(id);if(!a||a.last!==i-1)a={last:i,prices:[1]};else{a.last=i;a.prices.push(a.prices.at(-1)*(1+r));if(a.prices.length>20)a.prices.shift();}
   h.set(id,a);if(a.prices.length===20){validBreadth++;above+=+(a.prices.at(-1)>=mean(a.prices));}
  }
  const combined=[...rows.上市,...rows.上櫃],ok=Object.keys(rows).every(m=>rows[m].length>=P.universe[m])&&validBreadth>=800;
  if(!ok){for(const k of Object.keys(index))index[k]=[];ret.length=adv.length=turn.length=0;prior=transition(prior,null);out.push({date:db.dates[i],ready:false,raw:null,state:prior.state,cap:0,coverage:combined.length});continue;}
  for(const k of Object.keys(index)){
   const row=k==='all'?combined:rows[k],r=mean(row.map(x=>x.r)),a=index[k];a.push((a.at(-1)||100)*(1+r));if(a.length>121)a.shift();
  }
  ret.push(mean(combined.map(x=>x.r)));adv.push(mean(combined.map(x=>+(x.r>0))));turn.push(mean(combined.map(x=>x.amt)));
  if(ret.length>60)ret.shift();if(adv.length>5)adv.shift();if(turn.length>20)turn.shift();
  const a=index.all,ready=a.length>=120&&ret.length===60&&turn.length===20&&adv.length===5,price=a.at(-1);
  const relative=index.上市.length>=21?(index.上櫃.at(-1)/index.上櫃.at(-21)-index.上市.at(-1)/index.上市.at(-21)):0;
  const z={date:db.dates[i],ready,coverage:combined.length,breadthCoverage:validBreadth,breadth:above/validBreadth,adv5:mean(adv),vol20:sd(ret.slice(-20)),vol60:sd(ret),turnRatio:mean(turn.slice(-5))/mean(turn),drawdown60:price/Math.max(...a.slice(-60))-1,relative,proxy:price,
   trend:[20,60,120].filter(n=>a.length>=n&&price>=mean(a.slice(-n))).length};
  const raw=classify(z);prior=transition(prior,raw);out.push({...z,raw,state:prior.state,cap:ready?P.caps[prior.state]:0});
 }
 return out;
}
function select(pool,z,feature,i){
 // Soft bonus, never a Boolean eligibility gate. Preserve at least 10 whenever the original liquidity/trend universe has 10.
 if(!z.ready)return pool.slice(0,P.top).map((x,j)=>({...x,originalRank:j+1,preferred:false,score:1-j/Math.max(pool.length-1,1)}));
 const n=pool.length,vols=[...pool].sort((a,b)=>a.vol-b.vol||a.id.localeCompare(b.id)),low=new Map(vols.map((x,j)=>[x.id,1-j/Math.max(1,n-1)]));
 return pool.map((x,j)=>{
 const f=feature(i,x.id),state=z.state;let bonus=0,preferred=false;
 if(state===4){preferred=!!f.B;bonus=.25*+preferred}
 else if(state===3){preferred=!!f.D;bonus=.25*+preferred}
 else if(state===2){preferred=!!(f.C||f.D);bonus=.30*+!!f.C+.15*+!!f.D}
 else {preferred=!!f.D;bonus=.15*+preferred+.30*low.get(x.id)}
 if(state>=2)bonus+=.08*Math.max(-1,Math.min(1,(x.id.startsWith('上櫃:')?z.relative:-z.relative)/.05));
 return {...x,originalRank:j+1,preferred,score:1-j/Math.max(n-1,1)+bonus};
 }).sort((a,b)=>b.score-a.score||a.originalRank-b.originalRank).slice(0,P.top);
}
module.exports={P,names,classify,transition,scan,select};
