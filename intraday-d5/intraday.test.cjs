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
 const f=fixture(),b=B.build({...f,terms:{}});assert.equal(b.rows.length,505);assert(M.validWatch20(b));assert.equal(b.officialTop20.length,20);assert.deepEqual(b.officialTop20.slice(0,10).map(r=>r.code),b.officialTop10);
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
 const html=fs.readFileSync('v40-d5.html','utf8'),ui=fs.readFileSync('intraday-d5/ui.js','utf8');assert.match(html,/id="intradayD5Rank"/);assert.match(html,/id="ranks"/);assert.match(ui,/setInterval\(refresh,60000\)/);assert.match(ui,/正式前20名/);assert.match(ui,/top20/);assert.match(ui,/D5RefreshFormalPrices/);const formal=fs.readFileSync('v40-d5-ui.js','utf8');assert.match(formal,/quoteCode:r.id.slice\(3\)/);assert.match(formal,/股價／收盤.*買賣建議.*動能/);assert.match(formal,/td\[data-rank-advice\]/);assert.doesNotMatch(formal,/tbody td:last-child/);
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

test('official Top20 keeps all twenty and same order, extra ranks never become buy candidates',async()=>{
 const vm=require('node:vm');
 let clock=now, round=0, interval, officialDate='2026-12-30';const saved=new Map();
 class Clock extends Date{static now(){return clock;}}
 class Node{
  constructor(){this.children=[];this.dataset={};this.attrs={};this.hidden=false;this.textContent='';this.events={};}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(){this.children=[]}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(k,fn){this.events[k]=fn}
  querySelectorAll(selector){const all=[],key=selector.includes('data-quote-code')?'quoteCode':'code';const visit=n=>{if(n.dataset?.[key])all.push(n);for(const c of n.children??[])visit(c)};for(const c of this.children)visit(c);return all;}
 }
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
 $('ranks').textContent='正式榜單不改動';
 const topPrice=new Node();topPrice.dataset={quoteCode:'1000',quoteDate:'2026-12-30',quotePrice:'100'};$('ranks').append(topPrice);const mismatched=new Node();mismatched.dataset={quoteCode:'1001',quoteDate:'2026-12-29',quotePrice:'100'};$('ranks').append(mismatched);
 const document={hidden:false,getElementById:$,createElement:()=>new Node(),addEventListener(){}},window={D5LiveModel:M,localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},liveRankAdvice:(code,date)=>date==='2026-12-30'&&code==='1000'?'續抱':'等待'};
 const b={schema:1,date:'2026-12-30',available:true,scope:'上市四碼',formula:'D5_NATIVE_INTRADAY',batchSize:40,officialTop10:Array.from({length:10},(_,i)=>String(1000+i)),officialTop20:Array.from({length:20},(_,i)=>({rank:i+1,code:String(1000+i),name:'公司'+i,price:100,momentum:.2})),rows:Array.from({length:500},(_,i)=>[String(1000+i),'公司'+i,100,90,5900,.15,950000000])};
 const endpoint='https://ai-stock-intraday-d5.example.workers.dev/batch';
 const t=(code,price)=>({code,price,open:100,high:price,low:100,previous:100,volume:1000000,at:clock-1000,observedAt:clock-1000,kind:'trade',source:'TWSE MIS'});
 const fetcher=async url=>{
  let j;
  if(url.includes('latest.json'))j={version:'4.0',strategyId:'D5_NATIVE',complete:true,paperOnly:true,date:officialDate,source:{actionsThrough:officialDate},ranks:b.officialTop10.map((code,i)=>({id:'上市:'+code,name:'公司'+i,price:officialDate===day?112:100,momentum:.2})),watch20:b.officialTop20.map(r=>({...r,id:'上市:'+r.code,price:officialDate===day?112:100}))};
  else if(url.includes('intraday-baseline.json'))j=b;
  else if(url.includes('status.json'))j={ok:true,date:officialDate,requested:officialDate};
  else if(url.includes('intraday-endpoint.json'))j={schema:1,url:endpoint};
  else{assert.match(url,/\/top20\?date=/);if(M.postClose(clock)){const at=Date.parse(day+'T13:30:00+08:00');if(round===4){j={schema:1,build:'d5-rank-2',date:day,baseDate:b.date,scope:'top20',codes:b.officialTop20.map(r=>r.code),expected:20,session:false,postClose:true,checkedAt:clock,ticks:[{code:'1000',price:112,previous:100,open:100,high:112,low:100,volume:1000000,kind:'official-close',source:'TWSE 官方收盤',tradeDate:day},{code:'1019',price:117,previous:100,open:100,high:117,low:100,volume:1000000,kind:'official-close',source:'TWSE 官方收盤',tradeDate:day}]};return new Response(JSON.stringify(j));}j={schema:1,build:'d5-rank-2',date:day,baseDate:b.date,scope:'top20',codes:b.officialTop20.map(r=>r.code),expected:20,session:false,postClose:true,checkedAt:clock,ticks:[{...t('1000',111),at,observedAt:at},{...t('1001',124),at,observedAt:at},{...t('1004',103),at:at-86400000,observedAt:at-86400000}]};return new Response(JSON.stringify(j));}j={schema:1,build:'d5-rank-2',date:day,baseDate:b.date,scope:'top20',codes:b.officialTop20.map(r=>r.code),expected:20,session:true,checkedAt:clock,sourceOk:round!==2,ticks:round===2?[]:[t('1000',round===0?105:110),t('1001',round===0?110:105),t('1019',115),t('1499',115)]};}
  return new Response(JSON.stringify(j));
 };
 const ctx=vm.createContext({window,document,Date:Clock,fetch:fetcher,AbortSignal,setInterval(fn,ms){assert.equal(ms,60000);interval=fn;}});
 vm.runInContext(fs.readFileSync('intraday-d5/ui.js','utf8'),ctx);
 for(let i=0;i<100&&!$('intradayD5Status').textContent.includes('最後檢查');i++)await new Promise(r=>setImmediate(r));
 assert.equal($('rankLiveTab').attrs['aria-pressed'],'true');assert.equal($('officialD5Rank').hidden,true);
 assert.match($('intradayD5Status').textContent,/3\/20/);
 const rows=()=>$('intradayD5Table').children[1]?.children??[];
 assert.equal(rows().length,20);assert.deepEqual($('intradayD5Table').children[0].children[0].children.map(c=>c.textContent),['股票','盤中價／漲跌','買賣建議','動能暫估']);assert.deepEqual($('watch20Official').children[0].children[0].children.map(c=>c.textContent),['股票','股價／收盤','買賣建議','動能']);assert.equal($('watch20Official').children[1].children[9].children[2].textContent,'觀察');assert.match(rows()[0].children[0].textContent,/1000/);assert.equal(rows()[0].children[2].textContent,'續抱');assert.equal(rows()[0].children[1].textContent,'105.00');assert.equal(rows()[9].children[1].textContent,'—');assert.equal(rows()[19].children[1].textContent,'115.00');assert.equal(rows()[19].children[2].textContent,'觀察');assert.equal($('watch20Official').children[1].children.length,10);
 assert.equal(topPrice.textContent,'105.00');assert.match(topPrice.children[0].textContent,/盤中成交/);assert.match(topPrice.children[1].textContent,/2026-12-30 策略收盤 100.00/);assert.equal(mismatched.textContent,'100.00');assert.match(mismatched.children[0].textContent,/2026-12-29 正式收盤/);assert.equal($('watch20Official').children[1].children[9].children[1].textContent,'115.00');assert.match($('formalD5QuoteStatus').textContent,/3\/20/);
 $('rankOfficialTab').events.click();assert.equal($('officialD5Rank').hidden,false);assert.equal($('ranks').textContent,'正式榜單不改動');
 $('rankLiveTab').events.click();
 // Wait for any immediate click-triggered request before the next scheduled query.
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 round=1;clock+=60000;await interval();assert.equal(rows().length,20);assert.match(rows()[0].children[0].textContent,/1000/);assert.equal(rows()[0].children[1].textContent,'110.00');assert.equal(topPrice.textContent,'110.00');
 round=2;clock+=60000;await interval();assert.equal($('intradayD5Table').hidden,false);assert.equal(rows().length,20);assert.match($('intradayD5Status').textContent,/0\/20/);assert.equal(rows()[0].children[1].textContent,'110.00');assert.match(rows()[0].children[1].children[0].textContent,/未更新/);assert.equal(rows()[0].children[3].textContent,'—');round=3;clock+=60000;await interval();assert.match($('intradayD5Status').textContent,/3\/20/);assert.equal(rows().length,20);
 clock=Date.parse(day+'T14:00:00+08:00');await interval();assert.equal($('rankLiveTab').attrs['aria-pressed'],'true');assert.equal($('intradayD5Rank').hidden,false);
 assert.equal(rows()[0].children[1].textContent,'111.00');assert.match(rows()[0].children[1].children[0].textContent,/最後有效成交.*13:30:00/);assert.equal(rows()[1].children[1].textContent,'105.00');assert.equal(rows()[4].children[1].textContent,'100.00');assert.match(rows()[4].children[1].children[0].textContent,/未取得今日成交.*上次正式收盤/);
 assert.match($('intradayD5Status').textContent,/非正式收盤價/);assert.equal(topPrice.textContent,'111.00');assert.match(topPrice.children[0].textContent,/今日最後有效 13:30:00/);assert.match(topPrice.children[1].textContent,/2026-12-30 策略收盤 100.00/);assert.match($('formalD5QuoteStatus').textContent,/非正式收盤價/);assert(saved.size>0);
 // Reload on a fresh page after close. Even if the upstream is unavailable,
 // previously verified public quotes survive, without calling them live.
 const freshNodes=new Map(),fresh$=id=>{if(!freshNodes.has(id))freshNodes.set(id,new Node());return freshNodes.get(id);};
 const ctx2=vm.createContext({window:{...window},document:{...document,getElementById:fresh$},Date:Clock,fetch:async url=>url.includes('/top20?')?new Response('',{status:503}):fetcher(url),AbortSignal,setInterval(){}});
 vm.runInContext(fs.readFileSync('intraday-d5/ui.js','utf8'),ctx2);
 for(let i=0;i<100&&!fresh$('intradayD5Status').textContent.includes('暫未完整');i++)await new Promise(r=>setImmediate(r));
 assert.equal(fresh$('intradayD5Table').children[1].children[0].children[1].textContent,'111.00');
 assert.match(fresh$('intradayD5Status').textContent,/保留今日已核對成交/);
 // The daily exchange report replaces provisional prices even without a trade timestamp.
 round=4;clock+=60000;await interval();assert.equal(topPrice.textContent,'112.00');assert.match(topPrice.children[0].textContent,/2026-12-31 證交所收盤/);assert.equal($('watch20Official').children[1].children[9].children[1].textContent,'117.00');assert.match($('formalD5QuoteStatus').textContent,/證交所收盤 2 檔/);assert.match(rows()[0].children[1].children[0].textContent,/證交所收盤/);
 // A newly verified official snapshot supersedes the display and previous-day cache.
 officialDate=day;await interval();assert.equal($('rankOfficialTab').attrs['aria-pressed'],'true');assert.equal($('intradayD5Rank').hidden,true);assert.equal($('watch20Official').children[1].children.length,10);assert.equal(topPrice.textContent,'100.00');topPrice.dataset.quoteDate=day;topPrice.dataset.quotePrice='112';window.D5RefreshFormalPrices();assert.equal(topPrice.textContent,'112.00');assert.match(topPrice.children[0].textContent,/2026-12-31 正式收盤/);assert.equal($('watch20Official').children[1].children[9].children[1].textContent,'112.00');
 $('rankLiveTab').events.click();assert.equal(rows()[0].children[1].textContent,'112.00');assert.match(rows()[0].children[1].children[0].textContent,/正式收盤/);
 assert.equal($('ranks').textContent,'正式榜單不改動');
});

