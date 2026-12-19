// V1.1 annual report; no use of today's price or institution direction on historical dates.
const fs=require("node:fs"),vm=require("node:vm");
const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
async function main(){
 const progress=read("data/v11/progress.json");
 if(!progress.quoteComplete){console.log("Full dated quote history not yet available");return}
 const raw=read("data/v11/history.json"),chips=read("data/v11/chips.json"),ctx=read("data/v07/context.json");
 if(!raw.complete||chips.version!==11||chips.start!==progress.start||chips.end!==progress.end||ctx.version!==7)throw Error("Invalid annual inputs");
 const dates=Object.keys(raw.days).sort();
 if(dates.at(-1)!==progress.end||dates.filter(d=>d<progress.start).length<61)throw Error("Missing annual boundary/warm-up");
 const first=fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/);
 if(!first)throw Error("Engine missing");
 const sandbox={setTimeout,console};vm.createContext(sandbox);vm.runInContext(first[1],sandbox);
 const daily=[],watch=new Map(),dayFn=vm.runInContext("v11Day",sandbox);
 const db=await vm.runInContext("prepare",sandbox)(raw,()=>{},(i,ds,features,alerts,book)=>{
   if(ds[i]>=progress.start&&ds[i]<=progress.end)daily[i]=dayFn(i,ds,features,alerts,book,ctx.profiles,chips.chips,watch);
 });
 const report=vm.runInContext("v11Report",sandbox)(db,daily,progress.start,progress.end,Object.fromEntries(Object.entries(ctx.profiles||{}).map(([k,v])=>[k,v.fetched])));
 fs.writeFileSync("data/v11/backtest.tmp",JSON.stringify(report)+"\n");fs.renameSync("data/v11/backtest.tmp","data/v11/backtest.json");
 console.log("V1.1 annual",report.annual.available+"/"+report.annual.total);
 for(const [mode,types] of Object.entries(report.annual.strategies))for(const [k,x] of Object.entries(types))console.log(mode,k,Math.round(x.pnl),x.win,x.trades,x.open);
}
main().catch(e=>{console.error(e);process.exitCode=1});
