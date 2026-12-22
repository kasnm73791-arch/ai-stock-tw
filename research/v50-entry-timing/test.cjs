'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),{feature,policies}=require('./policy.cjs');
const q=Array.from({length:65},(_,i)=>new Map([['x',[i,100,103,98,100,1000]]]));
test('future bars cannot change signal; insufficient history stays unknown',()=>{assert.equal(feature(q,50,'x'),null);assert.deepEqual(feature(q,60,'x'),feature(q.slice(0,61),60,'x'));});
test('heat limits block only entry and original accepts unknown',()=>{assert.equal(policies.original(null),true);assert.equal(policies.heat60({bias:.61}),false);assert.equal(policies.heat60({bias:.5}),true);assert.equal(policies.heat30({bias:.31}),false);assert.equal(!!policies.pullback(null),false);});
test('flat price has no pullback or reclaim',()=>{const f=feature(q,60,'x');assert.equal(f.pulled,false);assert.equal(f.reclaim,false);assert.equal(f.contracted,false);assert.equal(policies.both(f),false);});
