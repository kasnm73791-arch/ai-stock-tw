'use strict';
// Run only in trusted main-branch Actions. Never print credentials, private state, API response bodies or URLs.
const fs=require('node:fs'),crypto=require('node:crypto');
const Q=require('../telegram-v42/query.cjs'),S=require('../telegram-v42/state.cjs'),V=require('../telegram-v41/notify.cjs'),B=require('./bridge.cjs');
const O=require('./observations.cjs'),A=require('./adaptive.cjs'),N=require('./v62.cjs');
const NAME='ai-stock-tw-telegram-v43';
const SCHEMA=[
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
  return {id:crypto.randomUUID(),date:v.date,at:new Date().toISOString(),rows:unique.map(code=>({code,answer:Q.quote(data,today,code)})),status:Q.status(data,today,[]),top:momentumTop(data.v40,today),extras:{top34:O.qualityTop(data.v34,today,v.date,data.v30),adaptive:Object.hasOwn(data,'v62')?N.build(data.v62,data.v62Status,today,v.date):A.build(data.research,data.researchStatus,data.market,today,v.date)}};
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
  await sql([stmt('INSERT INTO v43_active(id,snapshot,trade_date,generated_at,status,top,row_count) VALUES(1,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot,trade_date=excluded.trade_date,generated_at=excluded.generated_at,status=excluded.status,top=excluded.top,row_count=excluded.row_count WHERE excluded.trade_date>=v43_active.trade_date AND excluded.generated_at>=v43_active.generated_at',s.id,s.date,s.at,s.status,s.top,s.rows.length)]);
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
// Reserve a single fresh adaptive report per trading date before sending.
// Existing risk notifications and watchlists are independent; an ambiguous send is never replayed.
async function notifyAdaptive(sql,snapshot,tg,e,today=V.taipei()){
  const x=snapshot.extras?.adaptive;
  if(!x?.fresh||x.date!==snapshot.date||x.date!==today){console.log('自適應推播：等待當日已驗證資料');return false;}
  const key=x.version==='6.2'?'v62_notice':'adaptive_notice';
  const active=await sql([stmt('SELECT snapshot FROM v43_active WHERE id=1')]);
  if(active[0]?.results?.[0]?.snapshot!==snapshot.id)return false;
  const previous=await sql([stmt('SELECT value FROM v43_meta WHERE key=?',key)]);
  let prior=null;try{prior=JSON.parse(previous[0]?.results?.[0]?.value||'null');}catch{}
  if(prior?.date>=x.date)return false;
  const state={date:x.date,group:x.group,state:x.state,rows:x.rows,status:'reserved'};
  const reserve=await sql([stmt("INSERT INTO v43_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE json_extract(v43_meta.value,'$.date') < ?",key,JSON.stringify(state),x.date)]);
  if(Number(reserve[0]?.meta?.changes)!==1)return false;
  let msg=x.answer+A.changes(prior,x);
  if(msg.length>3900)msg=x.answer+'\n\n榜單異動請查看網頁。';
  try{await tg('sendMessage',{chat_id:e.TELEGRAM_CHAT_ID,text:msg});
    state.status='sent';await sql([stmt("UPDATE v43_meta SET value=? WHERE key=? AND json_extract(value,'$.date')=?",JSON.stringify(state),key,x.date)]);console.log((x.version==='6.2'?'V6.2':'V5.3')+' 自適應日報 Telegram accepted '+x.date);return true;
  }catch{console.log('自適應日報傳送未確認，保留日期預約避免重複');return false;}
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
  const snapshot=buildSnapshot(data,V.taipei());
  const id=await database(api,mode==='deploy'),sql=sqlClient(api,id);
  await sql(SCHEMA.map(s=>stmt(s)));
  await migrate(sql,e,mode==='deploy'&&!info.url);
  await syncSnapshot(sql,snapshot);
  console.log('V4.3 已驗證並同步 '+snapshot.rows.length+' 檔盤後個股快照（'+snapshot.date+'）');
  if(mode==='sync'){await notifyAdaptive(sql,snapshot,tg,e);return;}
  const wSecret=B.derive(e.TELEGRAM_BOT_TOKEN,'webhook'),iSecret=B.derive(e.TELEGRAM_BOT_TOKEN,'internal');
  const metadata={main_module:'worker.mjs',compatibility_date:'2025-12-01',bindings:[{name:'DB',type:'d1',id},...Object.entries({TELEGRAM_BOT_TOKEN:e.TELEGRAM_BOT_TOKEN,TELEGRAM_CHAT_ID:e.TELEGRAM_CHAT_ID,WEBHOOK_SECRET:wSecret,INTERNAL_SECRET:iSecret}).map(([name,text])=>({name,type:'secret_text',text}))]};
  // Cloudflare upload metadata uses id for a D1 binding, not Wrangler's database_id.
  const form=new FormData();form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}),'metadata.json');form.append('worker.mjs',new Blob([fs.readFileSync(__dirname+'/worker.mjs')],{type:'application/javascript+module'}),'worker.mjs');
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
      lastChecks={v62:exact.ok&&x.v62===true,activeDate:x.date===(snapshot.extras.adaptive.date||null),legacyTop34:c.top34===true,legacyTop40:c.top===true,adaptive:c.adaptive===true,hold49Removed:c.hold49Removed===true};
      checked=obs.ok&&Object.values(lastChecks).every(Boolean);
    }catch{}
    if(!checked)await new Promise(r=>setTimeout(r,4000));
  }
  if(!checked){console.log('V6.2 verification flags '+JSON.stringify(lastChecks));throw Error('V4.3 新觀察指令健康檢查未通過');}
  console.log('V6.2 /top title and active snapshot date verified');
  console.log('V4.3 /top 自適應、/top40 與 /top34 私人讀取測試通過；/hold49 已移除');
  const result=await tg('setWebhook',{url,secret_token:wSecret,allowed_updates:['message'],drop_pending_updates:false,max_connections:1});
  if(result!==true||(await tg('getWebhookInfo',{}))?.url!==url)throw Error('V4.3 Webhook 未驗證；請檢查部署');
  console.log('V4.3 Webhook 已確認；V4.2 輪詢自動略過');
  if(info.url)await notifyAdaptive(sql,snapshot,tg,e);
  if(!info.url)await tg('sendMessage',{chat_id:e.TELEGRAM_CHAT_ID,text:'✅ V4.3 即時回覆 Webhook 已啟用。請輸入 /status、2356 或 /top 測試。行情為最新同步盤後資料，並非即時行情。此訊息不是股票訊號。'});
}
if(require.main===module)run(process.argv[2]||'deploy').catch(err=>{console.error(/^(V4\.3 |Telegram |TELEGRAM_|V4\.2 |觀察清單)/.test(err.message)?err.message:'V4.3 部署/同步失敗；請檢查設定');process.exitCode=1;});
module.exports={SCHEMA,buildSnapshot,syncSnapshot,sqlClient,migrate,momentumTop,notifyAdaptive};

