// Standalone read-only public endpoint. No bindings, account data, bot, or arbitrary symbols.
export const codes=['7765','1477','6782','6416','2471','2033','9933','1476','4571','3029'];
const origin='https://kasnm73791-arch.github.io',build='fixed10-auto3';
const local=ms=>new Date(ms+8*3600000).toISOString();
export function session(now){const d=new Date(now+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();return d.getUTCDay()>=1&&d.getUTCDay()<=5&&m>=540&&m<810;}
const positive=x=>/^\d{1,7}(?:\.\d{1,4})?$/.test(String(x))&&Number(x)>0;
export function parse(body,now){
 const date=local(now).slice(0,10),d=date.replaceAll('-','');
 if(!session(now)||body?.rtcode!=='0000'||!Array.isArray(body.msgArray)||(body.queryTime?.sysDate&&body.queryTime.sysDate!==d))return [];
 return codes.flatMap(code=>{
  const rr=body.msgArray.filter(r=>r?.c===code&&r.ex==='tse'&&r.ch===code+'.tw');
  if(rr.length!==1)return [];
  const r=rr[0],at=Date.parse(date+'T'+r.t+'+08:00');
  if(r.d!==d||!/^\d{2}:[0-5]\d:[0-5]\d$/.test(r.t)||!/^\d{13}$/.test(r.tlong)||!session(at)||at>now||Math.abs(Number(r.tlong)-at)>=1000||
    !positive(r.z)||!positive(r.y)||!positive(r.h)||!positive(r.l)||Number(r.z)<Number(r.l)||Number(r.z)>Number(r.h)||!/^\d+$/.test(r.v)||Number(r.v)<1||
    !/^\d+$/.test(r.tv)||Number(r.tv)<1||Number(r.v)<Number(r.tv)||r.ip!=null&&String(r.ip)!=='0'||r.ts!=null&&String(r.ts)!=='0')return [];
  return [{code,price:Number(r.z),previous:Number(r.y),at,source:"TWSE MIS"}];
 });
}
// A secondary delayed market-data source, used only for symbols not verified by MIS.
// Require the actual Taiwan symbol, currency and same-day market timestamp.
export function parseYahoo(body,code,now){
 const r=body?.chart?.result;if(!Array.isArray(r)||r.length!==1||body.chart.error)return null;
 const m=r[0].meta,at=Number(m?.regularMarketTime)*1000,price=m?.regularMarketPrice,previous=m?.chartPreviousClose??m?.previousClose;
 if(m?.symbol!==code+'.TW'||m.currency!=='TWD'||m.exchangeTimezoneName!=='Asia/Taipei'||m.instrumentType!=='EQUITY'||
 !Number.isFinite(at)||at>now||!session(at)||local(at).slice(0,10)!==local(now).slice(0,10)||!positive(price)||!positive(previous))return null;
 return {code,price:Number(price),previous:Number(previous),at,source:'Yahoo 延遲行情'};
}
async function fetchYahoo(code,fetcher,clock){
 try{
  const r=await fetcher('https://query1.finance.yahoo.com/v8/finance/chart/'+code+'.TW?interval=1m&range=1d',{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(4500)});
  if(!r.ok||Number(r.headers.get('content-length'))>200000)return null;
  const raw=await r.text();if(raw.length>200000)return null;
  return parseYahoo(JSON.parse(raw),code,clock());
 }catch{return null;}
}
function result(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','access-control-allow-origin':origin,'cache-control':'no-store','x-content-type-options':'nosniff'}});}
export async function handle(request,fetcher=fetch,now=undefined,cache=globalThis.caches?.default){
 const clock=now===undefined?Date.now:()=>now;now=clock();
 const u=new URL(request.url);
 if(request.method!=='GET'||u.search||!['/health','/fixed10'].includes(u.pathname))return result({error:'not found'},404);
 if(u.pathname==='/health')return result({schema:1,build,ready:true,codes});
 if(request.headers.get('origin')!==origin)return result({error:'origin'},403);
 const date=local(now).slice(0,10);
 if(!session(now))return result({schema:1,build,date,checkedAt:now,session:false,ticks:[]});
 // One upstream batch per minute per cache location, even with multiple clients.
 const key=new Request(u.origin+'/fixed10-cache/'+build+'/'+Math.floor(now/60000));
 try{const hit=await cache?.match(key);if(hit)return result(await hit.json());}catch{}
 let ticks=[],sourceOk=false,checkedAt=now,misStatus="unknown";
 try{
  const url='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch='+codes.map(c=>'tse_'+c+'.tw').join('%7C')+'&json=1&delay=0';
  const r=await fetcher(url,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(5000)});
  misStatus='HTTP '+r.status;if(!r.ok||Number(r.headers.get('content-length'))>200000)throw Error('source');
  const raw=await r.text();if(raw.length>200000)throw Error('size');
  const data=JSON.parse(raw);sourceOk=data?.rtcode==='0000'&&Array.isArray(data.msgArray);misStatus+=' '+(sourceOk?'valid JSON':'invalid response');
  checkedAt=clock();ticks=parse(data,checkedAt);
 }catch(e){misStatus+=' '+(e?.name||'error');}
 const missing=codes.filter(c=>!ticks.some(t=>t.code===c));
 for(let i=0;i<missing.length;i+=5){
  const backup=await Promise.all(missing.slice(i,i+5).map(c=>fetchYahoo(c,fetcher,clock)));
  ticks.push(...backup.filter(Boolean));
 }
 checkedAt=clock();sourceOk=sourceOk||ticks.length>0;
 const body={schema:1,build,date,checkedAt,session:true,sourceOk,ticks,diagnostic:{mis:misStatus,yahoo:ticks.filter(t=>t.source==='Yahoo 延遲行情').length}};
 try{await cache?.put(key,new Response(JSON.stringify(body),{headers:{'cache-control':'public,max-age=60','content-type':'application/json'}}));}catch{}
 return result(body);
}
export default {fetch(req){return handle(req);}};
