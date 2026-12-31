// Independent intraday observation endpoint; accepts only batch indices for the verified public baseline.
// No account data, arbitrary URL, orders, Telegram, or fixed10 state.
const ORIGIN='https://kasnm73791-arch.github.io',BASE=ORIGIN+'/ai-stock-tw/data/v40-d5/intraday-baseline.json',BUILD='d5-rank-1',BATCH=40;
const HOLDINGS=ORIGIN+'/ai-stock-tw/data/v40-d5/holdings-baseline.json';
const local=ms=>new Date(ms+8*3600000).toISOString(),day=ms=>local(ms).slice(0,10);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const price=x=>/^\d{1,7}(?:\.\d{1,4})?$/.test(String(x))&&Number(x)>0;
export const session=now=>{const d=new Date(now+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();return d.getUTCDay()>=1&&d.getUTCDay()<=5&&m>=540&&m<810;};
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
export function parse(body,codes,now){
 const d=day(now).replaceAll('-','');if(!session(now)||body?.rtcode!=='0000'||!Array.isArray(body.msgArray)||(body.queryTime?.sysDate&&body.queryTime.sysDate!==d))return [];
 const allow=new Set(codes),counts=new Map(),out=[];
 for(const r of body.msgArray){if(allow.has(r?.c)&&r.ex==='tse'&&r.ch===r.c+'.tw')counts.set(r.c,(counts.get(r.c)||0)+1);}
 for(const r of body.msgArray){
  if(counts.get(r?.c)!==1||r.ex!=='tse'||r.ch!==r.c+'.tw'||r.d!==d||!/^\d{2}:[0-5]\d:[0-5]\d$/.test(r.t)||!/^\d{13}$/.test(r.tlong))continue;
  const at=Date.parse(day(now)+'T'+r.t+'+08:00');
  if(!session(at)||at>now||Math.abs(Number(r.tlong)-at)>=1000||![r.z,r.o,r.h,r.l,r.y].every(price)||Number(r.l)>Math.min(Number(r.o),Number(r.z))||Number(r.h)<Math.max(Number(r.o),Number(r.z))||!/^\d+$/.test(r.v)||Number(r.v)<1||!Number.isSafeInteger(Number(r.v)*1000)||r.ip!=null&&String(r.ip)!=='0'||r.ts!=null&&String(r.ts)!=='0')continue;
  // Positive same-day last execution + cumulative volume; a stale bid/ask or zero-trade quote never substitutes for z.
  // Whole-lot MIS cumulative volume is expressed in lots, convert to shares to match the historical daily data.
  out.push({code:r.c,price:Number(r.z),open:Number(r.o),high:Number(r.h),low:Number(r.l),previous:Number(r.y),volume:Number(r.v)*1000,at});
 }return out;
}
async function quote(codes,fetcher,clock){
 let diagnostic='unavailable',ticks=[],sourceOk=false;
 try{
  const url='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch='+codes.map(c=>'tse_'+c+'.tw').join('%7C')+'&json=1&delay=0';
  const r=await fetcher(url,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000)});
  diagnostic='HTTP '+r.status;if(!r.ok||Number(r.headers.get('content-length'))>400000)throw Error('source');
  const raw=await r.text();if(raw.length>400000)throw Error('size');
  const j=JSON.parse(raw);sourceOk=j?.rtcode==='0000'&&Array.isArray(j.msgArray);diagnostic+=' '+(sourceOk?'valid JSON':'invalid response');
  ticks=parse(j,codes,clock());
 }catch(e){diagnostic+=' '+(e?.name||'error');}
 return {ticks,sourceOk,diagnostic};
}
async function holdings(u,baseDate,fetcher,clock,cache){
 const now=clock(),today=day(now),key=new Request(u.origin+'/d5-holdings-cache/'+BUILD+'/'+baseDate+'/'+Math.floor(now/60000));
 if(!session(now))return response({schema:1,build:BUILD,date:today,baseDate,checkedAt:now,session:false,ticks:[]});
 const hit=await cached(cache,key);if(hit)return response(hit);
 let codes;
 try{
  const r=await fetcher(HOLDINGS+'?date='+baseDate,{headers:{'cache-control':'no-cache',Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('holdings');
  const raw=await r.text();if(raw.length>5000)throw Error('size');const b=JSON.parse(raw);
  if(b.schema!==1||b.date!==baseDate||!Array.isArray(b.codes)||b.codes.length>10||!b.codes.every(c=>/^\d{4}$/.test(c))||new Set(b.codes).size!==b.codes.length)throw Error('invalid holdings');
  codes=b.codes;
 }catch{return response({error:'verified holdings baseline unavailable'},503);}
 const q=codes.length?await quote(codes,fetcher,clock):{ticks:[],sourceOk:true,diagnostic:'empty holdings'};
 const body={schema:1,build:BUILD,date:today,baseDate,checkedAt:clock(),session:true,expected:codes.length,...q};
 await save(cache,key,body,60);return response(body);
}
export async function handle(request,fetcher=fetch,now=undefined,cache=globalThis.caches?.default){
 const clock=now===undefined?Date.now:()=>now;now=clock();const u=new URL(request.url),today=day(now);
 if(request.method!=='GET')return response({error:'method'},405);
 if(u.pathname==='/health'&&!u.search)return response({schema:1,build:BUILD,ready:true,batchSize:BATCH,holdings:true});
 if(!['/batch','/holdings'].includes(u.pathname)||request.headers.get('origin')!==ORIGIN)return response({error:'not found'},404);
 const baseDate=u.searchParams.get('date'),rawBatch=u.searchParams.get('batch');
 if(u.pathname==='/holdings'){if(u.searchParams.size!==1||!date(baseDate)||baseDate>=today||Date.parse(today)-Date.parse(baseDate)>7*86400000)return response({error:'invalid holdings baseline'},400);return holdings(u,baseDate,fetcher,clock,cache);}
 if(u.searchParams.size!==2||!date(baseDate)||!/^\d{1,2}$/.test(rawBatch||'')||baseDate>=today||Date.parse(today)-Date.parse(baseDate)>7*86400000)return response({error:'invalid baseline or batch'},400);
 const batch=Number(rawBatch);
 if(!session(now))return response({schema:1,build:BUILD,date:today,baseDate,batch,checkedAt:now,session:false,ticks:[]});
 const key=new Request(u.origin+'/d5-quote-cache/'+BUILD+'/'+baseDate+'/'+batch+'/'+Math.floor(now/60000));
 const hit=await cached(cache,key);if(hit)return response(hit);
 let codes;try{codes=await getCodes(u,baseDate,fetcher,cache);}catch{}
 if(!codes)return response({error:'baseline not published or mismatched'},503);
 const selected=codes.slice(batch*BATCH,(batch+1)*BATCH);if(!selected.length)return response({error:'batch unavailable'},400);
 const q=await quote(selected,fetcher,clock),body={schema:1,build:BUILD,date:today,baseDate,batch,checkedAt:clock(),session:true,expected:selected.length,...q};
 await save(cache,key,body,60);return response(body);
}
export default {fetch(req){return handle(req);}};
