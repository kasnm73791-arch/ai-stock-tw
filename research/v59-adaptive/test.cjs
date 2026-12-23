'use strict';
const assert=require('node:assert/strict'),S=require('./strategy.cjs');
const days=Array.from({length:257},(_,i)=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10)),m={};
for(let i=0;i<days.length;i++){const d=days[i];(m[d.slice(0,7)]??={})[d]=i<252?100:[90,80,81,85,95][i-252];}
const a=S.market(days,m);assert.equal(a[250].state,'unknown');assert.equal(a[251].state,'bull');assert.equal(a[252].raw,'correction');assert.equal(a[253].state,'bear');assert.equal(a[254].state,'bear');assert.equal(a[255].state,'correction');assert.equal(a[256].raw,'range');assert.equal(a[256].state,'correction');
const cut=days[254],prefix=Object.fromEntries(Object.entries(m).map(([k,v])=>[k,Object.fromEntries(Object.entries(v).filter(([d])=>d<=cut))]));assert.deepEqual(S.market(days.slice(0,255),prefix),a.slice(0,255));
const noHist=S.choose(a,{},0);assert.equal(noHist[253].group,'E');assert.equal(noHist[251].group,'M');
const synthetic=Array.from({length:20},()=>({state:'bear'})),fake={bear:{'A-5':Array.from({length:20},()=>({log:.001,entries:1,invested:.1}))}};
const selected=S.choose(synthetic,fake,1);assert.equal(selected[9].group,'E');assert.equal(selected[10].group,'A');assert.equal(selected[10].horizon,5);assert.deepEqual(S.choose(synthetic.slice(0,11),fake,1),selected.slice(0,11));
console.log('V5.9 10/20 thresholds, delayed recovery, market/selection prefix and cash fallback verified');
