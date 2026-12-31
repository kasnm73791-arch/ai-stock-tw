'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),D5=require('./d5.cjs'),D=require('./deploy.cjs'),{DatabaseSync}=require('node:sqlite');
const day='2026-12-28',v={version:'4.0',strategyId:'D5_NATIVE',date:day,complete:true,paperOnly:true,source:{actionsThrough:day,eligible:600,quotes:600},selection:{version:'4.0',group:'D',scope:'上市',date:day,horizon:5,mode:'independent'},strategy:{group:'D',horizon:5,breadth:.6,cap:.6,nextRisk:1,locked:false,rotationNext:true},paper:{authorizedAfter:'2026-12-20',start:'2026-12-21',replay:{from:'2026-12-21',through:'2026-12-30'},pnl:-50,dd:.00005,open:1,curve:[{date:'2026-12-21'},{date:day}],positions:[{id:'上市:1210',qty:20,nextExit:null}],orders:[{id:'上市:1210',date:day,qty:20,price:100,reason:'買進',name:'測試股'}]},lotPaper:{authorizedAfter:'2026-12-20',replay:{from:'2026-12-21',through:'2026-12-30'},equity:100000,daily:[{date:'2026-12-21',pnl:0,added:0,warnings:[]},{date:day,pnl:-250,added:100250,warnings:[]}],mode:'D5_ONE_LOT',lotSize:1000,reference:'D5_NATIVE',capitalLimit:null,paperOnly:true,start:'2026-12-21',pnl:-250,contributed:100250,candidateCost:101000,open:1,last20:{sessions:1,pnl:-250},positions:[{id:'上市:1210',qty:1000}],orders:[{id:'上市:1210',date:day,qty:1000,price:100,reason:'買進',name:'測試股'}]},ranks:[{rank:1,id:'上市:1210',name:'測試股',price:101,momentum:.1,weight:.02}],rankChanges:{previousDate:'2026-12-24',added:[],removed:[]}};
const st={version:'4.0',strategyId:'D5_NATIVE',ok:true,date:day,requested:day};
test('D5 only, no misleading stop/take; stale status never fresh, OTC and incompatible hybrid rejected',()=>{
 const x=D5.build(v,st,day,day);assert.equal(x.fresh,true);assert.match(x.answer,/D組獨立版/);assert.match(x.answer,/紙上成交/);assert.match(x.answer,/已買進：1210 測試股/);assert.match(x.answer,/續抱：1210 測試股/);assert.doesNotMatch(x.answer,/1張約|前十名各1張估算|1000股|投入本金|動能/);assert.doesNotMatch(x.answer,/初始停損參考 [0-9]/);
 assert.equal(D5.build(v,st,'2026-12-29',day).fresh,false);assert.equal(D5.build(v,{...st,ok:false},day,day).fresh,false);assert.equal(D5.build(v,st,day,'2026-12-24').fresh,false);
 assert.equal(D5.build({...v,selection:{...v.selection,mode:'ranking-only'}},st,day,day).date,null);
 assert.equal(D5.build({...v,ranks:[{...v.ranks[0],id:'上櫃:1210'}]},st,day,day).date,null);
 assert.equal(D5.build({...v,paper:{...v.paper,start:'2026-12-24'}},st,day,day).date,null);
});
test('action-only D5 report distinguishes rotation candidates, holds, exits and stale data',()=>{
 const extra={rank:2,id:'上市:1234',name:'候選股',price:20,momentum:.08,weight:.02};
 const a={...v,ranks:[...v.ranks,extra],lotPaper:{...v.lotPaper,orders:[]}};
 const wait=D5.build({...a,strategy:{...a.strategy,rotationNext:false}},st,day,day).answer;
 assert.match(wait,/買進候選：無/);assert.match(wait,/賣出訊號：無/);assert.match(wait,/等待：1234 候選股/);
 const buy=D5.build(a,st,day,day).answer;
 assert.match(buy,/買進候選：1234 候選股/);assert.match(buy,/候選不等於成交/);
 const exit=D5.build({...a,paper:{...a.paper,positions:[{...a.paper.positions[0],nextExit:'換股'}]}},st,day,day).answer;
 assert.match(exit,/賣出訊號：1210 測試股（換股）/);assert.match(exit,/續抱：無/);
 const old=D5.build(a,st,'2026-12-29',day).answer;assert.match(old,/非今日新訊號/);
 const invalid=D5.build(a,{...st,ok:false},day,day).answer;assert.match(invalid,/暫停買賣訊號/);assert.doesNotMatch(invalid,/買進候選：|賣出訊號：/);
});
test('D5 reference prices are display-only, use one-lot entry and same-date ATR for off-rank holdings',()=>{
 const clone=structuredClone(v);
 clone.lotPaper.positions[0]={id:'上市:1210',name:'測試股',qty:1000,entry:100,mark:101};
 clone.ranks[0].atr=3;
 clone.ranks.push({rank:2,id:'上市:1234',name:'候選股',price:20,atr:2,momentum:.08,weight:.02});
 const out=D5.build(clone,st,day,day).answer;
 assert.match(out,/買進候選：1234 候選股/);
 assert.match(out,/續抱：1210 測試股/);
 assert.match(out,/賣出訊號：無/);
 assert.match(out,/1210 持股｜基準 100.00｜初始停損參考 94.00｜停利啟動參考 110.00/);
 assert.match(out,/1234 未持股｜基準 20.00｜初始停損參考 17.60｜停利啟動參考 22.00/);
 assert.match(out,/僅供風控參考，不改D組出場/);
 assert.match(D5.stockNote(clone,'1210'),/初始停損參考 94.00｜停利啟動參考 110.00/);
 // A holding that dropped off the list must use a verified, same-day quote.
 clone.ranks=[{...clone.ranks[1],rank:1}];
 const quotes={engineVersion:33,complete:true,date:day,rows:[{id:'上市:1210',p:101,pending:false,modes:{short:{atr:3}}}]};
 const snap=D.buildSnapshot({v33:quotes,d5:clone,d5Status:st},day,1);
 assert.match(snap.top,/1210 持股｜基準 100.00｜初始停損參考 94.00｜停利啟動參考 110.00/);
 assert.match(snap.rows[0].answer,/初始停損參考 94.00｜停利啟動參考 110.00/);
 assert.match(D5.build(clone,st,day,day,{...quotes,date:'2026-12-24'}).answer,/1210 持股｜基準 100.00｜初始停損參考 資料不足/);
 assert.match(D5.build(clone,st,day,day,{...quotes,rows:[{...quotes.rows[0],p:99}]}).answer,/1210 持股｜基準 100.00｜初始停損參考 資料不足/);
 assert.doesNotMatch(D5.build(clone,{...st,ok:false},day,day,quotes).answer,/停損參考 94.00/);
 clone.lotPaper.daily[1].warnings=['上市:1210 公司行動待核對'];
 assert.match(D5.build(clone,st,day,day,quotes).answer,/1210 持股｜停損／停利：資料不足/);
});
test('production D1 /top and /top40 use same native snapshot, no V6.2 replay, push deduplication is isolated',async()=>{
 const db=new DatabaseSync(':memory:');for(const q of D.SCHEMA)db.exec(q);
 const sql=async a=>a.map(x=>{const q=db.prepare(x.sql);return /^SELECT/.test(x.sql)?{results:q.all(...x.params)}:{meta:q.run(...x.params)}});
 const snap=D.buildSnapshot({v33:{engineVersion:33,complete:true,date:day,rows:[{id:'上市:1210',name:'測試股',p:100}]},d5:v,d5Status:st},day,1);
 assert.equal(snap.extras.adaptive.strategyId,'D5_NATIVE');assert.equal(snap.top,snap.extras.adaptive.answer);assert.equal(snap.replay,null);assert(snap.extras.calendar);
 await D.syncSnapshot(sql,snap);const {handle,command}=await import('./worker.mjs'),now=Date.parse(day+'T11:00:00Z');
 const env={INTERNAL_SECRET:'test',DB:{prepare(q){return {bind(...args){const z=db.prepare(q);return {first:async()=>z.get(...args),all:async()=>({results:z.all(...args)})}}}}}};
 assert.equal(await command(env.DB,'/top',now),await command(env.DB,'/top40',now));assert.equal(await command(env.DB,'/top',now),await command(env.DB,'/top20',now));const cal=await command(env.DB,'/calendar',now);assert.match(cal,/本月損益 −250 元/);assert.match(cal,/12-28（一） 🟢 −250 元/);assert.equal(cal,await command(env.DB,'/calendar 2026-12',now));await D.verifyTop(sql,snap,'https://example.test','test',(url,opts)=>handle(new Request(url,opts),env,{now}));
 let n=0;const tg=async(method,x)=>{assert.equal(method,'sendMessage');assert.match(x.text,/D組獨立版/);n++};assert.equal(await D.notifyAdaptive(sql,snap,tg,{TELEGRAM_CHAT_ID:'123'},day),true);assert.equal(await D.notifyAdaptive(sql,snap,tg,{TELEGRAM_CHAT_ID:'123'},day),false);assert.equal(n,1);
 assert.equal(db.prepare("SELECT count(*) n FROM v43_meta WHERE key='d5_native_notice'").get().n,1);
});