test('Top10 endpoint only requests the latest official codes in a single MIS batch and rejects arbitrary symbols',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture(),b=B.build({...f,terms:{}}),origin='https://kasnm73791-arch.github.io',url='https://example.workers.dev/top10?date='+b.date;
 let mis=0,yahoo=0;const fetcher=async u=>{if(u.includes('github.io'))return new Response(JSON.stringify(b));if(u.includes('finance.yahoo.com')){yahoo++;return new Response('',{status:503});}mis++;assert.deepEqual([...u.matchAll(/tse_(\d{4})\.tw/g)].map(m=>m[1]),b.officialTop10);return new Response(JSON.stringify({rtcode:'0000',msgArray:[]}));};
 const headers={Origin:origin},r=await handle(new Request(url,{headers}),fetcher,now,null),j=await r.json();
 assert.equal(r.status,200);assert.equal(mis,1);assert.equal(j.expected,10);assert.deepEqual(j.codes,b.officialTop10);assert.equal(j.scope,'top10');assert.equal(yahoo,10);
 assert.equal((await handle(new Request(url+'&symbol=2330',{headers}),fetcher,now,null)).status,400);
 assert.equal((await handle(new Request(url),fetcher,now,null)).status,404);
 assert.equal((await (await handle(new Request('https://example.workers.dev/health'),fetcher,now,null)).json()).top10,true);
});

