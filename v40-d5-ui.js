'use strict';
const $=id=>document.getElementById(id),el=(t,v,c)=>{const e=document.createElement(t);if(v!=null)e.textContent=v;if(c)e.className=c;return e},pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'—',money=n=>Number.isFinite(n)?Math.round(n).toLocaleString('zh-TW')+' 元':'—',tdy=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const group=g=>({E:'現金防守',PULLBACK:'抗跌回檔',M:'價格動能',BULL_FLOW:'法人動能',BULL_RSI:'多頭 RSI',BULL_VOLUME:'多頭量價',A:'抗跌相對強度',B:'RSI 回穩',C:'縮量回穩',D:'量價反彈',FLOW:'法人相對強度',LOW:'低波動',STABLE:'資金穩定',BOUNCE:'跌深回彈'})[g]||g;
const ev=e=>({trigger:'熔斷啟動',recover_defense:'恢復熊市保守策略',confirmed_bull:'確認牛市／恢復進攻'})[e.kind]||e.kind;
function stats(id,rows){const a=$(id);a.replaceChildren();for(const [k,v,c] of rows){const x=el('div',null,'stat');x.append(el('span',k),el('strong',v,c));a.append(x);}}
function table(id,heads,rows){const t=$(id);t.replaceChildren();const h=el('tr');for(const v of heads)h.append(el('th',v));const thead=el('thead');thead.append(h);t.append(thead);const b=el('tbody');for(const a of rows){const r=el('tr');for(const x of a)r.append(el('td',x));b.append(r);}t.append(b);}
function render(v,st){
 if(v?.version!=='4.0'||v.strategyId!=='D5_NATIVE'||v.complete!==true||v.paperOnly!==true||v.source?.actionsThrough!==v.date||v.date>tdy()||!Array.isArray(v.ranks)||v.ranks.length>10||v.ranks.some(r=>!/^上市:\d{4}$/.test(r.id)))throw Error('D組快照未通過驗證');
 const s=v.strategy,p=v.paper,h=v.historical,matched=st?.strategyId==='D5_NATIVE'&&st.ok===true&&st.date===v.date&&st.requested===v.date,verified=matched&&v.date===tdy();
 $('status').className='panel'+(verified?'':' alert');$('status').textContent=(verified?'今日盤後已驗證':matched?'最近有效盤後資料，今日尚未更新或休市':'更新未通過驗證，暫停新訊號')+'｜'+v.date+'｜上市 '+v.source.quotes+' 檔';
 renderQuick(v.ranks);
 renderLot(v.lotPaper,v.date);
 stats('market',[['股票廣度',pct(s.breadth)],['原生曝險上限',pct(s.cap)],['次日新倉乘數',pct(s.nextRisk)],['組合回撤',pct(s.drawdown)]]);
 $('reason').textContent=(s.locked?'原D組冷卻中，新增部位停止':s.rotationNext?'下一交易日為原策略換股檢查日':'下一交易日非換股檢查日')+'｜市場牛熊不切換策略';
 $('rankNote').textContent=(verified?'已驗證候選：':'最近有效觀察：')+v.ranks.length+' 檔｜原D組動能，單檔配置為比例上限、不是保證成交';
 table('ranks',['股票','收盤','動能','原配置上限'],v.ranks.map(r=>[r.rank+'．'+r.id+' '+r.name,r.price.toFixed(2),pct(r.momentum),pct(r.weight)]));
 const c=v.rankChanges;$('changes').textContent='對比 '+c.previousDate+'｜新進榜：'+(c.added.map(x=>x.name).join('、')||'無')+'｜移出榜：'+(c.removed.map(x=>x.name).join('、')||'無');
 $('paperNote').textContent=p.start?'開始 '+p.start+'｜截至 '+v.date+'｜'+p.curve.length+' 交易日':'2026/12/26 切換授權後首個有效交易日，以100萬元零持股開始；尚未開始，0元不是獲利。';
 stats('paper',[['總盈虧',money(p.pnl),p.pnl<0?'loss':'gain'],['最大回撤',pct(p.dd)],['已平倉',p.trades+' 筆'],['未平倉',p.open+' 檔'],['最近 '+(p.last20?.sessions??0)+'/20 日盈虧',money(p.last20?.pnl)]]);
 table('curve',['日期','淨值','持股'],p.curve.slice(-20).reverse().map(q=>[q.date,money(q.equity),q.open]));
 table('positions',['股票','數量','入場','收盤','下一交易日退出'],p.positions.map(q=>[q.id+' '+q.name,q.qty,q.entry.toFixed(2),q.mark.toFixed(2),q.nextExit||'無']));
 table('orders',['股票','動作','價格','數量'],p.orders.map(q=>[q.id+' '+q.name,q.reason,q.price.toFixed(2),q.qty]));
 stats('historic',[['兩年總盈虧',money(h.fullPnl)],['前一年半',money(h.earlyPnl)],['近半年',money(h.halfPnl)],['兩年最大回撤',pct(h.dd)]]);
}

