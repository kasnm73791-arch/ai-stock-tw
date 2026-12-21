'use strict';
// Encrypted owner-only conversation state; never store a watchlist, chat ID or token in clear text.
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const REF='refs/heads/telegram-v42-state', FILE='private-state.json';
const AAD=Buffer.from('ai-stock-tw:telegram-v42:state:1');
const MODES=['short','swing','long60','long120'];
function parseList(raw=''){
  if(typeof raw!=='string')throw new Error('觀察清單格式錯誤');
  const set=new Set();
  for(const x of raw.trim().split(/[\s,，;]+/).filter(Boolean)){
    const m=/^([0-9]{4})(?::(short|swing|long60|long120))?$/.exec(x);
    if(!m)throw new Error('觀察清單格式錯誤；使用 2356:swing');
    set.add(m[1]+':'+(m[2]||'swing'));
  }
  if(set.size>50)throw new Error('觀察清單最多 50 組');
  return [...set].sort();
}
function check(s){
  if(!s||s.version!==1||!Number.isSafeInteger(s.offset)||s.offset<0||!Number.isSafeInteger(s.lastSeen)||s.lastSeen<0||
    !(s.watchlist===null||(Array.isArray(s.watchlist)&&s.watchlist.length<=50&&s.watchlist.every(x=>typeof x==='string'&&/^\d{4}:(short|swing|long60|long120)$/.test(x))&&new Set(s.watchlist).size===s.watchlist.length)))throw new Error('V4.2 私人狀態格式錯誤');
  return s;
}
const empty=()=>({version:1,offset:0,lastSeen:0,watchlist:null});
function key(token,chat){
  if(typeof token!=='string'||!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)||!/^\d{1,16}$/.test(String(chat)))throw new Error('V4.2 私人狀態金鑰設定錯誤');
  return Buffer.from(crypto.hkdfSync('sha256',Buffer.from(token),Buffer.from('telegram-v42:'+String(chat)),AAD,32));
}
function seal(s,k){
  check(s);const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv);c.setAAD(AAD);
  const body=Buffer.concat([c.update(JSON.stringify(s),'utf8'),c.final()]);
  return {version:1,iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),body:body.toString('base64')};
}
function unseal(v,k){
  try{
    if(v?.version!==1||typeof v.iv!=='string'||typeof v.tag!=='string'||typeof v.body!=='string'||v.body.length>50000)throw Error();
    const iv=Buffer.from(v.iv,'base64'),tag=Buffer.from(v.tag,'base64');
    if(iv.length!==12||tag.length!==16)throw Error();
    const d=crypto.createDecipheriv('aes-256-gcm',k,iv);d.setAAD(AAD);d.setAuthTag(tag);
    return check(JSON.parse(Buffer.concat([d.update(Buffer.from(v.body,'base64')),d.final()]).toString('utf8')));
  }catch{throw new Error('V4.2 私人狀態無法解密；停止處理，勿直接覆寫');}
}
function git(args,input){
  try{return execFileSync('git',args,{input,encoding:'utf8',stdio:[input===undefined?'ignore':'pipe','pipe','pipe']}).trim();}
  catch{throw new Error('V4.2 私人狀態 Git 操作失敗');}
}
function open(e=process.env){
  const k=key(e.TELEGRAM_BOT_TOKEN,e.TELEGRAM_CHAT_ID);
  const r=git(['ls-remote','--heads','origin',REF]);let head=r?r.split(/\s+/)[0]:null;
  let state=empty();
  if(head){
    if(!/^[a-f0-9]{40}$/.test(head))throw new Error('V4.2 私人狀態 ref 無效');
    git(['fetch','--no-tags','origin',REF]);head=git(['rev-parse','FETCH_HEAD']);
    let payload;try{payload=JSON.parse(git(['show',head+':'+FILE]));}catch{throw new Error('V4.2 私人狀態讀取失敗');}
    state=unseal(payload,k);
  }
  return {state,save(next){
    const encoded=JSON.stringify(seal(next,k))+'\n';
    const blob=git(['hash-object','-w','--stdin'],encoded);
    const tree=git(['mktree'],'100644 blob '+blob+'\t'+FILE+'\n');
    const commit=git(['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit-tree',tree,...(head?['-p',head]:[])], 'Update encrypted V4.2 owner state\n');
    git(['push','--force-with-lease='+REF+':'+(head||''),'origin',commit+':'+REF]);
    head=commit;this.state=next;
  }};
}
function effectiveList(state,raw=''){check(state);return state.watchlist===null?parseList(raw):[...state.watchlist].sort();}
function watchlistForAlerts(e=process.env){
  const {state}=open(e);
  return effectiveList(state,e.TELEGRAM_WATCHLIST||'').map(x=>{const [code,mode]=x.split(':');return {code,mode};});
}
module.exports={MODES,parseList,check,empty,key,seal,unseal,open,effectiveList,watchlistForAlerts};
