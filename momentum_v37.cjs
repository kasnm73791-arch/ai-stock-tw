'use strict';
const fs=require('node:fs');
const horizons={short:5,swing:15,long60:60,long120:120},capital=1000000;
const splits={'2025-03-31':['上櫃:5314',20],'2025-07-21':['上市:6919',10],'2026-09-07':['上市:6949',20]};
function save(name,data){
 fs.mkdirSync('data/v37m',{recursive:true});
 const file='data/v37m/'+name+'.json';
 fs.writeFileSync(file+'.tmp',JSON.stringify({engineVersion:37,...data})+'\n');
 fs.renameSync(file+'.tmp',file);
}
// Quotes are [session, open, high, low, close, volume]. All decisions apply next session.
function scanner(){
 const book=new Map();
 return (q,i)=>{
  let total=0,above=0;const picks=[];
  for(const [id,b] of q){
   let a=book.get(id),p=b[4];
   if(!a||a.at(-1)[0]!==i-1||Math.abs(p/a.at(-1)[4]-1)>.2){a=[];book.set(id,a)}
   a.push(b);if(a.length>121)a.shift();
   if(a.length<121)continue;
   let mean=0,turn=0,mom=0,sum=0,sq=0;
   for(let j=61;j<=120;j++){
    const bar=a[j];mean+=bar[4]/60;mom+=Math.log(bar[4]/bar[1]);
    if(j>100){turn+=bar[4]*bar[5]/20;const r=bar[4]/a[j-1][4]-1;sum+=r;sq+=r*r}
   }
   total++;if(p>mean)above++;
   if(p<10||p<=mean||turn<3e7||p<=a[0][4]||mom<=0)continue;
   const vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
   picks.push({id,p,mom:Math.expm1(mom),turn,vol,weight:Math.min(.05,.0015/Math.max(vol,.001))});
  }
  const breadth=total?above/total:0,scale=breadth<.35?0:breadth<.5?.5:1;
  picks.sort((a,b)=>b.mom-a.mom||a.id.localeCompare(b.id));
  return {total,breadth,scale,picks:picks.slice(0,10)};
 };
}
function live(quotes,dates,book,complete){
 const scan=scanner();let s;
 quotes.forEach((q,i)=>{s=scan(q,i)});
 save('live',{date:dates.at(-1),complete:!!complete&&s.total>0,...s,picks:s.picks.map(x=>({...x,name:book.get(x.id)?.name}))});
}
function sim(db,signals,lo,hi,horizon,cfg,managed=true){
 const buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const pos=new Map(),trades=[],jumps=[];
 let cash=capital,eq=capital,peak=capital,dd=0,invest=0,blocked=0,stale=0,cool=0,armed=true;
 for(let i=lo;i<=hi;i++){
  const q=db.quotes[i],s=signals[i-1],day=db.dates[i],event=splits[day];
  if(event&&pos.has(event[0])){
   const h=pos.get(event[0]);h.qty*=event[1];h.mark/=event[1];h.high/=event[1];
  }
  const rotate=(i-lo)%horizon===0;
  const balanced=typeof managed==='number';
  const risk=managed?(balanced?1:s.scale)*(i<cool?0:eq/peak<=.94?.5:1):1;
  for(const [id,h] of pos){
   const b=q.get(id);
   h.exit=h.exit||!risk||(rotate&&!s.picks.some(x=>x.id===id))||(managed===true&&h.mark<=h.high*.90);
   if(!h.exit)continue;
   if(!b||b[1]/h.mark<=.905){blocked++;continue}
   const net=h.qty*b[1]*sell;
   cash+=net;trades.push(net-h.cost);pos.delete(id);
  }
  if(rotate&&risk)for(const x of s.picks){
   if(pos.has(x.id)||pos.size>=10)continue;
   const b=q.get(x.id);
   if(!b||Math.abs(b[1]/x.p-1)>=.095){blocked++;continue}
   const budget=Math.min(cash,eq*risk*(balanced?Math.min(managed,x.weight)*(s.scale===0?.5:1):managed?x.weight:.05));
   const qty=Math.floor(budget/(b[1]*buy));if(!qty)continue;
   const cost=qty*b[1]*buy;cash-=cost;
   pos.set(x.id,{cost,qty,mark:b[1],high:b[1]});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);
   if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([day,id,h.mark,b[4]]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
   }else stale++;
   val+=h.qty*h.mark*sell;
  }
  eq=cash+val;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(managed&&eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}
  if(eq/peak>.94)armed=true;
 }
 const wins=trades.filter(x=>x>0),loss=trades.filter(x=>x<0),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 return {pnl:eq-capital,dd,trades:trades.length,win:trades.length?wins.length/trades.length:null,
  payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,open:pos.size,meanInvested:invest/(hi-lo+1),blocked,stale,jumps};
}
function measure(z,start,end,complete){
 const years=(Date.parse(end)-Date.parse(start))/86400000/365.25;
 const cagr=years>0?Math.pow(1+z.pnl/capital,1/years)-1:null;
 const eligible=complete&&years>=1.99&&z.trades>0&&!z.jumps?.length;
 return {...z,cagr,pass:eligible?cagr>=.2&&z.dd>=-.15:null};
}
function report(db,base){
 const {dates,quotes}=db,lo=dates.indexOf(base.actualFrom),hi=dates.indexOf(base.actualEnd),cut=dates.indexOf(base.split);
 if(base.engineVersion!==36||base.capital!==capital||lo<121||hi-lo+1!==base.days||cut<=lo||cut>hi)throw Error('V3.6 date or capital mismatch');
 const scan=scanner(),signals=quotes.map((q,i)=>scan(q,i)),strategies={};
 if(signals.slice(lo-1,hi).some(s=>!s.total))throw Error('empty V3.7 universe');
 for(const [mode,horizon] of Object.entries(horizons)){
  strategies[mode]={};
  for(const [period,start] of [['full',lo],['test',cut]]){
   const old=base.strategies[mode][period],cfg=base.assumptions;
   const run=(slip,managed)=>sim(db,signals,start,hi,horizon,{...cfg,slip},managed);
   const rows={v37:run(cfg.slip,.02),mid:run(cfg.slip,.025),active:run(cfg.slip,.03),stressMid:run(cfg.slip*2,.025),stressActive:run(cfg.slip*2,.03),defense:run(cfg.slip,true),plain:run(cfg.slip,false),stress:run(2*cfg.slip,.02),stressDefense:run(2*cfg.slip,true),...old.groups,...old.versions};
   strategies[mode][period]=Object.fromEntries(Object.entries(rows).filter(([,z])=>Number.isFinite(z?.pnl)).map(([k,z])=>[k,measure(z,dates[start],dates[hi],base.complete)]));
  }
 }
 const {actualFrom,actualEnd,split,days,complete,chipComplete,warmup,assumptions}=base;
 return {actualFrom,actualEnd,split,days,complete,chipComplete,warmup,assumptions:{...assumptions,slots:10},capital,horizons,strategies};
}
module.exports={scanner,live,sim,report,save,measure};
