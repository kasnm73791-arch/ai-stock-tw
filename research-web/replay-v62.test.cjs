'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
const {restore}=require('./replay-v62.cjs');
const D='2026-12-23',N='2026-12-24',P='2026-12-22',V='data/v62',R='data/research-web';
function setup(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'v62-replay-')),input=path.join(root,'input');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(p,o,dir=root)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),JSON.stringify(o))};
  const get=p=>JSON.parse(fs.readFileSync(path.join(root,p)));
  const src=(p,o)=>put(p,o,input),run=()=>restore(input,root);
  const status={version:'6.2',ok:true,requested:D,date:D},historical={fullPnl:13941.47};
  put('research-web/v62-config.json',{historical});
  put(R+'/market-index-cache.json',{'2026-12':{[D]:37271.13,[N]:38040.02}});
  for(const area of [V,R]){
    for(const d of ['2026-12-21',P]){
      const p=area+'/journal/'+d+'.json';put(p,{date:d});src(p,{date:d});
    }
    put(area+'/latest.json',{date:P});put(area+'/status.json',{requested:D,ok:false});src(area+'/status.json',status);
  }
  const m=Object.fromEntries(Array.from({length:100},(_,i)=>[String(i),[1,1,1,1,1]]));
  src(V+'/journal/'+D+'.json',{date:D,index:37271.13,referenceEquity:1e6,forwardEquity:null,flow:{上市:m,上櫃:m}});
  src(R+'/journal/'+D+'.json',{date:D,rows:Array(1900).fill([]),actions:[]});
  src('data/v33/live.json',{date:D,complete:true});
  src(R+'/latest.json',{date:D,v53:{date:D}});src(R+'/v53-signals/'+D+'.json',{date:D});
  const snapshot={date:D,version:'6.2',complete:true,paperOnly:true,source:{indexDate:D,actionsThrough:D,benchmarkEnd:'2026-12-18',quotes:1900,eligible:600,flowCovered:580},historical,paper:{authorizedAfter:D,start:null,pnl:0,equity:1e6,trades:0,open:0,curve:[]},ranks:[],market:{close:37271.13},reference:{equity:1e6}};
  src(V+'/latest.json',snapshot);
  return {put,get,src,run,status,snapshot};
}
test('isolated verified import, idempotency and no rollback of the newer official index',t=>{
  const {run,get,status,snapshot}=setup(t);run();run();
  assert.deepEqual(get(V+'/replay/'+D+'.json'),{snapshot,status,quoteDate:D});
  assert.equal(get(V+'/latest.json').date,D);assert.equal(get(R+'/market-index-cache.json')['2026-12'][N],38040.02);
});
test('a newer close or a later failed attempt keeps its published state',t=>{
  const {run,get,put}=setup(t);
  put(V+'/latest.json',{date:N});put(V+'/status.json',{ok:true,date:N,requested:N});
  put(R+'/status.json',{ok:false,requested:N});run();
  assert.equal(get(V+'/latest.json').date,N);assert.equal(get(R+'/status.json').ok,false);
  assert.equal(get(V+'/replay/'+D+'.json').quoteDate,D);
});
test('mismatched data, stale dates and conflicts never promote unwarranted data',t=>{
  for(const tamper of [
    ({src})=>src(V+'/status.json',{ok:false}),
    ({src})=>src('data/v33/live.json',{date:N,complete:true}),
    ({src,snapshot})=>src(V+'/latest.json',{...snapshot,historical:{fullPnl:999}}),
    ({put})=>put(V+'/journal/'+D+'.json',{date:D,index:1}),
    ({put})=>put(R+'/journal/'+P+'.json',{date:P,changed:1}),
    ({src,snapshot})=>src(V+'/latest.json',{...snapshot,paper:{...snapshot.paper,trades:1}}),
  ]){
    const f=setup(t);tamper(f);assert.throws(f.run);assert.equal(f.get(V+'/latest.json').date,P);
    assert.throws(()=>f.get(V+'/replay/'+D+'.json'),{code:'ENOENT'});
  }
});
