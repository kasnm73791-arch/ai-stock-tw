'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const C=require('./engine/research/v40-integrated-validation/policy.cjs'),E=require('./engine/research/v44-regime-review/engine.cjs'),I=require('./engine/research/v40-integrated-validation/integrated.cjs'),D=require('./v40-d5-dashboard.cjs'),L=require('./v40-d5-lot.cjs');
const base=read('research-web/engine/base.json'),progress=read('research-web/engine/progress.json'),pins=read('research-web/engine/research/v49-volume-add/pins.json').quotes,archive=read('research-web/engine/baseline-actions.json'),history=read('data/v03/history.json'),live=read('data/v40/live.json'),legacy=read('data/research-web/latest.json'),status=read('data/research-web/status.json');
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>r.map((v,i)=>i===1&&typeof v==='string'?'':v))])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const sha=v=>crypto.createHash('sha1').update(v).digest('hex'),raw={},last=Object.keys(history.days).sort().at(-1);
assert(history.complete&&Object.keys(history.days).length===160&&live.complete&&live.date===last&&status.ok&&status.date===last&&status.requested===last&&legacy.date===last&&legacy.source.actionThrough===last,'not a verified frozen close');
assert.equal(last,'2026-12-24','bootstrap only the pinned pre-cutover close');
for(const [p,v] of Object.entries(pins)){const o=read(p);for(const d of Object.keys(o))if(d>base.actualEnd)delete o[d];assert.equal(sha(norm(o)),v.normalizedSha);for(const [d,rows] of Object.entries(o)){assert(!raw[d]);raw[d]=rows}}
const db=C.buildDb(raw,new Set(progress.closed),base),names=new Map(),seen=new Set(archive.rows.map(a=>a.date+'|'+a.id));
for(const date of Object.keys(history.days).sort().filter(d=>d>base.actualEnd)){
 const j=read('data/research-web/journal/'+date+'.json');assert.equal(j.date,date);assert.equal(sha(norm({[date]:j.rows})),sha(norm({[date]:history.days[date]})),'frozen quote mismatch');
 const q=new Map();names.clear();for(const r of j.rows)if(C.validRow(r)){const id=r[2]+':'+r[0];if(!q.has(id)){q.set(id,[db.dates.length,...r.slice(3)]);names.set(id,r[1])}}assert(q.size>=800);db.dates.push(date);db.quotes.push(q);
 for(const a of j.actions){const k=a.date+'|'+a.id;assert(!seen.has(k));seen.add(k);archive.rows.push(a)}
}
db.hi=db.dates.length-1;assert.equal(db.dates[db.hi],last);archive.end=last;
const terms=I.mergeTerms(read('research-web/engine/research/v40-actions/terms.json'),read('research-web/engine/research/v40-integrated-validation/supplement.json'),archive),act=E.actions(archive,terms,db.dates),cfg=C.costs(base.assumptions)[0];

