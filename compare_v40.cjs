'use strict';
const fs=require('node:fs'),M=require('./momentum_v37.cjs');
const groups=['A','B','C','D','E'],periods={short:5,swing:15,long60:60,long120:120};
const splits={'2025-03-31':['上櫃:5314',20],'2025-07-21':['上市:6919',10],'2026-09-07':['上市:6949',20]};
function save(key,data){
 fs.mkdirSync('data/v40',{recursive:true});
 if(key==='backtest')exportCSV(data);
 const path='data/v40/'+key+'.json';
 fs.writeFileSync(path+'.tmp',JSON.stringify({...data,engineVersion:40})+'\n');
 fs.renameSync(path+'.tmp',path);
}
function cap(b){return b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8}
function weight(x,s,dynamic){
 return dynamic?Math.min(cap(s.breadth)/10,.003/Math.max(.001,x.vol)):Math.min(.03,x.weight)*(s.scale===0?.5:1);
}
function atr(q,i,id){
 if(i<14)return null;
 let total=0;
 for(let j=i-13;j<=i;j++){
  const b=q[j].get(id),prev=q[j-1].get(id)?.[4];if(!b||!prev)return null;
  total+=Math.max(b[2]-b[3],Math.abs(b[2]-prev),Math.abs(b[3]-prev));
 }
 return total/14;
}
function stop(price,v){return price-Math.max(.03*price,Math.min(.12*price,2*v))}
function scan(quotes){
 const next=M.scanner();
 return quotes.map((q,i)=>{
  const s=next(q,i);
  for(const x of s.picks)x.atr=atr(quotes,i,x.id);
  return s;
 });
}
function live(quotes,dates,book,complete){
 const s=scan(quotes).at(-1);
 save('live',{date:dates.at(-1),complete:!!complete&&s.total>=500,total:s.total,breadth:s.breadth,cap:cap(s.breadth),
  picks:s.picks.map(x=>({...x,name:book.get(x.id)?.name,normal:weight(x,s,false),dynamic:weight(x,s,true),stop:stop(x.p,x.atr)}))});
}
function simulate(db,signals,lo,hi,horizon,cfg,group){
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const useStop='BE'.includes(group),trail='CE'.includes(group),dynamic='DE'.includes(group);
 const pos=new Map(),trades=[],reasons={},jumps=[],orders=[];
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0;
 for(let i=lo;i<=hi;i++){
  const date=dates[i],q=quotes[i],s=signals[i-1],ev=splits[date],sold=new Set();
  if(ev&&pos.has(ev[0])){
   const h=pos.get(ev[0]);h.qty*=ev[1];
   for(const k of ['entry','mark','high','stop','line'])if(h[k]!=null)h[k]/=ev[1];
  }
  const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;
  for(const [id,h] of pos){
   if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;
   if(!h.pending)continue;
   const o=q.get(id)?.[1];
   if(!o||o/h.mark<=.905){blocked++;continue}
   const net=h.qty*o*sell,pnl=net-h.cost;
   cash+=net;trades.push(pnl);pos.delete(id);sold.add(id);
   reasons[h.pending]=(reasons[h.pending]||0)+1;
   orders.push({id,date,price:o,qty:h.qty,reason:h.pending,pnl});
  }
  let room=dynamic?Math.max(0,eq*cap(s.breadth)-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;
  if(rotate&&risk)for(const x of s.picks){
   if(pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;
   const o=q.get(x.id)?.[1];
   if(!o||Math.abs(o/x.p-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(cash,room,eq*risk*weight(x,s,dynamic))/(o*buy));
   if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   pos.set(x.id,{id:x.id,date,entry:o,mark:o,high:o,cost,qty,stop:useStop?stop(o,x.atr):null,line:null});
   orders.push({id:x.id,date,price:o,qty,reason:'買進'});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);
   if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id,h.mark,b[4]]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
    if(useStop){
     const v=atr(quotes,i,id);
     if(v!==null)h.stop=Math.max(h.stop,stop(h.entry,v));
    }
    if(trail&&h.high>=h.entry*1.10)h.line=h.high*.92;
    if(!h.pending){
     if(h.line!=null&&h.mark<=h.line)h.pending='移動停利';
     else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';
    }
   }else stale++;
   val+=h.qty*h.mark*sell;
  }
  eq=cash+val;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}
  if(eq/peak>.94)armed=true;
  if(cash<-.001||!Number.isFinite(eq)||entries!==trades.length+pos.size)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x>0),loss=trades.filter(x=>x<0),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 return {entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,
  payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,pnl:eq-1e6,dd,meanInvested:invest/(hi-lo+1),
  open:pos.size,blocked,stale,jumps,reasons,positions:[...pos.values()],orders:orders.slice(-20)};
}
function report(db,base){
 const {dates,quotes}=db,{actualFrom,actualEnd,split,complete,chipComplete,assumptions,capital,days}=base;
 const lo=dates.indexOf(actualFrom),hi=dates.indexOf(actualEnd),cut=dates.indexOf(split);
 if(!complete||base.engineVersion!==39||capital!==1e6||lo<121||hi-lo+1!==days||days<450||cut<=lo||cut>hi)throw Error('Unmatched V3.9 report');
 const signals=scan(quotes),strategies={};
 for(const [m,horizon] of Object.entries(periods)){
  strategies[m]={};
  for(const [k,start] of [['full',lo],['test',cut]]){
   const old=base.strategies[m][k],rows={};
   for(const [name,factor,ref] of [['groups',1,'active'],['stress',2,'stressActive']]){
    rows[name]={};
    for(const g of groups){
     const z=simulate(db,signals,start,hi,horizon,{...assumptions,slip:factor*assumptions.slip},g);
     if(g==='A')for(const field of ['trades','win','payoffRatio','pnl','dd','meanInvested','open']){
      const v=old[ref][field];
      if(v!==z[field]&&!(Number.isFinite(v)&&Number.isFinite(z[field])&&Math.abs(v-z[field])<1e-7))throw Error('A vs V3.7 '+[m,k,name,field,v,z[field]].join('/'));
     }
     rows[name][g]=M.measure(z,dates[start],actualEnd,true);
    }
   }
   rows.versions=Object.fromEntries(Object.entries(old).map(([id,x])=>{
    const {trades,win,payoffRatio,pnl,cagr,dd,meanInvested,open}=x;
    return [id,{trades,win,payoffRatio,pnl,cagr,dd,meanInvested,open}];
   }));
   strategies[m][k]=rows;
  }
 }
 return {actualFrom,actualEnd,split,complete,chipComplete,assumptions,capital,days,warmup:lo,strategies};
}
module.exports={weight,cap,stop,scan,simulate,live,report,save};
// CSV export
function exportCSV(b){
 const labels={v39:"V3.9 動態",stress39:"V3.9 雙滑價",v38:"V3.8 綜合",stress38:"V3.8 雙滑價",quality37:"V3.7 品質",qualityExit37:"V3.7 品質出場",v37:"V3.7 2%",mid:"V3.7 2.5%",active:"V3.7 3%",defense:"嚴格防守",plain:"純動能",stress:"雙滑價 2%",stressMid:"雙滑價 2.5%",stressActive:"雙滑價 3%",stressDefense:"雙滑價 防守",A:"V3.6 A",B:"V3.6 B",C:"V3.6 C",D:"V3.6 D",E:"V3.6 E",D50:"V3.6 D50",D300:"V3.6 D300",...{v35Exit:"V3.5 智慧出場",v35:"V3.5 原出場",v34Exit:"V3.4 智慧出場",v34:"V3.4 原出場",v33on30:"V3.3 搭 V3.0",v33on31:"V3.3 搭 V3.1",v33on32:"V3.3 搭 V3.2",v32:"V3.2",v31:"V3.1",v30:"V3.0",v29:"V2.9",v28:"V2.8",v27:"V2.7",v26:"V2.6",v25:"V2.5"},active:"V3.7 進取 3%",stress35:"V3.5 雙滑價"},groups40={A:"A 原版進取",B:"B ATR 停損",C:"C 移動停利",D:"D 動態配置",E:"E 全部整合"};
 const lines=['週期,期間,起日,迄日,類別,策略,平倉次數,勝率,盈虧比,總盈虧元,年化報酬率,最大回撤,資金使用率,期末持股數'];
 const pct=n=>Number.isFinite(n)?(100*n).toFixed(4)+'%':'';
 for(const [m,x] of Object.entries(b.strategies))for(const [p,y] of Object.entries(x))for(const [k,rows] of Object.entries(y))for(const [id,z] of Object.entries(rows)){
 const name=k==='versions'?labels[id]||id:groups40[id];
 lines.push([periods[m]+'日',p==='full'?'兩年':'後25%',p==='full'?b.actualFrom:b.split,b.actualEnd,{groups:'V4.0',stress:'V4.0雙滑價',versions:'歷代同期'}[k],name,z.trades,z.trades?pct(z.win):'',z.payoffRatio?.toFixed(4)??'',z.pnl.toFixed(2),pct(z.cagr),pct(z.dd),pct(z.meanInvested),z.open].join(','));
 }
 fs.writeFileSync('data/v40/comparison.csv','\ufeff'+lines.join('\r\n')+'\r\n');
}
