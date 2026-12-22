'use strict';
// Fixed before first historical run. No parameter grid or post-hoc optimization.
module.exports=Object.freeze({
 modes:Object.freeze(['DYN','DYN_ADD','DYN_ADD_NEUTRAL']),low:.30,high:.50,referenceLimit:.30,baseSlotCap:.03,maxNames:10,
 enterBreadth:.65,exitBreadth:.50,confirmSessions:3,
 breakoutLookback:20,minGain:.05,addQtyFraction:.25,oneAddPerLot:true,disableAfterRiskTrim:true,maxOpenChase:.03,
 exploratoryNeutral:'Follow-up after strict zero fills: allow adds when breadth >= existing exitBreadth; retain dynamic cap and every other gate. Not preregistered in first run.',
 notes:'No forced sell on cap change; no fresh ticker/leg from add, no leverage. Prior close only; actual opening fill guard.'
});
