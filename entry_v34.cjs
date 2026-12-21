// V3.4 ranked entry funnel. Missing data lowers the score; only explicit severe risk blocks.
const finite=Number.isFinite;
const PARAM={strong:75,candidate:62,watch:50,maxPerMode:20};

function metric(series,key){
 const s=(series||[]).slice(-4),known=s.filter(x=>finite(x?.[key])&&x[key]>0);
 if(known.length<2)return {score:known.length?2:0,coverage:known.length/4,cagr:null,latest:null,positive:null};
 const consecutive=[];for(let i=1;i<s.length;i++)if(finite(s[i-1]?.[key])&&s[i-1][key]>0&&finite(s[i]?.[key])&&s[i][key]>0&&s[i].year===s[i-1].year+1)consecutive.push(s[i][key]/s[i-1][key]-1);
 if(!consecutive.length)return {score:3,coverage:known.length/4,cagr:null,latest:null,positive:null};
 const first=known[0],last=known.at(-1),years=last.year-first.year,cagr=years>0?(last[key]/first[key])**(1/years)-1:null,latest=consecutive.at(-1),positive=consecutive.filter(x=>x>0).length/consecutive.length;
 let score=0;
 score+=cagr>=.20?8:cagr>=.10?6:cagr>0?4:cagr>=-.05?2:0;
 score+=latest>=.20?4:latest>=.10?3:latest>0?2:latest>=-.05?1:0;
 score+=Math.round(4*positive);
 return {score:Math.min(16,score),coverage:known.length/4,cagr,latest,positive};
}

function assess(x,series,macro={}){
 const factors=x?.factors||{},revenue=metric(series,"revenue"),eps=metric(series,"eps");
 const official=x?.officialRisk||"gray",proxy=x?.proxyRisk||"gray",hard=[];
 if(["red","orange"].includes(official))hard.push("官方重大風險");
 if(["red","orange"].includes(proxy))hard.push("量價法人重大風險");
 if(macro.risk==="red")hard.push("總體風險紅燈");
 if(macro.policyFlag===true)hard.push("重大政策事件待複核");
 const timing=x?.stage==="watch"?22:30;
 let score=timing+revenue.score+eps.score;
 score+=factors.fund===true?10:factors.fund===false?2:0;
 score+=factors.relative===true?8:factors.relative===false?1:0;
 score+=official==="green"?5:official==="yellow"?2:0;
 score+=proxy==="green"?5:proxy==="yellow"?2:0;
 score+=macro.risk==="green"?10:macro.risk==="yellow"?4:macro.risk==="unknown"?1:0;
 score=Math.max(0,Math.min(100,Math.round(score)));
 const ranked=score>=PARAM.strong?"strong":score>=PARAM.candidate?"candidate":score>=PARAM.watch?"watch":"reject";
 // Near-breakout setups are useful observations, but the paired test showed that entering them directly destroys holdout quality.
 const tier=x?.stage==="watch"&&ranked!=="reject"?"watch":ranked;
 const entry=!hard.length&&x?.stage!=="watch"&&(tier==="strong"||tier==="candidate");
 const missing=[];if(revenue.coverage<.75)missing.push("營收年度資料不足");if(eps.coverage<.75)missing.push("EPS年度資料不足");if(official==="gray")missing.push("官方風控待確認");if(macro.risk==="unknown")missing.push("總體資料不足");
 return {score,tier,entry,hard,missing,parts:{timing,revenue:revenue.score,eps:eps.score,fund:factors.fund===true?10:factors.fund===false?2:0,relative:factors.relative===true?8:factors.relative===false?1:0,risk:(official==="green"?5:official==="yellow"?2:0)+(proxy==="green"?5:proxy==="yellow"?2:0),macro:macro.risk==="green"?10:macro.risk==="yellow"?4:macro.risk==="unknown"?1:0},growth:{revenue,eps}};
}

function select(rows,limit=PARAM.maxPerMode){
 return (rows||[]).filter(x=>x.v34?.entry).sort((a,b)=>b.v34.score-a.v34.score||a.id.localeCompare(b.id)).slice(0,limit).map(x=>({...x,entry:true}));
}

module.exports={PARAM,metric,assess,select};
