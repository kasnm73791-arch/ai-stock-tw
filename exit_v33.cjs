// V3.3: predeclared, close-only exit overlay. Never a probability or order.
const fs=require("node:fs"),finite=Number.isFinite;
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:null};
const PARAM={short:{line:10,draw:.06,heat:.30,stretch:1.13},swing:{line:20,draw:.09,heat:.40,stretch:1.18},long60:{line:60,draw:.13,heat:.60,stretch:1.25},long120:{line:120,draw:.16,heat:.70,stretch:1.30}};
const W={trend:30,draw:15,heat:15,revenue:15,chip:10,market:10,peer:5};
function valid(b){return b.length>=2&&b.every((q,j)=>Array.isArray(q)&&q.slice(1,6).every(finite)&&q[1]>0&&q[3]>0&&q[4]>0&&q[5]>0&&q[2]>=Math.max(q[1],q[4])&&q[3]<=Math.min(q[1],q[4])&&(!j||q[0]===b[j-1][0]+1&&Math.abs(q[4]/b[j-1][4]-1)<=.20))}
function sar(b){
 let up=b[1][4]>=b[0][4],s=up?b[0][3]:b[0][2],ep=up?Math.max(b[0][2],b[1][2]):Math.min(b[0][3],b[1][3]),af=.02;
 for(let j=2;j<b.length;j++){
  const x=b[j];let n=s+af*(ep-s);
  if(up){n=Math.min(n,b[j-1][3],b[j-2][3]);if(x[3]<n){up=false;n=ep;ep=x[3];af=.02}else if(x[2]>ep){ep=x[2];af=Math.min(.2,af+.02)}}
  else{n=Math.max(n,b[j-1][2],b[j-2][2]);if(x[2]>n){up=true;n=ep;ep=x[2];af=.02}else if(x[3]<ep){ep=x[3];af=Math.min(.2,af+.02)}}
  s=n;
 }return {value:s,bear:!up};
}
function price(b,m){
 const r=PARAM[m],need=Math.max(65,r.line+1);b=(b||[]).slice(-need);if(b.length!==need||!valid(b))return null;
 const c=b.map(x=>x[4]),q=b.at(-1),p=q[4],last=c.at(-2),ma=avg(c.slice(-r.line)),old=avg(c.slice(-r.line-1,-1)),ma20=avg(c.slice(-20)),ps=sar(b.slice(-65)),ret20=p/c.at(-21)-1,dd=p/Math.max(...c.slice(-21))-1;
 const atr=avg(b.slice(-14).map((x,j)=>{const prev=b[b.length-15+j][4];return Math.max(x[2]-x[3],Math.abs(x[2]-prev),Math.abs(x[3]-prev))}));
 const vr=q[5]/avg(b.slice(-21,-1).map(x=>x[5])),clv=q[2]>q[3]?(p-q[3])/(q[2]-q[3]):.5;
 const below=p<ma,both=below&&last<old,weak=p<last&&(vr>=1.5||clv<.35),hot=ret20>=1||ret20>=r.heat||p/ma20>=r.stretch;
 return {p,ma,sar:ps.value,bear:ps.bear,below,both,weak,hot,ret20,dd,atr,vr,draw:dd<=-r.draw,blowoff:hot&&weak};
}
function monthKey(d){return typeof d==="string"&&/^\d{4}-\d{2}/.test(d)?d.slice(0,7):null}
function prevMonth(period){const y=Number(period.slice(0,4)),m=Number(period.slice(5,7));return new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7)}
function createRevenueArchive(dir="data/v19/archive"){
 const groups=new Map();
 if(fs.existsSync(dir))for(const n of fs.readdirSync(dir).filter(n=>/^revenue-.*\.json$/.test(n))){
  const x=JSON.parse(fs.readFileSync(dir+"/"+n,"utf8"));if(x.kind!=="revenue"||!monthKey(x.period)||!/^\d{4}-\d{2}-\d{2}$/.test(x.available)||x.available<=x.period||!x.rows)continue;
  if(!groups.has(x.market))groups.set(x.market,[]);groups.get(x.market).push(x);
 }
 for(const a of groups.values())a.sort((x,y)=>x.period.localeCompare(y.period));
 function forStock(id,date){
  const a=(groups.get(id.split(":")[0])||[]).filter(x=>x.available<date&&x.period<date),cur=a.at(-1),r=cur?.rows[id];
  if(!cur||!r||!finite(r.revYoY)||(Date.parse(date)-Date.parse(cur.period))/86400000>85)return null;
  const prev=a.findLast(x=>monthKey(x.period)===prevMonth(cur.period)),old=prev?.rows[id]?.revYoY,months=a.slice(-13,-1);
  const high=months.length===12&&months.every((x,j)=>finite(x.rows[id]?.rev)&&(!j||prevMonth(x.period)===monthKey(months[j-1].period)))&&prevMonth(cur.period)===monthKey(months.at(-1).period)&&finite(r.rev)?r.rev>Math.max(...months.map(x=>x.rows[id].rev)):null;
  return {period:monthKey(cur.period),available:cur.available,yoy:r.revYoY,priorYoY:finite(old)?old:null,high};
 }
 return {forStock,count:[...groups.values()].reduce((s,x)=>s+x.length,0)};
}
// Live official snapshot: observation time is NOT publication time; no claim of late filing.
function liveRevenue(raw,profiles,now=Date.now()){
 const age=(now-Date.parse(raw?.observedAt||""))/86400000;
 if(!finite(age)||age<-.01||age>7)return {period:null,observedAt:raw?.observedAt||null,forStock:()=>({rev:null,peers:null,pending:false,group:null})};
 const stock=raw?.stocks||{},periods=Object.values(raw?.sources||{}).filter(x=>x.state==="ok").flatMap(x=>x.periods||[]).sort(),period=periods.at(-1)||null;
 const group=id=>{const [m,c]=id.split(":");return profiles?.[m]?.rows?.[c]||null};
 const map=new Map();
 for(const [id,x] of Object.entries(stock)){const g=group(id);if(!g||!period||x.period!==period||!finite(x.yoy)||raw?.sources?.[id.split(":")[0]]?.state!=="ok")continue;if(!map.has(g))map.set(g,[]);map.get(g).push([id,x.yoy/100]);}
 function forStock(id){
  const g=group(id),[market]=id.split(":"),x=stock[id],source=raw?.sources?.[market],a=(map.get(g)||[]).filter(([key])=>key!==id).map(([,v])=>v),peers=a.length>=5?{n:a.length,median:median(a),negative:a.filter(v=>v<0).length/a.length}:null;
  const rev=source?.state==="ok"&&x?.period===period&&finite(x?.yoy)?{period,yoy:x.yoy/100,mom:finite(x.mom)?x.mom/100:null,observedAt:x.observedAt||raw.observedAt}:null;
  return {rev,peers,pending:!!(period&&source?.state==="ok"&&!rev),group:g};
 }
 return {period,observedAt:raw?.observedAt||null,forStock};
}
function assess(p,{rev=null,peer=null,chip=null,market=null,fund=null}={}){
 if(!p)return {risk:null,hold:null,coverage:0,action:"unknown",why:["連續有效行情不足"],missing:["日K"]};
 const known={},points={},why=[],missing=[];
 const set=(k,value,msg)=>{known[k]=value!==null;points[k]=value===null?0:Math.round(W[k]*value);if(value===null)missing.push(k);else if(value>0)why.push(msg);};
 set("trend",p.bear&&p.both?1:(p.bear&&p.below)?0.67:(p.bear||p.below)?0.33:0,p.bear&&p.both?"SAR偏空且連續兩日跌破週期均線":"SAR／均線轉弱");
 set("draw",p.draw?1:0,"近期高點回落達週期門檻");
 set("heat",p.blowoff?1:p.hot?0.47:0,p.blowoff?"漲幅過熱且放量／收盤轉弱":"漲幅或均線乖離過熱");
 const revKnown=finite(rev?.yoy),slow=revKnown&&finite(rev.priorYoY)&&rev.priorYoY-rev.yoy>=.15;
 const expensive=finite(fund?.pe)&&fund.pe>=35&&finite(fund?.epsGrowth)&&fund.epsGrowth<.15;
 const mismatch=revKnown&&p.ret20>=.25&&p.ret20-rev.yoy>=.30&&rev.high!==true;
 set("revenue",revKnown?(rev.yoy<-.10?1:(slow||mismatch||expensive)?0.67:rev.yoy<0?0.33:0):null,rev?.yoy<-.10?"月營收年減逾10%":slow?"月營收年增率較上月放緩15百分點":mismatch?"股價20日漲幅大、營收成長未跟上（代理）":expensive?"本益比及EPS成長不匹配":"月營收年減");
 const ck=Array.isArray(chip)&&chip.length===5&&chip.every(x=>Array.isArray(x)&&x.length===5&&x.every(v=>[-1,0,1].includes(v)));
 set("chip",ck?(chip.filter(x=>x[4]===-1).length>=3?1:0):null,"近5日法人方向偏空至少3日");
 const mk=market?.count>=500&&finite(market.breadth)&&finite(market.median20);
 set("market",mk?(market.breadth<.35?1:(market.breadth>=.8&&market.median20>=.10)?0.5:0):null,market?.breadth<.35?"市場廣度低於35%":"台股廣度與漲幅過熱代理");
 const peerRisk=peer?.n>=5&&finite(peer.median)&&finite(peer.negative);
 set("peer",peerRisk?(peer.median<=-.10&&peer.negative>=.6?1:0):null,"同產業已觀測營收中位年減逾10%且六成以上衰退");
 const risk=Object.values(points).reduce((s,x)=>s+x,0),coverage=Object.keys(W).filter(k=>known[k]).reduce((s,k)=>s+W[k],0);
 const hard=p.bear&&p.both&&(p.draw||p.weak),reduce=p.blowoff||(risk>=40&&(p.bear||p.below||rev?.yoy<-.10));
 const action=hard?"exit":reduce?"reduce":risk>=25?"watch":coverage<75?"unknown":"hold";
 return {risk,hold:coverage>=75?Math.round(100*(coverage-risk)/coverage):null,coverage,action,why,missing,points,...p,rev,peer,expensive};
}
function historyBars(db,id,i,m){const n=Math.max(65,PARAM[m].line+1);return db.quotes.slice(Math.max(0,i-n+1),i+1).map(q=>q.get(id))}
function createOverlay(db,marketDays,chips,fund,archive,mode){
 const cache=new Map();
 return (position,i)=>{const id=position.id,key=i+"|"+id;if(cache.has(key))return cache.get(key);
  const [market,code]=id.split(":"),date=db.dates[i],f=fund.raw(date,market,id),p=price(historyBars(db,id,i,mode),mode),q=db.quotes[i]?.get(id);
  const z=assess(p,{rev:archive.forStock(id,date),chip:db.dates.slice(Math.max(0,i-4),i+1).map(d=>chips[d]?.[market]?.[code]),market:marketDays[i],fund:{...f,pe:finite(f.eps)&&f.eps>0&&q?q[4]/f.eps:null}});
  cache.set(key,z);return z;
 };
}
function save(name,obj){fs.mkdirSync("data/v33",{recursive:true});const p="data/v33/"+name+".json";fs.writeFileSync(p+".tmp",JSON.stringify(obj)+"\n");fs.renameSync(p+".tmp",p)}
module.exports={W,PARAM,price,sar,assess,createRevenueArchive,liveRevenue,createOverlay,save};
