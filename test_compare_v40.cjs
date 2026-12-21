'use strict';
const assert=require('node:assert/strict'),V=require('./compare_v40.cjs');
const cfg={slip:0,fee:0,tax:0};
function run(g,prices,h=15){
 const dates=prices.map((_,i)=>String(i));
 const quotes=prices.map(([o,c])=>new Map([['a',[0,o,Math.max(o,c),Math.min(o,c),c,100]]]));
 const signals=prices.map(([,p])=>({scale:1,breadth:.7,picks:[{id:'a',p,vol:.02,weight:.05,atr:2}]}));
 return V.simulate({quotes,dates},signals,1,dates.length-1,h,cfg,g);
}
const down=[[100,100],[100,95],[94,93]];
assert.equal(run('A',down).trades,0);
assert.equal(run('B',down).pnl,-1800);
assert.equal(run('B',down,1).entries,1);
assert.equal(run('B',down.slice(0,2)).open,1);
assert.equal(run('D',down).trades,0);
assert.equal(run('E',down).pnl,-4800);
const up=[[100,100],[100,115],[112,105],[104,104]];
assert.equal(run('C',up).pnl,1200);
assert.equal(run('C',up).reasons['移動停利'],1);
assert.equal(run('E',up).pnl,3200);
assert.equal(run('B',up).open,1);
const locked=run('B',[[100,100],[100,94],[84,84],[83,83]]);
assert.equal(locked.blocked,1);assert.equal(locked.trades,1);
assert.equal(run('D',[[100,100],[100,100]]).meanInvested,.08);
assert.equal(run('A',[[100,100],[110,110]]).entries,0);
assert.deepEqual([.1,.25,.4,.55,.7].map(V.cap),[.1,.2,.4,.6,.8]);
console.log('V4.0 control, ATR, trail, sizing, next open, blocked sell and combined tests passed');
