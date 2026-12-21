'use strict';
const crypto=require('node:crypto');
const S=require('../telegram-v42/state.cjs');
function derive(token,label){return crypto.createHmac('sha256',token).update('ai-stock-tw:telegram-v43:'+label).digest('hex');}
function workerURL(raw){
  try{const u=new URL(raw);if(u.protocol==='https:'&&/^ai-stock-tw-telegram-v43\.[a-z0-9-]+\.workers\.dev$/.test(u.hostname)&&u.pathname==='/telegram'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash)return u.origin;}catch{}
  throw Error('V4.3 Webhook 網址未驗證；停止自動預警');
}
async function watchlistForAlerts(e,api,fetcher=fetch){
  const info=await api('getWebhookInfo',{});
  if(info?.url==='')return S.watchlistForAlerts(e);
  const origin=workerURL(info?.url);
  try{
    const res=await fetcher(origin+'/internal/watchlist',{headers:{authorization:'Bearer '+derive(e.TELEGRAM_BOT_TOKEN,'internal')},signal:AbortSignal.timeout(10000),redirect:'error'});
    const j=await res.json(),l=j.watchlist;
    if(!res.ok||!Array.isArray(l)||l.length>50||l.some(x=>typeof x!=='string'||!/^\d{4}:(short|swing|long60|long120)$/.test(x))||new Set(l).size!==l.length)throw Error();
    return l.map(x=>({code:x.slice(0,4),mode:x.slice(5)}));
  }catch{throw Error('V4.3 私人監控清單暫不可用；停止預警，避免漏用清單');}
}
module.exports={derive,workerURL,watchlistForAlerts};
