'use strict';
const NAMES={extreme:'極端空頭',weak:'弱勢空頭',range:'震盪整理',mild:'溫和多頭',strong:'強勢多頭'};
function family(s){if(s==='mild'||s==='strong')return 'bull';if(s==='range')return 'range';if(s==='weak'||s==='extreme')return 'bear';throw Error('Unverified market state');}
function adaptiveStop(s){return family(s)==='bull'?null:.05;}
module.exports={NAMES,family,adaptiveStop};
