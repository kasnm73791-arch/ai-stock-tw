'use strict';
// Telegram uses precisely the same immutable V6.2 snapshot as the website.
const TITLE='台股 AI V6.2｜牛熊自適應盤後選股';
const URL='https://kasnm73791-arch.github.io/ai-stock-tw/v62.html';
// Only the explicitly requested, separately validated incident may be replayed.
const REPLAY_DATE='2026-12-23';
const clean=(s,n=80)=>String(s??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,n);
const pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'尚未累積';
const money=n=>Number.isFinite(n)?Math.round(n).toLocaleString('en-US')+' 元':'尚無資料';
const eventText=e=>e?.kind==='trigger'?'🔴 熔斷啟動：新增模擬部位 0%，舊部位依次日成交限制處理':e?.kind==='recover_defense'?'🟢 恢復熊市保守策略：30日紙上虧損趨緩':e?.kind==='confirmed_bull'?'🟢 已確認牛市，切換進攻模式':'';
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
function unavailable(){return {version:'6.2',date:null,fresh:false,answer:TITLE+'\n策略榜單暫停：V6.2 盤後資料未通過完整性驗證，請稍後再試。\n'+URL,rows:[]};}
function build(v,status,today,quoteDate){
 const d=v?.date,m=v?.market,s=v?.strategy,p=v?.paper,ref=v?.reference;
 if(v?.version!=='6.2'||v.complete!==true||v.paperOnly!==true||!dateOK(d)||d>today||v.source?.indexDate!==d||v.source?.actionsThrough!==d||!Number.isInteger(v.source?.quotes)||v.source.quotes<800||!['strong','mild','range','weak','extreme','unknown'].includes(m?.state)||!Number.isFinite(m.close)||!Number.isFinite(m.drawdown)||!Number.isFinite(s?.cap)||s.cap<0||s.cap>.6||typeof s.locked!=='boolean'||typeof s.recovered!=='boolean'||s.locked&&s.cap!==0||['extreme','unknown'].includes(m.state)&&s.cap!==0||!Number.isFinite(p?.pnl)||!Number.isFinite(p?.dd)||!Array.isArray(v.ranks)||v.ranks.length>10||s.cap===0&&v.ranks.length)return unavailable();
 const d5=v.selection?.version==='4.0'&&v.selection.group==='D'&&v.selection.scope==='上市'&&v.selection.date===d&&v.selection.mode==='ranking-only';
 if(d>='2026-12-24'&&(!d5||v.ranks.some(r=>!/^上市:\d{4}$/.test(r?.id))))return unavailable();
 const seen=new Set();for(const [i,r] of v.ranks.entries()){if(r.rank!==i+1||!/^(上市|上櫃):\d{4}$/.test(r.id)||seen.has(r.id)||typeof r.name!=='string'||![r.price,r.stop,r.take].every(Number.isFinite)||r.stop<=0||r.stop>=r.price||r.take<=r.price)return unavailable();seen.add(r.id);}
 const verified=status?.version==='6.2'&&status.ok===true&&status.date===d&&status.requested===d&&quoteDate===d;
 const fresh=verified&&d===today;
 const lines=[TITLE,'資料日期：'+d,'市場環境：'+clean(m.label)+'｜距高點 '+pct(m.drawdown),(d5?'V6.2 風控參考策略：':'策略：')+clean(s.group)+'｜持有週期 '+s.horizon+' 日｜模擬曝險上限 '+pct(s.cap),s.locked?'🔴 熔斷中，停止新增部位':s.recovered?'🟢 熊市保守策略已恢復':'模式：依五級環境運作',clean(s.reason,120)];
 if(d5)lines.push('選股：V4.0 短線 D 組｜只選上市股票');
 if(!fresh)lines.push('⚠️ 非本日已確認盤後資料；僅供最近有效日觀察，不發出新增訊號。');
 const rolling=ref?.rolling;lines.push('連續模擬風控帳戶｜近兩月 '+(rolling?.known?money(rolling.pnl)+'（'+pct(rolling.ret)+'）':'資料不足')+'（含歷史模擬）');
 if(ref?.shadow?.ready)lines.push('獨立30日熊市紙上觀察：前段 '+pct(ref.shadow.r1)+'／後段 '+pct(ref.shadow.r2));
 const event=Array.isArray(v.events)?v.events.filter(e=>dateOK(e.signalDate)&&e.signalDate<=d).at(-1):null;
 if(event&&eventText(event))lines.push((event.signalDate===d&&fresh?'【本日事件】':'部署後事件 '+event.signalDate+'｜')+eventText(event));
 lines.push(p.start?(d5?'原 V6.2 紙上績效（非 D 組榜單績效）：':'部署後獨立紙上績效：')+money(p.pnl)+'｜最大回撤 '+pct(Math.abs(p.dd)):'部署後紙上績效：等待首個實際交易日；未開始模擬');
 if(!v.ranks.length)lines.push('沒有合格候選／現金防守，不硬湊10檔。');
 else for(const x of v.ranks)lines.push('',x.rank+'. '+x.id+' '+clean(x.name)+'｜'+x.price.toFixed(2)+' 元','停利啟動 '+x.take.toFixed(2)+'｜停損 '+x.stop.toFixed(2)+'（收盤試算）');
 lines.push('','盤後分析、次日紙上模擬；非實際持股，不下單。',URL);
 return {version:'6.2',date:d,verified,fresh,answer:lines.join('\n').slice(0,3500),group:s.group,state:m.label,cap:s.cap,rows:v.ranks.map(r=>({id:r.id,name:clean(r.name),rank:r.rank}))};
}
function replay(record,today){
 if(!dateOK(today)||today<=REPLAY_DATE||record?.snapshot?.date!==REPLAY_DATE)return null;
 try{
   const report=build(record.snapshot,record.status,today,record.quoteDate);
   return report.verified===true&&!report.fresh?report:null;
 }catch{return null;}
}
module.exports={TITLE,build,eventText,REPLAY_DATE,replay};
