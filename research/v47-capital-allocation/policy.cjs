'use strict';
// Fixed prior to running any new historical scenario. Same V4.6 signal/exit/overlay policy.
module.exports=Object.freeze({
 limits:Object.freeze([.30,.50,.70,1]),
 referenceLimit:.30, maxNames:10, baseSlotCap:.03, capital:1e6,
 // Nominal portfolio budget applied to NEW buying, estimated from previous close marks (ex-date adjusted).
 // Scale V4.6's per-name volatility sizing, then cap additional gross exposure. No forced sales.
 grossCap:'prior-mark existing gross + open-price new gross <= limit * prior close equity, if new buys occur',
 ranking:'compare all fixed limits, no optimization; report performance and risk independently'
});
