'use strict';
const $=id=>document.getElementById(id),el=(t,v,c)=>{const e=document.createElement(t);if(v!=null)e.textContent=v;if(c)e.className=c;return e},pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'—',money=n=>Number.isFinite(n)?Math.round(n).toLocaleString('zh-TW')+' 元':'—',tdy=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const group=g=>({E:'現金防守',PULLBACK:'抗跌回檔',M:'價格動能',BULL_FLOW:'法人動能',BULL_RSI:'多頭 RSI',BULL_VOLUME:'多頭量價',A:'抗跌相對強度',B:'RSI 回穩',C:'縮量回穩',D:'量價反彈',FLOW:'法人相對強度',LOW:'低波動',STABLE:'資金穩定',BOUNCE:'跌深回彈'})[g]||g;
const ev=e=>({trigger:'熔斷啟動',recover_defense:'恢復熊市保守策略',confirmed_bull:'確認牛市／恢復進攻'})[e.kind]||e.kind;
function stats(id,rows){const a=$(id);a.replaceChildren();for(const [k,v,c] of rows){const x=el('div',null,'stat');x.append(el('span',k),el('strong',v,c));a.append(x);}}
function table(id,heads,rows){const t=$(id);t.replaceChildren();const h=el('tr');for(const v of heads)h.append(el('th',v));const thead=el('thead');thead.append(h);t.append(thead);const b=el('tbody');for(const a of rows){const r=el('tr');for(const x of a)r.append(el('td',x));b.append(r);}t.append(b);}
function render(v,st){
 if(v?.version!=='6.2'||v.complete!==true||v.paperOnly!==true||v.source?.actionsThrough!==v.date||v.source?.indexDate!==v.date||v.date>tdy())throw Error('V6.2 快照尚未驗證');
 const selection=v.selection,d5=selection?.version==='4.0'&&selection.group==='D'&&selection.scope==='上市'&&selection.date===v.date&&selection.mode==='ranking-only';
 if(v.date>='2026-12-24'&&(!d5||!Array.isArray(v.ranks)||v.ranks.length>10||v.ranks.some(r=>!/^上市:\d{4}$/.test(r.id))||v.strategy?.cap===0&&v.ranks.length))throw Error('V4.0 D 純上市榜單未通過驗證');
 const today=tdy(),m=v.market,s=v.strategy,ref=v.reference,p=v.paper,h=v.historical,matched=st?.version==='6.2'&&st.ok===true&&st.date===v.date&&st.requested===v.date,verified=matched&&v.date===today;
 $('status').className='panel'+(verified?'':' alert');$('status').textContent=(verified?'今日盤後已驗證':matched?'最近有效盤後資料，今日尚未更新或休市':'更新未通過驗證，暫停新訊號')+'｜資料日期 '+v.date+'｜'+v.source.quotes+' 檔';
 renderQuick(v.ranks);
 stats('market',[['五級市場',m.label],['距252日高點',pct(m.drawdown)],['V6.2 風控參考策略',group(s.group)],['模擬曝險上限',pct(s.cap)]]);
 $('reason').textContent=(s.locked?'🔴 熔斷中':s.recovered?'🟢 保守策略已恢復':'依市場自動運作')+'｜'+s.reason+'｜'+(s.cap?s.horizon+'交易日持有上限':'禁止新部位')+'｜加權指數 '+m.close.toLocaleString('zh-TW');
 const levels=[['strong','強勢牛市','60%','進攻型'],['mild','溫和牛市','42%','進攻型'],['range','震盪整理','20%','保守型'],['weak','弱勢熊市','20%','保守型'],['extreme','極端熊市','0%','現金']];$('tiers').replaceChildren();
 for(const [k,n,cap,mode] of levels){const row=el('div',null,'tier'+(k===m.state?' current':''));row.append(el('span',n+(k===m.state?'　目前':'')),el('span',cap),el('span',mode));$('tiers').append(row);}
 stats('risk',[['風控近兩月累計',ref.rolling?.known?money(ref.rolling.pnl):'尚未累積'],['近兩月報酬',pct(ref.rolling?.ret)],['熔斷狀態',s.locked?'熔斷中':s.recovered?'保守復甦':'未熔斷'],['參考帳戶淨值',money(ref.equity)]]);
 $('event').textContent=ref.lastEvent?'最近連續風控事件：'+ref.lastEvent.signalDate+' '+ev(ref.lastEvent)+(ref.lastEvent.signalDate<'2026-12-23'?'（歷史回測）':''):'尚無熔斷／復甦事件';
 $('shadow').textContent=ref.shadow?.ready?'30日影子帳戶前段 '+pct(ref.shadow.r1)+'｜後段 '+pct(ref.shadow.r2)+'｜'+(ref.shadow.eligible?'已符合趨緩':'未符合恢復'):(s.locked?'獨立熊市紙上觀察尚在累積':'不在熔斷觀察期');
 $('rankNote').textContent=(verified?'已驗證當日候選：':'最近有效日觀察：')+v.ranks.length+' 檔；'+(d5?'V4.0 短線 D 組｜純上市｜動能排名；風控沿用 V6.2。':'歷史 V6.2 榜單；')+'不強制湊滿10檔。法人方向覆蓋 '+v.source.flowCovered+'/'+v.source.eligible;
 table('ranks',['股票','收盤','停損','停利啟動'],v.ranks.map(r=>[r.rank+'．'+r.id+' '+r.name,r.price.toFixed(2),r.stop.toFixed(2),r.take.toFixed(2)]));
 $('paperNote').textContent=(d5?'原 V6.2 帳戶（非 D 組榜單的績效）｜':'')+(p.start?'開始 '+p.start+'｜截至 '+v.date+'｜'+p.curve.length+' 交易日':'尚未開始：等待授權日之後，第一個有效交易日；0元不代表已獲利。');
 stats('paper',[['總盈虧',money(p.pnl),p.pnl<0?'loss':'gain'],['最大回撤',pct(Math.abs(p.dd))],['已平倉',p.trades+' 筆'],['未平倉',p.open+' 檔']]);
 table('curve',['日期','淨值','持股','策略'],p.curve.slice(-15).reverse().map(q=>[q.date,money(q.equity),q.open,group(q.group)]));
 stats('historic',[['完整指數期間',money(h.fullPnl)],['近半年',money(h.halfPnl)],['半年最大回撤',pct(Math.abs(h.halfDD))],['半年雙倍滑價',money(h.halfSlip2)]]);
 const e=$('events');e.replaceChildren();if(!v.events.length)e.append(el('p','部署後尚無新熔斷或恢復事件。'));else for(const x of v.events.slice(-10).reverse())e.append(el('p',x.signalDate+'｜'+ev(x)));
}
async function refresh(){try{const get=p=>fetch(p+'?t='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()});const [v,s]=await Promise.allSettled([get('./data/v62/latest.json'),get('./data/v62/status.json')]);if(v.status!=='fulfilled')throw Error('尚無V6.2有效快照');render(v.value,s.status==='fulfilled'?s.value:null);}catch(e){$('status').className='panel alert';$('status').textContent='V6.2 資料暫停：'+e.message+'。不發出新訊號。';}}
// Only the owner can obtain quotes or activate a reminder in Telegram.
const bot='https://t.me/AIStockAlertV41_bot',validCode=s=>/^[0-9]{4}$/.test(s);
function updateCommand(){
 const code=$('symbol').value.trim(),price=$('level').value.trim(),ok=validCode(code);
 $('askPrice').href=bot+(ok?'?start=price_'+code:'');
 $('askPrice').textContent=ok?'查 '+code+' 盤中價':'開啟機器人';
 const valid=ok&&/^[0-9]{1,7}(?:[.][0-9]{1,4})?$/.test(price)&&Number(price)>0;
 $('command').hidden=!valid;
 $('command').textContent=valid?'/alert '+code+($('direction').value==='up'?' >= ':' <= ')+price:'';
 $('copied').textContent='請將指令貼到私人機器人並送出，收到設定確認後才生效。';
}
function renderQuick(rows){
 const group=$('quick');group.replaceChildren();
 for(const r of rows){
   const code=r.id.split(':')[1];if(!validCode(code))continue;
   const b=el('button',code+' '+r.name);b.type='button';
   b.addEventListener('click',()=>{$('symbol').value=code;updateCommand();$('askPrice').focus();});
   group.append(b);
 }
}
for(const id of ['symbol','level','direction'])$(id).addEventListener('input',updateCommand);
$('alertForm').addEventListener('submit',async e=>{
 e.preventDefault();updateCommand();
 if(!validCode($('symbol').value.trim())){$('symbol').reportValidity();$('symbol').focus();return;}
 const cmd=$('command').textContent;
 if(!cmd){$('copied').textContent='請輸入大於零的價位，最多四位小數。';return;}
 try{await navigator.clipboard.writeText(cmd);$('copied').textContent='已複製。請在 Telegram 貼上並送出，收到確認後才會啟用。';}
 catch{$('copied').textContent='請長按上方指令複製，再貼到 Telegram 送出。';}
});
updateCommand();
$('refresh').addEventListener('click',refresh);refresh();
