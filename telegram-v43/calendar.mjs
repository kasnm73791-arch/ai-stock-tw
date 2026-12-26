// Read-only text calendar using the exact one-lot account synced with /top.
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const monthOK=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const money=n=>Math.round(n).toLocaleString('zh-TW');
const signed=n=>(n>0?'+':n<0?'−':'')+money(Math.abs(n));
const unavailable='V4.0 每張制盈虧日曆\n尚無可驗證的日曆資料，請稍後再試。';
const URL='https://kasnm73791-arch.github.io/ai-stock-tw/v40-d5.html';
export function renderCalendar(raw,month,today){
 let p;try{p=JSON.parse(raw);}catch{return unavailable;}
 if(!p||p.mode!=='D5_ONE_LOT'||p.lotSize!==1000||!dateOK(p.date)||p.date>today||!dateOK(p.after)||!Array.isArray(p.days)||![p.contributed,p.pnl].every(Number.isFinite)||p.days.some((d,i)=>!dateOK(d.date)||d.date<=p.after||d.date>p.date||i&&d.date<=p.days[i-1].date||![d.pnl,d.added].every(Number.isFinite)))return unavailable;
 if(Math.abs(p.days.reduce((s,d)=>s+d.pnl,0)-p.pnl)>1e-5)return unavailable;
 month=month||today.slice(0,7);
 if(!monthOK(month)||month<p.after.slice(0,7)||month>today.slice(0,7))return '請輸入有效月份，例如 /calendar 2026-12（正式切換後至本月）。';
 const [y,m]=month.split('-').map(Number),rows=p.days.filter(x=>x.date.startsWith(month)),total=rows.reduce((a,d)=>a+d.pnl,0),added=rows.reduce((a,d)=>a+d.added,0);
 const lines=['V4.0 每張制盈虧日曆',y+' 年 '+m+' 月｜資料日期 '+p.date,'本月損益 '+(rows.length?signed(total)+' 元':'—'),'本月新增本金 '+(rows.length?money(added)+' 元':'—'),'累計投入 '+money(p.contributed)+' 元｜累計盈虧 '+(p.days.length?signed(p.pnl)+' 元':'—'),'🔴 獲利　🟢 虧損　⚪ 持平'];
 if(rows.length){for(const r of rows){const dow='日一二三四五六'[new Date(r.date+'T00:00:00Z').getUTCDay()];lines.push(r.date.slice(5)+'（'+dow+'） '+(r.pnl>0?'🔴':r.pnl<0?'🟢':'⚪')+' '+signed(r.pnl)+' 元'+(r.warn?'　⚠ 待核對':'') );}}else lines.push('本月尚無已驗證交易日。');
 if(!p.verified||p.date!==today)lines.push('⚠️ 僅顯示最近有效盤後資料，未更新日及休市日不補造數字。');
 lines.push('每日盈虧扣除新增本金，含未實現損益與費用估計；紙上交易。','往月：/calendar YYYY-MM',URL);return lines.join('\n');
}
