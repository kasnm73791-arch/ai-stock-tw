// V3.5 fixed research hypothesis. No index or fundamental look-ahead.
// Equal-weight exchange benchmarks are chained from valid same-stock day pairs;
// these are research proxies, NOT TAIEX / TPEx index levels.
const N=[20,60,120,240], MARKETS=['上市','上櫃'];
const PARAM={minMarket:200,minRank:500,minPrice:10,minTurnover:15000000,maxPerMode:20,drawdown:-.03,rsHighDays:60,weights:{short:[.50,.30,.15,.05],swing:[.25,.45,.20,.10],long60:[.15,.25,.40,.20],long120:[.10,.15,.30,.45]},rankFloor:{short:65,swing:70,long60:70,long120:75}, strong:78,candidate:62,watch:50};
const finite=Number.isFinite,avg=a=>a.reduce((s,x)=>s+x,0)/a.length,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const valid=b=>Array.isArray(b)&&b.length===6&&b.every(finite)&&b[1]>0&&b[2]>=Math.max(b[1],b[4])&&b[3]>0&&b[3]<=Math.min(b[1],b[4])&&b[4]>0&&b[5]>0;
function ranks(rows,key){const a=rows.filter(x=>finite(x.excess[key])).sort((a,b)=>a.excess[key]-b.excess[key]||a.id.localeCompare(b.id));const out=new Map();if(a.length<PARAM.minRank)return {out,n:a.length};for(let j=0;j<a.length;){let e=j+1;while(e<a.length&&a[e].excess[key]===a[j].excess[key])e++;const rank=100*(j+e-1)/2/(a.length-1);for(let k=j;k<e;k++)out.set(a[k].id,rank);j=e}return {out,n:a.length}}
function create(){
 const book=new Map(),benchmark=Object.fromEntries(MARKETS.map(m=>[m,[]]));let last=-1;
 function snapshot(q,i,scan=true){
  if(i!==last+1)throw Error('V3.5 requires ordered consecutive trading day indices');last=i;
  const pairs=Object.fromEntries(MARKETS.map(m=>[m,[]]));
  for(const [id,b] of q){if(!valid(b)||b[0]!==i)continue;const m=id.split(':')[0];if(!pairs[m])continue;let a=book.get(id);if(!a){a=[];book.set(id,a)}const prev=a.at(-1);const ret=prev?.[0]===i-1?b[4]/prev[4]-1:null;const continuous=finite(ret)&&Math.abs(ret)<=.20;
   if(!continuous)a.length=0;else pairs[m].push(ret);a.push(b);if(a.length>241)a.shift();
  }
  const market={};for(const m of MARKETS){const a=benchmark[m],r=pairs[m],ret=r.length>=PARAM.minMarket?avg(r):null,prev=a.at(-1);const value=ret===null?null:finite(prev)?prev*(1+ret):100;a.push(value);
   const t=a.slice(-21);const dd=t.length===21&&t.every(finite)?value/Math.max(...t)-1:null;market[m]={count:r.length,value,ret,drawdown20:dd,pullback:finite(dd)?dd<=PARAM.drawdown:null};
  }
  if(!scan)return null;
  const marketHistory=Object.fromEntries(MARKETS.map(m=>[m,Object.fromEntries(N.map(n=>[n,i>=n&&benchmark[m].slice(i-n,i+1).every(finite)]))]));
  const rows=[];for(const [id,b] of q){const a=book.get(id),m=id.split(':')[0],idx=benchmark[m];if(!a||a.at(-1)?.[0]!==i||!idx)continue;const p=b[4],last20=a.slice(-20);const turnover=last20.length===20?avg(last20.map(z=>z[4]*z[5])):null,liquid=p>=PARAM.minPrice&&finite(turnover)&&turnover>=PARAM.minTurnover;const excess={},rank={};
   for(const n of N){const j=i-n;excess[n]=a.length>n&&marketHistory[m][n]?(p/a.at(-n-1)[4])/(idx[i]/idx[j])-1:null;rank[n]=null;}
   const r={id,p,liquid,excess,rank,leader:null,resilient:null,vcp:null,overheat:null,trend:null};
   if(a.length>=61&&marketHistory[m][60]){
    const prior=a.slice(-61,-1),rel=p/idx[i],relHigh=Math.max(...prior.map(z=>z[4]/idx[z[0]])),priceHigh=Math.max(...prior.map(z=>z[2]));
    r.leader=rel>=relHigh&&p<priceHigh&&p>=priceHigh*.90;
    const base10=a.at(-11)[4],market10=idx[i]/idx[i-10]-1,stock10=p/base10-1,stockDD=p/Math.max(...a.slice(-21).map(z=>z[4]))-1;
    r.resilient=market[m].pullback===null?null:market[m].pullback&&stock10-market10>=.02&&stockDD>market[m].drawdown20;
    const ma21=avg(a.slice(-21).map(z=>z[4])),ma60=avg(a.slice(-60).map(z=>z[4])),old21=avg(a.slice(-26,-5).map(z=>z[4]));
    r.trend=p>ma21&&ma21>=old21&&p>ma60;
    r.overheat=p/ma21>1.15||p/a.at(-6)[4]-1>.12||p/a.at(-21)[4]-1>.30;
    // Three nonoverlapping 10-session ranges strictly BEFORE signal day.
    const segments=[a.slice(-31,-21),a.slice(-21,-11),a.slice(-11,-1)],width=segments.map(s=>Math.max(...s.map(z=>z[2]))/Math.min(...s.map(z=>z[3]))-1),vol=segments.map(s=>avg(s.map(z=>z[5])));
    r.vcp=width[0]>0&&width[1]<=width[0]*.85&&width[2]<=width[1]*.85&&vol[2]<=vol[0]*.8;
   }
   rows.push(r);
  }
  const ranked=rows.filter(r=>r.liquid),coverage={};for(const n of N){const {out,n:count}=ranks(ranked,n);coverage[n]=count;for(const r of rows)r.rank[n]=out.get(r.id)??null;}
  return {rows:new Map(rows.map(r=>[r.id,r])),market,coverage};
 }
 return {snapshot};
}
function assess(rs,base,mode){
 const w=PARAM.weights[mode],rank=rs?.rank||{},hard=Array.from(base?.hard||[]),missing=Array.from(base?.missing||[]);let covered=0,weighted=0;
 for(let j=0;j<N.length;j++){const r=rank[N[j]];if(finite(r)){covered+=w[j];weighted+=w[j]*r}else missing.push(`${N[j]}日RS不足`)}
 const rsScore=covered>0?weighted/covered:null,complete=N.slice(0,3).every(n=>finite(rank[n]))&&(mode!=='long120'||finite(rank[240]));
 if(rs?.overheat===true)hard.push('RS高但股價過熱');
 const score=finite(rsScore)&&finite(base?.score)?Math.round(clamp(.65*base.score+.35*rsScore+(rs.resilient?3:0)+(rs.leader?2:0)+(rs.vcp?3:0),0,100)):null;
 const rsPass=complete&&rs?.liquid===true&&rs.trend===true&&rsScore>=PARAM.rankFloor[mode]&&rs.excess?.[60]>0;
 // Keep the existing V3.4 confirmation & severe veto. Relative leaders alone are WATCH, never a buy.
 const entry=!!(base?.entry&&rsPass&&!hard.length&&score>=PARAM.candidate);
 const leading=rs?.liquid===true&&finite(rsScore)&&rsScore>=PARAM.rankFloor[mode]&&(rs.leader===true||rs.resilient===true||rs.vcp===true);
 const tier=entry?(score>=PARAM.strong?'strong':'candidate'):(leading||finite(score)&&score>=PARAM.watch||base?.tier==='watch')?'watch':'reject';
 return {score,tier,entry,rsScore:finite(rsScore)?Math.round(rsScore*10)/10:null,rsPass,rank,excess:rs?.excess||{},leader:rs?.leader??null,resilient:rs?.resilient??null,vcp:rs?.vcp??null,overheat:rs?.overheat??null,trend:rs?.trend??null,baseScore:base?.score??null,baseTier:base?.tier??'reject',hard,missing,coverage:Math.round(covered*100)};
}
function select(rows){return rows.filter(x=>x.v35?.entry).sort((a,b)=>b.v35.score-a.v35.score||b.v35.rsScore-a.v35.rsScore||a.id.localeCompare(b.id)).slice(0,PARAM.maxPerMode).map(x=>({...x,entry:true}));}
module.exports={N,PARAM,create,assess,select};
