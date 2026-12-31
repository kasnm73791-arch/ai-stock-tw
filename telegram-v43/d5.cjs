'use strict';
const TITLE='台股 AI V4.0｜D組獨立版';
const URL='https://kasnm73791-arch.github.io/ai-stock-tw/v40-d5.html';
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s),pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'—',money=n=>Number.isFinite(n)?Math.round(n).toLocaleString('zh-TW')+' 元':'—',clean=s=>String(s??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,60);
function unavailable(){return {version:'4.0',strategyId:'D5_NATIVE',date:null,fresh:false,answer:TITLE+'\n策略榜單暫停：盤後資料未通過完整性驗證。\n'+URL,rows:[]};}
// Optional display-only levels from the legacy V4.0 B/E ATR stop and C/E
// take-profit activation. Never feed into native D5 selection, orders or state.
const positive=n=>Number.isFinite(n)&&n>0;
const LEVEL_NOTE='舊版B/E初始風控參考（2×ATR，距離3%～12%）依紙上進場價或收盤價試算，不會隨獲利上移；+10%僅為舊C/E停利啟動條件，不是賣出價。正式D組另依量價背離及組合風控判斷，沒有這兩種固定價位出場規則，實際判斷以本訊息上方買進、賣出、續抱為準。僅供風控參考，不改D組出場。';
function referenceLevels(v,id,quotes){
 if(v?.complete!==true||v?.lotPaper?.mode!=='D5_ONE_LOT'||v.lotPaper.lotSize!==1000||v.lotPaper.reference!=='D5_NATIVE'||v.lotPaper.paperOnly!==true)return null;
 const p=v?.lotPaper?.positions?.find(q=>q.id===id),r=v?.ranks?.find(q=>q.id===id);
 if(!p&&!r)return null;
 const base=p?p.entry:r.price,mark=p?p.mark:r.price;
 // Do not use a stale mark, an unresolved corporate action or an adjusted
 // share count as if it were the original one-lot entry price.
 const warnings=v?.lotPaper?.daily?.find(q=>q.date===v.date)?.warnings;
 if(!positive(base)||!positive(mark)||p&&(p.qty!==1000||r&&r.price!==mark)||Array.isArray(warnings)&&warnings.some(w=>String(w).startsWith(id+' ')))return null;
 let atr=r?.atr;
 if(!positive(atr)&&quotes?.engineVersion===33&&quotes.complete===true&&quotes.date===v.date&&Array.isArray(quotes.rows)){
  const matches=quotes.rows.filter(q=>q.id===id);
  if(matches.length===1&&matches[0].pending!==true&&matches[0].p===mark)atr=matches[0].modes?.short?.atr;
 }
 const stop=positive(atr)?base-Math.max(.03*base,Math.min(.12*base,2*atr)):null;
 const take=base*1.10;
 return {base,mark,stop,take,held:!!p};
}
function levelText(x){
 if(!x)return '停損／停利：資料不足';
 const hit=[x.stop!==null&&x.mark<=x.stop?'已達停損參考':null,x.mark>=x.take?'已達停利啟動參考':null].filter(Boolean);
 return '基準 '+x.base.toFixed(2)+'｜初始停損參考 '+(x.stop===null?'資料不足':x.stop.toFixed(2))+'｜停利啟動參考 '+x.take.toFixed(2)+(hit.length?'（'+hit.join('、')+'；非賣出訊號）':'');
}
// Validate the official retention cutover and Top20 prefix, never calculate a separate ranking.
function retentionValid(v){
 const s=v.strategy,d=v.date,active=d>='2026-12-31',w=v.watch20;
 if(!active&&!s.retentionAfter&&w===undefined)return true; // legacy, before effective date
 if(s.retentionAfter!=='2026-12-31'||s.entryLimit!==10||s.retentionLimit!==20||s.retentionLimitNext!==(active?20:10)||!Array.isArray(w)||w.length>20||w.length<v.ranks.length||w.length>v.ranks.length&&v.ranks.length!==10)return false;
 const ids=new Set();
 for(const [i,r] of w.entries()){
  if(!r||r.rank!==i+1||!/^上市:\d{4}$/.test(r.id)||ids.has(r.id)||typeof r.name!=='string'||!Number.isFinite(r.price)||r.price<=0||!Number.isFinite(r.momentum))return false;
  ids.add(r.id);
  if(i<v.ranks.length){const q=v.ranks[i];if(['rank','id','name','price','momentum'].some(k=>r[k]!==q[k]))return false;}
 }
 // The official reference position exit is authoritative. A rotation-only exit
 // cannot conflict with retention after cutover; pending exits and protection win.
 if(active)for(const q of v.paper.positions){
  const expected=q.pending||(!s.nextRisk?'組合保護':s.rotationNext&&!ids.has(q.id)?'換股':null);
  if((q.nextExit??null)!==expected)return false;
 }
 return true;
}
function distributionValid(v,st){
 if(v?.date<'2026-12-31')return true;
 const d=v?.strategy?.distribution;return v?.strategy?.ruleRevision==='D5_PV_20261231'&&st?.ruleRevision==='D5_PV_20261231'&&d?.enabled===true&&d.signalFrom==='2026-12-31'&&d.profit===.10&&d.nearPeak===.90&&d.volumeRatio===1.5&&d.maxCloseReturn===.005&&d.actionQuietDays===20&&Array.isArray(d.signals);
}
function build(v,st,today,quoteDate,quotes){
 const d=v?.date,s=v?.strategy,p=v?.paper,c=v?.rankChanges,l=v?.lotPaper;
 if(v?.version!=='4.0'||v.strategyId!=='D5_NATIVE'||v.complete!==true||v.paperOnly!==true||!dateOK(d)||d>today||v.source?.actionsThrough!==d||!Number.isInteger(v.source?.eligible)||v.source.eligible<500||v.source.quotes<500||v.selection?.mode!=='independent'||v.selection?.group!=='D'||v.selection?.scope!=='上市'||v.selection?.date!==d||s?.group!=='D'||s.horizon!==5||![.1,.2,.4,.6,.8].includes(s.cap)||![0,.5,1].includes(s.nextRisk)||!Number.isFinite(s.breadth)||s.breadth<0||s.breadth>1||typeof s.rotationNext!=='boolean'||s.locked!==(s.nextRisk===0)||!Number.isFinite(p?.pnl)||!Number.isFinite(p?.dd)||p.authorizedAfter!=='2026-12-20'||p.start!=='2026-12-21'||p.start>d||p.replay?.from!=='2026-12-21'||p.replay?.through!=='2026-12-30'||!Array.isArray(p.orders)||!Array.isArray(p.positions)||!Array.isArray(v.ranks)||v.ranks.length>10||!dateOK(c?.previousDate)||c.previousDate>=d||!Array.isArray(c.added)||!Array.isArray(c.removed))return unavailable();
 const ids=new Set();for(const [i,r] of v.ranks.entries()){if(r.rank!==i+1||!/^上市:\d{4}$/.test(r.id)||ids.has(r.id)||typeof r.name!=='string'||![r.price,r.momentum,r.weight].every(Number.isFinite)||r.price<=0||r.weight<0||r.weight>s.cap/10*s.nextRisk+1e-12)return unavailable();ids.add(r.id)}
 if(p.orders.some(q=>q.date!==d||!/^上市:\d{4}$/.test(q.id)||!Number.isFinite(q.price)||q.price<=0||!Number.isFinite(q.qty)||q.qty<=0)||p.positions.some(q=>!/^上市:\d{4}$/.test(q.id)))return unavailable();
 if(!retentionValid(v)||!distributionValid(v,st))return unavailable();
 const verified=st?.version==='4.0'&&st.strategyId==='D5_NATIVE'&&st.ok===true&&st.date===d&&st.requested===d&&quoteDate===d,fresh=verified&&d===today;
 const lines=[TITLE,...(s.distribution?.enabled?['正式策略：量價背離獲利保護（12/31盤後起）']:[]),'紙上帳戶：12/21起策略重播（12/21–30為回溯模擬）','資料日期：'+d+'｜'+(s.locked?'冷卻中':s.rotationNext?'下個交易日為換股檢查日':'下個交易日非換股日')];
 const lotOK=l?.mode==='D5_ONE_LOT'&&l.lotSize===1000&&l.capitalLimit===null&&l.reference==='D5_NATIVE'&&l.paperOnly===true&&l.start===p.start&&l.authorizedAfter===p.authorizedAfter&&l.replay?.from===p.replay.from&&l.replay?.through===p.replay.through&&Array.isArray(l.daily)&&l.daily[0]?.date===l.start&&[l.pnl,l.contributed,l.candidateCost].every(Number.isFinite)&&Array.isArray(l.orders)&&Array.isArray(l.positions)&&l.positions.every(x=>/^上市:\d{4}$/.test(x.id))&&l.orders.every(x=>/^上市:\d{4}$/.test(x.id)&&['buy','sell'].includes(x.side??(x.reason==='買進'?'buy':'sell')));
 if(!verified||!lotOK){lines.push('⚠️ 資料未通過驗證，暫停買賣訊號。',URL);}
 else {
  if(!fresh)lines.push('⚠️ 最近有效盤後判斷（非今日新訊號）。');
  const refs=new Map(p.positions.map(q=>[q.id,q])),held=new Map(l.positions.map(q=>[q.id,q])),ranked=new Map(v.ranks.map(q=>[q.id,q]));
  const name=q=>q.id.slice(-4)+' '+clean(q.name||ranked.get(q.id)?.name||refs.get(q.id)?.name||held.get(q.id)?.name||'');
  const reason=q=>q.pending||refs.get(q.id)?.nextExit||refs.get(q.id)?.pending||null;
  const exits=l.positions.filter(reason),holds=l.positions.filter(q=>!reason(q));
  const unheld=v.ranks.filter(r=>!held.has(r.id)&&!refs.has(r.id));
  const potential=verified&&s.rotationNext&&!s.locked&&s.nextRisk>0&&p.positions.length-p.positions.filter(q=>q.nextExit||q.pending).length<10;
  const buys=potential?unheld.filter(r=>r.weight>0):[];
  const waits=unheld.filter(r=>!buys.includes(r));
  const list=(label,qs,fmt=name)=>lines.push(label+'：'+(qs.length?qs.map(fmt).join('、'):'無'));
  list('🔴 買進候選',buys);
  list('🟢 賣出訊號',exits,q=>name(q)+'（'+clean(reason(q))+'）');
  list('續抱',holds);
  list('等待',waits);
  lines.push('【第1～10名｜正式排行】');
  for(const q of v.ranks){const h=held.get(q.id),why=h&&reason(h);lines.push(q.rank+'. '+name(q)+'｜'+(why?'賣出訊號（'+clean(why)+'）':h?'續抱':buys.includes(q)?'買進候選':'等待'));}
  // Ranks 11–20 are never entry candidates. An existing holding may still
  // have a protection/pending sell signal; the rank buffer does not cancel it.
  if(Array.isArray(v.watch20)){
   lines.push('【第11～20名｜'+(s.retentionLimitNext===20?'續抱緩衝':'觀察名單，緩衝尚未生效')+'】');
   const watch=v.watch20.slice(10);
   if(!watch.length)lines.push('無合格股票');
   for(const q of watch){
    const h=held.get(q.id),why=h&&reason(h);
    lines.push(q.rank+'. '+name(q)+'｜'+(why?'賣出訊號（'+clean(why)+'）':h?'續抱':'觀察，不新買'));
   }
  }
  if(buys.length||exits.length)lines.push('下個交易日開盤依原策略及可成交條件確認，候選不等於成交。');
  if(l.orders.length){const buysDone=l.orders.filter(x=>(x.side??(x.reason==='買進'?'buy':'sell'))==='buy'),sellsDone=l.orders.filter(x=>(x.side??(x.reason==='買進'?'buy':'sell'))==='sell');lines.push('最近有效日紙上成交（非新訊號）：');if(buysDone.length)list('已買進',buysDone);if(sellsDone.length)list('已賣出',sellsDone);}
  lines.push(s.retentionAfter?(s.retentionLimitNext===20?'前20名續抱緩衝；新進場限前10名；仍每5交易日檢查，組合保護、量價背離及既有待退出優先，不自動下單。':'前20名續抱緩衝自12/31盤後起；以上為最近原版有效訊號，不自動下單。'):'依原D組紙上持股及5日換股規則；不自動下單。',URL);
  const riskRows=[...l.positions,...unheld];
  if(riskRows.length){
   lines.push('','【初始風控參考｜不是移動停利或D組賣出訊號】',LEVEL_NOTE);
   for(const q of riskRows)lines.push(q.id.slice(-4)+' '+(held.has(q.id)?'持股':'未持股')+'｜'+levelText(referenceLevels(v,q.id,quotes)));
  }
 }
 return {version:'4.0',strategyId:'D5_NATIVE',date:d,verified:verified&&lotOK,fresh:fresh&&lotOK,answer:lines.join('\n').slice(0,3850),group:'D',state:'獨立版',cap:s.cap,rows:v.ranks.map(r=>({id:r.id,name:clean(r.name),rank:r.rank}))};
}
function calendar(v,adaptive){
 const l=v?.lotPaper,d=adaptive?.date;
 if(!d||v?.date!==d||l?.mode!=='D5_ONE_LOT'||l.lotSize!==1000||l.capitalLimit!==null||l.reference!=='D5_NATIVE'||l.paperOnly!==true||l.start!==v.paper.start||l.authorizedAfter!==v.paper.authorizedAfter||!Array.isArray(l.daily)||![l.contributed,l.pnl,l.equity].every(Number.isFinite)||Math.abs(l.equity-l.contributed-l.pnl)>1e-5||l.daily.length!==v.paper.curve?.length)return null;
 if(l.daily.some((q,i)=>!dateOK(q.date)||q.date!==v.paper.curve[i].date||q.date<=l.authorizedAfter||q.date>d||![q.pnl,q.added].every(Number.isFinite)||!Array.isArray(q.warnings))||Math.abs(l.daily.reduce((s,x)=>s+x.pnl,0)-l.pnl)>1e-5)return null;
 return {date:d,answer:JSON.stringify({mode:l.mode,lotSize:l.lotSize,date:d,after:l.authorizedAfter,verified:adaptive.verified===true,contributed:l.contributed,pnl:l.pnl,days:l.daily.map(q=>({date:q.date,pnl:q.pnl,added:q.added,warn:q.warnings.length>0}))})};
}
function stockNote(v,code,quotes){
 if(!v)return '\n\n【正式 V4.0 D組】資料未同步，無法確認最新排行或持股。上方為舊版研究參考。';
 const r=v?.ranks?.find(x=>x.id==='上市:'+code),w=v?.watch20?.find(x=>x.id==='上市:'+code),p=v?.lotPaper?.positions?.find(x=>x.id==='上市:'+code),ref=v?.paper?.positions?.find(x=>x.id==='上市:'+code);
 return '\n\n【正式 V4.0 D組｜'+(v?.date||'資料待確認')+'】'+(v.strategy?.distribution?.enabled?'量價背離保護版；':'')+(r?'排行第'+r.rank+'，動能 '+pct(r.momentum)+'，新倉上限 '+pct(r.weight):w?'排行第'+w.rank+'，動能 '+pct(w.momentum)+(v.strategy?.retentionLimitNext===20?'（續抱緩衝；不新增倉位）':'（觀察；緩衝尚未生效）'):Array.isArray(v.watch20)?'未列於正式上市 Top20':'未列於正式上市 Top10')+'；'+(p?'每張制紙上持股 '+p.qty+' 股；次交易日退出：'+(p.pending||ref?.nextExit||'無'):'不在每張制紙上持股（或資料待同步）')+'。上方其他週期評分為舊版研究參考。'+(r||p?'\n'+levelText(referenceLevels(v,'上市:'+code,quotes))+'\n'+LEVEL_NOTE:'');
}
module.exports={TITLE,build,calendar,stockNote};


