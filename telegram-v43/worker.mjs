import {renderCalendar} from './calendar.mjs';
import {inviteCommand,member} from './members.mjs';
import {intradayCommand,checkAlerts,guide,probe,verifyFirstSession} from './intraday.mjs';
// Private, read-only Telegram webhook. Market answers are produced by existing V4.2 code.
const MODE={short:'短線',swing:'波段',long60:'長線60日',long120:'長線120日'};
const ITEM=/^\d{4}:(short|swing|long60|long120)$/;
const HELP='台股 AI V4.3｜即時回覆\n直接輸入股票代號（例如 2356）\n/resonance 正式E組牛熊自適應共振\n/top V4.0 D組買賣訊號（前10新進場、前20續抱緩衝）\n/top20 同一正式訊號\n/top40 同一正式訊號\n/calendar 每張制盈虧日曆（可加 YYYY-MM）\n/top34 舊版研究參考\n/watch 2356:swing 保存舊版個人監控清單（自動舊策略提醒停用；到價提醒用 /alert）\n/list 我的監控\n/remove 2356 移除該股全部週期\n/remove 2356:short 移除短線\n/status 資料狀態\n/resetwatch 恢復初始清單\n週期：short、swing、long60、long120。策略及評分採用已驗證盤後資料。\n'+guide+'\n盤中查價僅供參考，可能延遲。無自動下單。';
const day=now=>new Date(now+8*3600000).toISOString().slice(0,10);
async function resonance(now,fetcher){
  const unavailable='正式E組共振資料尚未驗證，暫停新訊號。原V4.0排行榜可用 /top40。';
  try{
    const r=await fetcher('https://raw.githubusercontent.com/kasnm73791-arch/ai-stock-tw/refs/heads/research/adaptive-resonance-results/research/resonance-adaptive-results/latest.json',{method:'GET',headers:{'cache-control':'no-cache'}});
    if(!r.ok)return unavailable;
    const d=await r.json(),today=day(now);
    if(d.strategyId!=='E_REGIME_100K'||d.schema!==1||!d.formal||!d.paperOnly||!d.complete||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||d.date>today||d.source?.indexDate!==d.date||d.source?.actionsThrough!==d.date||d.capital!==1000000||d.budget!==100000)return unavailable;
    const lines=['正式 E組｜牛熊自適應共振 '+d.date,d.date===today?'已核對盤後快照':'⚠️ 非今日資料，僅供上次盤後觀察。','市場：'+d.market.label+'｜'+(d.market.stopPct===0.05?'原出場＋5%收盤停損':'原E出場'),'每檔上限10萬元｜紙上盈虧 '+Math.round(d.paper.pnl).toLocaleString('zh-TW')+' 元'];
    if(d.risk===0)lines.push('組合風控冷卻，禁止新倉');
    const c=d.candidates.filter(x=>!x.held);lines.push(c.length?'共振候選（非保證成交）：':'無新增共振候選');
    for(const x of c.slice(0,10))lines.push(x.id.split(':')[1]+' '+x.name+'｜第'+x.rank+'名｜收 '+x.price+'｜放量 '+x.turnRatio.toFixed(2)+'倍');
    for(const x of d.positions.slice(0,10))lines.push(x.id.split(':')[1]+' '+x.name+'｜紙上持倉 '+x.qty+'股'+(x.pending?'｜待退場：'+x.pending:''));
    lines.push('https://kasnm73791-arch.github.io/ai-stock-tw/v40-resonance.html','原V4.0 /top40 保留；不自動下單。');return lines.join('\n');
  }catch{return unavailable;}
}
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
function eq(a,b){if(typeof a!=='string'||typeof b!=='string'||!b||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
const query=(db,sql,...params)=>db.prepare(sql).bind(...params);
async function list(db,chat=null){return (await (chat?query(db,'SELECT code,mode FROM v43_member_watch WHERE chat=? ORDER BY code,mode',chat):query(db,'SELECT code,mode FROM v43_watch ORDER BY code,mode')).all()).results.map(r=>r.code+':'+r.mode);}
function show(l){return l.length?['個人賣出監控（'+l.length+' 組）',...l.map(x=>x.slice(0,4)+'｜'+MODE[x.slice(5)]),'僅供提醒，不代表實際交易。'].join('\n'):'目前沒有賣出監控。輸入 /watch 2356:swing 加入。';}
function stamp(r,today,answer){
  if(!r||!/^\d{4}-\d{2}-\d{2}$/.test(r.trade_date)||r.trade_date>today)return '尚無可用的已驗證行情快照，請稍後再試。';
  return String(answer||'未在已驗證台股資料中找到此代號。').replaceAll('台股 AI V4.2','台股 AI V4.3').replace('免費輪詢版；排程可能延遲。','Webhook 即時回覆；行情為盤後快照。').replace('台北日期：','快照檢查日期：').replace('當日自動預警資料門檻：','快照產生時自動預警資料門檻：')+(r.trade_date!==today?'\n⚠️ 非今日行情；當日自動預警資料門檻尚未確認。':'')+'\n資料日期：'+r.trade_date+'｜盤後資料，非即時報價。';
}
async function command(db,text,now,chat=null){
  const t=text.trim(),today=day(now),stock=/^(?:\/stock\s+)?(\d{4})$/.exec(t);
  if(stock){const r=await query(db,'SELECT a.trade_date,b.answer FROM v43_active a LEFT JOIN v43_answers b ON a.snapshot=b.snapshot AND b.code=? WHERE a.id=1',stock[1]).first();return stamp(r,today,r?.answer);}
  if(t==='/top40'||t==='/status'){const r=await query(db,'SELECT trade_date,status,top FROM v43_active WHERE id=1').first();if(t==='/top40'&&r?.top?.startsWith('台股 AI V4.0｜D組獨立版'))return r.top+(r.trade_date!==today?'\n⚠️ 非今日資料；僅供上次盤後觀察，不代表今日新進場訊號。':'');if(t==='/top40'&&r?.top?.startsWith('台股 AI V4.0｜盤後動能前十名\n'))return r.top;return stamp(r,today,t==='/top40'?r?.top:r?.status?.replace('查詢方式：最新盤後資料，非即時行情','策略為盤後資料。盤中查價請用 /price 加代號，到價提醒請用 /alerts。').replace('個人監控：0 組','個人監控：'+(await list(db,chat)).length+' 組'));}
  const calendar=/^\/calendar(?:\s+(\d{4}-\d{2}))?$/.exec(t);
  if(calendar){const r=await query(db,'SELECT e.trade_date,e.answer FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1 AND e.kind=?','calendar').first();return renderCalendar(r?.answer,calendar[1],today);}
  if(t==='/top'||t==='/top20'||t==='/top34'){
    const r=await query(db,'SELECT e.trade_date,e.answer FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1 AND e.kind=?',t==='/top'||t==='/top20'?'adaptive':t.slice(1)).first();
    if(!r?.answer||(r.trade_date&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.trade_date)||r.trade_date>today)))return t!=='/top34'?'台股 AI V4.0｜D組獨立版\n策略榜單暫停：資料尚未同步，請稍後再試。':'資料尚未同步，請稍後再試。';
    return (r.trade_date&&r.trade_date!==today?r.answer.replace('【本日事件】','【'+r.trade_date+' 事件】'):r.answer)+(r.trade_date&&r.trade_date!==today?'\n⚠️ 非今日資料；僅供上次盤後觀察，不代表今日新進場訊號。':'');
  }
  if(t==='/list')return show(await list(db,chat));
  const w=/^\/watch\s+(\d{4})(?::(short|swing|long60|long120))?$/.exec(t);
  if(w){
    const r=await query(db,'SELECT a.trade_date FROM v43_active a JOIN v43_answers b ON a.snapshot=b.snapshot WHERE a.id=1 AND b.code=?',w[1]).first();
    if(!r||r.trade_date>today)return '未找到已驗證的台股代號，未加入監控。';
    const mode=w[2]||'swing';await (chat?query(db,'INSERT OR IGNORE INTO v43_member_watch(chat,code,mode) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM v43_member WHERE chat=?) AND (SELECT count(*) FROM v43_member_watch WHERE chat=?)<50',chat,w[1],mode,chat,chat):query(db,'INSERT OR IGNORE INTO v43_watch(code,mode) SELECT ?,? WHERE (SELECT count(*) FROM v43_watch)<50',w[1],mode)).run();
    const l=await list(db,chat);return l.includes(w[1]+':'+mode)?'已設定賣出監控清單（舊版自動策略提醒停用；正式D組日報另行更新）。\n'+show(l):'監控上限 50 組，請先移除一組。';
  }
  const rm=/^\/remove\s+(\d{4})(?::(short|swing|long60|long120))?$/.exec(t);
  if(rm){await (chat?(rm[2]?query(db,'DELETE FROM v43_member_watch WHERE chat=? AND code=? AND mode=?',chat,rm[1],rm[2]):query(db,'DELETE FROM v43_member_watch WHERE chat=? AND code=?',chat,rm[1])):rm[2]?query(db,'DELETE FROM v43_watch WHERE code=? AND mode=?',rm[1],rm[2]):query(db,'DELETE FROM v43_watch WHERE code=?',rm[1])).run();return '已更新賣出監控。\n'+show(await list(db,chat));}
  if(t==='/resetwatch'){
    if(chat){await query(db,'DELETE FROM v43_member_watch WHERE chat=?',chat).run();return '已恢復空白初始清單。\n'+show(await list(db,chat));}
    const r=await query(db,"SELECT value FROM v43_meta WHERE key='baseline'").first(),l=JSON.parse(r?.value||'[]');
    if(!Array.isArray(l)||l.length>50||l.some(x=>!ITEM.test(x)))throw Error('invalid list');
    await db.batch([query(db,'DELETE FROM v43_watch'),query(db,'INSERT OR IGNORE INTO v43_watch(code,mode) SELECT substr(value,1,4),substr(value,6) FROM json_each(?)',JSON.stringify(l))]);
    return '已恢復初始清單。\n'+show(await list(db,chat));
  }
  return HELP;
}
function owner(u,chat,now){const m=u?.message;return m?.chat?.type==='private'&&String(m.chat.id)===chat&&String(m.from?.id)===chat&&m.from?.is_bot!==true&&typeof m.text==='string'&&Number.isFinite(m.date)&&m.date*1000>=now-3600000&&m.date*1000<=now+60000;}
async function send(env,text,fetcher,chat=env.TELEGRAM_CHAT_ID){const r=await fetcher('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:chat,text:text.slice(0,3900)}),signal:AbortSignal.timeout(15000)});if(!r.ok||(await r.json()).ok!==true)throw Error('send failed');}
async function handle(req,env,opts={}){
  const {fetcher=fetch,now=Date.now()}=opts;
  const path=new URL(req.url).pathname;
  if(path==='/health'&&req.method==='GET'){try{const r=await query(env.DB,'SELECT id FROM v43_active WHERE id=1').first();const extras=await query(env.DB,'SELECT count(*) AS n FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1').first();return json({version:'4.3',ready:!!r,observationCommands:extras?.n>=2});}catch{return json({ready:false},503);}}
  if(path==='/internal/intraday-check'&&req.method==='GET'){
    if(!env.INTERNAL_SECRET||!eq(req.headers.get('authorization'),'Bearer '+env.INTERNAL_SECRET))return json({error:'unauthorized'},403);
    const status=await intradayCommand(env.DB,'/alerts',Date.now,fetcher);
    const samples=await probe(fetcher);
    return json({...samples,alerts:status.startsWith('個人一次到價提醒')});
  }
  if(path==='/internal/calendar-check'&&req.method==='GET'){
    if(!env.INTERNAL_SECRET||!eq(req.headers.get('authorization'),'Bearer '+env.INTERNAL_SECRET))return json({error:'unauthorized'},403);
    try{const r=await query(env.DB,'SELECT e.trade_date,e.answer FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1 AND e.kind=?','calendar').first();
      return json({date:r?.trade_date||null,raw:r?.answer||null,today:day(now),answer:await command(env.DB,'/calendar',now)});
    }catch{return json({error:'unavailable'},503);}
  }
  if(path==='/internal/v62-check'&&req.method==='GET'){
    if(!eq(req.headers.get('authorization'),'Bearer '+env.INTERNAL_SECRET)||!env.INTERNAL_SECRET)return json({error:'unauthorized'},403);
    try{const r=await query(env.DB,'SELECT e.trade_date,e.answer FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1 AND e.kind=?','adaptive').first();
      return json({...(r?.answer?.startsWith('台股 AI V4.0｜D組獨立版')?{d5:true}:{}),v62:!!r?.answer?.startsWith('台股 AI V6.2｜牛熊自適應盤後選股'),date:r?.trade_date||null,ready:!!r?.answer});
    }catch{return json({error:'unavailable'},503);}
  }
  if(path==='/internal/observation-check'&&req.method==='GET'){
    if(!eq(req.headers.get('authorization'),'Bearer '+env.INTERNAL_SECRET)||!env.INTERNAL_SECRET)return json({error:'unauthorized'},403);
    try{const top34=await command(env.DB,'/top34',now),top=await command(env.DB,'/top40',now),adaptive=await command(env.DB,'/top',now),hold49=await command(env.DB,'/hold49',now);
      return json({top34:top34.startsWith('台股 AI V3.4｜波段優質股排行')&&(/停利.*停損|沒有強訊號|暫無可驗證/.test(top34)),top:top.startsWith('台股 AI V4.0｜D組獨立版')||top.startsWith('台股 AI V4.0｜盤後動能前十名')&&(/停利啟動.*停損|無候選|尚未完整/.test(top)),adaptive:adaptive.startsWith('台股 AI V4.0｜D組獨立版')||(adaptive.startsWith('台股 AI V5.3｜牛熊自適應前十名')||adaptive.startsWith('台股 AI V6.2｜牛熊自適應盤後選股'))&&(/停利啟動.*停損|策略榜單暫停|尚無合格|沒有合格候選/.test(adaptive)),hold49Removed:hold49===HELP&&!HELP.includes('/hold49')});}catch{return json({error:'unavailable'},503);}
  }
  if(path==='/internal/members-check'&&req.method==='GET'){
    if(!eq(req.headers.get('authorization'),'Bearer '+env.INTERNAL_SECRET)||!env.INTERNAL_SECRET)return json({error:'unauthorized'},403);
    try{for(const table of ['v43_member','v43_invite','v43_member_watch','v43_member_alert'])await query(env.DB,'SELECT count(*) AS n FROM '+table).first();return json({inviteOnly:true,isolated:true});}catch{return json({ready:false},503);}
  }
  if(path==='/internal/watchlist'&&req.method==='GET'){
    if(!eq(req.headers.get('authorization'),'Bearer '+env.INTERNAL_SECRET)||!env.INTERNAL_SECRET)return json({error:'unauthorized'},403);
    try{return json({watchlist:await list(env.DB)});}catch{return json({error:'unavailable'},503);}
  }
  if(path!=='/telegram'||req.method!=='POST')return json({error:'not found'},404);
  if(!eq(req.headers.get('x-telegram-bot-api-secret-token'),env.WEBHOOK_SECRET))return json({error:'unauthorized'},403);
  let u;try{if(Number(req.headers.get('content-length'))>32768)return json({error:'too large'},413);const raw=await req.text();if(raw.length>32768)return json({error:'too large'},413);u=JSON.parse(raw);}catch{return json({error:'invalid'},400);}
  const chat=String(u?.message?.chat?.id),isOwner=chat===env.TELEGRAM_CHAT_ID;
  if(!/^[1-9]\d{0,15}$/.test(chat)||!owner(u,chat,now)||!Number.isSafeInteger(u.update_id)||u.update_id<0)return json({ok:true});
  const text=u.message.text.trim();
  const invited=/^\/start(?: invite_[a-f0-9]{32})?$/.test(text);
  if(!isOwner&&!invited&&!await member(env.DB,chat))return json({ok:true});
  // Reserve before replying or changing watchlist. Ambiguous Telegram delivery is not retried.
  try{const r=await query(env.DB,'INSERT OR IGNORE INTO v43_seen(update_id,received_at) VALUES(?,?)',u.update_id,now).run();if(!r.meta.changes)return json({ok:true});}catch{return json({error:'unavailable'},503);}
  let answer;try{
    const both=/^(?:\/stock\s+)?\d{4}$/.test(text);
    const clock=opts.now!==undefined?()=>now:Date.now;
    const access=await inviteCommand(env.DB,text,chat,isOwner,now);
    if(access!==null)answer=access;
    else if(!isOwner&&!await member(env.DB,chat))answer='此機器人採邀請制免費測試，請向管理員索取邀請連結。';
    else {
    const scope=isOwner?null:chat;
    if(text==='/resonance')answer=await resonance(now,fetcher);
    else {
    const live=await intradayCommand(env.DB,text,clock,fetcher,scope).catch(()=>'盤中查價或提醒狀態無法確認，可用 /alerts 查詢。');
    if(both)answer=live+'\n\n'+await command(env.DB,text,now,scope);
    else answer=live??await command(env.DB,text,now,scope);
    }
    if(isOwner&&['/start','/help'].includes(text))answer+='\n\n管理員：/invite 建立邀請；/members 會員；/revoke ID 撤銷；/cancelinvites 取消未用邀請。';
    else if(!isOwner&&['/start','/help'].includes(text))answer+='\n/stop 退出免費測試。';
    }
  }catch{answer='暫時無法處理，請重新輸入指令。';}
  try{await send(env,answer,fetcher,chat);}catch{/* never log credentials or private messages */}
  return json({ok:true});
}
export {handle,command,day,owner,resonance};
export default {
  fetch(req,env){return handle(req,env);},
  async scheduled(event,env){
    if(!['* 1-5 * * mon-fri','* 1-5 * * 2-6'].includes(event.cron.toLowerCase()))return;
    if(!/^[1-9]\d{0,15}$/.test(env.TELEGRAM_CHAT_ID)||!env.TELEGRAM_BOT_TOKEN)return;
    let failed=false;
    try{await checkAlerts(env.DB,text=>send(env,text,fetch));}catch{failed=true;}
    try{await checkAlerts(env.DB,(text,chat)=>send(env,text,fetch,chat),Date.now,fetch,true);}catch{failed=true;}
    try{await verifyFirstSession(env.DB,Date.now());}catch{failed=true;}
    if(failed)throw Error('Private price reminder could not complete');
  }
};


