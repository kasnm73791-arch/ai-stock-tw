'use strict';
// Independent paper accounts; original strategy files are unmodified pinned copies.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(process.env.RESEARCH_WEB_ROOT||path.join(__dirname,'..')), out=path.resolve(process.env.RESEARCH_WEB_OUT||path.join(root,'data/research-web'));
const lib=p=>require('./engine/research/'+p), C=lib('v40-integrated-validation/policy.cjs'),I=lib('v40-integrated-validation/integrated.cjs'),E=lib('v44-regime-review/engine.cjs'),V45=lib('v45-recent-allocation/portfolio.cjs'),L=lib('v49-volume-add/simulator.cjs'),U=lib('v49-volume-add/signals.cjs'),F=lib('v51-entry/signals.cjs'),S=lib('v51-entry/simulator.cjs'),R=lib('v52-regime/rank.cjs'),G=lib('v52-regime/regime.cjs'),T=lib('v52-regime/simulator.cjs');
const base=require('./engine/base.json'), fixed=require('./engine/baseline-actions.json'), progress=require('./engine/progress.json'), pins=lib('v49-volume-add/pins.json').quotes;
const start='2026-12-23', groups=['A','B','C','D','E'], cfg=C.costs(base.assumptions)[0], read=p=>JSON.parse(fs.readFileSync(path.join(root,p))), end=base.actualEnd, journal=path.join(out,'journal');
const write=(p,o)=>{const b=JSON.stringify(o)+'\n',tmp=p+'.tmp';fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(tmp,b);fs.renameSync(tmp,p)};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const sha=v=>crypto.createHash('sha1').update(v).digest('hex');
function quoteMap(rows,i){const q=new Map, n=new Map;for(const r of rows)if(C.validRow(r)){const id=r[2]+':'+r[0];if(!q.has(id)){q.set(id,[i,r[3],r[4],r[5],r[6],r[7]]);n.set(id,r[1])}}assert(q.size>=800,'Incomplete quotes');for(const [m,min] of Object.entries(G.P.universe))assert([...q.keys()].filter(k=>k.startsWith(m+':')).length>=min,'Missing market '+m);return {q,n}}
function rowsKey(rows){return sha(JSON.stringify(rows.filter(C.validRow).map(r=>[r[0],r[2],...r.slice(3)]).sort((a,b)=>(a[1]+a[0]).localeCompare(b[1]+b[0]))))}
let requested=null;
function generate(){
 const raw={};for(const [p,v] of Object.entries(pins)){const o=read(p);for(const d of Object.keys(o))if(d>end)delete o[d];assert.equal(sha(norm(o)),v.normalizedSha,'Historical quote pin mismatch: '+p);for(const [d,rows] of Object.entries(o))if(d<=end){assert(!raw[d]);raw[d]=rows}}
 const db=C.buildDb(raw,new Set(progress.closed),base);let names=quoteMap(raw[end],db.hi).n;
 const history=read('data/v03/history.json'),live=read('data/v40/live.json');
 const dates=Object.keys(history.days).sort();requested=dates.at(-1);
 assert(history.complete&&dates.length===160,'Incomplete 160-session history');assert(live.complete&&live.date===requested,'V4.0 / OHLC date mismatch');
 const currentPath='data/research-web/actions-current.json', newer=read(fs.existsSync(path.join(root,currentPath))?currentPath:'data/v37/actions.json');assert(newer.complete&&newer.end>=requested,'官方公司行動資料不完整或日期未更新');
 const archived=new Map;fs.mkdirSync(journal,{recursive:true});for(const f of fs.readdirSync(journal).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x))){const j=JSON.parse(fs.readFileSync(path.join(journal,f)));assert.equal(j.date,f.slice(0,10));assert(j.date>end);archived.set(j.date,j)}
 const last=[...archived.keys()].sort().at(-1)||end;assert(newer.start<=last,'公司行動來源未涵蓋上次有效交易日');assert(requested>=last,'Source regressed');assert(dates.includes(last),'Research journal has a gap or no overlap with rolling history');
 for(const d of dates.filter(d=>d>end)){const rows=history.days[d],old=archived.get(d);if(old){assert.equal(rowsKey(old.rows),rowsKey(rows),'Archived quote correction requires review: '+d);continue;}assert(d>last,'Missing archived session '+d);quoteMap(rows,0);archived.set(d,{date:d,rows,actions:newer.rows.filter(a=>a.date>last&&a.date<=d&&a.date>(dates[dates.indexOf(d)-1]||last))});}
 const archive={...fixed,end:requested,rows:[...fixed.rows]};const keys=new Set(archive.rows.map(a=>a.date+'|'+a.id));
 const oldEvents=[...archived.values()].flatMap(j=>j.actions).filter(a=>a.date>=newer.start&&a.date<=last);
 const signature=a=>JSON.stringify(a.map(x=>[x.date,x.id,x.source,x.previous,x.reference,x.factor,x.type]).sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y))));
 assert.equal(signature(oldEvents),signature(newer.rows.filter(a=>a.date>end&&a.date>=newer.start&&a.date<=last)),'已封存的公司行動有修正，需人工確認');
 for(const [d,j] of [...archived].sort((a,b)=>a[0].localeCompare(b[0]))){assert(d<=requested);const {q,n}=quoteMap(j.rows,db.dates.length);db.dates.push(d);db.quotes.push(q);names=n;for(const a of j.actions){const k=a.date+'|'+a.id;assert(!keys.has(k),'Duplicate archived action '+k);keys.add(k);archive.rows.push(a)}}
 db.hi=db.dates.length-1;
 // The original action archive covers the original evaluation period, not the earlier warm-up.
 const terms=I.mergeTerms(lib('v40-actions/terms.json'),lib('v40-integrated-validation/supplement.json'),archive),act=E.actions(archive,terms,db.dates);
 const wide=R.scan(db,act),rank=wide.map(x=>({...x,picks:x.picks.slice(0,10)})),states=G.scan(db,act),feature=F.cached(db,act),hi=db.hi;
 assert(rank[hi].total>=500&&states[hi].ready,'Ranking or market regime coverage insufficient');
 const adaptive=wide.map((x,i)=>({...rank[i],picks:G.select(x.picks,states[i],feature,i)}));
 const display=(v,items)=>items.map((x,j)=>{const f=feature(hi,x.id),a=v==='V4.9'?Object.fromEntries(['B','C','D','E'].map(g=>[g,!!U.signal(db,act,hi+1,x.id,g)])):null;
 return {rank:j+1,id:x.id,name:names.get(x.id)||x.id,price:x.p,momentum:x.mom,preferred:x.preferred??null,originalRank:x.originalRank??j+1,signals:v==='V4.9'?a:{B:f.B,C:f.C,D:f.D},support:v==='V4.9'?null:f.support,stop:v==='V4.9'?null:x.p-Math.max(.03*x.p,Math.min(.12*x.p,2*x.atr)),trailTrigger:x.p*1.10,trailExample:x.p*1.10*.92};});
 const k=db.dates.findIndex(d=>d>=start),paper={};
 const summarize=z=>{let prior=base.capital;return {pnl:z.pnl,dd:z.dd,trades:z.trades,win:z.win,open:z.open,stale:z.stale,jumps:z.jumps.length,unverified:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,curve:z.curve.map(c=>{const r={date:c.date,equity:c.eq,pnl:c.eq-base.capital,daily:c.eq-prior,invested:c.invested,open:c.open};prior=c.eq;return r}),positions:z.positions?.map(h=>({id:h.id,name:names.get(h.id)||h.id,entry:h.entry,mark:h.mark,stop:h.stop,line:h.line,qty:h.qty,pending:h.pending||null}))??null};};
 if(k>=0){
  const a=V45.simulate(E,db,act,rank,db.lo,hi,60,cfg,'A'),c=V45.simulate(E,db,act,rank,db.lo,hi,60,cfg,'C'),targets=V45.decisions(a.curve,c.curve,db.dates,db.lo,hi);
  for(const v of ['V4.9','V5.1','V5.2']){paper[v]={};for(const g of groups){const z=v==='V4.9'?L.simulate(E,db,act,rank,k,hi,60,cfg,'V45',targets,g):v==='V5.1'?S.simulate(db,act,rank,k,hi,60,cfg,g,feature):T.simulate(db,act,['A','B'].includes(g)?rank:adaptive,k,hi,60,cfg,g,states,feature);paper[v][g]=summarize(z);}}
 }
 const data={date:requested,baselineEnd:end,capital:base.capital,start,horizon:60,costs:{fee:cfg.fee,tax:cfg.tax,slip:cfg.slip},state:{name:G.names[states[hi].state],cap:states[hi].cap,breadth:states[hi].breadth},source:{official:'TWSE / TPEx 日K、官方公司行動參考價',rows:db.quotes[hi].size,actionThrough:requested,archiveRows:archive.rows.length,exactLedgerComplete:false},eligible:wide[hi].eligible,versions:{'V4.9':display('V4.9',rank[hi].picks),'V5.1':display('V5.1',rank[hi].picks),'V5.2':display('V5.2',adaptive[hi].picks)},paper};
 // V5.3 is independent; an optional source or strategy adapter error cannot break existing versions.
 try{data.v53=require('./v53-dashboard.cjs').generate({root,out,db,act,adaptive,states,feature,names,cfg,k,hi,end,summarize,write});}
 catch(e){data.v53Error=String(e.message).slice(0,240);console.error('V5.3 only:',e);}
 // Independent V6.2 production-facing paper analysis; the original V5.3 research remains intact.
 try{require('./v62-dashboard.cjs').generate({root,db,act,names,cfg,write});}catch(e){write(path.join(root,'data/v62/status.json'),{version:'6.2',ok:false,requested,reason:'V6.2 adapter failed'});console.error('V6.2:',e.message);}
 for(const [d,j] of archived)if(!fs.existsSync(path.join(journal,d+'.json')))write(path.join(journal,d+'.json'),j);
 write(path.join(out,'latest.json'),data);write(path.join(out,'status.json'),{ok:true,requested,date:requested});console.log('Research web snapshot',requested,'candidates',Object.values(data.versions).map(a=>a.length),'paper sessions',k>=0?hi-k+1:0);
}
try{generate()}catch(e){write(path.join(root,'data/v62/status.json'),{version:'6.2',ok:false,requested,reason:'上游盤後資料未通過驗證'});write(path.join(out,'status.json'),{ok:false,requested,reason:String(e.message).slice(0,240)});console.error(e);process.exitCode=1}
