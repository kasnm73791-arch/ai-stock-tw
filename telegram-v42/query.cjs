'use strict';
// Read-only stock query + encrypted personal watchlist commands. No order execution.
const fs=require('node:fs');
const V41=require('../telegram-v41/notify.cjs');
const S=require('./state.cjs');
const MODES={short:'短線',swing:'波段',long60:'長線60日',long120:'長線120日'};
const STAGE={none:'無起漲訊號',base:'整理',watch:'起漲觀察',confirm:'突破確認',hot:'過熱',unknown:'資料不足'};
const TIER={strong:'研究強訊號',candidate:'候選',watch:'觀察',reject:'未達門檻'};
const RISK={green:'綠燈',yellow:'黃燈',orange:'橙燈',red:'紅燈',gray:'未確認',unknown:'未知'};
const ACTION={hold:'持有評估',watch:'風險觀察',reduce:'減碼風險',exit:'賣出風險',unknown:'未知'};
const DATE=/^\d{4}-\d{2}-\d{2}$/;const ID=/^(上市|上櫃):[0-9]{4}$/;
const num=x=>typeof x==='number'&&Number.isFinite(x);
const score=x=>num(x)?Math.round(x*10)/10+'/100':'未知';
const clean=(x,n=90)=>String(x??'').replace(/[\r\n\t\u0000-\u001f]/g,' ').slice(0,n);
const todayOf=now=>V41.taipei(new Date(now));
const complete=(d,n,today)=>d?.engineVersion===n&&d.complete===true&&typeof d.date==='string'&&DATE.test(d.date)&&d.date<=today;
const same=(d,n,date,today)=>complete(d,n,today)&&d.date===date;
function readData(){
  const out={};for(const n of [30,33,35,37]){
    try{out['v'+n]=JSON.parse(fs.readFileSync('data/v'+n+'/live.json','utf8'));}catch{out['v'+n]=null;}
  }return out;
}
function codeOf(r){return r&&ID.test(r.id)?r.id.split(':')[1]:null;}
function unique(rows,code){if(!Array.isArray(rows))return null;const hits=rows.filter(r=>codeOf(r)===code);return hits.length===1?hits[0]:null;}
function mainRows(data,today){return complete(data.v33,33,today)&&Array.isArray(data.v33.rows)?data.v33.rows:null;}
function quality(data,today){
  if(!V41.validData(data,today))return false;
  return true;
}
function sourceLine(data,n,today){
  const v=data['v'+n];return 'V3.'+(n-30)+' '+clean(v?.date||'無日期',10)+'｜'+(complete(v,n,today)?'完整':'未驗證');
}
function status(data,today,watchlist){
  const lines=['台股 AI V4.2｜系統狀態','查詢方式：最新盤後資料，非即時行情','台北日期：'+today,...[30,33,35,37].map(n=>sourceLine(data,n,today))];
  lines.push('公司行動完整性：'+(data.v37?.dataQuality?.officialCorporateActions===true?'通過':'未通過／未知'));
  const bad=Object.entries(data.v37?.dataQuality?.corporateActionStatus||{}).filter(([,v])=>v?.state!=='ok').map(([k])=>clean(k,30));
  if(bad.length)lines.push('公司行動來源異常：'+bad.join('、'));
  lines.push('當日自動預警資料門檻：'+(quality(data,today)?'通過（仍須訊號成立）':'未通過，停止發送股票訊號'));
  lines.push('個人監控：'+watchlist.length+' 組','免費輪詢版；排程可能延遲。');
  return lines.join('\n');
}
function quote(data,today,code){
  const rows=mainRows(data,today);
  if(!rows)return '個股查詢暫停：V3.3 資料缺漏、日期無效或不完整。請稍後使用 /status。';
  const r=unique(rows,code);if(!r)return '未在已驗證台股資料中找到 '+code+'，或該代號無法唯一辨識。';
  const date=data.v33.date, v30=same(data.v30,30,date,today)?data.v30:null,v35=same(data.v35,35,date,today)?unique(data.v35.rows,code):null,v37=same(data.v37,37,date,today)?unique(data.v37.rows,code):null;
  const gate=V41.validData(data,date);
  const onset=gate?V41.collect(data,date,[]).events.filter(e=>codeOf(e)===code):[];
  const lines=['台股 AI V4.2｜'+code+' '+clean(r.name,30),'行情日期 '+date+(date!==today?'（非今日；最近已載入盤後資料）':'（盤後，非即時）'),
    '收盤 '+(num(r.p)&&r.p>0?r.p+' 元':'未知'),
    '整體預警資料：'+(gate?'通過當期完整性與日期檢查':'未通過；下列僅為各資料源研究快照，不能作為已確認預警'),
    '起漲推播門檻：'+(gate?(onset.length?onset.map(x=>MODES[x.mode]+(['','觀察','突破','研究強'][x.level])).join('、'):'未達'):'暫不判定')];
  for(const m of Object.keys(MODES)){
    const a=unique(v30?.modes?.[m]?.rows,code), b=r.entry?.[m], rel=v35?.modes?.[m], st=v37?.modes?.[m], x=r.modes?.[m];
    const covered=num(x?.coverage)&&x.coverage>=80&&num(x?.risk);
    lines.push('',MODES[m]+'｜'+(STAGE[a?.stage??b?.stage]||'未知')+'｜'+(RISK[a?.officialRisk??b?.officialRisk]||'未知')+'/'+(RISK[a?.proxyRisk??b?.proxyRisk]||'未知')+'（官方/代理）');
    lines.push('起漲評分 '+score(a?.score)+'｜V3.5 綜合 '+score(rel?.score)+'｜相對強度 '+score(rel?.rsScore));
    if(num(st?.score))lines.push('V3.7 研究 '+score(st.score)+'｜'+(TIER[st.tier]||'未知'));
    lines.push('賣出風險 '+(covered?score(x.risk)+'｜'+(ACTION[x.action]||'未知'):'未知')+'｜資料覆蓋 '+(num(x?.coverage)?x.coverage+'%':'未知'));
    if(covered&&Array.isArray(x.why)&&x.why.length)lines.push('風險原因：'+x.why.slice(0,2).map(z=>clean(z,60)).join('、'));
  }
  lines.push('','分數缺漏不視為零分；研究訊號非下單指令。');
  return lines.join('\n');
}
function top(data,today){
  const date=data.v33?.date;
  if(!complete(data.v33,33,today)||!V41.validData(data,date))return '起漲排行榜暫停：資料日期不一致、官方公司行動資料或其他完整性門檻未通過。請輸入 /status。';
  const picks=V41.collect(data,date,[]).events.filter(x=>x.type==='onset').slice(0,10);
  const header=['台股 AI V4.2｜起漲預警排行榜',date+' 盤後'+(date!==today?'（非今日）':'')];
  if(!picks.length)return [...header,'目前沒有符合 V4.1 起漲推播門檻的股票，不強制湊數。'].join('\n');
  return [...header,...picks.map((p,i)=>String(i+1)+'. '+p.id.split(':')[1]+' '+clean(p.name,30)+'｜'+MODES[p.mode]+'｜'+['','觀察','突破確認','研究強訊號'][p.level]+' '+score(p.score)+'｜收盤 '+p.price+' 元'),'按訊號等級再按原策略分數排列；非獲利排名或交易建議。'].join('\n');
}
const HELP='台股 AI V4.2｜使用方式\n直接輸入 2356（股票代號）查詢訊號\n/top 起漲預警榜\n/watch 2356:swing 加入賣出監控（預設波段）\n/list 我的監控\n/remove 2356 移除該股全部週期\n/remove 2356:short 僅移除短線\n/status 行情與預警狀態\n/resetwatch 恢復 GitHub Secret 的初始清單\n週期：short、swing、long60、long120。此為免費盤後資料輪詢版，回覆可能延遲。';
function showList(list){return list.length?['個人賣出監控（'+list.length+' 組）',...list.map(x=>{const [code,m]=x.split(':');return code+'｜'+MODES[m];}),'清單僅供本人提醒，不代表實際交易。'].join('\n'):'目前沒有賣出監控。輸入 /watch 2356:swing 加入（格式示例）。';}
function command(text,state,raw,data,today){
  const s=S.check({...state}),list=S.effectiveList(s,raw),t=String(text??'').trim();
  const stock=/^(?:\/stock\s+)?(\d{4})$/.exec(t);
  if(stock)return {state:s,text:quote(data,today,stock[1])};
  if(t==='/top')return {state:s,text:top(data,today)};
  if(t==='/status')return {state:s,text:status(data,today,list)};
  if(t==='/list')return {state:s,text:showList(list)};
  if(t==='/resetwatch')return {state:{...s,watchlist:null},text:'已恢復 GitHub Secret 的初始清單。\n'+showList(S.parseList(raw))};
  const w=/^\/watch\s+(\d{4})(?::(short|swing|long60|long120))?$/.exec(t);
  if(w){
    if(!unique(mainRows(data,today),w[1]))return {state:s,text:'未找到已驗證的台股代號，未加入監控。'};
    const k=w[1]+':'+(w[2]||'swing');
    if(list.includes(k))return {state:s,text:'這檔股票及週期已在監控清單中。\n'+showList(list)};
    if(list.length>=50)return {state:s,text:'監控上限為 50 組；請先移除一組。'};
    const next=[...list,k].sort();
    return {state:{...s,watchlist:next},text:'已加入賣出監控。\n'+showList(next)};
  }
  const rm=/^\/remove\s+(\d{4})(?::(short|swing|long60|long120))?$/.exec(t);
  if(rm){
    const next=list.filter(x=>rm[2]?x!==rm[1]+':'+rm[2]:!x.startsWith(rm[1]+':'));
    if(next.length===list.length)return {state:s,text:'監控清單沒有此股票或週期。'};
    return {state:{...s,watchlist:next},text:'已移除監控。\n'+showList(next)};
  }
  return {state:s,text:HELP};
}
function isOwner(update,chat,now){
  const m=update?.message;
  return m?.chat?.type==='private'&&String(m.chat.id)===String(chat)&&String(m.from?.id)===String(chat)&&m.from?.is_bot!==true&&typeof m.text==='string'&&num(m.date)&&m.date*1000<=now+60000&&m.date*1000>=now-60*60*1000;
}
// Persist cursor AND watchlist before replying: no duplicate responses after a rerun.
// On ambiguous delivery, ask again; no access for any other chat.
async function poll({api,store,chat,raw='',data,now=Date.now(),pause=ms=>new Promise(r=>setTimeout(r,ms))}){
  const prior=S.check(store.state);const offset=now-prior.lastSeen>6*86400000?0:prior.offset;
  const updates=await api('getUpdates',{...(offset?{offset}:{}),limit:20,timeout:0,allowed_updates:['message']});
  if(!Array.isArray(updates))throw new Error('V4.2 無法讀取 Telegram 更新');
  const sorted=updates.filter(u=>Number.isSafeInteger(u?.update_id)&&u.update_id>=0&&u.update_id<Number.MAX_SAFE_INTEGER&&u.update_id>=offset).sort((a,b)=>a.update_id-b.update_id);
  if(!sorted.length)return {received:0,replied:0};
  let state={...prior,offset,lastSeen:now},replies=[];
  const today=todayOf(now);
  for(const u of sorted){
    if(u.update_id<state.offset)continue;state.offset=u.update_id+1;
    if(!isOwner(u,chat,now))continue;
    const result=command(u.message.text,state,raw,data,today);state={...result.state,offset:state.offset,lastSeen:now};
    replies.push(result.text.slice(0,3900));
  }
  store.save(state);
  let count=0;
  for(const text of replies){if(count)await pause(1100);await api('sendMessage',{chat_id:String(chat),text});count++;}
  // Acknowledge the reserved cursor, including unauthorized/non-text updates; never log chat IDs or texts.
  await api('getUpdates',{offset:state.offset,limit:1,timeout:0,allowed_updates:['message']});
  return {received:sorted.length,replied:count};
}
async function run(){
  const e=process.env,token=e.TELEGRAM_BOT_TOKEN||'',chat=e.TELEGRAM_CHAT_ID||'';
  if(!token||!chat){console.log('V4.2 尚未設定 Telegram；跳過');return;}
  if(!/^[1-9]\d{0,15}$/.test(chat))throw new Error('V4.2 CHAT_ID 設定無效');
  // Fail early if the initial watchlist is malformed, without printing its contents.
  S.parseList(e.TELEGRAM_WATCHLIST||'');
  const api=V41.botApi(token);
  const webhook=await api('getWebhookInfo',{});
  if(webhook?.url){console.log('Webhook 已啟用；不再輪詢 Telegram');return;}
  if(webhook?.url!=='')throw new Error('V4.2 無法確認 Webhook 狀態');
  const store=S.open(e);
  const result=await poll({api,store,chat,raw:e.TELEGRAM_WATCHLIST||'',data:readData()});
  console.log(result.replied?'V4.2 已處理私人查詢':'V4.2 無新私人查詢');
}
if(require.main===module)run().catch(e=>{console.error(/^(V4\.2 |Telegram |TELEGRAM_|觀察清單)/.test(e.message)?e.message:'V4.2 執行失敗；請檢查設定及資料');process.exitCode=1;});
module.exports={readData,quote,top,status,command,isOwner,poll,showList};
