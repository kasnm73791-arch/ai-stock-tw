const assert=require("node:assert/strict"),V=require("./strategy_v30.cjs");
const bars=Array.from({length:21},(_,i)=>[i,100,102,99,100+i*.15,200000]);
const f={revAvailable:"2026-12-01",revYoY:.15,epsGrowth:.2,quarterAvailable:"2026-11-20",eps:3};
let v=V.factors({bars},20,f,{median20:0},"2026-12-18");assert.equal(v.fund,true);assert.equal(v.relative,true);assert(V.passes(v,"both"));
v=V.factors({bars},20,{...f,revAvailable:"2026-12-18",quarterAvailable:"2026-12-19"},{median20:.05},"2026-12-18");assert.equal(v.fund,null);assert.equal(v.relative,false);assert(!V.passes(v,"either"));
assert.equal(V.choose({either:{pnl:100,trades:11,dd:-.10},fund:{pnl:200,trades:2,dd:-.05},relative:{pnl:500,trades:15,dd:-.3}}),"either");assert.equal(V.choose({either:{pnl:-1,trades:30,dd:-.1}}),null);
console.log("V30 as-of factors, no future data, fixed variants, training selection passed");
