'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const D=require('./deploy.cjs'),B=require('./bridge.cjs');
const now=Date.parse('2026-12-21T12:00:00Z');
function fixture(){
  const sql=new DatabaseSync(':memory:');
  for(const s of D.SCHEMA)sql.exec(s);
  const db={prepare(q){return {bind(...p){const s=sql.prepare(q);return {first:async()=>s.get(...p),all:async()=>({results:s.all(...p)}),run:async()=>({meta:{changes:s.run(...p).changes}})};}};},batch:async ss=>{sql.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
  const api=async batch=>batch.map(x=>{const s=sql.prepare(x.sql);return /^SELECT/.test(x.sql)?{success:true,results:s.all(...x.params)}:{success:true,meta:s.run(...x.params)};});
  const env={DB:db,TELEGRAM_CHAT_ID:'123',TELEGRAM_BOT_TOKEN:'1:fake',WEBHOOK_SECRET:'test-secret',INTERNAL_SECRET:'internal-secret'};
  const replies=[];
  const opts={now,fetcher:async(url,req)=>{replies.push(JSON.parse(req.body));return new Response('{"ok":true}');}};
  const update=(id,text,chat=123,secret='test-secret')=>new Request('https://example.test/telegram',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body:JSON.stringify({update_id:id,message:{text,date:now/1000,chat:{id:chat,type:'private'},from:{id:chat}}})});
  const snap={id:'a',date:'2026-12-18',at:'2026-12-21T00:00:00Z',rows:[{code:'2356',answer:'台股 AI V4.2｜2356 測試股\n賣出風險 60/100'}],top:'起漲排行榜暫停',status:'個人監控：0 組\n當日自動預警資料門檻：未通過'};
  async function ready(){await D.syncSnapshot(api,snap);sql.prepare("INSERT INTO v43_meta VALUES('baseline',?)").run('["2356:short"]');}
  return {sql,env,replies,opts,update,ready,api,snap};
}
test('owner-only webhook, dedup, stale date and unchanged risk',async()=>{
  const {handle}=await import('./worker.mjs'),f=fixture();await f.ready();
  assert.equal((await handle(f.update(1,'2356',123,'wrong'),f.env,f.opts)).status,403);
  await handle(f.update(1,'2356',999),f.env,f.opts);assert.equal(f.replies.length,0);
  await handle(f.update(1,'2356'),f.env,f.opts);await handle(f.update(1,'2356'),f.env,f.opts);
  assert.equal(f.replies.length,1);assert.match(f.replies[0].text,/V4\.3.*2356/);assert.match(f.replies[0].text,/賣出風險 60\/100/);assert.match(f.replies[0].text,/非今日行情/);
  await handle(f.update(2,'/top'),f.env,f.opts);assert.match(f.replies[1].text,/暫停/);
});
test('watchlist: add / remove / reset; internal endpoint private',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture();await f.ready();
 for(const [i,t] of ['/watch 2356','/watch 9999','/list','/status','/remove 2356','/resetwatch'].entries())await handle(f.update(i+1,t),f.env,f.opts);
 assert.match(f.replies[0].text,/2356｜波段/);assert.match(f.replies[1].text,/未找到/);assert.match(f.replies[3].text,/1 組/);assert.match(f.replies[4].text,/沒有/);assert.match(f.replies[5].text,/2356｜短線/);
 const url='https://example.test/internal/watchlist';
 assert.equal((await handle(new Request(url),f.env,f.opts)).status,403);
 const r=await handle(new Request(url,{headers:{authorization:'Bearer internal-secret'}}),f.env,f.opts);
 assert.deepEqual(await r.json(),{watchlist:['2356:short']});
});
test('snapshot atomic publication and older snapshot rejected',async()=>{
 const f=fixture();await f.ready();
 await D.syncSnapshot(f.api,{...f.snap,id:'b',date:'2026-12-17',at:'2026-12-21T01:00:00Z'});
 assert.equal(f.sql.prepare('SELECT snapshot FROM v43_active').get().snapshot,'a');
 await assert.rejects(D.syncSnapshot(async batch=>batch.some(x=>x.sql.includes('count(*)'))?[{results:[{n:0}]}]:f.api(batch),{...f.snap,id:'c'}),/筆數/);
 assert.equal(f.sql.prepare('SELECT snapshot FROM v43_active').get().snapshot,'a');
 assert.throws(()=>D.buildSnapshot({v33:{engineVersion:33,complete:true,date:'2026-12-22',rows:[]}},'2026-12-21',1),/未驗證/);
});
test('bridge refuses untrusted hostname and authenticates private list',async()=>{
 assert.throws(()=>B.workerURL('https://ai-stock-tw-telegram-v43.foo.workers.dev.evil/telegram'),/未驗證/);
 const url='https://ai-stock-tw-telegram-v43.foo.workers.dev/telegram',token='fake';
 const result=await B.watchlistForAlerts({TELEGRAM_BOT_TOKEN:token},async()=>({url}),async(u,r)=>{assert.equal(u,url.replace('/telegram','/internal/watchlist'));assert.equal(r.headers.authorization,'Bearer '+B.derive(token,'internal'));return new Response('{"watchlist":["2356:swing"]}');});
 assert.deepEqual(result,[{code:'2356',mode:'swing'}]);
});

