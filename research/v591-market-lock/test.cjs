'use strict';
const assert=require('node:assert/strict'),{lockMarket}=require('./lock.cjs');
const mk=a=>a.map((raw,i)=>({date:String(i),raw,state:raw}));
const seq=mk(['bull','bear','bull','bull','bear','correction','correction','correction','bull','bull','bull','bull','bull','bull','bear']);
const a=lockMarket(seq,3);
assert.deepEqual(a.map(x=>x.state),['bull','bear','bear','bear','bear','bear','bear','correction','correction','correction','range','range','range','bull','bear']);
assert.deepEqual(lockMarket(seq.slice(0,10),3),a.slice(0,10));
assert.throws(()=>lockMarket(seq,0));assert.equal(a[14].lockEvent,'降級');assert.equal(a[7].lockEvent,'升一級');console.log('V5.9.1 immediate downgrade, reset, no skipping, prefix tests passed');
