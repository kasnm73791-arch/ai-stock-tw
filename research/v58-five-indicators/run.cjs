'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const C=require('../v40-integrated-validation/policy.cjs'),E=require('../v44-regime-review/engine.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),G=require('../v52-regime/regime.cjs'),U=require('./simulator.cjs'),S=require('./indicators.cjs'),{evaluate}=require('./evaluate.cjs'),frozen=require('./verified/summary.json'),prior=require('../v57-entry-score/verified/summary.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2];if(!out||fs.existsSync(out))throw Error('Supply a NEW output directory; research only');
const read=p=>fs.readFileSync(path.join(root,p)),j=p=>JSON.parse(read(p)),gitSha=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const pins=j('research/v49-volume-add/pins.json').quotes,raw={};
for(const [p,sha] of Object.entries(frozen.hashes))if(!Object.hasOwn(pins,p))assert.equal(gitSha(read(p)),sha,p);
for(const [p,x] of Object.entries(pins)){const b=read(p);assert.equal(gitSha(b),x.sourceSha,p);assert.equal(x.sourceSha,frozen.hashes[p]);const m=JSON.parse(b);assert.equal(Object.keys(m).length,x.days);for(const [d,rows] of Object.entries(m)){assert.ok(!Object.hasOwn(raw,d));raw[d]=rows}}
const base=j('data/v40/backtest.json'),archive=j('data/v37/actions.json'),db=C.buildDb(raw,new Set(j('data/v12/progress.json').closed),base);for(const d of Object.keys(raw))delete raw[d];
const terms=I.mergeTerms(j('research/v40-actions/terms.json'),j('research/v40-integrated-validation/supplement.json'),archive);
const result=evaluate({C,E,I,G,S,U,db,base,archive,terms,prior});result.sourceCommit=frozen.sourceCommit;result.hashes=frozen.hashes;result.audit.quoteMonths=Object.keys(pins).length;
function same(a,b,k='root'){if(typeof a==='number'){assert.ok(typeof b==='number'&&(a===b||Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b))),k);return}if(a===null||typeof a!=='object'){assert.equal(a,b,k);return}assert.ok(b!==null&&typeof b==='object',k);assert.deepEqual(Object.keys(a),Object.keys(b),k);for(const key of Object.keys(a))same(a[key],b[key],k+'.'+key)}
same(result,frozen);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');console.log('Verified V5.8 frozen first run',result.audit);
