'use strict';
// Adapter only: frozen V5.3 ranking and simulation are executed without strategy edits.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const D=require('./engine/research/v53-dual-mode/signals.cjs'),S=require('./engine/research/v53-dual-mode/simulator.cjs');
const historical=require('./engine/research/v53-dual-mode/summary.json');
const groups=['A','B','C','D','E'],goodDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
function loadSources(root){
 const docs=[],issues=[];
 for(const dir of ['data/v19/archive','data/research-web/v53-fundamentals']){
  const p=path.join(root,dir);if(!fs.existsSync(p)){if(dir==='data/v19/archive')issues.push('財報歷史資料目錄缺少');continue}
  for(const f of fs.readdirSync(p).filter(x=>/^(revenue|income)-\d{4}-\d{2}-\d{2}-(sii|otc)\.json$/.test(x))){
   try{const x=JSON.parse(fs.readFileSync(path.join(p,f)));assert(goodDate(x.period)&&goodDate(x.available)&&x.available>=x.period&&['上市','上櫃'].includes(x.market)&&['revenue','income'].includes(x.kind)&&Object.keys(x.rows).length>=100);
    docs.push({kind:x.kind,period:x.period,available:x.available,market:x.market,rows:Object.fromEntries(Object.entries(x.rows).map(([k,v])=>[k,v!==null&&typeof v==='object'?(x.kind==='revenue'?v.revYoY??null:v.eps??null):v]))});
   }catch{issues.push('無效財報 '+f)}
  }
 }
 let macro={series:{VIXCLS:{}}};try{const x=JSON.parse(fs.readFileSync(path.join(root,'data/v32/macro.json')));assert(x.series&&x.series.VIXCLS);macro=x}catch{issues.push('VIX 來源未取得')}
 return {fund:D.fundamentalBook(docs),vix:D.vixBook(macro),issues,docCount:docs.length};
}
function generate({root,out,db,act,adaptive,states,feature,names,cfg,k,hi,end,summarize,write}){
 const {fund,vix,issues,docCount}=loadSources(root),defensive=D.scan(db,act,states);
 const journal=path.join(out,'v53-signals'),pending=[];
 // Freeze issued observations; revised later fundamentals/VIX must not silently rewrite
 // a paper account's historical selection. Quote archive itself is guarded by caller.
 const all=Object.fromEntries(groups.map(g=>[g,[]]));
 for(let i=0;i<=hi;i++){
  const date=db.dates[i],p=path.join(journal,date+'.json');let day;
  if(date>=end&&fs.existsSync(p)){
   const j=JSON.parse(fs.readFileSync(p));assert.equal(j.date,date);day=j.groups;
   for(const g of groups){assert(Array.isArray(day[g].picks)&&day[g].picks.length<=10);for(const x of day[g].picks)assert.equal(db.quotes[i].get(x.id)?.[4],x.p,'V5.3 archived quote changed '+date)}
  }else{
   day=Object.fromEntries(groups.map(g=>[g,D.select(g,adaptive[i],defensive[i],states[i],date,fund,vix)]));
   if(date>=end)pending.push([p,{date,groups:day}]);
  }
  for(const g of groups)all[g].push(day[g]);
 }
 const ranks={},papers={},meta={},z=states[hi],date=db.dates[hi];
 for(const g of groups){
  const s=all[g][hi],defense=g!=='A'&&z.state<=2&&!(['B','C'].includes(g)&&z.state===2);
  const multiplier=z.cap*(s.vix?.stress ? .5 : 1)*(s.vix&&!s.vix.known?0:1);
  ranks[g]=s.picks.map((x,j)=>{
   const f=feature(hi,x.id),ok=x.entryAllowed!==false&&multiplier>0;
   return {rank:j+1,id:x.id,name:names.get(x.id)||x.id,price:x.p,momentum:x.mom,momentumKind:defense&&!x.fallback?'120日還原價格漲幅':'原60日動能',preferred:!!x.preferred,eligible:ok,
    signal:defense&&!x.fallback?(x.B&&x.C?'抗跌＋反彈確認':x.B?'抗跌強勢':x.C?'底背離量價反彈確認':'未確認防守訊號'):defense?'觀察補位':'原 V5.2 E 排序',
    entryContext:x.fundamental??null,pressure:x.pressure??null,relative:x.rel??null,confirmations:{B:f.B,C:f.C,D:f.D},stop:x.p-Math.max(.03*x.p,Math.min(.12*x.p,2*x.atr)),trailTrigger:x.p*1.10,trailExample:x.p*1.10*.92};
  });
  assert(new Set(ranks[g].map(x=>x.id)).size===ranks[g].length);
  meta[g]={mode:defense?'防守／反彈':'原 V5.2 E 動能',cap:multiplier,eligible:ranks[g].filter(x=>x.eligible).length,vix:s.vix??null};
  if(k>=0)papers[g]=summarize(S.simulate(db,act,all[g],k,hi,60,cfg,'E',states,feature,{dual:g!=='A'}));
 }
 if(process.env.RESEARCH_WEB_V53_ANALYZE==='1'){
  const fit=require('./v53-market-fit.cjs').analyze({db,act,all,states,feature,cfg,hi,capital:historical.capital,historical});
  write(path.join(out,'v53-market-fit.json'),fit);
 }
 const fitPath=path.join(__dirname,'engine/research/v53-dual-mode/market-fit.json');
 const marketFit=fs.existsSync(fitPath)?JSON.parse(fs.readFileSync(fitPath)):null;
 // A sixth, clearly separate paper account tests profit-first switching; no order API.
 const full=Object.fromEntries(groups.map(g=>[g,S.simulate(db,act,all[g],db.lo,hi,60,cfg,'E',states,feature,{dual:g!=='A'})]));
 const choices=require('./v53-market-fit.cjs').rollingChoices({db,states,full,capital:historical.capital});
 const currentChoice=choices[hi];
 if(k>=0){
  const combo=choices.map((x,i)=>all[x.group][i]);
  papers.AUTO=summarize(S.simulate(db,act,combo,k,hi,60,cfg,'E',states,feature,{dual:true}));
  papers.AUTO.selectedGroup=choices[k-1]?.group||'A';
  for(let i=k;i<=hi;i+=60)papers.AUTO.selectedGroup=choices[i-1].group;
 }
 const backtest={periods:historical.periods,capital:historical.capital,rows:historical.rows.map(({group,period,mode,horizon,cost,pnl,win,cagr,dd,trades,quality,open})=>({group,period,mode,horizon,cost,pnl,win,cagr,dd,trades,quality,open}))};
 for(const [p,o] of pending)write(p,o);
 return {date,ranks,paper:papers,meta,source:{fundamentalFiles:docCount,issues},backtest,marketFit,currentChoice};
}
module.exports={generate,loadSources};
