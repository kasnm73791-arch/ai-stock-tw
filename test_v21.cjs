const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const ctx=vm.createContext({console,setTimeout});vm.runInContext(fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
const get=s=>vm.runInContext(s,ctx),classify=get("v21Pattern"),gate=get("v21Gate"),rr=get("v21RR"),run=get("v15Sim"),cfg=get("DEFAULTS");
const dates=Array.from({length:65},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10));
function fixture(hi,lo,kind){
 const b=dates.map((d,i)=>{let p=70+i*.43;return [i,p,p+1,p-1,p,10000]});
 if(kind==="flag")for(let i=28;i<49;i++){let p=76+(i-28)*1.1;b[i]=[i,p,p+.8,p-.8,p,10000]}
 if(kind==="double"){
  for(let i=19;i<39;i++)b[i]=[i,86,90,83,87,10000];
  for(let i=39;i<49;i++)b[i]=[i,94,97,93,96,10000];
 }
 for(let j=0;j<3;j++)for(let k=0;k<5;k++){const i=49+j*5+k,p=(hi[j]+lo[j])/2;b[i]=[i,p,hi[j],lo[j],p,10000-j*2000]}
 const p=Math.max(...hi)+1;b[64]=[64,p-.5,p+.3,p-2,p,20000];
 return b;
}
const expected={ascending:[[102,102,102],[93,96,99]],symmetric:[[105,103,101],[92,95,98]],flag:[[108,106,104],[101,99,97]],flat:[[102,102,102],[96,96,96]],double:[[102,102,102],[96,97,98]]};
for(const [k,[h,l]] of Object.entries(expected)){
 const p=classify(fixture(h,l,k),dates);assert.ok(p?.kinds.includes(k),k+JSON.stringify(p));assert.equal(p.breakout,true);assert.ok(p.target>p.level&&p.level>p.support);assert.ok(p.score<=100);
}
const b=fixture([102,102,102],[93,96,99],"ascending");
assert.equal(classify(b.slice(1),dates),null);
assert.equal(classify(b.map((q,i)=>i===30?[q[0]+1,...q.slice(1)]:q),dates),null);
const p={kind:"ascending",breakout:true,weekly:true,score:85,level:99,support:96,target:112,p:100},m={p:100,rank:.85,breakout:true,hot:false,eventPrice:false,m20:95,m50:90,r63:.1,r126:.2};
assert.ok(gate(p,m,"short","balance",100,.025,cfg));assert.equal(gate(p,m,"short","balance",104,.025,cfg),false);assert.equal(gate({...p,weekly:false},m,"long60","balance",100,.04,cfg),false);
assert.ok(rr(p,100,.025,cfg)>1);assert.equal(rr(p,100,null,cfg),null);
const d=Array.from({length:8},(_,i)=>"2026-01-0"+(i+1)),prices=[100,100,104,108,108,109,110,110],quotes=prices.map((p,i)=>new Map([["A",[i,i===1?100:prices[i-1]||100,p+1,p-1,p,10000]]]));
const f={industry:"24",revYoY:.3,eps:5,epsGrowth:.25,gross:.4,op:.15,roe:.15,debt:.4,current:2,pe:15,peerPE:20};
const meta={atr:1,ma:100,industry:"24",red:false,structure:{priceOK:true,costOK:true,cost:100,clv:.8},action:{p:100,atr:2,failed:false,rejection:false,climax:false},fundamental:f,momentum:m,pattern:p};
const mk=meta=>({lists:{},marketOK:true,pool:[{id:"A",name:"A"}],v15Meta:new Map([["A",meta]]),v20Pool:[{id:"A",name:"A"}],v20Meta:new Map([["A",meta]]),v21Pool:[{id:"A",name:"A"}],v21Meta:new Map([["A",meta]]),weak:new Map(),healthy:new Set(["A"])});
const db={dates:d,quotes},days=d.map(()=>mk(meta)),r=run(db,days,"short","balance",1,6,cfg,null,"full21");
assert.equal(r.trades,1);assert.equal(r.tradeLog[0].pattern,"ascending");assert.ok(r.tradeLog[0].reason.includes("分批"));assert.ok(Math.abs(r.pnl-r.realized)<1e-6);
const missing=d.map(()=>mk({...meta,fundamental:null}));assert.equal(run(db,missing,"short","balance",1,2,cfg,null,"full21").open,0);assert.equal(run(db,missing,"short","balance",1,2,cfg,null,"tech21").open,1);
assert.equal(run(db,missing,"short","balance",1,2,cfg,null,"pattern21_ascending").open,1);assert.equal(run(db,missing,"short","balance",1,2,cfg,null,"pattern21_flat").open,0);
assert.equal(run(db,days,"short","balance",1,2,cfg,null,"patternFull21_ascending").open,1);assert.equal(run(db,missing,"short","balance",1,2,cfg,null,"patternFull21_ascending").open,0);
console.log("V2.1 five pattern fixtures, causal validation, weekly gate, fee-adjusted R/R, separate research/full data, independent type and partial accounting passed");
