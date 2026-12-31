'use strict';
// One-time user-authorized paper-account replay. Immutable quotes; no new alerts or orders.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const B=require('../intraday-d5/baseline.cjs'),D=require('./v40-d5-dashboard.cjs'),C=require('./engine/research/v40-integrated-validation/policy.cjs'),E=require('./engine/research/v44-regime-review/engine.cjs');
const {loadVerified,build}=B;
const root=path.resolve(process.argv[2]||'.'),out=path.join(root,'data/v40-d5'),read=p=>JSON.parse(fs.readFileSync(p,'utf8')),backup=path.join(out,'archive-before-20261221-replay');
function write(p,o){fs.mkdirSync(path.dirname(p),{recursive:true});const tmp=p+'.tmp';fs.writeFileSync(tmp,JSON.stringify(o)+'\n');fs.renameSync(tmp,p);}
const old=read(path.join(out,'latest.json'));
if(old.paper.authorizedAfter===D.AFTER){
 assert.equal(old.paper.start,'2026-12-21');assert.equal(old.lotPaper.start,'2026-12-21');assert(fs.existsSync(path.join(backup,'latest.json')));
 console.log('D5 replay already migrated; append-only daily generation remains active.');process.exit(0);
}
assert.equal(old.paper.authorizedAfter,D.LEGACY_AFTER);assert.equal(old.date,'2026-12-30','Migration must use the last verified pre-cutover session; stop on concurrent new data');
const input=loadVerified(root);build(input); // Independent parity gate for published official full-market ranking.
const dates=Object.keys(input.history.days).sort(),names=new Map(),quotes=dates.map((d,i)=>{const q=new Map();for(const r of input.history.days[d])if(C.validRow(r)&&r[2]==='上市'){const id=r[2]+':'+r[0];if(!q.has(id)){q.set(id,[i,r[3],r[4],r[5],r[6],r[7]]);if(i===dates.length-1)names.set(id,r[1]);}}return q;});
const db={dates,quotes,hi:dates.length-1},act=E.actions(input.archive,input.terms,dates),cfg=input.cfg;
const legacy=D.compute({db,act,names,cfg,after:D.LEGACY_AFTER});
assert.deepEqual(legacy.result,old,'Old paper/rank snapshot must be exactly reproduced before rebase');
const lotRecords=x=>Object.fromEntries(x.result.lotPaper.daily.map(r=>[r.date,{...r,orders:r.orders.map(({name,...o})=>o)}]));
for(const [dir,expected] of [['journal',legacy.records],['lot-journal',lotRecords(legacy)]]){
 for(const file of fs.readdirSync(path.join(out,dir)).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f))){const r=read(path.join(out,dir,file));assert.deepEqual(r,expected[r.date],'Legacy sealed record mismatch '+dir+'/'+file);}
}
const next=D.compute({db,act,names,cfg});
const sessions=dates.filter(d=>d> D.AFTER);
assert.deepEqual(sessions,['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-28','2026-12-29','2026-12-30']);
assert.deepEqual(next.result.lotPaper.daily.map(r=>r.date),sessions);
assert.deepEqual(next.result.ranks.map(({weight,...r})=>r),old.ranks.map(({weight,...r})=>r),'Closing rank must not change');
for(const d of sessions){const i=dates.indexOf(d),pfx=D.compute({db:{...db,dates:dates.slice(0,i+1),quotes:quotes.slice(0,i+1),hi:i},act,names,cfg});assert.deepEqual(pfx.result.lotPaper.daily,next.result.lotPaper.daily.filter(r=>r.date<=d),'Future leakage: '+d);assert.deepEqual(pfx.records[d],next.records[d]);}
assert(next.result.lotPaper.daily.every(r=>r.warnings.length===0),'Unresolved held price or company action');
assert(!fs.existsSync(backup),'Backup already exists: review migration manually');
fs.mkdirSync(backup,{recursive:true});
for(const f of ['latest.json','status.json','journal','lot-journal'])fs.cpSync(path.join(out,f),path.join(backup,f),{recursive:true,errorOnExist:true,force:false});
for(const [d,r] of Object.entries(next.records))write(path.join(out,'journal',d+'.json'),r);
for(const [d,r] of Object.entries(lotRecords(next)))write(path.join(out,'lot-journal',d+'.json'),r);
write(path.join(out,'latest.json'),next.result);
console.log('D5 replay verified from prior-session signal, next-open executions, all prefixes; old ledger archived.');
console.log(JSON.stringify({date:next.result.date,sessions:next.result.lotPaper.daily.map(r=>({date:r.date,pnl:r.pnl,buys:r.buys,sells:r.sells,open:r.open})),pnl:next.result.lotPaper.pnl,contributed:next.result.lotPaper.contributed,holdings:next.result.lotPaper.positions.map(r=>r.id)}));