test('V4.0 website momentum top is independent from V4.1 alert quality gate',async()=>{
 const v={engineVersion:40,date:'2026-12-21',complete:true,total:1601,breadth:0.1930043722673329,picks:[
  {id:'上櫃:3685',name:'元創精密',p:38.5,mom:1.1029783779923856,normal:0.015,dynamic:0.01},
  {id:'上櫃:6690',name:'安碁資訊',p:366,mom:.7283199123047792,normal:.011966135180908964}
 ]};
 const expected=D.momentumTop(v,'2026-12-22');
 assert.match(expected,/2026-12-21｜1601 檔｜廣度 19\.30%/);
 assert.match(expected,/1\. 上櫃:3685 元創精密｜38\.50 元\n動能 110\.30%｜新倉上限 1\.50%/);
 assert.match(expected,/2\. 上櫃:6690 安碁資訊｜366\.00 元\n動能 72\.83%｜新倉上限 1\.20%/);
 assert.match(D.momentumTop({...v,complete:false},'2026-12-22'),/尚未完整/);
 assert.match(D.momentumTop({...v,date:'2026-12-23'},'2026-12-22'),/尚未完整/);
 assert.match(D.momentumTop({...v,picks:[]},'2026-12-22'),/無候選資料/);
 assert.match(D.momentumTop({...v,picks:[v.picks[0],v.picks[0]]},'2026-12-22'),/尚未完整/);
 const {handle}=await import('./worker.mjs'),f=fixture();f.snap.top=expected;await f.ready();
 await handle(f.update(1,'/top'),f.env,f.opts);
 assert.equal(f.replies[0].text,expected);
 await handle(f.update(2,'/status'),f.env,f.opts);
 assert.match(f.replies[1].text,/未通過/);
});

