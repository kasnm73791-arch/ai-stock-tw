'use strict';
// Read-only displays. Do not change any signal, sizing or simulated exit.
const baseline=require('./hold49-baseline.json');
const dayOK=(s,today)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s<=today;
const clean=s=>String(s).replace(/[\r\n\t\u0000-\u001f]/g,' ').slice(0,60);
const num=Number.isFinite;
const money=n=>(n>=0?'+':'-')+Math.round(Math.abs(n)).toLocaleString('en-US');
function qualityTop(v,today,activeDate){
  const header='台股 AI V3.4｜波段優質股排行';
  const unavailable={date:null,answer:header+'\n資料尚未完整或日期不一致，暫無可驗證榜單。'};
  if(v?.engineVersion!==34||v.complete!==true||!dayOK(v.date,today)||v.date!==activeDate||!Array.isArray(v.rows))return unavailable;
  const counts=v.counts?.swing,limits=v.limits;
  if(!counts||!['strong','candidate'].every(k=>Number.isInteger(counts[k])&&counts[k]>=0)||!num(limits?.strong)||!num(limits?.candidate))return unavailable;
  const seen=new Set(),eligible=[];
  for(const r of v.rows){
    const m=r?.modes?.swing;
    if(!['strong','candidate'].includes(m?.tier))continue;
    if(!/^(上市|上櫃):\d{4}$/.test(r.id)||seen.has(r.id)||typeof r.name!=='string'||!r.name.trim()||!num(r.p)||r.p<=0||!num(m.score)||m.score<limits[m.tier]||m.score>100||m.entry!==true||!Array.isArray(m.hard)||m.hard.length||!Array.isArray(m.missing))return unavailable;
    seen.add(r.id);eligible.push({...r,m});
  }
  if(['strong','candidate'].some(k=>eligible.filter(r=>r.m.tier===k).length!==counts[k]))return unavailable;
  eligible.sort((a,b)=>(a.m.tier===b.m.tier?0:a.m.tier==='strong'?-1:1)||b.m.score-a.m.score||a.id.localeCompare(b.id,'en'));
  const lines=[header,'資料日期：'+v.date+'｜盤後資料','強訊號 '+counts.strong+' 檔｜候選 '+counts.candidate+' 檔'];
  if(v.macro?.gate!==true||v.macro?.macroGate!==true||v.macro?.missing?.length)lines.push('⚠️ 總體或官方風控資料未完整驗證；僅供觀察。');
  for(const [i,r] of eligible.slice(0,10).entries()){
    lines.push('',(i+1)+'. '+r.id+' '+clean(r.name)+'｜'+r.p.toFixed(2)+' 元','評分 '+r.m.score+'/100｜'+(r.m.tier==='strong'?'強訊號':'候選'));
    if(r.m.missing.length)lines.push('待確認：'+r.m.missing.map(clean).join('、').slice(0,100));
  }
  if(!eligible.length)lines.push('沒有強訊號或候選，不強制湊十檔。');
  lines.push('','資料來源：V3.4 波段掃描；非即時行情，非買進指令。');
  return {date:v.date,answer:lines.join('\n')};
}
const groupKeys=['A','B','C','D','E'],marks=[10,20,40,60];
function validSummary(x,date){
  return x&&x.date===date&&['pnl','closedPnl','livePnl','cohortPnl','cohortClosedPnl'].every(k=>num(x[k]))&&Number.isInteger(x.closedCount)&&Number.isInteger(x.remainingCount)&&x.closedCount>=0&&x.remainingCount>=0&&x.closedCount+x.remainingCount===19&&Math.abs(x.pnl-x.closedPnl-x.livePnl)<.01&&Math.abs(x.cohortPnl-x.cohortClosedPnl-x.livePnl)<.01;
}
// Accept only the fixed-cohort research replay's report, independently reviewed and
// published as hold49-followup.json. Shape checks are not a replacement for source audit.
function validFollowup(r,today){
  if(r?.version!=='49-fixed-cohort-followup'||r.sourceCommit!==baseline.sourceCommit||r.cutoff!==baseline.cutoff||!dayOK(r.through,today)||r.through<=baseline.cutoff||!Number.isInteger(r.sessionsSinceCutoff)||r.sessionsSinceCutoff<=0||r.verification?.normalizedMatches!==36||r.verification?.files!==13||!r.provenance||!dayOK(r.provenance.through,today)||r.provenance.through<r.through||!['quotes','calendar','actions'].every(k=>typeof r.provenance[k]==='string'&&r.provenance[k].trim())||!Array.isArray(r.current)||r.current.length!==5)return false;
  return baseline.groups.every(b=>{
    const g=r.current.find(x=>x.group===b.group);
    if(!g||g.cutoff!==baseline.cutoff||g.lastDate!==r.through||!validSummary(g.first,baseline.cutoff)||!validSummary(g.last,r.through)||!Array.isArray(g.remaining)||g.remaining.length!==19||!g.milestones)return false;
    if(Object.keys(b.first).some(k=>typeof b.first[k]==='number'?Math.abs(g.first[k]-b.first[k])>.000001||!num(g.first[k]):g.first[k]!==b.first[k]))return false;
    if(!b.lots.every(l=>{const h=g.remaining.find(x=>x.key===l.key);return h?.id===l.id&&num(h.initial)&&Math.abs(h.initial-l.initial)<.000001&&h.initialQty===l.initialQty&&num(h.initialCost)&&Math.abs(h.initialCost-l.initialCost)<.000001&&h.initialMark===l.initialMark&&num(h.final)&&typeof h.open==='boolean'&&(h.open?h.exitDate===null:dayOK(h.exitDate,r.through)&&h.exitDate>baseline.cutoff);}))return false;
    if(g.remaining.filter(x=>x.open).length!==g.last.remainingCount||!Array.isArray(g.sellOrders)||g.sellOrders.some(o=>['買進','加碼'].includes(o.reason)))return false;
    if(Math.abs(g.remaining.filter(x=>x.open).reduce((n,h)=>n+h.final,0)-g.last.livePnl)>.01||Math.abs(g.remaining.filter(x=>!x.open).reduce((n,h)=>n+h.final,0)-g.last.cohortClosedPnl)>.01)return false;
    return marks.every(n=>{
      const m=g.milestones[n];if(n>r.sessionsSinceCutoff)return !m;
      return m&&dayOK(m.date,r.through)&&m.date>baseline.cutoff&&validSummary(m,m.date);
    });
  });
}
function hold49(r,today){
  const verified=validFollowup(r,today);
  const date=verified?r.through:baseline.cutoff,days=verified?r.sessionsSinceCutoff:0;
  const lines=['台股 AI V4.9｜五組固定持股驗收','基準日：'+baseline.cutoff+'｜已驗證至：'+date,'已驗證追蹤：'+days+' 個交易日（不是實際經過日數）','每組原本金 100 萬｜固定同 10 檔、原 19 分組部位',''];
  if(!verified)lines.push('⚠️ 基準快照，後續官方行情／公司行動及完整原訊號續算尚待驗證；不是最新盈虧。','');
  for(const b of baseline.groups){
    const s=verified?r.current.find(g=>g.group===b.group).last:b.first;
    lines.push(b.group+' 組｜帳戶總盈虧 '+money(s.pnl)+' 元','已平倉 '+money(s.closedPnl)+'｜未平倉 '+money(s.livePnl)+'｜原部位剩 '+s.remainingCount+'/19');
  }
  lines.push('','固定代號：'+[...new Set(baseline.groups[0].lots.map(h=>h.id.slice(-4)))].join('、'),'驗收：'+marks.map(n=>n+'日 '+(days>=n?'已取得':'待驗收')).join('｜'));
  if(verified)for(const n of marks.filter(n=>days>=n))lines.push(n+'日帳戶盈虧：'+groupKeys.map(k=>k+' '+money(r.current.find(g=>g.group===k).milestones[n].pnl)).join('｜'));
  lines.push('資料來源：V4.9 固定持股研究（2026-12-18 凍結）；原訊號平倉、不買入、不加碼、不強制平倉。紙上模擬，非實際帳戶。');
  return {date,answer:lines.join('\n')};
}
module.exports={qualityTop,hold49,validFollowup,baseline};
