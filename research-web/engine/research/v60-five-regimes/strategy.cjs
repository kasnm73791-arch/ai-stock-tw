'use strict';
const V58=require('../v58-five-indicators/indicators.cjs');
const TIERS=['extreme','weak','range','mild','strong'];
const GROUPS=['M','BULL_RSI','BULL_VOLUME','A','B','C','D','FLOW','BULL_FLOW','REV','EARN','VALUE','LOW','STABLE','BOUNCE','PULLBACK','QUALITY','E'];
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const P={lookback:252,bear:.20,extreme:.30,correction:.10,strong:.05,confirm:10,defCap:.20,mildCap:.42,strongCap:.60,minDays:10,minExposed:5,minEntries:3};
function market(dates,cache){
 const rows=Object.entries(Object.assign({},...Object.values(cache))).sort((a,b)=>a[0].localeCompare(b[0])),idx=new Map();let state='unknown',streak=0;
 for(let i=0;i<rows.length;i++){
 const [date,close]=rows[i];if(!Number.isFinite(close)||close<=0)throw Error('index');
 const known=rows.slice(Math.max(0,i-251),i+1),peak=Math.max(...known.map(x=>x[1])),dd=close/peak-1,full=known.length===252;
 const ma=n=>i>=n-1?mean(rows.slice(i-n+1,i+1).map(x=>x[1])):null,ma20=ma(20),ma60=ma(60),ma240=ma(240);
 const rising=i>=64&&ma60>mean(rows.slice(i-64,i-4).map(x=>x[1]));
 const raw=dd<=-.30?'extreme':dd<=-.20?'weak':!full?'unknown':dd<=-.10||close<=ma60||close<=ma240?'range':dd>-.05&&close>ma20&&rising?'strong':'mild';
 const prior=state;
 if(raw==='unknown'){state='unknown';streak=0;}
 else if(state==='unknown'){state=['strong','mild'].includes(raw)?'range':raw;streak=0;}
 else if(TIERS.indexOf(raw)<TIERS.indexOf(state)){state=raw;streak=0;}
 else if(raw===state){streak=0;}
 else if(++streak>=P.confirm){state=TIERS[TIERS.indexOf(state)+1];streak=0;}
 idx.set(date,{date,close,peak,dd,full,raw,state,prior,streak,ma20,ma60,ma240,r20:i>=20?close/rows[i-20][1]-1:null});
 }
 return dates.map(date=>idx.get(date)??{date,close:null,full:false,raw:'unknown',state:'unknown',r20:null});
}
// Historical MOPS archive is a non-vintage research proxy, never a deployable PIT signal.
// Strictly wait until after conservative published availability field; never carry stale values.
function financialView(files){
 const ordered=files.slice().sort((a,b)=>a.available.localeCompare(b.available)||a.period.localeCompare(b.period));let i=0;const rev={},inc={},latestRev={},latestInc={};
 return date=>{while(i<ordered.length&&ordered[i].available<date){const f=ordered[i++],book=f.kind==='revenue'?rev:inc,latest=f.kind==='revenue'?latestRev:latestInc;book[f.market+':'+f.period]=f;latest[f.market]=f;}
 return (id,p)=>{const m=id.split(':')[0],r=latestRev[m],f=latestInc[m],out={revYoY:null,accel:null,epsTTM:null,yield:null};
 if(r&&Date.parse(date)-Date.parse(r.period)<=90*86400000){const x=r.rows[id],yr=Number(r.period.slice(0,4)),mo=Number(r.period.slice(5,7)),prev=new Date(Date.UTC(yr,mo-1,0)).toISOString().slice(0,10),old=rev[m+':'+prev]?.rows[id];
 if(Number.isFinite(x?.revYoY)){out.revYoY=x.revYoY;if(Number.isFinite(old?.revYoY))out.accel=x.revYoY-old.revYoY;}}
 if(f&&Date.parse(date)-Date.parse(f.period)<=260*86400000){const y=Number(f.period.slice(0,4)),md=f.period.slice(4),eps=f.rows[id]?.eps,py=inc[m+':'+(y-1)+'-12-31']?.rows[id]?.eps,prior=inc[m+':'+(y-1)+md]?.rows[id]?.eps;
 const t=md==='-12-31'?eps:[eps,py,prior].every(Number.isFinite)?eps+py-prior:null;
 if(Number.isFinite(t)){out.epsTTM=t;out.yield=t/p;}}
 return out;};};
}
function scan(db,act,market,chips,financial,scope=null){
 if(scope!==null&&scope!=='上市')throw Error('Invalid universe scope');
 const chip=(i,id)=>{const [m,c]=id.split(':');let n=0,sum=0,foreign=0;for(let j=i-5;j<i;j++){const a=chips[db.dates[j]]?.[m]?.[c];if(Array.isArray(a)&&a.length===5){n++;sum+=a[3];foreign+=a[0];}}return n===5?{sum,foreign}:null;};
 const at=financialView(financial);
 const history=new Map(),signals=Object.fromEntries(GROUPS.map(g=>[g,[]])),dist=[];
 for(let i=0;i<db.dates.length;i++){
  const ev=act.byDate.get(db.dates[i]);for(const [id,e] of ev||[]){const h=history.get(id);if(h)V58.rebase(h,e);}
  const rows=[],fund=at(db.dates[i]);
  for(const [id,b] of db.quotes[i]){
   if(scope&& !id.startsWith(scope+':'))continue;
   let h=history.get(id);if(!h||h.bars.at(-1)?.[0]!==i-1||Math.abs(b[4]/h.bars.at(-1)[4]-1)>.2){h=V58.fresh();history.set(id,h);}
   const prevRSI=h.lastRSI,x=V58.update(h,b);if(!x)continue;
   const a=h.bars,p=b[4],prev=a.at(-2)[4],r1=p/prev-1,r5=p/a.at(-6)[4]-1,r20=p/a.at(-21)[4]-1,relative=market[i].r20===null?null:r20-market[i].r20;
   const low5=Math.min(...a.slice(-6,-1).map(x=>x[3])),lowPrev=Math.min(...a.slice(-13,-4).map(x=>x[3])),low3=Math.min(...a.slice(-4,-1).map(x=>x[3]));
   const quiet=mean(a.slice(-4,-1).map(x=>x[5]))/mean(a.slice(-14,-4).map(x=>x[5]));
   rows.push({...x,id,r1,r5,r20,relative,prevRSI,quiet,low5,lowPrev,low3,flow:chip(i,id),...fund(id,p)});
  }
  const pick=(a,cmp)=>a.sort((x,y)=>cmp(x,y)||x.id.localeCompare(y.id)).slice(0,10).map((x,j)=>({...x,originalRank:j+1,entryAllowed:true}));
  const relativeRows=rows.filter(x=>x.relative!==null),up=x=>x.r1>0;
  const lists={
   M:V58.select(rows,'M'), BULL_RSI:V58.select(rows,'B'),BULL_VOLUME:V58.select(rows,'C'),
   A:pick(relativeRows.filter(x=>x.relative>0&&x.p>=x.ema20&&x.r5>=-.02),(a,b)=>b.relative-a.relative),
   B:pick(relativeRows.filter(x=>x.prevRSI<45&&up(x)&&x.p>=x.low5*1.015),(a,b)=>b.r1-a.r1),
   C:pick(relativeRows.filter(x=>x.quiet<=.85&&x.low3>=x.lowPrev*.99&&up(x)),(a,b)=>a.quiet-b.quiet||b.relative-a.relative),
   FLOW:pick(relativeRows.filter(x=>x.relative>0&&x.p>=x.ema20&&x.flow&&x.flow.sum>=2),(a,b)=>b.flow.sum-a.flow.sum||b.relative-a.relative),
   BULL_FLOW:pick(rows.filter(x=>x.trend&&x.flow&&x.flow.sum>=2),(a,b)=>b.flow.sum-a.flow.sum||b.mom-a.mom),
   REV:pick(rows.filter(x=>x.trend&&x.revYoY>0&&Number.isFinite(x.accel)),(a,b)=>b.accel-a.accel||b.mom-a.mom),
   EARN:pick(rows.filter(x=>x.trend&&x.revYoY>0&&x.epsTTM>0),(a,b)=>b.revYoY-a.revYoY||b.mom-a.mom),
   VALUE:pick(rows.filter(x=>x.trend&&x.revYoY>0&&x.epsTTM>0),(a,b)=>b.yield-a.yield||b.mom-a.mom),
   LOW:pick(relativeRows.filter(x=>x.relative>0),(a,b)=>a.atr/a.p-b.atr/b.p||b.relative-a.relative),
   STABLE:pick(relativeRows.filter(x=>x.relative>0&&x.flow&&x.flow.sum>=1),(a,b)=>a.vol-b.vol||b.relative-a.relative),
   BOUNCE:pick(rows.filter(x=>x.prevRSI<35&&x.r1>0),(a,b)=>b.r1-a.r1||a.atr/a.p-b.atr/b.p),
   PULLBACK:pick(relativeRows.filter(x=>x.p>=x.ema60&&x.r5<0&&x.r1>0),(a,b)=>b.relative-a.relative||a.atr/a.p-b.atr/b.p),
   QUALITY:pick(relativeRows.filter(x=>x.revYoY>0&&x.epsTTM>0&&x.relative>0),(a,b)=>a.atr/a.p-b.atr/b.p||b.yield-a.yield),
   D:pick(relativeRows.filter(x=>x.relative>0&&up(x)&&x.volumeRatio>=1.2),(a,b)=>b.volumeRatio-a.volumeRatio||b.relative-a.relative),E:[]
  };
  for(const g of GROUPS)signals[g].push({picks:lists[g]});
  dist.push({date:db.dates[i],eligible:rows.length,flowCovered:rows.filter(x=>x.flow).length,revenueCovered:rows.filter(x=>Number.isFinite(x.revYoY)).length,epsCovered:rows.filter(x=>Number.isFinite(x.epsTTM)).length,groups:Object.fromEntries(GROUPS.map(g=>[g,lists[g].length]))});
 }
 return {signals,dist};
}

