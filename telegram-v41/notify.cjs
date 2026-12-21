'use strict';
// V4.1 notification adapter only. Existing strategy and price engines are unchanged.
const fs = require('node:fs');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const MODES = {short:'短線',swing:'波段',long60:'長線60日',long120:'長線120日'};
const ONSET_MODES = ['short','swing'];
const STATE_REF = 'refs/heads/telegram-v41-state';
const STATE_FILE = 'state.json';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^(上市|上櫃):[0-9]{4}$/;
const HASH = /^[0-9a-f]{64}$/;
const taipei = (now=new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
function parseWatchlist(raw='') {
  const out = new Map();
  for(const item of raw.trim().split(/[\s,，;]+/).filter(Boolean)){
    const match = /^([0-9]{4})(?::(short|swing|long60|long120))?$/.exec(item);
    if(!match) throw new Error('TELEGRAM_WATCHLIST 格式錯誤；請用 2330:swing,4763:short');
    const mode=match[2]||'swing'; out.set(match[1]+':'+mode,{code:match[1],mode});
  }
  if(out.size>50) throw new Error('觀察清單最多 50 個股票/週期組合');
  return [...out.values()];
}
const finite = x=>typeof x==='number'&&Number.isFinite(x);
const priceOk = x=>finite(x)&&x>0;
const goodRow = r=>r&&ID.test(r.id)&&typeof r.name==='string'&&priceOk(r.p);
function validData(data,today) {
  if(!DATE.test(today)||!data) return false;
  const {v30,v33,v37}=data;
  return [[v30,30],[v33,33],[v37,37]].every(([v,n])=>v&&v.engineVersion===n&&v.complete===true&&v.date===today)
    &&v30.riskAsOf===today
    &&ONSET_MODES.every(m=>Array.isArray(v30.modes?.[m]?.rows))
    &&Array.isArray(v33.rows)&&v33.rows.length>0&&Array.isArray(v37.rows)
    &&v37.dataQuality?.officialCorporateActions===true;
}
const clean = (s,max=100)=>String(s??'').replace(/[\r\n\t\u0000-\u001f]/g,' ').slice(0,max);
function collect(data,today,watchlist){
  if(!validData(data,today))return {valid:false,events:[],unknown:[]};
  const {v30,v33,v37}=data, onset=new Map(), exits=[], unknown=[];
  const riskRows=new Map();
  for(const r of v33.rows)if(r&&ID.test(r.id)){
    const code=r.id.split(':')[1]; if(riskRows.has(code))riskRows.set(code,null);else riskRows.set(code,r);
  }
  const add=(r,m,level,score,reason,extra='')=>{
    if(!goodRow(r))return;
    // Never let an overlapping V3.3 sell risk conflict with an entry alert.
    const e=riskRows.get(r.id.split(':')[1])?.modes?.[m];
    if(!e||!['hold','watch'].includes(e.action)||!finite(e.coverage)||e.coverage<80||riskRows.get(r.id.split(':')[1])?.pending!==false)return;
    const key='onset:'+r.id+':'+m;
    const prev=onset.get(key);
    if(!prev||level>prev.level)onset.set(key,{key,type:'onset',level,id:r.id,name:r.name,mode:m,price:r.p,score,reason,extra});
  };
  for(const m of ONSET_MODES){
    for(const r of v30.modes[m].rows){
      if(!goodRow(r)||!['watch','confirm'].includes(r.stage)||r.officialRisk!=='green'||r.proxyRisk!=='green'||r.pending!==false||r.liquid!==true||!finite(r.score)||r.score<80||r.factors?.fund!==true||r.factors?.relative!==true)continue;
      if(r.stage==='watch')add(r,m,1,r.score,'整理待突破、基本面及相對強度通過、雙風控綠燈',priceOk(r.level)?'突破參考 '+r.level+' 元':'');
      if(r.stage==='confirm'&&r.v30Eligible===true&&r.entry===true)add(r,m,2,r.score,'V3.0 確認突破、雙風控綠燈');
    }
    for(const r of v37.rows){
      const s=r?.modes?.[m];
      if(goodRow(r)&&s?.tier==='strong'&&s.entry===true&&s.researchEntry===true&&s.officialVerified===true&&s.officialRisk==='green'&&s.proxyRisk==='green'&&finite(s.score))
        add(r,m,3,s.score,'V3.7 研究強訊號（尚未通過正式策略驗收）');
    }
  }
  for(const {code,mode} of watchlist){
    const r=riskRows.get(code), s=r?.modes?.[mode], key='exit:'+code+':'+mode;
    if(!goodRow(r)||!s||!finite(s.coverage)||s.coverage<80||!finite(s.risk)||!['hold','watch','reduce','exit'].includes(s.action)){
      unknown.push(key);continue;
    }
    if(['reduce','exit'].includes(s.action))exits.push({key,type:'exit',level:s.action==='exit'?2:1,id:r.id,name:r.name,mode,price:r.p,score:s.risk,reason:(Array.isArray(s.why)?s.why:[]).slice(0,3).map(x=>clean(x,60)).join('、')||'V3.3 風險分級'});
  }
  return {valid:true,events:[...exits,...onset.values()].sort((a,b)=>Number(b.type==='exit')-Number(a.type==='exit')||b.level-a.level||b.score-a.score||a.key.localeCompare(b.key)),unknown};
}
function emptyState(){return {version:1,date:'',active:{},sent:{}};}
function checkState(s){
  if(!s||s.version!==1||!(s.date===''||DATE.test(s.date)))throw new Error('通知狀態格式錯誤；停止推送');
  for(const k of ['active','sent']){
    if(!s[k]||Array.isArray(s[k])||typeof s[k]!=='object'||Object.keys(s[k]).length>5000||Object.entries(s[k]).some(([h,l])=>!HASH.test(h)||!Number.isInteger(l)||l<1||l>3))throw new Error('通知狀態格式錯誤；停止推送');
  }
  return s;
}
function plan(collected,state,today,secret){
  checkState(state);if(!collected.valid||state.date>today)return null;
  const h=k=>crypto.createHmac('sha256',secret).update(k).digest('hex');
  // No stock codes, watchlists or chat IDs are written to the state branch.
  const same=state.date===today, prior=state.active, sent=same?{...state.sent}:{};
  const active=same?{...prior}:{};
  const events=[];
  for(const k of collected.unknown){const hash=h(k);if(prior[hash])active[hash]=prior[hash];}
  for(const e of collected.events){
    const hash=h(e.key);
    if(e.level>Math.max(prior[hash]||0,sent[hash]||0))events.push({...e,hash});
    active[hash]=Math.max(active[hash]||0,e.level);
  }
  return {events,final:{version:1,date:today,active,sent}};
}
function line(e){
  const label=e.type==='exit'?(e.level===2?'🔴 賣出風險':'🟠 減碼風險'):['','🟡 起漲觀察','🟢 突破確認','🟢 起漲研究強訊號'][e.level];
  return label+'｜'+clean(e.id.split(':')[1],10)+' '+clean(e.name,30)+'（'+MODES[e.mode]+'）\n收盤 '+e.price+' 元｜'+(e.type==='exit'?'風險':'評分')+' '+e.score+'\n'+clean(e.reason,200)+(e.extra?'｜'+clean(e.extra):'');
}
function batches(events,date){
  const header='台股 AI V4.1｜'+date+' 盤後預警\n';
  const footer='\n\n僅為既有策略研究訊號，非成交價或下單指令。';
  let out=[], group=[],body='';
  for(const e of events){
    const l=line(e);
    if(group.length&&header.length+body.length+l.length+footer.length+2>3500){out.push({text:header+body+footer,events:group});group=[];body='';}
    body+=(body?'\n\n':'')+l;group.push(e);
  }
  if(group.length)out.push({text:header+body+footer,events:group});
  return out;
}
function git(args,input){try{return execFileSync('git',args,{input,encoding:'utf8',stdio:[input===undefined?'ignore':'pipe','pipe','pipe']}).trim();}catch{throw new Error('Git 通知狀態操作失敗；停止推送');}}
function stateStore(){
  const remote=git(['ls-remote','--heads','origin',STATE_REF]);
  let head=remote?remote.split(/\s+/)[0]:null,state=emptyState();
  if(head){
    if(!/^[a-f0-9]{40}$/.test(head))throw new Error('通知狀態 ref 錯誤');
    git(['fetch','--no-tags','origin',STATE_REF]);head=git(['rev-parse','FETCH_HEAD']);
    state=checkState(JSON.parse(git(['show',head+':'+STATE_FILE])));
  }
  return {state,save(s){
    checkState(s);const blob=git(['hash-object','-w','--stdin'],JSON.stringify(s)+'\n');
    const tree=git(['mktree'],'100644 blob '+blob+'\t'+STATE_FILE+'\n');
    const commit=git(['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit-tree',tree,...(head?['-p',head]:[])], 'V4.1 notification deduplication state\n');
    // Lease + fast-forward parent: never overwrite another run's state.
    git(['push','--force-with-lease='+STATE_REF+':'+(head||''),'origin',commit+':'+STATE_REF]);
    head=commit;
  }};
}
function botApi(token,fetcher=fetch){
  if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token))throw new Error('TELEGRAM_BOT_TOKEN 未設定或格式錯誤');
  return async(method,body)=>{
    let res,json;
    try{res=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});json=await res.json();}
    catch{throw new Error('Telegram 連線失敗或結果不明；不自動重送');}
    if(!res.ok||json?.ok!==true)throw new Error('Telegram API 失敗；檢查設定及機器人權限');
    return json.result;
  };
}
async function pair(api,code,now=Date.now()){
  if(!/^[A-Za-z0-9_-]{12,64}$/.test(code))throw new Error('TELEGRAM_PAIR_CODE 需 12–64 位英數字或 _ -');
  // Require a recent secret challenge in a private chat. Never print the chat ID or incoming messages.
  const updates=await api('getUpdates',{limit:100,timeout:0,allowed_updates:['message']});
  if(!Array.isArray(updates))throw new Error('無法讀取配對訊息');
  const matches=new Map();
  for(const update of updates){
    const m=update.message;
    if(m?.chat?.type==='private'&&Number.isSafeInteger(m.chat.id)&&m.chat.id>0&&m.text==='/start '+code&&finite(m.date)&&m.date*1000<=now+60000&&m.date*1000>=now-15*60*1000)matches.set(m.chat.id,update.update_id);
  }
  if(matches.size!==1)throw new Error('未找到唯一的近期私聊配對訊息；請重新發送 /start 配對碼');
  const [chat,updateId]=[...matches][0];
  await api('sendMessage',{chat_id:chat,text:'V4.1 私聊配對成功。請將下列 Chat ID 設為 GitHub Secret TELEGRAM_CHAT_ID：\n'+chat+'\n請勿公開；配對完成後可刪除 TELEGRAM_PAIR_CODE。'});
  if(Number.isSafeInteger(updateId))await api('getUpdates',{offset:updateId+1,limit:1,timeout:0,allowed_updates:['message']});
}
function readData(){return Object.fromEntries([30,33,37].map(n=>['v'+n,JSON.parse(fs.readFileSync('data/v'+n+'/live.json','utf8'))]));}
async function run(){
  const mode=process.argv[2]||'auto',e=process.env;
  if(!['pair','test','dry_run','auto'].includes(mode))throw new Error('未知模式');
  if(mode==='dry_run'){
    const c=collect(readData(),taipei(),[]);
    console.log(c.valid?'資料通過即日完整性檢查；起漲候選數 '+c.events.length+'（未推送）':'資料日期或完整性不符合；未推送');
    return;
  }
  if(mode==='auto'&&(!e.TELEGRAM_BOT_TOKEN||!e.TELEGRAM_CHAT_ID)){console.log('Telegram 尚未設定；跳過推送');return;}
  const api=botApi(e.TELEGRAM_BOT_TOKEN||'');
  if(mode==='pair'){await pair(api,e.TELEGRAM_PAIR_CODE||'');console.log('配對訊息已私下回覆');return;}
  if(!/^[1-9]\d{0,15}$/.test(e.TELEGRAM_CHAT_ID||''))throw new Error('TELEGRAM_CHAT_ID 需為正數私聊 ID');
  const chat=e.TELEGRAM_CHAT_ID;
  if(mode==='test'){await api('sendMessage',{chat_id:chat,text:'✅ 台股 AI V4.1 Telegram 通知測試成功。此訊息不是股票訊號。'});console.log('測試訊息已送出');return;}
  const today=taipei(), data=readData();
  if(!validData(data,today)){console.log('資料非今日、版本不符或完整性未通過；不推送、不變更狀態');return;}
  // V4.2 personal watchlist overrides the initial Secret only after owner commands.
  const watchlist=await require('../telegram-v43/bridge.cjs').watchlistForAlerts(e,api), c=collect(data,today,watchlist);
  if(!c.valid){console.log('資料非今日、版本不符或完整性未通過；不推送、不變更狀態');return;}
  const store=stateStore();
  const p=plan(c,store.state,today,e.TELEGRAM_BOT_TOKEN+':'+chat);
  if(!p){console.log('資料早於通知狀態；跳過');return;}
  // Reserve each batch BEFORE sending, preventing duplicate sends after ambiguous delivery/re-run.
  // A failed reserved batch is intentionally not retried: manual review rather than risk duplicates.
  const reserve={version:1,date:today,active:{...store.state.active},sent:{...p.final.sent}};
  for(const batch of batches(p.events,today)){
    for(const ev of batch.events){reserve.sent[ev.hash]=ev.level;reserve.active[ev.hash]=Math.max(reserve.active[ev.hash]||0,ev.level);}
    store.save(reserve);
    await api('sendMessage',{chat_id:chat,text:batch.text});
  }
  p.final.sent={...reserve.sent};
  if(JSON.stringify(p.final)!==JSON.stringify(store.state))store.save(p.final);
  console.log(p.events.length?'新增或升級預警已推送（不記錄個股內容）':'無新增預警；不推送');
}
if(require.main===module)run().catch(err=>{ // Never expose HTTP URLs, payloads, incoming messages, or secret values.
  const message=err instanceof SyntaxError?'通知資料 JSON 無效；停止推送':err.message;
  console.error(/^(TELEGRAM_|Telegram |Git |通知狀態|未找到|無法讀取|未知模式|觀察清單|V4\.[23] )/.test(message)?message:'通知執行失敗；停止推送，請檢查資料及設定');
  process.exitCode=1;
});
module.exports={parseWatchlist,taipei,validData,collect,emptyState,checkState,plan,batches,botApi,pair,stateStore};