test('effective Top20 buffer: 11–20 only held stocks retain; protection and off-list exit win; invalid data withheld',()=>{
 const d='2026-12-31',a=structuredClone(v);
 a.date=a.source.actionsThrough=a.selection.date=d;a.paper.orders=[];a.lotPaper.orders=[];
 Object.assign(a.strategy,{retentionAfter:d,entryLimit:10,retentionLimit:20,retentionLimitNext:20,rotationNext:true,ruleRevision:'D5_PV_20261231',distribution:{profit:.10,nearPeak:.90,volumeRatio:1.5,maxCloseReturn:.005,actionQuietDays:20,signalFrom:d,enabled:true,signals:[]}});
 a.ranks=Array.from({length:10},(_,i)=>({rank:i+1,id:'上市:'+String(1300+i),name:'候選'+i,price:100,momentum:.1,weight:.02}));
 a.watch20=[...a.ranks.map(({weight,...r})=>r),...Array.from({length:10},(_,i)=>({rank:i+11,id:'上市:'+String(1210+i),name:'緩衝'+i,price:100,momentum:.09}))];
 const r=(id,nextExit=null,pending=null)=>({id:'上市:'+id,nextExit,pending,name:'測試'+id});
 a.paper.positions=[r('1210'),r('1211','待退出','待退出'),r('1299','換股')];
 a.lotPaper.positions=a.paper.positions.map(({id,name,pending})=>({id,name,pending,qty:1000}));
 const status={...st,date:d,requested:d,ruleRevision:'D5_PV_20261231'};
 const out=D5.build(a,status,d,d);
 assert.equal(out.fresh,true);assert.match(out.answer,/11\. 1210 緩衝0｜續抱/);assert.match(out.answer,/12\. 1211 緩衝1｜賣出訊號（待退出）/);
 assert.match(out.answer,/13\. 1212 緩衝2｜觀察，不新買/);assert.match(out.answer,/1299 測試1299（換股）/);
 assert.doesNotMatch(out.answer.split('\n').find(l=>l.includes('買進候選：')),/121[0-9]/);
 assert.match(out.answer,/前20名續抱緩衝；新進場限前10名/);
 assert.match(out.answer,/1\. 1300 候選0｜買進候選/);assert.match(out.answer,/10\. 1309 候選9｜買進候選/);
 const dist=structuredClone(a);dist.paper.positions[0].nextExit=dist.paper.positions[0].pending='量價背離';dist.lotPaper.positions[0].pending='量價背離';
 assert.match(D5.build(dist,status,d,d).answer,/11\. 1210 緩衝0｜賣出訊號（量價背離）/);
 assert.equal(D5.build(a,{...status,ruleRevision:undefined},d,d).fresh,false);
 assert.equal(D5.build({...a,strategy:{...a.strategy,ruleRevision:undefined}},status,d,d).fresh,false);
 for(const invalid of [{...a,watch20:undefined},{...a,watch20:[...a.watch20.slice(0,10),{...a.watch20[10],id:a.watch20[0].id}]},{...a,paper:{...a.paper,positions:[r('1210','換股')]}},{...a,strategy:{...a.strategy,retentionLimitNext:10}}]){
  const x=D5.build(invalid,status,d,d);assert.equal(x.fresh,false);assert.doesNotMatch(x.answer,/買進候選：|賣出訊號：/);
 }
 const cool=structuredClone(a);Object.assign(cool.strategy,{nextRisk:0,locked:true});cool.ranks.forEach(q=>q.weight=0);cool.paper.positions=cool.paper.positions.map(q=>({...q,nextExit:q.pending||'組合保護'}));
 const protection=D5.build(cool,status,d,d);assert.equal(protection.fresh,true);assert.match(protection.answer,/11\. 1210 緩衝0｜賣出訊號（組合保護）/);assert.match(protection.answer,/買進候選：無/);
 const x=D5.build({...a,lotPaper:{...a.lotPaper,paperOnly:false}},status,d,d);assert.equal(x.fresh,false);assert.match(x.answer,/暫停買賣訊號/);
});
