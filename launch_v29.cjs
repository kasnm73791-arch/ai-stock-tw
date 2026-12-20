// Fixed, predeclared hypothesis. Raw stages are independent of market/risk admission.
const {RULES}=require("./strategy_v27.cjs");
const PARAM={short:{n:12,width:.10,vol:1.15,target:.03,fail:.02},swing:{n:20,width:.15,vol:1.15,target:.06,fail:.04},long60:{n:35,width:.23,vol:1.10,target:.12,fail:.06},long120:{n:50,width:.28,vol:1.10,target:.18,fail:.08}};
const avg=a=>a.reduce((s,v)=>s+v,0)/a.length,finite=Number.isFinite;
function stage(item,i,m){
 const r=PARAM[m],n=Math.max(65,r.n+12),b=item?.bars?.slice(-n);
 if(!b||b.length!==n||b.at(-1)[0]!==i||!b.every((q,j)=>q.slice(1,6).every(finite)&&q[1]>0&&q[3]>0&&q[4]>0&&q[5]>0&&q[2]>=Math.max(q[1],q[4])&&q[3]<=Math.min(q[1],q[4])&&(!j||q[0]===b[j-1][0]+1&&Math.abs(q[4]/b[j-1][4]-1)<=.20)))return {stage:"unknown",why:["有效連續行情不足"]};
 const q=b.at(-1),p=q[4],prev=b.at(-2)[4],base=b.slice(-r.n-1,-1),c=b.map(x=>x[4]),level=Math.max(...base.map(x=>x[2])),floor=Math.min(...base.map(x=>x[3])),atr=avg(b.slice(-15,-1).map((x,j)=>Math.max(x[2]-x[3],Math.abs(x[2]-b[b.length-16+j][4]),Math.abs(x[3]-b[b.length-16+j][4])))),ma20=avg(c.slice(-20)),ma5=avg(c.slice(-5)),old5=avg(c.slice(-10,-5)),vr=q[5]/avg(b.slice(-21,-1).map(x=>x[5])),turnover=avg(b.slice(-21,-1).map(x=>x[4]*x[5])),clv=q[2]>q[3]?(p-q[3])/(q[2]-q[3]):0;
 const compressed=(level/floor-1)<=r.width,liquid=p>=10&&turnover>=1.5e7,heat=p/ma20>1.15||p/c.at(-6)-1>.12||p-level>1.5*atr,near=p>=level-2*atr,turn=p>=ma5&&ma5>=old5&&p>prev,firm=clv>=.60;
 let st="none";const why=[];
 if(!liquid||atr<=0){why.push("流動性或波動資料不符");}
 else if(heat){st="hot";why.push("漲幅／距離壓力過大");}
 else if(compressed&&p>level&&prev<=level&&turn&&firm&&vr>=r.vol&&vr<=3){st="confirm";}
 else if(compressed&&near&&turn&&p<=level){st="watch";}
 else if(compressed&&p>=floor&&p<=level){st="base";}
 else why.push("整理區間／轉強條件未達");
 return {stage:st,p,level,floor,atr,vr,turnover,liquid,kind:"V2.9整理突破",why,score:Math.min(100,Math.round(40+20*Number(turn)+20*Number(firm)+20*Number(vr>=r.vol)))};
}
function gate(s,f,market,proxy,official=null){
 const why=[...s.why],fund=finite(f?.eps)&&finite(f?.revYoY),marketKnown=market?.count>=500&&finite(market.breadth);
 if(!fund||f.eps<=0||f.revYoY<0)why.push(fund?"基本面未達":"基本面資料不足");
 if(!marketKnown||market.breadth<.35)why.push(marketKnown?"市場廣度低於35%":"大盤資料不足");
 if(proxy?.level!=="green")why.push("量價法人風控非綠燈");
 if(s.atr/s.p*RULES[s.mode].atr>RULES[s.mode].max)why.push("ATR風險過高");
 const entry=s.stage==="confirm"&&why.length===0,officialRisk=official?.level||"gray";
 if(officialRisk!=="green")why.push("官方風控"+officialRisk+"，非正式綠燈");
 return {entry,eligible:entry&&officialRisk==="green",pending:entry&&officialRisk==="gray",officialRisk,proxyRisk:proxy?.level||"gray",why};
}
// Same definition for every version's new candidate event: one per stock per hold window; next close(s) relative to signal close.
// Conservative close-based price outcome, not actual fills or literal breakout detection for older versions.
function outcomes(db,days,m,from,to){
 const r=PARAM[m],h=RULES[m].hold,last=new Map(),o={events:0,evaluated:0,censored:0,hits:0,falseBreakouts:0,other:0,levelEvaluated:0,levelFailures:0};
 for(let i=from;i<=to;i++)for(const x of days[i]?.pool||[]){
  if(i-(last.get(x.id)??-Infinity)<h)continue;last.set(x.id,i);o.events++;
  const p=db.quotes[i]?.get(x.id)?.[4];if(!finite(p)||i+h>to){o.censored++;continue}
  let hit=false,failed=false,missing=false;
  for(let j=1;j<=h;j++){const v=db.quotes[i+j]?.get(x.id)?.[4];if(!finite(v)){missing=true;break}const ret=v/p-1;
   if(ret>=r.target){hit=true;break}
   if(ret<=-r.fail){failed=j<=Math.min(5,h);break}
  }
  if(missing){o.censored++;continue}if(finite(x.level)){const a=db.quotes.slice(i+1,i+1+Math.min(5,h)).map(q=>q.get(x.id)?.[4]);if(a.every(finite)){o.levelEvaluated++;if(a.some(v=>v<x.level))o.levelFailures++;}}o.evaluated++;if(hit)o.hits++;else if(failed)o.falseBreakouts++;else o.other++;
 }
 return {...o,accuracy:o.evaluated?o.hits/o.evaluated:null,falseRate:o.evaluated?o.falseBreakouts/o.evaluated:null,levelFalseRate:o.levelEvaluated?o.levelFailures/o.levelEvaluated:null};
}
module.exports={PARAM,stage,gate,outcomes};
