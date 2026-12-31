'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{build,baseline,codes}=require('./history.cjs'),fs=require('node:fs'),vm=require('node:vm');
function journal(date,quotes,actions=[]){return {date,actions,rows:[...codes.map((c,i)=>[c,'','上市',0,0,0,quotes[i]]),...Array.from({length:900},()=>['none'])]};}
const prior=baseline.map(([d,q])=>journal(d,q)),latest=date=>({date,source:{actionThrough:date}});
test('official history retains every baseline and crosses month/year without fabricated holiday',()=>{
 const q=baseline.at(-1)[1],r=build([...prior,journal('2026-12-31',q),journal('2027-01-04',q)],latest('2027-01-04'));
 assert.equal(r.days.length,9);assert.equal(r.through,'2027-01-04');assert.deepEqual(r.days[6].quotes,q);
 const buy=1.001*1.001425,sell=.999*(1-.001425-.003);
 assert.equal(Math.round(q.reduce((a,p)=>a+p*1000*sell,0)-baseline[0][1].reduce((a,p)=>a+p*1000*buy,0)),240996);
});
test('unverified corporate action, missing price and incomplete latest never pretend to be valid',()=>{
 const q=baseline.at(-1)[1],d='2026-12-31';
 assert.equal(build([...prior,journal(d,q,[{id:'上市:7765'}])],latest(d)).through,'2026-12-30');
 assert.equal(build([...prior,journal(d,[0,...q.slice(1)])],latest(d)).blocked.date,d);
 assert.equal(build(prior,latest(d)).blocked.date,d);
 assert.throws(()=>build(prior,{date:d,source:{actionThrough:'2026-12-30'}}));
});
const now=Date.parse('2026-12-31T10:10:00+08:00'),at=now-1000;
function msg(code){return {c:code,ex:'tse',ch:code+'.tw',d:'20261231',t:'10:09:59',tlong:String(at),z:'100',y:'99',h:'101',l:'98',v:'200',tv:'1',ip:'0',ts:'0'};}
test('worker batches 10 symbols, validates date/time/price/trades and CORS',async()=>{
 const {parse,handle}=await import('./worker.mjs');const body={rtcode:'0000',queryTime:{sysDate:'20261231'},msgArray:codes.map(msg)};
 assert.equal(parse(body,now).length,10);
 assert.equal(parse({...body,msgArray:[{...msg(codes[0]),d:'20261230'},...codes.slice(1).map(msg)]},now).length,9);
 assert.equal(parse({...body,msgArray:[{...msg(codes[0]),z:'-'},...codes.slice(1).map(msg)]},now).length,9);
 assert.equal(parse(body,now+86400000).length,0);
 const url='https://example.workers.dev/fixed10',headers={Origin:'https://kasnm73791-arch.github.io'};
 let calls=0;const fetcher=async u=>{calls++;assert.equal((u.match(/tse_/g)||[]).length,10);return new Response(JSON.stringify(body));};
 const r=await handle(new Request(url,{headers}),fetcher,now,null);assert.equal(r.status,200);assert.equal((await r.json()).ticks.length,10);assert.equal(calls,1);
 assert.equal((await handle(new Request(url+'?code=2330',{headers}),fetcher,now,null)).status,404);
 assert.equal((await handle(new Request(url),fetcher,now,null)).status,403);
 assert.equal((await handle(new Request(url,{headers}),fetcher,Date.parse('2026-12-31T14:00:00+08:00'),null)).status,200);assert.equal(calls,1);
});
test('browser calculates official 12/30, appends next session, replaces provisional and preserves history',()=>{
 const ui=fs.readFileSync('v40-d5-ui.js','utf8');
 const section=ui.slice(ui.indexOf('let lot=null'),ui.indexOf('const monthMove='));
 const ctx=vm.createContext({tdy:()=> '2027-01-04',Date,Map,Number,JSON,Math,Error});
 vm.runInContext(section+';globalThis.readDays=fixedDays;globalThis.accept=acceptFixedArchive;',ctx);
 assert.equal(Math.round(ctx.readDays().at(-1).cumulativePnl),240996);
 const q=baseline.at(-1)[1],a=build([...prior,journal('2026-12-31',q),journal('2027-01-04',q)],latest('2027-01-04'));
 ctx.accept(JSON.parse(JSON.stringify(a)));assert.equal(ctx.readDays().length,9);assert.equal(ctx.readDays().at(-1).date,'2027-01-04');
 assert.throws(()=>ctx.accept(build(prior,latest('2026-12-30'))));
 assert.match(ui,/setInterval\(refreshFixed,60000\)/);assert.match(ui,/visibilitychange/);
});
test('browser accumulates only genuine same-day trades, rejects reference mismatch and replaces intraday with official',()=>{
 const ui=fs.readFileSync('v40-d5-ui.js','utf8'),section=ui.slice(ui.indexOf('let lot=null'),ui.indexOf('const monthMove='));
 const ctx=vm.createContext({tdy:()=> '2026-12-31',Date,Map,Number,JSON,Math,Error});
 vm.runInContext(section+';globalThis.readDays=fixedDays;globalThis.accept=acceptFixedArchive;globalThis.live=acceptFixedTicks;',ctx);
 const q=baseline.at(-1)[1],ticks=codes.map((code,i)=>({code,price:q[i]+1,previous:q[i],at,source:"TWSE MIS"}));
 const body={schema:1,date:'2026-12-31',session:true,checkedAt:now,ticks};
 ctx.live({...body,ticks:ticks.slice(0,9)},now);assert.equal(ctx.readDays().length,7);
 ctx.live({...body,ticks:ticks.slice(9)},now);assert.equal(ctx.readDays().length,8);assert.equal(ctx.readDays().at(-1).intraday,true);
 assert.throws(()=>ctx.live({...body,ticks:[{...ticks[0],previous:1}]},now));assert.equal(ctx.readDays().length,7);
 ctx.live(body,now);ctx.accept(build([...prior,journal('2026-12-31',q)],latest('2026-12-31')));assert.equal(ctx.readDays().length,8);assert.equal(ctx.readDays().at(-1).intraday,undefined);
});

test('backup data must identify Taiwan symbol, TWD and same-day regular market time',async()=>{
 const {parseYahoo,handle}=await import('./worker.mjs');
 const body=code=>({chart:{result:[{meta:{symbol:code+'.TW',currency:'TWD',exchangeTimezoneName:'Asia/Taipei',instrumentType:'EQUITY',regularMarketTime:at/1000,regularMarketPrice:100,chartPreviousClose:99}}],error:null}});
 assert.equal(parseYahoo(body('7765'),'7765',now).price,100);
 assert.equal(parseYahoo(body('1477'),'7765',now),null);
 assert.equal(parseYahoo(body('7765'),'7765',now+86400000),null);
 const r=await handle(new Request('https://example.workers.dev/fixed10',{headers:{Origin:'https://kasnm73791-arch.github.io'}}),async u=>{
   if(u.includes('mis.twse'))return new Response('unavailable',{status:503});
   const code=/chart\/(\d{4})\.TW/.exec(u)[1];return new Response(JSON.stringify(body(code)));
 },now,null);const j=await r.json();assert.equal(j.ticks.length,10);assert.equal(j.diagnostic.yahoo,10);
});

test('official D5 ranking refreshes by published status, not arbitrary intraday prices',()=>{
 const ui=fs.readFileSync('v40-d5-ui.js','utf8');assert.match(ui,/setInterval\(refreshOfficial,60000\)/);assert.match(ui,/每日盤後更新，盤中不改排名/);assert.match(ui,/st.ok===true&&st.date!==v.date/);
});
