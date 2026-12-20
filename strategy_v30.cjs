// V3.0 predeclared quantitative catalyst proxies; NO historical news / current industry backfill.
// Live announcements are research context only; trading simulations use identical V29 execution.
const finite=Number.isFinite;
const VARIANTS=["either","fund","relative","both"];
function factors(item,i,f,market,date){
 const b=item?.bars?.slice(-21),known=!!(b?.length===21&&b.at(-1)[0]===i&&b.every((q,j)=>finite(q[4])&&q[4]>0&&(!j||q[0]===b[j-1][0]+1&&Math.abs(q[4]/b[j-1][4]-1)<=.20)));
 const rel=known&&finite(market?.median20)?b.at(-1)[4]/b[0][4]-1-market.median20:null;
 const age=d=>typeof d==="string"&&d<date?(Date.parse(date)-Date.parse(d))/86400000:Infinity;
 const revKnown=finite(f?.revYoY)&&age(f.revAvailable)<Infinity,epsKnown=finite(f?.epsGrowth)&&age(f.quarterAvailable)<Infinity;
 const rev=revKnown&&age(f.revAvailable)<=35&&f.revYoY>=.10;
 const eps=epsKnown&&age(f.quarterAvailable)<=60&&f.epsGrowth>=.15&&f.eps>0;
 const fund=rev||eps?true:revKnown||epsKnown?false:null;
 return {fund,relative:finite(rel)?rel>=.02:null,rel,revYoY:revKnown?f.revYoY:null,epsGrowth:epsKnown?f.epsGrowth:null,revAvailable:f?.revAvailable||null,quarterAvailable:f?.quarterAvailable||null,reason:[...(rev?["近期營收年增≥10%"]:[]),...(eps?["近期EPS成長≥15%"]:[]),...(finite(rel)&&rel>=.02?["20日超越市場中位數2百分點"]:[])]};
}
function passes(f,k){return k==="fund"?f.fund===true:k==="relative"?f.relative===true:k==="both"?f.fund===true&&f.relative===true:f.fund===true||f.relative===true}
function choose(train){const ready=VARIANTS.filter(k=>{const x=train[k];return x&&x.trades>=10&&x.pnl>0&&x.dd>=-.20;});ready.sort((a,b)=>train[b].pnl-train[a].pnl||train[b].dd-train[a].dd||a.localeCompare(b));return ready[0]||null}
module.exports={VARIANTS,factors,passes,choose};
