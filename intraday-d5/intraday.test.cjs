'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),M=require('./model.js'),B=require('./baseline.cjs'),E=require('../research-web/engine/research/v44-regime-review/engine.cjs');
const day='2026-12-31',now=Date.parse(day+'T10:00:00+08:00');
function fixture(){
 const dates=Array.from({length:161},(_,i)=>new Date(Date.UTC(2026,11,31-160+i)).toISOString().slice(0,10));
 const codes=Array.from({length:505},(_,i)=>String(1000+i));
 const days=Object.fromEntries(dates.map((d,i)=>[d,codes.map((c,k)=>{const p=30+k/100+(.03+k/10000)*i,o=p/(1.003+k/100000);return [c,'公司'+c,'上市',o,p*1.01,o*.99,p,2000000];})]));
 const quotes=dates.map((d,i)=>new Map(days[d].map(r=>['上市:'+r[0],[i,...r.slice(3)]]))),act={byDate:new Map()};
 const history={complete:true,days:Object.fromEntries(dates.slice(0,-1).map(d=>[d,days[d]]))},prior=E.scan({dates:dates.slice(0,-1),quotes:quotes.slice(0,-1)},act).at(-1);
 const official={strategyId:'D5_NATIVE',complete:true,date:dates.at(-2),source:{actionsThrough:dates.at(-2),eligible:prior.total,quotes:codes.length},ranks:prior.picks.map(p=>({id:p.id,price:p.p,momentum:p.mom}))};
 const archive={complete:true,start:dates[0],end:official.date,rows:[]},status={ok:true,date:official.date,requested:official.date};
 return {dates,codes,days,quotes,act,history,archive,status,official};
}
test('exact official baseline parity; projecting a completed next bar reproduces original engine rank',()=>{
 const f=fixture(),b=B.build({...f,terms:{}});assert.equal(b.rows.length,505);
 const quotes=f.days[day],ticks=new Map(quotes.map((r,i)=>[r[0],{code:r[0],open:r[3],high:r[4],low:r[5],price:r[6],volume:r[7],previous:f.days[b.date][i][6],at:now-1000}]));
 const z=M.rank(b,ticks,now),official=E.scan({dates:f.dates,quotes:f.quotes},f.act).at(-1);
 assert.equal(z.coverage,505);assert.deepEqual(z.picks.map(r=>'上市:'+r.code),official.picks.map(r=>r.id));
 for(let i=0;i<z.picks.length;i++)assert(Math.abs(z.picks[i].momentum-official.picks[i].mom)<1e-10);
 // Never accept stale or changed reference close. Partial data is explicitly counted.
 ticks.get(f.codes[0]).at=now-6*60000;ticks.get(f.codes[1]).previous+=1;ticks.delete(f.codes[2]);
 const p=M.rank(b,ticks,now);assert.equal(p.coverage,502);assert.equal(p.actionMismatch,1);
 assert.throws(()=>B.build({...f,terms:{},official:{...f.official,ranks:f.official.ranks.slice(1)}}),/rank parity/);
});
test('same-day quoted stock, shares conversion, no phantom previous-day or zero-trade price',async()=>{
 const {parse}=await import('./worker.mjs');const r={c:'1234',ex:'tse',ch:'1234.tw',d:'20261231',t:'09:59:59',tlong:String(now-1000),z:'100',o:'99',h:'101',l:'98',y:'99',v:'200',tv:'-',ip:'0',ts:'0'};
 const b=msgArray=>({rtcode:'0000',queryTime:{sysDate:'20261231'},msgArray});
 assert.equal(parse(b([r]),['1234'],now)[0].volume,200000);
 assert.equal(parse(b([{...r,z:'-'}]),['1234'],now).length,0);
 assert.equal(parse(b([{...r,d:'20261230'}]),['1234'],now).length,0);
 assert.equal(parse(b([{...r,v:'0'}]),['1234'],now).length,0);
 assert.equal(parse(b([r,r]),['1234'],now).length,0);
});
test('worker restricts quote symbols to verified baseline batch and refuses arbitrary request',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture(),b=B.build({...f,terms:{}}),origin='https://kasnm73791-arch.github.io',url='https://example.workers.dev/batch?date='+b.date+'&batch=0';
 let calls=0;
 const fetcher=async u=>{calls++;if(u.includes('github.io'))return new Response(JSON.stringify(b));assert.equal((u.match(/tse_/g)||[]).length,40);return new Response(JSON.stringify({rtcode:'0000',msgArray:[]}));};
 const req=new Request(url,{headers:{Origin:origin}}),res=await handle(req,fetcher,now,null),j=await res.json();
 assert.equal(res.status,200);assert.equal(j.expected,40);assert.equal(j.ticks.length,0);assert.equal(calls,2);
 assert.equal((await handle(new Request(url+'&symbol=2330',{headers:{Origin:origin}}),fetcher,now,null)).status,400);
 assert.equal((await handle(new Request(url),fetcher,now,null)).status,404);
 assert.equal((await handle(req,fetcher,Date.parse(day+'T14:00:00+08:00'),null)).status,200);
});
test('separate UI and foreground minute polling; formal rank unchanged',()=>{
 const html=fs.readFileSync('v40-d5.html','utf8'),ui=fs.readFileSync('intraday-d5/ui.js','utf8');assert.match(html,/id="intradayD5Rank"/);assert.match(html,/id="ranks"/);assert.match(ui,/setInterval\(refresh,60000\)/);assert.match(ui,/部分股票覆蓋/);
});
test('official holdings endpoint uses published dynamic positions, rejects arbitrary symbols',async()=>{
 const {handle}=await import('./worker.mjs'),origin='https://kasnm73791-arch.github.io',baseDate='2026-12-30',url='https://example.workers.dev/holdings?date='+baseDate;
 const fetcher=async u=>{if(u.includes('github.io')){assert(u.includes('holdings-baseline.json'));return new Response(JSON.stringify({schema:1,date:baseDate,codes:['1234','5678']}));}if(u.includes('finance.yahoo.com'))return new Response('',{status:503});assert(u.includes('tse_1234.tw')&&u.includes('tse_5678.tw'));return new Response(JSON.stringify({rtcode:'0000',msgArray:[]}));};
 const r=await handle(new Request(url,{headers:{Origin:origin}}),fetcher,now,null);assert.equal(r.status,200);assert.equal((await r.json()).expected,2);
 assert.equal((await handle(new Request(url+'&symbol=2330',{headers:{Origin:origin}}),fetcher,now,null)).status,400);
});
test('missing z only preserves actual trade with unchanged same-day cumulative volume and OHLC; single-price traded range exact',async()=>{
 const {inspect,reconcile,parse}=await import('./worker.mjs');
 const r={c:'1234',ex:'tse',ch:'1234.tw',d:'20261231',t:'09:59:59',tlong:String(now-1000),z:'100',o:'99',h:'101',l:'98',y:'99',v:'200',ip:'0',ts:'0'};
 const body=(r,sysTime='10:00:00')=>({rtcode:'0000',queryTime:{sysDate:'20261231',sysTime},msgArray:[r]});
 const first=parse(body(r),['1234'],now);assert.equal(first.length,1);assert.equal(first[0].observedAt,now);
 const blank={...r,z:'-',t:'10:00:59',tlong:String(now+59000)};
 const snap=inspect(body(blank,'10:01:00'),['1234'],now+60000);
 const re=reconcile(snap.observations,first,now+60000);
 assert.equal(re.carried,1);assert.equal(re.ticks[0].price,100);assert.equal(re.ticks[0].at,now-1000);assert.equal(re.ticks[0].observedAt,now+60000);
 for(const bad of [{...blank,v:'201'},{...blank,y:'98'},{...blank,h:'102'}]){
  const q=reconcile(inspect(body(bad,'10:01:00'),['1234'],now+60000).observations,first,now+60000);assert.equal(q.ticks.length,0);assert.deepEqual(q.invalidCodes,['1234']);
 }
 const only={...r,z:'-',o:'100',h:'100',l:'100'};
 assert.equal(parse(body(only),['1234'],now)[0].price,100);assert.equal(parse(body(only),['1234'],now)[0].kind,'single-price');
 assert.equal(parse(body({...only,v:'0'}),['1234'],now).length,0);
 assert.equal(parse(body({...only,z:'invalid'}),['1234'],now).length,0);
 assert.equal(parse(body({...only,ts:'1'}),['1234'],now).length,0);
 assert.equal(reconcile(snap.observations,[],now+60000).ticks.length,0);
});
test('a provider rate limit backs off both holdings and market batches',async()=>{
 const {handle}=await import('./worker.mjs'),origin='https://kasnm73791-arch.github.io',date='2026-12-30',url='https://example.workers.dev/holdings?date='+date;
 const mem=new Map(),cache={match:async r=>mem.get(r.url)?.clone(),put:async(r,v)=>mem.set(r.url,v.clone())};let calls=0;
 const fetcher=async u=>{if(u.includes('github.io'))return new Response(JSON.stringify({schema:1,date,codes:['1234']}));if(u.includes('finance.yahoo.com'))return new Response('',{status:503});calls++;return new Response('',{status:429});};
 const headers={Origin:origin};
 const a=await (await handle(new Request(url,{headers}),fetcher,now,cache)).json();assert.equal(a.retryAfter,now+300000);assert.equal(calls,1);
 const b=await (await handle(new Request(url,{headers}),fetcher,now+60000,cache)).json();assert.equal(b.retryAfter,now+300000);assert.equal(calls,1);
});
test('Yahoo fallback is held-stock-only, timestamped, delayed quotes excluded from recent completeness',async()=>{
 const {handle,parseYahoo}=await import('./worker.mjs'),origin='https://kasnm73791-arch.github.io',date='2026-12-30',url='https://example.workers.dev/holdings?date='+date;
 const make=(code,at)=>({chart:{error:null,result:[{meta:{symbol:code+'.TW',currency:'TWD',exchangeTimezoneName:'Asia/Taipei',instrumentType:'EQUITY',regularMarketTime:at/1000,regularMarketPrice:100,chartPreviousClose:99}}]}});
 assert.equal(parseYahoo(make('1234',now-1000),'1234',now).price,100);assert.equal(parseYahoo(make('1234',now-86400000),'1234',now),null);
 const fetcher=async u=>{if(u.includes('github.io'))return new Response(JSON.stringify({schema:1,date,codes:['1234','5678']}));if(u.includes('twse'))return new Response(JSON.stringify({rtcode:'0000',msgArray:[]}));
 const code=u.match(/chart\/(\d{4})\.TW/)[1];return new Response(JSON.stringify(make(code,code==='1234'?now-60000:now-600000)));};
 const j=await (await handle(new Request(url,{headers:{Origin:origin}}),fetcher,now,null)).json();assert.equal(j.ticks[0].code,'1234');assert.equal(j.delayedTicks[0].code,'5678');assert.equal(j.backup.recent,1);assert.equal(j.backup.delayed,1);
});
