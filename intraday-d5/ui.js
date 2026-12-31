(function(){
 'use strict';
 const M=window.D5LiveModel,$=id=>document.getElementById(id);
 if(!M||!$('intradayD5Rank'))return;
 let base=null,endpoint=null,activeDay='',ticks=new Map(),busy=false,lastResult=null,lastCheck=null,blockedUntil=0,rankChoice=null,wasSession=null,liveBaseDate=null;
 const fmtTime=ms=>new Date(ms+8*3600000).toISOString().slice(11,19);
 const percent=n=>(100*n).toFixed(2)+'%';
 const status=s=>{$('intradayD5Status').textContent=s;};
 const adviceClass=s=>s==='買進候選'?'advice-buy':s==='賣出'?'advice-sell':s==='續抱'?'advice-hold':'advice-wait';
 function switchRank(now=Date.now()){
  const open=M.session(now);if(wasSession!==null&&wasSession!==open)rankChoice=null;wasSession=open;
  const live=(rankChoice??(open?'live':'official'))==='live';
  $('intradayD5Rank').hidden=!live;$('officialD5Rank').hidden=live;
  $('rankLiveTab').setAttribute('aria-pressed',String(live));$('rankOfficialTab').setAttribute('aria-pressed',String(!live));
 }
 $('rankLiveTab').addEventListener('click',()=>{rankChoice='live';switchRank();refresh();});
 $('rankOfficialTab').addEventListener('click',()=>{rankChoice='official';switchRank();});
 function cell(tag,v){const e=document.createElement(tag);e.textContent=v;return e;}
 function adviceFor(code,date){return typeof window.liveRankAdvice==='function'?window.liveRankAdvice(code,date):'待確認';}
 window.D5RefreshLiveAdvice=()=>{for(const c of $('intradayD5Table').querySelectorAll('td[data-code]')){c.textContent=adviceFor(c.dataset.code,liveBaseDate);c.className=adviceClass(c.textContent);}};
 function paint(result){
  const table=$('intradayD5Table');table.replaceChildren();liveBaseDate=base?.date??null;
  const empty=$('intradayD5Empty');empty.hidden=!!result?.picks.length;table.hidden=!result?.picks.length;
  if(!result?.picks.length){empty.textContent=result?.coverage?'目前取得有效報價的股票尚無符合 D5 條件者，可切換「正式盤後」。':'暫無有效盤中排行，可切換「正式盤後」查看最近收盤榜單。';return;}
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['股票','盤中價','動能暫估','盤後建議'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody');
  for(const r of result.picks){
   const row=document.createElement('tr'),price=cell('td',r.price.toFixed(2)),time=cell('span',fmtTime(r.observedAt)),advice=cell('td',adviceFor(r.code,liveBaseDate));
   time.className='quote-time';price.append(time);advice.className=adviceClass(advice.textContent);advice.dataset.code=r.code;
   row.append(cell('td',r.rank+'．'+r.code+' '+r.name),price,cell('td',percent(r.momentum)),advice);body.append(row);
  }
  table.append(body);
 }
 const get=async(url,ms=10000)=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 async function refresh(){
  switchRank();if(busy||document.hidden)return;busy=true;
  try{
   const now=Date.now(),today=M.day(now);
   if(activeDay!==today){activeDay=today;ticks.clear();lastResult=null;lastCheck=null;base=null;blockedUntil=0;paint(null);}
   if(!M.session(now)){
    paint(null);status('非盤中時段｜交易日 09:00–13:30 自動查詢，請查看正式盤後榜單。');return;
   }
   if(now<blockedUntil){const r=base?M.rank(base,ticks,now):null;paint(r);status('行情來源暫停或限流｜最近5分鐘有效 '+(r?r.coverage+'/'+r.total:'0 檔')+'｜稍後重試；非即時全市場排名。');return;}
   if(!base){
    const b=await get('./data/v40-d5/intraday-baseline.json?t='+now);
    if(!M.validBaseline(b)){status('盤中基準尚未通過正式資料核對，暫不排名。');return;}
    if(b.date>=today||Date.parse(today)-Date.parse(b.date)>7*86400000){status('前次正式收盤基準日期不符或過舊，暫停盤中排名。');return;}
    const st=await get('./data/v40-d5/status.json?t='+now);
    if(st.ok!==true||st.date!==b.date||st.requested!==b.date){status('最近正式收盤資料尚未完成驗證，暫停盤中排名。');return;}
    base=b;
   }
   if(!endpoint){
    const c=await get('./data/v40-d5/intraday-endpoint.json?t='+now);
    if(c?.schema!==1||!/^https:\/\/ai-stock-intraday-d5\.[a-z0-9-]+\.workers\.dev\/batch$/.test(c.url))throw Error('盤中報價端點尚未部署');endpoint=c.url;
   }
   const count=Math.ceil(base.rows.length/M.BATCH),a=base,started=Date.now();
   paint(M.rank(a,ticks,now));let next=0,done=0,sourceOk=0,failed=0,stop=false,returned=0,missingPrice=0,carried=0;
   status('查詢中｜基準 '+a.date+'｜共 '+a.rows.length+' 檔符合歷史暖機條件｜本輪 0/'+count+' 批');
   async function readBatch(){
    while(!stop&&next<count&&Date.now()-started<50000&&M.session(Date.now())){
     const i=next++;
     try{
      const j=await get(endpoint+'?date='+a.date+'&batch='+i,12000),received=Date.now();
      if(j?.schema!==1||j.build!=='d5-rank-2'||j.date!==today||j.baseDate!==a.date||j.batch!==i||j.session!==true||!Number.isFinite(j.checkedAt)||j.checkedAt>received+10000||received-j.checkedAt>120000||!Array.isArray(j.ticks))throw Error('invalid quote batch');
      if(j.retryAfter>received||/HTTP (?:429|403)\b/.test(j.diagnostic||'')){blockedUntil=Math.max(received+5*60000,j.retryAfter||0);stop=true;}
      returned+=j.counts?.returned||0;missingPrice+=j.counts?.noPrice||0;carried+=j.counts?.carried||0;
      if(j.sourceOk===true)sourceOk++;else failed++;
      const allow=new Map(a.rows.slice(i*M.BATCH,(i+1)*M.BATCH).map(f=>[f[0],f]));
      for(const code of j.invalidCodes??[])if(allow.has(code))ticks.delete(code);
      const unique=new Set();
      for(const t of j.ticks){
       if(!allow.has(t?.code)||unique.has(t.code))continue;unique.add(t.code);
       if(!Number.isFinite(t.at)||M.day(t.at)!==today||t.at>received+2000||received-M.observed(t)>M.MAX_AGE||!M.session(t.at))continue;
       if(!M.validTick(t,allow.get(t.code),received)&&!(M.positive(t.previous)&&Math.abs(t.previous-allow.get(t.code)[2])>.00001))continue;
       const old=ticks.get(t.code);if(!old||M.observed(t)>=M.observed(old))ticks.set(t.code,t);
      }
     }catch{failed++;}
     done++;
     // Update partial observations while scanning; never call this complete full-market Top10.
     if(done===count||done%4===0){const r=M.rank(a,ticks,Date.now());paint(r);status('查詢中 '+done+'/'+count+' 批｜最近5分鐘有效 '+r.coverage+'/'+r.total+' 檔｜部分樣本暫估，非正式全市場排名。');}
    }
   }
   await Promise.all(Array.from({length:4},readBatch));
   lastCheck=Date.now();lastResult=M.rank(a,ticks,lastCheck);
   paint(lastResult);
   const x=lastResult,scope=x.coverage===x.total?'完整基準股票覆蓋':'部分股票覆蓋，不能視為全市場前十';
   status('基準 '+a.date+'｜最後檢查 '+fmtTime(lastCheck)+'｜最近5分鐘有效 '+x.coverage+'/'+x.total+' 檔（'+(x.coverage/x.total*100).toFixed(1)+'%）｜'+scope+'｜符合盤中條件 '+x.eligible+' 檔｜完成 '+done+'/'+count+' 批（有效來源 '+sourceOk+'、失敗 '+failed+'）｜返回 '+returned+' 檔、缺成交價 '+missingPrice+'、成交量未變續用 '+carried+' 檔'+(x.actionMismatch?'｜昨收／參考價不符 '+x.actionMismatch+' 檔暫排除':'')+(stop?'｜來源限流，稍後重試':''));
  }catch(e){status('盤中排行暫未同步：'+e.message+'｜不使用舊日價格冒充今日排行。');paint(null);}
  finally{busy=false;}
 }
 $('refresh').addEventListener('click',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 switchRank();refresh();setInterval(refresh,60000);
})();
