'use strict';
const fs=require('node:fs');
const horizons={short:5,swing:15,long60:60,long120:120};
const multiple={short:1.4,swing:1.8,long60:2.3,long120:2.6};
const maxLoss={short:.05,swing:.075,long60:.10,long120:.12};
const initial=1000000;
function save(key,data){
 const path='data/v39/'+key+'.json';
 fs.mkdirSync('data/v39',{recursive:true});
 fs.writeFileSync(path+'.tmp',JSON.stringify({...data,engineVersion:39})+'\n');
 fs.renameSync(path+'.tmp',path);
}
function allocation(breadth){return breadth<.20?0:breadth<.35?.20:breadth<.55?.45:.75}
function levels(price,unit){
 return {stop:price-unit,target:price+1.5*unit};
}
function select(m,rows,market,complete=true){
 const cap=allocation(market.breadth),seen=new Map(),picks=[];
 for(const x of rows){
  if(!(x.atr>0&&x.mom>0))continue;
  const unit=Math.min(x.p*maxLoss[m],Math.max(x.p*.025,x.atr*multiple[m]));
  const score=Math.round(.65*x.raw+.35*Math.min(100,x.mom*200));
  const reasons=x.veto.filter(v=>!['市場偏弱','等待轉強'].includes(v));
  if(!complete)reasons.push('行情不完整');
  if(!cap)reasons.push('市場廣度不足');
  if(x.raw<53||score<60)reasons.push('綜合條件不足');
  if(x.parts.timing===0&&x.mom<.25)reasons.push('動能待確認');
  const weight=Math.min(cap/10,.0045*x.p/unit,.0025/Math.max(.001,x.vol));
  picks.push({id:x.id,name:x.name,sector:x.sector,p:x.p,score,quality:x.raw,mom:x.mom,unit,
   weight:reasons.length?0:weight,entry:!reasons.length,reasons,missing:x.missing,
   lo:x.p-.5*unit,hi:x.p+.25*unit,...levels(x.p,unit)});
 }
 picks.sort((a,b)=>Number(b.entry)-Number(a.entry)||b.score-a.score||b.mom-a.mom||a.id.localeCompare(b.id));
 const list=[];
 for(const x of picks){
  if(x.sector&&(seen.get(x.sector)||0)>=2)continue;
  if(x.sector)seen.set(x.sector,(seen.get(x.sector)||0)+1);
  list.push(x);if(list.length===10)break;
 }
 return {cap,list};
}
function portfolio(m,cfg,splits){
 const buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const pos=new Map(),closed=[],jumps=[],orders=[],reasons={};
 let cash=initial,eq=initial,peak=eq,dd=0,cool=-1,armed=true,invest=0,n=0,blocked=0,stale=0,partials=0,entries=0;
 let next={list:[],cap:0};
 function step(q,date,i){
  const sold=new Set(),ev=splits[date];
  if(ev&&pos.has(ev[0])){
   const h=pos.get(ev[0]);h.qty*=ev[1];
   for(const k of ['mark','entry','high','stop','target','unit','breakeven'])h[k]/=ev[1];
  }
  for(const [id,h] of pos){
   if(i<cool)h.pending='組合保護';
   if(!h.pending)continue;
   const o=q.get(id)?.[1];
   if(!o||o/h.mark<=.905){blocked++;continue}
   const part=h.pending==='分批停利'&&h.qty>1,qty=part?Math.floor(h.qty/2):h.qty;
   const amount=qty*o*sell;cash+=amount;h.received+=amount;h.qty-=qty;
   const reason=h.pending==='分批停利'&&!part?'單股停利':h.pending;
   reasons[reason]=(reasons[reason]||0)+1;
   orders.push({date,id,reason,qty,price:o,pnl:part?null:h.received-h.cost});
   sold.add(id);
   if(part){
    partials++;h.partial=true;h.pending=null;
    h.stop=Math.max(h.stop,h.breakeven,h.high-2*h.unit);
   }else{closed.push(h.received-h.cost);pos.delete(id)}
  }
  // Use yesterday's marked portfolio and today's actual fills, never today's close.
  const scale=i<cool?0:eq/peak<=.94?.5:1;
  let room=Math.max(0,next.cap*eq*scale-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0));
  for(const x of next.list){
   if(!scale||!x.entry||pos.has(x.id)||sold.has(x.id)||pos.size>=10)continue;
   if(x.sector&&[...pos.values()].filter(h=>h.sector===x.sector).length>=2)continue;
   const o=q.get(x.id)?.[1];
   if(!o||o<x.lo||o>x.hi||Math.abs(o/x.p-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(room,cash,x.weight*eq*scale)/(o*buy));
   if(qty<=0)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   orders.push({date,id:x.id,reason:'買進',qty,price:o});
   pos.set(x.id,{id:x.id,name:x.name,sector:x.sector,date,qty,cost,received:0,start:i,entry:o,mark:o,high:o,unit:x.unit,
    partial:false,breakeven:o*buy/sell,...levels(o,x.unit)});
  }
  let value=0;
  for(const [id,h] of pos){
   const b=q.get(id);
   if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
   }else stale++;
   value+=h.qty*h.mark*sell;
   if(h.partial)h.stop=Math.max(h.stop,h.breakeven,h.high-2*h.unit);
   if(h.pending&&h.pending!=='分批停利')continue;
   const age=i-h.start+1;
   if(h.mark<=h.stop)h.pending=h.partial?'移動出場':'初始停損';
   else if(age>=horizons[m])h.pending='到期';
   else if(!h.partial&&h.mark>=h.target)h.pending='分批停利';
   else if(age>=3&&h.mark<h.entry-.5*h.unit&&!h.partial)h.pending='弱勢退出';
  }
  eq=cash+value;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=value/eq;n++;
  if(armed&&eq/peak<=.90){cool=i+11;armed=false;for(const h of pos.values())h.pending='組合保護'}
  if(eq/peak>.94)armed=true;
  if(cash<-.001||pos.size>10||!Number.isFinite(eq))throw Error('Invalid V3.9 account');
  next={list:[],cap:0};
 }
 function result(){
  const wins=closed.filter(x=>x>0),loss=closed.filter(x=>x<0),sum=a=>a.reduce((v,x)=>v+x,0);
  if(entries!==closed.length+pos.size)throw Error('V3.9 inconsistent count');
  return {entries,trades:closed.length,partials,open:pos.size,win:closed.length?wins.length/closed.length:null,
   payoffRatio:wins.length&&loss.length?(sum(wins)/wins.length)/(-sum(loss)/loss.length):null,
   pnl:eq-initial,dd,meanInvested:n?invest/n:null,reasons,blocked,stale,jumps,positions:[...pos.values()],orders:orders.slice(-30)};
 }
 return {step,order:x=>{next=x},result};
}
module.exports={save,allocation,levels,select,portfolio};
