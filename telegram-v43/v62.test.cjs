'use strict';const test=require('node:test'),assert=require('node:assert/strict'),N=require('./v62.cjs'),D=require('./deploy.cjs'),{DatabaseSync}=require('node:sqlite');
// Simulated API calls must not leave production-looking delivery receipts in Actions.
test.beforeEach(t=>{t.mock.method(console,'log',()=>{});});
const day='2026-12-23',s={version:'6.2',ok:true,date:day,requested:day},v={version:'6.2',date:day,complete:true,paperOnly:true,source:{indexDate:day,actionsThrough:day,quotes:1800},market:{state:'weak',label:'弱勢熊市',close:38000,drawdown:-.23},strategy:{group:'PULLBACK',horizon:10,cap:.2,locked:false,recovered:true,reason:'虧損趨緩'},paper:{start:null,pnl:0,dd:0},reference:{rolling:{known:true,pnl:-2000,ret:-.002}},ranks:[{rank:1,id:'上市:1210',name:'測試股',price:100,stop:95,take:105}],events:[{kind:'recover_defense',signalDate:day}]};
test('V6.2 actual freshness, recovery, no paper performance before start',()=>{const x=N.build(v,s,day,day);assert.equal(x.fresh,true);assert.match(x.answer,/本日事件.*恢復熊市保守策略/);assert.match(x.answer,/等待首個實際交易日/);assert.match(x.answer,/停利啟動.*停損/);assert.equal(N.build(v,s,'2026-12-24',day).fresh,false);assert.equal(N.build(v,{...s,ok:false},day,day).fresh,false);assert.equal(N.build(v,s,day,'2026-12-22').fresh,false);});
test('fuse cannot display candidates or nonzero cap',()=>{const locked={...v,strategy:{...v.strategy,locked:true,cap:0,group:'E'},ranks:[],events:[{kind:'trigger',signalDate:day}]};assert.match(N.build(locked,s,day,day).answer,/本日事件.*熔斷啟動/);assert.equal(N.build({...locked,ranks:v.ranks},s,day,day).date,null);assert.equal(N.build({...v,market:{...v.market,state:'extreme'}},s,day,day).date,null);});
test('fresh V6.2 notification uses independent one-day reservation, rejects stale snapshots',async()=>{const db=new DatabaseSync(':memory:');for(const q of D.SCHEMA)db.exec(q);const sql=async a=>a.map(x=>{const q=db.prepare(x.sql);return /^SELECT/.test(x.sql)?{results:q.all(...x.params)}:{meta:q.run(...x.params)}});const snap={id:'x',date:day,at:'2026-12-23T12:00:00Z',rows:[{code:'1210',answer:'x'}],status:'x',top:'x',extras:{adaptive:N.build(v,s,day,day)}};await D.syncSnapshot(sql,snap);let sent=[];const tg=async(_,p)=>sent.push(p.text);assert.equal(await D.notifyAdaptive(sql,snap,tg,{TELEGRAM_CHAT_ID:'123'},day),true);assert.equal(await D.notifyAdaptive(sql,snap,tg,{TELEGRAM_CHAT_ID:'123'},day),false);assert.equal(sent.length,1);assert.match(sent[0],/V6.2.*盤後選股/);assert.match(sent[0],/恢復熊市保守策略/);assert.equal(db.prepare("SELECT count(*) AS n FROM v43_meta WHERE key='v62_notice'").get().n,1);});
test('actual V6.2 title and active dates checked through private Worker commands',async()=>{
 const {handle}=await import('./worker.mjs'),db=new DatabaseSync(':memory:');for(const q of D.SCHEMA)db.exec(q);
 const sql=async a=>a.map(x=>{const q=db.prepare(x.sql);return /^SELECT/.test(x.sql)?{results:q.all(...x.params)}:{meta:q.run(...x.params)}});
 const env={INTERNAL_SECRET:'test-key',DB:{prepare(q){return {bind(...args){const z=db.prepare(q);return {first:async()=>z.get(...args),all:async()=>({results:z.all(...args)})}}}}}};
 const snap={id:'private',date:day,at:'2026-12-23T12:00:00Z',rows:[{code:'1210',answer:'x'}],status:'x',top:'台股 AI V4.0｜盤後動能前十名\n停利啟動 110 元｜停損 96 元',extras:{top34:{date:day,answer:'台股 AI V3.4｜波段優質股排行\n沒有強訊號'},adaptive:N.build(v,s,'2026-12-24',day)}};
 await D.syncSnapshot(sql,snap);const h={authorization:'Bearer test-key'},url='https://example.test/internal/v62-check';
 assert.equal((await handle(new Request(url),env)).status,403);const r=await handle(new Request(url,{headers:h}),env);assert.deepEqual(await r.json(),{v62:true,date:day,ready:true});
 const c=await handle(new Request('https://example.test/internal/observation-check',{headers:h}),env);assert.deepEqual(await c.json(),{top34:true,top:true,adaptive:true,hold49Removed:true});
});

