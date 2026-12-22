'use strict';
// V4.4 research derivative of the verified V4.0 corporate action engine. No production writes or order routing.
const groups=['A','B','C','D','E'], periods={short:5,swing:15,long60:60,long120:120};
const finite=Number.isFinite, key=(d,id)=>d+'|'+id, positive=n=>finite(n)&&n>0;
const verified={
 '2025-03-31|上櫃:5314':{ratio:20,cash:0,source:'https://www.tpex.org.tw/storage/about_otc_news/2025/03/1741775488_8244_news.pdf'},
 '2025-06-30|上市:4763':{ratio:10,cash:0,source:'https://wwwc.twse.com.tw/zh/announcement/announcement/detail.html?2D588C48527B11F0AC832D9568472C08='},
 '2025-07-21|上市:6919':{ratio:10,cash:0,source:'https://wwwc.twse.com.tw/zh/announcement/announcement/detail.html?C0BD2493555611F0AC832D9568472C08='},
 '2026-09-07|上市:6949':{ratio:20,cash:0,source:'https://wwwc.twse.com.tw/zh/announcement/announcement/detail.html?A14AFFB3A5B611F19A80005056BE3760='},
 '2025-06-23|上市:2371':{ratio:.95,cash:.5,source:'https://wwwc.twse.com.tw/zh/announcement/announcement/detail.html?DDD978163A0D11F0AC832D9568472C08='}
};
function actions(archive,details={},sessions=null){
 if(!archive?.complete||!Array.isArray(archive.rows))throw Error('Incomplete action archive');
 const byDate=new Map(),counts={},all=new Map(),shifted=[];
 for(const a of archive.rows){
  if(!/^(上市|上櫃):[1-9]\d{3}$/.test(a.id))continue;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(a.date)||!positive(a.previous)||!positive(a.reference)||!positive(a.factor)||Math.abs(a.factor-a.reference/a.previous)>1e-10)throw Error('Invalid action '+JSON.stringify(a));
  const k=key(a.date,a.id);if(all.has(k))throw Error('Duplicate action '+k);
  const t=details[k]||verified[k],par=/TWTB8U|pvChgRslt/.test(a.source),reduction=/TWTAUU|revivt/.test(a.source),cashOnly=['息','除息'].includes(a.type);
  let kind,ratio,cash,quality,payDate=null,shareDate=null,source=a.source;
  if(t?.declineSubscription){
   if(!t.source)throw Error('Missing subscription source '+k);
   kind='subscription';ratio=1;cash=0;quality='declinedSubscription';source=t.source;
  }else if(t){
   if(!positive(t.ratio)||!finite(t.cash)||t.cash<0||!t.source||(!t.referenceMismatch&&Math.abs(t.ratio*a.reference+t.cash+(t.subscriptionMarketRatio||0)*(a.reference-(t.subscriptionPrice||0))-a.previous)>Math.max(.05,.001*a.previous)))throw Error('Inconsistent detailed terms '+k);
   if(t.payDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(t.payDate)||t.payDate<a.date))throw Error('Invalid payDate '+k);
   kind=reduction?'reduction':par?'par':cashOnly?'cash':'rights';ratio=t.ratio;cash=t.cash;quality=t.referenceMismatch?'referenceMismatch':t.estimatedCash?'estimatedTerms':kind==='rights'?'announcedTerms':'verified';payDate=t.payDate||null;shareDate=t.shareDate||null;source=t.source;
   if(shareDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(shareDate)||shareDate<a.date))throw Error('Invalid shareDate '+k);
  }else if(cashOnly&&!reduction&&!par){
   kind='cash';ratio=1;cash=a.previous-a.reference;quality='referenceCash';if(cash<0)throw Error('Negative cash '+k);
  }else if(par){
   kind='par';const r=Math.round(1/a.factor);
   // Reference prices may be rounded; do not represent inferred ratio as official terms.
   if(r>=1&&Math.abs(a.previous/r-a.reference)<=.011){ratio=r;cash=0;quality='inferredPar';}
   else {ratio=1/a.factor;cash=0;quality='synthetic';}
  }else{
   kind=reduction?'reduction':'rights';ratio=1/a.factor;cash=0;quality='synthetic';
  }
  if(t?.finalCash!=null&&(!finite(t.finalCash)||t.finalCash<0||!t.finalCashKnown||!payDate||t.finalCashKnown>payDate||!t.finalCashSource))throw Error('Unverified final cash '+k);
  const session=sessions?sessions.find(d=>d>=a.date):a.date;
  if(sessions&&(!session||a.date<sessions[0]))continue;
  const ev={...a,date:session,announcedDate:a.date,kind,ratio,cash,quality,payDate,shareDate,finalCash:t?.finalCash??null,finalCashKnown:t?.finalCashKnown??null,termsSource:source};all.set(k,ev);
  if(session!==a.date)shifted.push({id:a.id,from:a.date,to:session});
  if(!byDate.has(session))byDate.set(session,new Map());
  if(byDate.get(session).has(a.id))throw Error('Ambiguous shifted event '+session+' '+a.id);
  byDate.get(session).set(a.id,ev);
  counts[quality]=(counts[quality]||0)+1;
 }
 return {byDate,all,counts,shifted,start:archive.start,end:archive.end};
}
function rebase(bar,f){return [bar[0],bar[1]*f,bar[2]*f,bar[3]*f,bar[4]*f,bar[5],bar[6]]}
const cap=b=>b<.2?.1:b<.35?.2:b<.5?.4:b<.65?.6:.8;
const weight=(x,s,d)=>d?Math.min(cap(s.breadth)/10,.003/Math.max(.001,x.vol)):Math.min(.03,x.weight)*(s.scale===0?.5:1);
const stop=(p,v)=>p-Math.max(.03*p,Math.min(.12*p,2*v));
function scan(db,act){
 const history=new Map();
 return db.quotes.map((q,i)=>{
  for(const [id,e] of act.byDate.get(db.dates[i])||[]){
   if(history.has(id))history.set(id,history.get(id).map(b=>rebase(b,e.factor)));
  }
  let total=0,above=0;const picks=[];
  for(const [id,b] of q){
   let a=history.get(id),p=b[4];
   if(!a||a.at(-1)[0]!==i-1||Math.abs(p/a.at(-1)[4]-1)>.2){a=[];history.set(id,a)}
   a.push([...b,b[4]*b[5]]);if(a.length>121)a.shift();if(a.length<121)continue;
   let mean=0,turn=0,mom=0,sum=0,sq=0;
   for(let j=61;j<=120;j++){
    const bar=a[j];mean+=bar[4]/60;mom+=Math.log(bar[4]/bar[1]);if(j>100){turn+=bar[6]/20;const r=bar[4]/a[j-1][4]-1;sum+=r;sq+=r*r}
   }
   total++;if(p>mean)above++;
   if(p<10||p<=mean||turn<3e7||p<=a[0][4]||mom<=0)continue;
   const vol=Math.sqrt(Math.max(0,sq/20-(sum/20)**2));
   const atr=atrAt(db,act,i,id);
   if(!finite(atr))continue;
   picks.push({id,p,mom:Math.expm1(mom),turn,vol,weight:Math.min(.05,.0015/Math.max(vol,.001)),atr});
  }
  const breadth=total?above/total:0,scale=breadth<.35?0:breadth<.5?.5:1;
  picks.sort((a,b)=>b.mom-a.mom||a.id.localeCompare(b.id));
  return {total,breadth,scale,picks:picks.slice(0,10)};
 });
}
function atrAt(db,act,i,id){
 if(i<14)return null;let total=0,f=1;
 for(let j=i;j>=i-13;j--){
  const b=db.quotes[j].get(id),prev=db.quotes[j-1].get(id);if(!b||!prev)return null;
  const factor=act.byDate.get(db.dates[j])?.get(id)?.factor||1;
  total+=f*Math.max(b[2]-b[3],Math.abs(b[2]-prev[4]*factor),Math.abs(b[3]-prev[4]*factor));f*=factor;
 }
 return total/14;
}
function applyAction(h,e){
 const qty=h.qty,claim=qty*e.cash;
 h.locked??=[];let fractional=0;
 if(e.kind==='rights'&&e.quality!=='synthetic'){
  const additional=qty*(e.ratio-1),whole=Math.floor(additional+1e-9);fractional=additional-whole;
  if(whole>0)h.locked.push({qty:whole,date:e.shareDate});h.qty+=whole;
 }else if(e.quality==='synthetic'){h.qty*=e.ratio;for(const x of h.locked)x.qty*=e.ratio;}
 else if(e.ratio!==1){const total=qty*e.ratio;h.qty=Math.floor(total+1e-9);fractional=total-h.qty;for(const x of h.locked)x.qty=Math.floor(x.qty*e.ratio+1e-9);}

 h.entitlements=(h.entitlements||0)+claim;
 for(const k of ['entry','mark','high','stop','line'])if(h[k]!=null)h[k]*=e.factor;
 if(e.quality==='synthetic')h.synthetic=true;
 return {id:e.id,date:e.date,announcedDate:e.announcedDate,kind:e.kind,quality:e.quality,beforeQty:qty,afterQty:h.qty,cashClaim:claim,fractionalDiscarded:fractional,shareDate:e.shareDate,payDate:e.payDate,reference:e.reference,previous:e.previous,termsSource:e.termsSource};
}
function simulate(db,act,signals,lo,hi,horizon,cfg,group,{strict=false}={}){
 const {dates,quotes}=db,buy=(1+cfg.slip)*(1+cfg.fee),sell=(1-cfg.slip)*(1-cfg.fee-cfg.tax);
 const useStop='BE'.includes(group),trail='CE'.includes(group)||['H','R'].includes(group),dynamic='DE'.includes(group);
 const pos=new Map(),trades=[],reasons={},jumps=[],orders=[],ledger=[],claims=[],settlements=[];
 const curve=[];
 let cash=1e6,eq=1e6,peak=1e6,dd=0,invest=0,cool=0,armed=true,stale=0,blocked=0,entries=0,receivable=0,paid=0;
 for(let i=lo;i<=hi;i++){
  const date=dates[i],q=quotes[i],s=signals[i-1],events=act.byDate.get(date)||new Map(),sold=new Set();
  // Apply events to old holders only, prior to next-open trades. No future factor is used.
  for(const [id,e] of events)if(pos.has(id)){
   if(strict&&(!['verified','declinedSubscription','announcedTerms'].includes(e.quality)||(e.cash>0&&!e.payDate)||(e.kind==='rights'&&e.ratio!==1&&!e.shareDate)))throw Error('Unverified held action '+key(date,id));
   const h=pos.get(id),z=applyAction(h,e);if(strict&&z.fractionalDiscarded>1e-8)throw Error('Unverified fractional payout '+key(date,id));ledger.push(z);
   if(z.cashClaim){receivable+=z.cashClaim;claims.push({value:z.cashClaim,date:z.payDate,paid:false,h,qty:z.beforeQty,finalCash:e.finalCash})}
  }
  for(const h of pos.values())h.locked=(h.locked||[]).filter(x=>!x.date||x.date>date);
  for(const c of claims)if(!c.paid&&c.date&&c.date<=date){const actual=c.finalCash==null?c.value:Math.floor(c.qty*c.finalCash),delta=actual-c.value;cash+=actual;paid+=actual;receivable-=c.value;c.paid=true;c.h.entitlements+=delta;if(c.h.tradeIndex!=null)trades[c.h.tradeIndex]+=delta;settlements.push({id:c.h.id,date,initial:c.value,actual,delta})}
  const rotate=(i-lo)%horizon===0,risk=i<cool?0:eq/peak<=.94?.5:1;
  for(const [id,h] of pos){
   if(!h.pending)h.pending=!risk?'組合保護':rotate&&!s.picks.some(x=>x.id===id)?'換股':null;
   if(!h.pending)continue;
   const o=q.get(id)?.[1];if(!o||o/h.mark<=.905){blocked++;continue}
   const available=Math.max(0,h.qty-h.locked.reduce((a,z)=>a+z.qty,0));if(!available){blocked++;continue}
   const net=available*o*sell;cash+=net;h.proceeds=(h.proceeds||0)+net;h.qty-=available;
   const done=h.qty<1e-8,pnl=done?h.proceeds+h.entitlements-h.cost:null;
   if(done){h.tradeIndex=trades.length;trades.push(pnl);pos.delete(id);sold.add(id);reasons[h.pending]=(reasons[h.pending]||0)+1;}
   orders.push({id,date,price:o,qty:available,reason:h.pending,pnl,partial:!done,synthetic:!!h.synthetic});
  }
  let room=dynamic?Math.max(0,eq*cap(s.breadth)-[...pos.values()].reduce((v,h)=>v+h.qty*h.mark,0)):cash;
  if(rotate&&risk)for(const x of s.picks){
   if(pos.size>=10||pos.has(x.id)||(group!=='A'&&group!=='D'&&sold.has(x.id)))continue;
   const e=events.get(x.id),f=e?.factor||1,o=q.get(x.id)?.[1];
   if(!o||Math.abs(o/(x.p*f)-1)>=.095){blocked++;continue}
   const qty=Math.floor(Math.min(cash,room,eq*risk*weight(x,s,dynamic))/(o*buy));
   if(!qty)continue;
   const cost=qty*o*buy;cash-=cost;room-=cost;entries++;
   pos.set(x.id,{id:x.id,date,entry:o,mark:o,high:o,cost,qty,stop:useStop?stop(o,x.atr*f):null,line:null,entitlements:0,locked:[],proceeds:0});
   orders.push({id:x.id,date,price:o,qty,reason:'買進'});
  }
  let val=0;
  for(const [id,h] of pos){
   const b=q.get(id);if(b){
    if(Math.abs(b[4]/h.mark-1)>.2)jumps.push([date,id,h.mark,b[4]]);
    h.mark=b[4];h.high=Math.max(h.high,h.mark);
    if(useStop){const v=atrAt(db,act,i,id);if(v!==null)h.stop=Math.max(h.stop,stop(h.entry,v))}
    // Close-of-day breadth is available only after this session; pending sell executes next open.
    // H reproduces the previous A/C experiment. R is a fixed exploratory three-regime rule.
    if(trail&&group!=='H'&&group!=='R'&&h.high>=h.entry*1.10)h.line=h.high*.92;
    if(group==='H'||group==='R'){
     const breadth=signals[i].breadth;
     const retrace=group==='H'?(breadth<.5?.08:null):group==='R'?(breadth>=.65?null:breadth>=.35?.12:.08):.08;
     h.line=retrace!==null&&h.high>=h.entry*1.10?h.high*(1-retrace):null;
    }
    if(!h.pending){
     if(h.line!=null&&h.mark<=h.line)h.pending='移動停利';
     else if(h.stop!=null&&h.mark<=h.stop)h.pending='ATR 停損';
    }
   }else stale++;
   val+=h.qty*h.mark*sell;
  }
  eq=cash+val+receivable;peak=Math.max(peak,eq);dd=Math.min(dd,eq/peak-1);invest+=val/eq;
  if(eq/peak<=.90&&pos.size&&i>=cool&&armed){cool=i+11;armed=false}
  if(eq/peak>.94)armed=true;
  curve.push({date,eq,invested:val/eq,open:pos.size});
  if(cash<-.001||receivable<-.001||!finite(eq)||entries!==trades.length+pos.size)throw Error('Account mismatch '+date);
 }
 const wins=trades.filter(x=>x>0),loss=trades.filter(x=>x<0),avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
 const years=(Date.parse(dates[hi])-Date.parse(dates[lo]))/86400000/365.25;
 const quality={};for(const z of ledger)quality[z.quality]=(quality[z.quality]||0)+1;
 return {entries,trades:trades.length,win:trades.length?wins.length/trades.length:null,payoffRatio:wins.length&&loss.length?-avg(wins)/avg(loss):null,
  pnl:eq-1e6,cagr:years>0?(eq/1e6)**(1/years)-1:null,dd,meanInvested:invest/(hi-lo+1),open:pos.size,blocked,stale,jumps,
  curve,reasons,positions:[...pos.values()],orders:orders.slice(-20),quality,ledger,settlements,receivable,paid,pass:null};
}
const fields=['trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open'];
function comparison(db,archive,base,original,details={}){
 const act=actions(archive,details,db.dates),{dates,quotes}=db,lo=dates.indexOf(base.actualFrom),hi=dates.indexOf(base.actualEnd),cut=dates.indexOf(base.split);
 if(!base.complete||base.engineVersion!==39||base.capital!==1e6||lo!==base.warmup||lo<121||hi-lo+1!==base.days||cut<=lo||cut>hi||act.start>dates[lo]||act.end<dates[hi])throw Error('Date or archive coverage mismatch');
 if(original.engineVersion!==40||original.actualFrom!==base.actualFrom||original.actualEnd!==base.actualEnd||JSON.stringify(original.assumptions)!==JSON.stringify(base.assumptions))throw Error('V4.0 reference mismatch');
 const sig=scan(db,act),strategies={};
 if(sig.slice(lo-1,hi).some(s=>s.total<500))throw Error('Insufficient universe');
 for(const [m,h] of Object.entries(periods)){
  strategies[m]={};for(const [p,start] of [['full',lo],['test',cut]]){
   const rows={groups:{},stress:{}};
   for(const [k,factor] of [['groups',1],['stress',2]])for(const g of groups){
    const after=simulate(db,act,sig,start,hi,h,{...base.assumptions,slip:base.assumptions.slip*factor},g);
    const before=Object.fromEntries(fields.map(f=>[f,original.strategies[m][p][k][g][f]]));
    const delta=Object.fromEntries(fields.map(f=>[f,finite(before[f])&&finite(after[f])?after[f]-before[f]:null]));
    rows[k][g]={before,after,delta};
   }
   strategies[m][p]=rows;
  }
 }
 return {engineVersion:'40-actions-research',actualFrom:dates[lo],actualEnd:dates[hi],split:dates[cut],days:hi-lo+1,warmup:lo,capital:base.capital,
  assumptions:base.assumptions,archive:{rows:archive.rows.length,stocks:act.all.size,counts:act.counts,start:act.start,end:act.end,warmupCovered:act.start<=dates[0],shifted:act.shifted},
  strategies,signals:sig.map((s,i)=>({date:dates[i],...s}))};
}
module.exports={actions,applyAction,scan,atrAt,simulate,comparison,fields,periods,verified};
