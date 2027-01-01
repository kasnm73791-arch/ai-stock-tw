// Independent intraday observation endpoint; accepts only batch indices for the verified public baseline.
// No account data, arbitrary URL, orders, Telegram, or fixed10 state.
const ORIGIN='https://kasnm73791-arch.github.io',BASE=ORIGIN+'/ai-stock-tw/data/v40-d5/intraday-baseline.json',BUILD='d5-rank-2',BATCH=40;
const HOLDINGS=ORIGIN+'/ai-stock-tw/data/v40-d5/holdings-baseline.json';
const local=ms=>new Date(ms+8*3600000).toISOString(),day=ms=>local(ms).slice(0,10);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const price=x=>/^\d{1,7}(?:\.\d{1,4})?$/.test(String(x))&&Number(x)>0;
// TWSE official 2027 scheduled non-trading weekdays (including settlement-only days).
// https://www.twse.com.tw/zh/trading/holiday.html
const CLOSED_2027=new Set(['2027-01-01','2027-02-02','2027-02-03','2027-02-04','2027-02-05','2027-02-08','2027-02-09','2027-02-10','2027-03-01','2027-04-05','2027-04-06','2027-04-30','2027-06-09','2027-09-15','2027-09-28','2027-10-11','2027-10-25','2027-12-24','2027-12-31']);
const tradingDay=ms=>{const d=new Date(ms+8*3600000),w=d.getUTCDay();return w>=1&&w<=5&&!CLOSED_2027.has(day(ms));};
export const session=now=>{const d=new Date(now+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();return tradingDay(now)&&m>=540&&m<810;};
const closingSession=ms=>{const d=new Date(ms+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();return tradingDay(ms)&&m>=540&&m<=813;};
const afterClose=ms=>{const d=new Date(ms+8*3600000);return tradingDay(ms)&&d.getUTCHours()*60+d.getUTCMinutes()>=810;};
function response(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','access-control-allow-origin':ORIGIN,'cache-control':'no-store','x-content-type-options':'nosniff'}});}
function validatedCodes(b,expected){
 if(b?.schema!==1||b.available!==true||b.formula!=='D5_NATIVE_INTRADAY'||b.date!==expected||b.batchSize!==BATCH||!Array.isArray(b.rows)||b.rows.length<500||b.rows.length>2000)return null;
 const codes=b.rows.map(f=>f?.[0]);return codes.every(c=>/^\d{4}$/.test(c))&&new Set(codes).size===codes.length?codes:null;
}
async function cached(cache,key){try{return await (await cache?.match(key))?.json();}catch{return null;}}
async function save(cache,key,body,seconds){try{await cache?.put(key,new Response(JSON.stringify(body),{headers:{'cache-control':'public,max-age='+seconds,'content-type':'application/json'}}));}catch{}}
async function getCodes(u,baseDate,fetcher,cache){
 const key=new Request(u.origin+'/d5-base-cache/'+BUILD+'/'+baseDate);
 const old=await cached(cache,key);if(old?.date===baseDate&&Array.isArray(old.codes)&&old.codes.length>=500&&old.codes.length<=2000&&old.codes.every(c=>/^\d{4}$/.test(c)))return old.codes;
 const r=await fetcher(BASE+'?date='+baseDate,{headers:{'cache-control':'no-cache',Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000)});
 if(!r.ok||Number(r.headers.get('content-length'))>500000)return null;
 const raw=await r.text();if(raw.length>500000)return null;
 const codes=validatedCodes(JSON.parse(raw),baseDate);if(codes)await save(cache,key,{date:baseDate,codes},600);return codes;
}
// MIS z is absent in many ordinary quote messages. Never use pz, bid, ask or yesterday's
// close as an execution. A positive cumulative regular-lot volume and a one-price
// O/H/L range also prove the only execution price. Otherwise revalidate a previous
// actual same-day price ONLY if current cumulative volume, reference and O/H/L agree.
const AGE=300000;
function snapshotAt(body,now){
 const t=body?.queryTime?.sysTime;
 if(!/^\d{2}:[0-5]\d:[0-5]\d$/.test(t||''))return null;
 const ms=Date.parse(day(now)+'T'+t+'+08:00');
 return session(ms)&&ms<=now+2000&&now-ms<=90000?ms:null;
}
export function inspect(body,codes,now,postClose=false){
 const d=day(now).replaceAll('-',''),counts={requested:codes.length,returned:0,validShape:0,trade:0,noPrice:0,onePrice:0,invalid:0,stale:0},observations=[],rejected=[];
 if(!(postClose?afterClose(now):session(now))||body?.rtcode!=='0000'||!Array.isArray(body.msgArray)||(body.queryTime?.sysDate&&body.queryTime.sysDate!==d))return {observations,counts,rejected};
 const allow=new Set(codes),seen=new Map(),snapshot=postClose?null:snapshotAt(body,now);
 for(const r of body.msgArray)if(allow.has(r?.c)&&r.ex==='tse'&&r.ch===r.c+'.tw')seen.set(r.c,(seen.get(r.c)||0)+1);
 counts.returned=seen.size;
 for(const r of body.msgArray){
  if(!allow.has(r?.c)||r.ex!=='tse'||r.ch!==r.c+'.tw')continue;
  if(seen.get(r.c)!==1||r.d!==d||!/^\d{2}:[0-5]\d:[0-5]\d$/.test(r.t)||!/^\d{13}$/.test(r.tlong)){counts.invalid++;rejected.push(r.c);continue;}
  const at=Date.parse(day(now)+'T'+r.t+'+08:00'),observedAt=snapshot??at;
  if(!(postClose?closingSession(at):session(at))||at>now+2000||Math.abs(Number(r.tlong)-at)>=1000||at>observedAt+2000||!(postClose?closingSession(observedAt):session(observedAt))||!postClose&&now-observedAt>AGE){counts.stale++;rejected.push(r.c);continue;}
  if(![r.o,r.h,r.l,r.y].every(price)||Number(r.l)>Number(r.o)||Number(r.h)<Number(r.o)||!/^\d+$/.test(r.v)||Number(r.v)<1||!Number.isSafeInteger(Number(r.v)*1000)||r.ip!=null&&String(r.ip)!=='0'||r.ts!=null&&String(r.ts)!=='0'){counts.invalid++;rejected.push(r.c);continue;}
  const o={code:r.c,open:Number(r.o),high:Number(r.h),low:Number(r.l),previous:Number(r.y),volume:Number(r.v)*1000,at,observedAt};
  counts.validShape++;
  if(price(r.z)&&Number(r.z)>=o.low&&Number(r.z)<=o.high){o.price=Number(r.z);o.kind='trade';counts.trade++;}
  else if((r.z==='-'||r.z===''||r.z==null)&&o.open===o.high&&o.high===o.low){o.price=o.open;o.kind='single-price';counts.onePrice++;}
  else if(r.z==='-'||r.z===''||r.z==null){counts.noPrice++;}
  else{counts.invalid++;rejected.push(r.c);continue;}
  observations.push(o);
 }
 return {observations,counts,rejected};
}
const same=(a,b)=>a.volume===b.volume&&a.previous===b.previous&&a.open===b.open&&a.high===b.high&&a.low===b.low;
export function reconcile(observations,previous,now){
 const byCode=new Map(previous.filter(t=>Number.isFinite(t.at)&&day(t.at)===day(now)&&Number.isFinite(t.observedAt)&&now-t.observedAt<=AGE).map(t=>[t.code,t])),out=[],invalidCodes=[];let carried=0;
 for(const o of observations){
  const old=byCode.get(o.code);
  if(o.price!=null){const t={...o,source:'TWSE MIS',confirmedAt:o.observedAt};out.push(t);continue;}
  // Do not renew a missing execution on a changed volume, changed reference or older snapshot.
  if(old&&same(old,o)&&o.observedAt>=old.observedAt&&Number.isFinite(old.price)&&old.price>=o.low&&old.price<=o.high){
   out.push({...old,observedAt:o.observedAt,confirmedAt:o.observedAt,kind:'unchanged-volume'});carried++;
  }else invalidCodes.push(o.code);
 }
 return {ticks:out,invalidCodes,carried};
}
export function parse(body,codes,now){return reconcile(inspect(body,codes,now).observations,[],now).ticks;}
async function quote(codes,fetcher,clock,cache,u,stateKey,postClose=false){
 let diagnostic='unavailable',ticks=[],sourceOk=false,counts={requested:codes.length,returned:0},invalidCodes=[],references={};
 const blockKey=new Request(u.origin+'/d5-mis-backoff/'+BUILD);
 const blocked=await cached(cache,blockKey);if(blocked?.until>clock())return {ticks,sourceOk,diagnostic:'來源限流，等待恢復',counts,invalidCodes,retryAfter:blocked.until};
 try{
  const url='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch='+codes.map(c=>'tse_'+c+'.tw').join('%7C')+'&json=1&delay=0';
  const r=await fetcher(url,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000)});
  diagnostic='HTTP '+r.status;
  if([403,429].includes(r.status)){const until=clock()+300000;await save(cache,blockKey,{until},300);return {ticks,sourceOk,diagnostic,counts,invalidCodes,retryAfter:until};}
  if(!r.ok||Number(r.headers.get('content-length'))>400000)throw Error('source');
  const raw=await r.text();if(raw.length>400000)throw Error('size');
  const j=JSON.parse(raw),now=clock();sourceOk=j?.rtcode==='0000'&&Array.isArray(j.msgArray);diagnostic+=' '+(sourceOk?'valid JSON':'invalid response');
  const parsed=inspect(j,codes,now,postClose),prior=postClose?[]:(await cached(cache,stateKey))?.ticks??[];
  counts=parsed.counts;references=Object.fromEntries(parsed.observations.map(o=>[o.code,o.previous]));const merged=reconcile(parsed.observations,Array.isArray(prior)?prior:[],now);
  ticks=merged.ticks;invalidCodes=[...new Set([...merged.invalidCodes,...parsed.rejected])];counts.carried=merged.carried;
  // State is short lived and per date/batch. On an explicit changed-volume/missing-price
  // observation invalidate that old trade; never reset its timestamp merely on retry.
  if(sourceOk){
   const retain=new Map((Array.isArray(prior)?prior:[]).filter(t=>day(t.at)===day(now)&&now-t.observedAt<=AGE&&!invalidCodes.includes(t.code)).map(t=>[t.code,t]));
   for(const t of ticks)retain.set(t.code,t);
   await save(cache,stateKey,{ticks:[...retain.values()]},300);
  }
 }catch(e){diagnostic+=' '+(e?.name||'error');}
 return {ticks,sourceOk,diagnostic,counts,invalidCodes,references};
}
// Retain the Yahoo delayed quote fallback for held stocks and the official Top10 only.
// It is never mixed into D5 OHLC/volume ranking; age and source are shown explicitly.
export function parseYahoo(body,code,now,postClose=false){
 const rows=body?.chart?.result;if(!Array.isArray(rows)||rows.length!==1||body.chart.error)return null;
 const m=rows[0].meta,at=Number(m?.regularMarketTime)*1000,p=m?.regularMarketPrice,previous=m?.chartPreviousClose??m?.previousClose;
 if(m?.symbol!==code+'.TW'||m.currency!=='TWD'||m.exchangeTimezoneName!=='Asia/Taipei'||m.instrumentType!=='EQUITY'||!Number.isFinite(at)||at>now+2000||!(postClose?afterClose(now)&&closingSession(at):session(at))||day(at)!==day(now)||!price(p)||!price(previous))return null;
 return {code,price:Number(p),previous:Number(previous),at,observedAt:at,kind:'delayed',source:'Yahoo 延遲行情'};
}
async function yahooMissing(codes,fetcher,clock,cache,u,references,postClose=false){
 const key=new Request(u.origin+'/d5-yahoo-backoff/'+BUILD),prior=await cached(cache,key),ticks=[];let blocked=prior?.until>clock(),attempted=0;
 for(let i=0;i<codes.length&&!blocked;i+=3){
  const rows=await Promise.all(codes.slice(i,i+3).map(async code=>{
   attempted++;
   try{
    const r=await fetcher('https://query1.finance.yahoo.com/v8/finance/chart/'+code+'.TW?interval=1m&range=1d',{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(3000)});
    if([403,429].includes(r.status)){blocked=true;await save(cache,key,{until:clock()+300000},300);return null;}
    if(!r.ok||Number(r.headers.get('content-length'))>200000)return null;
    const raw=await r.text();if(raw.length>200000)return null;
    const t=parseYahoo(JSON.parse(raw),code,clock(),postClose);
    if(!t||references?.[code]!=null&&Math.abs(t.previous-references[code])>1e-5)return null;
    return t;
   }catch{return null;}
  }));
  ticks.push(...rows.filter(Boolean));
 }
 return {ticks,attempted,blocked};
}
// Official daily market report is a separate read-only price source. It
// can remain available after MIS/Yahoo stop publishing regular-session ticks.
// Cross-check report date, stock identity, actual traded volume and comparison
// reference. Never manufacture an individual trade timestamp from the report.
export function parseDailyClose(body,refs,today){
 const compact=today.replaceAll('-',''),reportDate=String(body?.date??'').replaceAll('-','');
 if(body?.stat!=='OK'||reportDate!==compact)return [];
 const tables=Array.isArray(body.tables)?[...body.tables]:[];
 for(const k of Object.keys(body))if(/^fields\d*$/.test(k)){const n=k.slice(6);tables.push({fields:body[k],data:body['data'+n],title:body['title'+n]});}
 const required=['證券代號','成交股數','開盤價','最高價','最低價','收盤價','漲跌(+/-)','漲跌價差'];
 const rows=new Map(),duplicates=new Set(),num=v=>Number(String(v).replaceAll(',','').trim());
 for(const table of tables){
  const fields=(table.fields??[]).map(x=>String(x).replace(/\s+/g,'')),idx=required.map(s=>fields.indexOf(s));
  if(idx.some(i=>i<0)||!Array.isArray(table.data))continue;
  const match=String(table.title??'').match(/(\d{3,4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
  if(match){const y=Number(match[1]),d=String(y<1911?y+1911:y)+match[2].padStart(2,'0')+match[3].padStart(2,'0');if(d!==compact)continue;}
  for(const row of table.data){
   const code=String(row[idx[0]]??'').trim(),ref=refs.get(code);if(!ref)continue;
   const [volume,open,high,low,p]=idx.slice(1,6).map(i=>num(row[i])),sign=String(row[idx[6]]??'').replace(/<[^>]*>/g,'').trim(),change=num(row[idx[7]]);
   if(![volume,open,high,low,p].every(x=>Number.isFinite(x)&&x>0)||!Number.isSafeInteger(volume)||low>Math.min(open,p)||high<Math.max(open,p)||!Number.isFinite(change)||change<0||!['+','-',''].includes(sign)||sign===''&&change!==0)continue;
   const previous=p-(sign==='-'?-change:change);if(Math.abs(previous-ref)>1e-5||Math.abs(p/ref-1)>.2)continue;
   if(rows.has(code)){if(rows.get(code).price!==p||rows.get(code).volume!==volume)duplicates.add(code);continue;}
   rows.set(code,{code,price:p,previous:ref,open,high,low,volume,source:'TWSE 官方收盤',kind:'official-close',tradeDate:today});
  }
 }
 return [...rows.values()].filter(t=>!duplicates.has(t.code));
}
async function dailyClose(fetcher,refs,today){
 try{
  const url='https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date='+today.replaceAll('-','')+'&type=ALLBUT0999&response=json';
  const r=await fetcher(url,{redirect:'manual',headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(8000)});
  if(!r.ok||Number(r.headers.get('content-length'))>2500000)return [];
  const raw=await r.text();if(raw.length>2500000)return [];
  return parseDailyClose(JSON.parse(raw),refs,today);
 }catch{return [];}
}
async function holdings(u,baseDate,fetcher,clock,cache,scope='holdings'){
 const watch=scope!=='holdings',top20=scope==='top20';
 const now=clock(),today=day(now),postClose=top20&&afterClose(now);
 const key=new Request(u.origin+'/d5-'+scope+'-cache/'+BUILD+'/'+baseDate+'/'+(postClose?'close/'+today+'/'+Math.floor(now/180000):Math.floor(now/60000)));
 if(!session(now)&&!postClose)return response({schema:1,build:BUILD,date:today,baseDate,checkedAt:now,session:false,ticks:[]});
 const hit=await cached(cache,key);if(hit)return response(hit);
 let codes,refs=new Map();
 try{
  const r=await fetcher((watch?BASE:HOLDINGS)+'?date='+baseDate,{headers:{'cache-control':'no-cache',Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('holdings');
  const raw=await r.text();if(raw.length>(watch?500000:5000))throw Error('size');const b=JSON.parse(raw);
  codes=top20?b.officialTop20?.map(r=>r?.code):watch?b.officialTop10:b.codes;
  if(b.schema!==1||b.date!==baseDate||!Array.isArray(codes)||codes.length>(top20?20:10)||!codes.every(c=>/^\d{4}$/.test(c))||new Set(codes).size!==codes.length)throw Error('invalid watchlist');
  if(watch){const allowed=validatedCodes(b,baseDate);if(!allowed||!codes.every(c=>allowed.includes(c)))throw Error('invalid official watchlist');}
  if(top20&&(!Array.isArray(b.officialTop10)||JSON.stringify(codes.slice(0,10))!==JSON.stringify(b.officialTop10)||!b.officialTop20.every((r,i)=>r.rank===i+1)))throw Error('Top20 prefix mismatch');
  if(top20)refs=new Map(b.officialTop20.filter(r=>Number.isFinite(r.price)&&r.price>0).map(r=>[r.code,r.price]));
 }catch{return response({error:'verified watchlist baseline unavailable'},503);}
 const daily=postClose?await dailyClose(fetcher,refs,today):[];
 const dailyCodes=new Set(daily.map(t=>t.code)),remaining=postClose?codes.filter(c=>!dailyCodes.has(c)):codes;
 const q=remaining.length?await quote(remaining,fetcher,clock,cache,u,new Request(u.origin+'/d5-state/'+BUILD+'/'+today+'/'+baseDate+'/'+scope+(postClose?'/close':'')),postClose):{ticks:[],sourceOk:true,diagnostic:'empty holdings'};
 const missing=remaining.filter(c=>!q.ticks.some(t=>t.code===c&&(!postClose||t.at>=Date.parse(today+'T13:25:00+08:00')))),backup=await yahooMissing(missing,fetcher,clock,cache,u,q.references,postClose);
 const checkedAt=clock();
 if(postClose){
  // Post-close display only. Keep the latest timestamped observation for each
  // allowed code, never claim it is the verified official closing price.
  const dayKey=new Request(u.origin+'/d5-top20-last/'+BUILD+'/'+today+'/'+baseDate),old=await cached(cache,dayKey);
  const last=new Map((old?.ticks??[]).filter(t=>refs.has(t.code)&&Math.abs(t.previous-refs.get(t.code))<=1e-5).map(t=>[t.code,t]));
  for(const t of [...q.ticks,...backup.ticks])if(refs.has(t.code)&&Math.abs(t.previous-refs.get(t.code))<=1e-5&&last.get(t.code)?.kind!=='official-close'&&(!last.has(t.code)||t.at>=last.get(t.code).at))last.set(t.code,t);
  for(const t of daily)last.set(t.code,t);
  await save(cache,dayKey,{ticks:[...last.values()]},43200);
  const body={schema:1,build:BUILD,date:today,baseDate,checkedAt,session:false,postClose:true,scope,expected:codes.length,codes,ticks:[...last.values()],delayedTicks:[],sourceOk:q.sourceOk||daily.length>0,counts:q.counts,officialCloseCount:[...last.values()].filter(t=>t.kind==='official-close').length,backup:{attempted:backup.attempted,blocked:backup.blocked}};
  await save(cache,key,body,180);return response(body);
 }
 const recent=backup.ticks.filter(t=>checkedAt-t.at<=AGE),delayedTicks=backup.ticks.filter(t=>checkedAt-t.at>AGE);
 // Only recent same-day delayed-source prices can be used in the provisional total.
 const body={schema:1,build:BUILD,date:today,baseDate,checkedAt,session:true,scope,expected:codes.length,codes:watch?codes:undefined,...q,ticks:[...q.ticks,...recent],delayedTicks,backup:{attempted:backup.attempted,recent:recent.length,delayed:delayedTicks.length,blocked:backup.blocked}};

 await save(cache,key,body,60);return response(body);
}
export async function handle(request,fetcher=fetch,now=undefined,cache=globalThis.caches?.default){
 const clock=now===undefined?Date.now:()=>now;now=clock();const u=new URL(request.url),today=day(now);
 if(request.method!=='GET')return response({error:'method'},405);
 if(u.pathname==='/health'&&!u.search)return response({schema:1,build:BUILD,ready:true,batchSize:BATCH,holdings:true,top10:true,top20:true,postCloseTop20:true,officialCloseFallback:true});
 if(!['/batch','/holdings','/top10','/top20'].includes(u.pathname)||request.headers.get('origin')!==ORIGIN)return response({error:'not found'},404);
 const baseDate=u.searchParams.get('date'),rawBatch=u.searchParams.get('batch');
 if(['/holdings','/top10','/top20'].includes(u.pathname)){if(u.searchParams.size!==1||!date(baseDate)||baseDate>=today||Date.parse(today)-Date.parse(baseDate)>7*86400000)return response({error:'invalid holdings baseline'},400);return holdings(u,baseDate,fetcher,clock,cache,u.pathname.slice(1));}
 if(u.searchParams.size!==2||!date(baseDate)||!/^\d{1,2}$/.test(rawBatch||'')||baseDate>=today||Date.parse(today)-Date.parse(baseDate)>7*86400000)return response({error:'invalid baseline or batch'},400);
 const batch=Number(rawBatch);
 if(!session(now))return response({schema:1,build:BUILD,date:today,baseDate,batch,checkedAt:now,session:false,ticks:[]});
 const key=new Request(u.origin+'/d5-quote-cache/'+BUILD+'/'+baseDate+'/'+batch+'/'+Math.floor(now/60000));
 const hit=await cached(cache,key);if(hit)return response(hit);
 let codes;try{codes=await getCodes(u,baseDate,fetcher,cache);}catch{}
 if(!codes)return response({error:'baseline not published or mismatched'},503);
 const selected=codes.slice(batch*BATCH,(batch+1)*BATCH);if(!selected.length)return response({error:'batch unavailable'},400);
 const q=await quote(selected,fetcher,clock,cache,u,new Request(u.origin+'/d5-state/'+BUILD+'/'+today+'/'+baseDate+'/'+batch)),body={schema:1,build:BUILD,date:today,baseDate,batch,checkedAt:clock(),session:true,expected:selected.length,...q};
 await save(cache,key,body,60);return response(body);
}
export default {fetch(req){return handle(req);}};
