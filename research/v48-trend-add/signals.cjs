'use strict';
const K=require('./policy.cjs');
// Use mappable closing breadth through i-1 only; risk is account-specific as of previous close.
function regime(signals,i,current,risk,guard){
 const b=signals[i-1]?.breadth;
 if(!Number.isFinite(b)||risk!==1||guard||b<K.exitBreadth)return {limit:K.low,reason:!Number.isFinite(b)?'breadth unavailable':risk!==1||guard?'risk priority':'weak breadth',breadth:b??null,strong:false};
 const strong=i>=K.confirmSessions&&signals.slice(i-K.confirmSessions,i).every(s=>Number.isFinite(s?.breadth)&&s.breadth>=K.enterBreadth);
 return {limit:strong?K.high:current,reason:strong?'three strong closes':current===K.high?'hysteresis hold':'await confirmation',breadth:b,strong};
}
// Split/ex-right adjustment is applied only for actions dated through last completed close.
// Compare its close to the maximum of the preceding 20 consecutive session closes.
function breakout(db,act,i,id){
 const last=i-1,first=last-K.breakoutLookback;if(first<0)return null;
 const lastBar=db.quotes[last].get(id);if(!lastBar||!(lastBar[4]>0))return null;
 const fac=j=>act.byDate.get(db.dates[j])?.get(id)?.factor??1;
 let cumulative=fac(last),high=-Infinity;
 for(let j=last-1;j>=first;j--){const b=db.quotes[j].get(id);if(!b||!(b[4]>0)||!Number.isFinite(cumulative)||cumulative<=0)return null;high=Math.max(high,b[4]*cumulative);cumulative*=fac(j);}
 return {sourceThrough:db.dates[last],close:lastBar[4],previousHigh:high,breakout:lastBar[4]>high};
}
module.exports={regime,breakout};
