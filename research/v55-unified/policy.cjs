'use strict';
// All decisions at close i; engine executes no earlier than open i+1.
// Market proxy: V5.2 equal-weight total-return index and archived daily quote turnover estimate.
// Never equate this with the official TAIEX or official exchange turnover.
const P=Object.freeze({lookback:252,minimum:20,structureDays:20,volumeRatio:1.2,weakScale:0.7,unknownScale:0.7,confirm:2,horizons:[5,15,60,120]});
const avg=a=>a.reduce((s,v)=>s+v,0)/a.length;
function structures(db,states){
 const amounts=db.quotes.map((q,i)=>{
  if(!states[i].ready)return null;
  let n=0,amt=0;
  for(const [id,b] of q){if(!/^(上市|上櫃):/.test(id)||!Number.isFinite(b[4]*b[5])||b[4]*b[5]<=0)continue;n++;amt+=b[4]*b[5];}
  return n>=800?amt/n:null;
 });
 return states.map((s,i)=>{
  const p=states.slice(Math.max(0,i-41),i+1),vol=amounts.slice(Math.max(0,i-20),i);
  const ratio=vol.length===20&&vol.every(x=>x>0)&&amounts[i]>0?amounts[i]/avg(vol):null;
  if(p.length!==42||p.some(x=>!x.ready||!Number.isFinite(x.proxy)))return {ready:false,ratio,structure:'unknown',breakout:false};
  const old=p.slice(0,20).map(x=>x.proxy),recent=p.slice(20,40).map(x=>x.proxy),last=p.slice(40).map(x=>x.proxy);
  const higher=Math.max(...recent)>Math.max(...old)&&Math.min(...recent)>Math.min(...old);
  const lower=Math.max(...recent)<Math.max(...old)&&Math.min(...recent)<Math.min(...old);
  const breakout=last.every(x=>x>Math.max(...recent)),breakdown=last.every(x=>x<Math.min(...recent));
  return {ready:true,ratio,structure:breakout||higher?'up':breakdown||lower?'down':'sideways',breakout,breakdown};
 });
}
function fixed(state){
 if(state===4||state===3)return {group:'A',horizon:60};
 if(state===2)return {group:'D',horizon:15};
 if(state===1)return {group:'B',horizon:15};
 return {group:'B',horizon:15};
}
function allowed(state){return state>=3?['A']:state===2?['A','D','E']:['B','C','D','E'];}
// Reference strategies' separate paper accounts are used as scores only, never spliced into the selected account.
// Return on date j can be observed at close j; assign it to regime seen at previous close.
function choose(i,states,references){
 const state=states[i].state,def=fixed(state);
 if(!states[i].ready||state===0)return {...def,samples:0,score:null};
 const options=[];
 for(const g of allowed(state))for(const horizon of P.horizons){
  const returns=references[g+'-'+horizon];if(!returns)continue;
  const a=[];
  for(let j=Math.max(1,i-P.lookback+1);j<=i;j++)
   if(states[j-1]?.ready&&states[j-1].state===state&&Number.isFinite(returns[j]))a.push(returns[j]);
  if(a.length>=P.minimum)options.push({group:g,horizon,samples:a.length,score:avg(a)});
 }
 return options.sort((a,b)=>b.score-a.score||b.horizon-a.horizon||a.group.localeCompare(b.group))[0]??{...def,samples:0,score:null};
}
function policies(states,structures,references,kind){
 let current=null,pending=null,count=0,priorState=null;
 return states.map((s,i)=>{
  let next=kind==='D'||kind==='E'?choose(i,states,references):{...fixed(s.state),samples:0,score:null};
  const k=next.group+'-'+next.horizon;
  if(!current||s.state!==priorState||!s.ready){current=next;pending=null;count=0;}
  else if(k===current.group+'-'+current.horizon){current=next;pending=null;count=0;}
  else {count=k===pending?count+1:1;pending=k;if(count>=P.confirm){current=next;pending=null;count=0;}}
  priorState=s.state;
  const z=structures[i],overlay=kind==='C'||kind==='D'||kind==='E';
  // Soft reduction, not an extra stock eligibility gate. Extreme regime continues to allow no new entries.
  let scale=1;
  if(overlay&&(!z.ready||z.ratio===null||z.structure==='down'||(z.breakout&&z.ratio<P.volumeRatio)))scale=P.weakScale;
  const addAllowed=kind!=='E'||(z.ready&&z.structure==='up'&&z.ratio>=P.volumeRatio);
  return {...current,scale,addAllowed,market:s.state,structure:z.structure,volumeRatio:z.ratio,breakout:z.breakout};
 });
}
module.exports={P,structures,fixed,allowed,choose,policies};