const bull=['M-60','M-15','BULL_RSI-60','BULL_VOLUME-15','BULL_FLOW-15','BULL_FLOW-60','REV-60','EARN-60','VALUE-60'];
const defense=['A','B','C','D','FLOW'].flatMap(g=>[3,5,10,15].map(h=>g+'-'+h));
defense.push(...['LOW','STABLE','BOUNCE','PULLBACK','QUALITY'].flatMap(g=>[1,3,5,10].map(h=>g+'-'+h)));
const proxy=new Set(['REV-60','EARN-60','VALUE-60',...defense.filter(c=>c.startsWith('QUALITY-'))]);
const family=s=>s==='mild'||s==='strong'?'bull':s==='range'||s==='weak'?'defense':'cash';
function decision(s,id){const [group,h]=id.split('-');return {state:family(s)==='bull'?'bull':'bear',group,horizon:+h,cap:group==='E'?0:s==='mild'?P.mildCap:s==='strong'?P.strongCap:P.defCap};}
function shadow(m,c,s){return m.map(x=>decision(x.state,x.state===s?c:'E-1'));}
function choose(m,history,first,kind){
 let oldFamily=null,oldState=null,chosen='E-1';const log=[];
 return m.map((x,i)=>{
 const s=x.state,f=family(s);let reason='維持同一攻守策略';
 if(f==='cash'){chosen='E-1';reason='空手';}
 else if(kind==='fixed'||kind==='bullcash'){chosen=f==='bull'?'M-60':kind==='fixed'?'A-5':'E-1';reason='固定基準';}
 else if(f!==oldFamily||(f==='bull'&&s!==oldState)){
 const candidates=f==='bull'?bull:defense,scores=[];
 for(const c of candidates){if(kind==='tech'&&proxy.has(c))continue;let days=0,exposed=0,entries=0,ret=0,peak=0,dd=0;
 const hist=history[s]?.[c];if(!hist)continue;
 for(let j=Math.max(first,i-251);j<=i;j++){if(m[j-1]?.state!==s)continue;const d=hist[j];if(!d)continue;days++;exposed+=+(d.invested>0);entries+=d.entries;ret+=d.log;peak=Math.max(peak,ret);dd=Math.min(dd,Math.exp(ret-peak)-1);}
 if(days>=P.minDays&&exposed>=P.minExposed&&entries>=P.minEntries&&ret>0&&(f==='bull'||dd>=-.08))scores.push({c,ret,dd,days,exposed,entries});
 }
 scores.sort((a,b)=>b.ret-a.ret||b.dd-a.dd||a.c.localeCompare(b.c));
 chosen=scores[0]?.c??(f==='bull'?'M-60':'E-1');reason=scores.length?'已結束的同狀態影子績效':'樣本不足先驗基準或現金';log.push({date:x.date,s,chosen,reason,scores});
 }
 oldFamily=f;oldState=s;return {...decision(s,chosen),regime:s,reason};
 });
}
module.exports={P,TIERS,GROUPS,bull,defense,proxy,family,market,scan,financialView,decision,shadow,choose};
