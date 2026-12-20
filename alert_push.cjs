// Uses the same scanner as the browser; no third-party packages.
const fs=require("node:fs"),vm=require("node:vm");
const path=require("node:path");
const statePath="data/v03/alert-push-state.json";
async function main(){
 const topic=process.env.NTFY_TOPIC||"";
 if(!topic){console.log("Phone push not configured (NTFY_TOPIC).");return;}
 if(!/^[a-zA-Z0-9_-]{24,64}$/.test(topic))throw Error("NTFY_TOPIC must be 24–64 random letters/numbers/_/-");
 const test=process.env.ALERT_TEST==="true";
 const headers={"Content-Type":"text/plain; charset=utf-8","Title":"Taiwan stock early alert","Click":"https://kasnm73791-arch.github.io/ai-stock-tw/"};
 if(process.env.NTFY_TOKEN)headers.Authorization="Bearer "+process.env.NTFY_TOKEN;
 async function send(body){
  const res=await fetch("https://ntfy.sh/"+topic,{method:"POST",headers,body,signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error("Push service returned HTTP "+res.status);
 }
 if(test){await send("台股 AI 起漲預警：手機推播測試成功。");console.log("Test push sent.");return;}
 const raw=JSON.parse(fs.readFileSync("data/v03/history.json","utf8"));
 if(raw.complete!==true||Object.keys(raw.days||{}).length!==160)throw Error("History incomplete");
 const html=fs.readFileSync("index.html","utf8");
 const first=html.match(/<script>([\s\S]*?)<\/script>/);
 if(!first)throw Error("Scanner missing");
 const sandbox={setTimeout,console};
 vm.createContext(sandbox);vm.runInContext(first[1],sandbox);
 sandbox.raw=raw;
 const db=await vm.runInContext("prepare(raw)",sandbox);
 const date=db.dates.at(-1),age=(Date.now()-Date.parse(date+"T00:00:00+08:00"))/86400000;
 if(age<0||age>=4){console.log("Stale quote date; skip.");return;}
 const state=fs.existsSync(statePath)?JSON.parse(fs.readFileSync(statePath,"utf8")):{};
 if(state.date>=date){console.log("Already processed "+date);return;}
 let rawContext=null;try{rawContext=JSON.parse(fs.readFileSync("data/v07/context.json","utf8"))}catch{}
 const context=vm.runInContext("typeof buildContext==='function'?buildContext:null",sandbox);
 const ctx=context?context(db,rawContext):null;
 let rawRisk=null;try{rawRisk=JSON.parse(fs.readFileSync("data/v08/risk.json","utf8"))}catch{}
 const defense=vm.runInContext("typeof buildDefense==='function'?buildDefense:null",sandbox);
 const def=defense?defense(db,rawRisk,ctx):null;
 const reds=def?[...def.map.values()].filter(x=>x.level==="red").sort((a,b)=>b.score-a.score||a.code.localeCompare(b.code)):[];
 const blocked=db.alerts.filter(x=>x.isNew&&def?.map.get(x.id)?.level==="red").length;
 const grade=vm.runInContext("resonanceGrade",sandbox),order=vm.runInContext("resonanceOrder",sandbox);
 const list=db.alerts.filter(x=>x.isNew&&grade(x,ctx,def)!=="X").sort((a,b)=>order(a,b,ctx,def));
 const market=db.snapshots.at(-1).market;
 const marketTurn=vm.runInContext("market13Transition",sandbox)(db.snapshots[db.dates.length-2]?.market,market);
 // Optional existing ntfy channel: only green, fresh near-strength research candidates.
 let live=null;try{live=JSON.parse(fs.readFileSync("data/v12/live.json","utf8"))}catch{}
 const nearRows=[];
 if(live?.date===date&&ctx?.date===date&&def){
  const obs=vm.runInContext("stockObservation",sandbox),timing=vm.runInContext("stockTiming",sandbox),near=vm.runInContext("nearStrength",sandbox),ma=new Map((live.ma25Live?.rows||[]).map(x=>[x.id,x]));
  for(const x of db.latestFeatures){
   if(def.map.get(x.id)?.level!=="green")continue;
   const bars=db.book.get(x.id)?.bars,ms=[];
   for(const mode of ["short","swing"]){
    const o=obs(bars,db.dates,live.fundamentals?.[x.id],live.momentum?.[x.id],mode);if(!Number.isFinite(o.score)||o.score<85)continue;
    const t=timing({bars,dates:db.dates,market,chipInfo:ctx.byId.get(x.id),ma25:ma.get(x.id),mode,risk:"green",fresh:true}),n=near(o,t);
    if(n)ms.push((mode==="short"?"短線":"波段")+" "+o.score+"分 "+n.kind);
   }
   if(ms.length)nearRows.push(x.code+" "+x.name+"："+ms.join("／"));
  }
 }
 if(list.length||reds.length||marketTurn||nearRows.length){
  const marketOK=market.count>=500&&market.breadth>=.5&&market.median20>0;
  const plan=vm.runInContext("riskPlan",sandbox);
  const lines=list.slice(0,10).map((a,i)=>{
   let line=grade(a,ctx,def)+"｜"+a.code+" "+a.name+"｜"+(a.stage==="breakout"?"突破":"蓄勢")+" "+a.score+"/7｜收盤 "+a.p.toFixed(2)+"｜壓力 "+a.resistance.toFixed(2);
   const info=ctx?.byId.get(a.id);if(info?.sector||info?.chip)line+="｜"+(info.sector?info.sector.name+(info.sector.strong?" 強勢":""):"產業未分類")+"｜法人 "+(info.chip?info.chip[4]===1?"偏多":info.chip[4]===-1?"偏空":"分歧":"未取得");
   if(i<5&&a.stage==="breakout"){const rs=["short","swing"].map(m=>{const p=plan(a,m);return p&&p.valid?(m==="short"?"短線":"波段")+" 假設停損 "+p.stop.toFixed(2)+"／停利 "+p.target.toFixed(2):"";}).filter(Boolean);if(rs.length)line+="\n"+rs.join("；");}
   return line;
  });
  const riskText=reds.length?"\n紅燈 "+reds.length+" 檔（新增技術訊號中暫停 "+blocked+" 檔）\n"+reds.slice(0,5).map(a=>a.code+" "+a.name+"："+a.reasons.slice(0,2).join("、")).join("\n")+"\n其餘請查看風險雷達":"";
  await send(date+" 盤後新增／升級（排除紅燈） "+list.length+" 檔\n"+(marketOK?"大盤條件偏多":"大盤偏弱／不足，只作觀察")+(marketTurn?"\nV1.3 大盤由未達門檻轉為偏多：MA20廣度 "+(market.breadth*100).toFixed(1)+"%，20日報酬中位 "+(market.median20*100).toFixed(1)+"%。僅供觀察。":"")+"\n"+lines.join("\n")+(list.length>10?"\n其餘請查看網頁":"")+riskText+(nearRows.length?"\n即將轉強觀察（綠燈） "+nearRows.length+" 檔\n"+nearRows.slice(0,8).join("\n"):"")+"\n條件符合度非上漲機率，非買進指令。");
 }
 fs.mkdirSync(path.dirname(statePath),{recursive:true});
 fs.writeFileSync(statePath,JSON.stringify({date},null,2)+"\n");
 console.log("Processed "+date+"; new alerts: "+list.length);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
