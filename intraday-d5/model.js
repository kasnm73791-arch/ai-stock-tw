/* Independent read-only D5 observation. Never generates orders or changes official selection. */
(function(root,factory){const m=factory();if(typeof module==='object'&&module.exports)module.exports=m;else root.D5LiveModel=m;})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const positive=n=>Number.isFinite(n)&&n>0;
 const day=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
 const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
// TWSE official 2027 scheduled non-trading weekdays (including settlement-only days).
// https://www.twse.com.tw/zh/trading/holiday.html
const CLOSED_2027=new Set(['2027-01-01','2027-02-02','2027-02-03','2027-02-04','2027-02-05','2027-02-08','2027-02-09','2027-02-10','2027-03-01','2027-04-05','2027-04-06','2027-04-30','2027-06-09','2027-09-15','2027-09-28','2027-10-11','2027-10-25','2027-12-24','2027-12-31']);
const tradingDay=ms=>{const d=new Date(ms+8*3600000),w=d.getUTCDay();return w>=1&&w<=5&&!CLOSED_2027.has(day(ms));};
 const session=ms=>{const d=new Date(ms+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();return tradingDay(ms)&&m>=540&&m<810;};
 // Closing auction quotes may be timestamped through the delayed close at 13:33.
 const closingSession=ms=>{const d=new Date(ms+8*3600000),n=d.getUTCHours()*60+d.getUTCMinutes();return tradingDay(ms)&&n>=540&&n<=813;};
 const postClose=ms=>{const d=new Date(ms+8*3600000);return tradingDay(ms)&&d.getUTCHours()*60+d.getUTCMinutes()>=810;};
 const BATCH=40,MAX_AGE=5*60000;
 // Compact baseline from the 120 valid preceding bars (latest last); historical turnover uses raw volume in shares.
 // [code,name,previousClose,120-session comparison,59-close sum,59-day log momentum,19-turnover sum]
 function feature(code,name,bars){
  if(bars.length<120)return null;
  const a=bars.slice(-120);let close=0,log=0,turn=0;
  for(let i=61;i<120;i++){close+=a[i][4];log+=Math.log(a[i][4]/a[i][1]);if(i>=101)turn+=a[i][6];}
  const f=[code,name,a[119][4],a[0][4],close,log,turn];
  return validFeature(f)?f:null;
 }
 function validFeature(f){return Array.isArray(f)&&f.length===7&&/^\d{4}$/.test(f[0])&&typeof f[1]==='string'&&[f[2],f[3],f[4],f[6]].every(positive)&&Number.isFinite(f[5]);}
 function validBaseline(b){return b?.schema===1&&b.available===true&&date(b.date)&&b.scope==='上市四碼'&&b.formula==='D5_NATIVE_INTRADAY'&&b.batchSize===BATCH&&Array.isArray(b.rows)&&b.rows.length>=500&&b.rows.length<=2000&&b.rows.every(validFeature)&&new Set(b.rows.map(f=>f[0])).size===b.rows.length&&Array.isArray(b.officialTop10)&&b.officialTop10.every(c=>/^\d{4}$/.test(c));}
 function validWatch20(b){
  if(!validBaseline(b)||!Array.isArray(b.officialTop20)||b.officialTop20.length>20||b.officialTop20.length<b.officialTop10.length)return false;
  const f=new Map(b.rows.map(x=>[x[0],x])),a=b.officialTop20;
  return new Set(a.map(r=>r?.code)).size===a.length&&a.every((r,i)=>r?.rank===i+1&&typeof r.name==='string'&&f.has(r.code)&&f.get(r.code)[1]===r.name&&Math.abs(f.get(r.code)[2]-r.price)<=1e-5&&positive(r.price)&&positive(r.momentum)&&(i===0||a[i-1].momentum>=r.momentum))&&JSON.stringify(a.slice(0,10).map(r=>r.code))===JSON.stringify(b.officialTop10);
 }
 function observed(t){return Number.isFinite(t?.observedAt)?t.observedAt:t?.at;}
 // A same-day, timestamped execution can be shown after close, not promoted
 // to a fresh or official quote. Reference-close consistency remains mandatory.
 function officialCloseTick(t){return t?.kind==='official-close'&&t.source==='TWSE 官方收盤';}
 function displayTick(t,r,now){
  if(officialCloseTick(t))return postClose(now)&&t.tradeDate===day(now)&&t.code===r.code&&positive(t.price)&&positive(t.previous)&&Math.abs(t.previous-r.price)<=1e-5&&Math.abs(t.price/r.price-1)<=.2&&[t.open,t.high,t.low,t.volume].every(positive)&&t.low<=Math.min(t.open,t.price)&&t.high>=Math.max(t.open,t.price)&&Number.isSafeInteger(t.volume);
  return t?.code===r.code&&positive(t.price)&&positive(t.previous)&&Math.abs(t.previous-r.price)<=1e-5&&Math.abs(t.price/r.price-1)<=.2&&Number.isFinite(t.at)&&Number.isFinite(observed(t))&&t.at<=now+2000&&observed(t)<=now+2000&&observed(t)>=t.at-2000&&day(t.at)===day(now)&&day(observed(t))===day(now)&&closingSession(t.at)&&closingSession(observed(t))&&['TWSE MIS','Yahoo 延遲行情'].includes(t.source);
 }
 function validTick(t,f,now,allowClose=false){
  return t?.code===f[0]&&[t.price,t.open,t.high,t.low,t.previous,t.volume].every(positive)&&t.low<=Math.min(t.open,t.price)&&t.high>=Math.max(t.open,t.price)&&Number.isSafeInteger(t.volume)&&Number.isFinite(t.at)&&t.at<=now+2000&&observed(t)>=t.at-2000&&observed(t)<=now+2000&&now-observed(t)<=MAX_AGE&&day(observed(t))===day(now)&&(allowClose?closingSession(observed(t)):session(observed(t)))&&day(t.at)===day(now)&&(allowClose?closingSession(t.at):session(t.at))&&Math.abs(t.previous-f[2])<=.00001&&Math.abs(t.price/f[2]-1)<=.2;
 }
 function estimate(f,t,now){
  if(!validTick(t,f,now))return null;
  const p=t.price,mean=(f[4]+p)/60,turn=(f[6]+p*t.volume)/20,log=f[5]+Math.log(p/t.open);
  if(p<10||p<=mean||turn<3e7||p<=f[3]||log<=0)return {eligible:false};
  return {eligible:true,code:f[0],name:f[1],price:p,momentum:Math.expm1(log),dayReturn:p/f[2]-1,turn,at:t.at,observedAt:observed(t),kind:t.kind??'trade'};
 }
 function rank(b,ticks,now){
  let coverage=0,eligible=0,actionMismatch=0;const picks=[];
  for(const f of b.rows){const t=ticks.get(f[0]);if(!t)continue;
   if(positive(t.previous)&&Math.abs(t.previous-f[2])>.00001){actionMismatch++;continue;}
   const r=estimate(f,t,now);if(!r)continue;coverage++;if(!r.eligible)continue;eligible++;picks.push(r);
  }
  picks.sort((a,b)=>b.momentum-a.momentum||a.code.localeCompare(b.code));
  return {coverage,eligible,total:b.rows.length,actionMismatch,picks:picks.slice(0,10).map((p,i)=>({...p,rank:i+1,oldRank:b.officialTop10.includes(p.code)?b.officialTop10.indexOf(p.code)+1:null}))};
 }
 return {positive,day,date,tradingDay,session,closingSession,postClose,displayTick,officialCloseTick,BATCH,MAX_AGE,observed,feature,validFeature,validBaseline,validWatch20,validTick,estimate,rank};
});
