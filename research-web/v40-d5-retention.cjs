'use strict';
// User-authorized forward-only D5 Top20 + volume/price-distribution protection.
// All fills through 2026-12-31 remain original. The verified cutover close can
// schedule a sell at the next eligible open. The pinned native engine is unchanged.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const EFFECTIVE_AFTER='2026-12-31',ENTRY_LIMIT=10,RETENTION_LIMIT=20;
const DISTRIBUTION_FROM='2026-12-31',RULE_REVISION='D5_PV_20261231';
const DISTRIBUTION=Object.freeze({profit:.10,nearPeak:.90,volumeRatio:1.5,maxCloseReturn:.005,actionQuietDays:20});
const enginePath=require.resolve('./engine/research/v44-regime-review/engine.cjs');
let src=fs.readFileSync(enginePath,'utf8');
function exact(before,after){assert.equal(src.split(before).length,2,'Native retention adapter signature changed: '+before);src=src.replace(before,after);}
// Same feature calculation and sell predicate as the independently tested D group.
// The feature map is ancillary; the native selection/ranking math is untouched.
exact('const history=new Map();','const history=new Map(),lastAction=new Map();');
exact('if(history.has(id))history.set(id,history.get(id).map(b=>rebase(b,e.factor)));','lastAction.set(id,i);if(history.has(id))history.set(id,history.get(id).map(b=>rebase(b,e.factor)));');
exact('let total=0,above=0;const picks=[];','let total=0,above=0;const picks=[],features=new Map();');
exact('let mean=0,turn=0,mom=0,sum=0,sq=0;',`if(db.dates[i]>=${JSON.stringify(DISTRIBUTION_FROM)}){let priorVol=0;for(let j=100;j<120;j++)priorVol+=a[j][5]/20;
   const ret=p/a[119][4]-1,vr=i-(lastAction.get(id)??-1e6)>${DISTRIBUTION.actionQuietDays}?b[5]/priorVol:null;
   features.set(id,{ret,vr});}
   let mean=0,turn=0,mom=0,sum=0,sq=0;`);
exact('picks:picks.slice(0,10)','picks:picks.slice(0,10),watch20:picks.slice(0,20),features');
exact("rotate&&!s.picks.some(x=>x.id===id)",'rotate&&!(date>'+JSON.stringify(EFFECTIVE_AFTER)+'?s.watch20:s.picks).some(x=>x.id===id)');
exact('const pos=new Map(),trades=[]','const distributionSignals=[],pos=new Map(),trades=[]');
exact('events=act.byDate.get(date)||new Map(),sold=new Set();','events=act.byDate.get(date)||new Map(),sold=new Set(),distSold=new Set();');
exact('pos.delete(id);sold.add(id);reasons[h.pending]',"pos.delete(id);sold.add(id);if(h.pending==='量價背離')distSold.add(id);reasons[h.pending]");
exact("if(pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;","if(pos.size>=10||pos.has(x.id)||distSold.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;");
exact("else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';",`else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';
     else if(group==='D'&&date>=${JSON.stringify(DISTRIBUTION_FROM)}){const ftr=signals[i].features?.get(id);if(ftr&&ftr.vr!==null&&Number.isFinite(ftr.vr)&&ftr.vr>=${DISTRIBUTION.volumeRatio}&&ftr.ret<=${DISTRIBUTION.maxCloseReturn}&&h.mark>=h.entry*(1+${DISTRIBUTION.profit})&&h.mark>=h.high*${DISTRIBUTION.nearPeak}){h.pending='量價背離';distributionSignals.push({date,id,volumeRatio:ftr.vr,closeReturn:ftr.ret,profit:h.mark/h.entry-1,mark:h.mark,entry:h.entry,high:h.high});}}`);
exact('orders:orders.slice(-20),quality,ledger,settlements','orders:orders.slice(-20),allOrders:orders,distributionSignals,quality,ledger,settlements');
const engine=new Module(enginePath,module);engine.filename=enginePath;engine.paths=Module._nodeModulePaths(path.dirname(enginePath));engine._compile(src,enginePath);
const retentionLimitNext=date=>date>=EFFECTIVE_AFTER?RETENTION_LIMIT:ENTRY_LIMIT;
module.exports={scan:engine.exports.scan,simulate:engine.exports.simulate,EFFECTIVE_AFTER,ENTRY_LIMIT,RETENTION_LIMIT,retentionLimitNext,DISTRIBUTION_FROM,RULE_REVISION,DISTRIBUTION};
