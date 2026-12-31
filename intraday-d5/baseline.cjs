'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const M=require('./model.js'),E=require('../research-web/engine/research/v44-regime-review/engine.cjs'),C=require('../research-web/engine/research/v40-integrated-validation/policy.cjs'),I=require('../research-web/engine/research/v40-integrated-validation/integrated.cjs');
// Extend only the read-only scan output; never modify the pinned strategy engine or its Top10 decision path.
const Module=require('node:module'),enginePath=require.resolve('../research-web/engine/research/v44-regime-review/engine.cjs');
const engineSource=fs.readFileSync(enginePath,'utf8'),rankNeedle='picks:picks.slice(0,10)';
assert.equal(engineSource.split(rankNeedle).length,2,'Original scan signature changed');
const wide=new Module(enginePath,module);wide.filename=enginePath;wide.paths=Module._nodeModulePaths(path.dirname(enginePath));
wide._compile(engineSource.replace(rankNeedle,'picks:picks.slice(0,10),watch20:picks.slice(0,20)'),enginePath);
const listed=id=>/^上市:\d{4}$/.test(id);
// Mirror the exact adjusted-history state from the unchanged D5 engine. Raw historical turnover is not adjusted.
function states(db,act){
 const hist=new Map();
 for(const [i,q] of db.quotes.entries()){
  for(const [id,e] of act.byDate.get(db.dates[i])||[])if(hist.has(id))hist.set(id,hist.get(id).map(b=>[b[0],b[1]*e.factor,b[2]*e.factor,b[3]*e.factor,b[4]*e.factor,b[5],b[6]]));
  for(const [id,b] of q){
   let a=hist.get(id);if(!a||a.at(-1)[0]!==i-1||Math.abs(b[4]/a.at(-1)[4]-1)>.2){a=[];hist.set(id,a);}
   a.push([...b,b[4]*b[5]]);if(a.length>121)a.shift();
  }
 }return hist;
}
function build({history,archive,terms,official,status}){
 assert(official?.strategyId==='D5_NATIVE'&&official.complete===true&&official.source?.actionsThrough===official.date,'D5 official snapshot unverified');
 assert(status?.ok===true&&status.date===official.date&&status.requested===official.date,'D5 official status unverified');
 const dates=Object.keys(history.days||{}).sort();assert(history.complete===true&&dates.length===160&&dates.at(-1)===official.date,'Rolling official history incomplete or not same date');
 const names=new Map(),quotes=dates.map((d,i)=>{const q=new Map();for(const r of history.days[d])if(C.validRow(r)&&r[2]==='上市'&&!q.has('上市:'+r[0])){const id='上市:'+r[0];q.set(id,[i,r[3],r[4],r[5],r[6],r[7]]);if(i===dates.length-1)names.set(id,r[1]);}assert(q.size>=500,'Incomplete listed prices '+d);return q;});
 const db={dates,quotes},act=E.actions(archive,terms,dates),actual=wide.exports.scan(db,act).at(-1);
 // Hard gate: independently reconstructed EOD Top10, eligibility and momentum must match the published official result.
 assert.equal(actual.total,official.source.eligible,'D5 eligibility parity failed');
 assert.equal(quotes.at(-1).size,official.source.quotes,'D5 source count mismatch');
 assert.deepEqual(actual.picks.map(p=>p.id),official.ranks.map(p=>p.id),'D5 rank parity failed');
 for(const [i,p] of actual.picks.entries()){assert(Math.abs(p.mom-official.ranks[i].momentum)<1e-8,'D5 momentum parity failed');assert.equal(p.p,official.ranks[i].price);}
 const hist=states(db,act),rows=[];
 for(const [id] of quotes.at(-1)){const b=hist.get(id);if(!listed(id)||!b||b.at(-1)[0]!==dates.length-1)continue;const f=M.feature(id.slice(3),names.get(id),b);if(f)rows.push(f);}
 rows.sort((a,b)=>a[0].localeCompare(b[0]));
 const data={schema:1,available:true,date:official.date,scope:'上市四碼',formula:'D5_NATIVE_INTRADAY',batchSize:M.BATCH,officialTop10:official.ranks.map(r=>r.id.slice(3)),officialTop20:actual.watch20.map((p,i)=>({rank:i+1,code:p.id.slice(3),name:names.get(p.id),price:p.p,momentum:p.mom})),rows};
 assert(M.validBaseline(data)&&M.validWatch20(data),'Invalid next-session baseline or Top20 observation');return data;
}
function loadVerified(root){
 const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8')),official=read('data/v40-d5/latest.json'),status=read('data/v40-d5/status.json'),history=read('data/v03/history.json');
 // Use the exact pinned historical quotes and append-only verified journals used by production,
 // not later edits to the rolling quote file. The rolling file supplies the ordered date window only.
 const end=read('research-web/engine/base.json').actualEnd,pins=read('research-web/engine/research/v49-volume-add/pins.json').quotes;
 const dates=Object.keys(history.days||{}).sort();assert(history.complete===true&&dates.length===160&&dates.at(-1)===official.date,'Rolling date window unverified');
 const wanted=new Set(dates),verifiedDays={};
 const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>Array.isArray(r)?r.map((v,i)=>i===1&&typeof v==='string'?'':v):r)])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 for(const p of new Set(dates.filter(d=>d<=end).map(d=>'data/v12/quotes/'+d.slice(0,7)+'.json'))){
  assert(pins[p],'Historical quote pin missing '+p);const raw=read(p);
  for(const d of Object.keys(raw))if(d>end)delete raw[d];
  assert.equal(crypto.createHash('sha1').update(norm(raw)).digest('hex'),pins[p].normalizedSha,'Historical quote pin mismatch '+p);
  for(const [d,rows] of Object.entries(raw))if(wanted.has(d))verifiedDays[d]=rows;
 }
 const fixed=read('research-web/engine/baseline-actions.json'),archive={...fixed,end:official.date,rows:[...fixed.rows]},keys=new Set(archive.rows.map(a=>a.date+'|'+a.id));
 const jdir=path.join(root,'data/research-web/journal');
 for(const f of fs.readdirSync(jdir).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()){
  const j=read('data/research-web/journal/'+f);assert.equal(j.date,f.slice(0,10));if(j.date>official.date)continue;assert(j.date>end&&Array.isArray(j.actions)&&Array.isArray(j.rows));
  if(wanted.has(j.date))verifiedDays[j.date]=j.rows;
  for(const a of j.actions){const k=a.date+'|'+a.id;assert(!keys.has(k),'Duplicate action');keys.add(k);archive.rows.push(a);}
 }
 assert(dates.every(d=>Array.isArray(verifiedDays[d])),'Pinned or journal trading session missing');
 const terms=I.mergeTerms(read('research-web/engine/research/v40-actions/terms.json'),read('research-web/engine/research/v40-integrated-validation/supplement.json'),archive);
 return {history:{complete:true,days:verifiedDays},archive,terms,official,status,cfg:C.costs(read('research-web/engine/base.json').assumptions)[0]};
}
function fromFiles(root){return build(loadVerified(root));}
if(require.main===module){
 const [root='.',out]=process.argv.slice(2);assert(out,'Output required');let r;
 try{r=fromFiles(root);console.log('D5 intraday baseline verified against official Top10:',r.date,r.rows.length,'warmup-qualified listed symbols; verified Top20',r.officialTop20.length);}
 catch(e){r={schema:1,available:false,reason:'最近正式行情未通過獨立動能基準驗證'};console.error('::warning::D5 intraday baseline withheld: '+String(e.message).slice(0,160));}
 fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(r)+'\n');
}
module.exports={build,states,fromFiles,loadVerified};
