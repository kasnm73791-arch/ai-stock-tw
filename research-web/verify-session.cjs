'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const day=Object.keys(read('data/v03/history.json').days).sort().at(-1);
if(process.env.EXPECTED_SESSION) assert.equal(day,process.env.EXPECTED_SESSION);
for(const prefix of ['data/v62','data/research-web']){
  const status=read(prefix+'/status.json'), latest=read(prefix+'/latest.json');
  assert.equal(status.ok,true,status.reason || 'Dashboard validation failed');
  assert.equal(status.requested,day); assert.equal(status.date,day);
  assert.equal(latest.date,day);
  assert.equal(read(prefix+'/journal/'+day+'.json').date,day);
}
const x=read('data/v62/latest.json');
assert.equal(x.paperOnly,true); assert.equal(x.complete,true); assert.equal(x.version,'6.2');
assert.equal(x.source.indexDate,day); assert.equal(x.source.actionsThrough,day);
assert.deepEqual(x.historical,require('./v62-config.json').historical);
console.log('V6.2 accepted',day,'quotes',x.source.quotes,'flow',x.source.flowCovered,'candidates',x.ranks.length);