const signed=n=>Number.isFinite(n)?(n>0?'+':n<0?'−':'')+Math.round(Math.abs(n)).toLocaleString('zh-TW'):'—';
const tone=n=>n>0?'gain':n<0?'loss':'';
let lot=null,backtest=null,historicalMode=false,fixedMode=true,month='2026-12',selected='2026-12-30';
const fixedCodes=['7765','1477','6782','6416','2471','2033','9933','1476','4571','3029'];
const fixedNames=['中華資安','聚陽','視陽','瑞祺電通','資通','佳大','中鼎','儒鴻','鈞興-KY','零壹'];
// 12/21–29 official archived TWSE closes: data/research-web/journal/YYYY-MM-DD.json; no matching corporate actions.
const fixedQuotes=[{"date":"2026-12-21","quotes":[567,292,338,170,98.3,68.8,59.7,390.5,200.5,171.5],"intraday":false},{"date":"2026-12-22","quotes":[614,298,345.5,168.5,101,67.6,58.8,396.5,204,172.5],"intraday":false},{"date":"2026-12-23","quotes":[675,290.5,359,169.5,102,67.6,59,386.5,197,164.5],"intraday":false},{"date":"2026-12-24","quotes":[688,292,361,177,94.3,71,58.4,386.5,196,165.5],"intraday":false},{"date":"2026-12-28","quotes":[643,289,349.5,194.5,84.9,78.1,57.6,379,195,164],"intraday":false},{"date":"2026-12-29","quotes":[707,283,346.5,208.5,91.8,85.9,58.2,376,198.5,170.5],"intraday":false},{"date":"2026-12-30","quotes":[777,278.5,347.5,217,100.5,80.7,58.5,374,193,176],"intraday":true}];
const fixedBuy=1.001*1.001425,fixedSell=.999*(1-.001425-.003);
const fixedCapital=fixedQuotes[0].quotes.reduce((s,p)=>s+p*1000*fixedBuy,0);
function fixedDays(){
 let prev=0;
 return fixedQuotes.map((q,i)=>{const equity=q.quotes.reduce((s,p)=>s+p*1000*fixedSell,0),cum=equity-fixedCapital,pnl=cum-prev;prev=cum;
 return {...q,equity,pnl,cumulativePnl:cum,added:i?0:fixedCapital,open:10,warnings:[],contributed:fixedCapital};});
}
async function refreshFixed(get,v){
 if(v?.complete!==true||v.date<'2026-12-30'||v.source?.actionsThrough!==v.date)return;
 try{const j=await get('./data/research-web/journal/2026-12-30.json');
 if(j.date!=='2026-12-30'||!Array.isArray(j.rows)||j.rows.length<800||!Array.isArray(j.actions)||j.actions.some(a=>fixedCodes.includes(a.id?.split(':')[1])))throw Error('來源或公司行動需核對');
 const quotes=fixedCodes.map(c=>j.rows.find(r=>r[0]===c&&r[2]==='上市')?.[6]);
 if(!quotes.every(p=>Number.isFinite(p)&&p>0))throw Error('欠缺收盤價');
 fixedQuotes[fixedQuotes.length-1]={date:j.date,quotes,intraday:false};if(fixedMode)drawCalendar();
 }catch(e){if(fixedMode)$('calendarSourceNote').textContent+='｜12/30 正式行情尚未核對，仍為舊盤中快照。';}
}
const monthMove=(m,n)=>{const [y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k-1+n,1)).toISOString().slice(0,7);};
function drawCalendar(){
 if(!lot)return;
 const source=fixedMode?fixedDays():historicalMode?backtest?.days:lot.daily;
 if(!source)return;
 const min=fixedMode?'2026-12':historicalMode?backtest.from.slice(0,7):lot.authorizedAfter.slice(0,7),max=fixedMode?'2026-12':historicalMode?backtest.to.slice(0,7):tdy().slice(0,7);month=month<min?min:month>max?max:month;
 $('calendarSourceNote').textContent=fixedMode?'12/24榜單回推至12/21收盤，各1,000股固定持有，不換股；含原費率，非當時選股或正式帳本。12/25～27休市。':historicalMode?'歷史模擬回測｜與正式紙上帳戶分開':'正式切換後紙上紀錄';$('liveCal').setAttribute('aria-pressed',String(!historicalMode&&!fixedMode));$('backtestCal').setAttribute('aria-pressed',String(historicalMode));$('fixedCal').setAttribute('aria-pressed',String(fixedMode));
 const [y,m]=month.split('-').map(Number),calendar=$('calDays'),rows=source.filter(d=>d.date.startsWith(month)),byDay=new Map(rows.map(d=>[d.date,d]));
 $('monthLabel').textContent=y+' 年 '+m+' 月';$('monthPrev').disabled=month<=min;$('monthNext').disabled=month>=max;
 const sum=rows.reduce((a,d)=>a+d.pnl,0),topup=rows.reduce((a,d)=>a+d.added,0);
 stats('monthStats',fixedMode?[['截至有效收盤淨損益',signed(rows.filter(r=>!r.intraday).reduce((a,r)=>a+r.pnl,0))+' 元',tone(rows.filter(r=>!r.intraday).reduce((a,r)=>a+r.pnl,0))],...(rows.some(r=>r.intraday)?[['含12/30盤中暫估',signed(sum)+' 元',tone(sum)]]:[]),['模擬投入本金',money(topup)]]:[['本月淨損益',rows.length?signed(sum)+' 元':'—',tone(sum)],['本月新增本金',rows.length?money(topup):'—']]);
 calendar.replaceChildren();
 const offset=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7,days=new Date(Date.UTC(y,m,0)).getUTCDate();
 for(let i=0;i<offset;i++)calendar.append(el('div'));
 for(let i=1;i<=days;i++){const d=month+'-'+String(i).padStart(2,'0'),r=byDay.get(d),cell=el(r?'button':'div',null,'cellday '+(r?tone(r.pnl):d>tdy()?'future':''));
  cell.append(el('span',i+(r?.intraday?' 暫':'')),el('strong',r?signed(r.pnl):'—'));
  if(r){cell.type='button';cell.setAttribute('aria-pressed',String(d===selected));cell.setAttribute('aria-label',d+' 盈虧 '+signed(r.pnl)+' 元');cell.addEventListener('click',()=>{selected=d;drawCalendar();});}
  calendar.append(cell);
 }
 const detail=$('calDetail');detail.replaceChildren();
 const r=byDay.get(selected);if(!r){detail.append(el('p',rows.length?'點選交易日查看成交、盈虧與本金。':'本月尚無已驗證紙上交易日；不填入虛構盈虧。'));return;}
 detail.append(el('h3',r.date+'｜'+signed(r.pnl)+' 元',tone(r.pnl)));
 const t=el('p','淨值 '+money(r.equity)+'｜新增本金 '+money(r.added)+'｜未平倉 '+r.open+' 檔');detail.append(t);
 if(fixedMode){detail.append(el('p',(r.intraday?'12/30 10:12–10:17 台灣時間 Yahoo 股市盤中快照，非即時刷新或收盤。':'已封存 TWSE 日K 收盤價。')+'｜累計淨損益 '+signed(r.cumulativePnl)+' 元'));for(let i=0;i<fixedCodes.length;i++)detail.append(el('p',fixedCodes[i]+' '+fixedNames[i]+'｜成本價 '+fixedQuotes[0].quotes[i]+'｜'+(r.intraday?'盤中':'收盤')+' '+r.quotes[i]+'｜累計 '+signed(1000*(r.quotes[i]*fixedSell-fixedQuotes[0].quotes[i]*fixedBuy))+' 元'));return;}
 if(!historicalMode)detail.append(el('p','已完成交易損益變動 '+signed(r.realizedChange)+' 元｜買 '+r.buys+' 筆・賣 '+r.sells+' 筆'));else detail.append(el('p','歷史模擬｜累計投入 '+money(r.contributed)+'｜累計損益 '+signed(r.cumulativePnl)+' 元'));
 for(const o of r.orders??[])detail.append(el('p',o.id+' '+o.name+' '+o.reason+' '+o.qty+' 股 @ '+o.price.toFixed(2)));
 for(const w of r.warnings)detail.append(el('p','⚠ '+w,'note'));
}
function renderLot(p,date){
 if(!p||p.mode!=='D5_ONE_LOT'||p.lotSize!==1000||p.capitalLimit!==null||p.reference!=='D5_NATIVE'||p.paperOnly!==true||!Array.isArray(p.daily)||!Array.isArray(p.positions)||!Array.isArray(p.orders)||p.daily.some((d,i)=>d.date<=p.authorizedAfter||d.date>date||i&&d.date<=p.daily[i-1].date||!Number.isFinite(d.pnl)))throw Error('每張制資料未通過驗證');
 lot=p;
 $('lotNote').textContent=p.start?'自 '+p.start+' 起｜截至 '+date+'｜'+p.daily.length+' 個已驗證交易日':'2026/12/26 切換後首個有效交易日開始；尚未成交，不補填過往績效。';
 stats('lotStats',[['累積總盈虧',p.start?signed(p.pnl)+' 元':'—',tone(p.pnl)],['累計投入本金',money(p.contributed)],['未平倉市值',money(p.marketValue)],['前十名各1張估算',money(p.candidateCost)],['已平倉損益',p.start?money(p.realized):'—',tone(p.realized)],['未實現損益',p.start?money(p.unrealized):'—',tone(p.unrealized)],['最近 '+p.last20.sessions+'/20 日盈虧',p.start?signed(p.last20.pnl)+' 元':'—',tone(p.last20.pnl)],['未平倉',p.open+' 檔']]);
 table('lotPositions',['股票','股數','進場價','收盤','損益'],p.positions.map(q=>[q.id+' '+q.name,q.qty,q.entry.toFixed(2),q.mark.toFixed(2),signed(q.pnl)+' 元']));
 table('lotOrders',['股票','動作','股數','成交價','含費用金額'],p.orders.map(q=>[q.id+' '+q.name,q.reason,q.qty,q.price.toFixed(2),money(q.amount)]));
 if(!historicalMode&&!fixedMode)selected=p.daily.at(-1)?.date??null;drawCalendar();
}
$('monthPrev').addEventListener('click',()=>{month=monthMove(month,-1);selected=null;drawCalendar();});
$('monthNext').addEventListener('click',()=>{month=monthMove(month,1);selected=null;drawCalendar();});

