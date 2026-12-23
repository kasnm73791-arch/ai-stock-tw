'use strict';
// For future minute data integration. Exact session VWAP only when the source reports
// cumulative traded value and matched share counts for the same market/session.
// Input completed 1-minute bars, from session open. Never accept HLC3 as turnover.
function entryPlan(bars,{minimumBars=5,premium=.02}={}){
 if(!Array.isArray(bars)||!Number.isInteger(minimumBars)||minimumBars<1||!Number.isFinite(premium)||premium<0)throw Error('bad configuration');
 let shares=0,value=0;for(let i=0;i<bars.length;i++){
  const b=bars[i];
  if(!b||b.minute!==i||i>=270||b.complete!==true||!Number.isSafeInteger(b.shares)||b.shares<0||!Number.isFinite(b.turnover)||b.turnover<0||!Number.isFinite(b.close)||b.close<=0||(b.shares===0)!==(b.turnover===0))throw Error('missing or inconsistent completed minute data');
  shares+=b.shares;value+=b.turnover;
 }
 if(bars.length<minimumBars||shares===0||bars.length>=270)return null;
 const vwap=value/shares,limit=vwap*(1+premium),last=bars.at(-1);
 return {vwap,limit,signalMinute:last.minute,nextMinute:last.minute+1,eligible:last.close<=limit,shares,value};
}
module.exports={entryPlan};
