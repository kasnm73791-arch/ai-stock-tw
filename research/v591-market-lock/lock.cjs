'use strict';
// Confirm on completed closes only. Deterioration immediate; recovery can advance
// only one tier after N consecutive closes at or above the next tier.
const TIERS=['bear','correction','range','bull'];
function lockMarket(rawMarket,n){
 if(!Number.isInteger(n)||n<1)throw Error('bad confirmation');
 let state='unknown',streak=0;return rawMarket.map(m=>{
  const raw=m.raw,prior=state;let event=null;
  if(raw==='unknown'){state='unknown';streak=0;}
  else if(state==='unknown'){state=raw;streak=0;event='initialize';}
  else{
   const old=TIERS.indexOf(state),now=TIERS.indexOf(raw);if(old<0||now<0)throw Error('bad state');
   if(now<old){state=raw;streak=0;event='降級';}
   else if(now===old){streak=0;}
   else{streak++;if(streak>=n){state=TIERS[old+1];streak=0;event='升一級';}}
  }
  return {...m,state,priorLockState:prior,upgradeStreak:streak,nextTier:TIERS[TIERS.indexOf(state)+1]??null,lockEvent:event,confirmDays:n};
 });
}
module.exports={TIERS,lockMarket};
