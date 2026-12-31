'use strict';
// User-authorized forward-only D5 Top20 retention. Do not mutate pinned native source.
// Orders through 2026-12-31 retain native behavior; first subsequent open uses
// the previous verified close. Entry candidates, fees, and protection are unchanged.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const EFFECTIVE_AFTER='2026-12-31',ENTRY_LIMIT=10,RETENTION_LIMIT=20;
const enginePath=require.resolve('./engine/research/v44-regime-review/engine.cjs');
let src=fs.readFileSync(enginePath,'utf8');
function exact(before,after){assert.equal(src.split(before).length,2,'Native retention adapter signature changed: '+before);src=src.replace(before,after);}
exact('picks:picks.slice(0,10)','picks:picks.slice(0,10),watch20:picks.slice(0,20)');
exact("rotate&&!s.picks.some(x=>x.id===id)",'rotate&&!(date>'+JSON.stringify(EFFECTIVE_AFTER)+'?s.watch20:s.picks).some(x=>x.id===id)');
exact('orders:orders.slice(-20),quality,ledger,settlements','orders:orders.slice(-20),allOrders:orders,quality,ledger,settlements');
const engine=new Module(enginePath,module);engine.filename=enginePath;engine.paths=Module._nodeModulePaths(path.dirname(enginePath));engine._compile(src,enginePath);
const retentionLimitNext=date=>date>=EFFECTIVE_AFTER?RETENTION_LIMIT:ENTRY_LIMIT;
module.exports={scan:engine.exports.scan,simulate:engine.exports.simulate,EFFECTIVE_AFTER,ENTRY_LIMIT,RETENTION_LIMIT,retentionLimitNext};
