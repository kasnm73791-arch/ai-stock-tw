(function(){
 'use strict';
 const M=window.D5LiveModel,$=id=>document.getElementById(id);
 if(!M||!$('intradayD5Rank'))return;
 let base=null,official=null,endpoint=null,activeDay='',ticks=new Map(),confirmed=new Set(),busy=false,rankChoice=null,wasSession=null;
 const fmtTime=ms=>new Date(ms+8*3600000).toISOString().slice(11,19);
 const percent=n=>Number.isFinite(n)?(100*n).toFixed(2)+'%':'—';
 const status=s=>{$('intradayD5Status').textContent=s;};
 const adviceClass=s=>s==='買進候選'?'advice-buy':s==='賣出'?'advice-sell':s==='續抱'?'advice-hold':'advice-wait';
 function switchRank(now=Date.now()){
  const open=M.session(now);if(wasSession!==null&&wasSession!==open)rankChoice=null;wasSession=open;
  const live=(rankChoice??(open?'live':'official'))==='live';
  $('intradayD5Rank').hidden=!live;$('officialD5Rank').hidden=live&&!!official;
  $('rankLiveTab').setAttribute('aria-pressed',String(live));$('rankOfficialTab').setAttribute('aria-pressed',String(!live));
 }
 $('rankLiveTab').addEventListener('click',()=>{rankChoice='live';switchRank();refresh();});
 $('rankOfficialTab').addEventListener('click',()=>{rankChoice='official';switchRank();});
 function cell(tag,v){const e=document.createElement(tag);e.textContent=v;return e;}
 function adviceFor(code){return typeof window.liveRankAdvice==='function'?window.liveRankAdvice(code,official?.date):'待確認';}
 window.D5RefreshLiveAdvice=()=>{for(const c of $('intradayD5Table').querySelectorAll('td[data-code]')){c.textContent=adviceFor(c.dataset.code);c.className=adviceClass(c.textContent);}};
 function annotate(el,txt){const e=cell('span',txt);e.className='quote-time';el.append(e);}
 function paint(now=Date.now()){
  const table=$('intradayD5Table');table.replaceChildren();
  const empty=$('intradayD5Empty');empty.hidden=!!official;table.hidden=!official;
  switchRank(now);if(!official)return {recent:0,total:0,delayed:0,momentum:0};
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['股票','盤中價／漲跌','動能暫估','買賣建議'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody'),features=new Map((base?.rows??[]).map(f=>[f[0],f]));let recent=0,delayed=0,momentum=0;
  for(const [i,r] of official.ranks.entries()){
   const code=r.id.slice(3),f=features.get(code),t=ticks.get(code),fresh=t&&confirmed.has(code)&&now-M.observed(t)<=M.MAX_AGE,validMomentum=fresh&&f&&M.validTick(t,f,now),row=document.createElement('tr');
   const price=cell('td',t?t.price.toFixed(2):'—'),mom=cell('td',validMomentum?percent(Math.expm1(f[5]+Math.log(t.price/t.open))):'—'),advice=cell('td',adviceFor(code));
   if(t){const source=t.source==='Yahoo 延遲行情'?(fresh?'Yahoo 可能延遲':'Yahoo 最近有效（未更新）'):fresh?'成交':'最近有效（未更新）';annotate(price,percent(t.price/r.price-1)+'｜'+source+' '+fmtTime(M.observed(t)));
    if(fresh){recent++;if(t.source==='Yahoo 延遲行情')delayed++;}}
   else annotate(price,'待報價');
   annotate(price,'昨收 '+r.price.toFixed(2));
   if(validMomentum)momentum++;else annotate(mom,'昨動能 '+percent(r.momentum));
   advice.className=adviceClass(advice.textContent);advice.dataset.code=code;
   row.append(cell('td',(i+1)+'．'+code+' '+r.name),price,mom,advice);body.append(row);
  }
  table.append(body);return {recent,total:official.ranks.length,delayed,momentum};
 }
 const get=async(url,ms=10000)=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 function validOfficial(v,st,today){return v?.version==='4.0'&&v.strategyId==='D5_NATIVE'&&v.complete===true&&v.paperOnly===true&&v.source?.actionsThrough===v.date&&M.date(v.date)&&v.date<today&&Date.parse(today)-Date.parse(v.date)<=7*86400000&&st?.ok===true&&st.date===v.date&&st.requested===v.date&&Array.isArray(v.ranks)&&v.ranks.length<=10&&v.ranks.every(r=>/^上市:\d{4}$/.test(r.id)&&typeof r.name==='string'&&M.positive(r.price)&&Number.isFinite(r.momentum))&&new Set(v.ranks.map(r=>r.id)).size===v.ranks.length;}
 async function refresh(){
  switchRank();if(busy||document.hidden)return;busy=true;
  try{
   const now=Date.now(),today=M.day(now);
   if(activeDay!==today){activeDay=today;ticks.clear();confirmed.clear();official=null;base=null;paint(now);}
   if(!M.session(now)){status('非盤中時段｜請查看正式盤後榜單。');return;}
   if(!official){
    const [v,st]=await Promise.all([get('./data/v40-d5/latest.json?t='+now),get('./data/v40-d5/status.json?t='+now)]);
    if(!validOfficial(v,st,today))throw Error('正式前十名基準待核對');
    official=v;paint(now);
   }
   if(!base){
    const b=await get('./data/v40-d5/intraday-baseline.json?t='+now);
    if(!M.validBaseline(b)||b.date!==official.date||JSON.stringify(b.officialTop10)!==JSON.stringify(official.ranks.map(r=>r.id.slice(3))))throw Error('正式名單與盤中基準不一致');
    base=b;
   }
   if(!endpoint){
    const c=await get('./data/v40-d5/intraday-endpoint.json?t='+now);
    if(c?.schema!==1||!/^https:\/\/ai-stock-intraday-d5\.[a-z0-9-]+\.workers\.dev\/batch$/.test(c.url))throw Error('盤中報價端點尚未部署');endpoint=c.url.replace(/\/batch$/,'/top10');
   }
   status('查詢中｜'+official.date+' 正式盤後名單（'+official.ranks.length+' 檔）');
   const j=await get(endpoint+'?date='+official.date,30000),received=Date.now(),codes=official.ranks.map(r=>r.id.slice(3));
   if(j?.schema!==1||j.build!=='d5-rank-2'||j.scope!=='top10'||j.date!==today||j.baseDate!==official.date||j.session!==true||j.expected!==codes.length||JSON.stringify(j.codes)!==JSON.stringify(codes)||!Number.isFinite(j.checkedAt)||Math.abs(received-j.checkedAt)>120000||!Array.isArray(j.ticks))throw Error('盤中報價未通過核對');
   const refs=new Map(official.ranks.map(r=>[r.id.slice(3),r.price]));confirmed.clear();
   for(const t of [...(j.delayedTicks??[]),...j.ticks]){
    if(!refs.has(t.code)||!M.positive(t.price)||!M.positive(t.previous)||Math.abs(t.previous-refs.get(t.code))>1e-5||Math.abs(t.price/refs.get(t.code)-1)>.2||!Number.isFinite(t.at)||!Number.isFinite(M.observed(t))||t.at>received+2000||M.observed(t)>received+2000||M.observed(t)<t.at-2000||M.day(t.at)!==today||M.day(M.observed(t))!==today||!M.session(t.at)||!M.session(M.observed(t)))continue;
    const old=ticks.get(t.code);if(!old||M.observed(t)>=M.observed(old))ticks.set(t.code,t);
    if(j.ticks.includes(t)&&received-M.observed(t)<=M.MAX_AGE&&ticks.get(t.code)===t)confirmed.add(t.code);
   }
   const x=paint(received);
   status(official.date+' 正式前十名｜最後檢查 '+fmtTime(received)+'｜最近5分鐘有效 '+x.recent+'/'+x.total+'（Yahoo可能延遲 '+x.delayed+'）｜動能可計算 '+x.momentum+'/'+x.total+(x.recent<x.total?'｜缺報保留名單與最近有效價':'')+(j.retryAfter>received?'｜交易所來源限流':'')+(j.backup?.blocked?'｜備援來源暫停':''));
  }catch(e){confirmed.clear();paint();status('盤中報價暫未同步：'+e.message+'｜保留正式名單，不以昨收冒充即時價格。');}
  finally{busy=false;}
 }
 $('refresh').addEventListener('click',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 switchRank();refresh();setInterval(refresh,60000);
})();
