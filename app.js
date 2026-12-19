const $=s=>document.querySelector(s);
let records=[], selected=null;
function parseCSV(text){
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/); if(lines.length<2)throw Error("CSV 沒有資料");
 const headers=splitLine(lines[0]).map(x=>x.trim().toLowerCase());
 const required=["date","symbol","open","high","low","close","volume"];
 const missing=required.filter(x=>!headers.includes(x)); if(missing.length)throw Error("缺少欄位："+missing.join(", "));
 return lines.slice(1).filter(Boolean).map(line=>{const vals=splitLine(line),o={};headers.forEach((h,i)=>o[h]=vals[i]);return {date:o.date,symbol:o.symbol,name:o.name||o.symbol,open:+o.open,high:+o.high,low:+o.low,close:+o.close,volume:+o.volume};}).filter(x=>x.symbol&&Number.isFinite(x.close));
}
function splitLine(s){let a=[],v="",q=false;for(let i=0;i<s.length;i++){let c=s[i];if(c==='"'){if(q&&s[i+1]==='"'){v+='"';i++}else q=!q}else if(c===','&&!q){a.push(v);v=""}else v+=c}a.push(v);return a}
const avg=(a,n)=>a.length<n?null:a.slice(-n).reduce((x,y)=>x+y,0)/n;
function ema(a,n){if(a.length<n)return null;let k=2/(n+1),e=a.slice(0,n).reduce((x,y)=>x+y,0)/n;for(let i=n;i<a.length;i++)e=a[i]*k+e*(1-k);return e}
function rsi(a,n=14){if(a.length<=n)return null;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l===0?100:100-100/(1+(g/n)/(l/n))}
function macd(a){if(a.length<35)return null;let e12=ema(a,12),e26=ema(a,26);return e12-e26}
function analyze(rows){
 rows.sort((a,b)=>String(a.date).localeCompare(String(b.date)));let c=rows.map(x=>x.close),v=rows.map(x=>x.volume),last=rows.at(-1),ma5=avg(c,5),ma20=avg(c,20),ma60=avg(c,60),r=rsi(c),m=macd(c),mPrev=macd(c.slice(0,-1)),volAvg=avg(v,20),volRatio=volAvg?last.volume/volAvg:null;
 let score=0,notes=[];
 if(ma5&&ma20&&ma5>ma20){score+=12;notes.push("MA5 高於 MA20，短線趨勢偏多")}else notes.push("短均線尚未呈現多頭排列");
 if(ma20&&ma60&&ma20>ma60){score+=13;notes.push("MA20 高於 MA60，中期趨勢偏多")}else if(ma20&&ma60)notes.push("中期均線尚未多頭排列");
 if(r!==null){if(r>=50&&r<=68){score+=15;notes.push("RSI 動能偏多且未過熱")}else if(r>68){score+=7;notes.push("RSI 偏熱，留意追高風險")}else if(r<35){score+=5;notes.push("RSI 位於低檔，仍需等待轉強確認")}}
 if(m!==null&&mPrev!==null){if(m>0)score+=10;if(m>mPrev){score+=5;notes.push("MACD 動能改善")}else notes.push("MACD 動能未改善")}
 if(volRatio!==null){if(volRatio>=1.2&&last.close>=rows.at(-2).close){score+=15;notes.push("上漲伴隨量能增加")}else if(volRatio<0.8){score+=5;notes.push("成交量低於近期均量")}else score+=8}
 if(ma20&&last.close>ma20)score+=10;
 if(ma60&&last.close>ma60)score+=10;
 score=Math.min(100,score);
 let label=score>=75?"強勢觀察":score>=58?"偏多觀察":score>=42?"中性等待":"弱勢觀察";
 return {symbol:last.symbol,name:last.name,rows,last,score,label,ma5,ma20,ma60,rsi:r,macd:m,volRatio,notes};
}
function render(){
 let grouped={};records.forEach(x=>(grouped[x.symbol]??=[]).push(x));
 let list=Object.values(grouped).filter(x=>x.length>=20).map(analyze).sort((a,b)=>b.score-a.score);
 $("#count").textContent=list.length;$("#bullCount").textContent=list.filter(x=>x.score>=58).length;$("#dataStatus").textContent=records.length?"已載入":"尚未匯入";
 $("#stocks").innerHTML=list.length?list.map(x=>`<div class="stock" data-symbol="${x.symbol}"><div class="ticker">${x.symbol}</div><div class="stock-main"><strong>${esc(x.name)}</strong><small>${x.label} · 收盤 ${fmt(x.last.close)}</small></div><div class="score ${x.score>=58?'green':x.score>=42?'yellow':'red'}">${x.score}<small>AI 分數</small></div></div>`).join(""):'<div class="empty">目前沒有符合分析條件的股票。每檔至少需要 20 筆資料；建議提供 60 筆以上。</div>';
 document.querySelectorAll(".stock").forEach(el=>el.onclick=()=>show(list.find(x=>x.symbol===el.dataset.symbol)));
}
function show(x){selected=x;$("#detail").innerHTML=`<div class="detail-top"><div><h3>${esc(x.name)}（${x.symbol}）</h3><span class="muted">${x.label}</span></div><div class="big ${x.score>=58?'green':'yellow'}">${x.score}</div></div><div class="metrics">${metric("最新收盤",fmt(x.last.close))}${metric("MA5",fmt(x.ma5))}${metric("MA20",fmt(x.ma20))}${metric("MA60",fmt(x.ma60))}${metric("RSI(14)",fmt(x.rsi))}${metric("MACD",fmt(x.macd))}${metric("量比",x.volRatio?x.volRatio.toFixed(2)+"x":"—")}${metric("資料筆數",x.rows.length+" 日")}</div><div class="signal"><b>模型觀察</b><br>${x.notes.map(esc).join("；")}。<br><br><b>風險提醒：</b>此分數不代表買進指令。請另外確認支撐壓力、停損距離、流動性及最新公告。</div>`}
function metric(k,v){return `<div class="metric"><span>${k}</span><b>${v}</b></div>`}
function fmt(v){return v==null||!Number.isFinite(v)?"—":Number(v).toFixed(2)}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("#csvFile").addEventListener("change",async e=>{let f=e.target.files[0];if(!f)return;try{records=parseCSV(await f.text());$("#fileStatus").textContent=`已匯入 ${f.name}，共 ${records.length} 筆 K 線資料`;render()}catch(err){$("#fileStatus").textContent="匯入失敗："+err.message}});
$("#demoBtn").onclick=()=>{records=[];const symbols=[["2330","台積電",920],["2317","鴻海",210],["2454","聯發科",1380],["2382","廣達",285],["2308","台達電",410]];symbols.forEach(([symbol,name,start],j)=>{let p=start;for(let i=0;i<90;i++){let drift=(Math.sin(i/7+j)*.008)+(i>55?.002:-.0003),o=p*(1+(Math.random()-.5)*.012),c=o*(1+drift+(Math.random()-.5)*.018),h=Math.max(o,c)*1.008,l=Math.min(o,c)*.992;p=c;records.push({date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),symbol,name,open:o,high:h,low:l,close:c,volume:30000+Math.random()*50000})}});$("#fileStatus").textContent="已載入隨機示範資料；非真實行情，僅供測試介面與計算流程。";render()};
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
