// Exercise the production generator's actual SHA guard, without loading strategy engines.
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
const repo=path.resolve(process.argv[2]||path.join(__dirname,'../..'));
const rel='data/v12/chips/2025-04.json',config=require(path.join(repo,'research-web/v62-config.json'));
const original=fs.readFileSync(path.join(repo,rel)),root=fs.mkdtempSync(path.join(os.tmpdir(),'v62-guard-'));
const dest=path.join(root,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});
const load=Module._load;
try{
  Module._load=function(id,parent,...args){
    if(parent?.filename===path.join(repo,'research-web/v62-dashboard.cjs')){
      if(id.startsWith('./engine/'))return {};
      if(id==='./v62-config.json')return {...config,chipBlobs:{[rel]:config.chipBlobs[rel]}};
      if(id==='./v62-index.json'||id==='./v62-choices.json')return {};
    }
    return load.call(this,id,parent,...args);
  };
  const {generate}=require(path.join(repo,'research-web/v62-dashboard.cjs'));
  const writes=[];
  const run=()=>{writes.length=0;generate({root,db:{dates:['2026-12-22'],hi:0},write:(p,o)=>writes.push([p,o])});return writes.at(-1)[1]};
  fs.writeFileSync(dest,original);
  const good=run();
  assert(!good.reason.includes('歷史籌碼指紋不符'));
  // Even a harmless byte change fails; a real added row must also fail.
  fs.writeFileSync(dest,Buffer.concat([original,Buffer.from('\n')]));
  const stale=run();
  assert.equal(stale.ok,false);assert.match(stale.reason,/歷史籌碼指紋不符/);
  assert(writes.every(([p])=>!p.endsWith('latest.json')));
  const patched=JSON.parse(original);const rows=patched['2025-04-07']['上櫃'];
  const missing=JSON.parse(fs.readFileSync(path.join(repo,'data/v12/quotes/2025-04.json')))['2025-04-07'].find(r=>r[2]==='上櫃'&&!Object.hasOwn(rows,r[0]))[0];
  rows[missing]=[1,0,0,1,1];fs.writeFileSync(dest,JSON.stringify(patched));
  assert.match(run().reason,/歷史籌碼指紋不符/);
  fs.writeFileSync(dest,original);assert(!run().reason.includes('歷史籌碼指紋不符'));
  assert.deepEqual(fs.readFileSync(path.join(repo,rel)),original);
  console.log('PASS actual V6.2 guard: valid original passes hash stage; changed bytes/added row withheld; restoring exact blob passes hash stage. No benchmark simulated.');
} finally {Module._load=load;fs.rmSync(root,{recursive:true,force:true});}
