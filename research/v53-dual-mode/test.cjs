'use strict';
const assert=require('node:assert/strict'),S=require('./signals.cjs');
const a=Array.from({length:50},(_,i)=>[i,100-i,102-i,98-i,100-i,1,100]);
assert.equal(S.rsi(a,49),0);assert.equal(S.rsi(a.slice().reverse(),49),100);
const docs=[{kind:'revenue',market:'上市',period:'2025-01-31',available:'2025-02-20',rows:{'上市:1234':.1}},{kind:'income',market:'上市',period:'2024-12-31',available:'2025-04-30',rows:{'上市:1234':1}}];
const f=S.fundamentalBook(docs);assert.equal(f('2025-04-30','上市:1234').known,false);assert.equal(f('2025-05-01','上市:1234').known,false); // old revenue fails age
docs[0].period='2025-03-31';docs[0].available='2025-04-20';assert.equal(f('2025-05-01','上市:1234').pass,true);
const v=S.vixBook({series:{VIXCLS:Object.fromEntries(Array.from({length:8},(_,i)=>['2025-01-0'+(i+1),30+i]))}});
assert.equal(v('2025-01-08').date,'2025-01-06');assert.equal(v('2025-01-08').stress,true);
const rows=Array.from({length:15},(_,i)=>({id:'上市:'+i,B:i===14,C:i===13,base:1-i/20,cScore:1-i/20}));
const orig={picks:rows.slice(0,10)},state={ready:true,state:1};
for(const g of ['B','C','D','E']){const picks=S.select(g,orig,rows,state,'2025-05-01',()=>({known:true,pass:false}),()=>({known:true})).picks;assert.equal(picks.length,10);assert.equal(picks.filter(x=>x.entryAllowed).length,{B:1,C:1,D:2,E:0}[g]);}
assert.equal(S.select('D',orig,rows,{ready:true,state:0},'2025-01-01',f,v).picks.filter(x=>x.entryAllowed).length,0);
console.log('RSI, source-lag checks, mode selection, watch-only fillers, data gates passed');
