// V3.7 quality repair: non-compensating entry gates plus cross-sectional ranking.
// Historical sector membership uses the repository's current official profile snapshot and is
// therefore research-only. Live strong entries additionally require an official green risk light.
const finite=Number.isFinite;
const PARAM={maxPerMode:10,maxPerIndustry:2,minScore:75,marketBreadth:{short:.55,swing:.50,long60:.45,long120:.45},sectorBreadth:.55,sectorMin:5,sectorExcess:0};
const median=a=>{const z=a.filter(finite).sort((x,y)=>x-y);if(!z.length)return null;const h=Math.floor(z.length/2);return z.length%2?z[h]:(z[h-1]+z[h])/2};

function sectorMap(book,i,profiles){
 const groups=new Map(),byId=new Map(),marketReturns=[];
 for(const [id,item] of book){
  if(item?.bars?.at(-1)?.[0]!==i)continue;const b=item.bars.slice(-21);if(b.length!==21||!b.every((q,j)=>finite(q[4])&&q[4]>0&&(!j||q[0]===b[j-1][0]+1)))continue;
  const [market,code]=id.split(":"),industry=profiles?.[market]?.rows?.[code];if(typeof industry!=="string"||!/^[0-9]{2}$/.test(industry)||industry==="00")continue;
  const ret=b.at(-1)[4]/b[0][4]-1,ma=b.slice(-20).reduce((s,q)=>s+q[4],0)/20,above=b.at(-1)[4]>ma;marketReturns.push(ret);byId.set(id,{industry,ret,above});
  if(!groups.has(industry))groups.set(industry,[]);groups.get(industry).push({ret,above});
 }
 const marketMedian=median(marketReturns),sectors=new Map();
 for(const [industry,rows] of groups){const ret20=median(rows.map(x=>x.ret)),breadth=rows.filter(x=>x.above).length/rows.length,known=rows.length>=PARAM.sectorMin&&finite(marketMedian);sectors.set(industry,{industry,n:rows.length,ret20,breadth,marketMedian,known,strong:known&&ret20>=marketMedian+PARAM.sectorExcess&&breadth>=PARAM.sectorBreadth});}
 return new Map([...byId].map(([id,x])=>[id,{...x,...sectors.get(x.industry)}]));
}

function adjustQuotes(raw,actions){
 const byDate=new Map();for(const a of actions||[])if(typeof a?.date==="string"&&typeof a?.id==="string"&&finite(a.factor)&&a.factor>0&&a.factor<50){if(!byDate.has(a.date))byDate.set(a.date,[]);byDate.get(a.date).push(a)}
 const cumulative=new Map(),out={};
 for(const date of Object.keys(raw||{}).sort().reverse()){
  out[date]=(raw[date]||[]).map(r=>{const id=r[2]+":"+r[0],f=cumulative.get(id)||1;return f===1?r.slice():[...r.slice(0,3),...r.slice(3,7).map(x=>finite(x)?x*f:x),r[7]]});
  for(const a of byDate.get(date)||[])cumulative.set(a.id,(cumulative.get(a.id)||1)*a.factor);
 }
 return out;
}

function assess(x,v34,market,macro,sector,mode,{live=false}={}){
 const official=x?.officialRisk||"gray",proxy=x?.proxyRisk||"gray",breadth=market?.breadth,median20=market?.median20;
 const checks=[
  ["確認突破",x?.stage==="confirm"],
  ["近期基本面催化",x?.factors?.fund===true],
  ["相對強度",x?.factors?.relative===true],
  ["量價法人代理綠燈",proxy==="green"],
  ["大盤狀態",macro?.risk==="green"&&finite(breadth)&&breadth>=PARAM.marketBreadth[mode]&&finite(median20)&&median20>0],
  ["產業強度",sector?.strong===true],
  ["V3.4品質底線",finite(v34?.score)&&v34.score>=PARAM.minScore]
 ];
 const severe=["red","orange"].includes(official)||["red","orange"].includes(proxy)||macro?.risk==="red"||macro?.policyFlag===true;
 const researchEntry=!severe&&checks.every(([,ok])=>ok===true),officialVerified=official==="green",entry=researchEntry&&officialVerified;
 const failed=checks.filter(([,ok])=>ok!==true).map(([name,ok])=>name+(ok==null?"資料不足":"未達"));
 if(["red","orange"].includes(official))failed.push("官方重大風險");else if(!officialVerified)failed.push("官方風控待確認");
 const tier=entry?"strong":researchEntry?"candidate":x?.stage==="confirm"?"watch":"reject";
 return {score:v34?.score??null,tier,entry:live?entry:researchEntry,researchEntry,officialVerified,industry:sector?.industry||null,sector:sector||null,failed,checks:Object.fromEntries(checks),parts:v34?.parts||null,growth:v34?.growth||null};
}

function select(rows,limit=PARAM.maxPerMode,{live=false}={}){
 const counts=new Map(),out=[];
 const ranked=(rows||[]).filter(x=>live?x.v37?.entry:x.v37?.researchEntry).sort((a,b)=>(b.v37?.score??-1)-(a.v37?.score??-1)||(b.factors?.rel??-Infinity)-(a.factors?.rel??-Infinity)||a.id.localeCompare(b.id));
 for(const x of ranked){const k=x.v37.industry||"unknown";if((counts.get(k)||0)>=PARAM.maxPerIndustry)continue;counts.set(k,(counts.get(k)||0)+1);out.push({...x,entry:true});if(out.length>=limit)break}
 return out;
}

function approval(full,test,stress,{officialActions=false,pointInTimeIndustry=false}={}){
 const reasons=[];
 if((full?.trades||0)<30)reasons.push("完整期交易少於30筆");
 if((test?.trades||0)<8)reasons.push("後25%交易少於8筆");
 if(!(test?.pnl>0))reasons.push("後25%總盈虧未轉正");
 if(!(stress?.pnl>0))reasons.push("雙倍滑價未轉正");
 if(!(test?.payoffRatio>=1.2))reasons.push("後25%盈虧比低於1.2");
 if(!(test?.dd>=-.15))reasons.push("後25%最大回撤超過15%");
 if(!officialActions)reasons.push("官方除權息還原資料未完整");
 if(!pointInTimeIndustry)reasons.push("歷史產業分類非逐日快照");
 return {approved:reasons.length===0,reasons};
}

module.exports={PARAM,adjustQuotes,sectorMap,assess,select,approval};
