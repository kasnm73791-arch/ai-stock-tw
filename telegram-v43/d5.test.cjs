'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),D5=require('./d5.cjs'),D=require('./deploy.cjs'),{DatabaseSync}=require('node:sqlite');
const day='2026-12-28',v={version:'4.0',strategyId:'D5_NATIVE',date:day,complete:true,paperOnly:true,source:{actionsThrough:day,eligible:600,quotes:600},selection:{version:'4.0',group:'D',scope:'上市',date:day,horizon:5,mode:'independent'},strategy:{group:'D',horizon:5,breadth:.6,cap:.6,nextRisk:1,locked:false,rotationNext:true},paper:{authorizedAfter:'2026-12-26',start:day,pnl:-50,dd:.00005,open:1,curve:[{date:day}],positions:[{id:'上市:1210',qty:20,nextExit:null}],orders:[{id:'上市:1210',date:day,qty:20,price:100,reason:'買進',name:'測試股'}]},lotPaper:{authorizedAfter:'2026-12-26',equity:100000,daily:[{date:day,pnl:-250,added:100250,warnings:[]}],mode:'D5_ONE_LOT',lotSize:1000,reference:'D5_NATIVE',capitalLimit:null,paperOnly:true,start:day,pnl:-250,contributed:100250,candidateCost:101000,open:1,last20:{sessions:1,pnl:-250},positions:[{id:'上市:1210',qty:1000}],orders:[{id:'上市:1210',date:day,qty:1000,price:100,reason:'買進',name:'測試股'}]},ranks:[{rank:1,id:'上市:1210',name:'測試股',price:101,momentum:.1,weight:.02}],rankChanges:{previousDate:'2026-12-24',added:[],removed:[]}};
const st={version:'4.0',strategyId:'D5_NATIVE',ok:true,date:day,requested:day};
test('D5 only, no misleading stop/take; stale status never fresh, OTC and incompatible hybrid rejected',()=>{
 const x=D5.build(v,st,day,day);assert.equal(x.fresh,true);assert.match(x.answer,/D組獨立版/);assert.match(x.answer,/紙上成交/);assert.match(x.answer,/1000股/);assert.match(x.answer,/每張制/);assert.doesNotMatch(x.answer,/停損 [0-9]|停利啟動/);
 assert.equal(D5.build(v,st,'2026-12-29',day).fresh,false);assert.equal(D5.build(v,{...st,ok:false},day,day).fresh,false);assert.equal(D5.build(v,st,day,'2026-12-24').fresh,false);
 assert.equal(D5.build({...v,selection:{...v.selection,mode:'ranking-only'}},st,day,day).date,null);
 assert.equal(D5.build({...v,ranks:[{...v.ranks[0],id:'上櫃:1210'}]},st,day,day).date,null);
 assert.equal(D5.build({...v,paper:{...v.paper,start:'2026-12-24'}},st,day,day).date,null);
});
test('production D1 /top and /top40 use same native snapshot, no V6.2 replay, push deduplication is isolated',async()=>{
 const db=new DatabaseSync(':memory:');for(const q of D.SCHEMA)db.exec(q);
 const sql=async a=>a.map(x=>{const q=db.prepare(x.sql);return /^SELECT/.test(x.sql)?{results:q.all(...x.params)}:{meta:q.run(...x.params)}});
 const snap=D.buildSnapshot({v33:{engineVersion:33,complete:true,date:day,rows:[{id:'上市:1210',name:'測試股',p:100}]},d5:v,d5Status:st},day,1);
 assert.equal(snap.extras.adaptive.strategyId,'D5_NATIVE');assert.equal(snap.top,snap.extras.adaptive.answer);assert.equal(snap.replay,null);assert(snap.extras.calendar);
 await D.syncSnapshot(sql,snap);const {handle,command}=await import('./worker.mjs'),now=Date.parse(day+'T11:00:00Z');
 const env={INTERNAL_SECRET:'test',DB:{prepare(q){return {bind(...args){const z=db.prepare(q);return {first:async()=>z.get(...args),all:async()=>({results:z.all(...args)})}}}}}};
 assert.equal(await command(env.DB,'/top',now),await command(env.DB,'/top40',now));const cal=await command(env.DB,'/calendar',now);assert.match(cal,/本月損益 −250 元/);assert.match(cal,/12-28（一） 🟢 −250 元/);assert.equal(cal,await command(env.DB,'/calendar 2026-12',now));await D.verifyTop(sql,snap,'https://example.test','test',(url,opts)=>handle(new Request(url,opts),env,{now}));
 let n=0;const tg=async(method,x)=>{assert.equal(method,'sendMessage');assert.match(x.text,/D組獨立版/);n++};assert.equal(await D.notifyAdaptive(sql,snap,tg,{TELEGRAM_CHAT_ID:'123'},day),true);assert.equal(await D.notifyAdaptive(sql,snap,tg,{TELEGRAM_CHAT_ID:'123'},day),false);assert.equal(n,1);
 assert.equal(db.prepare("SELECT count(*) n FROM v43_meta WHERE key='d5_native_notice'").get().n,1);
});
