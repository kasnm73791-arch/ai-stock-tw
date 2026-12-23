'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const C=require('../v40-integrated-validation/policy.cjs'),E=require('../v44-regime-review/engine.cjs'),I=require('../v40-integrated-validation/integrated.cjs'),G=require('../v52-regime/regime.cjs'),V58=require('../v58-five-indicators/indicators.cjs'),Vsim=require('../v58-five-indicators/simulator.cjs'),S=require('./strategy.cjs'),U=require('./simulator.cjs'),{evaluate}=require('./evaluate.cjs'),old=require('../v58-five-indicators/verified/summary.json');
const root=path.resolve(__dirname,'../..'),out=process.argv[2];if(!out||fs.existsSync(out))throw Error('Supply a NEW output directory; research only');
const read=p=>fs.readFileSync(path.join(root,p)),j=p=>JSON.parse(read(p)),gitSha=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const frozen=require('./verified/summary.json'),pins=j('research/v49-volume-add/pins.json').quotes,raw={};
for(const [p,h] of Object.entries(frozen.inputs))if(!Object.hasOwn(pins,p))assert.equal(gitSha(read(p)),h,p);
for(const [p,x] of Object.entries(pins)){const b=read(p);assert.equal(gitSha(b),x.sourceSha,p);assert.equal(x.sourceSha,frozen.hashes[p]);const m=JSON.parse(b);assert.equal(Object.keys(m).length,x.days);for(const [d,rows] of Object.entries(m)){assert.ok(!Object.hasOwn(raw,d));raw[d]=rows}}
const index=fs.readFileSync(path.join(__dirname,'inputs/market-index.json'));assert.equal(gitSha(index),frozen.indexBlob);
const base=j('data/v40/backtest.json'),archive=j('data/v37/actions.json'),db=C.buildDb(raw,new Set(j('data/v12/progress.json').closed),base);for(const d of Object.keys(raw))delete raw[d];
const terms=I.mergeTerms(j('research/v40-actions/terms.json'),j('research/v40-integrated-validation/supplement.json'),archive);
const actual=evaluate({C,E,I,S,U,V58,Vsim,G,db,base,archive,terms,indexCache:JSON.parse(index),old});
const parts=['shadowResults','market','choices'];for(const k of parts){frozen[k]=require('./verified/'+k+'.json');}
for(const k of ['sourceCommit','hashes','indexBlob','indexSourceCommit','inputs'])actual[k]=frozen[k];
function same(a,b,k='root'){if(typeof a==='number'){assert.ok(typeof b==='number'&&(a===b||Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b))),k);return}if(a===null||typeof a!=='object'){assert.equal(a,b,k);return}assert.ok(b!==null&&typeof b==='object',k);assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort(),k);for(const key of Object.keys(a))same(a[key],b[key],k+'.'+key)}
same(actual,frozen);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(actual,null,2)+'\n');console.log('V5.9 frozen result verified',actual.audit);