const O=require('./observations.cjs');
function rank34(){
  const row=(id,score,tier,missing=[])=>({id,name:'測試'+id,p:100,modes:{swing:{score,tier,entry:tier!=='watch',hard:[],missing}}});
  return {engineVersion:34,date:'2026-12-21',complete:true,macro:{gate:false,missing:['總體']},limits:{strong:75,candidate:62},counts:{swing:{strong:1,candidate:2,watch:1}},rows:[row('上市:1234',69,'candidate',['官方風控待確認']),row('上櫃:5678',81,'strong',['總體資料不足']),row('上市:5679',74,'candidate'),row('上市:1235',80,'watch')]};
}
test('V3.4 ranking uses only eligible wave tiers, sorted and labeled; never fills with watch or rejected rows',()=>{
 const v=rank34(),r=O.qualityTop(v,'2026-12-22','2026-12-21');
 assert.equal(r.date,'2026-12-21');assert.match(r.answer,/強訊號 1 檔｜候選 2 檔/);
 assert.match(r.answer,/1\. 上櫃:5678[\s\S]*2\. 上市:5679[\s\S]*3\. 上市:1234/);
 assert.match(r.answer,/官方風控待確認/);assert.doesNotMatch(r.answer,/上市:1235/);
 assert.match(r.answer,/僅供觀察/);
 for(const bad of [{...v,complete:false},{...v,date:'2026-12-23'},{...v,rows:v.rows.slice(1)}])assert.equal(O.qualityTop(bad,'2026-12-22','2026-12-21').date,null);
 assert.equal(O.qualityTop(v,'2026-12-22','2026-12-22').date,null);
 const empty={...v,rows:[],counts:{swing:{strong:0,candidate:0}}};
 assert.match(O.qualityTop(empty,'2026-12-22','2026-12-21').answer,/不強制湊十檔/);
});
function followup49(){
 const date='2026-12-21';
 return {version:'49-fixed-cohort-followup',sourceCommit:O.baseline.sourceCommit,cutoff:O.baseline.cutoff,through:date,sessionsSinceCutoff:1,verification:{normalizedMatches:36,files:13},provenance:{through:date,quotes:'test',calendar:'test',actions:'test'},current:O.baseline.groups.map(b=>({group:b.group,cutoff:O.baseline.cutoff,lastDate:date,first:{...b.first},last:{...b.first,date},milestones:{},remaining:b.lots.map(h=>({...h,final:h.initial,open:true,exitDate:null})),sellOrders:[]}))};
}
test('V4.9 reports frozen cohort, no unverified future PnL or forced milestone',()=>{
 const base=O.hold49(null,'2026-12-22');
 assert.equal(base.date,'2026-12-18');assert.match(base.answer,/基準快照/);assert.match(base.answer,/C 組｜帳戶總盈虧 -13,332 元/);assert.match(base.answer,/10日 待驗收/);
 const valid=followup49();assert.equal(O.validFollowup(valid,'2026-12-22'),true);
 assert.match(O.hold49(valid,'2026-12-22').answer,/已驗證追蹤：1 個交易日/);
 for(const mutate of [r=>r.current[0].remaining[0].initialQty++,r=>r.current[1].last.closedCount++,r=>delete r.provenance.actions,r=>r.current[2].sellOrders.push({reason:'加碼'}),r=>r.sessionsSinceCutoff=10,r=>r.through='2026-12-23']){
  const r=followup49();mutate(r);assert.equal(O.validFollowup(r,'2026-12-22'),false);assert.equal(O.hold49(r,'2026-12-22').date,O.baseline.cutoff);
 }
});
test('new commands reply through owner-only webhook; existing /top unaffected; health checks both commands',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture();f.snap.extras={top34:O.qualityTop(rank34(),'2026-12-22','2026-12-21'),hold49:O.hold49(null,'2026-12-22')};await f.ready();
 await handle(f.update(1,'/top34',999),f.env,f.opts);assert.equal(f.replies.length,0);
 await handle(f.update(2,'/top34'),f.env,f.opts);await handle(f.update(3,'/hold49'),f.env,f.opts);await handle(f.update(4,'/top'),f.env,f.opts);
 assert.match(f.replies[0].text,/V3\.4.*波段優質股排行/);assert.match(f.replies[1].text,/V4\.9.*五組固定持股驗收/);assert.match(f.replies[2].text,/暫停/);
 const res=await handle(new Request('https://example.test/health'),f.env,f.opts);
 assert.deepEqual(await res.json(),{version:'4.3',ready:true,observationCommands:true});
 const url='https://example.test/internal/observation-check';
 assert.equal((await handle(new Request(url),f.env,f.opts)).status,403);
 const check=await handle(new Request(url,{headers:{authorization:'Bearer internal-secret'}}),f.env,f.opts);
 assert.deepEqual(await check.json(),{top34:true,hold49:true});
});
test('older snapshots cannot replace new extra answers; invalid V4.9 future report retains latest verified result',async()=>{
 const f=fixture();f.snap.extras={top34:O.qualityTop(rank34(),'2026-12-22','2026-12-21'),hold49:O.hold49(followup49(),'2026-12-22')};await f.ready();
 await D.syncSnapshot(f.api,{...f.snap,id:'b',date:'2026-12-19',at:'2026-12-21T02:00:00Z',extras:{top34:O.qualityTop(null,'2026-12-22','2026-12-19'),hold49:O.hold49(null,'2026-12-22')}});
 const r=f.sql.prepare("SELECT trade_date FROM v43_extra WHERE snapshot='b' AND kind='hold49'").get();
 assert.equal(r.trade_date,'2026-12-21');
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM v43_extra').get().n,2);
});
