// V0.9 append-only prospective observation archive.
const fs=require("node:fs"),vm=require("node:vm");
const dest="data/v09/resonance.json",read=p=>JSON.parse(fs.readFileSync(p,"utf8"));
async function main(){
 const html=fs.readFileSync("index.html","utf8"),first=html.match(/<script>([\s\S]*?)<\/script>/);
 const sandbox={setTimeout,console};vm.createContext(sandbox);vm.runInContext(first[1],sandbox);
 const raw=read("data/v03/history.json"),ctxRaw=read("data/v07/context.json"),riskRaw=read("data/v08/risk.json");
 const db=await vm.runInContext("prepare",sandbox)(raw),date=db.dates.at(-1);
 if(ctxRaw.date!==date||riskRaw.date!==date){console.log("V09: exact-date context or risk missing; not archived");return;}
 const ctx=vm.runInContext("buildContext",sandbox)(db,ctxRaw),def=vm.runInContext("buildDefense",sandbox)(db,riskRaw,ctx);
 const archive=fs.existsSync(dest)?read(dest):{version:9,records:{}};
 if(archive.version!==9||!archive.records||typeof archive.records!=="object")throw Error("Invalid V09 archive");
 if(archive.records[date]){console.log("V09: first observation retained "+date);return;}
 const rec=vm.runInContext("makeResonanceSnapshot",sandbox)(db,ctx,def,new Date().toISOString());
 if(!rec){console.log("V09: coverage/freshness below requirement; no observation");return;}
 archive.records[date]=rec;
 fs.mkdirSync("data/v09",{recursive:true});fs.writeFileSync(dest+".tmp",JSON.stringify(archive)+"\n");fs.renameSync(dest+".tmp",dest);
 console.log("V09: archived "+date+" with common universe "+rec.eligible+"/"+rec.total);
}
main().catch(e=>{console.error(e);process.exitCode=1});
