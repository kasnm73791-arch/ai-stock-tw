// V2.8 paired historical proxy comparison; official lights are live-only.
const V40=require('./compare_v40.cjs');
const Momentum=require("./momentum_v37.cjs");
const V36=require("./resonance_v36.cjs");
const V37=require("./entry_v37.cjs");
const V33=require("./exit_v33.cjs");
const V34=require("./entry_v34.cjs"),V35=require("./relative_v35.cjs");
const METHOD35="V3.5使用當日可用連續日K，以每市場至少200檔有效同股日報酬建立等權連鎖基準（非加權指數／櫃買指數）；對上市櫃流動性合格股的20/60/120/240日超額報酬百分位排名，每期至少500檔，依週期固定加權。缺期標未知並顯示覆蓋率，交易至少需20/60/120日、長線120日另需240日。RS領先60日新高但股價未突破，市場20日回檔達3%時抗跌，三段10日振幅收縮及量縮，僅作加分及觀察；過熱否決。原V3.4分級進場條件及重大風控完全保留，須RS門檻、均線趨勢、60日相對報酬正值，分數65% V3.4＋35% RS及最高8分加分；只確認突破才可進場，每期最多20檔，不湊數。隔日開盤重驗。未還原報價及缺日／超20%跳變使該股重新暖機，基準缺日不補值。";
function save35(name,obj){fs.mkdirSync("data/v35",{recursive:true});const p="data/v35/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
function save37(name,obj){fs.mkdirSync("data/v37",{recursive:true});const p="data/v37/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
function q35(rs,i){const q=new Map();for(const r of rs||[]){if(!F.validRow(r))continue;const [code,name,market,o,h,l,c,v]=r,id=market+":"+code;if(!q.has(id))q.set(id,[i,o,h,l,c,v])}return q}
const V32=require("./macro_v32.cjs"),P32=require("./paper_v32.cjs");
const macro32=V32.create(V32.read("data/v32/macro.json"));
function save32(name,obj){fs.mkdirSync("data/v32",{recursive:true});const p="data/v32/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
function save34(name,obj){fs.mkdirSync("data/v34",{recursive:true});const p="data/v34/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
const V31=require("./growth_v31.cjs");
const annual31=V31.loadAnnual();
const rev33=V33.createRevenueArchive();
const V30=require("./strategy_v30.cjs");
const V29=require("./launch_v29.cjs");
const V28=require("./risk_v28.cjs");
const V27=require("./strategy_v27.cjs");
const fs=require("node:fs"),vm=require("node:vm"),{createFundamentals}=require("./fundamental_v19.cjs");
const read=(p,d={})=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,"utf8")):d;
const actions37=read("data/v37/actions.json",{complete:false,rows:[],status:{}});
const code=fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/)[1],s={console,setTimeout};vm.createContext(s);vm.runInContext(code,s);
const get=k=>vm.runInContext(k,s),modes=Object.keys(get("V26_RULES")),fund=createFundamentals();
const F={};for(const k of ["validRow","v26Raw","v26Score","v25Day","v25PureDays","v15Sim","v20Payoff","v25Context","features","buildDefense","buildContext","validChip","median","v24Valid"])F[k]=get(k);
function months(kind,cutoff=""){const dir="data/v12/"+kind,o={};if(fs.existsSync(dir))for(const f of fs.readdirSync(dir).filter(x=>/^\d{4}-\d{2}\.json$/.test(x)&&x.slice(0,7)>=cutoff.slice(0,7)).sort())Object.assign(o,read(dir+"/"+f));return o}
function add(book,rs,i){const q=new Map();for(const r of rs||[]){if(!F.validRow(r))continue;const [code,name,market,o,h,l,c,v]=r,id=market+":"+code;if(q.has(id))continue;const b=[i,o,h,l,c,v];q.set(id,b);if(!book.has(id))book.set(id,{code,name,market,bars:[],maBars:[]});const x=book.get(id);x.name=name;x.bars.push(b);if(x.bars.length>160)x.bars.shift();x.maBars.push(b);if(x.maBars.length>220)x.maBars.shift()}return q}
function save(name,obj){fs.mkdirSync("data/v31",{recursive:true});const p="data/v31/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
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
function daily27(book,i,dates,chips,snapshot,market,liveRisk=null,all=false){
 const result={};
 for(const mode of modes){
  const allRaw=[],rows=[],pool=[],counts={},reasons={},focus=[];
  for(const [id,x] of book){if(x.bars.at(-1)?.[0]===i)allRaw.push({id,name:x.name,raw:V27.raw(x,i,mode)})}
  const rankable=allRaw.filter(x=>x.raw?.liquid).sort((a,b)=>a.raw.ret-b.raw.ret),ranks=new Map();
  if(rankable.length>=500)for(let j=0;j<rankable.length;){let e=j+1;while(e<rankable.length&&rankable[e].raw.ret===rankable[j].raw.ret)e++;for(let k=j;k<e;k++)ranks.set(rankable[k].id,(j+e-1)/2/(rankable.length-1));j=e}
  for(const x of allRaw){const [m,code]=x.id.split(":"),chip=dates.slice(i-4,i+1).map(d=>chips[d]?.[m]?.[code]),risk=liveRisk?liveRisk.get(x.id)?.level||"gray":null,z=V27.assess(x.raw,ranks.get(x.id),snapshot[x.id],chip,market,mode,risk);
   count(counts,z.tier);if(z.known===8)count(counts,"complete");if(z.entry){count(counts,"entry");pool.push({...z,id:x.id,name:x.name,raw:x.raw})}for(const k of z.why)count(reasons,k);
   if(all)rows.push({...z,id:x.id,name:x.name,p:x.raw?.p??null});
   if(x.id==="上市:2412"&&book.get(x.id)?.bars.at(-1)?.[4]===132)focus.push({...z,p:132});
  }
  pool.sort((a,b)=>b.score-a.score||b.rank-a.rank||a.id.localeCompare(b.id));if(all)rows.sort((a,b)=>(b.score??-1)-(a.score??-1)||a.id.localeCompare(b.id));
  result[mode]={rows,pool,counts,reasons,focus,contexts:new Map(pool.map(x=>[x.id,x]))};
 }
 return {market,result};
}
function daily28(v27,book,i,dates,chips,official=null,all=false){
 const result={};
 const px=new Map(),getPx=id=>{if(!px.has(id)){const [m,code]=id.split(":"),chip=dates.slice(i-4,i+1).map(d=>chips[d]?.[m]?.[code]);px.set(id,V28.proxy(book.get(id),i,chip))}return px.get(id)};
 for(const m of modes){const a=v27.result[m],counts={},reasons={},pool=a.pool.filter(x=>getPx(x.id).level==="green"),rows=[];
  if(all)for(const x of a.rows){
   const p=getPx(x.id),o=official?.get(x.id),z=V28.combine(x,o,p);
   const row={...x,...z,why:[...x.why,...z.reasons]};rows.push(row);count(counts,row.risk);if(row.entry)count(counts,"entry");if(row.eligible)count(counts,"eligible");if(row.pending)count(counts,"pending");
   for(const k of row.why)count(reasons,k);
  }else{counts.entry=a.pool.length;counts.proxyPassed=pool.length;for(const x of a.pool)count(counts,"proxy_"+getPx(x.id).level)}
  result[m]={pool,rows,counts,reasons,contexts:new Map(pool.map(x=>[x.id,x]))};
 }return {market:v27.market,result};
}
function daily29(book,i,dates,chips,snapshot,market,official=null,all=false){
 const result={},px=new Map();
 for(const m of modes){const pool=[],watch=[],confirm=[],rows=[],counts={};
  for(const [id,x] of book){if(x.bars.at(-1)?.[0]!==i)continue;
   const st={...V29.stage(x,i,m),mode:m};count(counts,st.stage);
   if(!all&&!["watch","confirm"].includes(st.stage))continue;
   if(!px.has(id)){const [mk,code]=id.split(":");px.set(id,V28.proxy(x,i,dates.slice(i-4,i+1).map(d=>chips[d]?.[mk]?.[code])))}
   const g=V29.gate(st,snapshot[id],market,px.get(id),official?.get(id));const row={...st,...g,id,name:x.name};
   if(st.stage==="watch")watch.push({...row,raw:st,rank:0});if(st.stage==="confirm")confirm.push({id,level:st.level});
   if(g.entry){count(counts,"entry");pool.push({...row,raw:st,rank:0})}if(g.eligible)count(counts,"eligible");
   if(all)rows.push(row);
  }
  pool.sort((a,b)=>b.score-a.score||b.turnover-a.turnover||a.id.localeCompare(b.id));
  result[m]={pool,watch,confirm,rows,counts,contexts:new Map(pool.map(z=>[z.id,z]))};
 }return {market,result};
}
function datesFor(raw,closed,end,start){const dates=[],d=new Date(end+"T00:00:00Z");for(let j=0;j<1300;j++,d.setUTCDate(d.getUTCDate()-1)){const x=d.toISOString().slice(0,10);if(start&&x<start)break;if(d.getUTCDay()===0||d.getUTCDay()===6)continue;if(raw[x])dates.push(x);else if(!closed.has(x))break}return dates.reverse()}
async function main(){
 const live=process.argv.includes("--compare40-live")||process.argv.includes("--live")||process.argv.includes("--momentum-live"),p=read("data/v12/progress.json"),ctx=read("data/v07/context.json"),closed=new Set(p.closed||[]),book=new Map();
 if(process.argv.includes("--rank38")||process.argv.includes("--rank38-live"))return require("./recommend_v38.cjs").run({live:process.argv.includes("--rank38-live"),p,ctx,closed,book,read,months,datesFor,add,fund,annual:annual31,macro32,cfg:get("DEFAULTS")});
 if(process.argv.includes("--compare40")){
  const base=read("data/v39/backtest.json"),raw=months("quotes");
  const dates=datesFor(raw,closed,base.actualEnd).slice(-(base.days+base.warmup));
  const quotes=dates.map((d,i)=>q35(raw[d],i));
  V40.save("backtest",V40.report({dates,quotes},base));return;
 }
 if(process.argv.includes("--momentum")){
  const base=read("data/v36/backtest.json"),raw=months("quotes");
  if(!base.complete)throw Error("V3.6 incomplete");
  const dates=datesFor(raw,closed,base.actualEnd).slice(-(base.days+base.warmup));
  const quotes=dates.map((d,i)=>q35(raw[d],i));
  Momentum.save("backtest",Momentum.report({dates,quotes},base));return;
 }
 if(live){
  const current=read("data/v03/history.json"),annual=read("data/v11/history.json"),end=Object.keys(current.days||{}).sort().at(-1)||p.end;if(!end)throw Error("行情未取得");
  const cutoff=new Date(Date.parse(end)-460*86400000).toISOString().slice(0,10),raw=V37.adjustQuotes({...annual.days,...months("quotes",cutoff),...current.days},actions37.rows);
  for(const d of [...(current.closed||[]),...(annual.closed||[])])closed.add(d);
  const hist35=datesFor(raw,closed,end,cutoff).slice(-242),engine35=V35.create();let liveRS;
  for(let j=0;j<hist35.length;j++)liveRS=engine35.snapshot(q35(raw[hist35[j]],j),j,j===hist35.length-1);
  const dates=hist35.slice(-220),quotes=[];if(dates.length<65)throw Error("有效行情不足65日");
  if(process.argv.includes("--compare40-live")){
   const source={...annual.days,...months("quotes",cutoff),...current.days};
   V40.live(dates.map((d,j)=>add(book,source[d],j)),dates,book,current.complete===true&&ctx.date===end);return;
  }
  if(process.argv.includes("--momentum-live")){
   const rawLive={...annual.days,...months("quotes",cutoff),...current.days};
   Momentum.live(dates.map((d,j)=>add(book,rawLive[d],j)),dates,book,current.complete===true&&ctx.date===end);return;
  }
  for(let i=0;i<dates.length;i++)quotes.push(add(book,raw[dates[i]],i));const i=dates.length-1,q=quotes[i],chips=months("chips",cutoff);
  for(const [d,v] of Object.entries(ctx.chips||{}))for(const [m,rs] of Object.entries(v)) {chips[d]??={};chips[d][m]={...chips[d][m],...rs};}
  const features=[...book.values()].filter(x=>x.bars.at(-1)?.[0]===i).map(x=>F.features(x,i,false)).filter(Boolean);
  const c=F.buildContext({dates,latestFeatures:features},{...ctx,chips}),risk=F.buildDefense({dates,quotes,book},read("data/v08/risk.json",null),c);
  // Existing dated live snapshot can be used only for this exact date.
  const old=read("data/v12/live.json"),snap=old.date===end&&old.fundamentals?old.fundamentals:fund.snapshot(end,q,{});
  const market=daily(book,i,dates,chips,snap,risk.map,false).market,d=daily29(book,i,dates,chips,snap,market,risk.map,true);
  const byId={};for(const [id,x] of book){if(x.bars.at(-1)?.[0]!==i)continue;const series=annual31.series(id,end),f=snap[id]||{};byId[id]={id,name:x.name,p:x.bars.at(-1)[4],series,grade:V31.grade(series),roe:f.roe??null,debt:f.debt??null,pe:f.pe??null,pb:f.pb??null,fcf:f.fcf??null,modes:{}}}
  // Price research uses validated annual endpoint snapshots only; never today's price as year end.
  const priceArchive=new Map();for(let y=Number(end.slice(0,4))-11;y<Number(end.slice(0,4));y++){const z=read("data/v31/yearend/"+y+".json");if(z.year===y&&z.date?.startsWith(y+"-12-")&&z.rows)priceArchive.set(y,z);}
  for(const x of Object.values(byId)){x.priceSeries=[];for(let y=Number(end.slice(0,4))-11;y<Number(end.slice(0,4));y++)x.priceSeries.push({year:y,price:priceArchive.get(y)?.rows[x.id]??null});}
  const macro=macro32.assess(end,true),v34ById={},v37ById={},confirmed35={},sector37=V37.sectorMap(book,i,ctx.profiles);
  for(const m of modes){for(const x of d.result[m].rows){const row=byId[x.id];if(!row)continue;const factors=V30.factors(book.get(x.id),i,snap[x.id],market,end),growth=V31.evaluate(row.series,3,"both",.20),confirmed=x.entry&&V30.passes(factors,"either"),source=["confirm","watch"].includes(x.stage)&&V30.passes(factors,"either"),pass=confirmed&&growth.state==="pass";row.modes[m]={stage:x.stage,officialRisk:x.officialRisk,proxyRisk:x.proxyRisk,entry:pass,eligible:pass&&x.eligible};
    (confirmed35[x.id]??={})[m]=confirmed;const v34=source?V34.assess({...x,factors},row.series,macro):{score:null,tier:"reject",entry:false,hard:[],missing:["尚未通過V3.0技術與催化基準"],parts:null,growth:null};
    (v34ById[x.id]??={id:x.id,name:x.name,p:x.p,modes:{}}).modes[m]={...v34,stage:x.stage,officialRisk:x.officialRisk,proxyRisk:x.proxyRisk};
    const v37=source?V37.assess({...x,factors},v34,market,macro,sector37.get(x.id),m,{live:true}):{score:null,tier:"reject",entry:false,researchEntry:false,failed:["尚未通過V3.0確認基準"]};
    (v37ById[x.id]??={id:x.id,name:x.name,p:x.p,modes:{}}).modes[m]={...v37,stage:x.stage,officialRisk:x.officialRisk,proxyRisk:x.proxyRisk};
   }}
  const pools=Object.fromEntries(modes.map(m=>[m,d.result[m].pool.filter(x=>byId[x.id]?.modes[m]?.eligible&&macro.gate)]));
  const currentComplete=current.complete===true&&ctx.date===end;
  const localNow=new Date().toISOString();
  P32.freeze(end,localNow,macro,pools,currentComplete);
  const paper=P32.summarize({dates,quotes},get("DEFAULTS"));save32("paper",paper);
  save32("live",{engineVersion:32,date:end,complete:currentComplete,macro,counts:Object.fromEntries(modes.map(m=>[m,{before:d.result[m].pool.filter(x=>byId[x.id]?.modes[m]?.eligible).length,after:pools[m].length}])),paper,method:"V3.1候選＋官方風控綠燈＋總經綠燈＋已查核範圍內無新高關聯規則；未知不綠燈。政策僅聯邦公報台灣關稅／出口管制範圍，不推估個股曝險。"});
  const rr=V33.liveRevenue(read("data/v30/revenue.json"),ctx.profiles),exitRows=[];
  for(const [id,x] of book){if(x.maBars.at(-1)?.[0]!==i)continue;
   const [mk,code]=id.split(":"),latest=rr.forStock(id),arch=rev33.forStock(id,end),rev=latest.rev?{...latest.rev,priorYoY:arch?.period===latest.rev.period?arch.priorYoY:arch?.period&&new Date(Date.parse(arch.period+"-01")+32*86400000).toISOString().slice(0,7)===latest.rev.period?arch.yoy:null,high:arch?.period===latest.rev.period?arch.high:null}:arch;
   const cc=dates.slice(i-4,i+1).map(ds=>chips[ds]?.[mk]?.[code]);const ms={};
   for(const m of modes){const z=V33.assess(V33.price(x.maBars,m),{rev,peer:latest.peers,chip:cc,market,fund:snap[id]});ms[m]={risk:z.risk,hold:z.hold,coverage:z.coverage,action:z.action,why:z.why,missing:z.missing,ma:z.ma??null,sar:z.sar??null,atr:z.atr??null,ret20:z.ret20??null,dd:z.dd??null};}
   exitRows.push({id,name:x.name,p:x.maBars.at(-1)[4],rev,peer:latest.peers,pending:latest.pending,entry:byId[id]?.modes||{},modes:ms});
  }
  V33.save("live",{engineVersion:33,date:end,complete:currentComplete,revenueObservedAt:rr.observedAt,revenuePeriod:rr.period,market,rows:exitRows,method:"盤後訊號；最新官方營收快照觀測時間不是正式公告時間；同業為現行產業分類、同一月份至少5家已觀測公司，並非完整產業或未來資訊。未見資料不等於違規延遲、不自動下單。"});
  const exitMap=new Map(exitRows.map(x=>[x.id,x.modes]));for(const x of Object.values(v34ById))for(const m of modes)x.modes[m].exitAction=exitMap.get(x.id)?.[m]?.action||"unknown";
  for(const x of Object.values(v37ById))for(const m of modes)x.modes[m].exitAction=exitMap.get(x.id)?.[m]?.action||"unknown";
  save34("live",{engineVersion:34,date:end,complete:currentComplete,market,macro,limits:V34.PARAM,counts:Object.fromEntries(modes.map(m=>[m,Object.fromEntries(["strong","candidate","watch","reject"].map(k=>[k,Object.values(v34ById).filter(x=>x.modes[m]?.tier===k).length]))])),rows:Object.values(v34ById).filter(x=>modes.some(m=>x.modes[m]?.tier!=="reject")),method:"V3.0突破確認或接近突破觀察後採100分分級：確認30分、觀察22分；年度營收與EPS成長改為加減分；缺資料扣分、不直接淘汰。官方或代理紅橘燈、總體紅燈及重大政策事件仍一票否決；黃燈降低分數。強進場≥75、候選≥62、觀察≥50。接近突破只列觀察，不直接進場；每週期最多20檔，不為湊數強制選股；隔日價格重驗、盤後研究、不下單。"});
  const v35Rows=Object.values(v34ById).map(x=>{const rs=liveRS?.rows.get(x.id),ms={};for(const m of modes){const b=x.modes[m],z=V35.assess(rs,{...b,entry:b?.entry&&confirmed35[x.id]?.[m],hard:[...new Set([...(b?.hard||[]),...(["red","orange"].includes(b?.officialRisk)?["官方重大風險"]:[]),...(["red","orange"].includes(b?.proxyRisk)?["量價法人重大風險"]:[]),...(macro.risk==="red"?["總體風險紅燈"]:[]),...(macro.policyFlag?["重大政策事件待複核"]:[])])]},m);const {rank,excess,leader,resilient,vcp,overheat,trend,...rest}=z;ms[m]={...rest,stage:b?.stage,exitAction:b?.exitAction,selected:false}}return {id:x.id,name:x.name,p:x.p,rank:rs?.rank||{},excess:rs?.excess||{},leader:rs?.leader??null,resilient:rs?.resilient??null,vcp:rs?.vcp??null,overheat:rs?.overheat??null,trend:rs?.trend??null,modes:ms}});
  const counts35={};for(const m of modes){const eligible=v35Rows.filter(x=>x.modes[m].entry).sort((a,b)=>b.modes[m].score-a.modes[m].score||b.modes[m].rsScore-a.modes[m].rsScore||a.id.localeCompare(b.id));for(const x of eligible.slice(0,V35.PARAM.maxPerMode))x.modes[m].selected=true;counts35[m]={...Object.fromEntries(["strong","candidate","watch","reject"].map(k=>[k,v35Rows.filter(x=>x.modes[m].tier===k).length])),selected:Math.min(eligible.length,V35.PARAM.maxPerMode)};}
  save35("live",{engineVersion:35,date:end,complete:currentComplete,market,macro,benchmarks:liveRS?.market,coverage:liveRS?.coverage,warmup:hist35.length,limits:V35.PARAM,counts:counts35,rows:v35Rows,method:METHOD35+"盤後研究，不下單。"});console.log("V35 live",end,v35Rows.length,counts35);
  const unadjusted={...annual.days,...months("quotes",cutoff),...current.days};
  Momentum.live(dates.map((d,j)=>q35(unadjusted[d],j)),dates,book,currentComplete);
  V36.live(v35Rows,modes,book,fund.snapshot(end,q,{}),end,currentComplete);
  save37("live",{engineVersion:37,date:end,complete:currentComplete,formalDeployment:false,market,macro,limits:V37.PARAM,dataQuality:{officialCorporateActions:actions37.complete===true,corporateActionStatus:actions37.status,pointInTimeIndustry:false},counts:Object.fromEntries(modes.map(m=>[m,Object.fromEntries(["strong","candidate","watch","reject"].map(k=>[k,Object.values(v37ById).filter(x=>x.modes[m]?.tier===k).length]))])),rows:Object.values(v37ById).filter(x=>modes.some(m=>x.modes[m]?.tier!=="reject")),method:"V3.7研究版：確認突破、近期基本面催化、相對強度、量價法人代理綠燈、大盤狀態、強勢產業與V3.4品質底線均為不可互相補償的硬門檻；正式強進場另需官方風控綠燈。每週期最多10檔、同產業最多2檔、不強制湊數。目前尚未通過後25%、雙倍滑價與逐日產業分類完整性驗收，因此不取代V3.4、不下單。"});
  console.log("V33 live",end,exitRows.length);
  const rows=Object.values(byId);save("live",{engineVersion:31,date:end,complete:current.complete===true&&ctx.date===end,annual:annual31.files,progress:read("data/v31/progress.json"),priceProgress:read("data/v31/price-progress.json"),latestFiscal:V31.latestFiscalYear(end),rows,priceBasis:"未調整收盤價、未含息；只使用已完成曆年最後交易日，不足則未知。"});console.log("V31 live",end,rows.length,Object.fromEntries(["S","A","B","C","U","O"].map(g=>[g,rows.filter(x=>x.grade===g).length])));return;
 }
 if(!p.start||!p.end)throw Error("等待兩年行情");
 if(!annual31.files.length)throw Error("等待年度財報，不以空資料當零交易");
 if(!fund.archiveCount)throw Error("等待歷史財報，不以今日財報代替");
 const raw=V37.adjustQuotes(months("quotes"),actions37.rows),chips=months("chips"),dates=datesFor(raw,closed,p.end,p.contiguousFrom),quotes=[],base=[],d26={},d27={},d28={},d29={},d30={},d31={},d32={},d32macro={},d32base={},d34={},d35={},d36={},d37={},validation36={},rsEngine35=V35.create(),rsCoverage35=[],macroDays=[],markets33=[],watch29={},confirm29={},focus2412=[],launch2412=[];
 for(const m of modes){d26[m]=[];d27[m]=[];d28[m]=[];d29[m]=[];d31[m]=[];d32[m]=[];d32macro[m]=[];d32base[m]=[];d34[m]=[];d35[m]=[];d36[m]=Object.fromEntries(V36.groups.map(k=>[k,[]]));d37[m]=[];d30[m]=Object.fromEntries(V30.VARIANTS.map(k=>[k,[]]));watch29[m]=[];confirm29[m]=[]}
 const from=Math.max(220,dates.findIndex(x=>x>=p.start)),to=dates.length-1;if(from>to||dates[from]<p.start)throw Error("等待220日暖機");
 const coverage={};for(const m of modes)coverage[m]={};
 for(let i=0;i<dates.length;i++){const ds=dates[i],q=add(book,raw[ds],i);quotes.push(q);delete raw[ds];const rs35=rsEngine35.snapshot(q,i,i>=from-1);if(i<from-1)continue;rsCoverage35.push({date:ds,...rs35.coverage});
  const macro=macro32.assess(ds);macroDays.push(macro);
  const snap=fund.snapshot(ds,q,{}),d=daily(book,i,dates,chips,snap),v27=daily27(book,i,dates,chips,snap,d.market),v28=daily28(v27,book,i,dates,chips),v29=daily29(book,i,dates,chips,snap,d.market),sector37=V37.sectorMap(book,i,ctx.profiles);markets33[i]=d.market;
  for(const m of modes){const a=d.result[m];d26[m][i]=a;d27[m][i]=v27.result[m];d28[m][i]=v28.result[m];const a29=v29.result[m];if(i>=from&&q.has("上市:2412")){const x=book.get("上市:2412"),st={...V29.stage(x,i,m),mode:m},px=V28.proxy(x,i,dates.slice(i-4,i+1).map(d=>chips[d]?.["上市"]?.["2412"])),g=V29.gate(st,snap["上市:2412"],d.market,px);if(["base","watch","confirm","hot"].includes(st.stage))launch2412.push({date:ds,mode:m,p:st.p,stage:st.stage,entry:g.entry,why:g.why,level:st.level});}d29[m][i]={pool:a29.pool,contexts:a29.contexts};const addFactors=x=>({...x,factors:V30.factors(book.get(x.id),i,snap[x.id],d.market,ds)}),enriched=a29.pool.map(addFactors);for(const k of V30.VARIANTS){const pool=enriched.filter(x=>V30.passes(x.factors,k));d30[m][k][i]={pool,contexts:new Map(pool.map(x=>[x.id,x]))};}const pool31=enriched.filter(x=>V30.passes(x.factors,"either")&&V31.evaluate(annual31.series(x.id,ds),3,"both",.20).state==="pass");d31[m][i]={pool:pool31,contexts:new Map(pool31.map(x=>[x.id,x]))};const wrap=pool=>({pool,contexts:new Map(pool.map(x=>[x.id,x]))});d32[m][i]=wrap(V32.filter(pool31,macro));d32macro[m][i]=wrap(V32.filter(pool31,macro,false));d32base[m][i]=wrap(V32.filter(d30[m].either[i].pool,macro));const source34=[...enriched,...a29.watch.map(addFactors)].filter(x=>V30.passes(x.factors,"either")),scored34=source34.map(x=>({...x,v34:V34.assess(x,annual31.series(x.id,ds),macro)}));d34[m][i]=wrap(V34.select(scored34));const scored35=scored34.map(x=>({...x,v35:V35.assess(rs35.rows.get(x.id),x.v34,m)})),scored37=scored34.map(x=>({...x,v37:V37.assess(x,x.v34,d.market,macro,sector37.get(x.id),m)}));d35[m][i]=wrap(V35.select(scored35));d37[m][i]=wrap(V37.select(scored37));
   const by36=new Map(d35[m][i].pool.map(x=>[x.id,V36.features(book.get(x.id),snap[x.id],ds)]));
   const sets36=V36.split(d35[m][i].pool,m,id=>by36.get(id));
   for(const k of V36.groups)d36[m][k][i]={pool:sets36[k],missingCap:k==="A"?[...by36.values()].filter(x=>x.cap===null).length:0};
   for(const x of d30[m].either[i].pool){const g=V31.evaluate(annual31.series(x.id,ds),3,"both",.20);count(coverage[m],"growth_"+g.state);}for(const x of scored34)count(coverage[m],"v34_"+x.v34.tier);for(const x of scored37)count(coverage[m],"v37_"+x.v37.tier);watch29[m][i]={pool:a29.watch};confirm29[m][i]={pool:a29.confirm};for(const [k,v] of Object.entries(v28.result[m].counts))coverage[m][k]=(coverage[m][k]||0)+v}
  for(const m of modes)for(const z of v27.result[m].focus||[]){const px=V28.proxy(book.get("上市:2412"),i,dates.slice(i-4,i+1).map(d=>chips[d]?.["上市"]?.["2412"]));focus2412.push({date:ds,mode:m,price:132,score:z.score,known:z.known,entry:z.entry,why:z.why,proxy:px.level,proxyWhy:px.why,v28ProxyEntry:z.entry&&px.level==="green"});}
  base[i]=F.v25Day(book,i,null,null);if(i%25===0)console.log("V31 scan",i,dates.length,ds);
 }
 const db={quotes,dates},strategies={},validation32={},validation33={},validation34={},validation35={},validation37={},diagnostics={},research={},split=from+Math.floor((to-from+1)*.75),compact=x=>{const z={...x,...F.v20Payoff(x.tradeLog)};delete z.equity;delete z.tradeLog;delete z.positions;return z};
 for(const m of modes){
  const b=F.v25PureDays(base,m,"pull"),a=d26[m],v=d27[m],w=d28[m],rules=m.startsWith("long")?get("V12_LONG_RULES")[m]:null,cfg=get("DEFAULTS");
  const run=(source,daily,variant,l,h)=>F.v15Sim(db,source,m,"balance",l,h,cfg,rules,null,null,{daily,variant,mode:m});
  const runQuad=(l,h,diagnose=false)=>{
   const x=run(b,base,"pull",l,h),y=run(a,a,"adaptive26",l,h),z=V27.simulate(db,v,m,l,h,cfg),u=V27.simulate(db,w,m,l,h,cfg),t=V27.simulate(db,d29[m],m,l,h,cfg),u30=V27.simulate(db,d30[m].either,m,l,h,cfg),u31=V27.simulate(db,d31[m],m,l,h,cfg);
   if(diagnose)diagnostics[m]={v26:V27.attribution(y.tradeLog,a,db),v27:V27.attribution(z.tradeLog,v,db),v28:V27.attribution(u.tradeLog,w,db)};
   return {v25:compact(x),v26:compact(y),v27:compact(z),v28:compact(u),v29:compact(t),v30:compact(u30),v31:compact(u31),signals:Object.fromEntries(Object.entries({v25:b,v26:a,v27:v,v28:w,v29:d29[m],v30:d30[m].either,v31:d31[m],watch29:watch29[m],confirm29:confirm29[m]}).map(([k,d])=>[k,V29.outcomes(db,d,m,l,h)]))};
  };
  strategies[m]={...runQuad(from,to,true),early:split>from?runQuad(from,split-1):null,late:split<=to?runQuad(split,to):null};
  const cut1=from+Math.floor((to-from+1)*.5),cut2=split;
  const sim=(d,l,h,c=cfg)=>compact(V27.simulate(db,d,m,l,h,c));
  const compare=(l,h)=>({v31:sim(d31[m],l,h),v32:sim(d32[m],l,h),macroOnly:sim(d32macro[m],l,h),v30:sim(d30[m].either,l,h),v30macro:sim(d32base[m],l,h),stress:sim(d32[m],l,h,{...cfg,slip:cfg.slip*2}),benchmark:V32.benchmark(db,l,h,cfg),random:V32.randomBasket(db,l,h,cfg),prior:{v25:compact(run(b,base,"pull",l,h)),v26:compact(run(a,a,"adaptive26",l,h)),v27:sim(v,l,h),v28:sim(w,l,h),v29:sim(d29[m],l,h)}});
  validation32[m]={full:compare(from,to),train:compare(from,cut1-1),validation:compare(cut1,cut2-1),test:compare(cut2,to)};
  const overlay=V33.createOverlay(db,markets33,chips,fund,rev33,m);
  const exitSim=(d,l,h,c=cfg)=>compact(V27.simulate(db,d,m,l,h,c,1e6,overlay));
  const pair33=(l,h,prior)=>({baseline30:prior.v30,baseline31:prior.v31,baseline32:prior.v32,v33on30:exitSim(d30[m].either,l,h),v33on31:exitSim(d31[m],l,h),v33on32:exitSim(d32[m],l,h),stress30:exitSim(d30[m].either,l,h,{...cfg,slip:cfg.slip*2}),prior:prior.prior});
  validation33[m]={full:pair33(from,to,validation32[m].full),test:pair33(cut2,to,validation32[m].test)};
  const count34=(l,h)=>{const z={signals:0,strong:0,candidate:0};for(let j=l;j<=h;j++)for(const x of d34[m][j]?.pool||[]){z.signals++;count(z,x.v34?.tier||"candidate")}return z};
  const pair34=(l,h)=>({baseline30:sim(d30[m].either,l,h),v34:sim(d34[m],l,h),v34Exit:exitSim(d34[m],l,h),stress34:exitSim(d34[m],l,h,{...cfg,slip:cfg.slip*2}),counts:count34(l,h)});
  validation34[m]={full:pair34(from,to),test:pair34(cut2,to)};
  const pair35=(l,h,period)=>{const p34=validation34[m][period],p33=validation33[m][period],p32=validation32[m][period];return {...p32.prior,v30:p34.baseline30,v31:p33.baseline31,v32:p33.baseline32,v33on30:p33.v33on30,v33on31:p33.v33on31,v33on32:p33.v33on32,v34:p34.v34,v34Exit:p34.v34Exit,v35:sim(d35[m],l,h),v35Exit:exitSim(d35[m],l,h),stress35:exitSim(d35[m],l,h,{...cfg,slip:cfg.slip*2}),benchmark:p32.benchmark}};
  validation35[m]={full:pair35(from,to,"full"),test:pair35(cut2,to,"test")};console.log("V35",m,validation35[m].full.v35Exit.pnl,validation35[m].full.v35Exit.trades,validation35[m].test.v35Exit.pnl);
  const count37=(l,h)=>{const z={signals:0,strong:0,candidate:0};for(let j=l;j<=h;j++)for(const x of d37[m][j]?.pool||[]){z.signals++;count(z,x.v37?.tier||"candidate")}return z};
  const pair37=(l,h)=>({v34Exit:exitSim(d34[m],l,h),v37:sim(d37[m],l,h),v37Exit:exitSim(d37[m],l,h),stress37:exitSim(d37[m],l,h,{...cfg,slip:cfg.slip*2}),counts:count37(l,h)});
  validation37[m]={full:pair37(from,to),test:pair37(cut2,to)};
  validation37[m].approval=V37.approval(validation37[m].full.v37Exit,validation37[m].test.v37Exit,validation37[m].full.stress37,{officialActions:actions37.complete===true,pointInTimeIndustry:false});
  console.log("V33",m,validation33[m].full.baseline30.pnl,validation33[m].full.v33on30.pnl,validation33[m].full.v33on30.trades);

  function compare36(l,h,period){
   const v=validation35[m][period],groups={},stress={},coverage={signals:0,missingCap:0};
   for(let j=l-1;j<h;j++){const a=d36[m].A[j];coverage.signals+=a.pool.length;coverage.missingCap+=a.missingCap;}
   for(const k of V36.groups){
    const days=d36[m][k];groups[k]=exitSim(days,l,h);stress[k]=exitSim(days,l,h,{...cfg,slip:2*cfg.slip});
   }
   for(const key of ['pnl','trades','win','dd','payoffRatio'])if(groups.A[key]!==v.v35Exit[key])throw Error('V3.6 A baseline mismatch '+m+'/'+period+'/'+key);
   return {groups,stress,coverage,versions:v};
  }
  validation36[m]={full:compare36(from,to,'full'),test:compare36(cut2,to,'test')};
  const train={},holdout={};for(const k of V30.VARIANTS){train[k]=compact(V27.simulate(db,d30[m][k],m,from,split-1,cfg));holdout[k]=compact(V27.simulate(db,d30[m][k],m,split,to,cfg));}
  const selected=V30.choose(train);research[m]={train,holdout,selected,selectionRule:"前75%：平倉至少10筆、淨益>0、最大回撤不超過20%；按淨益排序。後25%不參與選擇；未合格不選。固定V3.0 either 並不自動替換。"};
  console.log(m,strategies[m].v25.pnl,strategies[m].v26.pnl,strategies[m].v27.pnl,strategies[m].v27.trades,strategies[m].v28.pnl,strategies[m].v28.trades);
 }
 V33.save("backtest",{engineVersion:33,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,days:to-from+1,split:dates[split],revenueArchiveCount:rev33.count,chipComplete:p.complete===true,strategies:validation33,parameters:V33.PARAM,assumptions:get("DEFAULTS"),method:"固定V3.3出場覆蓋；同一V3.0/V3.1/V3.2進場候選、原V2.7成本與資金模型，原ATR／目標／到期優先；SAR偏空+雙日跌破週期線且回撤或弱收盤則次日開盤出場；過熱轉弱或多項風險且有浮盈時最多一次減半，剩餘部位移動停損不下調。完整平倉才計交易勝率及盈虧比；總盈虧含期末未平倉按扣費收盤估值；零交易非有效驗證。月營收保守可用日早於訊號日，非真實公告時刻且可能重編；法人缺漏標未知；不使用今日產業、觀測延遲或當前營收於歷史；同業僅現況預警。未還原報價、跳空及流動性限制，非成交承諾；完整及後25%各重置100萬，歷史曾研究非真正盲測。雙倍滑價壓力測試。"});
 save35("backtest",{engineVersion:35,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,days:to-from+1,split:dates[split],warmup:from,rsCoverage:rsCoverage35,chipComplete:p.complete===true,limits:V35.PARAM,strategies:validation35,assumptions:get("DEFAULTS"),method:METHOD35+"同期各100萬本金／原費稅滑價及V2.7執行模型，V3.5原出場及V3.3智慧出場分別比較；後25%重置本金、雙倍滑價壓測。零交易不算驗證成功，歷史已研究過非真正盲測；缺歷史官方逐日風控、籌碼、還原價格，無法承諾成交或獲利；不下單。"});
 V36.save("backtest",{start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,days:to-from+1,split:dates[split],warmup:from,chipComplete:p.complete===true,strategies:validation36,assumptions:get("DEFAULTS"),capital:1000000});
 save37("backtest",{engineVersion:37,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,days:to-from+1,split:dates[split],chipComplete:p.complete===true,formalDeployment:false,limits:V37.PARAM,dataQuality:{officialCorporateActions:actions37.complete===true,corporateActionStatus:actions37.status,pointInTimeIndustry:false,officialHistoricalRisk:false},strategies:validation37,approved:Object.values(validation37).every(x=>x.approval.approved),assumptions:get("DEFAULTS"),method:"V3.7研究版；V3.4分數只作排序，確認突破、近期基本面、相對強度、量價法人代理、大盤綠燈與各週期廣度、強勢產業均為硬門檻；每週期最多10檔、同產業最多2檔、不湊數。行情先以官方除權息前收盤／參考價比率還原OHLC；來源缺漏即標記不完整。歷史產業使用目前官方分類作研究代理，非逐日分類；官方風控歷史缺漏以量價代理，不冒充完整。完整期、後25%、V3.3智慧出場與雙倍滑價共同驗收；任一資料品質或績效門檻未過即不取代V3.4，不下單。"});
 save34("backtest",{engineVersion:34,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,days:to-from+1,split:dates[split],chipComplete:p.complete===true,limits:V34.PARAM,strategies:validation34,assumptions:get("DEFAULTS"),method:"V3.4以V3.0突破確認作為可進場基準，V2.9接近突破僅列觀察；確認30分、觀察22分。年度營收與EPS由三年雙20%全通過改為0–32分，基本面與相對強度18分，已確認風控10分，總經10分。缺資料扣分；官方或代理紅橘燈、總經紅燈、重大政策事件仍否決；隔日開盤價格重驗。強進場≥75、候選≥62、觀察≥50，每週期每日最多20檔，不強制湊數。同期間比較V3.0、V3.4原出場、V3.4加V3.3智慧出場與雙倍滑價；後25%另列。歷史曾研究，非真正盲測；不下單。"});
 save32("backtest",{engineVersion:32,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,days:to-from+1,split1:dates[from+Math.floor((to-from+1)*.5)],split2:dates[split],macroCoverage:Object.fromEntries(["green","yellow","red","unknown"].map(k=>[k,macroDays.filter(x=>x.risk===k).length])),policyKnown:macroDays.filter(x=>x.policyCovered).length,policyFlagged:macroDays.filter(x=>x.policyFlag===true).length,strategies:validation32,method:"固定V3.1候選＋總經綠燈＋聯邦公報限定政策檢索無高關聯規則；缺資料不交易。宏觀門檻預先固定，FRED修訂後歷史序列保守延遲2–8日，非真正逐時點版本；政策依美國公報出版日延遲2日，並非完整政策或最早公告。50/25/25分段各重設100萬；過去行情曾被研究，不稱真正樣本外；前瞻訊號另留存。0050及固定種子五檔等權買持對照未還原價，疑似分割或缺漏不比較；雙倍滑價壓力測試。無任何自動下單。"});
 save("backtest",{engineVersion:31,start:p.start,end:p.end,actualFrom:dates[from],actualEnd:dates[to],days:to-from+1,splitDate:dates[split],complete:p.quoteComplete===true&&dates[from]===dates.find(x=>x>=p.start)&&dates[to]===p.end,chipComplete:p.complete===true,fundamentalArchive:read("data/v19/progress.json"),annualArchive:annual31.files,annualProgress:read("data/v31/progress.json"),coverage,strategies,research,diagnostics,focus2412,launch2412,rules:V27.RULES,launchRules:V29.PARAM,assumptions:get("DEFAULTS"),method:"V3.1固定策略：V3.0代理確認＋當日可用最近3個完整年度之連續營收及EPS年增率均至少20%（需4年正值）；缺漏不進場。用MOPS年度累計財報保守延遲120天，可能重編，不是精確歷史公告日；跨市場身分不補值。5年及10年一鍵研究篩選不等於回測固定規則。沿用V2.7執行模型、同期間重跑。V3.0 固定策略：V2.9 確認＋至少一項歷史代理（近期營收年增10%／近期EPS成長15%，或20日報酬超市場中位數2百分點）；共四個預先定義研究組合。重大公告與題材歷史原始快照不足，實際公告不參與兩年交易回測，只使用當時財報保守可用日及報酬代理，不聲稱公告策略已完成回測。前75%篩參數、後25%檢驗，期間已被既有版本研究過，非真正未曾看過的樣本。V2.9獨立整理／起漲偵測，確認後另過基本面、廣度35%、ATR與歷史風控代理；沿用V2.7資金與出場。訊號準確率：同股每持有期只計一次，以訊號收盤為基準，在5/15/60/120日內先達+3/6/12/18%（先跌2/4/6/8%則失敗）；假突破代理率：前5日先跌達該門檻，非舊版實際壓力線跌破；缺後續行情或期末不足持有期排除分母。非交易勝率。原始預警與原始突破另列。同期100萬；同區間100萬元；V2.5、V2.6、V2.7原規則重跑；V2.8僅在V2.7上新增歷史量價／法人方向風險代理門檻，使用相同出場與資金配置，比較風控增量。歷史官方注意、處置、融資等完整時點資料缺失，不能把現有官方綠燈套回兩年前。V2.7每筆初始風險0.75%、總部位初始風險3.5%（跳空可能超過）；V2.5／V2.6沿用原1.2%平衡規則。收盤訊號隔日開盤、同費稅滑價、不含股息；歷史法人及官方風控缺漏不冒充完整，量價風控代理。前75%後25%各自重設本金，歷史已被看過，非獨立樣本；不自動以回測排名切換策略。"});
}
main().catch(e=>{console.error(e);process.exitCode=1});
