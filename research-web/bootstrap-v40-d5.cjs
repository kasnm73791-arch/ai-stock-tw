'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const C=require('./engine/research/v40-integrated-validation/policy.cjs'),E=require('./engine/research/v44-regime-review/engine.cjs'),I=require('./engine/research/v40-integrated-validation/integrated.cjs'),D=require('./v40-d5-dashboard.cjs');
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
const write=(p,x)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(x)+'\n')};
const x=D.generate({root,db,act,names,cfg,write});assert(x);assert.equal(x.paper.start,null);const old=read('data/v62/latest.json');assert.deepEqual(x.ranks.map(r=>[r.id,r.price,r.momentum]),old.ranks.map(r=>[r.id,r.price,r.momentum]));console.log('Official archived 12/24 ranking reproduced exactly; no post-cutover trades');
