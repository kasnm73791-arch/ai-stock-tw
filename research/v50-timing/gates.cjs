'use strict';
// Every feature uses only session i and earlier. No fixed modern sector membership in causal groups.
const P=Object.freeze({marketLong:60,marketShort:20,peerFormation:40,peerEvaluation:20,minPeerCorr:.25,maxPeers:15,minPeers:5,peerBreadth:.55,maxBias:.12,shrink:.8,breakoutTurnover:1.2});
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const median=a=>{if(!a.length)return null;const b=a.slice().sort((x,y)=>x-y),k=b.length>>1;return b.length%2?b[k]:(b[k-1]+b[k])/2};
const market=id=>id.split(':')[0];
function marketFactor(index){
 if(index.length<60)return 0;
 const p=index.at(-1),m20=mean(index.slice(-20)),m60=mean(index.slice(-60));
 return p>=m20&&m20>=m60?1:p>=m20||p>=m60?.5:0;
}
function sentimentFactor(adv,breadth){return adv>=.5&&breadth>=.5?1:adv>=.4?.5:0;}
function unit(a){const m=mean(a),z=a.map(x=>x-m),norm=Math.sqrt(z.reduce((v,x)=>v+x*x,0));return norm>1e-10?z.map(x=>x/norm):null}
function corr(a,b){let p=0;for(let i=0;i<a.length;i++)p+=a[i]*b[i];return p}
function peerSummary(rows,benchmark){
 const r=median(rows.map(x=>x.ret20)), breadth=rows.length?mean(rows.map(x=>+x.above)):null;
 return {n:rows.length,ret20:r,breadth,strong:rows.length>=P.minPeers&&r>0&&r>=benchmark&&breadth>=P.peerBreadth};
}
function timing(x){
 const {ret1,bias,shrink,breakout,closeAbove}=x;
 return closeAbove&&bias<=P.maxBias&&ret1>0&&(shrink||breakout);
}
function scan(db,act,ranking,profiles=null){
 const histories=new Map(),markets={上市:{index:[100],adv:[]},上櫃:{index:[100],adv:[]}};
 const result=[];
 for(let i=0;i<db.dates.length;i++){
  const q=db.quotes[i],prev=db.quotes[i-1],events=act.byDate.get(db.dates[i]),current={上市:[],上櫃:[]};
  for(const [id,b] of q){
   const o=prev?.get(id),f=events?.get(id)?.factor||1,r=o?Math.log(b[4]/(o[4]*f)):null;
   if(r===null||!Number.isFinite(r)||Math.abs(Math.expm1(r))>.2){histories.delete(id);continue}
   const m=market(id);current[m].push({id,r,turn:b[4]*b[5]});
  }
  const state={},features={上市:[],上櫃:[]},byId=new Map(),industry=new Map();
  for(const m of Object.keys(markets)){
   const h=markets[m],rows=current[m],valid=rows.length>=(m==='上市'?500:300);
   const marketReturn=valid?mean(rows.map(x=>Math.expm1(x.r))):null;
   if(!valid){h.index=[100];h.adv=[];}
   else {h.index.push(h.index.at(-1)*(1+marketReturn));h.adv.push(mean(rows.map(x=>+(x.r>0))));if(h.index.length>60)h.index.shift();if(h.adv.length>5)h.adv.shift();}
   const residual=valid?Math.log1p(marketReturn):0;
   for(const row of rows){
    let a=histories.get(row.id);if(!a||a.at(-1).i!==i-1)a=[];
    a.push({i,r:row.r,e:row.r-residual,turn:row.turn});if(a.length>60)a.shift();histories.set(row.id,a);
    if(a.length!==60)continue;
    const rets=a.slice(-20).map(x=>x.r),ret20=Math.expm1(rets.reduce((v,r)=>v+r,0));
    // Reconstruct past adjusted close prices relative to today's close (=1).
    let lag=1;const prev20=[];for(let k=19;k>=0;k--){lag*=Math.exp(-rets[k]);prev20.push(lag)}
    const ma20=mean([1,...prev20.slice(0,19)]),above=1>=ma20,bias=1/ma20-1,cur=a.at(-1);
    const f={id:row.id,ret20,above,ret1:cur.r,bias,closeAbove:above,unit:unit(a.slice(0,40).map(x=>x.e)),
      shrink:cur.turn<=P.shrink*mean(a.slice(-6,-1).map(x=>x.turn)),breakout:1>=Math.max(...prev20)&&cur.turn>=P.breakoutTurnover*mean(a.slice(-21,-1).map(x=>x.turn))};
    byId.set(row.id,f);features[m].push(f);
    if(profiles){const sec=profiles[m]?.rows?.[row.id.split(':')[1]];if(/^\d{2}$/.test(sec||'')&&sec!=='00'){f.sector=sec;if(!industry.has(sec))industry.set(sec,[]);industry.get(sec).push(f)}}
   }
   const a=features[m],breadth=a.length?mean(a.map(x=>+x.above)):null,adv5=h.adv.length===5?mean(h.adv):null;
   state[m]={n:rows.length,features:a.length,marketReturn,index:h.index.at(-1),marketFactor:valid?marketFactor(h.index):0,
     breadth,adv5,sentimentFactor:valid&&adv5!==null&&breadth!==null?sentimentFactor(adv5,breadth):0,median20:median(a.map(x=>x.ret20))};
  }
  const candidates={};
  for(const x of ranking[i].picks){
   const m=market(x.id),f=byId.get(x.id),s=state[m];let peers=[],peer={n:0,ret20:null,breadth:null,strong:false},sector={n:0,ret20:null,breadth:null,strong:false};
   if(f?.unit&&s.median20!==null){
    // Correlations use sessions i-59..i-20; returns/breadth evaluate the subsequent 20 sessions.
    peers=features[m].filter(y=>y.id!==x.id&&y.unit).map(y=>({y,c:corr(f.unit,y.unit)})).filter(z=>z.c>=P.minPeerCorr).sort((a,b)=>b.c-a.c||a.y.id.localeCompare(b.y.id)).slice(0,P.maxPeers);
    peer=peerSummary(peers.map(z=>z.y),s.median20);
   }
   if(f?.sector&&s.median20!==null)sector=peerSummary(industry.get(f.sector).filter(y=>y.id!==x.id),s.median20);
   candidates[x.id]={market:m,timing:!!f&&timing(f),peer,sector,peerIds:peers.map(z=>z.y.id),bias:f?.bias??null,shrink:f?.shrink??false,breakout:f?.breakout??false};
  }
  result.push({date:db.dates[i],state,candidates});
 }
 return result;
}
function multiplier(group,signals,i,x){
 if(group==='A')return 1;
 const d=signals[i],c=d.candidates[x.id],s=d.state[market(x.id)];
 if(!s)return 0;
 if(group==='B')return s.marketFactor;
 const v=s.marketFactor*s.sentimentFactor;
 if(group==='C')return v;
 if(group==='D')return c?.timing&&c?.peer.strong?v:0;
 if(group==='D_static')return c?.timing&&c?.sector.strong?v:0;
 throw Error('Unknown group '+group);
}
module.exports={P,scan,multiplier,marketFactor,sentimentFactor,peerSummary,timing};
