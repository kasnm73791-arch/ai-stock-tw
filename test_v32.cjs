const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),M=require("./macro_v32.cjs"),P=require("./paper_v32.cjs");
const date="2026-12-18",series={},status={};
for(const k of ["DEXTAUS","VIXCLS","NASDAQCOM","SP500","DFF","DGS10"]){series[k]={};status[k]={state:"ok"};for(let i=-60;i<=10;i++)series[k][M.shift(date,i)]=k==="VIXCLS"?15:k==="DEXTAUS"?32:100}
const p={state:"ok",from:"2026-01-01",to:date,events:[]},raw={series,status,policy:p};
assert.equal(M.create(raw).assess(date,true).gate,true);
series.VIXCLS["2026-12-17"]=60;assert.equal(M.create(raw).assess(date).risk,"green","future data excluded");
series.VIXCLS["2026-12-16"]=60;assert.equal(M.create(raw).assess(date).gate,false);
series.VIXCLS["2026-12-16"]=15;status.VIXCLS.state="error";assert.equal(M.create(raw).assess(date,true).risk,"unknown");status.VIXCLS.state="ok";
assert.equal(M.create({...raw,policy:{}}).assess(date).gate,false);assert.equal(M.create({...raw,policy:{}}).assess(date).macroGate,true);
p.events=[{date:"2026-12-17",material:true}];assert.equal(M.create(raw).assess(date).gate,true);p.events[0].date="2026-12-16";assert.equal(M.create(raw).assess(date).gate,false);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"v32-paper-"));const old=process.cwd();try{process.chdir(temp);assert.equal(P.freeze(date,"2026-12-19T10:00:00+08:00",{}, {},true),null);const a=P.freeze(date,"2026-12-18T18:00:00+08:00",{gate:false},{short:[]},true);const b=P.freeze(date,"2026-12-18T19:00:00+08:00",{gate:true},{short:[]},true);assert.equal(a.sha256,b.sha256);assert.equal(P.summarize({dates:[date],quotes:[new Map()]},{}).snapshotCount,1)}finally{process.chdir(old);fs.rmSync(temp,{recursive:true,force:true})}
assert.equal(M.benchmark({quotes:[new Map()],dates:[date]},0,0,{}),null);
console.log("V32 macro date, unknown, policy and immutable paper tests passed");
