'use strict';
const $=id=>document.getElementById(id),el=(t,v,c)=>{const e=document.createElement(t);if(v!=null)e.textContent=v;if(c)e.className=c;return e},pct=n=>Number.isFinite(n)?(n*100).toFixed(2)+'%':'—',money=n=>Number.isFinite(n)?Math.round(n).toLocaleString('zh-TW')+' 元':'—',tdy=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const group=g=>({E:'現金防守',PULLBACK:'抗跌回檔',M:'價格動能',BULL_FLOW:'法人動能',BULL_RSI:'多頭 RSI',BULL_VOLUME:'多頭量價',A:'抗跌相對強度',B:'RSI 回穩',C:'縮量回穩',D:'量價反彈',FLOW:'法人相對強度',LOW:'低波動',STABLE:'資金穩定',BOUNCE:'跌深回彈'})[g]||g;
const ev=e=>({trigger:'熔斷啟動',recover_defense:'恢復熊市保守策略',confirmed_bull:'確認牛市／恢復進攻'})[e.kind]||e.kind;
function stats(id,rows){const a=$(id);a.replaceChildren();for(const [k,v,c] of rows){const x=el('div',null,'stat');x.append(el('span',k),el('strong',v,c));a.append(x);}}
function table(id,heads,rows){const t=$(id);t.replaceChildren();const h=el('tr');for(const v of heads)h.append(el('th',v));const thead=el('thead');thead.append(h);t.append(thead);const b=el('tbody');for(const a of rows){const r=el('tr');for(const x of a)r.append(el('td',x));b.append(r);}t.append(b);}
// A late-arriving or cached pre-cutover snapshot must not present old rules as current advice.
function distributionVerified(v,st){
 if(v?.date<'2026-12-31')return true;
 const d=v?.strategy?.distribution;return v?.strategy?.ruleRevision==='D5_PV_20261231'&&st?.ruleRevision==='D5_PV_20261231'&&d?.enabled===true&&d.signalFrom==='2026-12-31'&&d.profit===.10&&d.nearPeak===.90&&d.volumeRatio===1.5&&d.maxCloseReturn===.005&&d.actionQuietDays===20&&Array.isArray(d.signals);
}
// Read-only advice from the same formal D5 account and exit state as Telegram.
function rankAdvice(v,st){
 const p=v?.paper,l=v?.lotPaper,s=v?.strategy,rs=Array.isArray(v?.ranks)?v.ranks:[];
 const unique=xs=>Array.isArray(xs)&&xs.every(x=>/^上市:\d{4}$/.test(x?.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
 const ok=distributionVerified(v,st)&&st?.strategyId==='D5_NATIVE'&&st.ok===true&&st.date===v?.date&&st.requested===v.date&&v.strategyId==='D5_NATIVE'&&v.complete===true&&v.paperOnly===true&&v.source?.actionsThrough===v.date&&v.date<=tdy()&&s?.group==='D'&&s.horizon===5&&[0,.5,1].includes(s.nextRisk)&&s.locked===(s.nextRisk===0)&&typeof s.rotationNext==='boolean'&&p?.start==='2026-12-21'&&p.start===l?.start&&l.mode==='D5_ONE_LOT'&&l.reference==='D5_NATIVE'&&l.paperOnly===true&&l.daily?.at(-1)?.date===v.date&&p.curve?.at(-1)?.date===v.date&&unique(p.positions)&&unique(l.positions)&&unique(rs);
 if(!ok)return {ok:false,rows:rs.map(r=>({id:r.id,label:'待確認'})),exits:[],holdings:[]};
 const refs=new Map(p.positions.map(q=>[q.id,q])),held=new Map(l.positions.map(q=>[q.id,q])),ranked=new Set(rs.map(r=>r.id));
 const reason=q=>q.pending||refs.get(q.id)?.nextExit||refs.get(q.id)?.pending||null;
 const potential=s.rotationNext&&!s.locked&&s.nextRisk>0&&p.positions.length-p.positions.filter(q=>q.nextExit||q.pending).length<10;
 const rows=rs.map(r=>{
  const h=held.get(r.id),exit=h&&reason(h);
  return {id:r.id,label:exit?'賣出':h?'續抱':potential&&!refs.has(r.id)&&r.weight>0?'買進候選':'等待'};
 });
 const exits=l.positions.filter(q=>!ranked.has(q.id)&&reason(q)).map(q=>({id:q.id,name:q.name,reason:reason(q)}));
 return {ok:true,rows,exits,holdings:l.positions.map(q=>({id:q.id,label:reason(q)?'賣出':'續抱'}))};
}
let formalRankAdvice=null;
function liveRankAdvice(code,baseDate){
 const a=formalRankAdvice;if(!a?.ok||a.date!==baseDate||!/^\d{4}$/.test(code))return '待確認';
 return a.labels.get('上市:'+code)||'等待';
}
function notifyLiveAdvice(){if(typeof window!=='undefined')window.D5RefreshLiveAdvice?.();}
function withholdRankAdvice(){
 formalRankAdvice=null;notifyLiveAdvice();
 for(const cell of $('ranks').querySelectorAll('tbody td[data-rank-advice]')){cell.textContent='待確認';cell.className='advice-wait';}
 $('rankExits').textContent='榜外賣出訊號：資料待確認';
}
function renderRankAdvice(v,st){
 const a=rankAdvice(v,st);
 formalRankAdvice={ok:a.ok,date:v.date,labels:new Map([...a.holdings,...a.rows].map(x=>[x.id,x.label]))};notifyLiveAdvice();
 // Preserve the formal price/date as a separate reference; the quote layer
 // may update only this cell, never the order, momentum or advice columns.
 const tableNode=$('ranks');tableNode.replaceChildren();
 const head=el('thead'),heading=el('tr');for(const label of ['股票','股價／收盤','買賣建議','動能'])heading.append(el('th',label));head.append(heading);tableNode.append(head);
 const body=el('tbody');
 for(const [i,r] of v.ranks.entries()){
  const row=el('tr'),price=el('td',r.price.toFixed(2)),advice=el('td',a.rows[i].label);
  Object.assign(price.dataset,{quoteCode:r.id.slice(3),quoteDate:v.date,quotePrice:String(r.price)});advice.dataset.rankAdvice='true';
  price.append(el('span',v.date+' 正式收盤','quote-time'));
  row.append(el('td',r.rank+'．'+r.id.slice(3)+' '+r.name),price,advice,el('td',pct(r.momentum)));body.append(row);
 }
 tableNode.append(body);if(typeof window!=='undefined')window.D5RefreshFormalPrices?.();
 for(const cell of $('ranks').querySelectorAll('tbody td[data-rank-advice]'))cell.className=cell.textContent==='買進候選'?'advice-buy':cell.textContent==='賣出'?'advice-sell':cell.textContent==='續抱'?'advice-hold':'advice-wait';
 $('rankExits').textContent='榜外賣出訊號：'+(!a.ok?'資料待確認':a.exits.map(x=>x.id.slice(3)+' '+x.name+'（'+x.reason+'）').join('、')||'無');
}
function render(v,st){
 if(v?.version!=='4.0'||v.strategyId!=='D5_NATIVE'||v.complete!==true||v.paperOnly!==true||v.source?.actionsThrough!==v.date||v.date>tdy()||!Array.isArray(v.ranks)||v.ranks.length>10||v.ranks.some(r=>!/^上市:\d{4}$/.test(r.id)))throw Error('D組快照未通過驗證');
 const s=v.strategy,p=v.paper,h=v.historical,matched=distributionVerified(v,st)&&st?.strategyId==='D5_NATIVE'&&st.ok===true&&st.date===v.date&&st.requested===v.date,verified=matched&&v.date===tdy();
 $('status').className='panel'+(verified?'':' alert');$('status').textContent=(verified?'今日盤後已驗證':matched?'最近有效盤後資料，今日尚未更新或休市':'更新未通過驗證，暫停新訊號')+'｜'+v.date+'｜上市 '+v.source.quotes+' 檔';
 renderQuick(v.ranks);
 lotRisk=v.strategy;renderLot(v.lotPaper,v.date);
 stats('market',[['股票廣度',pct(s.breadth)],['原生曝險上限',pct(s.cap)],['次日新倉乘數',pct(s.nextRisk)],['組合回撤',pct(s.drawdown)]]);
 $('reason').textContent=(s.locked?'原D組冷卻中，新增部位停止':s.rotationNext?'下一交易日為原策略換股檢查日':'下一交易日非換股檢查日')+'｜市場牛熊不切換策略'+(s.distribution?.enabled?'｜量價背離獲利保護已啟用':'')+(s.retentionAfter?'｜'+(s.retentionLimitNext===20?'前20續抱緩衝已生效；新進場限前10':'前20續抱緩衝自12/31盤後起；目前顯示原版有效訊號'):'');
 $('rankNote').textContent=v.date+' 正式收盤榜單｜'+(verified?'已驗證候選：':'最近有效觀察：')+v.ranks.length+' 檔｜股價可更新；正式動能、名次及訊號僅盤後更新；非保證成交'+(matched&&!verified?'｜最近有效盤後建議，非今日新訊號':'');
 renderRankAdvice(v,st);
 const c=v.rankChanges;$('changes').textContent='對比 '+c.previousDate+'｜新進榜：'+(c.added.map(x=>x.name).join('、')||'無')+'｜移出榜：'+(c.removed.map(x=>x.name).join('、')||'無');
 $('paperNote').textContent=p.start?'開始 '+p.start+'｜截至 '+v.date+'｜'+p.curve.length+' 交易日':'自2026/12/21起依原策略重播紙上帳戶；尚無已驗證交易日。';
 stats('paper',[['總盈虧',money(p.pnl),p.pnl<0?'loss':'gain'],['最大回撤',pct(p.dd)],['已平倉',p.trades+' 筆'],['未平倉',p.open+' 檔'],['最近 '+(p.last20?.sessions??0)+'/20 日盈虧',money(p.last20?.pnl)]]);
 table('curve',['日期','淨值','持股'],p.curve.slice(-20).reverse().map(q=>[q.date,money(q.equity),q.open]));
 table('positions',['股票','數量','入場','收盤','下一交易日退出'],p.positions.map(q=>[q.id+' '+q.name,q.qty,q.entry.toFixed(2),q.mark.toFixed(2),q.nextExit||'無']));
 table('orders',['股票','動作','價格','數量'],p.orders.map(q=>[q.id+' '+q.name,q.reason,q.price.toFixed(2),q.qty]));
 stats('historic',[['兩年總盈虧',money(h.fullPnl)],['前一年半',money(h.earlyPnl)],['近半年',money(h.halfPnl)],['兩年最大回撤',pct(h.dd)]]);
}

const signed=n=>Number.isFinite(n)?(n>0?'+':n<0?'−':'')+Math.round(Math.abs(n)).toLocaleString('zh-TW'):'—';
const tone=n=>n>0?'gain':n<0?'loss':'';
let lot=null,backtest=null,historicalMode=false,month=tdy().slice(0,7),selected=null,followLive=true;
let lotTemp=null,lotTicks=new Map(),lotDelay=new Map(),lotDay='',lotBusy=false,lotNote='等待正式帳戶及報價',lotRisk=null,lotDate=null,lotLastCheck=null;
const getJSON=async(p,ms=10000)=>{const r=await fetch(p,{cache:'no-store',signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
const observed=t=>Number.isFinite(t?.observedAt)?t.observedAt:t?.at;
const fresh=(t,now)=>Number.isFinite(t?.at)&&Number.isFinite(observed(t))&&t.at<=now+2000&&observed(t)>=t.at-2000&&observed(t)<=now+2000&&now-observed(t)<=300000&&new Date(t.at+8*3600000).toISOString().slice(0,10)===tdy()&&new Date(observed(t)+8*3600000).toISOString().slice(0,10)===tdy();
const session=now=>{const d=new Date(now+8*3600000),m=d.getUTCHours()*60+d.getUTCMinutes();return d.getUTCDay()>=1&&d.getUTCDay()<=5&&m>=540&&m<810;};
async function refreshLot(){
 if(lotBusy||!lot||document.hidden)return;lotBusy=true;
 try{
  const day=tdy(),now=Date.now(),p=lot,asof=lotDate;lotLastCheck=now;
  if(lotDay!==day){lotDay=day;lotTicks.clear();lotDelay.clear();lotTemp=null;}
  if(asof===day){lotTemp=null;lotNote='今日正式收盤已核對';return;}
  if(!session(now)){lotNote=lotTemp?'保留今日最後盤中暫估，等待正式收盤':'等待下一個有效盤後資料';return;}
  const pendingTrade=lotRisk?.rotationNext||lotRisk?.locked||p.positions.some(q=>q.pending);
  if(!p.positions.length){lotTemp=null;lotNote='目前無持股，等待正式收盤紀錄';return;}
  const c=await getJSON('./data/v40-d5/intraday-endpoint.json?t='+now);
  if(c.schema!==1||!/^https:\/\/ai-stock-intraday-d5\.[a-z0-9-]+\.workers\.dev\/batch$/.test(c.url))throw Error('報價端點未通過驗證');
  const j=await getJSON(c.url.replace(/\/batch$/,'/holdings')+'?date='+asof,30000),received=Date.now();
  if(lot!==p)return;
  if(j?.schema!==1||j.build!=='d5-rank-2'||j.date!==day||j.baseDate!==asof||j.session!==true||!Array.isArray(j.ticks)||j.expected!==p.positions.length||!Number.isFinite(j.checkedAt)||Math.abs(received-j.checkedAt)>120000)throw Error('盤中報價未通過核對');
  const holdings=new Map(p.positions.map(q=>[q.id.slice(3),q]));
  for(const code of j.invalidCodes??[]){lotTicks.delete(code);lotDelay.delete(code);}
  let actionMismatch=false;
  for(const [code,ref] of Object.entries(j.references??{})){const h=holdings.get(code);if(h&&Number.isFinite(ref)&&Math.abs(ref-h.mark)>1e-5){actionMismatch=true;lotTicks.delete(code);lotDelay.delete(code);}}
  for(const t of j.delayedTicks??[]){const h=holdings.get(t.code);if(!h||t.source!=='Yahoo 延遲行情'||!Number.isFinite(t.at)||t.at>received+2000||new Date(t.at+8*3600000).toISOString().slice(0,10)!==day||!Number.isFinite(t.price)||t.price<=0||!Number.isFinite(t.previous)||Math.abs(t.previous-h.mark)>1e-5)continue;const old=lotDelay.get(t.code);if(!old||t.at>=old.at)lotDelay.set(t.code,t);}

  for(const t of j.ticks){const h=holdings.get(t.code);if(!h||!fresh(t,received)||!Number.isFinite(t.price)||t.price<=0||!Number.isFinite(t.previous))continue;if(Math.abs(t.previous-h.mark)>1e-5){actionMismatch=true;lotTicks.delete(t.code);lotDelay.delete(t.code);continue;}if(!lotTicks.has(t.code)||observed(lotTicks.get(t.code))<=observed(t))lotTicks.set(t.code,t);}
  if(actionMismatch){lotTemp=null;lotNote='部分持股參考價與最近收盤不符，待公司行動核對';return;}
  for(const [code,t] of lotTicks)if(!fresh(t,received))lotTicks.delete(code);
  lotNote='盤中5分鐘內有效報價 '+lotTicks.size+'/'+p.positions.length+'｜最後檢查 '+new Date(received+8*3600000).toISOString().slice(11,19)+'｜來源返回 '+(j.counts?.returned??0)+' 檔、缺成交價 '+(j.counts?.noPrice??0)+' 檔｜Yahoo 近5分 '+(j.backup?.recent??0)+' 檔、較舊延遲 '+(j.backup?.delayed??0)+' 檔'+(j.backup?.blocked?'（備援限流）':'');
  if(lotTicks.size!==p.positions.length){lotTemp=null;lotNote+='｜尚未填入今日損益';return;}
  if(pendingTrade){lotTemp=null;lotNote+='｜今日可能換股或保護交易，僅顯示昨日持倉個股估值；等待正式成交';return;}
  const sell=.999*(1-.001425-.003),delta=p.positions.reduce((sum,h)=>sum+h.qty*(lotTicks.get(h.id.slice(3)).price-h.mark)*sell,0);
  lotTemp={date:day,intraday:true,pnl:delta,equity:p.equity+delta,added:0,contributed:p.contributed,cumulativePnl:p.pnl+delta,open:p.open,warnings:[],orders:[],checkedAt:received};
  lotNote+='｜現有持股估值，非正式成交'+([...lotTicks.values()].some(t=>t.source==='Yahoo 延遲行情')?'（含Yahoo延遲行情）':'');
 }catch(e){lotTemp=null;lotNote='盤中行情暫未完整：'+e.message+'；保留最近正式損益';}
 finally{lotBusy=false;drawLotPositions();if(!historicalMode){if(followLive){month=tdy().slice(0,7);selected=(lotTemp??lot.daily.at(-1))?.date??null;}drawCalendar();}}
}
const monthMove=(m,n)=>{const [y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k-1+n,1)).toISOString().slice(0,7);};
function drawCalendar(){
 if(!lot)return;
 const source=historicalMode?backtest?.days:[...lot.daily,...(lotTemp&&lotTemp.date>lotDate&&lotTemp.date===tdy()?[lotTemp]:[])];
 if(!source)return;
 const min=historicalMode?backtest.from.slice(0,7):lot.authorizedAfter.slice(0,7),max=historicalMode?backtest.to.slice(0,7):tdy().slice(0,7);month=month<min?min:month>max?max:month;
 $('calendarSourceNote').textContent=historicalMode?'歷史模擬回測｜與正式紙上帳戶分開':'12/21 起依當時已知前日訊號重播，每5交易日換股檢查；12/21–12/30 為回溯模擬，非當時成交。正式收盤核對至 '+lotDate+'｜'+lotNote;
 $('liveCal').setAttribute('aria-pressed',String(!historicalMode));$('backtestCal').setAttribute('aria-pressed',String(historicalMode));
 const [y,m]=month.split('-').map(Number),calendar=$('calDays'),rows=source.filter(d=>d.date.startsWith(month)),byDay=new Map(rows.map(d=>[d.date,d]));
 $('monthLabel').textContent=y+' 年 '+m+' 月';$('monthPrev').disabled=month<=min;$('monthNext').disabled=month>=max;
 const sum=rows.filter(r=>!r.intraday).reduce((a,d)=>a+d.pnl,0),topup=rows.reduce((a,d)=>a+d.added,0);
 stats('monthStats',historicalMode?[['本月淨損益',rows.length?signed(sum)+' 元':'—',tone(sum)],['本月新增本金',rows.length?money(topup):'—']]:[['截至 '+lotDate+' 累計淨損益',signed(lot.pnl)+' 元',tone(lot.pnl)],...(lotTemp?[['含盤中暫估',signed(lotTemp.cumulativePnl)+' 元',tone(lotTemp.cumulativePnl)]]:[]),['本月正式淨損益',rows.length?signed(sum)+' 元':'—',tone(sum)],['本月新增本金',rows.length?money(topup):'—']]);
 calendar.replaceChildren();
 const offset=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7,days=new Date(Date.UTC(y,m,0)).getUTCDate();
 for(let i=0;i<offset;i++)calendar.append(el('div'));
 for(let i=1;i<=days;i++){const d=month+'-'+String(i).padStart(2,'0'),r=byDay.get(d),cell=el(r?'button':'div',null,'cellday '+(r?tone(r.pnl):d>tdy()?'future':''));
  cell.append(el('span',i+(r?.intraday?' 暫':'')),el('strong',r?signed(r.pnl):'—'));
  if(r){cell.type='button';cell.setAttribute('aria-pressed',String(d===selected));cell.setAttribute('aria-label',d+' 盈虧 '+signed(r.pnl)+' 元');cell.addEventListener('click',()=>{selected=d;if(!historicalMode)followLive=false;drawCalendar();});}
  calendar.append(cell);
 }
 const detail=$('calDetail');detail.replaceChildren();
 const r=byDay.get(selected);if(!r){detail.append(el('p',rows.length?'點選交易日查看成交、盈虧與本金。':'本月尚無已驗證紙上交易日；不填入虛構盈虧。'));return;}
 detail.append(el('h3',r.date+'｜'+signed(r.pnl)+' 元',tone(r.pnl)));
 const t=el('p','淨值 '+money(r.equity)+'｜新增本金 '+money(r.added)+'｜未平倉 '+r.open+' 檔');detail.append(t);
 if(r.intraday){detail.append(el('p','現有持股盤中暫估｜非正式交易日帳目｜累計 '+signed(r.cumulativePnl)+' 元'));return;}
 if(!historicalMode)detail.append(el('p',(r.date<=lot.replay.through?'回溯模擬｜':'正式紙上追蹤｜')+'已完成交易損益變動 '+signed(r.realizedChange)+' 元｜買 '+r.buys+' 筆・賣 '+r.sells+' 筆｜累計 '+signed(r.cumulativePnl)+' 元'));else detail.append(el('p','歷史模擬｜累計投入 '+money(r.contributed)+'｜累計損益 '+signed(r.cumulativePnl)+' 元'));
 for(const o of r.orders??[])detail.append(el('p',o.id+' '+o.name+' '+o.reason+' '+o.qty+' 股 @ '+o.price.toFixed(2)));
 for(const w of r.warnings)detail.append(el('p','⚠ '+w,'note'));
}
function drawLotPositions(){
 if(!lot)return;
 const now=Date.now(),sell=.999*(1-.001425-.003);
 table('lotPositions',['股票','股數','進場價','正式收盤','正式累計損益','盤中確認價','盤中累計估算損益','來源與時間'],lot.positions.map(q=>{
  const recent=lotTicks.get(q.id.slice(3)),delay=lotDelay.get(q.id.slice(3)),t=fresh(recent,now)?recent:delay,valid=lotDate!==tdy()&&!!t&&Number.isFinite(t.at)&&new Date(t.at+8*3600000).toISOString().slice(0,10)===tdy()&&Math.abs(t.previous-q.mark)<=1e-5;
  return [q.id+' '+q.name,q.qty,q.entry.toFixed(2),q.mark.toFixed(2),signed(q.pnl)+' 元',valid?t.price.toFixed(2):'—',valid?signed(q.pnl+q.qty*(t.price-q.mark)*sell)+' 元':'—',valid?(t.source||'TWSE MIS')+' '+new Date(observed(t)+8*3600000).toISOString().slice(11,19)+(fresh(t,now)?'':'（超過5分，不列入總計）'):'—'];
 }));
}
function renderLot(p,date){
 if(!p||p.mode!=='D5_ONE_LOT'||p.lotSize!==1000||p.capitalLimit!==null||p.reference!=='D5_NATIVE'||p.authorizedAfter!=='2026-12-20'||p.replay?.through!=='2026-12-30'||p.paperOnly!==true||!Array.isArray(p.daily)||!Array.isArray(p.positions)||!Array.isArray(p.orders)||p.daily.some((d,i)=>d.date<=p.authorizedAfter||d.date>date||i&&d.date<=p.daily[i-1].date||!Number.isFinite(d.pnl)))throw Error('每張制資料未通過驗證');
 if(lotDate!==date){lotTemp=null;lotTicks.clear();lotDelay.clear();lotNote='等待盤中報價';}lot=p;lotDate=date;
 $('lotNote').textContent=p.start?'自 '+p.start+' 起｜截至 '+date+'｜'+p.daily.length+' 個已驗證交易日（12/21–12/30 為回溯模擬）':'自 2026/12/21 依原策略重播，尚無已驗證交易日。';
 stats('lotStats',[['累積總盈虧',p.start?signed(p.pnl)+' 元':'—',tone(p.pnl)],['累計投入本金',money(p.contributed)],['未平倉市值',money(p.marketValue)],['前十名各1張估算',money(p.candidateCost)],['已平倉損益',p.start?money(p.realized):'—',tone(p.realized)],['未實現損益',p.start?money(p.unrealized):'—',tone(p.unrealized)],['最近 '+p.last20.sessions+'/20 日盈虧',p.start?signed(p.last20.pnl)+' 元':'—',tone(p.last20.pnl)],['未平倉',p.open+' 檔']]);
 drawLotPositions();
 table('lotOrders',['股票','動作','股數','成交價','含費用金額'],p.orders.map(q=>[q.id+' '+q.name,q.reason,q.qty,q.price.toFixed(2),money(q.amount)]));
 if(!historicalMode&&followLive)selected=p.daily.at(-1)?.date??null;drawCalendar();refreshLot();
}
$('monthPrev').addEventListener('click',()=>{month=monthMove(month,-1);selected=null;if(!historicalMode)followLive=false;drawCalendar();});
$('monthNext').addEventListener('click',()=>{month=monthMove(month,1);selected=null;if(!historicalMode)followLive=month===tdy().slice(0,7);drawCalendar();});

function renderBacktest(b){
 if(b.mode!=='D5_ONE_LOT_BACKTEST'||b.reference!=='D5_NATIVE'||b.lotSize!==1000||b.capitalLimit!==null||b.paperOnly!==true||!Array.isArray(b.days)||b.days.length!==b.total.sessions||b.days.some((r,i)=>r.date<b.from||r.date>b.to||i&&r.date<=b.days[i-1].date||!Number.isFinite(r.pnl))||Math.abs(b.days.reduce((s,x)=>s+x.pnl,0)-b.total.pnl)>1e-5)throw Error('回測資料未通過驗證');
 backtest=b;$('backtestCal').disabled=false;
 $('backtestNote').textContent=b.from+' ～ '+b.to+'｜'+b.total.sessions+'個交易日｜每筆1,000股、沒有本金上限';
 stats('backtestStats',[['兩年總盈虧',money(b.total.pnl),tone(b.total.pnl)],['累計投入本金',money(b.total.contributed)],['期末淨值',money(b.total.equity)],['最高持股市值',money(b.total.peakMarketValue)],['最大回撤（時間加權）',pct(b.total.dd)],['最大金額回撤',money(b.total.ddCash)],['已平倉勝率',pct(b.total.win)],['雙倍滑價盈虧',money(b.stress.total.pnl),tone(b.stress.total.pnl)]]);
 table('backtestPeriods',['區間','每張制盈虧','已平倉勝率','每張制回撤','原配置參考'],[['前一年半',b.early],['近半年',b.half],['兩年',b.total]].map(([n,r])=>[n,signed(r.pnl)+' 元',pct(r.win),pct(r.dd),signed(r.nativePnl)+' 元']));
 $('backtestWarnings').textContent='估算注意：'+b.total.warningDays+'個交易日有資料警示（公司行動 '+(b.warningCounts['公司行動待核對']||0)+' 筆、缺當日收盤價 '+(b.warningCounts['缺當日收盤價，沿用最近有效價']||0)+' 筆）；上述金額為模型估算而非無誤差的實盤績效。切換「兩年一張制回測」即可按月查看歷史日曆。';
 if(historicalMode)drawCalendar();
}
$('liveCal').addEventListener('click',()=>{if(!lot)return;historicalMode=false;followLive=true;month=tdy().slice(0,7);selected=lot.daily.at(-1)?.date??null;drawCalendar();});
$('backtestCal').addEventListener('click',()=>{if(!backtest||!lot)return;historicalMode=true;month=backtest.to.slice(0,7);selected=backtest.to;drawCalendar();});
// Poll only the small status record; pull a new strategy snapshot when its date/status changes.
// Intraday prices do not recalculate the official closing-based D5 ranking.
let lastHeadKey='',headBusy=false;
const headKey=s=>JSON.stringify([tdy(),s?.date,s?.requested,s?.ok,s?.reason]);
async function refreshOfficial(){
 if(headBusy)return;headBusy=true;
 try{
  const st=await getJSON('./data/v40-d5/status.json?t='+Date.now()),key=headKey(st);
  if(key===lastHeadKey)return;
  const v=await getJSON('./data/v40-d5/latest.json?t='+Date.now());
  if(st.ok===true&&st.date!==v.date)throw Error('盤後榜單發布中');
  render(v,st);lastHeadKey=key;
 }catch(e){lastHeadKey='';withholdRankAdvice();$('status').className='panel alert';$('status').textContent='盤後榜單暫未同步：'+e.message+'｜保留最近有效排名，不發新訊號。';}
 finally{headBusy=false;}
}
async function refresh(){
 refreshLot();
 const get=p=>fetch(p+'?t='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()});
 const [v,s,b]=await Promise.allSettled([get('./data/v40-d5/latest.json'),get('./data/v40-d5/status.json'),get('./data/v40-d5/backtest-one-lot.json')]);
 try{if(v.status!=='fulfilled')throw Error('尚無D組有效快照');render(v.value,s.status==='fulfilled'?s.value:null);lastHeadKey=headKey(s.status==='fulfilled'?s.value:null);}catch(e){lastHeadKey='';withholdRankAdvice();$('status').className='panel alert';$('status').textContent='V4.0 D組資料暫停：'+e.message+'。不發出新訊號。';}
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
$('refresh').addEventListener('click',refresh);drawCalendar();refresh();
setInterval(refreshLot,60000);
setInterval(refreshOfficial,60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshLot();refreshOfficial();}});


