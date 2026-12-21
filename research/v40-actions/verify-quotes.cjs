'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(process.argv[2]||path.join(__dirname,'../..'));
const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'quote-fingerprints.json')));
let matched=0;
for(const [p,days] of Object.entries(expected)){
 const actual=JSON.parse(fs.readFileSync(path.join(repo,p),'utf8'));
 assert.deepEqual(Object.keys(actual).sort(),Object.keys(days).sort(),p);
 for(const [date,rows] of Object.entries(actual)){
  let h1=2166136261,h2=5381;
  for(const row of rows){const s=JSON.stringify([row[0],...row.slice(2)]);for(let j=0;j<s.length;j++){const c=s.charCodeAt(j);h1=Math.imul(h1^c,16777619);h2=Math.imul(h2,33)^c}}
  assert.deepEqual([rows.length,h1>>>0,h2>>>0],days[date],p+' '+date);
  matched++;
 }
}
console.log('PASS: '+matched+' day fingerprints (code, market, OHLC, volume, row order; name excluded).');