const next='2026-12-24', replayRecord={snapshot:v,status:s,quoteDate:day};
const v24={...v,date:next,source:{...v.source,actionsThrough:next,indexDate:next},selection:{version:'4.0',group:'D',scope:'上市',date:next,horizon:5,mode:'ranking-only'}};
const s24={...s,date:next,requested:next};
function replayFixture({latest=v24,status=s24,record=replayRecord,quoteDate=next}={}){
 const db=new DatabaseSync(':memory:');
 for(const q of D.SCHEMA)db.exec(q);
 const sql=async batch=>batch.map(x=>{
   const q=db.prepare(x.sql);
   return /^SELECT/.test(x.sql)?{results:q.all(...x.params)}:{meta:q.run(...x.params)};
 });
 const snap=D.buildSnapshot({
   v33:{engineVersion:33,complete:true,date:quoteDate,rows:[{id:'上市:1210',name:'測試股',p:100}]},
   v62:latest,v62Status:status,v62Replay:record
 },next,1);
 const env={TELEGRAM_CHAT_ID:'123',INTERNAL_SECRET:'private-test',DB:{prepare(q){
   return {bind(...args){const z=db.prepare(q);return {first:async()=>z.get(...args),all:async()=>({results:z.all(...args)})}}};
 }}};
 const sent=[],tg=async (method,p)=>{assert.equal(method,'sendMessage');assert.equal(p.chat_id,'123');sent.push(p.text);return {message_id:1};};
 return {db,sql,snap,env,sent,tg};
}
test('only the separately validated 12/23 record enables a historical replay',()=>{
 assert.equal(N.replay(replayRecord,day),null);
 for(const record of [null,{}, {...replayRecord,status:{...s,ok:false}},
   {...replayRecord,status:{...s,requested:next}}, {...replayRecord,quoteDate:next},
   {...replayRecord,snapshot:{...v,source:{...v.source,actionsThrough:'2026-12-22'}}},
   {...replayRecord,snapshot:{...v,paperOnly:false}}, {...replayRecord,snapshot:{...v,ranks:[null]}},
   {snapshot:v24,status:s24,quoteDate:next}]){
   assert.equal(N.replay(record,'2026-12-25'),null);
 }
 assert.equal(replayFixture({record:null,latest:v,status:s,quoteDate:day}).snap.replay,null);
 assert.equal(replayFixture({quoteDate:'2026-12-22'}).snap.replay,null);
 const r=N.replay(replayRecord,next);
 assert.equal(r.verified,true);assert.equal(r.fresh,false);
 assert.match(r.answer,/部署後事件 2026-12-23/);assert.doesNotMatch(r.answer,/本日事件/);
});
test('historical /top advances to the repaired close, verifies private Worker and full D1 answer',async()=>{
 const {handle,command}=await import('./worker.mjs');
 const {sql,snap,env,db}=replayFixture({latest:null,status:{ok:false},quoteDate:day});
 await D.syncSnapshot(sql,snap);
 const now=Date.parse('2026-12-24T10:00:00Z');
 const endpoint=(url,opts)=>handle(new Request(url,opts),env,{now});
 await D.verifyTop(sql,snap,'https://example.test',env.INTERNAL_SECRET,endpoint);
 const response=await command(env.DB,'/top',now);
 assert.match(response,/資料日期：2026-12-23/);
 assert.match(response,/非今日資料/);assert.doesNotMatch(response,/本日事件/);
 await assert.rejects(D.verifyTop(sql,snap,'https://example.test','incorrect',endpoint),/日期驗證/);
 await assert.rejects(D.verifyTop(sql,snap,'https://example.test',env.INTERNAL_SECRET,
   async()=>Response.json({ready:true,v62:true,date:next})),/日期驗證/);
 db.exec("UPDATE v43_extra SET answer='invalid' WHERE kind='adaptive'");
 await assert.rejects(D.verifyTop(sql,snap,'https://example.test',env.INTERNAL_SECRET,endpoint),/內容驗證/);
});
test('replay and normal notice are independent and only sent once, /top cannot regress',async()=>{
 const {sql,snap,env,tg,sent,db}=replayFixture();
 await D.syncSnapshot(sql,snap);
 assert.equal(snap.extras.adaptive.date,next);assert.equal(snap.extras.adaptive.fresh,true);
 assert.equal(await D.notifyAdaptive(sql,snap,tg,env,next),true);
 const before=db.prepare("SELECT value FROM v43_meta WHERE key='v62_notice'").get().value;
 assert.deepEqual((await Promise.all([D.notifyReplay(sql,snap,tg,env,next),D.notifyReplay(sql,snap,tg,env,next)])).sort(),[false,true]);
 assert.equal(sent.length,2);assert.match(sent[0],/資料日期：2026-12-24/);
 assert.match(sent[1],/^【補發】2026-12-23.*非今日訊號/);
 assert.doesNotMatch(sent[1],/本日事件|本日建立/);
 assert.equal(db.prepare("SELECT value FROM v43_meta WHERE key='v62_notice'").get().value,before);
 assert.equal(await D.notifyAdaptive(sql,snap,tg,env,next),false);
 const older=replayFixture({latest:null,status:{ok:false}}).snap;
 older.at='2027-01-01T00:00:00Z';
 await D.syncSnapshot(sql,older);
 assert.equal(db.prepare("SELECT snapshot FROM v43_active").get().snapshot,snap.id);
 assert.equal(await D.notifyReplay(sql,older,tg,env,next),false);
});
test('an ambiguous send, an earlier 12/23 notice or inactive snapshot suppress replay',async()=>{
 const a=replayFixture();
 assert.equal(await D.notifyReplay(a.sql,a.snap,a.tg,a.env,next),false);
 await D.syncSnapshot(a.sql,a.snap);
 let calls=0;
 assert.equal(await D.notifyReplay(a.sql,a.snap,async()=>{calls++;throw Error('timeout')},a.env,next),false);
 assert.equal(await D.notifyReplay(a.sql,a.snap,a.tg,a.env,next),false);
 assert.equal(calls,1);assert.equal(a.sent.length,0);
 for(const status of ['reserved','sent']){
   const f=replayFixture();await D.syncSnapshot(f.sql,f.snap);
   f.db.prepare("INSERT INTO v43_meta VALUES('v62_notice',?)").run(JSON.stringify({date:day,status}));
   assert.equal(await D.notifyReplay(f.sql,f.snap,f.tg,f.env,next),false);
   assert.equal(await D.notifyAdaptive(f.sql,f.snap,f.tg,f.env,next),true);
   assert.equal(await D.notifyReplay(f.sql,f.snap,f.tg,f.env,next),false);
   assert.equal(f.sent.length,1);
 }
});

test('new official D5 list requires TWSE scope, preserves freshness and old risk gate',()=>{const report=N.build(v24,s24,next,next);assert.equal(report.fresh,true);assert.match(report.answer,/V4.0 短線 D 組/);assert.match(report.answer,/V6.2 風控參考策略/);assert.equal(N.build({...v24,selection:undefined},s24,next,next).date,null);assert.equal(N.build({...v24,ranks:[{...v24.ranks[0],id:'上櫃:1210'}]},s24,next,next).date,null);assert.equal(N.build(v24,{...s24,ok:false},next,next).fresh,false);assert.equal(N.build({...v24,strategy:{...v24.strategy,locked:true,cap:0},ranks:v24.ranks},s24,next,next).date,null);});