test('Top20 endpoint sends only the verified twenty and rejects mismatched top ten prefix',async()=>{
 const {handle}=await import('./worker.mjs'),f=fixture(),b=B.build({...f,terms:{}}),origin='https://kasnm73791-arch.github.io',url='https://example.workers.dev/top20?date='+b.date;
 let mis=0,yahoo=0;const fetcher=async u=>{if(u.includes('github.io'))return new Response(JSON.stringify(b));if(u.includes('finance.yahoo.com')){yahoo++;return new Response('',{status:503});}mis++;assert.deepEqual([...u.matchAll(/tse_(\d{4})\.tw/g)].map(m=>m[1]),b.officialTop20.map(r=>r.code));return new Response(JSON.stringify({rtcode:'0000',msgArray:[]}));};
 const headers={Origin:origin},r=await handle(new Request(url,{headers}),fetcher,now,null),j=await r.json();
 assert.equal(r.status,200);assert.equal(mis,1);assert.equal(j.expected,20);assert.deepEqual(j.codes,b.officialTop20.map(r=>r.code));assert.equal(j.scope,'top20');assert.equal(yahoo,20);
 assert.equal((await handle(new Request(url+'&symbol=2330',{headers}),fetcher,now,null)).status,400);
 assert.equal((await (await handle(new Request('https://example.workers.dev/health'),fetcher,now,null)).json()).top20,true);
 b.officialTop20[0].code=b.officialTop20[19].code;assert(!M.validWatch20(b));assert.equal((await handle(new Request(url,{headers}),fetcher,now,null)).status,503);
});

