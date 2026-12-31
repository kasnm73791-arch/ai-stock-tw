(function(){
 'use strict';
 const M=window.D5LiveModel,$=id=>document.getElementById(id);
 if(!M||!$('intradayD5Rank'))return;
 let base=null,endpoint=null,activeDay='',ticks=new Map(),busy=false,lastResult=null,lastCheck=null,blockedUntil=0;
 const fmtTime=ms=>new Date(ms+8*3600000).toISOString().slice(11,19);
 const percent=n=>(100*n).toFixed(2)+'%';
 const status=s=>{$('intradayD5Status').textContent=s;};
 function cell(tag,v){const e=document.createElement(tag);e.textContent=v;return e;}
 function paint(result){
  const table=$('intradayD5Table');table.replaceChildren();
  if(!result?.picks.length){table.hidden=true;return;}
  table.hidden=false;
  const hd=document.createElement('thead'),tr=document.createElement('tr');
  for(const x of ['盤中觀察排名','盤中價','D5 動能暫估','今日漲跌','昨正式排名','確認時間','價格依據'])tr.append(cell('th',x));hd.append(tr);table.append(hd);
  const body=document.createElement('tbody');
  for(const r of result.picks){const row=document.createElement('tr');for(const x of [r.rank+'．'+r.code+' '+r.name,r.price.toFixed(2),percent(r.momentum),(r.dayReturn>0?'+':'')+percent(r.dayReturn),r.oldRank===null?'未進前十':String(r.oldRank),fmtTime(r.observedAt),r.kind==='unchanged-volume'?'成交量未變':r.kind==='single-price'?'單一成交價區間':'成交價'])row.append(cell('td',x));body.append(row);}
  table.append(body);
 }
 const get=async(url,ms=10000)=>{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 async function refresh(){
  if(busy||document.hidden)return;busy=true;
  try{
   const now=Date.now(),today=M.day(now);
   if(activeDay!==today){activeDay=today;ticks.clear();lastResult=null;lastCheck=null;base=null;blockedUntil=0;paint(null);}
   if(!M.session(now)){
    status(lastResult?'非盤中時段｜保留 '+today+' '+fmtTime(lastCheck)+' 最後觀察，非正式排名。':'非盤中時段｜交易日 09:00–13:30 自動查詢；正式排行另列。');return;
   }
   if(now<blockedUntil){if(base)paint(M.rank(base,ticks,now));status('行情來源暫停或限流｜保留上次觀察，稍後重試；非即時全市場排名。');return;}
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
   const last=ticks.size;let next=0,done=0,sourceOk=0,failed=0,stop=false,returned=0,missingPrice=0,carried=0;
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
 refresh();setInterval(refresh,60000);
})();
