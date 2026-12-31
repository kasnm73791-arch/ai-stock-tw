(function(){
 'use strict';
 const M=window.D5LiveModel,$=id=>document.getElementById(id);
 if(!M||!$('intradayD5Rank'))return;
 let base=null,official=null,watch=[],endpoint=null,activeDay='',ticks=new Map(),confirmed=new Set(),busy=false,rankChoice=null,wasSession=null;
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
 function adviceFor(code){
  const label=typeof window.liveRankAdvice==='function'?window.liveRankAdvice(code,official?.date):'待確認';
  return watch.find(r=>r.id.slice(3)===code)?.rank>10&&(label==='等待'||label==='買進候選')?'觀察':label;
 }
 window.D5RefreshLiveAdvice=()=>{for(const c of [...$('intradayD5Table').querySelectorAll('td[data-code]'),...$('watch20Official').querySelectorAll('td[data-code]')]){c.textContent=adviceFor(c.dataset.code);c.className=adviceClass(c.textContent);}};
 function paintOfficialWatch(){
  const table=$('watch20Official'),note=$('watch20Note');table.replaceChildren();
  const extra=watch.filter(r=>r.rank>10);table.hidden=!base||!extra.length;
  note.textContent=base?base.date+'｜'+extra.length+' 檔｜未持股僅觀察；12/31盤後起持股前20名可續抱，風控與正式換股日優先。':'延伸排行尚未驗證，保留上方正式前十名。';
  if(table.hidden)return;
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['股票','收盤','動能','買賣建議'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody');
  for(const r of extra){const code=r.id.slice(3),advice=cell('td',adviceFor(code)),row=document.createElement('tr');advice.dataset.code=code;advice.className=adviceClass(advice.textContent);
   row.append(cell('td',r.rank+'．'+code+' '+r.name),cell('td',r.price.toFixed(2)),cell('td',percent(r.momentum)),advice);body.append(row);}
  table.append(body);
 }
 function annotate(el,txt){const e=cell('span',txt);e.className='quote-time';el.append(e);}
 function paint(now=Date.now()){
  const table=$('intradayD5Table');table.replaceChildren();
  const empty=$('intradayD5Empty');empty.hidden=!!official;table.hidden=!official;
  switchRank(now);if(!official)return {recent:0,total:0,delayed:0,momentum:0};
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['股票','盤中價／漲跌','動能暫估','買賣建議'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody'),features=new Map((base?.rows??[]).map(f=>[f[0],f]));let recent=0,delayed=0,momentum=0;
  for(const r of watch){
   const code=r.id.slice(3),f=features.get(code),t=ticks.get(code),fresh=t&&confirmed.has(code)&&now-M.observed(t)<=M.MAX_AGE,validMomentum=fresh&&f&&M.validTick(t,f,now),row=document.createElement('tr');
   const price=cell('td',t?t.price.toFixed(2):'—'),mom=cell('td',validMomentum?percent(Math.expm1(f[5]+Math.log(t.price/t.open))):'—'),advice=cell('td',adviceFor(code));
   if(t){const source=t.source==='Yahoo 延遲行情'?(fresh?'Yahoo 可能延遲':'Yahoo 最近有效（未更新）'):fresh?'成交':'最近有效（未更新）';annotate(price,percent(t.price/r.price-1)+'｜'+source+' '+fmtTime(M.observed(t)));
    if(fresh){recent++;if(t.source==='Yahoo 延遲行情')delayed++;}}
   else annotate(price,'待報價');
   annotate(price,'昨收 '+r.price.toFixed(2));
   if(validMomentum)momentum++;else annotate(mom,'昨動能 '+percent(r.momentum));
   advice.className=adviceClass(advice.textContent);advice.dataset.code=code;
   const stock=cell('td',r.rank+'．'+code+' '+r.name);if(r.rank>10)annotate(stock,'續抱緩衝');row.append(stock,price,mom,advice);body.append(row);
  }
  table.append(body);return {recent,total:watch.length,delayed,momentum};
 }
 const get=async(url,ms=10000)=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 function validOfficial(v,st,today){return v?.version==='4.0'&&v.strategyId==='D5_NATIVE'&&v.complete===true&&v.paperOnly===true&&v.source?.actionsThrough===v.date&&M.date(v.date)&&v.date<=today&&Date.parse(today)-Date.parse(v.date)<=7*86400000&&st?.ok===true&&st.date===v.date&&st.requested===v.date&&Array.isArray(v.ranks)&&v.ranks.length<=10&&v.ranks.every(r=>/^上市:\d{4}$/.test(r.id)&&typeof r.name==='string'&&M.positive(r.price)&&Number.isFinite(r.momentum))&&new Set(v.ranks.map(r=>r.id)).size===v.ranks.length;}
 async function refresh(){
  switchRank();if(busy||document.hidden)return;busy=true;
  try{
   const now=Date.now(),today=M.day(now);
   if(activeDay!==today){activeDay=today;ticks.clear();confirmed.clear();official=null;base=null;watch=[];paintOfficialWatch();paint(now);}
   const open=M.session(now),st=await get('./data/v40-d5/status.json?t='+now);
   if(!official||official.date!==st.date||st.ok!==true||st.requested!==official.date){
    const v=await get('./data/v40-d5/latest.json?t='+now);
    if(!validOfficial(v,st,today))throw Error('正式盤後基準待核對');
    if(v.date!==official?.date){ticks.clear();confirmed.clear();base=null;}
    official=v;watch=base?base.officialTop20.map(r=>({...r,id:'上市:'+r.code})):v.ranks.map((r,i)=>({...r,rank:i+1}));paint(now);
   }
   if(!base){
    const b=await get('./data/v40-d5/intraday-baseline.json?t='+now);
    if(!M.validWatch20(b)||b.date!==official.date||!official.ranks.every((r,i)=>r.id==='上市:'+b.officialTop20[i]?.code&&Math.abs(r.price-b.officialTop20[i].price)<1e-5&&Math.abs(r.momentum-b.officialTop20[i].momentum)<1e-8))throw Error('正式前20名與盤中基準不一致');
    base=b;watch=b.officialTop20.map(r=>({...r,id:'上市:'+r.code}));paintOfficialWatch();paint(now);
   }
   if(!open){confirmed.clear();paint(now);status('非盤中時段｜'+official.date+' 正式盤後前20名已保留。');return;}
   if(official.date>=today)throw Error('盤中必須以前一有效收盤為基準');
   if(!endpoint){
    const c=await get('./data/v40-d5/intraday-endpoint.json?t='+now);
    if(c?.schema!==1||!/^https:\/\/ai-stock-intraday-d5\.[a-z0-9-]+\.workers\.dev\/batch$/.test(c.url))throw Error('盤中報價端點尚未部署');endpoint=c.url.replace(/\/batch$/,'/top20');
   }
   status('查詢中｜'+official.date+' 正式前20名（'+watch.length+' 檔）');
   const j=await get(endpoint+'?date='+official.date,45000),received=Date.now(),codes=watch.map(r=>r.id.slice(3));
   if(j?.schema!==1||j.build!=='d5-rank-2'||j.scope!=='top20'||j.date!==today||j.baseDate!==official.date||j.session!==true||j.expected!==codes.length||JSON.stringify(j.codes)!==JSON.stringify(codes)||!Number.isFinite(j.checkedAt)||Math.abs(received-j.checkedAt)>120000||!Array.isArray(j.ticks))throw Error('盤中報價未通過核對');
   const refs=new Map(watch.map(r=>[r.id.slice(3),r.price]));confirmed.clear();
   for(const t of [...(j.delayedTicks??[]),...j.ticks]){
    if(!refs.has(t.code)||!M.positive(t.price)||!M.positive(t.previous)||Math.abs(t.previous-refs.get(t.code))>1e-5||Math.abs(t.price/refs.get(t.code)-1)>.2||!Number.isFinite(t.at)||!Number.isFinite(M.observed(t))||t.at>received+2000||M.observed(t)>received+2000||M.observed(t)<t.at-2000||M.day(t.at)!==today||M.day(M.observed(t))!==today||!M.session(t.at)||!M.session(M.observed(t)))continue;
    const old=ticks.get(t.code);if(!old||M.observed(t)>=M.observed(old))ticks.set(t.code,t);
    if(j.ticks.includes(t)&&received-M.observed(t)<=M.MAX_AGE&&ticks.get(t.code)===t)confirmed.add(t.code);
   }
   const x=paint(received);
   status(official.date+' 正式前20名｜最後檢查 '+fmtTime(received)+'｜最近5分鐘有效 '+x.recent+'/'+x.total+'（Yahoo可能延遲 '+x.delayed+'）｜動能可計算 '+x.momentum+'/'+x.total+(x.recent<x.total?'｜缺報保留名單與最近有效價':'')+(j.retryAfter>received?'｜交易所來源限流':'')+(j.backup?.blocked?'｜備援來源暫停':''));
  }catch(e){confirmed.clear();if(!base)paintOfficialWatch();paint();status('盤中報價暫未同步：'+e.message+'｜保留正式名單，不以昨收冒充即時價格。');}
  finally{busy=false;}
 }
 $('refresh').addEventListener('click',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 switchRank();refresh();setInterval(refresh,60000);
})();
