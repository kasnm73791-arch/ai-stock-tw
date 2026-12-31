'use strict';
// Publish only this isolated Worker; never read Telegram secrets or modify existing Workers.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const name='ai-stock-fixed10-quotes',out='data/v40-d5/fixed10-endpoint.json',origin='https://kasnm73791-arch.github.io';
async function main(){
 const id=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
 assert(/^[a-f0-9]{32}$/i.test(id||'')&&token,'Worker credentials unavailable');
 async function api(method,p,body){
  const res=await fetch('https://api.cloudflare.com/client/v4/accounts/'+id+p,{method,headers:{authorization:'Bearer '+token,...(body instanceof FormData?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});
  const j=await res.json();if(!res.ok||!j.success)throw Error('Fixed10 Cloudflare API HTTP '+res.status);return j.result;
 }
 const sub=await api('GET','/workers/subdomain');assert(/^[a-z0-9-]+$/.test(sub?.subdomain||''),'No workers.dev subdomain');
 const url='https://'+name+'.'+sub.subdomain+'.workers.dev';
 const form=new FormData();form.append('metadata',new Blob([JSON.stringify({main_module:'worker.mjs',compatibility_date:'2025-12-01',bindings:[]})],{type:'application/json'}),'metadata.json');
 form.append('worker.mjs',new Blob([fs.readFileSync(path.join(__dirname,'worker.mjs'))],{type:'application/javascript+module'}),'worker.mjs');
 await api('PUT','/workers/scripts/'+name,form);await api('POST','/workers/scripts/'+name+'/subdomain',{enabled:true,previews_enabled:false});
 let ok=false;for(let i=0;i<8&&!ok;i++){try{const r=await fetch(url+'/health',{signal:AbortSignal.timeout(10000)}),j=await r.json();ok=r.ok&&j.schema===1&&j.build==='fixed10-auto3'&&j.ready&&j.codes?.length===10;}catch{}if(!ok)await new Promise(r=>setTimeout(r,3000));}
 assert(ok,'Fixed10 Worker health not verified');
 const r=await fetch(url+'/fixed10',{headers:{Origin:origin},signal:AbortSignal.timeout(25000)}),j=await r.json();
 assert(r.ok&&j.schema===1&&j.build==='fixed10-auto3'&&Array.isArray(j.ticks)&&r.headers.get('access-control-allow-origin')===origin,'Fixed10 quote route not verified');
 console.log('Fixed10 quote endpoint verified; session='+j.session+', valid ticks='+j.ticks.length+'/10, source='+j.sourceOk+', diagnostic='+JSON.stringify(j.diagnostic||{}));
 fs.writeFileSync(out,JSON.stringify({schema:1,url:url+'/fixed10'})+'\n');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