// Fixed research interval. Do not merge simulated history into the live calendar.
const H=D.HISTORICAL,lo=db.dates.indexOf(H.from),hi=db.dates.indexOf(H.to),cut=db.dates.indexOf(H.split)+1;
assert(lo>=121&&cut>lo&&hi>cut&&hi===db.hi,'window mismatch');
db.quotes=db.quotes.map(q=>new Map([...q].filter(([id])=>/^上市:\d{4}$/.test(id))));
const sig=E.scan(db,act);assert(sig.slice(lo-1,hi+1).every(s=>s.total>=500),'insufficient market coverage');
function summary(lot,native,a,b){
 const rows=lot.daily.slice(a,b+1),d0=lot.daily[a-1],end=rows.at(-1),startEq=d0?.equity??0,prevPnl=d0?.cumulativePnl??0;
 let previous=startEq,index=1,peak=1,dd=0,peakCash=0,pnlPeak=prevPnl,ddCash=0;
 for(const d of rows){const base=previous+d.added;if(base>0){index*=1+d.pnl/base;peak=Math.max(peak,index);dd=Math.max(dd,1-index/peak);}pnlPeak=Math.max(pnlPeak,d.cumulativePnl);ddCash=Math.max(ddCash,pnlPeak-d.cumulativePnl);peakCash=Math.max(peakCash,d.marketValue);previous=d.equity;}
 const trades=lot.closedTrades.filter(t=>t.exitDate>=rows[0].date&&t.exitDate<=end.date),wins=trades.filter(t=>t.pnl>0).length;
 return {from:rows[0].date,to:end.date,sessions:rows.length,pnl:end.cumulativePnl-prevPnl,realized:end.realized-(d0?.realized??0),unrealizedChange:end.cumulativePnl-prevPnl-(end.realized-(d0?.realized??0)),added:rows.reduce((s,x)=>s+x.added,0),contributed:end.contributed,equity:end.equity,twr:index-1,dd,ddCash,peakMarketValue:peakCash,entries:rows.reduce((s,x)=>s+x.buys,0),closed:trades.length,win:trades.length?wins/trades.length:null,open:end.open,warningDays:rows.filter(x=>x.warnings.length).length,nativePnl:native.curve[b].eq-(a?native.curve[a-1].eq:1e6)};
}
function variant(costs){
 const n=L.simulate(db,act,sig,lo,hi,5,costs,'D'),p=L.replay({db,act,names,cfg:costs,start:lo,hi,orders:n.allOrders,after:db.dates[lo-1]});
 const total=summary(p,n,0,p.daily.length-1),early=summary(p,n,0,cut-lo-1),half=summary(p,n,cut-lo,p.daily.length-1);
 assert(Math.abs(total.pnl-early.pnl-half.pnl)<1e-5);assert.equal(p.closedTrades.length,p.closed);assert(Math.abs(p.closedTrades.reduce((a,x)=>a+x.pnl,0)-p.realized)<1e-5);
 assert(p.daily.every(d=>d.orders.filter(o=>o.side==='buy').every(o=>o.qty===1000)));
 return {total,early,half,lot:p,native:n};
}
const normal=variant(cfg),stress=variant({...cfg,slip:cfg.slip*2});
assert(Math.abs(normal.total.nativePnl-H.fullPnl)<1e-4,'original native full PnL mismatch '+normal.total.nativePnl);
assert(Math.abs(normal.early.nativePnl-H.earlyPnl)<1e-4,'original native early PnL mismatch '+normal.early.nativePnl);
assert(Math.abs(stress.total.nativePnl-H.slip2Pnl)<1e-4,'original stress mismatch '+stress.total.nativePnl);
const p=normal.lot;
const months={};for(const q of p.daily){const m=q.date.slice(0,7);(months[m]??={pnl:0,added:0,sessions:0}).pnl+=q.pnl;months[m].added+=q.added;months[m].sessions++;}
const result={version:'4.0',mode:'D5_ONE_LOT_BACKTEST',reference:'D5_NATIVE',lotSize:1000,capitalLimit:null,paperOnly:true,scope:'上市',group:'D',horizon:5,from:H.from,to:H.to,split:H.split,costs:cfg,method:'每次原D5參考帳戶成交買1000股；不足時補入紙上資金。賣出遵循原規則；拆股、股利、股數鎖定及成本同每張制實績。前後段同一連續組合。TWR=每日淨值變動扣新增本金後，以期初淨值加新增投入為分母；最大回撤依此指數，新臺幣金額回撤係累計盈虧峰谷。勝率依期末已知已平倉含權息損益。',nativeSource:H.source,total:normal.total,early:normal.early,half:normal.half,stress:{total:stress.total,early:stress.early,half:stress.half},months,days:p.daily.map(({date,pnl,added,contributed,equity,cumulativePnl,open,warnings})=>({date,pnl,added,contributed,equity,cumulativePnl,open,warnings})),warningCounts:p.daily.flatMap(d=>d.warnings).reduce((a,x)=>{const k=x.slice(x.indexOf(' ')+1);a[k]=(a[k]||0)+1;return a},{})};
const out=path.join(root,'data/v40-d5/backtest-one-lot.json');fs.writeFileSync(out,JSON.stringify(result)+'\n');
console.log(JSON.stringify({total:result.total,early:result.early,half:result.half,stress:result.stress.total,warningCounts:result.warningCounts},null,2));
