'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),C=require('./corporate.cjs'),S=require('./sim.cjs');
const data=JSON.parse(fs.readFileSync(process.argv[2]||path.join(__dirname,'../../data/v37/actions.json')));
const book=C.prepare(data);
assert.equal(data.rows.length,5583);
const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,[a,b].join(' != '));
for(const [date,id,price,next,qty] of [
 ['2025-06-30','上市:4763',885,88.5,10],
 ['2025-03-31','上櫃:5314',1390,69.5,20],
 ['2025-07-21','上市:6919',1215,121.5,10],
 ['2026-09-07','上市:6949',1490,74.5,20],
]){
 const e=book.byKey.get(C.KEY(date,id));assert.equal(e.kind,'par');assert.equal(e.ratio,qty);
 let h={qty:100,mark:price,entry:price,high:price,stop:price*.9,line:price*.92};
 C.applyHolding(h,e);assert.equal(h.qty,100*qty);close(h.mark,next);close(h.qty*h.mark,100*price);close(h.stop,next*.9);close(h.line,next*.92);
}
const div=book.byKey.get('2025-07-15|上市:4763'),h={qty:1000,mark:82.9,entry:82.9,stop:80};
const result=C.applyHolding(h,div);assert.equal(h.qty,1000);close(result.cash,2500);close(h.qty*h.mark+result.cash,82900);
const row={date:'2025-03-03',id:'上市:1234',previous:50,reference:80,factor:1.6,type:null,source:'TWSE TWTAUU'};
const doc={complete:true,status:{x:{state:'ok'}},start:'2025-01-01',end:'2025-12-31',rows:[row]};
const ub=C.prepare(doc),ev=ub.byKey.get('2025-03-03|上市:1234');
assert.throws(()=>C.applyHolding({qty:100,mark:50},ev),/Unresolved/);
const p=C.applyHolding({qty:100,mark:50},ev,{mode:'proxy'});assert.equal(p.proxy,true);close(p.afterQty*p.afterMark,5000);
const detail=C.prepare(doc,{'2025-03-03|上市:1234':{ratio:.5,cash:10,payDate:'2025-04-01',observedAt:'2025-03-01',source:'synthetic verified terms fixture'}});let hh={qty:100,mark:50,entry:50};
const er=C.applyHolding(hh,detail.byKey.get('2025-03-03|上市:1234'));assert.equal(hh.qty,50);assert.equal(er.cash,1000);close(hh.qty*hh.mark+er.cash,5000);
const stock='上市:1234',dates=Array.from({length:130},(_,i)=>new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10));
const futureIndex=125,futureDate=dates[futureIndex];
const splitRow={date:futureDate,id:stock,previous:200,reference:20,factor:.1,type:null,source:'TWSE TWTB8U'};
const mk=rows=>C.prepare({...doc,rows});
const q=dates.map((d,i)=>{const base=100+i;const k=i>=futureIndex?.1:1;return new Map([[stock,[i,(base-1)*k,(base+1)*k,(base-1)*k,base*k,1e6/k]]])});
const none=C.scan({dates,quotes:q,actions:mk([])}),yes=C.scan({dates,quotes:q,actions:mk([splitRow])});
assert.deepEqual(yes.slice(0,futureIndex),none.slice(0,futureIndex));assert.equal(yes[futureIndex].total,1);assert.equal(none[futureIndex].total,0);
assert.ok(C.atr({dates,quotes:q,actions:mk([splitRow])},futureIndex,stock)<1);
assert.equal(q[futureIndex-1].get(stock)[4],224);
const simDates=['2025-03-01','2025-03-02','2025-03-03','2025-03-04'];
const simQuotes=[50,50,80,80].map((v,i)=>new Map([[stock,[i,v,v,v,v,1000000]]]));
const sig=[true,true,false,false].map(flag=>({breadth:.7,scale:1,picks:flag?[{id:stock,p:50,atr:1,vol:.02,weight:.03}]:[]}));
const z=S.simulate({dates:simDates,quotes:simQuotes,actions:detail},sig,1,3,1,{fee:0,tax:0,slip:0},'A');
assert.equal(z.trades,1);assert.equal(z.pnl,0);assert.equal(z.receivable,6000);assert.equal(z.unresolved.length,0);
// Real OHLC observations copied from the verified source days.
for(const [id,pre,ref,post] of [['上市:4763',885,88.5,90.5],['上櫃:5314',1390,69.5,75.8],['上市:6919',1215,121.5,133.5],['上市:6949',1490,74.5,67.1]]){
 const e=[...book.byKey.values()].find(e=>e.id===id&&e.kind==='par'&&e.previous===pre);assert.ok(e);
 close(pre*e.factor,ref);
 const h={qty:100,entry:pre,mark:pre};C.applyHolding(h,e);close(h.qty*post/(100*pre)-1,post/ref-1);
}
// Reject terms from after the effective date; paid subscription opt-out adds no shares.
assert.throws(()=>C.prepare(doc,{'2025-03-03|上市:1234':{ratio:1,cash:0,source:'fixture',observedAt:'2025-03-04'}}),/Bad terms/);
const paid=C.prepare({...doc,rows:[{...row,source:'TWSE TWT49U',type:'權',previous:50,reference:45,factor:.9}]},{'2025-03-03|上市:1234':{ratio:1,cash:0,kind:'paidRightsDeclined',declinePaidRights:true,source:'fixture',observedAt:'2025-03-01'}});
const ph={qty:100,mark:50};C.applyHolding(ph,paid.byKey.get('2025-03-03|上市:1234'));assert.equal(ph.qty,100);assert.equal(ph.mark,45);
const actualTerms=JSON.parse(fs.readFileSync(path.join(__dirname,'terms.json')));
const actual=C.prepare(data,actualTerms).byKey.get('2024-12-30|上市:1538');
const ah={qty:1000,mark:17.35};C.applyHolding(ah,actual);close(ah.qty,599.93686);assert.equal(ah.income,0);assert.ok(Math.abs(ah.qty*28.91-17350)<10);
console.log('PASS: 4 official par changes, dividend entitlement, reduction terms, strict rejection, point-in-time prefix invariance, ATR, raw prices and receivable ledger.');
