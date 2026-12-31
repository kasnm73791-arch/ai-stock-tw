// Standalone read-only public endpoint. No bindings, account data, bot, or arbitrary symbols.
export const codes=['7765','1477','6782','6416','2471','2033','9933','1476','4571','3029'];
const origin='https://kasnm73791-arch.github.io';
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
  return [{code,price:Number(r.z),previous:Number(r.y),at}];
 });
}
function result(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','access-control-allow-origin':origin,'cache-control':'no-store','x-content-type-options':'nosniff'}});}
export async function handle(request,fetcher=fetch,now=undefined,cache=globalThis.caches?.default){
 const clock=now===undefined?Date.now:()=>now;now=clock();
 const u=new URL(request.url);
 if(request.method!=='GET'||u.search||!['/health','/fixed10'].includes(u.pathname))return result({error:'not found'},404);
 if(u.pathname==='/health')return result({schema:1,ready:true,codes});
 if(request.headers.get('origin')!==origin)return result({error:'origin'},403);
 const date=local(now).slice(0,10);
 if(!session(now))return result({schema:1,date,checkedAt:now,session:false,ticks:[]});
 // One upstream batch per minute per cache location, even with multiple clients.
 const key=new Request(u.origin+'/fixed10-cache/'+Math.floor(now/60000));
 try{const hit=await cache?.match(key);if(hit)return result(await hit.json());}catch{}
 let ticks=[],sourceOk=false,checkedAt=now;
 try{
  const url='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch='+codes.map(c=>'tse_'+c+'.tw').join('%7C')+'&json=1&delay=0';
  const r=await fetcher(url,{redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(7000)});
  if(!r.ok||Number(r.headers.get('content-length'))>200000)throw Error('source');
  const raw=await r.text();if(raw.length>200000)throw Error('size');
  const data=JSON.parse(raw);sourceOk=data?.rtcode==='0000'&&Array.isArray(data.msgArray);
  checkedAt=clock();ticks=parse(data,checkedAt);
 }catch{}
 const body={schema:1,date,checkedAt,session:true,sourceOk,ticks};
 try{await cache?.put(key,new Response(JSON.stringify(body),{headers:{'cache-control':'public,max-age=60','content-type':'application/json'}}));}catch{}
 return result(body);
}
export default {fetch(req){return handle(req);}};
