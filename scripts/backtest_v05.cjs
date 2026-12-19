#!/usr/bin/env node
'use strict';
// Offline comparison uses exactly the same research engine as index.html.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const input=process.argv[2],output=process.argv[3],contextInput=process.argv[4];
if(!input){console.error('Usage: node --max-old-space-size=4096 scripts/backtest_v05.cjs <history.json|archive-directory> [report.json] [context.json|context-directory]');process.exit(2);}
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const ctx=vm.createContext({console,setTimeout});
vm.runInContext(source+'\n;globalThis.engine={prepare,compare,TYPES,regime};',ctx);
let raw;
if(fs.statSync(input).isDirectory()){
 raw={version:3,complete:false,days:{},context:{}};
 const files=fs.readdirSync(input).filter(x=>/^\d{4}-\d{2}\.json$/.test(x)).sort();
 const closed=new Set();
 for(const file of files){
  const part=JSON.parse(fs.readFileSync(path.join(input,file),'utf8'));
  if(part.version!==3||!part.days)throw Error('Invalid file: '+file);
  for(const [d,rows] of Object.entries(part.days)){
   if(d in raw.days)throw Error('Duplicate date '+d);
   raw.days[d]=rows;
  }
  Object.assign(raw.context,part.context||{});
  for(const d of part.closed||[])closed.add(d);
 }
 // Do not treat missing weekdays as proven holidays; off-line reports mark gaps.
 const dates=Object.keys(raw.days).sort();
 if(dates.length){
  const d=new Date(dates[0]+'T00:00:00Z'),end=new Date(dates.at(-1)+'T00:00:00Z');
  let gaps=0;
  for(;d<=end;d.setUTCDate(d.getUTCDate()+1)){
   const ds=d.toISOString().slice(0,10);
   if(![0,6].includes(d.getUTCDay())&&!(ds in raw.days)&&!closed.has(ds))gaps++;
  }
  raw.complete=gaps===0;raw.unverifiedWeekdays=gaps;
  if(gaps)throw Error("Archive has "+gaps+" unverified weekdays. Resume backfill before comparing.");
 }
}else raw=JSON.parse(fs.readFileSync(input,'utf8'));
if(contextInput){
 const files=fs.statSync(contextInput).isDirectory()?fs.readdirSync(contextInput).filter(x=>/^\d{4}-\d{2}\.json$/.test(x)).sort().map(x=>path.join(contextInput,x)):[contextInput];
 raw.context=raw.context||{};
 for(const file of files){
  const ctx=JSON.parse(fs.readFileSync(file,'utf8'));
  if(ctx.version!==1||!ctx.days)throw Error('Invalid context file '+file);
  for(const [day,records] of Object.entries(ctx.days))if(day in raw.days)raw.context[day]={...(raw.context[day]||{}),...records};
 }
}
(async()=>{
 const db=await ctx.engine.prepare(raw,(n,total)=>{if(n%100===0||n===total)console.error('Prepared',n,'/',total);},{maxDays:1100});
 const report={version:5,source:input,complete:raw.complete===true,
 unverifiedWeekdays:raw.unverifiedWeekdays??null,historyDays:db.dates.length,rows:db.rows,contextDays:Object.values(raw.context||{}).filter(x=>Object.keys(x).length>0).length,
 start:db.dates[0],end:db.dates.at(-1),limitations:['No verified independent test set; unadjusted prices, linear cost, assumed fills; not investment advice.'],
 modes:{}};
 for(const mode of ['short','swing']){
  report.modes[mode]={};
  for(const scope of ['all','early','recent']){
   const result=ctx.engine.compare(db,mode,scope);
   if(!result)continue;
   const {strategies,dates,proxy}=result;
   const diag={regimes:{bull:0,mixed:0,bear:0},candidateDays:0,candidates:0,eligibleEntryDays:0};
   for(let i=result.from-1;i<result.to;i++){
    const snap=db.snapshots[i]; if(!snap)continue;
    diag.regimes[ctx.engine.regime(snap.market).name]++;
    const n=snap.candidates[mode].adaptive.length;
    if(n){diag.candidateDays++;diag.candidates+=n;}
    if(n&&i+1+(mode==="short"?5:15)<=result.to)diag.eligibleEntryDays++;
   }
   const summary=Object.fromEntries(Object.entries(strategies).map(([name,z])=>[name,Object.fromEntries(Object.entries(z).filter(([k])=>!['tradeLog','equity'].includes(k)))]));
   report.modes[mode][scope]={from:dates[1],to:dates.at(-1),strategies:summary,marketProxy:proxy.ret,diagnostics:diag};
  }
 }
 const json=JSON.stringify(report,null,2);
 if(output)fs.writeFileSync(output,json+'\n');
 console.log(json);
})().catch(e=>{console.error(e);process.exitCode=1});
