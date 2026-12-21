'use strict';
const fs=require('node:fs'),R=require('./risk_v28.cjs'),L=require('./launch_v29.cjs'),C=require('./strategy_v30.cjs'),X=require('./exit_v33.cjs'),Q=require('./entry_v34.cjs'),RS=require('./relative_v35.cjs'),MA=require('./resonance_v36.cjs'),G=require('./entry_v37.cjs'),M=require('./momentum_v37.cjs');
const V39=require('./allocation_v39.cjs');
const days={short:5,swing:15,long60:60,long120:120},modes=Object.keys(days),capital=1e6;
const finite=Number.isFinite,round=x=>Math.round(x*100)/100;
function save(file,data){
 fs.mkdirSync('data/v38',{recursive:true});
 const path='data/v38/'+file+'.json';
 fs.writeFileSync(path+'.tmp',JSON.stringify({engineVersion:38,...data})+'\n');fs.renameSync(path+'.tmp',path);
}
function stats(a){
 let w=0,g=0,l=0,n=0;
 for(const x of a){if(x>0){w++;g+=x}else if(x<0){n++;l-=x}}
 return {trades:a.length,win:a.length?w/a.length:null,payoffRatio:w&&n?(g/w)/(l/n):null};
}
function plan(p,atr,m){
 const d=Math.max(.025,Math.min(L.PARAM[m].fail*1.5,atr/p*(m==='short'?1.2:m==='swing'?1.6:2.2)));
 return {lo:round(p*(1-d*.35)),hi:round(p*(1+d*.15)),stop:round(p*(1-d)),target:round(p*(1+2*d))};
}
function rank(rows,hist={}){
 const out=[],seen=new Map();
 for(const x of rows){
  const a=hist[x.bucket]||{},enough=a.trades>=20&&finite(a.payoffRatio);
  const bonus=enough?(a.win>=.5&&a.payoffRatio>=1.5?3:a.win<.4&&a.payoffRatio<1?-3:0):0;
  x.history=a;x.score=Math.max(0,Math.min(100,x.raw+bonus));
  x.grade=x.veto.length?'觀察':x.score>=80&&x.confirm&&x.verified?'強進場':x.score>=68?'條件進場':'觀察';
  x.entry=x.grade!=='觀察';
 }
 rows.sort((a,b)=>Number(b.entry)-Number(a.entry)||b.score-a.score||b.rs-a.rs||a.id.localeCompare(b.id));
 for(const x of rows){
  if(x.sector&&(seen.get(x.sector)||0)>=2)continue;
  if(x.sector)seen.set(x.sector,(seen.get(x.sector)||0)+1);
  out.push(x);if(out.length===10)break;
 }
 return out;
}
function candidates({book,q,i,date,dates,chips,snap,profiles,macro,annual,rs}){
 const sectors=G.sectorMap(book,i,profiles),out=Object.fromEntries(modes.map(m=>[m,[]]));
 const rets=[];let up=0;
 for(const id of q.keys()){
  const a=book.get(id).bars;if(a.at(-21)?.[0]!==i-20)continue;
  rets.push(a.at(-1)[4]/a.at(-21)[4]-1);if(a.at(-1)[4]>a.slice(-20).reduce((v,b)=>v+b[4],0)/20)up++;
 }
 rets.sort((a,b)=>a-b);
 const market={median20:rets[Math.floor(rets.length/2)]??null,breadth:up/(rets.length||1)};
 for(const [id,b] of q){
  const r=rs.rows.get(id),item=book.get(id),a=item.bars,p=b[4];
  if(!r?.liquid||!finite(r.rank[120])||p<=a.at(-121)[4]||r.rank[60]<40)continue;
  const f=snap[id],ma=MA.features(item,f,date);
  if(ma.turn<3e7||!ma.ma[60]||p<=ma.ma[60])continue;
  const [mk,code]=id.split(':'),cc=dates.slice(i-4,i+1).map(d=>chips[d]?.[mk]?.[code]);
  const px=R.proxy(item,i,cc),sector=sectors.get(id),fac=C.factors(item,i,f,market,date),series=annual.series(id,date);
  const known=cc.length===5&&cc.every(z=>Array.isArray(z)&&z.length===5&&z.every(v=>[-1,0,1].includes(v)));
  const flow=known?cc.reduce((v,z)=>v+z[4],0):null;
  let log=0,sum=0,sq=0;
  for(let j=1;j<=60;j++){const bar=a.at(-j);log+=Math.log(bar[4]/bar[1]);if(j<=20){const t=bar[4]/a.at(-j-1)[4]-1;sum+=t;sq+=t*t}}
  const mom=Math.expm1(log),vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
  for(const m of modes){
   const st=L.stage(item,i,m),risk=X.price(item.maBars,m);
   if(!risk||!(risk.atr>0))continue;
   const confirm=st.stage==='confirm',base=Q.assess({stage:confirm?'confirm':'watch',proxyRisk:px.level,factors:fac},series,macro);
   const strength=RS.assess(r,base,m),res=MA.grade(ma,strength,m);
   if(!finite(strength.rsScore))continue;
   const parts={rs:Math.round(strength.rsScore*.25),momentum:Math.round(15*Math.min(1,Math.max(0,mom)/.35)),
    trend:Math.round(res.score*.2),growth:Math.round((base.parts.revenue+base.parts.eps)/4)+(fac.fund?7:0),
    chip:known?Math.max(0,Math.min(8,4+flow)):0,industry:sector?.strong?7:0,
    timing:confirm?10:st.stage==='watch'?8:ma.short&&ma.bias>=0&&ma.bias<.08?6:0};
   const raw=Object.values(parts).reduce((v,z)=>v+z,0),veto=[...base.hard];
   if(r.overheat||st.stage==='hot'||ma.bias>.12)veto.push('漲幅過熱');
   if(!r.trend||!strength.rsPass||mom<=0)veto.push('趨勢或動能不足');
   if(risk.both||risk.blowoff||risk.draw)veto.push('出場警示');
   if(market.breadth<.35)veto.push('市場偏弱');
   if(flow!==null&&flow<=-3)veto.push('法人偏空');
   if(!parts.timing)veto.push('等待轉強');
   out[m].push({id,name:item.name,p,atr:risk.atr,raw,parts,bucket:raw>=80?'80+':raw>=68?'68–79':'<68',
    confirm,verified:px.level==='green'&&macro.gate&&sector?.strong===true&&fac.fund===true,
    rs:strength.rsScore,mom,vol,sector:sector?.industry||null,flow,rev:fac.revYoY,bias:ma.bias,
    missing:[...(!known?['法人']:[]),...(!sector?.known?['產業']:[]),...(fac.fund===null?['近期財報']:[]),...(macro.risk==='unknown'?['總經']:[])],
    veto,weight:Math.min(.03,.0015/Math.max(vol,.001))*(market.breadth<.5?.5:1),...plan(p,risk.atr,m)});
  }
 }
 return {market,out};
}
const splits={'2025-03-31':['上櫃:5314',20],'2025-07-21':['上市:6919',10],'2026-09-07':['上市:6949',20]};
function portfolio(m,cfg){
 const pos=new Map(),closed=[],buckets={},buy=(1+cfg.fee)*(1+cfg.slip),sell=(1-cfg.fee-cfg.tax)*(1-cfg.slip);
 let invested=0,sessions=0;
 let cash=capital,eq=capital,peak=capital,dd=0,blocked=0,stale=0,next=[],cool=0,armed=true;
 const jumps=[];
 function step(q,date,i){
  const ev=splits[date],sold=new Set();
  for(const [id,h] of pos){
   if(ev?.[0]===id){h.qty*=ev[1];for(const k of ['mark','stop','target'])h[k]/=ev[1]}
   if(!h.exit&&i>=cool)continue;
   h.exit=true;const b=q.get(id);if(!b||b[1]/h.mark<=.905){blocked++;continue}
   const net=h.qty*b[1]*sell,pnl=net-h.cost;cash+=net;closed.push(pnl);
   (buckets[h.bucket]??=[]).push(pnl);pos.delete(id);sold.add(id);
  }
  if(i>=cool)for(const x of next){
   if(!x.entry||pos.has(x.id)||sold.has(x.id)||pos.size>=10)continue;
   const o=q.get(x.id)?.[1];
   if(!finite(o)||o<x.lo||o>x.hi||Math.abs(o/x.p-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(cash,eq*x.weight*(eq/peak<=.94?.5:1))/(o*buy));
   if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;
   pos.set(x.id,{qty,cost,mark:o,stop:x.stop,target:x.target,bucket:x.bucket,start:i});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);
   if(b){if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id]);h.mark=b[4]}else stale++;
   val+=h.qty*h.mark*sell;
   h.exit=h.exit||h.mark<=h.stop||h.mark>=h.target||i-h.start+1>=days[m];
  }
  eq=cash+val;invested+=val/eq;sessions++;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);
  if(eq/peak<=.90&&armed){cool=i+11;armed=false}
  if(eq/peak>.94)armed=true;
  next=[];
 }
 const history=()=>Object.fromEntries(Object.entries(buckets).map(([k,a])=>[k,stats(a)]));
 return {step,history,order:rows=>{next=rows},result:()=>({...stats(closed),meanInvested:sessions?invested/sessions:null,pnl:eq-capital,dd,open:pos.size,blocked,stale,jumps,history:history()})};
}
function run({live,p,ctx,closed,book,read,months,datesFor,add,fund,annual,macro32,cfg}){
 const base=read('data/v37m/backtest.json'),quality=read('data/v37/backtest.json'),prior=read('data/v38/backtest.json');
 const current=read('data/v03/history.json'),year=read('data/v11/history.json');
 const end=live?Object.keys(current.days||{}).sort().at(-1)||p.end:base.actualEnd;
 if(!end||(!live&&(!base.complete||base.engineVersion!==37||base.capital!==capital||base.days<450)))throw Error('Missing two-year V3.7 momentum baseline or live prices');
 const cutoff=new Date(Date.parse(end)-(live?480:1200)*86400000).toISOString().slice(0,10);
 const raw=live?{...year.days,...months('quotes',cutoff),...current.days}:months('quotes',cutoff),chips=months('chips',cutoff);
 if(live){
  for(const d of [...(current.closed||[]),...(year.closed||[])])closed.add(d);
  for(const [d,v] of Object.entries(ctx.chips||{}))for(const [m,rows] of Object.entries(v)){chips[d]??={};chips[d][m]={...chips[d][m],...rows}}
 }
 const dates=datesFor(raw,closed,end,cutoff).slice(-(live?242:base.days+242));
 const hi=dates.length-1,lo=live?hi:dates.indexOf(base.actualFrom),cut=dates.indexOf(base.split);
 if(lo<120||(!live&&(hi-lo+1!==base.days||cut<=lo||cut>hi)))throw Error('Unmatched V3.7 calendar');
 const engine=RS.create(),state={},accounts={};
 for(const m of modes){
  state[m]={};accounts[m]={};
  for(const k of ['full','test'])accounts[m][k]={v39:V39.portfolio(m,cfg,splits),stress39:V39.portfolio(m,{...cfg,slip:2*cfg.slip},splits)};
  for(const k of ['full','test'])state[m][k]={v38:portfolio(m,cfg),stress38:portfolio(m,{...cfg,slip:2*cfg.slip})};
 }
 for(let i=0;i<=hi;i++){
  const date=dates[i],q=add(book,raw[date],i);delete raw[date];
  const rs=engine.snapshot(q,i,live?i===hi:i>=lo-1);
  if(!rs)continue;
  const {market,out}=candidates({book,q,i,date,dates,chips,snap:fund.snapshot(date,q,{}),profiles:ctx.profiles,macro:macro32.assess(date),annual,rs});
  const ready=!live||(current.complete===true&&ctx.date===date&&q.size>=500);
  const signals=Object.fromEntries(modes.map(m=>[m,V39.select(m,out[m],market,ready)]));
  if(live){
   V39.save('live',{date,complete:ready,total:q.size,market,signals});
   const complete=current.complete===true&&ctx.date===date&&q.size>=500;
   const histOK=prior.complete&&prior.actualEnd<=date;
   const lists={};
   for(const m of modes){
    if(!complete)for(const x of out[m])x.veto.push('行情待確認');
    lists[m]=rank(out[m],histOK?prior.strategies?.[m]?.full?.v38?.history:{});
   }
   save('live',{date,complete,total:q.size,market,lists,historyEnd:histOK?prior.actualEnd:null});return;
  }
  for(const m of modes)for(const period of ['full','test']){
   const start=period==='full'?lo:cut;if(i<start-1)continue;
   for(const account of Object.values(accounts[m][period])){
    if(i>=start)account.step(q,date,i);
    account.order(signals[m]);
   }
   const pair=state[m][period];
   for(const port of Object.values(pair))if(i>=start)port.step(q,date,i);
   // A single signal stream per period isolates the impact of fills and costs.
   const picks=rank(out[m].map(x=>({...x})),pair.v38.history());
   for(const port of Object.values(pair))port.order(picks);
  }
  if(i%50===0)console.log('V3.8',date,q.size);
 }
 const strategies={},same=quality.complete&&quality.actualFrom===dates[lo]&&quality.actualEnd===end&&quality.split===dates[cut]&&quality.days===base.days;
 for(const m of modes){
  strategies[m]={};
  for(const k of ['full','test']){
   const start=dates[k==='full'?lo:cut],rows={},q=same?quality.strategies?.[m]?.[k]:null;
   const all={...base.strategies[m][k],quality37:q?.v37,qualityExit37:q?.v37Exit,v38:state[m][k].v38.result(),stress38:state[m][k].stress38.result()};
   for(const [id,z] of Object.entries(all))if(finite(z?.pnl))rows[id]=M.measure(z,start,end,true);
   strategies[m][k]=rows;
  }
 }
 const results={};
 for(const m of modes){
  results[m]={};
  for(const k of ['full','test']){
   const start=dates[k==='full'?lo:cut],rows={...strategies[m][k]};
   for(const [name,a] of Object.entries(accounts[m][k]))rows[name]=M.measure(a.result(),start,end,base.complete&&p.quoteComplete===true);
   results[m][k]=rows;
  }
 }
 V39.save('backtest',{actualFrom:dates[lo],actualEnd:end,split:dates[cut],warmup:lo,days:hi-lo+1,complete:base.complete&&p.quoteComplete===true,chipComplete:p.complete===true,capital,assumptions:{...cfg,slots:10},strategies:results});
 save('backtest',{actualFrom:dates[lo],actualEnd:end,split:dates[cut],warmup:lo,days:hi-lo+1,complete:base.complete&&p.quoteComplete===true,chipComplete:p.complete===true,capital,assumptions:{...cfg,slots:10},strategies});
}
module.exports={run,rank,plan,portfolio,stats};
