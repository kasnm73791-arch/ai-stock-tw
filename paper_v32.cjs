const fs=require("node:fs"),crypto=require("node:crypto"),V27=require("./strategy_v27.cjs");
const dir="data/v32/paper";
const hash=x=>crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
function freeze(date,observedAt,assessment,pools,complete){
 if(!complete||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 // No retrospective signal generation: only the actual local date after close.
 const local=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(observedAt));
 if(local!==date)return null;
 fs.mkdirSync(dir,{recursive:true});const path=dir+"/"+date+".json";
 if(fs.existsSync(path))return JSON.parse(fs.readFileSync(path,"utf8"));
 const body={engineVersion:32,date,observedAt,assessment,pools};const record={...body,sha256:hash(body)};
 fs.writeFileSync(path,JSON.stringify(record)+"\n",{flag:"wx"});return record;
}
function summarize(db,cfg){
 const snapshots=fs.existsSync(dir)?fs.readdirSync(dir).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().map(x=>JSON.parse(fs.readFileSync(dir+"/"+x))):[];
 const index=new Map(db.dates.map((d,i)=>[d,i])),modes={};
 for(const mode of Object.keys(V27.RULES)){const stats={signals:0,entered:0,rejected:0,waiting:0,closed:0,wins:0,sumRet:0,missing:0};modes[mode]=stats;
  for(const record of snapshots){const {sha256,...body}=record;if(hash(body)!==sha256){stats.missing++;continue}const i=index.get(record.date);for(const z of record.pools[mode]||[]){stats.signals++;if(i===undefined){stats.missing++;continue}if(!db.quotes[i+1]){stats.waiting++;continue}const b=db.quotes[i]?.get(z.id),n=db.quotes[i+1]?.get(z.id);if(!b||!n||n[1]>=b[4]*1.095||n[1]<=b[4]*.905||!V27.entryPlan(z,mode,n[1])){stats.rejected++;continue}stats.entered++;
   const end=i+1+V27.RULES[mode].hold;if(end>=db.dates.length){stats.waiting++;continue}const close=db.quotes[end]?.get(z.id);if(!close||!db.quotes.slice(i+1,end+1).every(q=>q.has(z.id))){stats.missing++;continue}const ret=close[1]*(1-cfg.slip)*(1-cfg.fee-cfg.tax)/(n[1]*(1+cfg.slip)*(1+cfg.fee))-1;if(!Number.isFinite(ret)){stats.missing++;continue}stats.closed++;stats.wins+=Number(ret>0);stats.sumRet+=ret;
  }}stats.win=stats.closed?stats.wins/stats.closed:null;stats.meanReturn=stats.closed?stats.sumRet/stats.closed:null;
 }
 return {engineVersion:32,snapshotCount:snapshots.length,first:snapshots[0]?.date||null,last:snapshots.at(-1)?.date||null,modes,method:"前瞻固定日期訊號雜湊留存，不覆寫；只在行情同日產生。次日開盤重驗、固定持有期後開盤比較含成本訊號報酬；非資金組合、未模擬中途停損、未含股息、未下單。"};
}
module.exports={freeze,summarize,hash};
