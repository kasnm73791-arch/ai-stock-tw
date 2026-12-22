'use strict';
const $=id=>document.getElementById(id),money=n=>n==null?'—':Math.round(n).toLocaleString('zh-TW'),pct=n=>n==null?'—':(n*100).toFixed(2)+'%',price=n=>n==null?'—':Number(n).toFixed(2),signed=n=>n==null?'—':(n>0?'+':'')+money(n);
let data=null,status=null,version='V4.9';
function el(tag,txt,cls){const e=document.createElement(tag);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e}
function fill(node,...children){node.replaceChildren(...children)}
function render(){
 if(!data)return;
 const v=version,g=$('group').value,rank=data.versions[v];
 $('ranktitle').textContent=v+' 盤後前'+rank.length+'名';
 $('rule').textContent=v==='V4.9'?'原動能排序，60 交易日換股；B/C/D/E 為加碼型態觀察，已有獲利持倉才可能加碼。':v==='V5.1'?'原動能前十名；B 突破、C 縮量回測、D 週線共振。換股日鎖定名單後，依原策略等候確認。':'C/D/E 組使用市場自適應排序（A/B 組沿用原動能）；以軟排序保留候選名額，並非無條件買入。';
 const frag=document.createDocumentFragment();
 for(const x of rank){const s=el('article',null,'stock'),top=el('div');top.append(el('strong',x.rank+'　'+x.id+' '+x.name),el('div','動能 '+pct(x.momentum)+(v==='V5.2'?'｜原排名 '+x.originalRank:''),'sub'));s.append(top,el('strong',price(x.price)+' 元'));
 const signals=el('div',null,'full');const yes=Object.entries(x.signals).filter(([,b])=>b).map(([k])=>k);signals.append(el('span',v==='V4.9'?(yes.length?'加碼型態 '+yes.join(' / ')+'（非買入）':'未見加碼型態'):(yes.length?'確認 '+yes.join(' / ')+'（待原策略條件）':'等待進場確認'),'pill'));if(v==='V5.2')signals.append(el('span',x.preferred?'符合環境偏好':'候選補位','pill'));s.append(signals);
 const lines=v==='V4.9'?'固定個股停損：原策略未設｜C 腿啟動移動停利 '+price(x.trailTrigger)+' 元；啟動當下參考線 '+price(x.trailExample)+' 元':'參考 ATR 停損 '+price(x.stop)+' 元｜移動停利啟動 '+price(x.trailTrigger)+' 元；啟動當下參考線 '+price(x.trailExample)+' 元';
 s.append(el('div',lines,'full sub'));frag.append(s)}
 frag.append(el('p','以上價格以當日收盤價假設進場估算；非實際成交價或固定獲利目標。實際移動停利為持有後最高價 × 92%。V4.9 另有組合保護；其餘策略依原規則執行。','sub'));
 fill($('ranks'),frag);
 const z=data.paper[v]?.[g];$('paperInfo').textContent='每組虛擬本金 NT$ '+money(data.capital)+'｜'+data.horizon+' 交易日換股週期｜從 '+data.start+' 起算';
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
 $('group').addEventListener('change',render);$('refresh').addEventListener('click',refresh);refresh();
