// V2.6 paired comparison with unchanged V2.5 pullback; no future closes.
const fs=require("node:fs"),vm=require("node:vm"),{createFundamentals}=require("./fundamental_v19.cjs");
const read=(p,d={})=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,"utf8")):d;
const code=fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/)[1],s={console,setTimeout};vm.createContext(s);vm.runInContext(code,s);
const get=k=>vm.runInContext(k,s),modes=Object.keys(get("V26_RULES")),fund=createFundamentals();
const F={};for(const k of ["validRow","v26Raw","v26Score","v25Day","v25PureDays","v15Sim","v20Payoff","v25Context","features","buildDefense","buildContext","validChip","median","v24Valid"])F[k]=get(k);
function months(kind,cutoff=""){const dir="data/v12/"+kind,o={};if(fs.existsSync(dir))for(const f of fs.readdirSync(dir).filter(x=>/^\d{4}-\d{2}\.json$/.test(x)&&x.slice(0,7)>=cutoff.slice(0,7)).sort())Object.assign(o,read(dir+"/"+f));return o}
function add(book,rs,i){const q=new Map();for(const r of rs||[]){if(!F.validRow(r))continue;const [code,name,market,o,h,l,c,v]=r,id=market+":"+code;if(q.has(id))continue;const b=[i,o,h,l,c,v];q.set(id,b);if(!book.has(id))book.set(id,{code,name,market,bars:[],maBars:[]});const x=book.get(id);x.name=name;x.bars.push(b);if(x.bars.length>160)x.bars.shift();x.maBars.push(b);if(x.maBars.length>220)x.maBars.shift()}return q}
function save(name,obj){fs.mkdirSync("data/v26",{recursive:true});const p="data/v26/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
const count=(obj,k)=>obj[k]=(obj[k]||0)+1;
function daily(book,i,dates,chips,snapshot,liveRisk=null,all=false){
 const marketRows=[];for(const [id,x] of book){if(x.bars.at(-1)?.[0]!==i)continue;const b=x.bars.slice(-21);if(b.length!==21||!F.v24Valid(b))continue;const p=b.at(-1)[4],ma=b.slice(-20).reduce((a,z)=>a+z[4],0)/20;marketRows.push([p>ma,p/b[0][4]-1])}
 const market={count:marketRows.length,breadth:marketRows.length?marketRows.filter(x=>x[0]).length/marketRows.length:null,median20:marketRows.length?F.median(marketRows.map(x=>x[1])):null},marketOK=!!(market.count>=500&&market.breadth>=.5&&market.median20>0);
 const result={};
 for(const mode of modes){
  const rawRows=[],rows=[],pool=[],meta=new Map(),contexts=new Map(),counts={},reasons={},healthy=new Set();
  for(const [id,x] of book){if(x.bars.at(-1)?.[0]!==i)continue;rawRows.push({id,name:x.name,raw:F.v26Raw(x,i,mode)})}
  const rankable=rawRows.filter(x=>x.raw?.liquid).sort((a,b)=>a.raw.ret-b.raw.ret),ranks=new Map();
  if(rankable.length>=500)for(let j=0;j<rankable.length;){let e=j+1;while(e<rankable.length&&rankable[e].raw.ret===rankable[j].raw.ret)e++;for(let k=j;k<e;k++)ranks.set(rankable[k].id,(j+e-1)/2/(rankable.length-1));j=e}
  for(const x of rawRows){
   const chip=dates.slice(i-4,i+1).map(d=>chips[d]?.[x.id.split(":")[0]]?.[x.id.split(":")[1]]);const risk=liveRisk?liveRisk.get(x.id)?.level||"gray":null;
   const z=F.v26Score(x.raw,ranks.get(x.id),snapshot[x.id],chip,market,mode,risk);
   count(counts,z.tier);if(z.coverage===100)count(counts,"complete");if(z.score!==null)count(counts,"scored");
   if(z.entry)count(counts,"entry");for(const k of [...z.missing,...(z.reasons||[])])count(reasons,k);
   if(z.entry){pool.push({id:x.id,name:x.name,score:z.score});meta.set(x.id,{atr:x.raw.atr,ma:x.raw.line,industry:x.id,red:false,resistance:null});contexts.set(x.id,{...z,raw:x.raw})}
   // Same trailing-stop protection inputs as pure V2.5 comparator; no industry look-ahead.
   if(all)rows.push({id:x.id,name:x.name,p:x.raw?.p??null,...z,eligible:z.entry&&risk==="green",tier:z.tier==="S"&&risk!=="green"?"A":z.tier});
  }
  pool.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));if(all)rows.sort((a,b)=>(b.score??-1)-(a.score??-1)||a.id.localeCompare(b.id));
  result[mode]={lists:{},marketOK:market.count>=500?marketOK:null,pool,v15Meta:meta,contexts,healthy,weak:new Map(),counts,reasons,rows};
 }
 return {market,result};
}
function datesFor(raw,closed,end,start){const dates=[],d=new Date(end+"T00:00:00Z");for(let j=0;j<1300;j++,d.setUTCDate(d.getUTCDate()-1)){const x=d.toISOString().slice(0,10);if(start&&x<start)break;if(d.getUTCDay()===0||d.getUTCDay()===6)continue;if(raw[x])dates.push(x);else if(!closed.has(x))break}return dates.reverse()}
async function main(){
 const live=process.argv.includes("--live"),p=read("data/v12/progress.json"),ctx=read("data/v07/context.json"),closed=new Set(p.closed||[]),book=new Map();
 if(live){
  const current=read("data/v03/history.json"),annual=read("data/v11/history.json"),end=Object.keys(current.days||{}).sort().at(-1)||p.end;if(!end)throw Error("行情未取得");
  const cutoff=new Date(Date.parse(end)-460*86400000).toISOString().slice(0,10),raw={...annual.days,...months("quotes",cutoff),...current.days};
  for(const d of [...(current.closed||[]),...(annual.closed||[])])closed.add(d);
  const dates=datesFor(raw,closed,end,cutoff).slice(-220),quotes=[];if(dates.length<65)throw Error("有效行情不足65日");
  for(let i=0;i<dates.length;i++)quotes.push(add(book,raw[dates[i]],i));const i=dates.length-1,q=quotes[i],chips=months("chips",cutoff);
  for(const [d,v] of Object.entries(ctx.chips||{}))for(const [m,rs] of Object.entries(v)) {chips[d]??={};chips[d][m]={...chips[d][m],...rs};}
  const features=[...book.values()].filter(x=>x.bars.at(-1)?.[0]===i).map(x=>F.features(x,i,false)).filter(Boolean);
  const c=F.buildContext({dates,latestFeatures:features},{...ctx,chips}),risk=F.buildDefense({dates,quotes,book},read("data/v08/risk.json",null),c);
  // Existing dated live snapshot can be used only for this exact date.
  const old=read("data/v12/live.json"),snap=old.date===end&&old.fundamentals?old.fundamentals:fund.snapshot(end,q,{});
  const d=daily(book,i,dates,chips,snap,risk.map,true);
  const prior=read("data/v26/live.json"),modesOut={};for(const m of modes){
    const a=d.result[m],counts={},oldRows=new Map((prior.modes?.[m]?.rows||[]).map(x=>[x.id,x])),prevDay=prior.complete===true&&prior.date===dates[i-1],sameDay=prior.date===end;
    const grade={O:0,C:1,B:2,A:3,S:4};let newWatch=0;
    for(const x of a.rows){count(counts,x.tier);const old=oldRows.get(x.id);x.newWatch=!!(sameDay?old?.newWatch&&x.tier===old.tier:prevDay&&old&&["B","A","S"].includes(x.tier)&&Number.isFinite(grade[old.tier])&&grade[x.tier]>grade[old.tier]);if(x.newWatch)newWatch++;}
    modesOut[m]={counts:{complete:a.counts.complete||0,scored:a.counts.scored||0,entry:a.counts.entry||0,...counts,newWatch},reasons:a.reasons,rows:a.rows};
  }
  save("live",{engineVersion:26,date:end,days:dates.length,complete:current.complete===true&&ctx.date===end,market:d.market,modes:modesOut,riskAsOf:risk.date});console.log("V26 live",end,Object.fromEntries(modes.map(m=>[m,modesOut[m].counts])));return;
 }
 if(!p.start||!p.end)throw Error("等待兩年行情");
 if(!fund.archiveCount)throw Error("等待歷史財報，不以今日財報代替");
 const raw=months("quotes"),chips=months("chips"),dates=datesFor(raw,closed,p.end,p.contiguousFrom),quotes=[],base=[],d26={};
 for(const m of modes)d26[m]=[];
 const from=Math.max(220,dates.findIndex(x=>x>=p.start)),to=dates.length-1;if(from>to||dates[from]<p.start)throw Error("等待220日暖機");
 const coverage={};for(const m of modes)coverage[m]={};
 for(let i=0;i<dates.length;i++){const ds=dates[i],q=add(book,raw[ds],i);quotes.push(q);delete raw[ds];if(i<from-1)continue;
  const snap=fund.snapshot(ds,q,{}),d=daily(book,i,dates,chips,snap);
  for(const m of modes){const a=d.result[m];d26[m][i]=a;for(const [k,v] of Object.entries(a.counts))coverage[m][k]=(coverage[m][k]||0)+v}
  base[i]=F.v25Day(book,i,null,null);if(i%25===0)console.log("V26 scan",i,dates.length,ds);
 }
 const db={quotes,dates},strategies={},split=from+Math.floor((to-from+1)*.75),compact=x=>{const z={...x,...F.v20Payoff(x.tradeLog)};delete z.equity;delete z.tradeLog;delete z.positions;return z};
 for(const m of modes){
  const b=F.v25PureDays(base,m,"pull"),a=d26[m],rules=m.startsWith("long")?get("V12_LONG_RULES")[m]:null,cfg=get("DEFAULTS");
  const run=(source,daily,variant,l,h)=>compact(F.v15Sim(db,source,m,"balance",l,h,cfg,rules,null,null,{daily,variant,mode:m}));
  const runPair=(l,h)=>({before:run(b,base,"pull",l,h),after:run(a,a,"adaptive26",l,h)});
  strategies[m]={...runPair(from,to),early:split>from?runPair(from,split-1):null,late:split<=to?runPair(split,to):null};
  console.log(m,strategies[m].before.pnl,strategies[m].after.pnl,strategies[m].after.trades);
 }
 save("backtest",{engineVersion:26,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],days:to-from+1,complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,chipComplete:p.complete===true,fundamentalArchive:read("data/v19/progress.json"),coverage,strategies,assumptions:get("DEFAULTS"),method:"V2.5 葛蘭碧回踩對照；同一期、同100萬元、同平衡ATR停損／均線退出、費稅滑價；V2.6逆勢部位縮減，V2.5原純技術市場不設限；當日收盤訊號隔日開盤；歷史風控為量價代理，無歷史個股燈號；不含股息、歷史財報公告為保守延遲代理；前75%後25%各自重設本金，非獨立驗證。"});
}
main().catch(e=>{console.error(e);process.exitCode=1});
