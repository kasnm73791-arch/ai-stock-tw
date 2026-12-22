'use strict';
const $=id=>document.getElementById(id),money=n=>n==null?'—':Math.round(n).toLocaleString('zh-TW'),pct=n=>n==null?'—':(n*100).toFixed(2)+'%',price=n=>n==null?'—':Number(n).toFixed(2),signed=n=>n==null?'—':(n>0?'+':'')+money(n);
let data=null,status=null,version='V5.3';
function el(tag,txt,cls){const e=document.createElement(tag);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e}
function fill(node,...children){node.replaceChildren(...children)}
const groupNames={A:'A：V5.2 E 原版對照',B:'B：熊市抗跌強勢防守',C:'C：熊市底背離反彈',D:'D：震盪／熊市攻守雙模式',E:'E：D ＋ 營收、EPS 與 VIX 過濾'};
const envNames=['極端空頭','弱勢空頭','震盪整理','溫和多頭','強勢多頭'],envCaps=[0,.3,.5,.7,1];
function makeTable(headings,rows){const t=el('table'),h=el('tr');for(const x of headings)h.append(el('th',x));t.append(h);for(const row of rows){const tr=el('tr');for(const x of row)tr.append(el('td',x));t.append(tr)}return t}
function render53Ranks(rank,z){
 const frag=document.createDocumentFragment();
 if(z.vix)frag.append(el('p',z.vix.known?'美國 VIX '+price(z.vix.value)+'（'+z.vix.date+'）'+(z.vix.stress?'｜壓力狀態：環境資金乘數再減半':''):'VIX 資料不足；E 組防守模式僅觀察','note'));
 for(const x of rank){
  const card=el('article',null,'stock'),top=el('div');top.append(el('strong',x.rank+'　'+x.id+' '+x.name),el('div',x.momentumKind+' '+pct(x.momentum),'sub'));card.append(top,el('strong',price(x.price)+' 元'));
  const status=el('div',null,'full');status.append(el('span',x.eligible?'符合原進場候選條件':'觀察・不符合進場條件',x.eligible?'pill positive':'pill note'),el('span',x.signal,'pill'));if(x.pressure)status.append(el('span','長期均線壓力','pill'));card.append(status);
  if(x.entryContext){const f=x.entryContext;card.append(el('div',f.known?'營收年增 '+pct(f.rev)+'｜EPS '+price(f.eps)+(f.pass?'｜通過':'｜未通過'):'基本面可得資料不足','full sub'))}
  card.append(el('div','參考停損 '+price(x.stop)+' 元｜移動停利啟動 '+price(x.trailTrigger)+' 元｜啟動參考線 '+price(x.trailExample)+' 元','full sub'));frag.append(card)
 }
 frag.append(el('p','以當日收盤價假設進場估算；實際個股 ATR 停損按成交價重算，浮盈達10%後以持有後最高收盤價的92%作移動停利線。收盤確認後依原換股日與資金條件次一開盤模擬，非無條件買入。','sub'));
 fill($('ranks'),frag);
}
function renderCompare(){
 if(version!=='V5.3')return;
 const z=data?.v53;if(!z){fill($('fitCurrent'),el('p','V5.3 市場適配資料待更新。','note'));for(const id of ['dailyCompare','backtest','marketFit','backtestInfo','dailyCompareInfo'])fill($(id));return}
 const ch=z.currentChoice,fit=z.marketFit;
 fill($('fitCurrent'),el('p','目前研究環境：'+data.state.name+'｜資金乘數 '+pct(data.state.cap),'sub'),
 el('strong',ch?'獲利優先研究候選：'+ch.group+' 組':'獲利優先研究尚未完成','fit-label'),
 el('p',ch?ch.reason+'｜同環境 '+ch.n+' 日（'+z.date+'）'+(ch.scores?'｜條件年化 '+pct(ch.scores[ch.group]):''):'尚無有效比較'),
 el('p','獨立切換帳戶僅於原60日換股日切換，保留停損、停利與風控；不代表保證提升獲利。','sub'));
 if(ch?.scores&&Object.values(ch.scores).every(x=>x<=0))$('fitCurrent').append(el('p','同環境各組歷史條件年化皆非正值；候選僅是相對較佳，不代表正獲利。','note'));
 if(z.source.issues.length)$('fitCurrent').append(el('p',z.source.issues.join('；'),'note'));
 const p=z.paper;
 $('dailyCompareInfo').textContent='每組虛擬本金 '+money(data.capital)+' 元；'+data.start+' 起獨立模擬。獲利優先為第六個獨立研究組。';
 const ps=['A','B','C','D','E','AUTO'].map(g=>{const t=p[g];return [g==='AUTO'?'獲利優先':g,t?money(t.pnl):'未開始',t?pct(t.pnl/data.capital):'—',t?pct(t.dd):'—',t?pct(t.win):'—',t?String(t.trades):'—',t?.selectedGroup||'—']});
 fill($('dailyCompare'),makeTable(['組別','累計盈虧','累計報酬','最大回撤','勝率','平倉','切換組'],ps));
 const period=$('period').value,horizon=Number($('horizon').value),cost=$('cost').value,bt=z.backtest,periodDate=bt.periods[period];
 $('backtestInfo').textContent=periodDate.from+' ～ '+periodDate.to+'｜'+periodDate.days+' 個交易日｜原五組策略未修改；部分公司行動估算。';
 const results=bt.rows.filter(r=>r.period===period&&r.horizon===horizon&&r.cost===cost);
 const auto=cost==='base'?fit?.fits.find(r=>r.period===period&&r.horizon===horizon):null;if(auto)results.push(auto);
 results.sort((a,b)=>b.pnl-a.pnl);
 fill($('backtest'),makeTable(['獲利排序','總盈虧','年化','回撤','勝率','已平倉','未平倉','公司行動待核'],results.map(r=>[r.group==='AUTO'?'獲利優先':r.group,money(r.pnl),pct(r.cagr),pct(r.dd),pct(r.win),String(r.trades),String(r.open),String(r.quality)])));
 const rows=cost==='base'?fit?.rows.filter(r=>r.period===period&&r.horizon===horizon):null;
 fill($('marketFit'),rows?.length?makeTable(['市場環境','資金乘數','樣本日','A','B','C','D','E','歷史較佳組'],[...rows].reverse().map(r=>{
  const vals=Object.entries(r.groups),sort=[...vals].sort((a,b)=>b[1].return-a[1].return);
  return [envNames[r.state],pct(envCaps[r.state]),String(r.n),...vals.map(([,x])=>x.annual==null?'樣本不足':pct(x.annual)),r.state===0?'不開新倉':r.state>=3?'多頭同規則':r.n<20?'樣本不足':sort[0][0]+'（'+pct(sort[0][1].annual)+'）']
 })):el('p','市場適配比較目前只提供原始成本。','sub'));
}
function render(){
 if(!data)return;
 const v=version,g=$('group').value,is53=v==='V5.3',rank=is53?data.v53?.ranks?.[g]:data.versions[v];
 $('comparePanel').hidden=!is53;
 $('fitCurrent').hidden=!is53;
 $('fitTitle').textContent=is53?'V5.3 市場與策略｜獲利優先':'策略組別';
 $('groupButtons').hidden=!is53;
 $('groupDesc').textContent=is53?groupNames[g]:'切換策略組別，查看原版模擬績效';
 for(const b of $('groupButtons').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.g===g));
 if(is53){renderCompare();if(!rank){$('ranktitle').textContent='V5.3 資料待更新';fill($('ranks'),el('p',data.v53Error||'尚未取得有效 V5.3 快照。','note'));for(const id of ['stats','quality','daily','positions','paperInfo'])fill($(id));return}}

 $('ranktitle').textContent=v+' 盤後前'+rank.length+'名';
 $('rule').textContent=v==='V4.9'?'原動能排序，60 交易日換股；B/C/D/E 為加碼型態觀察，已有獲利持倉才可能加碼。':v==='V5.1'?'原動能前十名；B 突破、C 縮量回測、D 週線共振。換股日鎖定名單後，依原策略等候確認。':'C/D/E 組使用市場自適應排序（A/B 組沿用原動能）；以軟排序保留候選名額，並非無條件買入。';
 if(is53){
 const z=data.v53.meta[g];$('ranktitle').textContent='V5.3 '+g+' 組｜'+rank.length+' 名';
 $('rule').textContent=z.mode+'｜可進場候選 '+z.eligible+' 檔｜環境資金乘數 '+pct(z.cap)+'（不是實際投入比例）';
 render53Ranks(rank,z);
 } else {
 const frag=document.createDocumentFragment();
 for(const x of rank){const s=el('article',null,'stock'),top=el('div');top.append(el('strong',x.rank+'　'+x.id+' '+x.name),el('div','動能 '+pct(x.momentum)+(v==='V5.2'?'｜原排名 '+x.originalRank:''),'sub'));s.append(top,el('strong',price(x.price)+' 元'));
 const signals=el('div',null,'full');const yes=Object.entries(x.signals).filter(([,b])=>b).map(([k])=>k);signals.append(el('span',v==='V4.9'?(yes.length?'加碼型態 '+yes.join(' / ')+'（非買入）':'未見加碼型態'):(yes.length?'確認 '+yes.join(' / ')+'（待原策略條件）':'等待進場確認'),'pill'));if(v==='V5.2')signals.append(el('span',x.preferred?'符合環境偏好':'候選補位','pill'));s.append(signals);
 const lines=v==='V4.9'?'固定個股停損：原策略未設｜C 腿啟動移動停利 '+price(x.trailTrigger)+' 元；啟動當下參考線 '+price(x.trailExample)+' 元':'參考 ATR 停損 '+price(x.stop)+' 元｜移動停利啟動 '+price(x.trailTrigger)+' 元；啟動當下參考線 '+price(x.trailExample)+' 元';
 s.append(el('div',lines,'full sub'));frag.append(s)}
 frag.append(el('p','以上價格以當日收盤價假設進場估算；非實際成交價或固定獲利目標。實際移動停利為持有後最高價 × 92%。V4.9 另有組合保護；其餘策略依原規則執行。','sub'));
 fill($('ranks'),frag);
 }
 const z=is53?data.v53.paper[g]:data.paper[v]?.[g];$('paperInfo').textContent='每組虛擬本金 NT$ '+money(data.capital)+'｜'+data.horizon+' 交易日換股週期｜從 '+data.start+' 起算';
 if(!z){fill($('stats'),el('p','尚未到首個模擬交易日，無交易、盈虧未開始累計。'));fill($('quality'));fill($('daily'));fill($('positions'));return}
 const last=z.curve.at(-1),stats=el('div',null,'stats');
 for(const [label,value,c] of [['淨值',money(last.equity),''],['當日盈虧',signed(last.daily),last.daily>=0?'positive':'negative'],['累計盈虧',signed(z.pnl),z.pnl>=0?'positive':'negative'],['累計報酬',pct(z.pnl/data.capital),''],['最大回撤',pct(z.dd),''],['已平倉 / 勝率',z.trades+' / '+pct(z.win),''],['資金使用率',pct(last.invested),''],['未平倉'+(v==='V4.9'?'部位（腿）':''),String(z.open),'']]){const a=el('div',null,'stat');a.append(el('small',label),el('b',value,c));stats.append(a)}
 fill($('stats'),stats);$('quality').textContent='缺價部位日：'+z.stale+'｜未解析價格跳變：'+z.jumps+'｜未精確驗證公司行動：'+z.unverified+'。非零代表估值或成交模型存在不確定性。';$('quality').className=z.stale||z.jumps||z.unverified?'note':'sub';
 const p=el('div');if(z.positions?.length){p.append(el('h2','目前紙上部位'));for(const h of z.positions)p.append(el('p',h.id+' '+h.name+'｜成本參考 '+price(h.entry)+'｜收盤 '+price(h.mark)+'｜停損 '+price(h.stop)+'｜移動停利 '+price(h.line)+(h.pending?'｜待下個開盤模擬：'+h.pending:'')))}fill($('positions'),p);
 const table=el('table'),head=el('tr');for(const h of ['日期','當日盈虧','累計盈虧','淨值','資金使用率'])head.append(el('th',h));table.append(head);for(const d of [...z.curve].reverse()){const tr=el('tr');for(const [t,c] of [[d.date,''],[signed(d.daily),d.daily>=0?'positive':'negative'],[signed(d.pnl),d.pnl>=0?'positive':'negative'],[money(d.equity),''],[pct(d.invested),'']])tr.append(el('td',t,c));table.append(tr)}fill($('daily'),table)
}
async function refresh(){try{
 const get=p=>fetch(p+'?t='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()});
 const [snapshot,st,formal]=await Promise.allSettled([get('./data/research-web/latest.json'),get('./data/research-web/status.json'),get('./data/v40/live.json')]);if(snapshot.status!=='fulfilled')throw Error('尚無有效研究資料');
 data=snapshot.value;status=st.status==='fulfilled'?st.value:null;const f=formal.status==='fulfilled'?formal.value.date:null;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const stale=!status?.ok||status.date!==data.date||!!(f&&f>data.date);
 fill($('status'),el('strong','資料日期：'+data.date+'｜'+data.source.rows+' 檔'),el('p','市場環境：'+data.state.name+'｜V5.2 環境資金乘數 '+pct(data.state.cap)),el('p',stale?'⚠ 研究資料尚未同步；保留最後有效快照。'+(status?.requested?' 本次資料日期 '+status.requested:'')+(status?.reason?'｜'+status.reason:''):data.date!==today?'非今日行情；最後有效盤後資料。':'今日盤後資料已更新。',stale?'note':'sub'));render();
 }catch(e){fill($('status'),el('p','暫時無法取得有效研究資料，請稍後更新。','note'))}}
 for(const b of document.querySelectorAll('[data-v]'))b.addEventListener('click',()=>{version=b.dataset.v;for(const x of document.querySelectorAll('[data-v]'))x.setAttribute('aria-pressed',String(x===b));render()});
 $('group').addEventListener('change',render);$('refresh').addEventListener('click',refresh);
 for(const id of ['period','horizon','cost'])$(id).addEventListener('change',renderCompare);
 for(const g of ['A','B','C','D','E']){const b=el('button',g);b.dataset.g=g;b.setAttribute('aria-pressed',String(g==='E'));b.addEventListener('click',()=>{$('group').value=g;render()});$('groupButtons').append(b)}
 refresh();
