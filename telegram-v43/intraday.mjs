import {GUEST_ALERT_CAP,member} from './members.mjs';
// Private, opt-in, one-shot alerts. No new public quote route, orders or changes to nightly strategies.
// TWSE MIS is a best-effort website feed. A missing trade is never replaced by a bid, ask or close.
const HOME='https://mis.twse.com.tw/';
const FEED=HOME+'stock/api/getStockInfo.jsp';
const MAX_AGE=90000, CAP=16;
const dbq=(db,q,...args)=>db.prepare(q).bind(...args);
const local=ms=>new Date(ms+8*3600000).toISOString();
const symbol=r=>r.ex+'_'+r.code+'.tw';
const decimal=x=>/^\d{1,7}(?:\.\d{1,4})?$/.test(String(x))&&Number(x)>0;
const amount=n=>n.toFixed(4).replace(/0{1,2}$/,'');
const signs={up:'≥',down:'≤'};
const market={tse:'上市',otc:'上櫃'};
export const guide='盤中查價 /price 2330\n自訂一次到價提醒（範例）\n/alert 2330 >= 100\n/alert 2330 <= 90\n/alerts 查看狀態\n/unalert 2330 取消該股提醒';
const caveat='台灣時間 09:00 至 13:25 前約每分鐘查一次。僅採用 90 秒內整股成交，可能延遲或漏掉短暫觸價。來源為證交所 MIS，無自動下單。';
export function inSession(ms){
  const d=new Date(ms+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();
  return d.getUTCDay()>=1&&d.getUTCDay()<=5&&m>=540&&m<805;
}
function matches(r,s){
  return r?.c===s.code&&r.ex===s.ex&&r.ch===s.code+'.tw'&&/^\d{4}$/.test(s.code)&&Object.hasOwn(market,s.ex);
}
export function parseTicks(body,stocks,now){
  const out=new Map();
  if(!inSession(now)||body?.rtcode!=='0000'||!Array.isArray(body.msgArray))return out;
  const date=local(now).slice(0,10),d=date.replaceAll('-','');
  if(body.queryTime?.sysDate&&body.queryTime.sysDate!==d)return out;
  for(const s of stocks){
    const rows=body.msgArray.filter(r=>matches(r,s));
    if(rows.length!==1)continue;
    const r=rows[0];
    if(r.d!==d||!/^\d{2}:[0-5]\d:[0-5]\d$/.test(r.t)||!/^\d{13}$/.test(r.tlong))continue;
    const at=Date.parse(date+'T'+r.t+'+08:00');
    if(!inSession(at)||at>now||now-at>MAX_AGE||Math.abs(Number(r.tlong)-at)>=1000)continue;
    if(!decimal(r.z)||!/^\d+$/.test(r.tv)||!(Number(r.tv)>0)||!/^\d+$/.test(r.v)||Number(r.v)<Number(r.tv))continue;
    // Drop suspect auction or suspended ticks and inconsistencies; do not infer a price from pz or y.
    if((r.ip!=null&&String(r.ip)!=='0')||(r.ts!=null&&String(r.ts)!=='0'))continue;
    const price=Number(r.z);
    if(!decimal(r.h)||!decimal(r.l)||price<Number(r.l)||price>Number(r.h))continue;
    out.set(s.code,{code:s.code,ex:s.ex,at,price,when:date+' '+r.t});
  }
  return out;
}
async function fetchTicks(stocks,fetcher,info={}){
  if(!stocks.length||stocks.length>CAP||stocks.some(s=>!/^\d{4}$/.test(s.code)||!Object.hasOwn(market,s.ex)))return null;
  try{
    const url=FEED+'?ex_ch='+stocks.map(symbol).join('%7C')+'&json=1&delay=0';
    const res=await fetcher(url,{redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(5500)});
    info.http=res.status;
    if(!res.ok||Number(res.headers?.get('content-length'))>200000)return null;
    const text=await res.text();
    if(text.length>200000)return null;
    info.kind=/^\s*[{]/.test(text)?'json':/^\s*</.test(text)?'markup':'other';
    const data=JSON.parse(text);
    info.rc=/^\d{4}$/.test(data?.rtcode)?String(data.rtcode):'other';
    info.rows=Array.isArray(data?.msgArray)?data.msgArray.length:null;
    return data;
  }catch(e){
    info.error=['AbortError','TimeoutError','SyntaxError','TypeError'].includes(e.name)?e.name:'unavailable';
    return null;
  }
}
// Authenticated, non-price diagnostic. Uses only two fixed test symbols, never the private watchlist.
export async function probe(fetcher){
  const stocks=[{code:'2330',ex:'tse'},{code:'6488',ex:'otc'}];
  const info={};
  const body=await fetchTicks(stocks,fetcher,info);
  const shape=s=>body?.rtcode==='0000'&&Array.isArray(body.msgArray)&&body.msgArray.some(r=>matches(r,s)&&/^\d{8}$/.test(r.d));
  return {privateQuotes:true,info,tse:shape(stocks[0]),otc:shape(stocks[1]),fresh:parseTicks(body,stocks,Date.now()).size};
}
// Check the first live session privately; store only the outcome, never quote data.
// Stop on success or after the initial deployment window. No alerts are created by this check.
export async function verifyFirstSession(db,now,fetcher=fetch){
  const day=local(now).slice(0,10);
  if(day<'2026-12-28'||day>'2026-12-31'||!inSession(now)||!/^09:(05|15|45)$/.test(local(now).slice(11,16)))return;
  const old=await dbq(db,"SELECT value FROM v43_meta WHERE key='intraday_check'").first();
  if(old?.value?.endsWith('2/2'))return;
  const result=await probe(fetcher);
  const status='盤中來源實測 '+local(now).slice(0,16).replace('T',' ')+'｜有效成交 '+result.fresh+'/2';
  await dbq(db,"INSERT OR REPLACE INTO v43_meta(key,value) VALUES('intraday_check',?)",status).run();
}
async function listing(db,code,now){
  const row=await dbq(db,'SELECT b.answer,a.trade_date FROM v43_active a JOIN v43_answers b ON b.snapshot=a.snapshot WHERE a.id=1 AND b.code=?',code).first();
  const m=/^台股 AI V4\.2｜(上市|上櫃):(\d{4})(?:\s|$)/.exec(row?.answer);
  if(!m||m[2]!==code||!/^\d{4}-\d{2}-\d{2}$/.test(row.trade_date)||row.trade_date>local(now).slice(0,10))return null;
  return {code,ex:m[1]==='上市'?'tse':'otc'};
}
const describe=t=>market[t.ex]+' '+t.code+'｜'+amount(t.price)+' 元｜'+t.when+' 台灣時間';
async function quote(db,code,clock,fetcher){
  if(!inSession(clock()))return '盤中查價 '+code+'｜目前不在一般交易時段（09:00 至 13:25 前，排除收盤試撮）。';
  const s=await listing(db,code,clock());
  if(!s)return '無法確認 '+code+' 的上市櫃市場，暫停盤中查價。';
  const t=parseTicks(await fetchTicks([s],fetcher),[s],clock()).get(code);
  return t?'證交所 MIS 盤中成交（可能延遲）\n'+describe(t):'盤中查價 '+code+'｜未取得 90 秒內可驗證的成交。休市、無成交或行情中斷時不顯示舊價。\n'+HOME;
}
async function scheduleStatus(db){
  const status=await dbq(db,"SELECT value FROM v43_meta WHERE key='intraday_cron'").first();
  return status?.value==='enabled'?'排程已登記':'⚠️ 排程尚未確認，提醒可能無法送達';
}
async function list(db,chat=null){
  const {results}=await (chat?dbq(db,'SELECT * FROM v43_member_alert WHERE chat=? ORDER BY (hit_ms IS NOT NULL),hit_ms DESC,code,side LIMIT 30',chat):dbq(db,'SELECT * FROM v43_alert ORDER BY (hit_ms IS NOT NULL),hit_ms DESC,code,side LIMIT 30')).all();
  const lines=results.map(r=>r.code+' '+signs[r.side]+' '+amount(r.target)+' 元｜'+(r.hit_ms==null?'監看中':(r.accepted?'已送達 Telegram':'送出狀態待確認，不重送')+' '+local(r.hit_ms).slice(5,19).replace('T',' ')));
  const last=await dbq(db,"SELECT value FROM v43_meta WHERE key=?",chat?"member_intraday_last":"intraday_last").first();
  const health=await dbq(db,"SELECT value FROM v43_meta WHERE key='intraday_check'").first();
  return ['個人一次到價提醒｜'+await scheduleStatus(db),...(health?.value?[health.value]:[]),...lines,lines.length?'每股每方向一筆，新設定取代舊門檻。到價後需重新設定。列出監看中及最近觸價，共最多 30 筆。':'尚未設定提醒。',last?.value||'尚無排程查價紀錄。',guide,caveat].join('\n');
}
export async function intradayCommand(db,text,clock,fetcher,chat=null){
  const t=text.trim(),q=/^(?:\/price\s+|\/start\s+price_|\/stock\s+)?(\d{4})$/.exec(t);
  if(q)return quote(db,q[1],clock,fetcher);
  if(t==='/alerts')return list(db,chat);
  const rm=/^\/unalert\s+(\d{4})(?:\s+(>=|<=|≥|≤))?$/.exec(t);
  if(rm){
    const r=await (chat?(rm[2]?dbq(db,'DELETE FROM v43_member_alert WHERE chat=? AND code=? AND side=?',chat,rm[1],/^(>=|≥)$/.test(rm[2])?'up':'down'):dbq(db,'DELETE FROM v43_member_alert WHERE chat=? AND code=?',chat,rm[1])):rm[2]?dbq(db,'DELETE FROM v43_alert WHERE code=? AND side=?',rm[1],/^(>=|≥)$/.test(rm[2])?'up':'down'):dbq(db,'DELETE FROM v43_alert WHERE code=?',rm[1])).run();
    return r.meta.changes?'已取消 '+rm[1]+' 的指定到價提醒。盤後監控不變。':'找不到該提醒，可用 /alerts 查看。';
  }
  const a=/^\/alert\s+(\d{4})\s*(>=|<=|≥|≤)\s*(\d{1,7}(?:\.\d{1,4})?)$/.exec(t);
  if(!a||!decimal(a[3]))return /^\/(?:price|alerts?|unalert)(?:\s|$)/.test(t)?guide+'\n'+caveat:null;
  const [,code,op,raw]=a,side=/^(>=|≥)$/.test(op)?'up':'down',target=Number(raw);
  const s=await listing(db,code,clock());
  if(!s)return '找不到已驗證代號，沒有新增提醒。';
  const saved=await (chat?dbq(db,`INSERT INTO v43_member_alert(chat,code,ex,side,target,created_ms,revision)
    SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM v43_member WHERE chat=?)
    AND ((SELECT count(*) FROM v43_member_alert WHERE hit_ms IS NULL)<?
    OR EXISTS (SELECT 1 FROM v43_member_alert WHERE chat=? AND code=? AND side=? AND hit_ms IS NULL))
    ON CONFLICT(chat,code,side) DO UPDATE SET ex=excluded.ex,target=excluded.target,created_ms=excluded.created_ms,
    revision=excluded.revision,hit_ms=NULL,accepted=0`,chat,code,s.ex,side,target,clock(),crypto.randomUUID(),chat,GUEST_ALERT_CAP,chat,code,side):dbq(db,`INSERT INTO v43_alert(code,ex,side,target,created_ms,revision)
    SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM v43_alert WHERE hit_ms IS NULL)<?
    OR EXISTS (SELECT 1 FROM v43_alert WHERE code=? AND side=? AND hit_ms IS NULL)
    ON CONFLICT(code,side) DO UPDATE SET ex=excluded.ex,target=excluded.target,created_ms=excluded.created_ms,
    revision=excluded.revision,hit_ms=NULL,accepted=0`,code,s.ex,side,target,clock(),crypto.randomUUID(),CAP,code,side)).run();
  if(!saved.meta.changes)return (chat?'免費測試會員共享到價提醒容量 ':'監控上限 ')+CAP+' 筆，可用 /alerts 查詢，/unalert '+code+' 取消。';
  return ['已設定一次提醒｜'+code+' '+signs[side]+' '+amount(target)+' 元',await scheduleStatus(db),'設定後的新成交符合條件就通知一次。/alerts 查詢，/unalert '+code+' 取消。',caveat].join('\n');
}
// A lease is the alert revision itself. Reconfiguration, cancellation and overlapping cron jobs
// cannot reserve the same one-shot alert. Unknown Telegram delivery is not replayed.
export async function checkAlerts(db,send,clock=Date.now,fetcher=fetch,guests=false){
  if(!inSession(clock()))return;
  const table=guests?'v43_member_alert':'v43_alert';
  const rows=(await dbq(db,`SELECT r.*,b.answer FROM ${table} r ${guests?'JOIN v43_member m ON m.chat=r.chat':''} JOIN v43_active a ON a.id=1
    JOIN v43_answers b ON b.snapshot=a.snapshot AND b.code=r.code WHERE r.hit_ms IS NULL LIMIT 16`).all()).results
    .filter(r=>r.answer.startsWith('台股 AI V4.2｜'+market[r.ex]+':'+r.code+' '));
  if(!rows.length)return;
  const stocks=[...new Map(rows.map(r=>[r.code,{code:r.code,ex:r.ex}])).values()];
  const body=await fetchTicks(stocks,fetcher),now=clock(),ticks=parseTicks(body,stocks,now);
  const status='上次排程 '+local(now).slice(0,19).replace('T',' ')+'｜取得有效成交 '+ticks.size+'/'+stocks.length+' 檔。';
  await dbq(db,"INSERT OR REPLACE INTO v43_meta(key,value) VALUES(?,?)",guests?"member_intraday_last":"intraday_last",guests?"會員排程最近檢查 "+local(now).slice(0,19).replace("T"," "):status).run();
  const hits=[];
  for(const r of rows){
    const tick=ticks.get(r.code);
    if(!tick||tick.at<r.created_ms||!inSession(clock())||clock()-tick.at>MAX_AGE)continue;
    if(!(r.side==='up'?tick.price>=r.target:tick.price<=r.target))continue;
    const lock=await dbq(db,'UPDATE '+table+' SET hit_ms=? WHERE revision=? AND hit_ms IS NULL',tick.at,r.revision).run();
    if(lock.meta.changes===1)hits.push({r,tick});
  }
  if(!hits.length)return;
  const fresh=hits.filter(x=>inSession(clock())&&clock()-x.tick.at<=MAX_AGE);
  // An expired quote before transmission has no uncertain delivery, so release that reservation.
  const expired=hits.filter(x=>!fresh.includes(x));
  if(expired.length)await db.batch(expired.map(({r})=>dbq(db,'UPDATE '+table+' SET hit_ms=NULL WHERE revision=? AND accepted=0',r.revision)));
  if(!fresh.length)return;
  const groups=new Map();
  for(const x of fresh){const key=guests?x.r.chat:'';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(x);}
  for(const [chat,group] of groups){
    if(guests&&!await member(db,chat))continue;
    const liveGroup=group.filter(x=>inSession(clock())&&clock()-x.tick.at<=MAX_AGE);
    const expiredGroup=group.filter(x=>!liveGroup.includes(x));
    if(expiredGroup.length)await db.batch(expiredGroup.map(({r})=>dbq(db,'UPDATE '+table+' SET hit_ms=NULL WHERE revision=? AND accepted=0',r.revision)));
    if(!liveGroup.length)continue;
    const items=liveGroup.map(({r,tick})=>describe(tick)+'\n自訂條件 '+signs[r.side]+' '+amount(r.target)+' 元');
    try{
      const message=['台股到價提醒｜證交所 MIS',...items,'僅為自訂價位提醒，可能延遲。無自動下單。/alerts 查看狀態。'].join('\n');
      if(guests)await send(message,chat);else await send(message);
      await db.batch(liveGroup.map(({r})=>dbq(db,'UPDATE '+table+' SET accepted=1 WHERE revision=?',r.revision)));
    }catch(e){if(!guests)throw e;/* uncertain send, do not retry or block other guests */}
  }
}
