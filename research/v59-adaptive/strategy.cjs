'use strict';
const V58=require('../v58-five-indicators/indicators.cjs');
const P=Object.freeze({lookback:252,bear:.20,correction:.10,confirmImprove:2,defensiveHorizons:[3,5,10,15],bullCap:.60,rangeCap:.30,correctionCap:.20,bearCap:.20,minStateDays:10,minExposedDays:5,minEntries:3,historyDays:252});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function market(dates,cache){
 const rows=Object.entries(Object.assign({},...Object.values(cache))).sort((a,b)=>a[0].localeCompare(b[0])),index=new Map();
 const level={unknown:0,bear:1,correction:2,range:3,bull:4};let state='unknown',pending=null,streak=0;
 for(let i=0;i<rows.length;i++){
  const [date,close]=rows[i];if(!Number.isFinite(close)||close<=0||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Bad index row');
  const known=rows.slice(Math.max(0,i-P.lookback+1),i+1),peak=Math.max(...known.map(x=>x[1])),dd=close/peak-1,full=known.length===P.lookback;
  const ma60=i>=59?mean(rows.slice(i-59,i+1).map(x=>x[1])):null,ma20=i>=19?mean(rows.slice(i-19,i+1).map(x=>x[1])):null;
  // With incomplete peak history, only a >=20% observed decline can establish bear territory.
  const raw=close<=peak*(1-P.bear)?'bear':!full?'unknown':close<=peak*(1-P.correction)?'correction':close>=ma60?'bull':'range';
  if(raw==='unknown'||state==='unknown'||level[raw]<level[state]){state=raw;pending=null;streak=0;}
  else if(raw===state){pending=null;streak=0;}
  else{streak=raw===pending?streak+1:1;pending=raw;if(streak>=P.confirmImprove){state=raw;pending=null;streak=0;}}
  index.set(date,{date,close,peak,dd,full,raw,state,ma20,ma60,r20:i>=20?close/rows[i-20][1]-1:null});
 }
 return dates.map(date=>index.get(date)??{date,close:null,peak:null,dd:null,full:false,raw:'unknown',state:'unknown',r20:null});
}
const GROUPS=['M','BULL_RSI','BULL_VOLUME','A','B','C','D','E'];
function scan(db,act,market){
 const history=new Map(),signals=Object.fromEntries(GROUPS.map(g=>[g,[]])),dist=[];
 for(let i=0;i<db.dates.length;i++){
  const ev=act.byDate.get(db.dates[i]);for(const [id,e] of ev||[]){const h=history.get(id);if(h)V58.rebase(h,e);}
  const rows=[];
  for(const [id,b] of db.quotes[i]){
   let h=history.get(id);if(!h||h.bars.at(-1)?.[0]!==i-1||Math.abs(b[4]/h.bars.at(-1)[4]-1)>.2){h=V58.fresh();history.set(id,h);}
   const prevRSI=h.lastRSI,x=V58.update(h,b);if(!x)continue;
   const a=h.bars,p=b[4],prev=a.at(-2)[4],r1=p/prev-1,r5=p/a.at(-6)[4]-1,r20=p/a.at(-21)[4]-1,relative=market[i].r20===null?null:r20-market[i].r20;
   const low5=Math.min(...a.slice(-6,-1).map(x=>x[3])),lowPrev=Math.min(...a.slice(-13,-4).map(x=>x[3])),low3=Math.min(...a.slice(-4,-1).map(x=>x[3]));
   const quiet=mean(a.slice(-4,-1).map(x=>x[5]))/mean(a.slice(-14,-4).map(x=>x[5]));
   rows.push({...x,id,r1,r5,r20,relative,prevRSI,quiet,low5,lowPrev,low3});
  }
  const pick=(a,cmp)=>a.sort((x,y)=>cmp(x,y)||x.id.localeCompare(y.id)).slice(0,10).map((x,j)=>({...x,originalRank:j+1,entryAllowed:true}));
  const relativeRows=rows.filter(x=>x.relative!==null),up=x=>x.r1>0;
  const lists={
   M:V58.select(rows,'M'), BULL_RSI:V58.select(rows,'B'),BULL_VOLUME:V58.select(rows,'C'),
   A:pick(relativeRows.filter(x=>x.relative>0&&x.p>=x.ema20&&x.r5>=-.02),(a,b)=>b.relative-a.relative),
   B:pick(relativeRows.filter(x=>x.prevRSI<45&&up(x)&&x.p>=x.low5*1.015),(a,b)=>b.r1-a.r1),
   C:pick(relativeRows.filter(x=>x.quiet<=.85&&x.low3>=x.lowPrev*.99&&up(x)),(a,b)=>a.quiet-b.quiet||b.relative-a.relative),
   D:pick(relativeRows.filter(x=>x.relative>0&&up(x)&&x.volumeRatio>=1.2),(a,b)=>b.volumeRatio-a.volumeRatio||b.relative-a.relative),E:[]
  };
  for(const g of GROUPS)signals[g].push({picks:lists[g]});
  dist.push({date:db.dates[i],eligible:rows.length,groups:Object.fromEntries(GROUPS.map(g=>[g,lists[g].length]))});
 }
 return {signals,dist};
}
const bullCandidates=[{group:'M',horizon:60},{group:'BULL_RSI',horizon:60},{group:'BULL_VOLUME',horizon:15}];
const defensiveCandidates=['A','B','C','D'].flatMap(group=>P.defensiveHorizons.map(horizon=>({group,horizon})));
const candidates=[...bullCandidates,...defensiveCandidates];
const id=x=>x.group+'-'+x.horizon;
function capFor(state,bearCap=P.bearCap){return state==='bull'?P.bullCap:state==='range'?P.rangeCap:state==='correction'?P.correctionCap:state==='bear'?bearCap:0;}
function decision(state,c,bearCap=P.bearCap){return {state,group:c.group,horizon:c.horizon,cap:c.group==='E'?0:capFor(state,bearCap),why:c.why??'fixed research rule'};}
const cash={group:'E',horizon:1}, bullDefault=bullCandidates[0];
function fixedPolicy(market,kind,bearCap=P.bearCap){
 return market.map(m=>{
  const s=m.state;let c=cash;
  if(kind==='alwaysM')return {state:'bull',group:'M',horizon:60,cap:P.bullCap,why:'unconditional same-engine price momentum'};
  if(s==='bull')c=bullDefault;
  else if(['range','correction','bear'].includes(s)&&kind!=='bullOnly'){
   if(kind==='fixedA')c={group:'A',horizon:5};
   if(kind==='fixedB')c={group:'B',horizon:5};
   if(kind==='fixedC')c={group:'C',horizon:5};
   if(kind==='fixedD')c={group:'D',horizon:5};
  }
  return decision(s,c,bearCap);
 });
}
function shadowPolicy(market,c,kind,bearCap=P.bearCap){return market.map(m=>decision(m.state,(kind==='bull'?m.state==='bull':m.state===kind)?c:cash,bearCap));}
function choose(market,history,first){
 // history holds daily returns and filled entries from standalone shadow portfolios.
 const selected=[];
 for(let i=0;i<market.length;i++){
  const s=market[i].state;if(s==='unknown'){selected.push(decision(s,cash));continue;}
  const a=s==='bull'?bullCandidates:defensiveCandidates,begin=Math.max(first,i-P.historyDays+1),scores=[];
  for(const c of a){
   const h=history[s]?.[id(c)];if(!h)continue;
   let days=0,exposed=0,entries=0,log=0,peak=0,dd=0;
   for(let j=begin;j<=i;j++){if(market[j-1]?.state!==s)continue;const d=h[j];if(!d)continue;days++;exposed+=+(d.invested>0);entries+=d.entries;log+=d.log;peak=Math.max(peak,log);dd=Math.min(dd,Math.exp(log-peak)-1);}
   scores.push({...c,days,exposed,entries,return:Math.expm1(log),dd,eligible:days>=P.minStateDays&&exposed>=P.minExposedDays&&entries>=P.minEntries});
  }
  // Bull seeks historical net return; defensive states demand positive prior net return and <=8% state-conditioned DD.
  const valid=scores.filter(x=>x.eligible&&x.return>0&&(s==='bull'||x.dd>=-.08)).sort((a,b)=>b.return-a.return||b.dd-a.dd||a.horizon-b.horizon||a.group.localeCompare(b.group));
  let c=valid[0]??(s==='bull'?bullDefault:cash);
  const why=valid.length?'只用截至當日已完成的相同市場紙上績效':s==='bull'?'樣本或正報酬不足，沿用先驗牛市動能對照':'樣本或正報酬不足，保留現金';
  selected.push({...decision(s,{...c,why}),scores});
 }
 return selected;
}
module.exports={P,GROUPS,market,scan,candidates,bullCandidates,defensiveCandidates,id,decision,fixedPolicy,shadowPolicy,choose};
