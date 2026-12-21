'use strict';
// Node 22+; independent research only. Refuse to overwrite existing output.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),P=require('./portfolio.cjs'),A=require('./analysis.cjs'),X=require('./export.cjs');
const I='research/v40-integrated-validation/',V='research/v40-actions/',R='research/v44-regime-review/',root=path.resolve(__dirname,'../..');
const C=require('../v40-integrated-validation/policy.cjs'),E=require('../v44-regime-review/engine.cjs'),S=require('../v40-integrated-validation/report.json'),M=S.provenance,pin=require('./pins.json');
const out=process.argv[2];if(!out||fs.existsSync(out))throw Error('Specify a new non-existing output directory');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
function verify(p,sha){const b=fs.readFileSync(path.join(root,p));const h=crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');if(h!==sha)throw Error('Pinned source mismatch '+p)}
for(const [p,s] of Object.entries(M.inputs))verify(p,s);
for(const [p,s] of [[I+'policy.cjs',M.validator.sha],[I+'supplement.json',M.supplement.sha],[V+'engine.cjs',M.engine.sha],[V+'terms.json',M.engine.termsSha],[R+'engine.cjs',pin.v44Engine],[R+'report.json',pin.v44Report]])verify(p,s);
const base=read('data/v40/backtest.json'),archive=read('data/v37/actions.json'),raw={};
for(const p of Object.keys(M.inputs).filter(p=>p.startsWith('data/v12/quotes/')).sort())for(const [d,v] of Object.entries(read(p))){if(Object.hasOwn(raw,d))throw Error('Duplicate quote '+d);raw[d]=v;}
const db=C.buildDb(raw,new Set(read('data/v12/progress.json').closed),base),details=require('../v40-integrated-validation/integrated.cjs').mergeTerms(read(V+'terms.json'),read(I+'supplement.json'),archive);
const result=A.run(P,E,C,db,base,archive,details,A.extractBaseline(read(R+'report.json')),M.inputCommit,(n,g)=>console.log(n+'/8 '+g));
const saved=require('./report.json');
function same(a,b){if(a===b)return true;if(typeof a==='number'&&typeof b==='number')return Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b));if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;const ka=Object.keys(a),kb=Object.keys(b);return ka.length===kb.length&&ka.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]))}
if(!same(result,saved))throw Error('Saved output mismatch');
fs.mkdirSync(out);for(const [p,s] of [['report.json',JSON.stringify(result)+'\n'],['comparison.csv',X.csv(result)],['allocation.csv',X.allocationCsv(result)],['index.html',X.html(result)]])fs.writeFileSync(path.join(out,p),s);
console.log('Verified '+result.checks+' baseline comparisons and '+result.simulations+' simulations; prefix audit passed.');
