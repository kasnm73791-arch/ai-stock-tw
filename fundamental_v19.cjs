// Historical fundamentals only, no present-day backfill. Dates represent conservative availability proxies.
const fs=require("node:fs");
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const ratio=(a,b)=>finite(a)&&finite(b)&&b>0?a/b:null;
const delta=(a,b)=>finite(a)&&finite(b)&&b>0?a/b-1:null;
function createFundamentals(dir="data/v19/archive"){
 const archives={revenue:[],income:[],balance:[],cash:[]};
 if(fs.existsSync(dir))for(const f of fs.readdirSync(dir).filter(x=>x.endsWith(".json"))){
  const x=JSON.parse(fs.readFileSync(dir+"/"+f,"utf8"));
  if(!archives[x.kind]||!/^\d{4}-\d{2}-\d{2}$/.test(x.period)||!/^\d{4}-\d{2}-\d{2}$/.test(x.available)||x.available<=x.period||!x.rows)continue;
  archives[x.kind].push(x);
 }
 for(const v of Object.values(archives))v.sort((a,b)=>a.period.localeCompare(b.period));
 const cache=new Map();
 const lag=(d,p)=>(Date.parse(d)-Date.parse(p))/86400000;
 const old=(p,n)=>String(Number(p.slice(0,4))-n)+p.slice(4);
 const yr=(p)=>p.slice(0,4)+"-12-31";
 const get=(k,market,period,date)=>archives[k].findLast(x=>x.market===market&&x.period===period&&x.available<date);
 const latest=(k,market,date,days)=>archives[k].findLast(x=>x.market===market&&x.available<date&&lag(date,x.period)<=days);
 const row=(k,m,p,date,id)=>get(k,m,p,date)?.rows[id];
 // MOPS cumulative YTD income: trailing 12 months = current YTD + previous FY - previous YTD.
 function trailing(k,m,p,date,id,key){
  const a=row(k,m,p,date,id)?.[key];
  if(p.endsWith("12-31"))return finite(a)?a:null;
  const b=row(k,m,yr(old(p,1)),date,id)?.[key],c=row(k,m,old(p,1),date,id)?.[key];
  return [a,b,c].every(finite)?a+b-c:null;
 }
 function raw(date,market,id){
  const r=latest("revenue",market,date,85);
  // A newly released income report must not invalidate the older, still timely
  // matched balance/income period. Pair same-period historical rows for this
  // issuer, requiring both availability proxies to precede the signal date.
  const i=archives.income.findLast(x=>x.market===market&&x.available<date&&lag(date,x.period)<=205&&x.rows[id]&&get("balance",market,x.period,date)?.rows[id]);
  const b=i?get("balance",market,i.period,date):null,rev=r?.rows[id],p=i&&b?i.period:null;
  const inc=p?i.rows[id]:null,bal=p?b.rows[id]:null;
  const ttm=(key)=>p?trailing("income",market,p,date,id,key):null;
  const eps=ttm("eps"),epsPrev=p?trailing("income",market,old(p,1),date,id,"eps"):null;
  const op=ratio(inc?.op,inc?.revenue),gross=ratio(inc?.gross,inc?.revenue),roe=ratio(ttm("net"),bal?.equity),debt=ratio(bal?.liabilities,bal?.assets),current=ratio(bal?.ca,bal?.cl);
  const ocf=p?trailing("cash",market,p,date,id,"ocf"):null,capex=p?trailing("cash",market,p,date,id,"capex"):null;
  return {equity:finite(bal?.equity)?bal.equity:null,revDate:r?.period||null,revAvailable:r?.available||null,quarter:p,quarterAvailable:p?[i.available,b.available].sort().at(-1):null,revYoY:finite(rev?.revYoY)?rev.revYoY:null,eps,epsGrowth:delta(eps,epsPrev),gross,op,roe,debt,current,bvps:finite(bal?.bvps)?bal.bvps:null,fcf:finite(ocf)&&finite(capex)&&capex>=0?ocf-capex:null};
 }
 function snapshot(date,quotes,profiles){
  const byId={};const groups=new Map();
  for(const [id,q] of quotes){
   const [market,code]=id.split(":"),industry=profiles?.[market]?.rows?.[code]||null;
   const f=raw(date,market,id),price=q[4];f.industry=industry;
   f.pe=ratio(price,f.eps);f.pb=ratio(price,f.bvps);
   byId[id]=f;
   if(industry&&finite(f.pe)&&f.pe>0){if(!groups.has(industry))groups.set(industry,[]);groups.get(industry).push(f.pe)}
  }
  const med=new Map([...groups].filter(([k,a])=>a.length>=5).map(([k,a])=>{a.sort((x,y)=>x-y);return [k,a[Math.floor(a.length/2)]]}));
  for(const f of Object.values(byId))f.peerPE=med.get(f.industry)??null;
  return byId;
 }
 return {snapshot,raw,archiveCount:Object.values(archives).reduce((n,x)=>n+x.length,0)};
}
module.exports={createFundamentals};
