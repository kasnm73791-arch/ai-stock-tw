'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {load}=require('./run.cjs');const {db,act,fixedChips,originalIndex}=load(),root=path.resolve(process.argv[2]||'repo'),original=require(path.join(root,'research-web/v62-dashboard.cjs')),base=require(path.join(root,'research-web/engine/base.json')),C=require(path.join(root,'research-web/engine/research/v40-integrated-validation/policy.cjs'));
const hi=db.dates.indexOf(base.actualEnd),d={...db,dates:db.dates.slice(0,hi+1),quotes:db.quotes.slice(0,hi+1),hi};
const r=original.compute({db:d,act,names:new Map(),cfg:C.costs(base.assumptions)[0],index:originalIndex,chips:fixedChips,journal:{}});
const expected=require(path.join(root,'research-web/v62-config.json')).benchmarkEquity;assert(Math.abs(r.result.reference.equity-expected)<1e-6);const result={status:'pass',date:r.result.date,actual:r.result.reference.equity,expected,delta:r.result.reference.equity-expected};fs.writeFileSync(path.join(__dirname,'outputs/baseline-verification.json'),JSON.stringify(result,null,2)+'\n');console.log(result);
