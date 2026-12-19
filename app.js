const $=s=>document.querySelector(s);
let records=[],selected=null;
const fmt=v=>v==null||!Number.isFinite(v)?"—":Number(v).toFixed(2);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const avg=(a,n)=>a.length<n?null:a.slice(-n).reduce((x,y)=>x+y,0)/n;
function ema(a,n){if(a.length<n)return null;let k=2/(n+1),e=a.slice(0,n).reduce((x,y)=>x+y,0)/n;for(let i=n;i<a.length;i++)e=a[i]*k+e*(1-k);return e}
function rsi(a,n=14){if(a.length<=n)return null;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l===0?100:100-100/(1+(g/n)/(l/n))}
function macd(a){if(a.length<35)return null;return ema(a,12)-ema(a,26)}
function analyze(rows){
 rows.sort((a,b)=>a.date.localeCompare(b.date));const c=rows.map(x=>x.close),v=rows.map(x=>x.volume),last=rows.at(-1);
 const ma5=avg(c,5),ma20=avg(c,20),ma60=avg(c,60),rv=rsi(c),m=macd(c),mp=macd(c.slice(0,-1)),va=avg(v,20),vr=va?last.volume/va:null;
 let score=0,notes=[];
 if(ma5&&ma20&&ma5>ma20){score+=12;notes.push("MA5 高於 MA20，短線趨勢偏多")}else notes.push("短均線尚未呈現多頭排列");
 if(ma20&&ma60&&ma20>ma60){score+=13;notes.push("MA20 高於 MA60，中期趨勢偏多")}
 if(rv!==null){if(rv>=50&&rv<=68){score+=15;notes.push("RSI 動能偏多且未過熱")}else if(rv>68){score+=7;notes.push("RSI 偏熱，留意追高風險")}else if(rv<35){score+=5;notes.push("RSI 位於低檔，仍需等待轉強確認")}}
 if(m!==null&&mp!==null){if(m>0)score+=10;if(m>mp){score+=5;notes.push("MACD 動能改善")}}
 if(vr!==null){if(vr>=1.2&&rows.length>1&&last.close>=rows.at(-2).close){score+=15;notes.push("上漲伴隨量能增加")}else if(vr<.8)score+=5;else score+=8}
 if(ma20&&last.close>ma20)score+=10;if(ma60&&last.close>ma60)score+=10;
 score=Math.min(100,score);const label=score>=75?"強勢觀察":score>=58?"偏多觀察":score>=42?"中性等待":"弱勢觀察";
 return {symbol:last.symbol,name:last.name,market:last.market,rows,last,score,label,ma5,ma20,ma60,rsi:rv,macd:m,volRatio:vr,notes};
}
function render(){
 const grouped={};records.forEach(x=>(grouped[x.symbol]??=[]).push(x));
 const list=Object.values(grouped).filter(x=>x.length>=20).map(analyze).sort((a,b)=>b.score-a.score);
 $("#count").textContent=list.length;$("#bullCount").textContent=list.filter(x=>x.score>=58).length;
 const dates=records.map(x=>x.date).sort();$("#dataStatus").textContent=dates.length?dates.at(-1):"尚未載入";
 $("#stocks").innerHTML=list.length?list.map(x=>`<div class="stock" data-symbol="${x.symbol}"><div class="ticker">${x.symbol}</div><div class="stock-main"><strong>${esc(x.name)}</strong><small>${x.market||""}・${x.label} · 收盤 ${fmt(x.last.close)}</small></div><div class="score ${x.score>=58?'green':x.score>=42?'yellow':'red'}">${x.score}<small>AI 分數</small></div></div>`).join(""):'<div class="empty">尚未累積足夠歷史資料。每檔至少 20 個交易日才會顯示，完整均線分析建議 60 日。</div>';
 document.querySelectorAll(".stock").forEach(el=>el.onclick=()=>show(list.find(x=>x.symbol===el.dataset.symbol)));
}
function show(x){if(!x)return;selected=x;$("#detail").innerHTML=`<div class="detail-top"><div><h3>${esc(x.name)}（${x.symbol}）</h3><span class="muted">${x.market||""}・${x.label}</span></div><div class="big ${x.score>=58?'green':'yellow'}">${x.score}</div></div><div class="metrics">${metric("最新收盤",fmt(x.last.close))}${metric("MA5",fmt(x.ma5))}${metric("MA20",fmt(x.ma20))}${metric("MA60",fmt(x.ma60))}${metric("RSI(14)",fmt(x.rsi))}${metric("MACD",fmt(x.macd))}${metric("量比",x.volRatio?x.volRatio.toFixed(2)+"x":"—")}${metric("資料筆數",x.rows.length+" 日")}</div><div class="signal"><b>模型觀察</b><br>${x.notes.map(esc).join("；")}。<br><br><b>風險提醒：</b>此分數不代表買進指令。請另外確認支撐壓力、停損距離、流動性及最新公告。</div>`}
function metric(k,v){return `<div class="metric"><span>${k}</span><b>${v}</b></div>`}
function parseCSV(text){const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),h=lines[0].split(",").map(x=>x.trim().toLowerCase());const ix=k=>h.indexOf(k);if(!["date","symbol","open","high","low","close","volume"].every(k=>ix(k)>=0))throw Error("CSV 必須有 date,symbol,open,high,low,close,volume 欄位");return lines.slice(1).map(line=>{const a=line.split(",");return {date:a[ix("date")],symbol:a[ix("symbol")],name:a[ix("name")]||a[ix("symbol")],open:+a[ix("open")],high:+a[ix("high")],low:+a[ix("low")],close:+a[ix("close")],volume:+a[ix("volume")],market:"CSV"}}).filter(x=>x.symbol&&Number.isFinite(x.close))}
async function loadMarket(){
 $("#fileStatus").textContent="正在讀取每日收盤資料…";
 try{
  const res=await fetch("./data/history.json?ts="+Date.now(),{cache:"no-store"});
  if(!res.ok)throw Error("尚未找到每日資料檔（HTTP "+res.status+"）");
  const data=await res.json();records=(data.rows||[]).map(x=>({...x,open:+x.open,high:+x.high,low:+x.low,close:+x.close,volume:+x.volume}));
  if(!records.length)throw Error("資料檔目前沒有交易日紀錄");
  $("#connection").textContent="官方收盤資料";$("#connection").className="pill green";
  $("#fileStatus").textContent=`已載入 ${data.rows.length.toLocaleString()} 筆資料；更新日期 ${data.updated_at||"—"}；來源 TWSE／TPEx`;
  render();
 }catch(e){$("#connection").textContent="等待資料";$("#connection").className="pill amber";$("#fileStatus").textContent=e.message+"。請先完成 GitHub Actions 設定，或匯入 CSV。";$("#stocks").innerHTML='<div class="empty">尚未取得官方每日行情資料。</div>'}
}
$("#refreshBtn").onclick=loadMarket;
$("#csvFile").addEventListener("change",async e=>{const f=e.target.files[0];if(!f)return;try{records=parseCSV(await f.text());$("#fileStatus").textContent=`已匯入 ${f.name}，共 ${records.length} 筆資料`;render()}catch(err){$("#fileStatus").textContent="匯入失敗："+err.message}});
loadMarket();
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
