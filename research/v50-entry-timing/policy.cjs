'use strict';
const avg=a=>a.reduce((z,x)=>z+x,0)/a.length;
function feature(quotes,i,id){
 if(i<60)return null;const a=quotes.slice(i-59,i+1).map(q=>q.get(id));if(a.some(x=>!x))return null;
 const c=a.map(b=>b[4]),v=a.map(b=>b[5]),p=c.at(-1),ma60=avg(c),ma5=avg(c.slice(-5)),prev5=avg(c.slice(-6,-1));
 const pulled=c.slice(-10,-1).some((x,k)=>x<=Math.max(...c.slice(40,50+k))*.95); 
 // Cooling means the prior five sessions' volume is below the preceding fifteen-session average.
 const contracted=avg(v.slice(-6,-1))<avg(v.slice(-21,-6));
 const reclaim=c.at(-2)<=prev5&&p>ma5&&p>c.at(-2);
 return {bias:p/ma60-1,pulled,contracted,reclaim};
}
const policies={original:f=>true,heat60:f=>f&&f.bias<=.60,heat30:f=>f&&f.bias<=.30,pullback:f=>f&&f.pulled&&f.contracted&&f.reclaim,both:f=>f&&f.bias<=.60&&f.pulled&&f.contracted&&f.reclaim};

module.exports={feature,policies};