test('post-close Top20 endpoint uses only same-day actual trades, never a previous-day close',async()=>{
 const {handle,parseYahoo}=await import('./worker.mjs'),f=fixture(),b=B.build({...f,terms:{}}),origin='https://kasnm73791-arch.github.io',url='https://example.workers.dev/top20?date='+b.date,after=Date.parse(day+'T14:00:00+08:00'),at=Date.parse(day+'T13:30:00+08:00'),codes=b.officialTop20.map(r=>r.code);
 const ref=b.officialTop20[0].price,p=Number((ref+0.1).toFixed(4)),row=(code,date=day.replaceAll('-',''),timestamp=at)=>({c:code,ex:'tse',ch:code+'.tw',d:date,t:'13:30:00',tlong:String(timestamp),z:String(p),o:String(ref),h:String(p),l:String(ref),y:String(ref),v:'200',ip:'0',ts:'0'});
 const fetcher=async u=>{if(u.includes('github.io'))return new Response(JSON.stringify(b));if(u.includes('finance.yahoo.com'))return new Response('',{status:503});return new Response(JSON.stringify({rtcode:'0000',queryTime:{sysDate:'20261231'},msgArray:[row(codes[0]),row(codes[1],'20261230',at-86400000),{...row(codes[2]),z:'-'}]}));};
 const j=await (await handle(new Request(url,{headers:{Origin:origin}}),fetcher,after,null)).json();assert.equal(j.session,false);assert.equal(j.postClose,true);assert.deepEqual(j.codes,codes);assert.equal(j.ticks.length,1);assert.equal(j.ticks[0].code,codes[0]);assert.equal(j.ticks[0].at,at);assert.equal(j.ticks[0].observedAt,at);assert.equal(j.ticks[0].price,p);
 const yahoo={chart:{error:null,result:[{meta:{symbol:codes[0]+'.TW',currency:'TWD',exchangeTimezoneName:'Asia/Taipei',instrumentType:'EQUITY',regularMarketTime:at/1000,regularMarketPrice:101,chartPreviousClose:99}}]}};
 assert.equal(parseYahoo(yahoo,codes[0],after,true).price,101);yahoo.chart.result[0].meta.regularMarketTime-=86400;assert.equal(parseYahoo(yahoo,codes[0],after,true),null);
 assert.equal(M.displayTick(j.ticks[0],{code:codes[0],price:ref},after),true);assert.equal(M.displayTick(j.ticks[0],{code:codes[0],price:99},after+86400000),false);assert.equal(M.displayTick(j.ticks[0],{code:codes[0],price:ref-1},after),false);
});

