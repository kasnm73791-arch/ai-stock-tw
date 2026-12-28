'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const D=require('./deploy.cjs'),B=require('./bridge.cjs'),A=require('./adaptive.cjs');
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
  {id:'上櫃:3685',name:'元創精密',p:38.5,mom:1.1029783779923856,normal:0.015,dynamic:0.01,atr:2.189285714285714,stop:34.121428571428574},
  {id:'上櫃:6690',name:'安碁資訊',p:366,mom:.7283199123047792,normal:.011966135180908964,atr:10,stop:346}
 ]};
 const expected=D.momentumTop(v,'2026-12-22');
 assert.match(expected,/2026-12-21｜1601 檔｜廣度 19\.30%/);
 assert.match(expected,/1\. 上櫃:3685 元創精密｜38\.50 元\n動能 110\.30%｜新倉上限 1\.50%/);
 assert.match(expected,/停利啟動 42\.35 元｜停損 34\.12 元/);
 assert.match(expected,/2\. 上櫃:6690 安碁資訊｜366\.00 元\n動能 72\.83%｜新倉上限 1\.20%/);
 assert.match(D.momentumTop({...v,complete:false},'2026-12-22'),/尚未完整/);
 assert.match(D.momentumTop({...v,date:'2026-12-23'},'2026-12-22'),/尚未完整/);
 assert.match(D.momentumTop({...v,picks:[]},'2026-12-22'),/無候選資料/);
 assert.match(D.momentumTop({...v,picks:[v.picks[0],v.picks[0]]},'2026-12-22'),/尚未完整/);
 const {handle}=await import('./worker.mjs'),f=fixture();f.snap.top=expected;await f.ready();
 await handle(f.update(1,'/top40'),f.env,f.opts);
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
test('V3.4 original V2.7 swing model: same date, valid ATR and entry price; no invented prices',()=>{
 const v=rank34(), d='2026-12-21', src={engineVersion:30,complete:true,date:d,modes:{swing:{rows:v.rows.map(r=>({id:r.id,p:r.p,level:99,atr:2,stage:'confirm'}))}}};
 assert.match(O.qualityTop(v,'2026-12-22',d,src).answer,/停利 107\.70 元｜停損 96\.50 元/);
 assert.match(O.qualityTop(v,'2026-12-22',d,{...src,date:'2026-12-20'}).answer,/暫不估算/);
 assert.equal(O.swingPlan({...src,modes:{swing:{rows:[{...src.modes.swing.rows[0],atr:10}]}}},d,v.rows[0]),null);
});
test('only rank commands are offered; prior hold49 data cannot be read; private endpoint secured',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture();f.snap.extras={top34:O.qualityTop(rank34(),'2026-12-22','2026-12-21'),adaptive:A.build(null,null,null,'2026-12-21','2026-12-21')};await f.ready();
 f.snap.top='台股 AI V4.0｜盤後動能前十名\n停利啟動 110 元｜停損 96 元';
 f.sql.prepare('UPDATE v43_active SET top=?').run(f.snap.top);
 await handle(f.update(1,'/top34',999),f.env,f.opts);assert.equal(f.replies.length,0);
 await handle(f.update(2,'/top34'),f.env,f.opts);await handle(f.update(3,'/hold49'),f.env,f.opts);await handle(f.update(4,'/top40'),f.env,f.opts);
 assert.match(f.replies[0].text,/V3\.4.*波段優質股排行/);assert.doesNotMatch(f.replies[1].text,/hold49|固定持股/);assert.match(f.replies[2].text,/停利啟動/);
 const res=await handle(new Request('https://example.test/health'),f.env,f.opts);
 assert.deepEqual(await res.json(),{version:'4.3',ready:true,observationCommands:true});
 const url='https://example.test/internal/observation-check';
 assert.equal((await handle(new Request(url),f.env,f.opts)).status,403);
 const check=await handle(new Request(url,{headers:{authorization:'Bearer internal-secret'}}),f.env,f.opts);
 assert.deepEqual(await check.json(),{top34:true,top:true,adaptive:true,hold49Removed:true});
});
test('sync cleans former hold49 snapshot data and preserves active rank on older sync',async()=>{
 const f=fixture();f.snap.extras={top34:O.qualityTop(rank34(),'2026-12-22','2026-12-21'),hold49:{date:'2026-12-18',answer:'old'}};await f.ready();
 await D.syncSnapshot(f.api,{...f.snap,id:'b',at:'2026-12-21T02:00:00Z',extras:{top34:O.qualityTop(rank34(),'2026-12-22','2026-12-21')}});
 assert.equal(f.sql.prepare("SELECT count(*) AS n FROM v43_extra WHERE kind='hold49'").get().n,0);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM v43_extra').get().n,1);
 await D.syncSnapshot(f.api,{...f.snap,id:'c',date:'2026-12-17',at:'2026-12-21T03:00:00Z',extras:{}});
 assert.equal(f.sql.prepare('SELECT snapshot FROM v43_active').get().snapshot,'b');
});


