'use strict';
// Node 22+. Research only. Refuse to overwrite existing output.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),A=require('./analysis.cjs'),E=require('./engine.cjs');
const root=path.resolve(__dirname,'../..'),I='research/v40-integrated-validation/',P='research/v40-actions/';
const C=require('../v40-integrated-validation/policy.cjs'),source=require('../v40-integrated-validation/report.json'),M=source.provenance;
const out=process.argv[2];if(!out||fs.existsSync(out))throw Error('Specify a new non-existing output directory');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const verify=(p,sha)=>{const b=fs.readFileSync(path.join(root,p));const h=crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');if(h!==sha)throw Error('Pinned source mismatch '+p)};
for(const [p,s] of Object.entries(M.inputs))verify(p,s);
for(const [p,s] of [[I+'policy.cjs',M.validator.sha],[I+'supplement.json',M.supplement.sha],[P+'engine.cjs',M.engine.sha],[P+'terms.json',M.engine.termsSha]])verify(p,s);
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),raw={};
for(const p of Object.keys(M.inputs).filter(p=>p.startsWith('data/v12/quotes/')).sort())for(const [d,v] of Object.entries(read(p))){if(Object.hasOwn(raw,d))throw Error('Duplicate quote '+d);raw[d]=v;}
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base),m=q=>[q.pnl,q.trades,q.dd,q.win];
const priors=source.rows.map(x=>({mode:x.mode,group:x.group,costs:x.after.costs.map(c=>({id:c.id,full:m(c.full),recent:m(c.recent)})),rolling:x.after.rolling.map(w=>({length:w.length,windows:w.windows.map(w=>[m(w.base),m(w.slip2)])}))}));
const details=require('../v40-integrated-validation/integrated.cjs').mergeTerms(read(P+'terms.json'),read(I+'supplement.json'),archive);
const result=A.run(E,C,db,base,archive,details,priors,M.inputCommit,n=>console.log(n+'/22'));
const saved=require('./report.json');
const same=(a,b)=>{if(a===b)return true;if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b));if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;const ka=Object.keys(a),kb=Object.keys(b);return ka.length===kb.length&&ka.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]))};
if(!same(result,saved))throw Error('Replay mismatch');
fs.mkdirSync(out);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(result)+'\n');
const X=require('./export.cjs');fs.writeFileSync(path.join(out,'comparison.csv'),X.csv(result));fs.writeFileSync(path.join(out,'index.html'),X.html(result));
console.log('Verified '+result.checks+' baseline scenarios and '+result.simulations+' simulations.');
