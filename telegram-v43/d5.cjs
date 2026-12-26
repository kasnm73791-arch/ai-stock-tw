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
 const lines=[TITLE,'資料日期：'+d+'｜純上市 '+v.source.eligible+' 檔','原 5 日換股｜廣度 '+pct(s.breadth)+'｜曝險上限 '+pct(s.cap),'次交易日：'+(s.locked?'原D組冷卻，禁止新倉':s.rotationNext?'換股檢查日':'非換股日')+'｜新倉乘數 '+pct(s.nextRisk),'不使用 V6.2 選組、熔斷或固定個股停損停利'];
 if(!fresh)lines.push('⚠️ 非今日已驗證資料；僅供最近有效日觀察，不發出新訊號。');
 const lotOK=l?.mode==='D5_ONE_LOT'&&l.lotSize===1000&&l.capitalLimit===null&&l.reference==='D5_NATIVE'&&l.paperOnly===true&&l.start===p.start&&[l.pnl,l.contributed,l.candidateCost].every(Number.isFinite)&&Array.isArray(l.orders)&&Array.isArray(l.positions);
 if(lotOK){lines.push('每張制｜每次原D組新倉買1,000股，不限紙上本金');
  if(l.start)lines.push('累計盈虧 '+money(l.pnl)+'｜投入本金 '+money(l.contributed)+'｜未平倉 '+l.open+' 檔','最近 '+l.last20.sessions+'/20 交易日盈虧：'+money(l.last20.pnl));
  else lines.push('2026/12/26 後首個有效交易日開始，尚未成交。');
  lines.push('前十名各1張估算 '+money(l.candidateCost)+'（不含費用；不是成交）');
 }else lines.push('每張制盈虧日曆資料未同步，不以原100萬元績效代替。');
 for(const r of v.ranks)lines.push(r.rank+'. '+r.id+' '+clean(r.name)+' '+r.price.toFixed(2)+'元｜1張約 '+money(r.price*1000)+'｜動能 '+pct(r.momentum));
 if(!v.ranks.length)lines.push('無合格候選，不強制湊滿10檔。');
 lines.push('較 '+c.previousDate+' 新進榜：'+(c.added.map(x=>clean(x.name)).join('、')||'無'),'移出榜：'+(c.removed.map(x=>clean(x.name)).join('、')||'無'));
 if(lotOK&&l.orders.length){lines.push('最近有效日每張制紙上成交（非真實下單）');for(const x of l.orders)lines.push(clean(x.id)+' '+clean(x.name)+' '+clean(x.reason)+' '+x.qty+'股 @'+x.price.toFixed(2));}
 const exits=p.positions.filter(x=>x.nextExit);if(exits.length)lines.push('次交易日模擬退出候選：'+exits.map(x=>clean(x.name)+' '+clean(x.nextExit)).join('、'));
 lines.push('每月日曆：/calendar（可加 YYYY-MM）','入/出榜不等於成交；盤後分析，不自動下單。',URL);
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
