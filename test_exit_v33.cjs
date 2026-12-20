const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),V=require("./exit_v33.cjs"),S=require("./strategy_v27.cjs");
let b=Array.from({length:121},(_,i)=>{const p=100+i*.2;return [i,p,p+1,p-1,p,1e6]});
let z=V.price(b,"long120");assert(z&&!z.bear&&!z.below);assert.equal(V.price(b.slice(-100),"long120"),null);
assert.equal(V.price(b.map((x,i)=>i===100?null:x),"short"),null);
const bearish=b.map((x,i)=>{const p=100+(i<105?i*.2:21-(i-105)*.8);return [i,p,p+1,p-1,p,1e6]});
const pr=V.price(bearish,"short");assert(pr.bear&&pr.both&&pr.draw);
let r=V.assess(pr,{market:{count:900,breadth:.31,median20:-.1}});assert.equal(r.action,"exit");assert.equal(r.coverage,70);assert.equal(r.hold,null);
let good=V.assess(z);assert.equal(good.action,"unknown");assert.equal(good.coverage,60);assert.equal(good.risk,0);
assert.equal(V.assess(null).risk,null);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"v33-"));
for(let m=1;m<=3;m++){const month=String(m).padStart(2,"0");fs.writeFileSync(path.join(dir,"revenue-"+month+".json"),JSON.stringify({kind:"revenue",market:"上市",period:"2025-"+month+"-28",available:"2025-"+String(m+1).padStart(2,"0")+"-20",rows:{"上市:1234":{rev:100+m,revYoY:m/10}}}));}
const a=V.createRevenueArchive(dir);assert.equal(a.forStock("上市:1234","2025-04-20").yoy,.2);assert.equal(a.forStock("上市:1234","2025-04-21").yoy,.3);assert.equal(a.forStock("上市:1234","2025-04-21").priorYoY,.2);assert.equal(a.forStock("上市:1234","2025-02-20"),null);fs.rmSync(dir,{recursive:true});
const stocks={},profiles={上市:{rows:{}}};for(let i=1;i<=6;i++){const id="上市:"+i;stocks[id]={period:"2025-03",yoy:-20};profiles.上市.rows[i]="01"}
const live=V.liveRevenue({observedAt:"2025-04-08",sources:{上市:{state:"ok",periods:["2025-03"]}},stocks},profiles,Date.parse("2025-04-09"));
assert.equal(live.forStock("上市:1").peers.n,5);assert.equal(live.forStock("上市:1").peers.median,-.2);assert.equal(live.forStock("上市:1").rev.yoy,-.2);assert.equal(live.forStock("上市:7").pending,true);
const cfg={slots:5,fee:.001425,tax:.003,slip:.001},id="上市:1234",prices=[100,100,103,104,102,101,100],daily=[],dates=prices.map((_,i)=>"2025-01-0"+(i+1)),quotes=prices.map((p,i)=>new Map([[id,[i,p,p+1,p-1,p,1e6]]]));
daily[0]={pool:[{id,entry:true,raw:{p:100,level:100,atr:2,kind:"test"}}]};
const db={dates,quotes},base=S.simulate(db,daily,"swing",1,6,cfg),out=S.simulate(db,daily,"swing",1,6,cfg,1e6,(p,i)=>({action:i===2?"reduce":i===3?"exit":"hold"}));
assert.equal(out.partials,1);assert.equal(out.overlayExits,1);assert.equal(out.trades,1);assert.equal(out.tradeLog[0].sell,dates[4]);assert.equal(out.tradeLog[0].buy,dates[1]);assert.equal(out.open,0);assert(Math.abs(out.pnl-out.tradeLog[0].pnl)<1e-7);
const same=S.simulate(db,daily,"swing",1,6,cfg,1e6,()=>({action:"hold"}));delete same.partials;delete same.overlayExits;assert.deepEqual(base,same);
const blockedQ=quotes.map((q,i)=>i===3?new Map([[id,[i,90,91,89,90,1e6]]]):q),blocked=S.simulate({...db,quotes:blockedQ},daily,"swing",1,6,cfg,1e6,(p,i)=>({action:i===2?"reduce":"hold"}));assert.equal(blocked.partials,0);assert(blocked.blocked>0);
console.log("V3.3 tests passed: SAR/continuity, coverage, publication lag, peers, next-open partial, portfolio accounting, unchanged baseline, blocked execution");
