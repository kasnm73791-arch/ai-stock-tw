'use strict';const {test}=require('node:test'),assert=require('node:assert/strict');const {family,adaptiveStop}=require('./policy.cjs');
test('only range and bear activate 5% stop',()=>{assert.equal(adaptiveStop('mild'),null);assert.equal(adaptiveStop('strong'),null);for(const s of ['range','weak','extreme'])assert.equal(adaptiveStop(s),.05);assert.throws(()=>adaptiveStop('unknown'));});
