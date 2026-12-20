const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const sandbox={console,setTimeout};vm.createContext(sandbox);vm.runInContext(fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/)[1],sandbox);
const get=s=>vm.runInContext(s,sandbox),score=get("v26Score"),gate=get("v26OpenGate"),rules=get("V26_RULES");
for(const r of Object.values(rules))assert.equal(r.weights.reduce((a,b)=>a+b),100);
const raw={p:100,line:98,atr:1,validRisk:true,liquid:true,warning:false,trend:1,pattern:.25,priceAction:1,breakout:true,retest:false,near:false,target:120};
const f={revYoY:.2,eps:1,epsGrowth:.1},chips=Array.from({length:5},()=>[1,1,1,1,1]),bull={count:1000,breadth:.6,median20:.02},weak={count:1000,breadth:.45,median20:-.02};
for(const m of Object.keys(rules)){const good=score(raw,1,f,chips,bull,m,"green");assert.equal(good.entry,true);assert.equal(good.tier,"S");assert(good.score>=80);assert(gate({...good,raw},m,100));assert(!gate({...good,raw},m,110));assert.equal(score(raw,1,f,chips,bull,m,"red").entry,false);assert.equal(score(raw,1,f,[],bull,m,"green").entry,false);assert.equal(score(raw,1,f,[],bull,m,"green").coverage,100-rules[m].weights[4]);assert.equal(score(raw,1,f,chips,weak,m,null).entry,true);assert.equal(score(raw,.6,f,chips,weak,m,null).entry,false);assert.equal(score(raw,1,f,chips,{count:10},m,null).entry,false);assert.equal(score({...raw,target:101},1,f,chips,bull,m,null).entry,false)}
assert.equal(score({...raw,trend:.5,pattern:1,near:true,breakout:false},.6,f,chips,bull,"swing").tier,"B");
assert.equal(score(null,1,f,chips,bull,"swing").tier,"U");
const item={bars:Array.from({length:130},(_,i)=>[i,100+i*.02,101+i*.02,99+i*.02,100+i*.02,500000])};
assert(get("v26Raw")(item,129,"long120"));item.bars[125][0]=0;assert.equal(get("v26Raw")(item,129,"long120"),null);
console.log("V26 all rule checks passed");
