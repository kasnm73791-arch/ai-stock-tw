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
