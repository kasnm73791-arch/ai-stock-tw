'use strict';
// Read-only displays. Do not change any signal, sizing or simulated exit.
const V27=require('../strategy_v27.cjs');
const dayOK=(s,today)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s<=today;
const clean=s=>String(s).replace(/[\r\n\t\u0000-\u001f]/g,' ').slice(0,60);
const num=Number.isFinite;
const price=n=>n.toFixed(2)+' 元';
function swingPlan(v,date,row){
  if(v?.engineVersion!==30||v.complete!==true||v.date!==date||!Array.isArray(v.modes?.swing?.rows))return null;
  const matches=v.modes.swing.rows.filter(x=>x.id===row.id);
  const x=matches[0];
  if(matches.length!==1||x.p!==row.p||x.stage!=='confirm'||!num(x.atr)||x.atr<=0||!num(x.level)||x.level<=0)return null;
  return V27.entryPlan({entry:true,raw:x},'swing',row.p);
}
function qualityTop(v,today,activeDate,v30){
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
    const plan=swingPlan(v30,v.date,r);
    lines.push(plan?'停利 '+price(plan.target)+'｜停損 '+price(plan.stop):'停利／停損：原進場價格或 ATR 門檻未確認，暫不估算');
    if(r.m.missing.length)lines.push('待確認：'+r.m.missing.map(clean).join('、').slice(0,100));
  }
  if(!eligible.length)lines.push('沒有強訊號或候選，不強制湊十檔。');
  lines.push('','V3.4 波段原 V2.7 出場模型：以收盤試算 1.75ATR、最低3%風險（超6.5%不估算）、2.2R目標。實際進場價重算；非即時行情、非下單指令。');
  return {date:v.date,answer:lines.join('\n')};
}
module.exports={qualityTop,swingPlan};
