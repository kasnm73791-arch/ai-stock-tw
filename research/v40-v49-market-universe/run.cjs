'use strict';
// Independent research only. No changes to market data, production strategies, or orders.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const V40=require('../../compare_v40.cjs'),M=require('../../momentum_v37.cjs'),C=require('../v40-integrated-validation/policy.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),E=require('../v44-regime-review/engine.cjs'),P=require('../v45-recent-allocation/portfolio.cjs'),Z=require('../v49-volume-add/simulator.cjs'),S=require('../v49-volume-add/signals.cjs'),pins=require('../v49-volume-add/pins.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2],normalized=process.argv.includes('--normalized-cache');
if(!out||fs.existsSync(out))throw Error('Supply NEW output directory');
const bytes=p=>fs.readFileSync(path.join(root,p)),read=p=>JSON.parse(bytes(p));
const hash=(b,git=false)=>{const h=crypto.createHash('sha1');if(git)h.update('blob '+b.length+'\0');return h.update(b).digest('hex')};
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
for(const [p,sha] of Object.entries(pins.inputs))assert.equal(hash(bytes(p),true),sha,'Pin '+p);
for(const [p,sha] of Object.entries({'compare_v40.cjs':'3fad97824a4c62956004a0a005d781ebd999876e','momentum_v37.cjs':'adeef91a7b556202456df8087300bdb59cad21da','research/v49-volume-add/outputs/summary.json':'040d936fd00308f7f6df2063639be57c9d32e050'}))assert.equal(hash(bytes(p),true),sha,'Pin '+p);
const raw={};let rawMatches=0,normalizedMatches=0;
for(const [p,v] of Object.entries(pins.quotes)){
 const b=bytes(p),o=JSON.parse(b);if(hash(b,true)===v.sourceSha)rawMatches++;else assert.ok(normalized,'Quote blob mismatch '+p);
 assert.equal(hash(norm(o)),v.normalizedSha,p+' normalized fingerprint');normalizedMatches++;
 for(const [d,rows] of Object.entries(o)){assert.ok(!Object.hasOwn(raw,d));raw[d]=rows}
}
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),old49=read('research/v49-volume-add/outputs/summary.json');
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base);
for(const d of Object.keys(raw))delete raw[d];
const terms=I.mergeTerms(read('research/v40-actions/terms.json'),read('research/v40-integrated-validation/supplement.json'),archive);
const costs=C.costs(base.assumptions).slice(0,2),{lo,hi,dates}=db,groups=['A','B','C','D','E'];
let checks=0;const rows=[],coverage=[];
const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)));
const compare=(got,ref,label)=>{for(const k of ['entries','trades','win','pnl','cagr','dd','meanInvested','open','payoffRatio','stale','blocked'])assert.ok(same(got[k],ref[k]),label+' '+k+' '+JSON.stringify([got[k],ref[k]]));checks++};
function add(version,market,horizon,group,cfg,z,ref){const m=C.compact(z,dates[lo],dates[hi],base.capital);if(ref)compare(m,ref,version+' '+market+' '+horizon+' '+group+' '+cfg.id);
 rows.push({version,market,horizon,group,cost:cfg.id,...m,...(version==='V4.9'?{addCount:z.orders.filter(o=>o.reason==='加碼').length,synthetic:z.ledger.filter(e=>e.quality==='synthetic').length,unverified:z.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length}:{})});
}
function scope(m){return m==='混合'?db:{...db,quotes:db.quotes.map(q=>new Map([...q].filter(([id])=>id.startsWith(m+':'))))};}
function counts(sig,m,v){const a=sig.slice(lo-1,hi).map(s=>s.total);coverage.push({market:m,version:v,min:Math.min(...a),max:Math.max(...a),under500:a.filter(n=>n<500).length});assert.ok(a.every(n=>n>0));}
for(const market of ['混合','上市','上櫃']){
 const d=scope(market),s=V40.scan(d.quotes);counts(s,market,'V4.0');
 for(const [mode,h] of Object.entries(C.HORIZONS))for(const g of groups)for(const cfg of costs){
  const z=V40.simulate(d,s,lo,hi,h,cfg,g);
  if(market!=='混合')assert.ok(z.positions.every(x=>x.id.startsWith(market+':'))&&z.orders.every(x=>x.id.startsWith(market+':')));
  add('V4.0',market,h,g,cfg,z,market==='混合'?base.strategies[mode].full[cfg.id==='base'?'groups':'stress'][g]:null);
 }
 console.log('V4.0',market,'complete');
 const act=E.actions(archive,terms,d.dates),sig=E.scan(d,act);counts(sig,market,'V4.9');
 const a=P.simulate(E,d,act,sig,lo,hi,60,costs[0],'A'),c=P.simulate(E,d,act,sig,lo,hi,60,costs[0],'C'),targets=P.decisions(a.curve,c.curve,d.dates,lo,hi);
 for(const g of groups)for(const cfg of costs){
  const z=Z.simulate(E,d,act,sig,lo,hi,60,cfg,'V45',targets,g,S.POLICY);
  if(market!=='混合')assert.ok(z.orders.every(x=>x.id.startsWith(market+':')));
  add('V4.9',market,60,g,cfg,z,market==='混合'?old49.rows.find(r=>r.group===g).costs.find(x=>x.id===cfg.id).full:null);
 }
 console.log('V4.9',market,'complete');
}
const result={status:'research-only',actualFrom:base.actualFrom,actualEnd:base.actualEnd,capital:base.capital,days:base.days,warmup:base.warmup,costs,rawMatches,normalizedMatches,checks,coverage,rows,engineHashes:{v40:hash(bytes('compare_v40.cjs'),true),v37:hash(bytes('momentum_v37.cjs'),true)}};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');
const hdr=['version','market','horizon','group','cost','from','to','pnl','win','cagr','dd','trades','entries','open','meanInvested','payoffRatio','jumps','stale','blocked','addCount','unverified','synthetic'];
fs.writeFileSync(path.join(out,'comparison.csv'),'\ufeff'+[hdr.join(','),...rows.map(r=>hdr.map(k=>r[k]??'').join(','))].join('\r\n')+'\r\n');
console.log('Done',rows.length,'simulations',checks,'baseline reconciliations',JSON.stringify(coverage));
