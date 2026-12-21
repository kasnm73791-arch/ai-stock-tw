const assert=require("node:assert/strict"),V=require("./entry_v34.cjs");
const years=(rev=[100,125,160,205],eps=[2,2.5,3.2,4.1])=>rev.map((revenue,i)=>({year:2022+i,revenue,eps:eps[i]}));
const base={id:"上市:9999",officialRisk:"green",proxyRisk:"green",factors:{fund:true,relative:true}};
let z=V.assess(base,years(),{risk:"green",policyFlag:false});assert.equal(z.tier,"strong");assert.equal(z.entry,true);assert.ok(z.score>=75);
const watch=V.assess({...base,stage:"watch"},years(),{risk:"green",policyFlag:false});assert.ok(watch.score<z.score);assert.equal(watch.tier,"watch");assert.equal(watch.entry,false);
z=V.assess({...base,officialRisk:"gray"},[{year:2025,revenue:120,eps:3}],{risk:"yellow",policyFlag:false});assert.notEqual(z.tier,"reject");assert.ok(z.missing.length); // Missing data is a penalty, not an automatic rejection.
z=V.assess(base,years(),{risk:"red",policyFlag:false});assert.equal(z.entry,false);assert.ok(z.hard.includes("總體風險紅燈"));
z=V.assess(base,years(),{risk:"green",policyFlag:true});assert.equal(z.entry,false);
const selected=V.select(Array.from({length:30},(_,i)=>({id:String(i).padStart(2,"0"),v34:{entry:true,score:100-i}})));assert.equal(selected.length,20);assert.equal(selected[0].id,"00");
assert.equal(V.select([{id:"x",v34:{entry:false,score:100}}]).length,0); // Never force-fill a quota.
console.log("V3.4 tests passed: graded missing data, hard risk veto, ranking cap, no forced quota");
