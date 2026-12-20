// Annual as-of growth, strict consecutive complete years. No future reports, EPS turnaround not a rate.
const fs=require("node:fs"),finite=Number.isFinite;
function latestFiscalYear(asof){
 const y=Number(asof.slice(0,4)),cut=new Date(Date.UTC(y-1,11,31)+120*86400000).toISOString().slice(0,10);
 return asof>cut?y-1:y-2;
}
function loadAnnual(dirs=["data/v19/archive","data/v31/annual"]){
 const map=new Map(),files=[];
 for(const dir of dirs){if(!fs.existsSync(dir))continue;
  for(const name of fs.readdirSync(dir).filter(x=>/^income-\d{4}-12-31-(sii|otc)\.json$/.test(x)).sort()){
   const p=dir+"/"+name,r=JSON.parse(fs.readFileSync(p,"utf8"));if(r.kind!=="income"||!/^\d{4}-12-31$/.test(r.period)||!/^\d{4}-\d{2}-\d{2}$/.test(r.available)||r.available<=r.period||!["上市","上櫃"].includes(r.market)||!r.rows)continue;
   const y=Number(r.period.slice(0,4)),min=new Date(Date.parse(r.period)+120*86400000).toISOString().slice(0,10),available=r.available>min?r.available:min;
   const key=r.market+":"+y;if(map.has(key))continue;map.set(key,{y,available,rows:r.rows});files.push({market:r.market,year:y,available,count:Object.keys(r.rows).length,source:r.source||null});
  }
 }
 function series(id,date,n=10){const market=id.split(":")[0],end=latestFiscalYear(date),out=[];
  for(let y=end-n;y<=end;y++){const a=map.get(market+":"+y),row=a&&a.available<date?a.rows[id]:null;out.push({year:y,revenue:finite(row?.revenue)&&row.revenue>0?row.revenue:null,eps:finite(row?.eps)?row.eps:null,available:a?.available<date?a.available:null});}return out;
 }
 return {series,files};
}
function evaluate(series,n,metric,threshold,method="strict"){
 const s=series.slice(-(n+1)),keys=metric==="both"?["revenue","eps"]:[metric],values={},missing=[],nonpositive=[];
 if(s.length!==n+1||s.some((x,j)=>j&&x.year!==s[j-1].year+1))return {state:"unknown",values,missing:["連續年度不足"]};
 for(const k of keys){
  const a=s.map(x=>x[k]);for(let i=0;i<a.length;i++){if(!finite(a[i]))missing.push(s[i].year+" "+k);else if(a[i]<=0)nonpositive.push(s[i].year+" "+k)}
  if(a.every(x=>finite(x)&&x>0)){const yoy=a.slice(1).map((v,i)=>v/a[i]-1),cagr=(a.at(-1)/a[0])**(1/n)-1;values[k]={yoy,cagr,min:Math.min(...yoy),latest:yoy.at(-1)}}
 }
 if(missing.length)return {state:"unknown",values,missing,nonpositive};
 if(nonpositive.length)return {state:"fail",values,missing,nonpositive};
 return {state:keys.every(k=>(method==="cagr"?values[k].cagr:values[k].min)>=threshold-1e-10)?"pass":"fail",values,missing,nonpositive};
}
function grade(s){for(const [n,method,g] of [[5,"strict","S"],[3,"strict","A"],[5,"cagr","B"],[1,"strict","C"]])if(evaluate(s,n,"both",.20,method).state==="pass")return g;return evaluate(s,3,"both",.20).state==="unknown"?"U":"O"}
module.exports={latestFiscalYear,loadAnnual,evaluate,grade};
