import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {checkAlerts,verifyFirstSession,inSession,intradayCommand,parseTicks} from './intraday.mjs';
import {handle} from './worker.mjs';
import deploy from './deploy.cjs';

const tw=t=>Date.parse('2026-12-24T'+t+'+08:00');
const now=tw('09:01:10');
const stock={code:'2330',ex:'tse'},otc={code:'6488',ex:'otc'};
const row={d:'20261224',t:'09:01:01',tlong:String(tw('09:01:01')),c:'2330',ch:'2330.tw',ex:'tse',z:'100.5000',v:'340',tv:'7',h:'101',l:'94',ip:'0',ts:'0'};
const row2={...row,c:'6488',ch:'6488.tw',ex:'otc',z:'94.0000'};
const body=(...rows)=>({rtcode:'0000',queryTime:{sysDate:'20261224'},msgArray:rows});
const response=()=>Response.json(body(row,row2));
function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const s of deploy.SCHEMA)sql.exec(s);
 sql.exec(`INSERT INTO v43_active VALUES(1,'abc','2026-12-23','2026-12-23T15:00:00Z','status','top',2);
   INSERT INTO v43_answers VALUES('abc','2330','台股 AI V4.2｜上市:2330 測試 收盤 99');
   INSERT INTO v43_answers VALUES('abc','6488','台股 AI V4.2｜上櫃:6488 測試 收盤 95');
   INSERT INTO v43_meta VALUES('intraday_cron','enabled');`);
 const db={prepare:q=>({bind(...params){
   const s=sql.prepare(q);
   return {first:async()=>s.get(...params),all:async()=>({results:s.all(...params)}),run:async()=>({meta:s.run(...params)})};
 }}),batch:ps=>Promise.all(ps.map(p=>p.run()))};
 const replies=[],requests=[];
 const env={TELEGRAM_CHAT_ID:'123',TELEGRAM_BOT_TOKEN:'1:fake',WEBHOOK_SECRET:'hook',INTERNAL_SECRET:'internal',DB:db};
 const fetcher=async(url,opts)=>{
   if(url.startsWith('https://mis.twse.com.tw/')){
     requests.push(url);
     assert.equal(opts.redirect,'manual');
     assert.equal(opts.headers.authorization,undefined);
     return response();
   }
   assert.equal(url,'https://api.telegram.org/bot1:fake/sendMessage');
   const sent=JSON.parse(opts.body);assert.equal(sent.chat_id,'123');
   replies.push(sent.text);
   return Response.json({ok:true});
 };
 const update=(text,id=1,user=123,secret='hook')=>handle(new Request('https://test.invalid/telegram',{
   method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},
   body:JSON.stringify({update_id:id,message:{text,date:now/1000,chat:{type:'private',id:user},from:{id:user}}})
 }),env,{now,fetcher});
 const command=(text,at=now-30000)=>intradayCommand(db,text,()=>at,fetcher);
 const run=(send=async text=>{replies.push(text)},feed=fetcher,at=now)=>checkAlerts(db,send,()=>at,feed);
 return {sql,db,env,replies,requests,fetcher,update,command,run};
}
test('weekday continuous session only; excludes closing auction, holidays with old ticks, and stale or future trades',()=>{
 assert.equal(inSession(now),true);
 for(const ms of [tw('08:59:59'),tw('13:25:00'),tw('13:30:00'),now+2*86400000]){
   assert.equal(inSession(ms),false);
   assert.equal(parseTicks(body(row),[stock],ms).size,0);
 }
 const ticks=parseTicks(body(row,row2),[stock,otc],now);
 assert.equal(ticks.get('2330').price,100.5);assert.equal(ticks.get('6488').price,94);
 for(const data of [null,{...body(row),rtcode:'5000'},{...body(row),queryTime:{sysDate:'20261223'}},body(row,row),
  ...[{ex:'otc'},{d:'20261223'},{t:'08:59:59',tlong:String(tw('08:59:59'))},{c:'0000'},{ch:'1111.tw'},
  {z:'-',pz:'100',y:'100',a:'100',b:'100'},{z:0},{z:'103'},{tv:0},{ts:'1'},{ip:'1'},{tlong:0},{l:'-'}].map(x=>body({...row,...x}))]){
  assert.equal(parseTicks(data,[stock],now).size,0);
 }
 for(const t of [tw('09:01:00'),tw('09:02:32'),now+86400000])assert.equal(parseTicks(body(row),[stock],t).size,0);
});
test('owner-only quotes, deep links, aliases, and preservation of nightly answers; no public endpoint',async()=>{
 const f=fixture();
 assert.equal((await f.update('/price 2330',1,123,'wrong')).status,403);
 await f.update('/alert 2330 >= 99',1,999);await f.update('2330',1,999);
 assert.equal(f.requests.length,0);assert.equal(f.replies.length,0);
 for(const [i,c] of ['2330','/price 6488','/start price_2330','/price 9999'].entries())await f.update(c,i+1);
 await f.update('/price 9999',4);
 assert.equal(f.replies.length,4);assert.equal(f.requests.length,3);
 assert.match(f.replies[0],/上市 2330｜100.50 元｜2026-12-24 09:01:01[\s\S]*收盤 99/);
 assert.match(f.replies[1],/上櫃 6488｜94.00/);
 assert.match(f.replies[2],/上市 2330/);assert.match(f.replies[3],/無法確認/);
 assert.match(await f.command('/price 2330',tw('14:30:00')),/不在一般交易時段/);
 assert.equal((await handle(new Request('https://test.invalid/quote'),f.env)).status,404);
 assert.equal((await handle(new Request('https://test.invalid/internal/intraday-check'),f.env)).status,403);
 const diagnostic=await handle(new Request('https://test.invalid/internal/intraday-check',{headers:{authorization:'Bearer internal'}}),f.env,{fetcher:f.fetcher});
 const result=await diagnostic.json();assert.ok(result.tse&&result.otc&&result.alerts);assert.equal(result.price,undefined);
});
test('opt-in only, two markets batched, inclusive trigger and exactly one reservation under concurrent cron invocations',async()=>{
 const f=fixture();
 await f.run();assert.equal(f.requests.length,0);
 assert.match(await f.command('/alert 2330 >= 100.5'),/已設定一次/);
 assert.match(await f.command('/alert 6488 ≤94'),/已設定一次/);
 assert.match(await f.command('/alert 6488 >= 99'),/已設定一次/);
 await Promise.all([f.run(),f.run()]);
 assert.equal(f.replies.length,1);assert.match(f.replies[0],/100.50 元/);assert.match(f.replies[0],/94.00 元/);
 assert.match(f.requests[0],/tse_2330.tw/);assert.match(f.requests[0],/otc_6488.tw/);
 await f.run();assert.equal(f.replies.length,1);
 assert.match(await f.command('/alerts'),/已送達 Telegram/);
 assert.match(await f.command('/unalert 6488 >='),/已取消/);
 assert.match(await f.command('/unalert 2330'),/已取消/);
 const n=f.requests.length;await f.run();assert.equal(f.requests.length,n);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM v43_watch').get().n,0);
});
test('ambiguous send is not replayed, stale/missing quotes never trigger and changing the threshold invalidates in-flight results',async()=>{
 const f=fixture();
 await f.command('/alert 2330 >= 100');
 await f.run(undefined,async()=>new Response('error',{status:503}));
 await f.run(undefined,async()=>Response.json(body({...row,z:'-'})));
 await f.run(undefined,undefined,tw('13:25:00'));
 await f.run(undefined,async()=>{await f.command('/alert 2330 >= 105');return response()});
 await f.run();
 await f.command('/alert 2330 >= 90',now);await f.run(); // no trades before creation
 assert.equal(f.replies.length,0);
 await f.command('/alert 2330 >= 90');
 await assert.rejects(f.run(async()=>{throw Error('uncertain')}),/uncertain/);
 await f.run();assert.equal(f.replies.length,0);
 assert.match(await f.command('/alerts'),/待確認，不重送/);
 assert.doesNotMatch(await f.command('/alert 2330 >= -1'),/已設定一次/);
 assert.doesNotMatch(await f.command('/alert 0000 >= 1'),/已設定一次/);
});
test('registration preserves unrelated triggers, verifies readback and degrades safely without access',async ctx=>{
 ctx.mock.method(console,'log',()=>{});
 let schedules=[{cron:'12 2 * * fri'}],puts=0,mode='';
 const api=async(method,path,body)=>{
   assert.match(path,/\/schedules$/);
   if(method==='PUT'){schedules=body;puts++;}
   return {schedules};
 };
 const sql=async batch=>{mode=batch[0].params[0]};
 const probe=async()=>Response.json({privateQuotes:true,alerts:true,tse:true,otc:true,fresh:0});
 await deploy.registerPriceAlerts(api,sql,'https://test.invalid','secret',probe);
 await deploy.registerPriceAlerts(api,sql,'https://test.invalid','secret',probe);
 assert.equal(puts,1);assert.equal(schedules.length,2);assert.equal(schedules[0].cron,'12 2 * * fri');assert.equal(mode,'enabled');
 await deploy.registerPriceAlerts(async()=>{throw Error('denied')},sql,'https://test.invalid','secret',probe);
 assert.equal(mode,'unknown');
});
test('first-session check stores only a count, stops on success and never creates an alert',async t=>{
  const f=fixture(),at=Date.parse('2026-12-28T09:05:05+08:00');
  t.mock.method(Date,'now',()=>at);
  let calls=0;
  const fetcher=async()=>{calls++;return Response.json({rtcode:'0000',msgArray:[row,row2].map(x=>({...x,d:'20261228',t:'09:05:00',tlong:String(at-5000)}))});};
  await verifyFirstSession(f.db,tw('09:05:05'),fetcher);
  assert.equal(calls,0);
  await verifyFirstSession(f.db,at,fetcher);await verifyFirstSession(f.db,at+600000,fetcher);
  assert.equal(calls,1);
  const text=await f.command('/alerts',at);
  assert.match(text,/有效成交 2\/2/);assert.doesNotMatch(text,/100\.5/);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM v43_alert').get().n,0);
});
test('MIS rejects redirects and never follows destinations outside the feed',async()=>{
  const f=fixture();
  await f.command('/alert 2330 >= 90');
  let requests=0;
  await f.run(undefined,async (url,opts)=>{
    requests++;
    assert.equal(opts.redirect,'manual');
    return new Response(JSON.stringify(body(row)),{status:302,headers:{location:'https://example.invalid'}});
  });
  assert.equal(requests,1);
  assert.equal(f.replies.length,0);
  assert.match(await f.command('/alerts'),/監看中/);
});


test('member alert threshold, cancellation and delivery are scoped separately from owner and other member',async()=>{
 const f=fixture();f.sql.exec("INSERT INTO v43_member(chat,joined_ms) VALUES('999',1),('888',2);");
 const command=(text,chat)=>intradayCommand(f.db,text,()=>now-30000,f.fetcher,chat);
 await f.command('/alert 2330 >= 110');
 assert.match(await command('/alert 2330 >= 100','999'),/已設定一次/);
 assert.match(await command('/alert 2330 >= 105','888'),/已設定一次/);
 assert.match(await command('/alerts','999'),/100\.00/);
 assert.doesNotMatch(await command('/alerts','999'),/105\.00|110\.00/);
 const sent=[];
 await checkAlerts(f.db,async(t,chat)=>sent.push({t,chat}),()=>now,f.fetcher,true);
 assert.equal(sent.length,1);assert.equal(sent[0].chat,'999');
 assert.match(sent[0].t,/100\.00/);assert.doesNotMatch(sent[0].t,/105\.00|110\.00/);
 await command('/unalert 2330','999');
 assert.match(await command('/alerts','888'),/105\.00/);
 assert.match(await f.command('/alerts'),/110\.00/);
});
