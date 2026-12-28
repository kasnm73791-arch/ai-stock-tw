'use strict';
// Independent all-listed Bollinger early discovery A-D. Usage: node study.cjs /path/to/frozen/ai-stock-tw /new/output-dir
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'.'),out=path.resolve(process.argv[3]||'adaptive-resonance-output'),indexPath=path.resolve(process.argv[4]||'index-warmup.json'),mode=process.argv[5]||'backtest';
assert(['backtest','live'].includes(mode));const live=mode==='live';
const {NAMES,family,adaptiveStop}=require('./policy.cjs');
const authorizedAfter='2026-12-28';
assert(out!==root&&!out.startsWith(root+path.sep),'Output must be outside repository');
assert(!fs.existsSync(out),'Output must be a new directory');
const fixedBlobs={
 'data/v40-d5/backtest-one-lot.json':'e4cbd1766d7a84dbafdfbc9e6b387493ca0e5ad6',
 'research-web/v40-d5-lot.cjs':'668d57b74d9a1a618f30579cf7e39f47b1331f13',
 'research-web/engine/research/v44-regime-review/engine.cjs':'d7f4eae9e9ca39a3b70c92bc190ca4b615a0543d',
 'research-web/engine/research/v40-integrated-validation/policy.cjs':'de22e3b15a0ee256be30944c02453efb5632b7b3',
 'research-web/engine/research/v40-integrated-validation/integrated.cjs':'08b343964870bc234ab24a45577855d2ecb38f15',
 'research-web/engine/research/v40-integrated-validation/supplement.json':'3c4e09d80520083e6ac5b7b34b873c0245fbcfe9',
 'research-web/engine/research/v40-actions/terms.json':'643b27080586544d8c0d062bd70e1a93140885ea',
 'research-web/engine/research/v49-volume-add/pins.json':'d067fb7d4c1ed2a2066d72f13d925993c8838a5f',
 'research-web/engine/base.json':'082d3c3d7e36e85908e406e7cefad1ded650000e',
 'research-web/engine/baseline-actions.json':'b69e912c59bc5dbc76cdb3b9f063779db9366311',
 'research-web/engine/progress.json':'e09438b4f4f6441f8baafccb07c490304f4797fa'
};
for(const [f,h] of Object.entries(fixedBlobs)){if(live&&f==='data/v40-d5/backtest-one-lot.json')continue;const b=fs.readFileSync(path.join(root,f));assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),h,'source changed: '+f)}
const Module=require('node:module');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const req=p=>require(path.join(root,'research-web',p));
const C=req('engine/research/v40-integrated-validation/policy.cjs'),E=req('engine/research/v44-regime-review/engine.cjs'),I=req('engine/research/v40-integrated-validation/integrated.cjs'),L=req('v40-d5-lot.cjs');
const published=live?null:read('data/v40-d5/backtest-one-lot.json'),base=read('research-web/engine/base.json'),progress=read('research-web/engine/progress.json'),pins=read('research-web/engine/research/v49-volume-add/pins.json').quotes,archive=read('research-web/engine/baseline-actions.json');
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>r.map((v,i)=>i===1&&typeof v==='string'?'':v))])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const sha=v=>crypto.createHash('sha1').update(v).digest('hex'),raw={},names=new Map(),manifest={commit:'7ee435b7f04ae9e21bc5ec479f16da451a7faac4',pinnedSnapshotEnd:'2026-12-24',fixedBlobs};
const near=(a,b,label)=>assert(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.0001,label+': '+a+' != '+b);
function remember(rows){for(const r of rows)if(C.validRow(r))names.set(r[2]+':'+r[0],r[1]);}
for(const [p,v] of Object.entries(pins)){const o=read(p);for(const d of Object.keys(o))if(d>base.actualEnd)delete o[d];assert.equal(sha(norm(o)),v.normalizedSha,p);manifest[p]=v.normalizedSha;for(const [d,rows] of Object.entries(o)){assert(!raw[d]);raw[d]=rows}}
for(const d of Object.keys(raw).sort())remember(raw[d]);
const db=C.buildDb(raw,new Set(progress.closed),base),seen=new Set(archive.rows.map(a=>a.date+'|'+a.id));
const wallDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const today=live&&process.argv[6]==='bootstrap'&&wallDate>=authorizedAfter?authorizedAfter:wallDate;
const ds=live?read('data/v40-d5/status.json'):null,latest=live?read('data/v40-d5/latest.json'):null,rs=live?read('data/research-web/status.json'):null,mr=live?read('data/research-web/market.json'):null;
const additionalDate=live?today:'2026-12-28';
if(live)assert(ds.ok&&ds.requested===today&&ds.date===today&&latest.complete&&latest.date===today&&latest.source.actionsThrough===today&&rs.ok&&rs.date===today&&rs.requested===today&&mr.ok&&mr.checkedDate===today&&mr.latest.date===today,'Missing fresh D5/index/actions data; no new formal signals');
const additionalPath='data/research-web/journal/2026-12-28.json';
const extraBytes=fs.readFileSync(path.join(root,additionalPath));
assert.equal(crypto.createHash('sha1').update('blob '+extraBytes.length+'\0').update(extraBytes).digest('hex'),'491c52adc88615d55db60e545221e14ea7049db0','12/28 journal changed');
manifest.additionalJournalBlob='491c52adc88615d55db60e545221e14ea7049db0';
manifest.pinnedSnapshotEnd=additionalDate;
const historyPath=path.join(root,'data/v03/history.json');
const hist=fs.existsSync(historyPath)?read('data/v03/history.json'):null;
let journalHistoryChecked=0;
const journalDates=fs.readdirSync(path.join(root,'data/research-web/journal')).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x)).map(x=>x.slice(0,10)).sort().filter(d=>d<=additionalDate);
const rowKey=rows=>sha(JSON.stringify(rows.filter(C.validRow).map(r=>[r[0],r[2],...r.slice(3)]).sort((a,b)=>(a[1]+a[0]).localeCompare(b[1]+b[0]))));
if(live){assert(hist?.complete&&Object.keys(hist.days).length===160&&Object.keys(hist.days).sort().at(-1)===today,'Fresh complete rolling history missing');assert.deepEqual(journalDates.filter(d=>d>=Object.keys(hist.days).sort()[0]),Object.keys(hist.days).sort().filter(d=>d>base.actualEnd),'Journal calendar differs from rolling history');}
for(const date of journalDates){
 const j=read('data/research-web/journal/'+date+'.json');assert.equal(j.date,date);
 const hash=sha(norm({[date]:j.rows}));manifest['journal/'+date]=hash;
 if(hist?.days?.[date]){assert.equal(rowKey(j.rows),rowKey(hist.days[date]),'archived OHLC mismatch');journalHistoryChecked++;}
 const q=new Map();remember(j.rows);for(const r of j.rows)if(C.validRow(r)){const id=r[2]+':'+r[0];if(!q.has(id))q.set(id,[db.dates.length,...r.slice(3)])}assert(q.size>=800);db.dates.push(date);db.quotes.push(q);
 for(const a of j.actions){const k=a.date+'|'+a.id;assert(!seen.has(k));seen.add(k);archive.rows.push(a)}
}
db.hi=db.dates.length-1;assert.equal(db.dates[db.hi],additionalDate);archive.end=additionalDate;
const terms=I.mergeTerms(read('research-web/engine/research/v40-actions/terms.json'),read('research-web/engine/research/v40-integrated-validation/supplement.json'),archive),act=E.actions(archive,terms,db.dates),cfg=C.costs(base.assumptions)[0];
const verifyLo=live?-1:db.dates.indexOf(published.from),verifyHi=live?-1:db.dates.indexOf(published.to),lo=db.dates.findIndex(d=>d>='2024-12-28'),hi=db.hi;
if(!live){assert(verifyLo>=121&&verifyHi===hi-1&&lo>=verifyLo);assert.deepEqual(db.dates.slice(verifyLo,verifyHi+1),published.days.map(d=>d.date));assert.deepEqual(cfg,published.costs);}
const indexArchive=JSON.parse(fs.readFileSync(indexPath,'utf8')),officialCache=read('data/research-web/market-index-cache.json'),flatIndex={};
for(const source of [indexArchive,officialCache])for(const [month,rows] of Object.entries(source))for(const [d,v] of Object.entries(rows)){
 assert(d.slice(0,7)===month&&Number.isFinite(v)&&v>0,'Invalid index value');
 if(d>additionalDate)continue;
 if(Object.hasOwn(flatIndex,d))assert.equal(flatIndex[d],v,'Official archived index correction requires review: '+d);
 flatIndex[d]=v;
}
const marketDates=Object.keys(flatIndex).sort();
assert(marketDates.at(-1)===additionalDate,'Official index date mismatch');
assert(db.dates.slice(lo-1).every(d=>Object.hasOwn(flatIndex,d)),'Official index missing stock session');
assert.deepEqual(journalDates,marketDates.filter(d=>d>base.actualEnd&&d<=additionalDate),'Official index vs journal trading calendar mismatch');
if(live)assert.equal(flatIndex[today],mr.latest.close,'Official index diagnostic value mismatch');
const V60=req('engine/research/v60-five-regimes/strategy.cjs'),market=V60.market(db.dates,{all:flatIndex});
assert(market.slice(lo-1).every(x=>x.full&&NAMES[x.state]),'Market classifier warmup incomplete');
manifest.indexSource='TWSE MI_5MINS_HIST official monthly archive';manifest.indexHash=sha(JSON.stringify(marketDates.map(d=>[d,flatIndex[d]])));manifest.indexFrom=marketDates[0];manifest.indexTo=marketDates.at(-1);
db.quotes=db.quotes.map(q=>new Map([...q].filter(([id])=>/^上市:\d{4}$/.test(id))));
const sig=E.scan(db,act);assert(sig.slice(lo-1,hi+1).every(s=>s.total>=500));if(live){assert.equal(db.quotes[hi].size,latest.source.quotes);assert.deepEqual(sig[hi].picks.map(r=>[r.id,r.p]),latest.ranks.map(r=>[r.id,r.price]),'Native Top10 mismatch');}
// Each listed stock is scanned independently with only past and current bars.
// The original D5 ranking is NOT an entry gate for B/C/D.
const factorAt=(i,id)=>act.byDate.get(db.dates[i])?.get(id)?.factor||1;
const mids=db.dates.map(()=>new Map()),signalsByDay={B:db.dates.map(()=>[]),C:db.dates.map(()=>[]),D:db.dates.map(()=>[])};
const universe=[],state=new Map(),eventRows=[];
for(let i=0;i<=hi;i++){
 const q=db.quotes[i],events=act.byDate.get(db.dates[i])||new Map();
 for(const [id,e] of events){const z=state.get(id);if(z)for(const p of z.bars)p.close*=e.factor;}
 let bandsN=0,fullN=0;
 for(const [id,b] of q){
  const p=b[4],v=b[5];if(!(p>0)||!Number.isFinite(v)||v<0)continue;
  let z=state.get(id);
  if(!z||z.last!==i-1||Math.abs(p/z.bars.at(-1).close-1)>.2){z={last:i,bars:[],widths:[],prev:null};state.set(id,z);}
  z.last=i;z.bars.push({close:p,turn:p*v});if(z.bars.length>21)z.bars.shift();
  if(z.bars.length<21)continue;
  const bs=z.bars,closes=bs.slice(1).map(x=>x.close),mid=closes.reduce((a,b)=>a+b,0)/20,sd=Math.sqrt(closes.reduce((a,b)=>a+(b-mid)**2,0)/20);
  const upper=mid+2*sd,width=4*sd/mid,avgTurn=bs.slice(0,20).reduce((a,b)=>a+b.turn,0)/20,turnRatio=avgTurn>0?p*v/avgTurn:null;
  const r5=p/bs[15].close-1,prior5=bs[15].close/bs[10].close-1;
  const lastWidths=z.widths,prev=z.prev;
  let pct=null,sq=false;
  if(lastWidths.length>=60){const x=lastWidths.slice(-60).map(a=>a.width).sort((a,b)=>a-b);pct=x.filter(w=>w<=width).length/60;sq=width<=x[11];fullN++;}
  const recent=lastWidths.slice(-5).filter(a=>a.sq),squeeze=recent.length>0;
  const score=squeeze?Math.min(...recent.map(a=>a.pct)):null;
  // Compare previous close to previous upper on their own common price basis.
  // The annual/corporate-action rebasing of earlier raw closes is already applied.
  if(prev&&squeeze&&p>upper&&prev.close<=prev.upper&&width>prev.width){
   const e={id,index:i,date:db.dates[i],p,mid,upper,width,prevWidth:prev.width,squeezePct:score,turnRatio,avgTurn,r5,prior5,accel:r5-prior5,
    eligible:p>=10&&avgTurn>=3e7,volume:turnRatio!=null&&turnRatio>=1.2,accelPass:r5>0&&r5-prior5>=.02};
   signalsByDay.B[i].push(e);
   if(e.volume)signalsByDay.C[i].push(e);
   if(e.accelPass)signalsByDay.D[i].push(e);
   eventRows.push(e);
  }
  lastWidths.push({width,pct,sq});if(lastWidths.length>65)lastWidths.shift();
  z.prev={width,close:p,upper};mids[i].set(id,mid);bandsN++;
 }
 // Rank simultaneous qualifying signals by compression, then average turnover,
 // not momentum rank. Keep all signals; portfolio capacity is applied later.
 for(const g of ['B','C','D'])signalsByDay[g][i].sort((a,b)=>a.squeezePct-b.squeezePct||b.avgTurn-a.avgTurn||a.id.localeCompare(b.id));
 universe.push({date:db.dates[i],listed:q.size,bandsN,fullN,B:signalsByDay.B[i].length,C:signalsByDay.C[i].length,D:signalsByDay.D[i].length});
}
// Same-close intersection: no future ranks or lookback window, no forced fills.
const consensusAudit=[];
const consensus=signalsByDay.C.map((day,i)=>{
 const ranks=new Map(sig[i].picks.map((r,j)=>[r.id,j+1]));
 const previous=new Set(sig[i-1]?.picks.map(r=>r.id)||[]);
 const picks=day.filter(e=>ranks.has(e.id)).map(e=>({...e,v40Rank:ranks.get(e.id),newTop10:!previous.has(e.id)}));
 assert(picks.every(e=>e.volume&&ranks.has(e.id)));
 for(const e of picks)consensusAudit.push({...e,name:names.get(e.id)||e.id});
 return picks;
});
const settings={
 E:{stopPct:null,exclude:[]}, S5:{stopPct:.05,exclude:[]}, R:{adaptive:true,exclude:[]},
 X:{stopPct:null,exclude:['上市:7610']}, RX:{adaptive:true,exclude:['上市:7610']}
};
for(const [g,set] of Object.entries(settings)){
 const forbidden=new Set(set.exclude);
 signalsByDay[g]=consensus.map(day=>day.filter(e=>!forbidden.has(e.id)));
}
for(let i=0;i<universe.length;i++){universe[i].D=consensus[i].length;universe[i].D_eligible=consensus[i].filter(e=>e.eligible).length;}
const researchSignals={};
for(const g of Object.keys(settings))researchSignals[g]=sig.map((s,i)=>({...s,picks:signalsByDay[g][i].filter(e=>e.eligible)}));
console.log('Scanned all listed',JSON.stringify({sessions:hi-lo+1,raw:universe.filter((v,i)=>i>=lo-1).reduce((a,b)=>a+b.B,0),meanListed:universe.slice(lo,hi+1).reduce((a,b)=>a+b.listed,0)/(hi-lo+1),minReady:Math.min(...universe.slice(lo,hi+1).map(x=>x.fullN))}));
const enginePath=path.join(root,'research-web/engine/research/v44-regime-review/engine.cjs');
let source=fs.readFileSync(enginePath,'utf8');
function inject(a,b){assert.equal(source.split(a).length,2,'unexpected engine source: '+a);source=source.replace(a,b);}
inject('function simulate(db,act,signals,lo,hi,horizon,cfg,group,{strict=false}={}){','function simulate(db,act,signals,lo,hi,horizon,cfg,group,{strict=false,study={},bands,timing}={}){');
inject('const curve=[];','const curve=[],tradeRecords=[],exitSignals=[],entryDecisions=[];');
inject('let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0;',`
 const initial=study.capital??1e6;
 let cash=initial,eq=initial,peak=initial,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0;
 let cashBlocked=0,exposureBlocked=0,timingBlocked=0,freezeDays=0,halfRiskDays=0;
`);
inject('const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;',`
 const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;
 if(risk===0)freezeDays++;else if(risk===.5)halfRiskDays++;
`);
inject('const done=h.qty<1e-8,pnl=done?h.proceeds+h.entitlements-h.cost:null;',`
   const done=h.qty<1e-8,pnl=done?h.proceeds+h.entitlements-h.cost:null;
   if(h.signalDate)assertChronology(h.signalDate,date);
`);
inject('if(done){h.tradeIndex=trades.length;trades.push(pnl);pos.delete(id);','if(done){h.tradeIndex=trades.length;trades.push(pnl);tradeRecords.push({id,entryDate:h.date,exitDate:date,entryCost:h.cost,reason:h.pending,signalDate:h.signalDate||null});pos.delete(id);');
inject('let room=dynamic?Math.max(0,eq*cap(s.breadth)-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;',`
 let room=dynamic?Math.max(0,eq*cap(s.breadth)*((study.fixedLot||study.fixedBudget)?risk:1)-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;
`);
inject('const qty=Math.floor(Math.min(cash,room,eq*risk*weight(x,s,dynamic))/(o*buy));',`
   let qty;
   if(study.fixedBudget){
    // Fixed NT$100,000 inclusive of modeled entry fees and slippage; no fractional shares.
    qty=Math.floor(study.fixedBudget/(o*buy));
    if(qty<1){cashBlocked++;continue;}
    const targetCost=qty*o*buy;
    if(targetCost>cash){cashBlocked++;continue;}
    if(targetCost>room){exposureBlocked++;continue;}
   }else if(study.fixedLot){
    const lotCost=1000*o*buy;
    if(lotCost>cash){cashBlocked++;continue;}
    if(lotCost>room){exposureBlocked++;continue;}
    qty=1000;
   }else qty=Math.floor(Math.min(cash,room,eq*risk*weight(x,s,dynamic))/(o*buy));
`);
inject("orders.push({id:x.id,date,price:o,qty,reason:'買進'});","orders.push({id:x.id,date,price:o,qty,entryCost:cost,reason:'買進',signalDate:dates[i-1]});");
inject("if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;",`
   if(!h.pending)h.pending=!risk?'組合保護':!study.independent&&rotate&&!(study.exitRanks?.[i-1]||s).picks.some(x=>x.id===id)?'換股':null;
`);
inject("if(rotate&&risk)for(const x of s.picks){","if((study.independent||study.daily||rotate)&&risk)for(const x of s.picks){");
inject("else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';",`
     else if(study.independent){
      const mid=bands(i,id);
      h.belowMid=mid!=null&&h.mark<mid?(h.belowMid||0)+1:0;
      const held=i-h.entryIndex+1;
      // Stop anchored to original fill price, rebased for known corporate actions.
      // Only today close is used; order goes to next executable open via existing engine.
      const stopPct=study.adaptive?study.stopFor(i):study.stopPct;const threshold=stopPct==null?null:h.entry*(1-stopPct);
      const hitStop=threshold!=null&&h.mark<=threshold;
      if(hitStop||h.belowMid>=2||held>=60){
       h.pending=hitStop?'固定'+Math.round(stopPct*100)+'%停損':h.belowMid>=2?'連兩日跌破中軌':'持有60日';h.signalDate=date;
       exitSignals.push({id,date,entryDate:h.date,close:h.mark,mid,held,reason:h.pending,adjustedEntry:h.entry,stopThreshold:threshold,stopPct:stopPct??null,marketState:study.market?.(i)??null,markReturn:h.mark/h.entry-1});
      }
     }
`);
inject('pos.set(x.id,{id:x.id,date,entry:o,','pos.set(x.id,{id:x.id,date,entryIndex:i,entry:o,');
inject('}else stale++;\n   val+=h.qty*h.mark*sell;', '}else {stale++;h.belowMid=0;}\n   val+=h.qty*h.mark*sell;');
inject('eq=cash+val+receivable;peak=Math.max(peak,eq);',`
  eq=cash+val+receivable;
  const attributed=trades.reduce((s,t)=>s+t,0)+[...pos.values()].reduce((s,h)=>s+(h.proceeds||0)+h.entitlements+h.qty*h.mark*sell-h.cost,0);
  if(Math.abs(attributed-(eq-initial))>.0001)throw Error('PnL reconciliation '+date);
  peak=Math.max(peak,eq);
`);
inject('curve.push({date,eq,invested:val/eq,open:pos.size});','curve.push({date,eq,invested:val/eq,open:pos.size,cash,receivable,risk,held:[...pos.keys()]});');
inject('pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null','pnl:eq-initial,cagr:years>0?(eq/initial)**(1/years)-1:null');
inject('orders:orders.slice(-20),quality,ledger,settlements','orders:orders.slice(-20),nextRisk:hi+1<cool?0:eq/peak<=.94?.5:1,allOrders:orders,tradeRecords:tradeRecords.map((r,i)=>({...r,pnl:trades[i],return:trades[i]/r.entryCost})),exitSignals,entryDecisions,cashBlocked,exposureBlocked,timingBlocked,freezeDays,halfRiskDays,quality,ledger,settlements');
inject('function simulate(db,act,signals,lo,hi,horizon,cfg,group,{strict=false,study={},bands,timing}={}){','function assertChronology(s,d){if(!(s<d))throw Error("non-causal signal "+s+" "+d)}\nfunction simulate(db,act,signals,lo,hi,horizon,cfg,group,{strict=false,study={},bands,timing}={}){');
const trace=new Module(enginePath,module);trace.filename=enginePath;trace.paths=Module._nodeModulePaths(path.dirname(enginePath));trace._compile(source,enginePath);
const sim=trace.exports.simulate;
const cut=db.dates.findIndex(d=>d>='2026-06-28');assert(cut>lo&&cut<hi);
const bands=(i,id)=>mids[i]?.get(id)??null;
if(!live){const original=E.simulate(db,act,sig,verifyLo,verifyHi,5,cfg,'D');
near(original.pnl,published.total.nativePnl,'published native pnl');assert.equal(original.trades,published.total.closed);assert.equal(original.entries,published.total.entries);
const baseline=sim(db,act,sig,verifyLo,verifyHi,5,cfg,'D',{study:{},bands});
for(let i=0;i<original.curve.length;i++){near(baseline.curve[i].eq,original.curve[i].eq,'baseline daily '+original.curve[i].date);assert.equal(baseline.curve[i].open,original.curve[i].open);}
near(baseline.pnl,original.pnl,'baseline pnl');near(baseline.dd,original.dd,'baseline dd');near(baseline.win,original.win,'baseline win');
console.log('Native baseline verified',original.pnl,original.trades);}
const labels={E:'原E組',S5:'固定5%停損',R:'牛熊自適應共振',X:'原E排除7610',RX:'自適應排除7610'};
const CAP=1e6,BUDGET=1e5,idx=new Map(db.dates.map((d,i)=>[d,i])),aMembership=sig.map(s=>new Set(s.picks.map(r=>r.id)));
const studyFor=(g,CAP=1e6)=>({fixedBudget:BUDGET,capital:CAP,independent:true,stopPct:settings[g].stopPct,adaptive:settings[g].adaptive,stopFor:i=>adaptiveStop(market[i].state),market:i=>market[i].state});
if(live){
 const start=db.dates.findIndex(d=>d>authorizedAfter),r=start<0?null:sim(db,act,researchSignals.R,start,hi,5,cfg,'D',{study:studyFor('R'),bands});
 const m=market[hi],risk=r?.nextRisk??1,cash=r?.curve.at(-1).cash??CAP,eq=r?.curve.at(-1).eq??CAP;
 const candidates=researchSignals.R[hi].picks.map(x=>({id:x.id,name:names.get(x.id)||x.id,price:x.p,rank:x.v40Rank,turnRatio:x.turnRatio,held:!!r?.positions.some(h=>h.id===x.id)}));
 const positions=(r?.positions??[]).map(h=>({id:h.id,name:names.get(h.id)||h.id,date:h.date,qty:h.qty,entry:h.entry,mark:h.mark,pending:h.pending||null,stop:adaptiveStop(m.state)==null?null:h.entry*(1-adaptiveStop(m.state)),pnl:h.qty*h.mark*(1-cfg.slip)*(1-cfg.fee-cfg.tax)+(h.proceeds||0)+h.entitlements-h.cost}));
 const orders=(r?.allOrders??[]).filter(o=>o.date===today).map(o=>({...o,name:names.get(o.id)||o.id}));
 const payload={schema:1,strategyId:'E_REGIME_100K',formal:true,paperOnly:true,complete:true,date:today,authorizedAfter,capital:CAP,budget:BUDGET,market:{state:m.state,label:NAMES[m.state],family:family(m.state),close:m.close,drawdown:m.dd,raw:m.raw,streak:m.streak,stopPct:adaptiveStop(m.state)},source:{indexDate:today,actionsThrough:today,quotes:latest.source.quotes},risk,candidates,positions,orders,paper:{cash,equity:eq,pnl:eq-CAP,realized:r?.tradeRecords.reduce((a,t)=>a+t.pnl,0)??0,entries:r?.entries??0,closed:r?.trades??0,open:r?.open??0,dd:r?-r.dd:0,win:r?.win??null,curve:r?.curve.map(c=>({date:c.date,equity:c.eq,pnl:c.eq-CAP,open:c.open}))??[]},exitSignals:(r?.exitSignals??[]).filter(o=>o.date===today)};
 fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'latest.json'),JSON.stringify(payload,null,2)+'\n');
 const archive={};for(const d of marketDates){const k=d.slice(0,7);(archive[k]??={})[d]=flatIndex[d];}fs.writeFileSync(path.join(out,'index-archive.json'),JSON.stringify(archive)+'\n');
 console.log('FORMAL ACTIVE',today,m.state,'candidates',candidates.length,'open',payload.paper.open,'paper PnL',payload.paper.pnl);process.exit(0);
}
const results={commit:manifest.commit,snapshotEnd:additionalDate,baselineNativeVerified:true,baselineNativeVerifiedThrough:published.to,capital:CAP,capitalScenarios:{base:1000000,doubleSlip:1000000},settings,maxEntryCost:BUDGET,lot:null,scope:'上市四碼普通股行情',periods:{},definitions:{
 portfolio:'E原版、S5永遠5%停損、R牛市原E出場且震盪/熊市當日收盤跌5%後次可成交開盤停損；X/RX事後排除7610壓力測試。保留原E市場廣度曝險和帳戶回撤保護、每檔最多10萬元、本金100萬元、上市、最多10檔，不下單。市場採V6.0/V6.2官方大盤252日回撤、MA20/60/240及逐級升級10日、降級即時。每日市場損益依前一交易日收盤市場狀態分配當日帳戶權益變動，回撤為各狀態交易日串接報酬的條件最大回撤，勝率按買進前一日狀態分類已平倉交易。兩種分母不同；分類損益和總額相符。',
 signals:'同日布林放量與V4.0上市Top10交集，次開盤入場。停損以當日收盤已確認市場分類決定，不用未來資料。',
 outcomes:'共同機會為原E(或X)實際進場後20日內首次權息調整收盤超過20%、60日內超過50%的完整觀察事件；達標日收盤未持有即錯過，依進場前一交易日市場分類。',
 cost:cfg}};
