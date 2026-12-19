// Offline simulation from dated official chip directions and daily OHLCV.
const fs=require("node:fs"),vm=require("node:vm");
const read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
async function main(){
 const raw=read("data/v03/history.json"),context=read("data/v07/context.json"),chips=read("data/v10/chips.json");
 if(raw.complete!==true||context.version!==7||chips.version!==10)throw Error("Incomplete input");
 const dates=Object.keys(raw.days).sort(),end=dates.at(-1);
 if(chips.end!==end||context.date!==end)throw Error("Input dates mismatch");
 const first=fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/);
 if(!first)throw Error("Engine missing");
 const sandbox={setTimeout,console};vm.createContext(sandbox);vm.runInContext(first[1],sandbox);
 const daily=[],dayFn=vm.runInContext("v10Day",sandbox);
 const db=await vm.runInContext("prepare",sandbox)(raw,()=>{},(i,ds,features,alerts,book)=>{
  if(ds[i]>=chips.start&&ds[i]<=end)daily[i]=dayFn(i,ds,features,alerts,book,context.profiles, chips.chips);
 });
 const result=vm.runInContext("v10Report",sandbox)(db,daily,chips.start,Object.fromEntries(Object.entries(context.profiles||{}).map(([k,v])=>[k,v.fetched])));
 fs.mkdirSync("data/v10",{recursive:true});
 fs.writeFileSync("data/v10/backtest.tmp",JSON.stringify(result)+"\n");fs.renameSync("data/v10/backtest.tmp","data/v10/backtest.json");
 console.log("V1.0",result.start,result.end,"coverage",result.available+"/"+result.total);
 for(const [mode,types] of Object.entries(result.strategies))for(const [k,v] of Object.entries(types))console.log(mode,k,"PnL",Math.round(v.pnl),"win",v.win,"trades",v.trades,"open",v.open);
}
main().catch(e=>{console.error(e);process.exitCode=1});
