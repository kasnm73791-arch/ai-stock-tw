// V1.2 independent annual-style runner, monthly source shards.
const fs=require("node:fs"),vm=require("node:vm");
const fundamentals=require("./fundamental_v19.cjs").createFundamentals();
const read=(p,def)=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,"utf8")):def;
const sandbox={setTimeout,console};
const script=fs.readFileSync("index.html","utf8").match(/<script>([\s\S]*?)<\/script>/);
if(!script)throw Error("Engine missing");
vm.createContext(sandbox);vm.runInContext(script[1],sandbox);
const fn=s=>vm.runInContext(s,sandbox);
function loadMonths(kind,from=null){const dir="data/v12/"+kind,out={};if(fs.existsSync(dir))for(const f of fs.readdirSync(dir).filter(f=>/^\d{4}-\d{2}\.json$/.test(f)&&(!from||f.slice(0,7)>=from.slice(0,7))).sort())Object.assign(out,read(dir+"/"+f,{}));return out}
function addDay(book,rows,i){
 const map=new Map(),changed=[],valid=fn("validRow");
 for(const r of rows){if(!valid(r))continue;const [code,name,market,o,h,l,c,v]=r,id=market+":"+code;if(map.has(id))continue;
  const bar=[i,o,h,l,c,v];map.set(id,bar);
  let x=book.get(id);if(!x){x={code,name,market,bars:[],maBars:[]};book.set(id,x)}
  x.name=name;x.bars.push(bar);if(x.bars.length>160)x.bars.shift();x.maBars.push(bar);if(x.maBars.length>220)x.maBars.shift();changed.push(x);
 }return {map,changed};
}
function save(name,obj){fs.mkdirSync("data/v12",{recursive:true});fs.writeFileSync("data/v12/"+name+".tmp",JSON.stringify(obj)+"\n");fs.renameSync("data/v12/"+name+".tmp","data/v12/"+name+".json")}
async function live(){
 const raw=read("data/v03/history.json",{}),ctx=read("data/v07/context.json",{}),risk=read("data/v08/risk.json",null),old=read("data/v10/chips.json",{}),book=new Map();
 const date=Object.keys(raw.days||{}).sort().at(-1),annual=read("data/v11/history.json",{}),p=read("data/v12/progress.json",{});
 if(!raw.complete||!date||ctx.date!==date)throw Error("Long scan awaits matching daily history and profile");
 const cutoff=new Date(Date.parse(date+"T00:00:00Z")-450*86400000).toISOString().slice(0,10),source={...annual.days,...loadMonths("quotes",cutoff),...raw.days},closed=new Set([...(raw.closed||[]),...(annual.closed||[]),...(p.closed||[])]),dates=[];
 const cursor=new Date(date+"T00:00:00Z");
 for(let j=0;j<450&&dates.length<220;j++,cursor.setUTCDate(cursor.getUTCDate()-1)){if(cursor.getUTCDay()===0||cursor.getUTCDay()===6)continue;const ds=cursor.toISOString().slice(0,10);if(source[ds])dates.push(ds);else if(!closed.has(ds))break}
 dates.reverse();if(dates.length<150)throw Error("Long scan awaits 150 contiguous quote days");
 let q;for(let i=0;i<dates.length;i++)q=addDay(book,source[dates[i]],i).map;
 const chips={...loadMonths("chips",cutoff)};for(const layer of [old.chips||{},ctx.chips||{}])for(const [d,v] of Object.entries(layer))chips[d]={...chips[d],...v};
 const d=fn("v12LongUniverse")(dates.length-1,dates,book,ctx.profiles,chips);
 const latestFeatures=[...book.values()].filter(x=>x.bars.at(-1)?.[0]===dates.length-1).map(x=>fn("features")(x,dates.length-1,false)).filter(Boolean);
 const def=fn("buildDefense")({dates,quotes:[q],book},risk,fn("buildContext")({dates,latestFeatures},{...ctx,chips}));
 const momentum=fn("v20Universe")(book,dates.length-1),names=fn("INDUSTRIES"),f19=fundamentals.snapshot(date,q,ctx.profiles);
 const rows=d.rows.filter(x=>x.trend).map(x=>{
  const risk=def.map.get(x.id)?.level||"gray",b=book.get(x.id).bars.slice(-15),atr=b.slice(1).reduce((sum,q,j)=>sum+Math.max(q[2]-q[3],Math.abs(q[2]-b[j][4]),Math.abs(q[3]-b[j][4])),0)/14;
  const why=[];if(!d.marketOK||!d.adequate)why.push("大盤偏弱或資料不足");if(!x.sectorStrong||!x.chipStrong)why.push("三訊號未齊");if(risk==="red"||risk==="gray")why.push("紅燈或風險資料不足");if(x.p/x.m60-1>.15)why.push("乖離過大");if(!Number.isFinite(atr)||atr<=0||atr*2.5/x.p>.08)why.push("ATR波動風險過大");
  const gate=fn("v15EntryGate"),meta={atr,industry:x.industry,ma:x.m60,red:risk==="red"||risk==="gray"};
  const v15=Object.fromEntries(["attack","balance","guard"].map(k=>[k,x.sectorStrong&&x.chipStrong&&gate(meta,x.p,x.p,"long60",k,d.adequate?d.marketOK:null)!==null]));
  const structure=fn("v16Structure")(book.get(x.id).bars),v16=Object.fromEntries(Object.entries(v15).map(([k,pass])=>[k,pass&&fn("v16Gate")(structure,"full16")]));
  const v17=Object.fromEntries(Object.entries(v15).map(([k,pass])=>[k,pass&&fn("v17Gate")(structure,"long60",d.adequate?d.marketOK:null)]));
  const action=fn("v18Action")(book.get(x.id).bars),v18=Object.fromEntries(Object.entries(v17).map(([k,pass])=>[k,pass&&fn("v18Gate")(action,"long60",d.adequate?d.marketOK:null,x.p,gate(meta,x.p,x.p,"long60",k,d.adequate?d.marketOK:null))]));
  const fundamental=f19[x.id],v19=Object.fromEntries(Object.entries(v17).map(([k,pass])=>[k,pass&&fn("v19Price")(action,"long60",x.p)&&fn("v19Gate")(fundamental,"long60",k)]));
  const m=momentum.get(x.id),v20=Object.fromEntries(Object.entries(v19).map(([k,pass])=>[k,pass&&fn("v20Gate")(m,fundamental,"long60",k,date,x.p)]));
  return {...x,action,v18,v19,v20,momentum:m,fundamental,industryName:names[x.industry]||"未分類",risk,v15,v16,v17,structure,v14:{ok:why.length===0,why,atr,referenceStop:x.p*(1-Math.max(.04,atr*2.5/x.p))}};
 }).sort((a,b)=>Number(b.sectorStrong&&b.chipStrong&&b.risk!=="red")-Number(a.sectorStrong&&a.chipStrong&&a.risk!=="red")||b.turnover-a.turnover);
 const current=fn("v11Day")(dates.length-1,dates,latestFeatures,[],book,ctx.profiles,chips,new Map()),momentumCandidates=[];
 for(const x of current.v20Pool||[]){const m=current.v20Meta.get(x.id),f=f19[x.id],a=m.action,price=q.get(x.id)?.[4],risk=def.map.get(x.id)?.level;
  const pass=(mode,k)=>risk!=="red"&&risk!=="gray"&&fn("v15EntryGate")(m,price,price,mode,k,current.marketOK)!==null&&fn("v17Gate")(m.structure,mode,current.marketOK,price)&&fn("v19Price")(a,mode,price)&&fn("v19Gate")(f,mode,k)&&fn("v20Gate")(m.momentum,f,mode,k,date,price);
  const styles=["attack","balance","guard"],labels={attack:"進攻",balance:"平衡",guard:"防禦"},short=styles.filter(k=>pass("short",k)).map(k=>labels[k]),swing=styles.filter(k=>pass("swing",k)).map(k=>labels[k]);
  if(short.length||swing.length)momentumCandidates.push({...x,p:price,rank:m.momentum.rank,label:fn("v20Label")(m.momentum,f,date),short,swing});
 }
 const patternCandidates=[];
 for(const x of current.v21Watch||[]){const m=current.v21Meta.get(x.id),f=f19[x.id],price=q.get(x.id)?.[4],risk=def.map.get(x.id)?.level||"gray",p=m.pattern;
  const frac=(mode,k)=>fn("v15EntryGate")({...m,red:m.red||risk==="red"||risk==="gray"},price,price,mode,k,current.marketOK);
  const styles=["attack","balance","guard"],passed=[];
  for(const mode of ["short","swing"])for(const k of styles){const fraction=frac(mode,k);
    if(fraction!==null&&fn("v17Gate")(m.structure,mode,current.marketOK,price)&&fn("v19Price")(m.action,mode,price)&&fn("v19Gate")(f,mode,k)&&fn("v21Gate")(p,m.momentum,mode,k,price,fraction))passed.push((mode==="short"?"短":"波")+({attack:"進攻",balance:"平衡",guard:"防禦"})[k]);
  }
  const rr=fn("v21RR")(p,price,frac("swing","balance"));
  patternCandidates.push({...x,...p,rr,status:passed.length?passed.join("／"):!p.breakout?"蓄勢觀察":!fn("v19Score")(f,"swing")?.core?"突破觀察／財報不足":"突破觀察／風控未過"});
 }
 // Include long-only candidates with completed weekly alignment and 60/120 same entry rules.
 for(const x of rows){const p=fn("v21Pattern")(book.get(x.id)?.bars,dates),m=x.momentum;if(!p?.breakout||!p.weekly||!m||!x.sectorStrong||!x.chipStrong)continue;
  const meta={atr:x.v14.atr,industry:x.industry,ma:x.m60,red:x.risk==="red"||x.risk==="gray"},styles=["attack","balance","guard"],passed=styles.filter(k=>{const fr=fn("v15EntryGate")(meta,x.p,x.p,"long60",k,d.adequate?d.marketOK:null);return x.v19[k]&&fr!==null&&fn("v21Gate")(p,m,"long60",k,x.p,fr)});
  if(passed.length){const found=patternCandidates.find(z=>z.id===x.id),label="長"+passed.map(k=>({attack:"進攻",balance:"平衡",guard:"防禦"})[k]).join("／");if(found)found.status+="／"+label;else patternCandidates.push({id:x.id,name:x.name,...p,rr:fn("v21RR")(p,x.p,fn("v15EntryGate")(meta,x.p,x.p,"long60","balance",d.adequate?d.marketOK:null)),status:label});}
 }
 patternCandidates.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 // Use the same previous-close model as historical simulation, using today's close
 // only as a reference for the next executable open. Missing data never passes.
 const longCurrent=fn("v12LongDay")(dates.length-1,dates,book,ctx.profiles,chips,{}),v22List=new Map();
 for(const [mode,day] of [["short",current],["swing",current],["long60",longCurrent],["long120",longCurrent]]){
  for(const x of day.v22Pool||[]){const f=day.v22Meta.get(x.id),c=f.v22,p=q.get(x.id)?.[4],risk=def.map.get(x.id)?.level||"gray";
   if(!Number.isFinite(p))continue;
   const meta={...f,fundamental:f19[x.id],red:f.red||risk==="red"||risk==="gray"},passed=[];
   for(const [style,key] of [["attack","attack22"],["balance","balance22"],["guard","guard22"]]){
    const fraction=fn("v15EntryGate")(meta,p,p,mode,style,day.marketOK);
    const route=fn("v22Entry")({...meta,config22:fn("v22Config")(key)},mode,style,day.marketOK,date,p,fraction);
    if(route)passed.push(({short:"短",swing:"波",long60:"長60",long120:"長120"})[mode]+({attack:"攻",balance:"衡",guard:"守"})[style]+"："+route.route);
   }
   if(!c&&!passed.length)continue;
   const row=v22List.get(x.id)||{id:x.id,name:x.name,p,kind:c?.kind||null,level:c?.level??null,stages:c?.stages||[],invalidated:!!c?.invalidated,anchorDate:c?.anchorDate||null,baseline:false,passed:[]};
   row.baseline||=passed.some(z=>z.includes("營收代理")||z.includes("V2.0動能"));row.passed.push(...passed);v22List.set(x.id,row);
  }
 }
 const v22Candidates=[...v22List.values()].map(x=>({...x,status:x.invalidated?"突破失效／觀察":x.passed.length?x.passed.join("／"):"盤後觀察／入場條件未通過"})).sort((a,b)=>b.passed.length-a.passed.length||b.stages.length-a.stages.length||a.id.localeCompare(b.id));

 // All current stocks with valid continuous OHLCV can be observations. Only the
 // prior V2.2 universe with fundamentals and risk checks can be a strategy candidate.
 const causeList=new Map(),styles24=["attack","balance","guard"];
 for(const [id,x] of book){if(x.bars.at(-1)?.[0]!==dates.length-1)continue;
  const c=fn("v24Context")(x,dates);if(!c||!(c.distribution||c.release||c.near&&c.score>=55))continue;
  causeList.set(id,{id,name:x.name,p:x.bars.at(-1)[4],...c,passed:[]});
 }
 for(const [mode,day] of [["short",current],["swing",current],["long60",longCurrent],["long120",longCurrent]])for(const x of day.v22Pool||[]){
  const f=day.v22Meta.get(x.id),c=f.cause24,p=q.get(x.id)?.[4],risk=def.map.get(x.id)?.level||"gray";if(!c||!Number.isFinite(p))continue;
  for(const style of styles24){const meta={...f,fundamental:f19[x.id],red:f.red||risk==="red"||risk==="gray",config22:fn("v22Config")(style+"22")},fraction=fn("v15EntryGate")(meta,p,p,mode,style,day.marketOK);
   const route=fn("v22Entry")(meta,mode,style,day.marketOK,date,p,fraction);if(!fn("v24Gate")(c,style,p)||!route)continue;
   const row=causeList.get(x.id)||{id:x.id,name:x.name,p,...c,passed:[]};Object.assign(row,c);row.passed.push(({short:"短",swing:"波",long60:"長60",long120:"長120"})[mode]+({attack:"攻",balance:"衡",guard:"守"})[style]+"／"+(route.route==="營收代理"?"營收代理":"基本面"));causeList.set(x.id,row);
  }
 }
 const cause24Candidates=[...causeList.values()].sort((a,b)=>b.passed.length-a.passed.length||Number(b.release)-Number(a.release)||b.score-a.score||a.id.localeCompare(b.id));
 const maLive=fn("v25Day")(book,dates.length-1,current,longCurrent);
 const ma25Live={days:dates.length,known:maLive.known,scanned:maLive.scanned,rows:[...maLive.contexts.entries()].filter(([id,x])=>x.cross||Object.values(x.triggers).some(t=>t.signal)).map(([id,x])=>({id,name:book.get(id).name,...x})).sort((a,b)=>b.turnover-a.turnover)};
 save("live",{version:12,engineVersion:25,ma25Live,cause24Candidates,v22Candidates,patternCandidates,momentumCandidates,date,fundamentals:f19,momentum:Object.fromEntries(momentum),v20Counts:Object.fromEntries(["attack","balance","guard"].map(k=>[k,rows.filter(x=>x.v20[k]).length])),v19Counts:Object.fromEntries(["attack","balance","guard"].map(k=>[k,rows.filter(x=>x.v19[k]).length])),v18Counts:Object.fromEntries(["attack","balance","guard"].map(k=>[k,rows.filter(x=>x.v18[k]).length])),v17Counts:Object.fromEntries(["attack","balance","guard"].map(k=>[k,rows.filter(x=>x.v17[k]).length])),v16Counts:Object.fromEntries(["attack","balance","guard"].map(k=>[k,rows.filter(x=>x.v16[k]).length])),v15Counts:Object.fromEntries(["attack","balance","guard"].map(k=>[k,rows.filter(x=>x.v15[k]).length])),v14Count:rows.filter(x=>x.v14.ok).length,total:rows.length,triple:rows.filter(x=>x.sectorStrong&&x.chipStrong&&x.risk!=="red").length,marketOK:d.marketOK,coverage:d.coverage,rows:rows.slice(0,100)});
 console.log("Long live scan",date,rows.length);
}
async function main(){
 if(process.argv.includes("--live"))return live();
 const p=read("data/v12/progress.json",null);if(!p)throw Error("Archive pending");
 const raw=loadMonths("quotes"),chips=loadMonths("chips"),context=read("data/v07/context.json",{}),closed=new Set(p.closed||[]),dates=[];
 // Never bridge unverified trading-day gaps.
 const d=new Date(p.end+"T00:00:00Z");
 for(let k=0;k<2300;k++,d.setUTCDate(d.getUTCDate()-1)){
  const ds=d.toISOString().slice(0,10);if(p.contiguousFrom&&ds<p.contiguousFrom)break;
  if(d.getUTCDay()===0||d.getUTCDay()===6)continue;
  if(raw[ds])dates.push(ds);else if(!closed.has(ds))break;
 }
 dates.reverse();if(dates.length<152){console.log("Not enough contiguous quote days for 150-day warmup");return}
 const book=new Map(),quotes=[],daily=[],longDays=[],maDays=[],watch=new Map(),prevLong={},feature=fn("features"),alertFn=fn("summarizeAlerts"),shortFn=fn("v11Day"),longFn=fn("v12LongDay");
 let previousAlerts=[];
 const first=Math.max(150,dates.findIndex(x=>x>=p.start)),scanStart=Math.max(59,first-21);
 for(let i=0;i<dates.length;i++){
  const ds=dates[i],x=addDay(book,raw[ds],i);quotes.push(x.map);delete raw[ds];
  if(i<scanStart)continue;
  const features=x.changed.map(item=>feature(item,i,true)).filter(Boolean),alerts=alertFn(features,previousAlerts);previousAlerts=alerts;
  daily[i]=shortFn(i,dates,features,alerts,book,context.profiles,chips,watch);
  longDays[i]=longFn(i,dates,book,context.profiles,chips,prevLong);
  if(fundamentals.archiveCount){const snap=fundamentals.snapshot(ds,x.map,context.profiles);for(const day of [daily[i],longDays[i]])for(const meta of [day?.v15Meta,day?.v20Meta,day?.v21Meta,day?.v22Meta])for(const [id,f] of meta||[])f.fundamental=snap[id]}
  if(i>=219)maDays[i]=fn("v25Day")(book,i,daily[i],longDays[i]);
  if(i%50===0)console.log("V12 scan",i,dates.length,ds);
 }
 const report=fn("v12SimReport")({dates,quotes},daily,longDays,p.start,p.end,p.quoteComplete,maDays);
 report.archive={targetYears:p.targetYears,quoteDays:p.quoteDays,chipDays:p.chipDays,warmup:p.warmup,warmupTarget:p.warmupTarget||150,chipWarmup:p.chipWarmup,complete:p.complete,contiguousFrom:p.contiguousFrom};
 report.fundamentalArchive=read("data/v19/progress.json",{});
 report.profileDates=Object.fromEntries(Object.entries(context.profiles||{}).map(([k,v])=>[k,v.fetched]));
 const logs={};
 for(const [m,types] of Object.entries(report.strategies)){logs[m]={};for(const [k,x] of Object.entries(types)){
  logs[m][k]={tradeLog:x.tradeLog,positions:x.positions};x.tradeLog=x.tradeLog.slice(-50);delete x.equity;
  console.log(m,k,Math.round(x.pnl),x.win,x.trades,x.open);
 }}
 save("trades",logs);save("backtest",report);
}
main().catch(e=>{console.error(e);process.exitCode=1});


