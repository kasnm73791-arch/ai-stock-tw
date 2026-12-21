'use strict';
// Node 22+, run from combined independent branch. Writes only to a new output folder.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),I=require('./integrated.cjs');
const root=path.resolve(__dirname,'../..'),saved=require('./report.json'),manifest=saved.provenance;
const outArg=process.argv[2];if(!outArg)throw Error('Specify a NEW research output directory');
const output=path.resolve(outArg);if(fs.existsSync(output))throw Error('Output directory already exists');
const blob=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function verify(p,sha){const b=fs.readFileSync(path.join(root,p));if(blob(b)!==sha)throw Error('Pinned input mismatch '+p);return b;}
for(const [p,s] of Object.entries(manifest.inputs))verify(p,s);
const ap='research/v40-actions/',ip='research/v40-integrated-validation/';
for(const [p,s] of [[ap+'engine.cjs',manifest.engine.sha],[ap+'terms.json',manifest.engine.termsSha],[ap+'comparison.json',manifest.engine.comparisonSha],[ip+'policy.cjs',manifest.validator.sha],[ip+'supplement.json',manifest.supplement.sha]])verify(p,s);
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const C=require('./policy.cjs'),E=require('../v40-actions/engine.cjs'),old=require(path.join(root,'compare_v40.cjs'));
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),progress=read('data/v12/progress.json'),terms=I.mergeTerms(read(ap+'terms.json'),read(ip+'supplement.json'),archive),previous=read(ap+'comparison.json'),raw={};
for(const p of Object.keys(manifest.inputs).filter(p=>p.startsWith('data/v12/quotes/')).sort())for(const [date,rows] of Object.entries(read(p))){if(Object.hasOwn(raw,date))throw Error('Duplicate quote '+date);raw[date]=rows;}
const db=C.buildDb(raw,new Set(progress.closed),base);for(const d of Object.keys(raw))delete raw[d];
const result=I.run(db,base,archive,terms,old,E,C,previous,{rows:saved.rows.map(r=>r.before)},manifest);
// Source hashes ensure reproducibility, and every scenario's saved metrics and grades are checked.
const fields=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale','jumps'];
let checks=0;
for(let i=0;i<result.rows.length;i++){const r=result.rows[i],s=saved.rows[i];for(const v of ['before','after']){
 for(let k=0;k<r[v].costs.length;k++)for(const p of ['full','recent']){I.assertSame(r[v].costs[k][p],s[v].costs[k][p],fields,'Result cost '+r.mode+r.group+v);checks++;}
 for(let k=0;k<r[v].rolling.length;k++)for(let j=0;j<r[v].rolling[k].windows.length;j++)for(const c of ['base','slip2']){I.assertSame(r[v].rolling[k].windows[j][c],s[v].rolling[k].windows[j][c],fields,'Result rolling '+r.mode+r.group+v);checks++;}
 if(JSON.stringify(r[v].verdict)!==JSON.stringify(s[v].verdict))throw Error('Verdict mismatch');
}}
if(JSON.stringify(result.audit)!==JSON.stringify(saved.audit))throw Error('Audit mismatch');
fs.mkdirSync(output,{recursive:false});fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(result)+'\n');
fs.writeFileSync(path.join(output,'comparison.csv'),require('./export.cjs').csv(result));
fs.writeFileSync(path.join(output,'index.html'),require('./export.cjs').html(result));
console.log('Reproduced '+checks+' before/after simulations; baseline: '+result.audit.beforeChecks+', prior validator: '+result.audit.previousValidatorChecks+', previous corrected: '+result.audit.correctedChecks);