const d='2026-12-21', good={ok:true,date:d,requested:d};
function adaptiveFixture(name='震盪整理',cap=.5,group='E',n=57){
 const row={rank:1,id:'上市:2356',name:'英業達',price:100,momentum:.18,momentumKind:'120日動能',signal:'觀察',eligible:cap>0,stop:92,trailTrigger:110,trailExample:101.2};
 return {date:d,state:{name,cap},source:{rows:1970,actionThrough:d},v53:{date:d,currentChoice:{group,n,reason:'歷史同環境',scores:{A:-.2,B:-.3,C:-.4,D:-.5,E:-.1}},ranks:{[group]:[row]},meta:{[group]:{cap,mode:'測試組',eligible:cap>0?1:0}}}};
}
test('V5.3 follows frozen market choices, sample fallback, five regimes and zero new positions',()=>{
 for(const [name,cap,g,n] of [['強勢多頭',1,'A',57],['溫和多頭',.7,'A',57],['震盪整理',.5,'E',57],['弱勢空頭',.3,'E',57],['極端空頭',0,'A',57],['弱勢空頭',.3,'A',19]]){
  const data=adaptiveFixture(name,cap,g,n), r=A.build(data,good,null,d,d);
  assert.equal(r.group,g);assert.equal(r.fresh,true);assert.equal(r.cap,cap);
  assert.match(r.answer,/停利啟動 110.00 元｜停損 92.00 元/);assert.match(r.answer,/上市:2356/);
  if(!cap){assert.match(r.answer,/不開新倉/);assert.doesNotMatch(r.answer,/符合候選條件/);}
 }
});
test('V5.3 pending or mismatched data stays historical; invalid choice or dates fail closed',()=>{
 const data=adaptiveFixture(), m={ok:true,latest:{date:'2026-12-22',state:'弱勢空頭'}},r=A.build(data,{ok:false},m,'2026-12-22','2026-12-22');
 assert.equal(r.fresh,false);assert.match(r.answer,/最後有效歷史觀察榜/);assert.match(r.answer,/弱勢空頭/);assert.doesNotMatch(r.answer,/符合候選條件/);
 assert.equal(A.build(data,good,null,d,'2026-12-20').fresh,false);
 assert.equal(A.build(data,good,null,'2026-12-20',d).date,null);
 assert.equal(A.build(adaptiveFixture('震盪整理',.5,'A',57),good,null,d,d).date,null);
 assert.equal(A.build({...data,state:{name:'bad',cap:1}},good,null,d,d).date,null);
 const bad=structuredClone(data);bad.v53.ranks.E[0].stop=120;assert.equal(A.build(bad,good,null,d,d).date,null);
});
test('adaptive top through private webhook and one daily push with comparison',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture(), x=A.build(adaptiveFixture(),good,null,d,d);
 f.snap.date=d;f.snap.extras={adaptive:x};await f.ready();
 await handle(f.update(1,'/top',999),f.env,f.opts);assert.equal(f.replies.length,0);
 await handle(f.update(2,'/top'),f.env,f.opts);assert.match(f.replies[0].text,/獲利優先研究組：E/);
 const prior={date:'2026-12-18',group:'A',state:'溫和多頭',rows:[{id:'上市:1234',name:'前次股'}],status:'sent'};
 f.sql.prepare("INSERT INTO v43_meta VALUES('adaptive_notice',?)").run(JSON.stringify(prior));
 let sent=[];const tg=async(_,p)=>{sent.push(p.text);return {message_id:1}};
 assert.equal(await D.notifyAdaptive(f.api,{...f.snap,extras:{adaptive:{...x,fresh:false}}},tg,f.env,d),false);
 assert.equal(await D.notifyAdaptive(f.api,f.snap,tg,f.env,d),true);
 assert.equal(await D.notifyAdaptive(f.api,f.snap,tg,f.env,d),false);
 assert.equal(sent.length,1);assert.match(sent[0],/策略切換：A → E/);assert.match(sent[0],/新進榜：上市:2356/);assert.match(sent[0],/移出榜：上市:1234/);
});


