const fs=require("node:fs"),finite=Number.isFinite;
const LAGS={DEXTAUS:8,VIXCLS:2,NASDAQCOM:2,SP500:2,DFF:3,DGS10:3};
const DAY=86400000,shift=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10);
function read(p){return fs.existsSync(p)?JSON.parse(fs.readFileSync(p,"utf8")):{}}
function create(raw){
 const book={};for(const k of Object.keys(LAGS))book[k]=Object.entries(raw.series?.[k]||{}).filter(([d,v])=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&finite(v)).sort((a,b)=>a[0].localeCompare(b[0]));
 function series(k,date,n){const cutoff=shift(date,-LAGS[k]),a=book[k];let lo=0,hi=a.length;while(lo<hi){let m=(lo+hi)>>1;if(a[m][0]<=cutoff)lo=m+1;else hi=m}const s=a.slice(Math.max(0,lo-n-1),lo),last=s.at(-1);if(s.length<n+1||!last||last[0]<shift(cutoff,-7)||s[0][0]<shift(last[0],-Math.max(n*3,10)))return null;return {date:last[0],value:last[1],change:s[0][1]!==0?last[1]/s[0][1]-1:null,delta:last[1]-s[0][1]};}
 function assess(date,live=false){
  const rows={fx:series("DEXTAUS",date,5),vix:series("VIXCLS",date,5),nasdaq:series("NASDAQCOM",date,5),sp500:series("SP500",date,5),fed:series("DFF",date,20),yield:series("DGS10",date,5)};
  if(live)for(const [k,v] of Object.entries({fx:"DEXTAUS",vix:"VIXCLS",nasdaq:"NASDAQCOM",sp500:"SP500",fed:"DFF",yield:"DGS10"}))if(raw.status?.[v]?.state!=="ok")rows[k]=null;
  const checks=[["匯率快速變動",rows.fx?Math.abs(rows.fx.change)>=.025:null],["市場恐慌",rows.vix?rows.vix.value>=30||rows.vix.change>=.40:null],["科技股急跌",rows.nasdaq?rows.nasdaq.change<=-.05:null],["美股急跌",rows.sp500?rows.sp500.change<=-.05:null],["政策利率上升",rows.fed?rows.fed.delta>=.25:null],["長債殖利率急升",rows.yield?rows.yield.delta>=.35:null]];
  const policy=raw.policy||{},covered=policy.state==="ok"&&policy.from<=shift(date,-7)&&policy.to>=shift(date,-2),events=(policy.events||[]).filter(x=>x.date>=shift(date,-7)&&x.date<=shift(date,-2));
  // Policy titles indicate review, not automatically bad/bullish; material Taiwan-specific rule pauses new candidate only.
  const policyFlag=covered?events.some(x=>x.material):null;
  const flags=checks.filter(x=>x[1]===true).map(x=>x[0]),missing=checks.filter(x=>x[1]===null).map(x=>x[0]);
  const risk=flags.length>=2||checks[1][1]===true&&checks[2][1]===true?"red":flags.length?"yellow":missing.length?"unknown":"green";
  return {date,rows,checks,flags,missing,risk,policyFlag,policyCovered:covered,events,gate:risk==="green"&&policyFlag===false,macroGate:risk==="green"};
 }
 return {assess};
}
function filter(pool,assess,policy=true){return pool.filter(()=>policy?assess.gate:assess.macroGate)}
function benchmark(db,from,to,cfg,id="上市:0050"){
 const b=db.quotes[from]?.get(id);if(!b||!finite(b[1])||b[1]<=0)return null;
 const unit=b[1]*(1+cfg.slip)*(1+cfg.fee),qty=Math.floor(1e6/unit),cash=1e6-qty*unit;let peak=1e6,dd=0,last;
 for(let i=from;i<=to;i++){const q=db.quotes[i]?.get(id);if(!q||q[4]<=0||i>from&&Math.abs(q[4]/db.quotes[i-1].get(id)[4]-1)>.20)return null;last=cash+qty*q[4]*(1-cfg.slip)*(1-cfg.fee-cfg.tax);peak=Math.max(peak,last);dd=Math.min(dd,last/peak-1)}
 return {pnl:last-1e6,dd,win:null,trades:null,payoffRatio:null,method:"0050未還原價格、含交易成本；缺漏／疑似分割不計"};
}
// Fixed-seed, start-date eligible equal-weight stock basket; not same turnover as signal strategy.
function randomBasket(db,from,to,cfg){
 const rows=[...(db.quotes[from]||new Map())].filter(([id,b])=>/^(上市|上櫃):[1-9]\d{3}$/.test(id)&&b[1]>=10&&b[4]*b[5]>=1.5e7).map(([id])=>id).sort();
 if(rows.length<5)return null;let seed=3200525;for(let j=rows.length-1;j>0;j--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const k=seed%(j+1);[rows[j],rows[k]]=[rows[k],rows[j]];}
 const ids=rows.slice(0,5),capital=1e6;let cash=capital,peak=capital,last=capital,dd=0;const positions=ids.map(id=>{const b=db.quotes[from].get(id),unit=b[1]*(1+cfg.slip)*(1+cfg.fee),qty=Math.floor(capital/5/unit);cash-=qty*unit;return {id,qty}});
 for(let i=from;i<=to;i++){let mark=cash;for(const p of positions){const b=db.quotes[i]?.get(p.id),prev=db.quotes[i-1]?.get(p.id);if(!b||b[4]<=0||i>from&&(!prev||Math.abs(b[4]/prev[4]-1)>.2))return null;mark+=p.qty*b[4]*(1-cfg.slip)*(1-cfg.fee-cfg.tax)}last=mark;peak=Math.max(mark,peak);dd=Math.min(dd,mark/peak-1)}
 return {pnl:last-capital,dd,ids,trades:null,win:null,payoffRatio:null};
}
module.exports={create,filter,benchmark,randomBasket,read,shift};
