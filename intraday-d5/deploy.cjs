'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const name='ai-stock-intraday-d5',out='data/v40-d5/intraday-endpoint.json';
async function main(){
 const id=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 assert(/^[a-f0-9]{32}$/i.test(id||'')&&token,'Worker credentials unavailable');
 async function api(method,p,body){const res=await fetch('https://api.cloudflare.com/client/v4/accounts/'+id+p,{method,headers:{authorization:'Bearer '+token,...(body instanceof FormData?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});const j=await res.json();if(!res.ok||!j.success)throw Error('Intraday D5 Cloudflare HTTP '+res.status);return j.result;}
 const sub=await api('GET','/workers/subdomain');assert(/^[a-z0-9-]+$/.test(sub?.subdomain||''),'No workers.dev subdomain');
 const url='https://'+name+'.'+sub.subdomain+'.workers.dev';
 const form=new FormData();form.append('metadata',new Blob([JSON.stringify({main_module:'worker.mjs',compatibility_date:'2025-12-01',bindings:[]})],{type:'application/json'}),'metadata.json');
 form.append('worker.mjs',new Blob([fs.readFileSync(path.join(__dirname,'worker.mjs'))],{type:'application/javascript+module'}),'worker.mjs');
 await api('PUT','/workers/scripts/'+name,form);await api('POST','/workers/scripts/'+name+'/subdomain',{enabled:true,previews_enabled:false});
 let ok=false;for(let i=0;i<8&&!ok;i++){try{const r=await fetch(url+'/health',{signal:AbortSignal.timeout(10000)}),j=await r.json();ok=r.ok&&j.schema===1&&j.build==='d5-rank-2'&&j.ready&&j.batchSize===40&&j.holdings===true&&j.top10===true&&j.top20===true&&j.postCloseTop20===true&&j.officialCloseFallback===true;}catch{}if(!ok)await new Promise(r=>setTimeout(r,3000));}
 assert(ok,'D5 intraday Worker health not verified');
 // Existing published holding baseline can serve a real read-only operational probe.
 // No price values are written to the logs or repository; an unavailable source is not a deployment failure.
 try{
  const official=JSON.parse(fs.readFileSync('data/v40-d5/latest.json','utf8'));
  const res=await fetch(url+'/holdings?date='+official.date,{headers:{Origin:'https://kasnm73791-arch.github.io'},signal:AbortSignal.timeout(30000)}),j=await res.json();
  console.log('D5 holdings operational check '+JSON.stringify({http:res.status,session:j.session,expected:j.expected,valid:Array.isArray(j.ticks)?j.ticks.length:null,diagnostic:j.diagnostic,counts:j.counts,backup:j.backup,delayed:j.delayedTicks?.length??0}));
 }catch(e){console.log('::warning::D5 holdings source could not be confirmed in this deployment');}

 // Read-only verification for a fresh browser opened after the regular session.
 try{
  const M=require('./model.js'),now=Date.now(),v=JSON.parse(fs.readFileSync('data/v40-d5/latest.json','utf8'));
  if(M.postClose(now)&&v.date<M.day(now)&&Array.isArray(v.watch20)){
   const res=await fetch(url+'/top20?date='+v.date,{headers:{Origin:'https://kasnm73791-arch.github.io'},signal:AbortSignal.timeout(45000)}),j=await res.json();
   const refs=new Map(v.watch20.map(r=>[r.id.slice(3),{code:r.id.slice(3),price:r.price}]));
   const count=Array.isArray(j.ticks)?j.ticks.filter(t=>refs.has(t.code)&&M.displayTick(t,refs.get(t.code),Date.now())).length:0;
   console.log('D5 Top20 post-close operational check '+JSON.stringify({http:res.status,session:j.session,postClose:j.postClose,date:j.date,baseDate:j.baseDate,expected:refs.size,valid:count,officialClose:j.officialCloseCount??0}));
   if(!res.ok||j.postClose!==true||j.baseDate!==v.date||!count)console.log('::warning::Post-close source has not supplied verified same-day prices; UI will retain verified cached quotes or label previous official close.');
  }
 }catch(e){console.log('::warning::D5 post-close source could not be confirmed in this deployment');}
 fs.writeFileSync(out,JSON.stringify({schema:1,url:url+'/batch'})+'\n');console.log('Independent D5 intraday quote Worker verified; official Top20 endpoint will activate after Pages publishes the baseline.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
