'use strict';
// Run this from any directory; reads pinned project inputs, writes only here.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const core=require('./core.cjs');
const ROOT=path.resolve(__dirname,'../..');
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'sources.json'),'utf8'));
const blobSha=b=>crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const expected={...manifest.sourceShas,...manifest.quoteShas};
function bytes(p){const b=fs.readFileSync(path.join(ROOT,p));if(blobSha(b)!==expected[p])throw Error(`Pinned source mismatch: ${p}; checkout ${manifest.commit}`);return b;}
function json(p){return JSON.parse(bytes(p));}
for(const p of Object.keys(manifest.sourceShas))bytes(p);
const base=json('data/v40/backtest.json'),progress=json('data/v12/progress.json'),raw={};
for(const p of Object.keys(manifest.quoteShas).sort())for(const [date,rows] of Object.entries(json(p))){if(Object.hasOwn(raw,date))throw Error('Duplicate quote date: '+date);raw[date]=rows;}
const db=core.buildDb(raw,new Set(progress.closed),base);
for(const d of Object.keys(raw))delete raw[d];
const engine=require(path.join(ROOT,'compare_v40.cjs'));
const result=core.run(db,base,engine,manifest);
if(result.rows.some(x=>x.mismatches.length))throw Error('Original baseline did not reconcile; no report overwritten');
const out=path.join(__dirname,'report.json');fs.writeFileSync(out+'.tmp',JSON.stringify(result,null,2)+'\n');fs.renameSync(out+'.tmp',out);
require('./render.cjs').writePage(result,path.join(__dirname,'index.html'));
console.log(`Recomputed ${result.rows.length} strategies, reconciled ${result.rows.length*4} historical combinations.`);
