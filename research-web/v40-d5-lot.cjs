'use strict';
// Separate cash-flow-adjusted 1,000-share shadow ledger. No execution or order routing.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const enginePath=require.resolve('./engine/research/v44-regime-review/engine.cjs');
const E=require(enginePath),LOT=1000;
// Add full execution telemetry to the frozen native engine, without changing its on-disk source or math.
const needle='orders:orders.slice(-20),quality,ledger,settlements';
const src=fs.readFileSync(enginePath,'utf8');
assert.equal(src.split(needle).length,2,'native execution telemetry signature changed');
const trace=new Module(enginePath,module);trace.filename=enginePath;trace.paths=Module._nodeModulePaths(path.dirname(enginePath));
trace._compile(src.replace(needle,'orders:orders.slice(-20),allOrders:orders,quality,ledger,settlements'),enginePath);
const simulate=trace.exports.simulate;
function replay({db,act,names,cfg,start,hi,orders,after,ranks=[]}){
 const {dates,quotes}=db,byDate=new Map(),pos=new Map(),claims=[],daily=[],closedTrades=[];
 const buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const named=id=>names.get(id)||id;
 const candidateCost=ranks.reduce((a,r)=>a+r.price*LOT,0);
 let cash=0,contributed=0,receivable=0,lastEq=0,cumulativePnl=0,lastRealized=0,realized=0,entries=0,closed=0;
 for(const o of orders){assert(o.date>after);if(!byDate.has(o.date))byDate.set(o.date,[]);byDate.get(o.date).push(o);}
 for(let i=start;i>=0&&i<=hi;i++){
  const date=dates[i],q=quotes[i],events=act.byDate.get(date)||new Map(),fills=[],warnings=[];
  let added=0;
  for(const [id,e] of events)if(pos.has(id)){
   const h=pos.get(id),z=E.applyAction(h,e);
   if(z.cashClaim){receivable+=z.cashClaim;claims.push({h,value:z.cashClaim,date:z.payDate,qty:z.beforeQty,finalCash:e.finalCash,paid:false});}
   if(!['verified','announcedTerms','declinedSubscription'].includes(z.quality)||z.cashClaim>0&&!z.payDate||z.fractionalDiscarded>1e-8)warnings.push(id+' 公司行動待核對');
  }
  for(const h of pos.values())h.locked=(h.locked||[]).filter(x=>!x.date||x.date>date);
  for(const c of claims)if(!c.paid&&c.date&&c.date<=date){
   const actual=c.finalCash==null?c.value:Math.floor(c.qty*c.finalCash),delta=actual-c.value;cash+=actual;receivable-=c.value;c.paid=true;c.h.entitlements+=delta;if(c.h.closed){realized+=delta;closedTrades[c.h.tradeIndex].pnl+=delta;}
  }
  const refs=byDate.get(date)||[],saleRefs=new Map(refs.filter(o=>o.reason!=='買進').map(o=>[o.id,o]));
  for(const [id,h] of pos){
   const ref=saleRefs.get(id);if(ref)h.pending=ref.reason;
   if(!h.pending)continue;
   const o=q.get(id)?.[1];if(!o||o/h.mark<=.905)continue;
   if(ref)assert.equal(o,ref.price,'native sell price mismatch');
   const qty=Math.max(0,h.qty-h.locked.reduce((a,z)=>a+z.qty,0));if(!qty)continue;
   const proceeds=qty*o*sell;cash+=proceeds;h.proceeds+=proceeds;h.qty-=qty;
   fills.push({id,name:named(id),side:'sell',reason:h.pending,qty,price:o,amount:proceeds});
   if(h.qty<1e-8){h.closed=true;h.tradeIndex=closedTrades.length;closed++;const pnl=h.proceeds+h.entitlements-h.cost;realized+=pnl;closedTrades.push({id,entryDate:h.date,exitDate:date,pnl});pos.delete(id);}
  }
  for(const ref of refs.filter(o=>o.reason==='買進')){
   const id=ref.id;if(pos.has(id)){warnings.push(id+' 舊部位尚未退出，未重複進場');continue;}
   assert.equal(q.get(id)?.[1],ref.price,'native buy price mismatch');
   const cost=LOT*ref.price*buy;
   if(cash<cost){const topup=cost-cash;cash+=topup;added+=topup;contributed+=topup;}
   cash-=cost;entries++;
   pos.set(id,{id,date,qty:LOT,entry:ref.price,mark:ref.price,high:ref.price,cost,entitlements:0,locked:[],proceeds:0,pending:null,closed:false});
   fills.push({id,name:named(id),side:'buy',reason:'買進',qty:LOT,price:ref.price,amount:cost});
  }
  let marketValue=0;for(const [id,h] of pos){const p=q.get(id)?.[4];if(Number.isFinite(p)&&p>0)h.mark=p;else warnings.push(id+' 缺當日收盤價，沿用最近有效價');marketValue+=h.qty*h.mark;}
  const equity=cash+marketValue*sell+receivable,pnl=equity-lastEq-added;
  cumulativePnl+=pnl;
  assert(Math.abs(equity-contributed-cumulativePnl)<1e-5&&cash>=-1e-5&&receivable>=-1e-5&&Number.isFinite(equity)&&entries===closed+pos.size,'lot account mismatch '+date);
  daily.push({date,pnl,equity,added,contributed,cumulativePnl,cash,marketValue,receivable,open:pos.size,realizedChange:realized-lastRealized,realized,buys:fills.filter(x=>x.side==='buy').length,sells:fills.filter(x=>x.side==='sell').length,orders:fills,warnings});
  lastEq=equity;lastRealized=realized;
 }
 const last=daily.at(-1),tail=daily.slice(-20);
 const positions=[...pos.values()].map(h=>({id:h.id,name:named(h.id),entryDate:h.date,qty:h.qty,entry:h.entry,mark:h.mark,cost:h.cost,marketValue:h.qty*h.mark,pnl:h.qty*h.mark*sell+h.proceeds+h.entitlements-h.cost,pending:h.pending}));
 return {mode:'D5_ONE_LOT',lotSize:LOT,authorizedAfter:after,start:daily[0]?.date??null,reference:'D5_NATIVE',paperOnly:true,capitalLimit:null,candidateCost,contributed,equity:last?.equity??0,pnl:cumulativePnl,realized,unrealized:cumulativePnl-realized,cash,marketValue:last?.marketValue??0,receivable,entries,closed,open:pos.size,daily,positions,closedTrades,orders:last?.orders??[],last20:{sessions:tail.length,pnl:tail.reduce((a,x)=>a+x.pnl,0),complete:tail.length===20}};
}
module.exports={simulate,replay,LOT};
