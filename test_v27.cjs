const assert=require("node:assert/strict"),v=require("./strategy_v27.cjs");
const f={revYoY:.1,eps:1,epsGrowth:.2},chips=Array.from({length:5},()=>[1,1,1,1,1]),market={count:1000,breadth:.65,median20:.03};
const x={p:100,atr:1,level:99,liquid:true,trend:true,setup:true,warning:false,near:true,kind:"test"};
for(const m of Object.keys(v.RULES)){
 const z=v.assess(x,.9,f,chips,market,m,"green");assert(z.eligible&&z.tier==="S");
 assert(!v.assess(x,.9,f,[],market,m,"green").entry);
 assert(!v.assess(x,.9,f,chips,market,m,"red").entry);
 assert(!v.assess(x,.9,f,chips,{count:1000,breadth:.2,median20:-.03},m,"green").entry);
 assert(!v.assess({...x,setup:false},.9,f,chips,market,m,"green").entry);
 assert(v.entryPlan({...z,raw:x},m,100));assert(!v.entryPlan({...z,raw:x},m,110));
 const quotes=Array.from({length:10},(_,i)=>new Map([["T",[i,i===3?103:100,105,98,i===2?104:100,1e6]]]));
 const dates=Array.from({length:10},(_,i)=>"d"+i),daily=Array.from({length:10},()=>({pool:[]}));
 daily[1].pool=[{...z,raw:x,id:"T"}];
 const r=v.simulate({quotes,dates},daily,m,2,9,{slots:5,fee:.001425,tax:.003,slip:.001});
 assert.equal(r.signals,1);assert(Number.isFinite(r.pnl));assert(r.trades+r.open===1);
}
const q=Array.from({length:220},(_,i)=>[i,100+i/10,101+i/10,99+i/10,100+i/10,1e6]);assert(v.raw({bars:q,maBars:q},219,"long120"));q[218][0]=1;assert.equal(v.raw({bars:q,maBars:q},219,"long120"),null);
const d=v.attribution([{id:"T",buy:"a",sell:"b",pnl:-20,reason:"stop"}],null,{dates:["a","b"]});assert.equal(d.exit.stop.pnl,-20);assert.equal(d.exit.stop.win,0);
console.log("V27 strategy, no-data, next-open, gap, simulator and attribution checks passed");