const curves=[],fills=[],trades=[],exit=[],signalAudit=[],leadAudit=[],filledAudit=[],missAudit=[];
function forward(id,i,basis,end,n,firstOffset=1){
 if(i+n+firstOffset-1>end)return null;
 let ref=basis,peak=-Infinity,closeReturn=null,hit20=null,hit50=null,first=null;
 for(let k=i+firstOffset;k<=i+firstOffset+n-1;k++){
  if(k>i)ref*=factorAt(k,id);
  const b=db.quotes[k].get(id);if(!b||!(b[4]>0))return null;
  const v=b[4]/ref-1;peak=Math.max(peak,v);closeReturn=v;
  if(hit20===null&&v>.2)hit20=k;
  if(hit50===null&&v>.5)hit50=k;
  if(first===null){if(v<=-.05)first='false';else if(v>=.10)first='confirm';}
 }
 return {peak,closeReturn,hit20,hit50,first};
}
function summarize(arr,key){
 const rows=arr.filter(x=>x[key]!=null),hit=key==='f10'?rows.filter(x=>x[key].first==='false').length:key==='f20'?rows.filter(x=>x[key].hit20!==null).length:rows.filter(x=>x[key].hit50!==null).length;
 const terminal=key==='f20'?rows.filter(x=>x[key].closeReturn>.2).length:key==='f60'?rows.filter(x=>x[key].closeReturn>.5).length:null;
 return {count:rows.length,hit,rate:rows.length?hit/rows.length:null,terminal,terminalRate:terminal!=null&&rows.length?terminal/rows.length:null,excluded:arr.length-rows.length};
}
function periodEvents(g,start,end,eligibleOnly){
 const found=[],last=new Map();
 for(let i=start-1;i<end;i++){
  let candidates;
  if(g==='A'){candidates=sig[i].picks.filter(e=>!aMembership[i-1]?.has(e.id));}
  else candidates=signalsByDay[g][i].filter(e=>!eligibleOnly||e.eligible);
  for(const e of candidates){
   if(last.has(e.id)&&i-last.get(e.id)<20)continue;
   last.set(e.id,i);
   const basis=db.quotes[i].get(e.id)?.[4];if(!(basis>0))continue;
   found.push({id:e.id,i,date:db.dates[i],basis,eligible:g==='A'||e.eligible,f10:forward(e.id,i,basis,end,10),f20:forward(e.id,i,basis,end,20),f60:forward(e.id,i,basis,end,60)});
  }
 }
 return found;
}
function leadStats(arr,n){
 const key=n===20?'f20':'f60',hitKey=n===20?'hit20':'hit50';
 const winners=arr.filter(x=>x[key]?.[hitKey]!=null),rows=[];
 for(const x of winners){
  let a=null;
  for(let k=Math.max(0,x.i-20);k<=x[key][hitKey];k++)if(aMembership[k].has(x.id)){a=k;break;}
  const days=a==null?null:a-x.i;
  rows.push({id:x.id,signalDate:x.date,milestoneDate:db.dates[x[key][hitKey]],aDate:a==null?null:db.dates[a],days});
 }
 const ds=rows.map(x=>x.days).filter(x=>x!==null).sort((a,b)=>a-b),ahead=ds.filter(x=>x>0),med=a=>a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null;
 return {count:winners.length,matched:ds.length,unmatched:winners.length-ds.length,ahead:ahead.length,same:ds.filter(x=>x===0).length,behind:ds.filter(x=>x<0).length,median:med(ds),mean:ds.length?ds.reduce((a,b)=>a+b,0)/ds.length:null,aheadMedian:med(ahead),aheadMean:ahead.length?ahead.reduce((a,b)=>a+b,0)/ahead.length:null,rows};
}
function flatten(x){return {id:x.id,date:x.date,basis:x.basis,eligible:x.eligible,fake:x.f10?.first??null,peak20:x.f20?.peak??null,end20:x.f20?.closeReturn??null,hit20:x.f20?.hit20!=null?db.dates[x.f20.hit20]:null,peak60:x.f60?.peak??null,end60:x.f60?.closeReturn??null,hit60:x.f60?.hit50!=null?db.dates[x.f60.hit50]:null};}
function tradeOutcomes(r,end){
 const arr=r.allOrders.filter(o=>o.reason==='買進').map(o=>{const i=idx.get(o.date);return {id:o.id,i,date:o.date,basis:o.price,eligible:true,f10:forward(o.id,i,o.price,end,10,0),f20:forward(o.id,i,o.price,end,20,0),f60:forward(o.id,i,o.price,end,60,0)};});
 return {arr,stats:{falseStart:summarize(arr,'f10'),up20:summarize(arr,'f20'),up60:summarize(arr,'f60')}};
}
for(const [period,start] of [['full',lo],['half',cut]]){
 const point={from:db.dates[start],to:db.dates[hi],sessions:hi-start+1,signalStats:{},scenarios:{}};
 point.consensus={raw:consensus.slice(start-1,hi).flat().length,eligible:consensus.slice(start-1,hi).flat().filter(e=>e.eligible).length,dates:consensus.slice(start-1,hi).filter(a=>a.length).length,unique:new Set(consensus.slice(start-1,hi).flat().map(e=>e.id)).size,newTop10:consensus.slice(start-1,hi).flat().filter(e=>e.newTop10).length};
 point.coverage={meanListed:universe.slice(start,hi+1).reduce((a,b)=>a+b.listed,0)/(hi-start+1),mean80DayReady:universe.slice(start,hi+1).reduce((a,b)=>a+b.fullN,0)/(hi-start+1),uniqueListed:new Set(db.quotes.slice(start,hi+1).flatMap(q=>[...q.keys()])).size};
 for(const g of Object.keys(labels)){
  // Primary detection metrics on all scanned stocks (no price/liquidity gate).
  // Also show tradable subset, same original price/liquidity requirements.
  const all=periodEvents(g,start,hi,false),eligible=periodEvents(g,start,hi,true);
  const row={label:labels[g],all:{events:all.length,falseStart:summarize(all,'f10'),up20:summarize(all,'f20'),up60:summarize(all,'f60')},eligible:{events:eligible.length,falseStart:summarize(eligible,'f10'),up20:summarize(eligible,'f20'),up60:summarize(eligible,'f60')}};
  if(g!=='A'){for(const n of [20,60]){const l=leadStats(all,n);row['lead'+n]=Object.fromEntries(Object.entries(l).filter(([k])=>k!=='rows'));for(const r of l.rows)leadAudit.push({period,variant:g,horizon:n,...r,name:names.get(r.id)||r.id});}}
  point.signalStats[g]=row;
  for(const [scope,arr] of [['all',all],['eligible',eligible]])for(const x of arr)signalAudit.push({period,variant:g,scope,...flatten(x),name:names.get(x.id)||x.id});
  console.log('SIGNALS',period,g,JSON.stringify(row));
 }
 for(const [costLabel,cost,CAP] of [['base',cfg,1e6],['doubleSlip',{...cfg,slip:cfg.slip*2},1e6]]){
  const scenario={},ref={};
  for(const g of Object.keys(labels)){
   const study=studyFor(g,CAP),r=sim(db,act,researchSignals[g],start,hi,5,cost,'D',{study,bands});
   for(const o of r.allOrders.filter(o=>o.reason==='買進')){
    assert(!settings[g].exclude.includes(o.id),'excluded security bought');
    const i=idx.get(o.signalDate);
    assert(i===idx.get(o.date)-1,'wrong signal date');
    assert(signalsByDay.C[i].some(e=>e.id===o.id&&e.eligible),'no same-day Bollinger C signal');
    assert(aMembership[i].has(o.id),'no same-day Top10 rank');

   }
   assert(r.allOrders.filter(o=>o.reason==='買進').every(o=>Number.isInteger(o.qty)&&o.qty>0&&o.entryCost<=BUDGET+1e-6&&o.entryCost+o.price*(1+cost.slip)*(1+cost.fee)>BUDGET-1e-6&&o.signalDate<o.date&&o.id.startsWith('上市:')));
   assert(r.curve.every(c=>c.cash>=-1e-5&&c.open<=10&&c.held.length===c.open));
   if(g!=='A')for(const o of r.allOrders.filter(o=>o.reason==='買進'))assert(researchSignals[g][idx.get(o.signalDate)].picks.some(e=>e.id===o.id));
   const prefix={period,cost:costLabel,variant:g},to=tradeOutcomes(r,hi);
   if(g==='E'||g==='X')ref[g]=to.arr;
   const common=ref[g==='X'||g==='RX'?'X':'E'];
   assert(common);
   const holdings=new Map(r.curve.map(c=>[c.date,new Set(c.held)]));
   const record=new Map(r.tradeRecords.map(t=>[t.id+'|'+t.entryDate,t]));
   const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
   const w=r.tradeRecords.filter(t=>t.pnl>0),l=r.tradeRecords.filter(t=>t.pnl<0),
    stops=r.tradeRecords.filter(t=>/^固定/.test(t.reason));
   const miss={},regimeMiss=Object.fromEntries(['bull','range','bear',...Object.keys(NAMES)].map(k=>[k,{h20:{count:0,missed:0},h60:{count:0,missed:0}}]));
   for(const n of [20,60]){
    const key=n===20?'f20':'f60',hitKey=n===20?'hit20':'hit50';
    const obs=common.filter(x=>x[key]!=null),eligible=obs.filter(x=>x[key][hitKey]!=null);
    let missed=0;
    for(const x of eligible){
     const milestoneDate=db.dates[x[key][hitKey]],heldAtMilestone=holdings.get(milestoneDate)?.has(x.id)??false;
     if(!heldAtMilestone)missed++;const state=market[x.i-1].state;for(const k of new Set([family(state),state])){const d=regimeMiss[k]['h'+n];d.count++;d.missed+=+!heldAtMilestone;}
     missAudit.push({...prefix,scope:'fixed_baseline',horizon:n,entryRegime:market[x.i-1].state,id:x.id,name:names.get(x.id)||x.id,entryDate:x.date,milestoneDate,heldAtMilestone,missed:!heldAtMilestone});
    }
    const ownObs=to.arr.filter(x=>x[key]!=null),own=ownObs.filter(x=>x[key][hitKey]!=null);let ownMiss=0,stopMiss=0;
    for(const x of own){
     const tr=record.get(x.id+'|'+x.date),milestoneDate=db.dates[x[key][hitKey]],missed=tr?tr.exitDate<=milestoneDate:false;
     if(missed)ownMiss++;
     const stopped=missed&&/^固定/.test(tr?.reason||'');if(stopped)stopMiss++;
     missAudit.push({...prefix,scope:'own_entry',horizon:n,id:x.id,name:names.get(x.id)||x.id,entryDate:x.date,milestoneDate,exitDate:tr?.exitDate??null,exitReason:tr?.reason??null,missed,stopped});
    }
    miss['h'+n]={baselineComplete:obs.length,baselineWinners:eligible.length,missed,rate:eligible.length?missed/eligible.length:null,ownComplete:ownObs.length,ownWinners:own.length,ownMissed:ownMiss,ownRate:own.length?ownMiss/own.length:null,stopMissed:stopMiss};
   }
   const tradeStats={wins:w.length,losses:l.length,flat:r.tradeRecords.length-w.length-l.length,avgWin:mean(w.map(t=>t.pnl)),avgLoss:mean(l.map(t=>t.pnl)),avgNet:mean(r.tradeRecords.map(t=>t.pnl)),avgWinRate:mean(w.map(t=>t.return)),avgLossRate:mean(l.map(t=>t.return)),stopClosed:stops.length,stopAvgPnl:mean(stops.map(t=>t.pnl)),stopWorstPnl:stops.length?Math.min(...stops.map(t=>t.pnl)):null,stopTriggered:r.exitSignals.filter(o=>/^固定/.test(o.reason)).length};
   for(const e of r.exitSignals.filter(o=>/^固定/.test(o.reason))){assert(e.close<=e.stopThreshold+1e-9,'stop fired above threshold');if(settings[g].adaptive)assert(family(e.marketState)!=='bull','adaptive stop fired in bull');}
   let peak=CAP,ddCash=0;for(const c of r.curve){peak=Math.max(peak,c.eq);ddCash=Math.max(ddCash,peak-c.eq);}
   const regime=Object.fromEntries(Object.keys(regimeMiss).map(k=>[k,{days:0,pnl:0,chain:1,peak:1,dd:0,entries:0,closed:0,wins:0,entryRealizedPnl:0,miss:regimeMiss[k]}]));
   let prior=CAP;for(const c of r.curve){const s=market[idx.get(c.date)-1].state;for(const k of new Set([family(s),s])){const z=regime[k];z.days++;z.pnl+=c.eq-prior;z.chain*=c.eq/prior;z.peak=Math.max(z.peak,z.chain);z.dd=Math.max(z.dd,1-z.chain/z.peak);}prior=c.eq;}
   for(const o of r.allOrders.filter(o=>o.reason==='買進')){const s=market[idx.get(o.date)-1].state;for(const k of new Set([family(s),s]))regime[k].entries++;}
   for(const t of r.tradeRecords){const s=market[idx.get(t.entryDate)-1].state;for(const k of new Set([family(s),s])){const z=regime[k];z.closed++;z.wins+=+(t.pnl>0);z.entryRealizedPnl+=t.pnl;}}
   for(const z of Object.values(regime)){z.win=z.closed?z.wins/z.closed:null;for(const m of Object.values(z.miss))m.rate=m.count?m.missed/m.count:null;}
   near(['bull','range','bear'].reduce((a,k)=>a+regime[k].pnl,0),r.pnl,'market daily PnL reconciliation');
   scenario[g]={label:labels[g],capital:CAP,maxEntryCost:BUDGET,stopPct:settings[g].stopPct??null,adaptive:!!settings[g].adaptive,tradeStats,miss,regime,pnl:r.pnl,win:r.win,dd:-r.dd,ddCash,entries:r.entries,closed:r.trades,open:r.open,avgInvested:r.meanInvested,maxInvested:Math.max(...r.curve.map(c=>c.invested)),maxOpen:Math.max(...r.curve.map(c=>c.open)),maxActualBuyCost:Math.max(0,...r.allOrders.filter(o=>o.reason==='買進').map(o=>o.entryCost)),totalBuyCost:r.allOrders.filter(o=>o.reason==='買進').reduce((s,o)=>s+o.entryCost,0),closedPnl:r.tradeRecords.reduce((s,t)=>s+t.pnl,0),unclosedPnl:r.pnl-r.tradeRecords.reduce((s,t)=>s+t.pnl,0),freezeDays:r.freezeDays,halfRiskDays:r.halfRiskDays,quality:r.quality,blocks:{cash:r.cashBlocked,exposure:r.exposureBlocked,quote:r.blocked,stale:r.stale},fillOutcomes:to.stats,exitReasons:r.reasons};
   for(const c of r.curve)curves.push({...prefix,...c,held:c.held.join(';')});
   for(const o of r.allOrders)fills.push({...prefix,...o,name:names.get(o.id)||o.id});
   for(const o of r.tradeRecords)trades.push({...prefix,...o,name:names.get(o.id)||o.id});
   for(const o of r.exitSignals)exit.push({...prefix,...o,name:names.get(o.id)||o.id});
   for(const x of to.arr)filledAudit.push({...prefix,...flatten(x),name:names.get(x.id)||x.id});
   console.log('ACCOUNT',period,costLabel,g,JSON.stringify(scenario[g]));
  }
  point.scenarios[costLabel]=scenario;
 }
 results.periods[period]=point;
}
function csv(name,rows){const cols=[...new Set(rows.flatMap(r=>Object.keys(r)))],v=x=>x==null?'':'"'+String(x).replace(/"/g,'""')+'"';fs.writeFileSync(path.join(out,name),'\ufeff'+cols.map(v).join(',')+'\n'+rows.map(r=>cols.map(k=>v(r[k])).join(',')).join('\n')+'\n');}
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(results,null,2)+'\n');fs.writeFileSync(path.join(out,'verified-inputs.json'),JSON.stringify(manifest,null,2)+'\n');
csv('equity.csv',curves);csv('fills.csv',fills);csv('trades.csv',trades);csv('exit-signals.csv',exit);csv('signal-outcomes.csv',signalAudit);csv('lead-time.csv',leadAudit);csv('fill-outcomes.csv',filledAudit);csv('daily-universe.csv',universe.slice(lo-1));csv('consensus-signals.csv',consensusAudit.filter(e=>e.index>=lo-1));csv('missed-main-rise.csv',missAudit);csv('raw-bollinger-signals.csv',eventRows.filter(e=>e.index>=lo-1).map(e=>({...e,name:names.get(e.id)||e.id})));csv('market-regimes.csv',market.slice(lo-1));
