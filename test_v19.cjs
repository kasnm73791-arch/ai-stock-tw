const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const ctx=vm.createContext({console,setTimeout});vm.runInContext(fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
const get=s=>vm.runInContext(s,ctx),score=get("v19Score"),gate=get("v19Gate"),price=get("v19Price"),run=get("v15Sim");
const f={industry:"24",revYoY:.2,eps:5,epsGrowth:.15,gross:.4,op:.15,roe:.15,debt:.4,current:2,pe:15,peerPE:20,pb:null,fcf:null};
assert.ok(gate(f,"short","balance"));assert.ok(gate(f,"long60","balance"));assert.equal(score(f,"swing").fcfKnown,false);assert.equal(score({...f,eps:null},"short"),null);
assert.equal(gate({...f,industry:"17"},"long60","balance"),false);assert.equal(gate({...f,eps:-2},"long60","balance"),false);assert.equal(gate({...f,debt:.92},"short","attack"),false);
const a={p:100,atr:2,failed:false,rejection:false,climax:false,follow:false,retest:false};
assert.ok(price(a,"short",100));assert.equal(price({...a,failed:true},"short",100),false);assert.equal(price(a,"short",103),false);
const d=fs.mkdtempSync(path.join(os.tmpdir(),"v19test-"));
try{
 function write(kind,period,available,rows){fs.writeFileSync(path.join(d,kind+period+".json"),JSON.stringify({kind,period,available,market:"上市",rows:{"上市:A":rows}}))}
 write("revenue","2025-03-31","2025-04-20",{revYoY:.2});
 write("income","2024-12-31","2025-04-30",{eps:4,net:40});
 write("income","2024-03-31","2024-06-14",{eps:1,net:10});
 write("income","2025-03-31","2025-06-14",{eps:2,net:20,revenue:100,op:15,gross:30});
 write("balance","2025-03-31","2025-06-14",{assets:100,liabilities:40,equity:60,ca:25,cl:10});
 write("income","2025-06-30","2025-08-15",{eps:3,net:30,revenue:150,op:20,gross:50});
 const src=require("./fundamental_v19.cjs").createFundamentals(d);
 assert.equal(src.raw("2025-04-20","上市","上市:A").revYoY,null);
 assert.equal(src.raw("2025-04-21","上市","上市:A").revYoY,.2);
 assert.equal(src.raw("2025-06-14","上市","上市:A").eps,null);
 const x=src.raw("2025-06-15","上市","上市:A");assert.equal(x.eps,5);assert.equal(x.op,.15);assert.equal(x.roe,50/60);assert.equal(x.fcf,null);
 assert.equal(src.raw("2025-12-31","上市","上市:A").revYoY,null);
 assert.equal(src.raw("2025-08-20","上市","上市:A").quarter,"2025-03-31");
}finally{fs.rmSync(d,{recursive:true,force:true})}
const dates=["2026-01-01","2026-01-02","2026-01-05"],quotes=dates.map((d,i)=>new Map([["A",[i,100,104,98,100,100]]]));
const meta={atr:1,ma:100,industry:"24",red:false,structure:{priceOK:true,costOK:true,cost:100,clv:.8},action:a,fundamental:f};
const day={lists:{},marketOK:true,pool:[{id:"A",name:"A"}],v15Meta:new Map([["A",meta]]),weak:new Map(),healthy:new Set(["A"])};
const cfg=get("DEFAULTS"),db={dates,quotes},days=[day,day,day];
assert.equal(run(db,days,"short","balance",1,2,cfg,null,"full19").open,1);
const missing={...day,v15Meta:new Map([["A",{...meta,fundamental:null}]])};
assert.equal(run(db,[missing,missing,missing],"short","balance",1,2,cfg,null,"full19").open,0);
assert.equal(run(db,[missing,missing,missing],"short","balance",1,2,cfg,null,"adaptive17").open,1);
console.log("V1.9: lagged data, cumulative TTM, missing data, price safety and unchanged V1.7 checks passed");
