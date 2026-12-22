'use strict';
// Read-only presentation of the exact V5.3 dashboard's profit-first choice.
// No new strategy or rules; a stale dashboard is never a new trade signal.
const TITLE='台股 AI V5.3｜牛熊自適應前十名';
const CAPS={'強勢多頭':1,'溫和多頭':.7,'震盪整理':.5,'弱勢空頭':.3,'極端空頭':0};
const GROUPS=['A','B','C','D','E'];
const dateOK=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
const safe=(v,n=60)=>String(v??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,n);
const pct=n=>(n*100).toFixed(2)+'%', money=n=>n.toFixed(2);
function unavailable(){return {date:null,fresh:false,answer:TITLE+'\n策略榜單暫停：V5.3 資料未同步或完整性未通過。請稍後再試。',rows:[]};}
function build(data,status,market,today,quoteDate){
  const v=data?.v53,st=data?.state,c=v?.currentChoice,d=data?.date;
  if(!dateOK(d)||d>today||v?.date!==d||data?.v53Error||data.source?.actionThrough!==d||!Number.isInteger(data.source?.rows)||data.source.rows<500||!Object.hasOwn(CAPS,st?.name)||st.cap!==CAPS[st.name]||!GROUPS.includes(c?.group)||!Number.isInteger(c.n)||c.n<0||c.n>252)return unavailable();
  // Match the web's frozen rolling selector; guard invalid or inconsistent choice.
  if((st.cap>=.7||st.cap===0||c.n<20)&&c.group!=='A')return unavailable();
  if(st.cap>0&&st.cap<.7&&c.n>=20){
    if(!GROUPS.every(g=>Number.isFinite(c.scores?.[g]))||c.scores[c.group]!==Math.max(...GROUPS.map(g=>c.scores[g])))return unavailable();
  }
  const group=c.group,rows=v.ranks?.[group],meta=v.meta?.[group];
  if(!Array.isArray(rows)||rows.length>10||!Number.isFinite(meta?.cap)||meta.cap<0||meta.cap>st.cap||!Number.isInteger(meta.eligible))return unavailable();
  const ids=new Set();
  if(rows.some((x,i)=>{
    if(!x||x.rank!==i+1||!/^(上市|上櫃):[0-9A-Za-z]{4,6}$/.test(x.id)||ids.has(x.id)||typeof x.name!=='string'||!x.name.trim()||typeof x.eligible!=='boolean'||![x.price,x.momentum,x.stop,x.trailTrigger,x.trailExample].every(Number.isFinite)||x.price<=0||x.stop<=0||x.stop>=x.price||Math.abs(x.trailTrigger-x.price*1.10)>1e-5||Math.abs(x.trailExample-x.trailTrigger*.92)>1e-5||x.eligible&&meta.cap===0)return true;
    ids.add(x.id);return false;
  })||rows.filter(x=>x.eligible).length!==meta.eligible)return unavailable();
  const fresh=status?.ok===true&&status.date===d&&status.requested===d&&d===quoteDate;
  const lines=[TITLE,'資料日期：'+d+'｜'+data.source.rows+' 檔'];
  if(!fresh)lines.push('⚠️ 資料未同步：以下為最後有效歷史觀察榜，暫不切換或新增進場訊號。');
  else lines.push('已通過盤後資料日期及完整性檢查。');
  lines.push('市場環境：'+st.name+'｜環境乘數 '+pct(st.cap),'獲利優先研究組：'+group+'｜'+safe(meta.mode)+'｜新倉乘數 '+pct(meta.cap),'選組理由：'+safe(c.reason,100));
  if(market?.ok===true&&dateOK(market.latest?.date)&&market.latest.date<=today)lines.push('加權指數獨立診斷：'+safe(market.latest.state)+'（'+market.latest.date+'；不覆寫選股模型分類）');
  if(c.n>=20&&Number.isFinite(c.scores?.[group]))lines.push('同環境 '+c.n+' 日｜歷史條件年化 '+pct(c.scores[group])+(c.scores[group]<=0?'（相對較佳，不代表正獲利）':'（歷史估計，非預測）'));
  if(st.cap===0||meta.cap===0)lines.push('⛔ 不開新倉；下列僅觀察。');
  else lines.push('可進場候選 '+(fresh?meta.eligible:'暫不確認')+' 檔｜不強制買滿十檔');
  for(const x of rows){
    lines.push('',x.rank+'. '+x.id+' '+safe(x.name)+'｜'+money(x.price)+' 元',safe(x.momentumKind)+' '+pct(x.momentum)+'｜'+safe(x.signal),fresh&&x.eligible?'符合候選條件（仍須原換股日）':'僅觀察','停利啟動 '+money(x.trailTrigger)+' 元｜停損 '+money(x.stop)+' 元','啟動參考移動停利線 '+money(x.trailExample)+' 元');
  }
  if(!rows.length)lines.push('尚無合格觀察候選。');
  lines.push('','原策略只於指定換股日進場；停利啟動後按持有最高收盤價92%移動。單檔參考價依實際模擬成交價重算。部分公司行動估算；非即時行情、不下單。','研究榜：https://kasnm73791-arch.github.io/ai-stock-tw/research.html');
  const answer=lines.join('\n');
  if(answer.length>3600)return unavailable();
  return {date:d,fresh,answer,group,state:st.name,rows:rows.map(x=>({id:x.id,name:safe(x.name),rank:x.rank})),cap:meta.cap};
}
function changes(previous,current){
  if(!previous?.date||!Array.isArray(previous.rows))return '\n\n本日建立自適應榜單比較基準，尚無前次榜單。';
  const a=new Map(previous.rows.map(x=>[x.id,x])),b=new Map(current.rows.map(x=>[x.id,x]));
  const plus=current.rows.filter(x=>!a.has(x.id)),minus=previous.rows.filter(x=>!b.has(x.id));
  return ['','與前次榜單記錄 '+previous.date+'（'+safe(previous.state)+' '+safe(previous.group)+' 組）比較',previous.group!==current.group?'策略切換：'+safe(previous.group)+' → '+current.group+' 組':'策略維持 '+current.group+' 組','新進榜：'+(plus.map(x=>x.id+' '+x.name).join('、')||'無'),'移出榜：'+(minus.map(x=>x.id+' '+x.name).join('、')||'無'),'入／出榜不等於買賣訊號。'].join('\n');
}
module.exports={TITLE,build,changes};
