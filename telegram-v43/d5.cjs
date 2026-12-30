'use strict';
const TITLE='台股 AI V4.0｜D組獨立版';
const URL='https://kasnm73791-arch.github.io/ai-stock-tw/v40-d5.html';
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s),pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'—',money=n=>Number.isFinite(n)?Math.round(n).toLocaleString('zh-TW')+' 元':'—',clean=s=>String(s??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,60);
function unavailable(){return {version:'4.0',strategyId:'D5_NATIVE',date:null,fresh:false,answer:TITLE+'\n策略榜單暫停：盤後資料未通過完整性驗證。\n'+URL,rows:[]};}
function build(v,st,today,quoteDate){
 const d=v?.date,s=v?.strategy,p=v?.paper,c=v?.rankChanges,l=v?.lotPaper;
 if(v?.version!=='4.0'||v.strategyId!=='D5_NATIVE'||v.complete!==true||v.paperOnly!==true||!dateOK(d)||d>today||v.source?.actionsThrough!==d||!Number.isInteger(v.source?.eligible)||v.source.eligible<500||v.source.quotes<500||v.selection?.mode!=='independent'||v.selection?.group!=='D'||v.selection?.scope!=='上市'||v.selection?.date!==d||s?.group!=='D'||s.horizon!==5||![.1,.2,.4,.6,.8].includes(s.cap)||![0,.5,1].includes(s.nextRisk)||!Number.isFinite(s.breadth)||s.breadth<0||s.breadth>1||typeof s.rotationNext!=='boolean'||s.locked!==(s.nextRisk===0)||!Number.isFinite(p?.pnl)||!Number.isFinite(p?.dd)||p.authorizedAfter!=='2026-12-26'||p.start&&(!dateOK(p.start)||p.start<=p.authorizedAfter||p.start>d)||!Array.isArray(p.orders)||!Array.isArray(p.positions)||!Array.isArray(v.ranks)||v.ranks.length>10||!dateOK(c?.previousDate)||c.previousDate>=d||!Array.isArray(c.added)||!Array.isArray(c.removed))return unavailable();
 const ids=new Set();for(const [i,r] of v.ranks.entries()){if(r.rank!==i+1||!/^上市:\d{4}$/.test(r.id)||ids.has(r.id)||typeof r.name!=='string'||![r.price,r.momentum,r.weight].every(Number.isFinite)||r.price<=0||r.weight<0||r.weight>s.cap/10*s.nextRisk+1e-12)return unavailable();ids.add(r.id)}
 if(p.orders.some(q=>q.date!==d||!/^上市:\d{4}$/.test(q.id)||!Number.isFinite(q.price)||q.price<=0||!Number.isFinite(q.qty)||q.qty<=0)||p.positions.some(q=>!/^上市:\d{4}$/.test(q.id)))return unavailable();
 const verified=st?.version==='4.0'&&st.strategyId==='D5_NATIVE'&&st.ok===true&&st.date===d&&st.requested===d&&quoteDate===d,fresh=verified&&d===today;
 const lines=[TITLE,'資料日期：'+d+'｜'+(s.locked?'冷卻中':s.rotationNext?'下個交易日為換股檢查日':'下個交易日非換股日')];
 const lotOK=l?.mode==='D5_ONE_LOT'&&l.lotSize===1000&&l.capitalLimit===null&&l.reference==='D5_NATIVE'&&l.paperOnly===true&&l.start===p.start&&[l.pnl,l.contributed,l.candidateCost].every(Number.isFinite)&&Array.isArray(l.orders)&&Array.isArray(l.positions)&&l.positions.every(x=>/^上市:\d{4}$/.test(x.id))&&l.orders.every(x=>/^上市:\d{4}$/.test(x.id)&&['buy','sell'].includes(x.side??(x.reason==='買進'?'buy':'sell')));
 if(!verified||!lotOK){lines.push('⚠️ 資料未通過驗證，暫停買賣訊號。',URL);}
 else {
  if(!fresh)lines.push('⚠️ 最近有效盤後判斷（非今日新訊號）。');
  const refs=new Map(p.positions.map(q=>[q.id,q])),held=new Map(l.positions.map(q=>[q.id,q])),ranked=new Map(v.ranks.map(q=>[q.id,q]));
  const name=q=>q.id.slice(-4)+' '+clean(q.name||ranked.get(q.id)?.name||refs.get(q.id)?.name||held.get(q.id)?.name||'');
  const reason=q=>q.pending||refs.get(q.id)?.nextExit||null;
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
  if(buys.length||exits.length)lines.push('下個交易日開盤依原策略及可成交條件確認，候選不等於成交。');
  if(l.orders.length){const buysDone=l.orders.filter(x=>(x.side??(x.reason==='買進'?'buy':'sell'))==='buy'),sellsDone=l.orders.filter(x=>(x.side??(x.reason==='買進'?'buy':'sell'))==='sell');lines.push('最近有效日紙上成交（非新訊號）：');if(buysDone.length)list('已買進',buysDone);if(sellsDone.length)list('已賣出',sellsDone);}
  lines.push('依原D組紙上持股及5日換股規則；不自動下單。',URL);
 }
 return {version:'4.0',strategyId:'D5_NATIVE',date:d,verified,fresh,answer:lines.join('\n').slice(0,3850),group:'D',state:'獨立版',cap:s.cap,rows:v.ranks.map(r=>({id:r.id,name:clean(r.name),rank:r.rank}))};
}
function calendar(v,adaptive){
 const l=v?.lotPaper,d=adaptive?.date;
 if(!d||v?.date!==d||l?.mode!=='D5_ONE_LOT'||l.lotSize!==1000||l.capitalLimit!==null||l.reference!=='D5_NATIVE'||l.paperOnly!==true||l.start!==v.paper.start||l.authorizedAfter!==v.paper.authorizedAfter||!Array.isArray(l.daily)||![l.contributed,l.pnl,l.equity].every(Number.isFinite)||Math.abs(l.equity-l.contributed-l.pnl)>1e-5||l.daily.length!==v.paper.curve?.length)return null;
 if(l.daily.some((q,i)=>!dateOK(q.date)||q.date!==v.paper.curve[i].date||q.date<=l.authorizedAfter||q.date>d||![q.pnl,q.added].every(Number.isFinite)||!Array.isArray(q.warnings))||Math.abs(l.daily.reduce((s,x)=>s+x.pnl,0)-l.pnl)>1e-5)return null;
 return {date:d,answer:JSON.stringify({mode:l.mode,lotSize:l.lotSize,date:d,after:l.authorizedAfter,verified:adaptive.verified===true,contributed:l.contributed,pnl:l.pnl,days:l.daily.map(q=>({date:q.date,pnl:q.pnl,added:q.added,warn:q.warnings.length>0}))})};
}
function stockNote(v,code){
 if(!v)return '\n\n【正式 V4.0 D組】資料未同步，無法確認最新排行或持股。上方為舊版研究參考。';
 const r=v?.ranks?.find(x=>x.id==='上市:'+code),p=v?.lotPaper?.positions?.find(x=>x.id==='上市:'+code),ref=v?.paper?.positions?.find(x=>x.id==='上市:'+code);
 return '\n\n【正式 V4.0 D組｜'+(v?.date||'資料待確認')+'】'+(r?'排行第'+r.rank+'，動能 '+pct(r.momentum)+'，新倉上限 '+pct(r.weight):'未列於正式上市 Top10')+'；'+(p?'每張制紙上持股 '+p.qty+' 股；次交易日退出：'+(p.pending||ref?.nextExit||'無'):'不在每張制紙上持股（或資料待同步）')+'。上方其他週期評分為舊版研究參考。';
}
module.exports={TITLE,build,calendar,stockNote};