function renderBacktest(b){
 if(b.mode!=='D5_ONE_LOT_BACKTEST'||b.reference!=='D5_NATIVE'||b.lotSize!==1000||b.capitalLimit!==null||b.paperOnly!==true||!Array.isArray(b.days)||b.days.length!==b.total.sessions||b.days.some((r,i)=>r.date<b.from||r.date>b.to||i&&r.date<=b.days[i-1].date||!Number.isFinite(r.pnl))||Math.abs(b.days.reduce((s,x)=>s+x.pnl,0)-b.total.pnl)>1e-5)throw Error('回測資料未通過驗證');
 backtest=b;$('backtestCal').disabled=false;
 $('backtestNote').textContent=b.from+' ～ '+b.to+'｜'+b.total.sessions+'個交易日｜每筆1,000股、沒有本金上限';
 stats('backtestStats',[['兩年總盈虧',money(b.total.pnl),tone(b.total.pnl)],['累計投入本金',money(b.total.contributed)],['期末淨值',money(b.total.equity)],['最高持股市值',money(b.total.peakMarketValue)],['最大回撤（時間加權）',pct(b.total.dd)],['最大金額回撤',money(b.total.ddCash)],['已平倉勝率',pct(b.total.win)],['雙倍滑價盈虧',money(b.stress.total.pnl),tone(b.stress.total.pnl)]]);
 table('backtestPeriods',['區間','每張制盈虧','已平倉勝率','每張制回撤','原配置參考'],[['前一年半',b.early],['近半年',b.half],['兩年',b.total]].map(([n,r])=>[n,signed(r.pnl)+' 元',pct(r.win),pct(r.dd),signed(r.nativePnl)+' 元']));
 $('backtestWarnings').textContent='估算注意：'+b.total.warningDays+'個交易日有資料警示（公司行動 '+(b.warningCounts['公司行動待核對']||0)+' 筆、缺當日收盤價 '+(b.warningCounts['缺當日收盤價，沿用最近有效價']||0)+' 筆）；上述金額為模型估算而非無誤差的實盤績效。切換「兩年一張制回測」即可按月查看歷史日曆。';
 if(historicalMode)drawCalendar();
}
$('liveCal').addEventListener('click',()=>{if(!lot)return;historicalMode=false;fixedMode=false;month=tdy().slice(0,7);selected=lot.daily.at(-1)?.date??null;drawCalendar();});
$('backtestCal').addEventListener('click',()=>{if(!backtest||!lot)return;historicalMode=true;fixedMode=false;month=backtest.to.slice(0,7);selected=backtest.to;drawCalendar();});
$('fixedCal').addEventListener('click',()=>{if(!lot)return;fixedMode=true;historicalMode=false;month='2026-12';selected='2026-12-30';drawCalendar();});
async function refresh(){
 const get=p=>fetch(p+'?t='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()});
 const [v,s,b]=await Promise.allSettled([get('./data/v40-d5/latest.json'),get('./data/v40-d5/status.json'),get('./data/v40-d5/backtest-one-lot.json')]);
 try{if(v.status!=='fulfilled')throw Error('尚無D組有效快照');render(v.value,s.status==='fulfilled'?s.value:null);await refreshFixed(get,v.value);}catch(e){$('status').className='panel alert';$('status').textContent='V4.0 D組資料暫停：'+e.message+'。不發出新訊號。';}
 try{if(b.status!=='fulfilled')throw Error('尚無每張制歷史結果');renderBacktest(b.value);}catch(e){$('backtestNote').textContent='歷史回測未同步：'+e.message;$('backtestCal').disabled=true;}
}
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
