'use strict';
// Run only in trusted main-branch Actions. Never print credentials, private state, API response bodies or URLs.
const fs=require('node:fs'),crypto=require('node:crypto');
const Q=require('../telegram-v42/query.cjs'),S=require('../telegram-v42/state.cjs'),V=require('../telegram-v41/notify.cjs'),B=require('./bridge.cjs');
const {renderCalendar}=require('./calendar.mjs');
const O=require('./observations.cjs'),A=require('./adaptive.cjs'),N=require('./v62.cjs'),D5=require('./d5.cjs');
const NAME='ai-stock-tw-telegram-v43';
const {MEMBER_SCHEMA}=require('./members.mjs');
const SCHEMA=[
 ...MEMBER_SCHEMA,
 "CREATE TABLE IF NOT EXISTS v43_alert(code TEXT NOT NULL,ex TEXT NOT NULL CHECK(ex IN ('tse','otc')),side TEXT NOT NULL CHECK(side IN ('up','down')),target REAL NOT NULL CHECK(target>0),created_ms INTEGER NOT NULL,revision TEXT NOT NULL UNIQUE,hit_ms INTEGER,accepted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(code,side))",
 'CREATE TABLE IF NOT EXISTS v43_answers(snapshot TEXT NOT NULL,code TEXT NOT NULL,answer TEXT NOT NULL,PRIMARY KEY(snapshot,code))',
 'CREATE TABLE IF NOT EXISTS v43_active(id INTEGER PRIMARY KEY CHECK(id=1),snapshot TEXT NOT NULL,trade_date TEXT NOT NULL,generated_at TEXT NOT NULL,status TEXT NOT NULL,top TEXT NOT NULL,row_count INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS v43_extra(snapshot TEXT NOT NULL,kind TEXT NOT NULL,trade_date TEXT,answer TEXT NOT NULL,PRIMARY KEY(snapshot,kind))',
 'CREATE TABLE IF NOT EXISTS v43_watch(code TEXT NOT NULL,mode TEXT NOT NULL,PRIMARY KEY(code,mode))',
 'CREATE TABLE IF NOT EXISTS v43_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS v43_seen(update_id INTEGER PRIMARY KEY,received_at INTEGER NOT NULL)'
];
const stmt=(sql,...params)=>({sql,params:params.map(String)});
// Reflect the exact V4.0 website ranking (default A group), not the V4.1 alert gate.
function momentumTop(v,today){
  const unavailable='台股 AI V4.0｜盤後動能前十名\nV4.0 盤後動能資料尚未完整，請稍後再試。';
  const num=Number.isFinite, pct=n=>(n*100).toFixed(2)+'%';
  if(v?.engineVersion!==40||v.complete!==true||!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||v.date>today||!Number.isInteger(v.total)||v.total<=0||!num(v.breadth)||v.breadth<0||v.breadth>1||!Array.isArray(v.picks)||v.picks.length>10)return unavailable;
  const seen=new Set();
  if(v.picks.some(p=>{if(!p||!/^(上市|上櫃):\d{4}$/.test(p.id)||seen.has(p.id)||typeof p.name!=='string'||!p.name.trim()||!num(p.p)||p.p<=0||!num(p.mom)||!num(p.normal)||p.normal<0||p.normal>0.03)return true;seen.add(p.id);return false;}))return unavailable;
  const clean=s=>s.replace(/[\r\n\t\u0000-\u001f]/g,' ').slice(0,40);
  const lines=['台股 AI V4.0｜盤後動能前十名',v.date+'｜'+v.total+' 檔｜廣度 '+pct(v.breadth),'A 組｜單檔最高 3%'];
  for(const [i,p] of v.picks.entries()){
    lines.push('',(i+1)+'. '+p.id+' '+clean(p.name)+'｜'+p.p.toFixed(2)+' 元','動能 '+pct(p.mom)+'｜新倉上限 '+pct(p.normal));
    const expected=p.p-Math.max(.03*p.p,Math.min(.12*p.p,2*p.atr));
    const valid=num(p.atr)&&p.atr>0&&num(p.stop)&&Math.abs(p.stop-expected)<1e-6;
    lines.push('停利啟動 '+(p.p*1.10).toFixed(2)+' 元｜停損 '+(valid?p.stop.toFixed(2)+' 元':'資料不足'), '啟動時移動停利線 '+(p.p*1.10*.92).toFixed(2)+' 元');
  }
  if(!v.picks.length)lines.push('無候選資料');
  lines.push('','V4.0 A 組排名；價位為原 B/E 組 ATR 停損與 C/E 組移動停利參考，非 A 組新增交易規則。停利啟動後為最高收盤價的92%，非固定賣出價。以收盤試算，實際進場價重算；非即時行情、不下單。');
  return lines.join('\n');
}
function buildSnapshot(data,today,minimum=500){
  const v=data.v33;
  if(v?.engineVersion!==33||v.complete!==true||!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||v.date>today||!Array.isArray(v.rows))throw Error('V4.3 V3.3 行情快照未驗證');
  const codes=v.rows.filter(r=>/^(上市|上櫃):\d{4}$/.test(r?.id)).map(r=>r.id.slice(-4));
  const count=new Map();for(const c of codes)count.set(c,(count.get(c)||0)+1);const unique=[...count].filter(([,n])=>n===1).map(([c])=>c);
  if(unique.length<minimum)throw Error('V4.3 市場資料覆蓋不足；保留原有快照');
  const native=Object.hasOwn(data,'d5');
  let adaptive=native?D5.build(data.d5,data.d5Status,today,v.date,v):Object.hasOwn(data,'v62')?N.build(data.v62,data.v62Status,today,v.date):A.build(data.research,data.researchStatus,data.market,today,v.date);
  const replay=!native&&v.date>=N.REPLAY_DATE?N.replay(data.v62Replay,today):null;
  // A repaired close may advance /top, but it must never displace a newer report.
  if(replay&&(!adaptive.date||adaptive.date<replay.date))adaptive=replay;
  const cal=native?D5.calendar(data.d5,adaptive):null;
  if(native&&adaptive.verified&&!cal)throw Error('V4.3 每張制日曆未驗證，保留原快照');
  return {id:crypto.randomUUID(),date:v.date,at:new Date().toISOString(),rows:unique.map(code=>({code,answer:Q.quote(data,today,code)+(native?D5.stockNote(adaptive.verified?data.d5:null,code,v):'')})),status:Q.status(data,today,[]),top:native?adaptive.answer:momentumTop(data.v40,today),extras:{top34:O.qualityTop(data.v34,today,v.date,data.v30),adaptive,...(cal?{calendar:cal}:{})},replay};
}
function cloud(e,fetcher=fetch){
  if(!/^[a-f0-9]{32}$/i.test(e.CLOUDFLARE_ACCOUNT_ID||''))throw Error('V4.3 Cloudflare Account ID 格式錯誤');
  const base='https://api.cloudflare.com/client/v4/accounts/'+e.CLOUDFLARE_ACCOUNT_ID;
  return async(method,path,payload)=>{
    let r,j;try{r=await fetcher(base+path,{method,headers:{authorization:'Bearer '+e.CLOUDFLARE_API_TOKEN,...(payload instanceof FormData?{}:{'content-type':'application/json'})},...(payload===undefined?{}:{body:payload instanceof FormData?payload:JSON.stringify(payload)}),signal:AbortSignal.timeout(45000)});j=await r.json();}
    catch{throw Error('V4.3 Cloudflare 連線失敗；請重試部署');}
    if(!r.ok||j?.success!==true)throw Error('V4.3 Cloudflare API 失敗（HTTP '+r.status+'）；請確認免費 Workers 已啟用及 Token 權限');
    return j.result;
  };
}
async function database(api,create){
  const r=await api('GET','/d1/database?name='+NAME);
  if(!Array.isArray(r))throw Error('V4.3 無法確認 D1 清單');
  let d=r.find(x=>x.name===NAME);
  if(!d&&create)d=await api('POST','/d1/database',{name:NAME});
  if(!/^[a-f0-9-]{36}$/i.test(d?.uuid||''))throw Error('V4.3 D1 未建立');
  return d.uuid;
}
function sqlClient(api,id){return async(batch)=>{
  const r=await api('POST','/d1/database/'+id+'/query',{batch});
  if(!Array.isArray(r)||r.length!==batch.length||r.some(x=>x.success!==true))throw Error('V4.3 D1 查詢失敗；不切換行情快照');
  return r;
};}
async function syncSnapshot(sql,s){
  for(let i=0;i<s.rows.length;i+=25)await sql(s.rows.slice(i,i+25).map(r=>stmt('INSERT INTO v43_answers(snapshot,code,answer) VALUES(?,?,?)',s.id,r.code,r.answer)));
  const check=await sql([stmt('SELECT count(*) AS n FROM v43_answers WHERE snapshot=?',s.id)]);
  if(check[0]?.results?.[0]?.n!==s.rows.length)throw Error('V4.3 快照筆數未驗證');
  for(const [kind,extra] of Object.entries(s.extras||{})){
    const x=extra;
    await sql([stmt('INSERT INTO v43_extra(snapshot,kind,trade_date,answer) VALUES(?,?,?,?)',s.id,kind,x.date||'',x.answer)]);
  }
  await sql([stmt(`INSERT INTO v43_active(id,snapshot,trade_date,generated_at,status,top,row_count)
    VALUES(1,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot,
    trade_date=excluded.trade_date,generated_at=excluded.generated_at,status=excluded.status,
    top=excluded.top,row_count=excluded.row_count
    WHERE excluded.trade_date>=v43_active.trade_date AND excluded.generated_at>=v43_active.generated_at
    AND NOT EXISTS (SELECT 1 FROM v43_extra e WHERE e.snapshot=v43_active.snapshot
      AND e.kind='adaptive' AND e.trade_date>?)`,s.id,s.date,s.at,s.status,s.top,s.rows.length,s.extras?.adaptive?.date||'')]);
  await sql([stmt('DELETE FROM v43_answers WHERE snapshot<>(SELECT snapshot FROM v43_active WHERE id=1)'),stmt('DELETE FROM v43_extra WHERE snapshot<>(SELECT snapshot FROM v43_active WHERE id=1)'),stmt('DELETE FROM v43_seen WHERE received_at<?',Date.now()-7*86400000)]);
}
async function migrate(sql,e,refresh=false){
  const baseline=S.parseList(e.TELEGRAM_WATCHLIST||'');
  const check=await sql([stmt("SELECT value FROM v43_meta WHERE key='initialized'")]);
  const initialized=check[0]?.results?.length>0;
  const copy=refresh||!initialized;
  const list=copy?S.effectiveList(S.open(e).state,e.TELEGRAM_WATCHLIST||''):[];
  await sql([...(copy?[stmt('DELETE FROM v43_watch'),...list.map(x=>stmt('INSERT OR IGNORE INTO v43_watch(code,mode) VALUES(?,?)',x.slice(0,4),x.slice(5)))]:[]),stmt("INSERT OR REPLACE INTO v43_meta(key,value) VALUES('baseline',?)",JSON.stringify(baseline)),stmt("INSERT OR IGNORE INTO v43_meta(key,value) VALUES('initialized','1')")]);
}
// The incident receipt survives ordinary daily notices rolling forward. Both
// channels reserve the same key before sending. Ambiguous sends stay reserved.
const receiptKey='v62_notice:'+N.REPLAY_DATE;
async function claimIncident(sql,snapshot,kind){
  const value=JSON.stringify({date:N.REPLAY_DATE,kind,status:'reserved'});
  const claim=await sql([stmt('INSERT OR IGNORE INTO v43_meta(key,value) SELECT ?,? WHERE EXISTS (SELECT 1 FROM v43_active WHERE id=1 AND snapshot=?)',receiptKey,value,snapshot.id)]);
  if(Number(claim[0]?.meta?.changes)!==1)return false;
  const previous=await sql([stmt('SELECT value FROM v43_meta WHERE key=?','v62_notice')]);
  const raw=previous[0]?.results?.[0]?.value;
  if(!raw)return true;
  try{return JSON.parse(raw).date!==N.REPLAY_DATE;}catch{return false;}
}
async function notifyReplay(sql,snapshot,tg,e,today=V.taipei()){
  const r=snapshot.replay;
  if(r?.version!=='6.2'||r.date!==N.REPLAY_DATE||r.verified!==true||r.fresh!==false||
     !(r.date<today&&r.date<=snapshot.date&&r.date<=snapshot.extras?.adaptive?.date))return false;
  if(!await claimIncident(sql,snapshot,'replay')){
    console.log('V6.2 補發已預約、處理過或快照已切換，略過 '+r.date);
    return false;
  }
  const text='【補發】'+r.date+' 盤後選股｜歷史觀察，非今日訊號\n'+r.answer;
  try{
    await tg('sendMessage',{chat_id:e.TELEGRAM_CHAT_ID,text});
    console.log('V6.2 補發 Telegram accepted '+r.date);
    await sql([stmt("UPDATE v43_meta SET value=? WHERE key=?",JSON.stringify({date:r.date,kind:'replay',status:'sent'}),receiptKey)]);
    return true;
  }catch{
    console.log('V6.2 補發傳送或回執未確認，保留日期預約避免重複 '+r.date);
    return false;
  }
}
// Reserve a single fresh adaptive report per trading date before sending.
// Existing risk notifications and watchlists are independent; an ambiguous send is never replayed.
async function notifyAdaptive(sql,snapshot,tg,e,today=V.taipei()){
  const x=snapshot.extras?.adaptive;
  if(!x?.fresh||x.date!==snapshot.date||x.date!==today){console.log('自適應推播：等待當日已驗證資料');return false;}
  const key=x.strategyId==='D5_NATIVE'?'d5_native_notice':x.version==='6.2'?'v62_notice':'adaptive_notice';
  const active=await sql([stmt('SELECT snapshot FROM v43_active WHERE id=1')]);
  if(active[0]?.results?.[0]?.snapshot!==snapshot.id)return false;
  const previous=await sql([stmt('SELECT value FROM v43_meta WHERE key=?',key)]);
  let prior=null;try{prior=JSON.parse(previous[0]?.results?.[0]?.value||'null');}catch{}
  if(prior?.date>=x.date)return false;
  if(x.version==='6.2'&&x.date===N.REPLAY_DATE&&!await claimIncident(sql,snapshot,'daily'))return false;
  const state={date:x.date,group:x.group,state:x.state,rows:x.rows,status:'reserved'};
  const reserve=await sql([stmt("INSERT INTO v43_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE json_extract(v43_meta.value,'$.date') < ?",key,JSON.stringify(state),x.date)]);
  if(Number(reserve[0]?.meta?.changes)!==1)return false;
  let msg=x.answer+(x.strategyId==='D5_NATIVE'?'':A.changes(prior,x));
  if(msg.length>3900)msg=x.answer+'\n\n榜單異動請查看網頁。';
  try{await tg('sendMessage',{chat_id:e.TELEGRAM_CHAT_ID,text:msg});
    state.status='sent';await sql([stmt("UPDATE v43_meta SET value=? WHERE key=? AND json_extract(value,'$.date')=?",JSON.stringify(state),key,x.date)]);console.log((x.strategyId==='D5_NATIVE'?'V4.0 D5':x.version==='6.2'?'V6.2':'V5.3')+' 盤後日報 Telegram accepted '+x.date);return true;
  }catch{console.log('自適應日報傳送未確認，保留日期預約避免重複');return false;}
}
async function verifyTop(sql,snapshot,origin,iSecret,fetcher=fetch){
  const expected=snapshot.extras.adaptive;
  const active=await sql([stmt("SELECT e.trade_date,e.answer FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1 AND a.snapshot=? AND e.kind='adaptive'",snapshot.id)]);
  const row=active[0]?.results?.[0];
  if(!row||row.trade_date!==(expected.date||'')||row.answer!==expected.answer)throw Error('V4.3 /top 快照內容驗證失敗，暫停推播');
  const response=await fetcher(origin+'/internal/v62-check',{headers:{authorization:'Bearer '+iSecret},signal:AbortSignal.timeout(10000),redirect:'error'});
  const x=await response.json();
  if(!response.ok||x.ready!==true||(expected.strategyId==='D5_NATIVE'?x.d5!==true:x.v62!==true)||x.date!==(expected.date||null))throw Error('V4.3 /top 日期驗證失敗，暫停推播');
  const c=snapshot.extras.calendar;
  if(c){
    const rs=await sql([stmt("SELECT e.trade_date,e.answer FROM v43_extra e JOIN v43_active a ON e.snapshot=a.snapshot WHERE a.id=1 AND a.snapshot=? AND e.kind='calendar'",snapshot.id)]),row=rs[0]?.results?.[0];
    if(row?.trade_date!==c.date||row.answer!==c.answer)throw Error('V4.3 每張制日曆快照驗證失敗');
    const res=await fetcher(origin+'/internal/calendar-check',{headers:{authorization:'Bearer '+iSecret},signal:AbortSignal.timeout(10000),redirect:'error'}),z=await res.json();
    if(!res.ok||z.date!==c.date||z.raw!==c.answer||z.answer!==renderCalendar(c.answer,null,z.today))throw Error('V4.3 每張制日曆只讀驗證失敗');
    console.log('V4.0 D5 /calendar 已核對同一份每張制日曆 '+c.date);
  }
  console.log('V6.2 /top 已核對快照與日期 '+(x.date||'無有效資料'));
}
// Each member has a separate risk state in D1. No chat IDs or watchlists are
// persisted to a public branch. Reserve before sending, never replay ambiguous sends.
async function notifyMembers(sql,snapshot,data,tg,e,today=V.taipei()){
  const [[active],members]=await (async()=>{const r=await sql([stmt('SELECT snapshot FROM v43_active WHERE id=1'),stmt('SELECT chat,joined_ms,state,daily_date FROM v43_member ORDER BY joined_ms LIMIT 5')]);return [r[0].results||[],r[1].results||[]];})();
  if(active?.snapshot!==snapshot.id)return;
  const x=snapshot.extras?.adaptive;
  for(const m of members){
    if(!/^[1-9]\d{0,15}$/.test(m.chat)||m.chat===e.TELEGRAM_CHAT_ID)continue;
    try{
      if(x?.fresh&&x.date===today&&snapshot.date===today&&m.daily_date<today){
        const reserve=await sql([stmt('UPDATE v43_member SET daily_date=? WHERE chat=? AND joined_ms=? AND daily_date<? AND EXISTS (SELECT 1 FROM v43_active WHERE id=1 AND snapshot=?)',today,m.chat,m.joined_ms,today,snapshot.id)]);
        if(Number(reserve[0]?.meta?.changes)===1){try{await tg('sendMessage',{chat_id:m.chat,text:x.answer.slice(0,3900)});}catch{/* uncertain, do not resend */}}
      }
      // Preserve private watchlist settings, but retire automatic legacy multi-version sell risk.
      if(x?.strategyId==='D5_NATIVE'||!V.validData(data,today))continue;
      const list=await sql([stmt('SELECT code,mode FROM v43_member_watch WHERE chat=? ORDER BY code,mode',m.chat)]);
      const watch=list[0]?.results||[];
      if(watch.length>50||watch.some(r=>!/^\d{4}$/.test(r.code)||!['short','swing','long60','long120'].includes(r.mode)))continue;
      const prev=m.state?V.checkState(JSON.parse(m.state)):V.emptyState();
      const p=V.plan(V.collect(data,today,watch),prev,today,e.TELEGRAM_BOT_TOKEN+':'+m.chat);
      if(!p)continue;
      let old=m.state;
      const reserve={version:1,date:today,active:{...prev.active},sent:{...p.final.sent}};
      const save=async state=>{
        const value=JSON.stringify(state);
        const r=await sql([stmt('UPDATE v43_member SET state=? WHERE chat=? AND joined_ms=? AND state=?',value,m.chat,m.joined_ms,old)]);
        if(Number(r[0]?.meta?.changes)!==1)return false;
        old=value;return true;
      };
      let current=true;
      for(const batch of V.batches(p.events,today)){
        for(const ev of batch.events){reserve.sent[ev.hash]=ev.level;reserve.active[ev.hash]=Math.max(reserve.active[ev.hash]||0,ev.level);}
        if(!await save(reserve)){current=false;break;}
        try{await tg('sendMessage',{chat_id:m.chat,text:batch.text});}catch{/* uncertain, preserve reservation */}
      }
      p.final.sent={...reserve.sent};
      if(current&&JSON.stringify(p.final)!==old)await save(p.final);
    }catch{/* isolate a broken or revoked member; never log private data */}
  }
}
async function deliver(sql,snapshot,tg,e,origin,iSecret,data){
  await verifyTop(sql,snapshot,origin,iSecret);
  const health=await sql([stmt("SELECT value FROM v43_meta WHERE key='intraday_check'")]);
  const value=health[0]?.results?.[0]?.value;
  if(typeof value==='string'&&/^盤中來源實測 [0-9: -]+｜有效成交 [012]\/2$/.test(value))console.log(value);
  await notifyReplay(sql,snapshot,tg,e);
  await notifyAdaptive(sql,snapshot,tg,e);
  if(data)await notifyMembers(sql,snapshot,data,tg,e);
}
// Preserve any triggers already installed and keep price alerts independent of nightly delivery.
// One Worker trigger, Taipei weekdays; the Worker further checks session and the actual trade date.
async function registerPriceAlerts(api,sql,origin,secret,fetcher=fetch){
  const path='/workers/scripts/'+NAME+'/schedules',cron='* 1-5 * * mon-fri';
  const get=async()=>{
    const rows=(await api('GET',path))?.schedules;
    if(!Array.isArray(rows)||rows.some(x=>typeof x?.cron!=='string'||!x.cron.trim()))throw Error('invalid schedules');
    return rows.map(({cron})=>({cron}));
  };
  const found=rows=>rows.some(x=>x.cron.toLowerCase()===cron||x.cron==='* 1-5 * * 2-6');
  let enabled=false;
  try{
    const existing=await get();
    if(!found(existing))await api('PUT',path,[...existing,{cron}]);
    enabled=found(await get());
  }catch{/* The account might not permit another trigger. Never remove an existing one. */}
  console.log(enabled?'Private intraday Cron registered and verified':'::warning::Private intraday Cron not verified');
  try{await sql([stmt("INSERT OR REPLACE INTO v43_meta(key,value) VALUES('intraday_cron',?)",enabled?'enabled':'unknown')]);}catch{console.log('::warning::Intraday Cron status not saved');}
  try{
    const res=await fetcher(origin+'/internal/intraday-check',{headers:{authorization:'Bearer '+secret},signal:AbortSignal.timeout(10000),redirect:'error'});
    const x=await res.json();
    if(!res.ok||x.privateQuotes!==true||x.alerts!==true)throw Error('probe');
    console.log('Private intraday route active and /alerts checked. MIS response shape only '+JSON.stringify({tse:x.tse===true,otc:x.otc===true,fresh:x.fresh===2}));
    console.log('MIS transport, no prices or account data',JSON.stringify(x.info||{}));
    if(!x.tse||!x.otc)console.log('::warning::MIS reachability not confirmed. Do not assume live quotes.');
  }catch{console.log('::warning::Private intraday probe not verified');}
}
async function run(mode,e=process.env){
  if(!['deploy','sync'].includes(mode))throw Error('V4.3 部署模式錯誤');
  if(!e.CLOUDFLARE_API_TOKEN||!e.CLOUDFLARE_ACCOUNT_ID||!e.TELEGRAM_BOT_TOKEN||!e.TELEGRAM_CHAT_ID){
    if(mode==='sync'){console.log('V4.3 尚未授權；跳過同步，原通知與查詢維持');return;}
    throw Error('V4.3 缺少 Cloudflare 或 Telegram Repository Secrets');
  }
  if(!/^[1-9]\d{0,15}$/.test(e.TELEGRAM_CHAT_ID))throw Error('V4.3 TELEGRAM_CHAT_ID 無效');
  const tg=V.botApi(e.TELEGRAM_BOT_TOKEN),info=await tg('getWebhookInfo',{});
  if(typeof info?.url!=='string')throw Error('V4.3 無法確認 Webhook 狀態');
  if(mode==='sync'&&!info.url){console.log('V4.3 未切換 Webhook；不自動部署');return;}
  if(info.url)B.workerURL(info.url);
  const api=cloud(e);
  // No automatic paid upgrade or account-wide configuration change.
  const sub=await api('GET','/workers/subdomain');
  if(!/^[a-z0-9-]+$/.test(sub?.subdomain||''))throw Error('V4.3 請先在 Cloudflare Workers & Pages 免費方案建立 workers.dev 子網域');
  const origin='https://'+NAME+'.'+sub.subdomain+'.workers.dev',url=origin+'/telegram';
  if(info.url&&info.url!==url)throw Error('V4.3 已存在其他 Webhook；不覆寫');
  const data=Q.readData();
  try{data.v40=JSON.parse(fs.readFileSync('data/v40/live.json','utf8'));}catch{data.v40=null;}
  try{data.v34=JSON.parse(fs.readFileSync('data/v34/live.json','utf8'));}catch{data.v34=null;}
  for(const [key,file] of Object.entries({research:'latest.json',researchStatus:'status.json',market:'market.json'})){try{data[key]=JSON.parse(fs.readFileSync('data/research-web/'+file,'utf8'));}catch{data[key]=null;}}
  for(const [key,file] of Object.entries({v62:'latest.json',v62Status:'status.json'})){try{data[key]=JSON.parse(fs.readFileSync('data/v62/'+file,'utf8'));}catch{data[key]=null;}}
  for(const [key,file] of Object.entries({d5:'latest.json',d5Status:'status.json'})){try{data[key]=JSON.parse(fs.readFileSync('data/v40-d5/'+file,'utf8'));}catch{data[key]=null;}}
  const file='data/v62/replay/'+N.REPLAY_DATE+'.json';
  if(fs.existsSync(file)){
    try{data.v62Replay=JSON.parse(fs.readFileSync(file,'utf8'));}catch{data.v62Replay=null;}
    if(!N.replay(data.v62Replay,V.taipei()))console.log('V6.2 無有效歷史補發檔，略過補發');
  }
  const snapshot=buildSnapshot(data,V.taipei());
  const id=await database(api,mode==='deploy'),sql=sqlClient(api,id);
  await sql(SCHEMA.map(s=>stmt(s)));
  await migrate(sql,e,mode==='deploy'&&!info.url);
  await syncSnapshot(sql,snapshot);
  console.log('V4.3 已驗證並同步 '+snapshot.rows.length+' 檔盤後個股快照（'+snapshot.date+'）');
  if(mode==='sync'){await deliver(sql,snapshot,tg,e,origin,B.derive(e.TELEGRAM_BOT_TOKEN,'internal'),data);return;}
  const wSecret=B.derive(e.TELEGRAM_BOT_TOKEN,'webhook'),iSecret=B.derive(e.TELEGRAM_BOT_TOKEN,'internal');
  const metadata={main_module:'worker.mjs',compatibility_date:'2025-12-01',bindings:[{name:'DB',type:'d1',id},...Object.entries({TELEGRAM_BOT_TOKEN:e.TELEGRAM_BOT_TOKEN,TELEGRAM_CHAT_ID:e.TELEGRAM_CHAT_ID,WEBHOOK_SECRET:wSecret,INTERNAL_SECRET:iSecret}).map(([name,text])=>({name,type:'secret_text',text}))]};
  // Cloudflare upload metadata uses id for a D1 binding, not Wrangler's database_id.
  const form=new FormData();form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}),'metadata.json');form.append('worker.mjs',new Blob([fs.readFileSync(__dirname+'/worker.mjs')],{type:'application/javascript+module'}),'worker.mjs');
  form.append('intraday.mjs',new Blob([fs.readFileSync(__dirname+'/intraday.mjs')],{type:'application/javascript+module'}),'intraday.mjs');
  form.append('calendar.mjs',new Blob([fs.readFileSync(__dirname+'/calendar.mjs')],{type:'application/javascript+module'}),'calendar.mjs');
  form.append('members.mjs',new Blob([fs.readFileSync(__dirname+'/members.mjs')],{type:'application/javascript+module'}),'members.mjs');
  await api('PUT','/workers/scripts/'+NAME,form);
  await api('POST','/workers/scripts/'+NAME+'/subdomain',{enabled:true,previews_enabled:false});
  let ready=false;for(let i=0;i<6&&!ready;i++){try{const r=await fetch(origin+'/health',{signal:AbortSignal.timeout(10000),redirect:'error'});const j=await r.json();ready=r.ok&&j.version==='4.3'&&j.ready===true&&j.observationCommands===true;}catch{}if(!ready)await new Promise(r=>setTimeout(r,3000));}
  if(!ready)throw Error('V4.3 Worker 健康檢查未通過；保留原輪詢');
  const privateCheck=await fetch(origin+'/internal/watchlist',{headers:{authorization:'Bearer '+iSecret},signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!privateCheck.ok||!Array.isArray((await privateCheck.json()).watchlist))throw Error('V4.3 私人監控檢查失敗；不切換');
  // Newly uploaded workers can take time to propagate. Verify exact V6.2 route, active D1 date and retained legacy commands.
  let checked=false,lastChecks={};for(let i=0;i<8&&!checked;i++){
    try{
      const opts={headers:{authorization:'Bearer '+iSecret},signal:AbortSignal.timeout(10000),redirect:'error'};
      const exact=await fetch(origin+'/internal/v62-check',opts),x=await exact.json();
      const obs=await fetch(origin+'/internal/observation-check',opts),c=await obs.json();
      const mem=await fetch(origin+'/internal/members-check',opts),m=await mem.json();
      lastChecks={members:mem.ok&&m.inviteOnly===true&&m.isolated===true,d5:exact.ok&&x.d5===true,activeDate:x.date===(snapshot.extras.adaptive.date||null),legacyTop34:c.top34===true,legacyTop40:c.top===true,adaptive:c.adaptive===true,hold49Removed:c.hold49Removed===true};
      checked=obs.ok&&Object.values(lastChecks).every(Boolean);
    }catch{}
    if(!checked)await new Promise(r=>setTimeout(r,4000));
  }
  if(!checked){console.log('V4.0 D5 verification flags '+JSON.stringify(lastChecks));throw Error('V4.3 新觀察指令健康檢查未通過');}
  await verifyTop(sql,snapshot,origin,iSecret);
  console.log('V4.0 D5 /top title and active snapshot date verified');
  console.log('V4.3 /top 自適應、/top40 與 /top34 私人讀取測試通過；/hold49 已移除');
  const result=await tg('setWebhook',{url,secret_token:wSecret,allowed_updates:['message'],drop_pending_updates:false,max_connections:1});
  if(result!==true||(await tg('getWebhookInfo',{}))?.url!==url)throw Error('V4.3 Webhook 未驗證；請檢查部署');
  console.log('V4.3 Webhook 已確認；V4.2 輪詢自動略過');
  if(info.url&&e.NO_DEPLOY_PUSH!=='1')await deliver(sql,snapshot,tg,e,origin,iSecret,data);
  await registerPriceAlerts(api,sql,origin,iSecret);
  if(!info.url&&e.NO_DEPLOY_PUSH!=='1')await tg('sendMessage',{chat_id:e.TELEGRAM_CHAT_ID,text:'✅ V4.3 即時回覆 Webhook 已啟用。請輸入 /status、2356 或 /top 測試。行情為最新同步盤後資料，並非即時行情。此訊息不是股票訊號。'});
}
if(require.main===module)run(process.argv[2]||'deploy').catch(err=>{console.error(/^(V4\.3 |Telegram |TELEGRAM_|V4\.2 |觀察清單)/.test(err.message)?err.message:'V4.3 部署/同步失敗；請檢查設定');process.exitCode=1;});
module.exports={notifyMembers,registerPriceAlerts,SCHEMA,buildSnapshot,syncSnapshot,sqlClient,migrate,momentumTop,notifyAdaptive,notifyReplay,verifyTop};