test('official same-day exchange close backs up expired MIS/Yahoo, rejects stale and comparison mismatches',async()=>{
 const {handle,parseDailyClose}=await import('./worker.mjs'),f=fixture(),b=B.build({...f,terms:{}}),origin='https://kasnm73791-arch.github.io',url='https://example.workers.dev/top20?date='+b.date,after=Date.parse(day+'T15:30:00+08:00');
 const refs=new Map(b.officialTop20.map(r=>[r.code,r.price])),fields=['證券代號','成交股數','開盤價','最高價','最低價','收盤價','漲跌(+/-)','漲跌價差'],rows=b.officialTop20.map(r=>[r.code,'1,000',r.price,r.price+1,r.price,r.price+1,'<p style="color:red">+</p>','1']);
 const report={stat:'OK',date:'20261231',tables:[{title:'115年12月31日每日收盤行情',fields,data:rows}]};
 const ticks=parseDailyClose(report,refs,day);assert.equal(ticks.length,20);assert.equal(ticks[0].source,'TWSE 官方收盤');assert.equal(ticks[0].tradeDate,day);assert.equal(ticks[0].at,undefined);assert(M.displayTick(ticks[0],{code:ticks[0].code,price:ticks[0].previous},after));
 assert.equal(parseDailyClose({...report,date:'20261230'},refs,day).length,0);assert(!M.displayTick(ticks[0],{code:ticks[0].code,price:ticks[0].previous},after+86400000));assert.equal(parseDailyClose({...report,tables:[{fields,data:[rows[0].map((v,i)=>i===7?'2':v)]}]},refs,day).length,0);
 const fetcher=async u=>{if(u.includes('github.io'))return new Response(JSON.stringify(b));if(u.includes('/MI_INDEX?'))return new Response(JSON.stringify(report));throw Error('full official report should avoid other providers');};
 const j=await (await handle(new Request(url,{headers:{Origin:origin}}),fetcher,after,null)).json();assert.equal(j.officialCloseCount,20);assert.equal(j.ticks.length,20);assert.equal(j.postClose,true);assert.equal(j.session,false);
});

test('TWSE 2027 scheduled holidays disable browser and Worker sessions',async()=>{
 const {session,handle}=await import('./worker.mjs');
 for(const d of ['2027-01-01','2027-02-02','2027-02-08','2027-03-01','2027-04-06','2027-12-31']){
  const at=Date.parse(d+'T10:00:00+08:00');assert.equal(M.tradingDay(at),false);assert.equal(M.session(at),false);assert.equal(session(at),false);assert.equal(M.postClose(at+5*3600000),false);
 }
 const at=Date.parse('2027-01-04T10:00:00+08:00');assert(M.session(at));assert(session(at));
 const run=async at=>{const r=await handle(new Request('https://example.workers.dev/top20?date=2026-12-31',{headers:{Origin:'https://kasnm73791-arch.github.io'}}),()=>{throw Error('must not query upstream on a holiday')},at,null);assert.equal(r.status,200);const b=await r.json();assert.equal(b.session,false);assert.deepEqual(b.ticks,[]);};
 await run(Date.parse('2027-01-01T10:00:00+08:00'));await run(Date.parse('2027-01-01T15:00:00+08:00'));
});
