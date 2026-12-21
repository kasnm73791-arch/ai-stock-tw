'use strict';
// Only effective-date factors enter the signal engine. Prices/trade fills are raw TWD.
const KEY=(date,id)=>date+'|'+id;
const isStock=id=>/^(上市|上櫃):[1-9]\d{3}$/.test(id);
const isPar=r=>/TWTB8U|pvChgRslt/.test(r.source);
const isReduction=r=>/TWTAUU|revivt/.test(r.source);
function prepare(doc,terms={}){
 if(!doc.complete||!Array.isArray(doc.rows)||!Object.values(doc.status||{}).every(s=>s.state==='ok'))throw Error('Incomplete corporate action data');
 const byDate=new Map(),byKey=new Map(),counts={};
 for(const r of doc.rows){
  if(!isStock(r.id))continue;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||r.date<doc.start||r.date>doc.end||!(r.previous>0&&r.reference>0&&r.factor>0&&Math.abs(r.reference/r.previous-r.factor)<1e-10))throw Error('Bad action '+JSON.stringify(r));
  const key=KEY(r.date,r.id);if(byKey.has(key))throw Error('Duplicate event '+key);
  let kind,ratio,cash,quality,payDate=null;
  if(terms[key]){
   const t=terms[key];({ratio,cash,payDate=null}=t);kind=t.kind||'enriched';quality=t.quality||'verifiedTerms';
   if(!(ratio>0&&cash>=0&&Number.isFinite(ratio)&&Number.isFinite(cash)&&t.source&&t.observedAt&&t.observedAt<=r.date&&(!payDate||payDate>=r.date)))throw Error('Bad terms '+key);
   if(!t.declinePaidRights&&Math.abs(ratio*r.reference+cash-r.previous)>.08)throw Error('Terms/reference inconsistent '+key);
   if(t.declinePaidRights&&(!/paidRights/.test(kind)||ratio<1))throw Error('Invalid paid-rights policy '+key);
  }else if(isPar(r)){
   const implied=1/r.factor,integer=Math.round(implied);
   // Integer split inferred from official pure par-change reference; rounding tolerance <= 0.02 TWD.
   if(integer>=1&&Math.abs(r.previous/integer-r.reference)<=.02000001){ratio=integer;cash=0;kind='par';quality='parReference'}
   else {kind='parUnknown';quality='proxy';ratio=implied;cash=0}
  }else if(/^(息|除息)$/.test(r.type)&&r.previous>=r.reference){
   kind='cashDividend';ratio=1;cash=r.previous-r.reference;quality='cashReference';
  }else {
   // Reference-factor-only equivalent share units, NOT actual share entitlement.
   kind=isReduction(r)?'reductionUnknown':'rightsUnknown';quality='proxy';ratio=1/r.factor;cash=0;
  }
  const e={...r,key,kind,ratio,cash,quality,payDate,...(terms[key]?{terms:terms[key]}:{})};
  byKey.set(key,e);if(!byDate.has(r.date))byDate.set(r.date,new Map());
  byDate.get(r.date).set(r.id,e);counts[kind]=(counts[kind]||0)+1;
 }
 for(const k of Object.keys(terms))if(!byKey.has(k))throw Error('Unmatched terms '+k);
 return {byDate,byKey,counts,start:doc.start,end:doc.end};
}
function applyHolding(h,e,{mode='strict'}={}){
 if(!e)return {cash:0,proxy:false};
 if(e.quality==='proxy'&&mode==='strict')throw Error('Unresolved share/cash terms: '+e.key);
 const oldQty=h.qty,oldMark=h.mark;
 const accrual=oldQty*e.cash;
 h.qty*=e.ratio;
 for(const k of ['entry','mark','high','stop','line'])if(h[k]!=null)h[k]*=e.factor;
 h.income=(h.income||0)+accrual;
 return {cash:accrual,proxy:e.quality==='proxy',beforeQty:oldQty,afterQty:h.qty,beforeMark:oldMark,afterMark:h.mark};
}
// Signal history is rescaled ONLY when event effective date is reached. No array is mutated in raw quotes.
// Raw close*volume is kept for liquidity; absolute minimum price uses raw current close.
function scanner(actionBook){
 const histories=new Map();return (quotes,i,date)=>{
  const actions=actionBook.byDate.get(date)||new Map();
  for(const [id,e] of actions){
   const a=histories.get(id);if(a)for(const bar of a)for(let k=1;k<=4;k++)bar[k]*=e.factor;
  }
  let total=0,above=0;const picks=[];
  for(const [id,b] of quotes){
   let a=histories.get(id),p=b[4];
   // Preserve original 121 continuous sessions rule; suspensions reset warm-up.
   if(!a||a.at(-1)[0]!==i-1||Math.abs(p/a.at(-1)[4]-1)>.2){a=[];histories.set(id,a)}
   a.push([...b,b[4]*b[5]]);if(a.length>121)a.shift();if(a.length<121)continue;
   let mean=0,turn=0,mom=0,sum=0,sq=0;
   for(let j=61;j<=120;j++){
    const bar=a[j];mean+=bar[4]/60;mom+=Math.log(bar[4]/bar[1]);
    if(j>100){turn+=bar[6]/20;const r=bar[4]/a[j-1][4]-1;sum+=r;sq+=r*r}
   }
   total++;if(p>mean)above++;
   if(p<10||p<=mean||turn<3e7||p<=a[0][4]||mom<=0)continue;
   const vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
   picks.push({id,p,mom:Math.expm1(mom),turn,vol,weight:Math.min(.05,.0015/Math.max(vol,.001))});
  }
  const breadth=total?above/total:0,scale=breadth<.35?0:breadth<.5?.5:1;
  picks.sort((a,b)=>b.mom-a.mom||a.id.localeCompare(b.id));
  return {total,breadth,scale,picks:picks.slice(0,10)};
 };
}
function eventAt(db,i,id){return db.actions.byDate.get(db.dates[i])?.get(id)}
// TR from the prior close put in current day's reference units, then earlier TRs put in today's units.
function atr(db,i,id){
 if(i<14)return null;
 let factor=1,total=0;
 for(let j=i;j>=i-13;j--){
  const b=db.quotes[j].get(id),prev=db.quotes[j-1].get(id)?.[4],f=eventAt(db,j,id)?.factor||1;
  if(!b||!prev)return null;
  total+=factor*Math.max(b[2]-b[3],Math.abs(b[2]-prev*f),Math.abs(b[3]-prev*f));factor*=f;
 }
 return total/14;
}
function scan(db){const next=scanner(db.actions);return db.quotes.map((q,i)=>{const s=next(q,i,db.dates[i]);for(const x of s.picks)x.atr=atr(db,i,x.id);return s})}
module.exports={prepare,applyHolding,scanner,scan,atr,eventAt,KEY};
