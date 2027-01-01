(function(){
 'use strict';
 const M=window.D5LiveModel,$=id=>document.getElementById(id);
 if(!M||!$('intradayD5Rank'))return;
 let base=null,official=null,watch=[],endpoint=null,activeDay='',ticks=new Map(),confirmed=new Set(),busy=false,rankChoice=null,wasSession=null;
 const CACHE_KEY='d5-top20-last-observed-v1';
 const quoteRef=r=>({code:r.id.slice(3),price:r.price});
 function preferred(t,old,closed=false){
  if(!old)return true;
  if(M.officialCloseTick(t))return true;
  if(M.officialCloseTick(old))return false;
  return closed?t.at>old.at||t.at===old.at&&M.observed(t)>=M.observed(old):M.observed(t)>=M.observed(old);
 }
 function restore(now){
  try{const x=JSON.parse(window.localStorage?.getItem(CACHE_KEY)||'null');
   if(x?.day!==M.day(now)||x.baseDate!==official?.date||!Array.isArray(x.ticks))return;
   const refs=new Map(watch.map(r=>[r.id.slice(3),quoteRef(r)]));
   for(const t of x.ticks)if(refs.has(t?.code)&&M.displayTick(t,refs.get(t.code),now)){
    const old=ticks.get(t.code);if(preferred(t,old,M.postClose(now)))ticks.set(t.code,t);
   }
  }catch{/* storage is optional on private browsers */}
 }
 function persist(now){
  try{window.localStorage?.setItem(CACHE_KEY,JSON.stringify({day:M.day(now),baseDate:official.date,ticks:[...ticks.values()]}));}catch{}
 }
 const fmtTime=ms=>new Date(ms+8*3600000).toISOString().slice(11,19);
 const percent=n=>Number.isFinite(n)?(100*n).toFixed(2)+'%':'—';
 const status=s=>{$('intradayD5Status').textContent=s;const formal=$('formalD5QuoteStatus');if(formal)formal.textContent=s;};
 const adviceClass=s=>s==='買進候選'?'advice-buy':s==='賣出'?'advice-sell':s==='續抱'?'advice-hold':'advice-wait';
 function switchRank(now=Date.now()){
  const open=M.session(now),closed=M.postClose(now),todayOfficial=official?.date===M.day(now);
  const phase=todayOfficial?'official':open?'open':closed?'close':'off';
  if(wasSession!==null&&wasSession!==phase)rankChoice=null;wasSession=phase;
  const live=(rankChoice??(open||closed&&!todayOfficial?'live':'official'))==='live';
  $('rankLiveTab').textContent=closed?'今日行情':'盤中即時';
  $('intradayD5Rank').hidden=!live;$('officialD5Rank').hidden=live&&!!official;
  $('rankLiveTab').setAttribute('aria-pressed',String(live));$('rankOfficialTab').setAttribute('aria-pressed',String(!live));
 }
 $('rankLiveTab').addEventListener('click',()=>{rankChoice='live';switchRank();refresh();});
 $('rankOfficialTab').addEventListener('click',()=>{rankChoice='official';switchRank();paintFormalPrices();refresh();});
 function cell(tag,v){const e=document.createElement(tag);e.textContent=v;return e;}
 function adviceFor(code){
  const label=typeof window.liveRankAdvice==='function'?window.liveRankAdvice(code,official?.date):'待確認';
  return watch.find(r=>r.id.slice(3)===code)?.rank>10&&(label==='等待'||label==='買進候選')?'觀察':label;
 }
 window.D5RefreshLiveAdvice=()=>{for(const c of [...$('intradayD5Table').querySelectorAll('td[data-code]'),...$('watch20Official').querySelectorAll('td[data-code]')]){c.textContent=adviceFor(c.dataset.code);c.className=adviceClass(c.textContent);}};
 // An independent quote layer for both formal tables. A quote must match
 // the row's own formal reference date and price, not just its stock code.
 function paintFormalPrices(now=Date.now()){
  for(const c of [...$('ranks').querySelectorAll('td[data-quote-code]'),...$('watch20Official').querySelectorAll('td[data-quote-code]')]){
   const {quoteCode:code,quoteDate:date,quotePrice:raw}=c.dataset,rp=Number(raw);
   if(!M.date(date)||!M.positive(rp)||!/^\d{4}$/.test(code))continue;
   const today=M.day(now),closed=M.postClose(now),t=ticks.get(code),r=watch.find(q=>q.id.slice(3)===code);
   const same=official?.date===date&&r&&Math.abs(r.price-rp)<=1e-5;
   const live=date<today&&same&&M.displayTick(t,{code,price:rp},now);
   const recent=live&&M.session(now)&&confirmed.has(code)&&now-M.observed(t)<=M.MAX_AGE;
   c.replaceChildren();c.textContent=live?t.price.toFixed(2):rp.toFixed(2);
   if(live){
    const source=t.source==='Yahoo 延遲行情'?'Yahoo ': '';
    annotate(c,(M.officialCloseTick(t)?t.tradeDate+' 證交所收盤':source+(closed?'今日最後有效':recent?'盤中成交':'今日最後有效')+' '+fmtTime(t.at))+'｜'+percent(t.price/rp-1));
    annotate(c,date+' 策略收盤 '+rp.toFixed(2));
   }else{
    annotate(c,date+' 正式收盤');
    if(date<today&&(M.session(now)||closed))annotate(c,'今日價格待核對');
   }
  }
 }
 window.D5RefreshFormalPrices=()=>paintFormalPrices();
 function paintOfficialWatch(){
  const table=$('watch20Official'),note=$('watch20Note');table.replaceChildren();
  const extra=watch.filter(r=>r.rank>10);table.hidden=!official||!extra.length;
  note.textContent=official&&extra.length?official.date+'｜'+extra.length+' 檔｜未持股僅觀察；12/31盤後起持股前20名可續抱，風控與正式換股日優先。':'延伸排行尚未驗證，保留上方正式前十名。';
  if(table.hidden)return;
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['股票','股價／收盤','買賣建議','動能'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody');
  for(const r of extra){const code=r.id.slice(3),advice=cell('td',adviceFor(code)),row=document.createElement('tr');advice.dataset.code=code;advice.className=adviceClass(advice.textContent);
   const price=cell('td',r.price.toFixed(2));Object.assign(price.dataset,{quoteCode:code,quoteDate:official.date,quotePrice:String(r.price)});annotate(price,official.date+' 正式收盤');
   row.append(cell('td',r.rank+'．'+code+' '+r.name),price,advice,cell('td',percent(r.momentum)));body.append(row);}
  table.append(body);paintFormalPrices();
 }
 function annotate(el,txt){const e=cell('span',txt);e.className='quote-time';el.append(e);}
 function paint(now=Date.now()){
  const table=$('intradayD5Table');table.replaceChildren();
  const empty=$('intradayD5Empty');empty.hidden=!!official;table.hidden=!official;
  switchRank(now);paintFormalPrices(now);if(!official)return {recent:0,total:0,delayed:0,momentum:0};
  const closed=M.postClose(now),off=!M.tradingDay(now),todayOfficial=official.date===M.day(now);
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['股票',todayOfficial||off?'正式收盤':closed?'今日最後有效價／漲跌':'盤中價／漲跌','買賣建議',todayOfficial||off?'正式動能':'動能暫估'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody'),features=new Map((base?.rows??[]).map(f=>[f[0],f]));let recent=0,delayed=0,momentum=0;
  for(const r of watch){
   const code=r.id.slice(3),f=features.get(code),t=ticks.get(code),fresh=!closed&&t&&confirmed.has(code)&&now-M.observed(t)<=M.MAX_AGE;
   // After close, derive only a timestamped provisional momentum from a
   // valid full observation; never infer volume from Yahoo price-only data.
   const validMomentum=t&&f&&(fresh&&M.validTick(t,f,now)||closed&&M.displayTick(t,quoteRef(r),now)&&M.validTick(t,f,M.observed(t),true));
   const row=document.createElement('tr'),price=cell('td',todayOfficial||off?r.price.toFixed(2):t?t.price.toFixed(2):closed?r.price.toFixed(2):'—'),mom=cell('td',todayOfficial||off?percent(r.momentum):validMomentum?percent(Math.expm1(f[5]+Math.log(t.price/t.open))):'—'),advice=cell('td',adviceFor(code));
   if(todayOfficial||off){annotate(price,official.date+' 正式收盤');annotate(mom,'正式盤後');}
   else{
    if(t){const source=M.officialCloseTick(t)?t.tradeDate+' 證交所收盤':closed?(t.source==='Yahoo 延遲行情'?'Yahoo 最後有效（非正式收盤）':'最後有效成交（非正式收盤）'):t.source==='Yahoo 延遲行情'?(fresh?'Yahoo 可能延遲':'Yahoo 最近有效（未更新）'):fresh?'成交':'最近有效（未更新）';annotate(price,percent(t.price/r.price-1)+'｜'+source+(M.officialCloseTick(t)?'':(' '+fmtTime(t.at))));
     if(fresh){recent++;if(t.source==='Yahoo 延遲行情')delayed++;}}
    else annotate(price,closed?'未取得今日成交；'+official.date+' 上次正式收盤':'待報價');
    if(t||!closed)annotate(price,'昨收 '+r.price.toFixed(2));
    if(validMomentum){momentum++;if(closed)annotate(mom,'最後有效暫估 '+fmtTime(t.at));}else annotate(mom,'上次正式動能 '+percent(r.momentum));
   }
   advice.className=adviceClass(advice.textContent);advice.dataset.code=code;
   const stock=cell('td',r.rank+'．'+code+' '+r.name);if(r.rank>10)annotate(stock,'續抱緩衝');row.append(stock,price,advice,mom);body.append(row);
  }
  table.append(body);return {recent,total:watch.length,delayed,momentum};
 }
 const officialWatch=v=>Array.isArray(v.watch20)?v.watch20:v.ranks;
 function validOfficialWatch(v){
  if(!Array.isArray(v.watch20))return v.date<'2026-12-31';
  const w=v.watch20;
  return w.length<=20&&w.length>=v.ranks.length&&new Set(w.map(r=>r.id)).size===w.length&&w.every((r,i)=>r.rank===i+1&&/^上市:\d{4}$/.test(r.id)&&typeof r.name==='string'&&M.positive(r.price)&&Number.isFinite(r.momentum))&&v.ranks.every((r,i)=>['id','name','price','momentum'].every(k=>r[k]===w[i]?.[k]));
 }
 const get=async(url,ms=10000)=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 function validOfficial(v,st,today){return v?.version==='4.0'&&v.strategyId==='D5_NATIVE'&&v.complete===true&&v.paperOnly===true&&v.source?.actionsThrough===v.date&&M.date(v.date)&&v.date<=today&&Date.parse(today)-Date.parse(v.date)<=7*86400000&&st?.ok===true&&st.date===v.date&&st.requested===v.date&&Array.isArray(v.ranks)&&v.ranks.length<=10&&v.ranks.every(r=>/^上市:\d{4}$/.test(r.id)&&typeof r.name==='string'&&M.positive(r.price)&&Number.isFinite(r.momentum))&&new Set(v.ranks.map(r=>r.id)).size===v.ranks.length&&validOfficialWatch(v);}
 async function refresh(){
  switchRank();if(busy||document.hidden)return;busy=true;
  try{
   const now=Date.now(),today=M.day(now);
   if(activeDay!==today){activeDay=today;ticks.clear();confirmed.clear();official=null;base=null;watch=[];paintOfficialWatch();paint(now);}
   const open=M.session(now),closed=M.postClose(now),st=await get('./data/v40-d5/status.json?t='+now);
   if(!official||official.date!==st.date||st.ok!==true||st.requested!==official.date){
    const v=await get('./data/v40-d5/latest.json?t='+now);
    if(!validOfficial(v,st,today))throw Error('正式盤後基準待核對');
    if(v.date!==official?.date){ticks.clear();confirmed.clear();base=null;}
    official=v;watch=officialWatch(v).map((r,i)=>({...r,rank:i+1}));restore(now);paintOfficialWatch();paint(now);
   }
   if(official.date===today){ticks.clear();confirmed.clear();paintOfficialWatch();paint(now);status(today+' 今日正式收盤及前20名已核對。');return;}
   if(!base){
    const b=await get('./data/v40-d5/intraday-baseline.json?t='+now);
    if(!M.validWatch20(b)||b.date!==official.date||!official.ranks.every((r,i)=>r.id==='上市:'+b.officialTop20[i]?.code&&Math.abs(r.price-b.officialTop20[i].price)<1e-5&&Math.abs(r.momentum-b.officialTop20[i].momentum)<1e-8))throw Error('正式前20名與盤中基準不一致');
    if(Array.isArray(official.watch20)&&(b.officialTop20.length!==official.watch20.length||!official.watch20.every((r,i)=>r.id==='上市:'+b.officialTop20[i]?.code&&Math.abs(r.price-b.officialTop20[i].price)<1e-5&&Math.abs(r.momentum-b.officialTop20[i].momentum)<1e-8)))throw Error('前20名與正式快照不一致');
    base=b;watch=b.officialTop20.map(r=>({...r,id:'上市:'+r.code}));restore(now);paintOfficialWatch();paint(now);
   }
   if(!open&&!closed){confirmed.clear();paint(now);status((M.tradingDay(now)?'非盤中時段':'市場休市')+'｜'+official.date+' 正式盤後前20名已保留。');return;}
   if(official.date>=today)throw Error('盤中必須以前一有效收盤為基準');
   if(!endpoint){
    const c=await get('./data/v40-d5/intraday-endpoint.json?t='+now);
    if(c?.schema!==1||!/^https:\/\/ai-stock-intraday-d5\.[a-z0-9-]+\.workers\.dev\/batch$/.test(c.url))throw Error('盤中報價端點尚未部署');endpoint=c.url.replace(/\/batch$/,'/top20');
   }
   status((closed?'收盤後核對今日最後有效成交':'查詢中')+'｜'+official.date+' 正式前20名（'+watch.length+' 檔）');
   const j=await get(endpoint+'?date='+official.date,45000),received=Date.now(),codes=watch.map(r=>r.id.slice(3));
   if(j?.schema!==1||j.build!=='d5-rank-2'||j.scope!=='top20'||j.date!==today||j.baseDate!==official.date||(closed?(j.session!==false||j.postClose!==true):j.session!==true)||j.expected!==codes.length||JSON.stringify(j.codes)!==JSON.stringify(codes)||!Number.isFinite(j.checkedAt)||Math.abs(received-j.checkedAt)>(closed?300000:120000)||!Array.isArray(j.ticks))throw Error('盤中報價未通過核對');
   const refs=new Map(watch.map(r=>[r.id.slice(3),quoteRef(r)]));confirmed.clear();
   for(const t of [...(j.delayedTicks??[]),...j.ticks]){
    if(!refs.has(t?.code)||!M.displayTick(t,refs.get(t.code),received)||!closed&&(!M.session(t.at)||!M.session(M.observed(t))))continue;
    const old=ticks.get(t.code);if(preferred(t,old,closed))ticks.set(t.code,t);
    if(!closed&&j.ticks.includes(t)&&received-M.observed(t)<=M.MAX_AGE&&ticks.get(t.code)===t)confirmed.add(t.code);
   }
   persist(received);const x=paint(received);
   if(closed){const closes=[...ticks.values()].filter(M.officialCloseTick).length;status('已收盤｜'+today+' 已取得 '+ticks.size+'/'+watch.length+' 檔'+(closes?'（證交所收盤 '+closes+' 檔）':'；非正式收盤價')+'｜策略排名與訊號等待今日正式盤後更新'+(ticks.size<watch.length?'｜缺報顯示 '+official.date+' 上次正式收盤':'')+'。');return;}
   status(official.date+' 正式前20名｜最後檢查 '+fmtTime(received)+'｜最近5分鐘有效 '+x.recent+'/'+x.total+'（Yahoo可能延遲 '+x.delayed+'）｜動能可計算 '+x.momentum+'/'+x.total+(x.recent<x.total?'｜缺報保留名單與最近有效價':'')+(j.retryAfter>received?'｜交易所來源限流':'')+(j.backup?.blocked?'｜備援來源暫停':''));
  }catch(e){confirmed.clear();if(!base)paintOfficialWatch();paint();status((M.postClose(Date.now())?'收盤後報價暫未完整：':'盤中報價暫未同步：')+e.message+'｜保留今日已核對成交及正式名單，不以昨收冒充今日價格。');}
  finally{busy=false;}
 }
 $('refresh').addEventListener('click',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 switchRank();refresh();setInterval(refresh,60000);
})();