test('single-use invitations, independent lists, admin-only commands, revoke, expiry and no owner data mutation',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture();await f.ready();
 let id=100;const msg=async(t,chat=123,opts=f.opts)=>{const n=f.replies.length;await handle(f.update(id++,t,chat),f.env,opts);return f.replies.length>n?f.replies.at(-1):null;};
 await msg('/watch 2356:short');
 assert.match((await msg('/start',999)).text,/邀請制/);
 assert.equal(await msg('/top',999),null);
 const link=async()=>{const r=await msg('/invite');return r.text.match(/start=(invite_[a-f0-9]{32})/)[1];};
 const a=await link(),b=await link();
 assert.equal(f.sql.prepare('SELECT hash FROM v43_invite LIMIT 1').get().hash.length,64);
 assert.match((await msg('/start '+a,999)).text,/已啟用/);
 assert.match((await msg('/start '+a,888)).text,/無效/);
 assert.match((await msg('/start '+b,888)).text,/已啟用/);
 assert.match((await msg('/list',999)).text,/沒有賣出監控/);
 assert.match((await msg('/watch 2356:swing',999)).text,/波段/);
 assert.match((await msg('/list',888)).text,/沒有賣出監控/);
 assert.doesNotMatch((await msg('/members',999)).text,/888|999|免費測試會員/);
 assert.match((await msg('/list')).text,/2356｜短線/);
 assert.match((await msg('/list',999)).text,/2356｜波段/);
 await msg('/resetwatch',999);assert.match((await msg('/list')).text,/短線/);
 assert.equal((await msg('/status',888)).chat_id,'888');
 assert.match((await msg('/members')).text,/2\/5/);
 await msg('/watch 2356:swing',999);
 await msg('/revoke 999');assert.equal(await msg('/list',999),null);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM v43_member_watch WHERE chat='999'").get().n,0);
 assert.match((await msg('/start '+a,999)).text,/無效/);
 await msg('/stop',888);assert.equal(f.sql.prepare('SELECT count(*) n FROM v43_member').get().n,0);
 const c=await link();f.sql.prepare('UPDATE v43_invite SET expires_ms=? WHERE claimed_by IS NULL').run(now-1);
 assert.match((await msg('/start '+c,777)).text,/過期/);
 assert.equal((await handle(new Request('https://example.test/internal/members-check'),f.env,f.opts)).status,403);
 assert.deepEqual(await (await handle(new Request('https://example.test/internal/members-check',{headers:{authorization:'Bearer internal-secret'}}),f.env,f.opts)).json(),{inviteOnly:true,isolated:true});
});

test('member daily and risk pushes are isolated, date gated and deduplicated',async()=>{
 const f=fixture(),day='2026-12-21';f.snap.date=day;f.snap.extras={adaptive:{date:day,fresh:true,answer:'V6.2 新日報'}};
 await f.ready();f.sql.exec("INSERT INTO v43_member(chat,joined_ms) VALUES('999',1),('888',2); INSERT INTO v43_member_watch VALUES('999','2356','swing');");
 const data={v30:{engineVersion:30,date:day,complete:true,riskAsOf:day,modes:{short:{rows:[]},swing:{rows:[]}}},v33:{engineVersion:33,date:day,complete:true,rows:[{id:'上市:2356',p:100,name:'測試股',modes:{swing:{coverage:100,risk:90,action:'exit',why:['測試']}}}]},v37:{engineVersion:37,date:day,complete:true,dataQuality:{officialCorporateActions:true},rows:[]}};
 const sent=[],tg=async(_,p)=>sent.push(p);
 await D.notifyMembers(f.api,f.snap,data,tg,f.env,day);
 assert.deepEqual(sent.filter(x=>/新日報/.test(x.text)).map(x=>x.chat_id).sort(),['888','999']);
 assert.deepEqual(sent.filter(x=>/賣出風險/.test(x.text)).map(x=>x.chat_id),['999']);
 assert.ok(sent.every(x=>x.chat_id!=='123'));
 await D.notifyMembers(f.api,f.snap,data,tg,f.env,day);
 assert.equal(sent.length,3);
});

test('trial enforces five seats, cancels unused invitations, and protects an owner from self-revocation',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture();await f.ready();let id=200;
 const msg=async(t,chat=123)=>{await handle(f.update(id++,t,chat),f.env,f.opts);return f.replies.at(-1).text;};
 const token=async()=> (await msg('/invite')).match(/start=(invite_[a-f0-9]{32})/)[1];
 const unused=await token();await msg('/cancelinvites');
 assert.match(await msg('/start '+unused,888),/無效/);
 for(let i=0;i<5;i++){const code=await token();assert.match(await msg('/start '+code,800+i),/已啟用/);}
 assert.match(await msg('/members'),/5\/5/);
 assert.match(await msg('/invite'),/已滿/);
 assert.match(await msg('/revoke 123'),/無法移除管理員/);
 await msg('/revoke 800');assert.match(await msg('/start '+await token(),900),/已啟用/);
});


test('formal resonance lookup validates snapshot and marks old date, preserves unavailable fallback',async()=>{
  const {resonance}=await import('./worker.mjs');
  const x={strategyId:'E_REGIME_100K',schema:1,formal:true,paperOnly:true,complete:true,date:'2026-12-28',capital:1000000,budget:100000,source:{indexDate:'2026-12-28',actionsThrough:'2026-12-28'},market:{label:'弱勢空頭',stopPct:0.05},paper:{pnl:0},risk:1,candidates:[{id:'上市:2033',name:'佳大',rank:4,price:78.1,turnRatio:2.3,held:false}],positions:[]};
  const fetcher=async()=>new Response(JSON.stringify(x));
  assert.match(await resonance(Date.parse('2026-12-28T12:00Z'),fetcher),/5%收盤停損/);
  assert.match(await resonance(Date.parse('2026-12-29T12:00Z'),fetcher),/非今日資料/);
  x.complete=false;assert.match(await resonance(Date.parse('2026-12-29T12:00Z'),fetcher),/暫停新訊號/);
});
