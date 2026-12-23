'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const pins=require('./pins.json'),S=require('./strategy.cjs'),{evaluate}=require('./evaluate.cjs');
const root=path.resolve(__dirname,'../..');
const text=p=>{const pin=pins.inputs[p];if(!pin)throw Error('unpinned '+p);const b=execFileSync('git',['show',pin.ref+':'+p],{cwd:root,maxBuffer:64*1024*1024});const h=execFileSync('git',['hash-object','--stdin'],{cwd:root,input:b,encoding:'utf8'}).trim();if(h!==pin.sha)throw Error('bad blob '+p);return b.toString('utf8');};
const J=p=>JSON.parse(text(p)),CJS=(p,req)=>{let m={exports:{}};new Function('module','exports','require',text(p))(m,m.exports,req);return m.exports;},fail=n=>{throw Error('require '+n)};
const C=CJS('research/v40-integrated-validation/policy.cjs',fail),E=CJS('research/v44-regime-review/engine.cjs',fail),I=CJS('research/v40-integrated-validation/integrated.cjs',fail),U=CJS('research/v59-adaptive/simulator.cjs',n=>n.includes('engine')?E:fail(n)),Macro=CJS('macro_v32.cjs',n=>n==='node:fs'?fs:fail(n));
const raw={},chips={},financial=[];for(const p of Object.keys(pins.inputs)){if(p.includes('/quotes/'))Object.assign(raw,J(p));else if(p.includes('/chips/'))Object.assign(chips,J(p));else if(p.includes('/revenue-')||p.includes('/archive/income-'))financial.push(J(p));}
const base=J('data/v40/backtest.json'),archive=J('data/v37/actions.json'),terms=I.mergeTerms(J('research/v40-actions/terms.json'),J('research/v40-integrated-validation/supplement.json'),archive),db=C.buildDb(raw,new Set(J('data/v12/progress.json').closed),base),indexCache=J('research/v59-adaptive/inputs/market-index.json'),macroRaw=J('data/v32/macro.json');
const out=evaluate({C,E,I,S,U,Macro,db,base,archive,terms,indexCache,chips,financial,macroRaw});
const {isolated,choices,robustness,...summary}=out;
const dest=process.argv[2]||path.join(__dirname,'reproduced');fs.mkdirSync(dest,{recursive:true});for(const [n,x] of Object.entries({summary,isolated,choices,robustness}))fs.writeFileSync(path.join(dest,n+'.json'),JSON.stringify(x,null,2)+'\n');
console.log(JSON.stringify({audit:out.audit,marketDays:out.marketDays,grades:out.grades},null,2));
