'use strict';
// Run from a checkout of the independent research branch. Only write to a NEW directory.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),E=require('./engine.cjs'),{build}=require('./replay.cjs');
const root=path.resolve(__dirname,'../..'),manifest=require('./manifest.json'),terms=require('./terms.json');
const arg=process.argv[2];if(!arg)throw Error('Specify a new independent output directory (outside repository recommended)');
const output=path.resolve(arg);if(fs.existsSync(output))throw Error('Output directory already exists: '+output);
const hash=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const read=p=>{const b=fs.readFileSync(path.join(root,p)),expected=manifest.blobs[p];if(!expected||hash(b)!==expected)throw Error('Pinned input mismatch: '+p);return b.toString('utf8')};
for(const p of Object.keys(manifest.blobs))read(p);
const parse=p=>JSON.parse(read(p));
const base=parse('data/v39/backtest.json'),original=parse('data/v40/backtest.json'),archive=parse('data/v37/actions.json'),progress=parse('data/v12/progress.json');
const valid=Function('return '+read('index.html').match(/function validRow[^\n]+/)[0])(),raw=new Map(),names={},nameDates={};
for(const p of Object.keys(manifest.blobs).filter(p=>p.startsWith('data/v12/quotes/')).sort())for(const [d,rs] of Object.entries(parse(p))){
 const q=new Map();for(const r of rs)if(valid(r)){const id=r[2]+':'+r[0];if(!q.has(id))q.set(id,[0,...r.slice(3)]);if(!nameDates[id]||d>nameDates[id]){names[id]=r[1];nameDates[id]=d}}raw.set(d,q)
}
const closed=new Set(progress.closed),dates=[];for(let j=0,d=new Date(base.actualEnd+'T00:00:00Z');j<1300;j++,d.setUTCDate(d.getUTCDate()-1)){
 const day=d.toISOString().slice(0,10);if(!d.getUTCDay()||d.getUTCDay()===6)continue;if(raw.has(day))dates.push(day);else if(!closed.has(day))break
}
dates.reverse();dates.splice(0,Math.max(0,dates.length-base.days-base.warmup));
const quotes=dates.map((d,i)=>{const q=raw.get(d);for(const b of q.values())b[0]=i;return q});
const r=build({dates,quotes},archive,base,original,terms,manifest,E,require(path.join(root,'compare_v40.cjs')),require(path.join(root,'momentum_v37.cjs')),names);
fs.mkdirSync(output,{recursive:false});for(const [name,data] of Object.entries({'comparison.json':r.compact,'ranking.json':r.ranking,'ledger.json':r.ledger,'fixtures.json':r.fixtures}))fs.writeFileSync(path.join(output,name),JSON.stringify(data)+'\n');
fs.writeFileSync(path.join(output,'comparison.csv'),r.csv);
const saved=require('./comparison.json');for(const [m,z] of Object.entries(saved.strategies))for(const [p,v] of Object.entries(z))for(const [k,rr] of Object.entries(v))for(const [g,x] of Object.entries(rr))for(const f of E.fields){const a=x.after[f],b=r.compact.strategies[m][p][k][g].after[f];if(!(a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7)))throw Error('Reproduction mismatch '+[m,p,k,g,f,a,b])}
console.log('Reproduced 80 corrected runs; baseline fields checked:',r.compact.audit.baselineChecks,'prefix invariant:',r.compact.audit.prefixInvariant);
