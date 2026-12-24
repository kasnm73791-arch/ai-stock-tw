'use strict';
// Import only the independently recomputed 2026-12-23 session. Never copy the
// input checkout's current index feed, raw stores, pinned history or strategies.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const DAY = '2026-12-23', PREV = '2026-12-22', V = 'data/v62', R = 'data/research-web';
const read = (dir,p) => JSON.parse(fs.readFileSync(path.join(dir,p),'utf8'));
function restore(input, production=process.cwd()) {
  assert(input && path.isAbsolute(input), 'Pass the absolute path of a recomputed isolated checkout.');
  assert.notEqual(fs.realpathSync(input),fs.realpathSync(production),'Separate replay checkout required');
  const src = p => read(input,p), current = p => read(production,p);
  const snapshot = src(V+'/latest.json'), status = src(V+'/status.json');
  const legacy = src(R+'/latest.json'), legacyStatus = src(R+'/status.json');
  for(const item of [status, legacyStatus]){
    assert.equal(item.ok,true,'Generator reported failure');
    assert.equal(item.requested,DAY); assert.equal(item.date, DAY);
  }
  assert.equal(status.version,'6.2'); assert.equal(snapshot.version,'6.2');
  assert.equal(snapshot.complete,true); assert.equal(snapshot.paperOnly,true);
  assert.equal(snapshot.date,DAY); assert.equal(legacy.date,DAY);
  assert.equal(snapshot.source.indexDate,DAY); assert.equal(snapshot.source.actionsThrough,DAY);
  assert.equal(snapshot.source.benchmarkEnd,'2026-12-18');
  assert.deepEqual(snapshot.historical,current('research-web/v62-config.json').historical,'Historical metrics changed');
  assert.equal(snapshot.paper.authorizedAfter,DAY); assert.equal(snapshot.paper.start,null);
  assert.equal(snapshot.paper.pnl,0); assert.equal(snapshot.paper.equity,1000000);
  assert.equal(snapshot.paper.trades,0); assert.equal(snapshot.paper.open,0);
  assert.deepEqual(snapshot.paper.curve,[],'Backfill cannot invent trades');
  assert(Array.isArray(snapshot.ranks) && snapshot.ranks.length<=10);
  const quotes = src('data/v33/live.json');
  assert.equal(quotes.complete,true); assert.equal(quotes.date,DAY);
  const record = src(V+'/journal/'+DAY+'.json'), archive = src(R+'/journal/'+DAY+'.json');
  assert.equal(record.date,DAY); assert.equal(record.forwardEquity,null);
  assert.equal(record.index,37271.13); assert.equal(record.index,snapshot.market.close);
  assert.equal(record.referenceEquity,snapshot.reference.equity);
  assert(Number.isFinite(record.referenceEquity) && record.referenceEquity>0);
  assert.equal(archive.date,DAY); assert(Array.isArray(archive.actions));
  assert(snapshot.source.quotes>=800 && archive.rows.length>=snapshot.source.quotes);
  assert(snapshot.source.eligible>0 && snapshot.source.flowCovered>=0.6*snapshot.source.eligible);
  for(const market of ['上市','上櫃'])assert(Object.keys(record.flow[market]).length>=100);
  const index = current(R+'/market-index-cache.json');
  assert.equal(index[DAY.slice(0,7)][DAY],record.index,'Official index changed after publication');
  const plan = new Map();
  function immutable(p,obj){
    if(fs.existsSync(path.join(production,p)))assert.deepEqual(current(p),obj,'Conflicting archive '+p);
    else plan.set(p,obj);
  }
  for(const area of [V,R]){
    for(const d of ['2026-12-21',PREV]){
      const p = area+'/journal/'+d+'.json';
      assert.deepEqual(current(p),src(p),'Pre-existing archived decision or quote differs '+p);
    }
    const p = area+'/journal/'+DAY+'.json';
    immutable(p,src(p));
  }
  if(legacy.v53){
    assert.equal(legacy.v53.date,DAY);
    const p=R+'/v53-signals/'+DAY+'.json', day=src(p);
    assert.equal(day.date,DAY); immutable(p,day);
  }
  immutable(V+'/replay/'+DAY+'.json',{snapshot,status,quoteDate:quotes.date});
  for (const [area,result,ok] of [[R,legacy,legacyStatus],[V,snapshot,status]]){
    const prev = current(area+'/latest.json'), state = current(area+'/status.json');
    assert(/^\d{4}-\d{2}-\d{2}$/.test(prev.date) && prev.date>=PREV,'Unexpected production baseline');
    if (prev.date>DAY || state.requested>DAY || state.date>DAY) continue;
    if(prev.date===DAY) assert.deepEqual(prev,result,'Conflicting same-day snapshot '+area);
    else plan.set(area+'/latest.json',result);
    plan.set(area+'/status.json',ok);
  }
  // Validate all comparisons before the first write. The workflow publishes
  // these files together in a single fast-forward-only git commit.
  for(const [p,obj] of plan){
    const file=path.join(production,p), tmp=file+'.replay-'+process.pid;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(tmp,JSON.stringify(obj)+'\n',{flag:'wx'}); fs.renameSync(tmp,file);
  }
  console.log('Verified V6.2 replay',DAY,'quotes',snapshot.source.quotes,'candidates',snapshot.ranks.length,'files',Array.from(plan.keys()));
}
if(require.main===module) restore(process.argv[2]);
module.exports={restore};
