// Read-only historical audit using the exact V0.4 implementation at a fixed commit.
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const [html,history,code="6590"]=process.argv.slice(2);
const s=fs.readFileSync(html,"utf8").split('<script>')[1];
const end=s.indexOf("async function prepare(");
assert.ok(end>0,"V0.4 script not found");
const ctx=vm.createContext({});
vm.runInContext(s.slice(0,end)+"\nObject.assign(globalThis,{checkRaw,validRow,features,gates,idOf,median});",ctx);
const raw=JSON.parse(fs.readFileSync(history,"utf8")),dates=ctx.checkRaw(raw);
const book=new Map(),out=[];
for(let i=0;i<dates.length;i++){
 const seen=new Set(),changed=[];
 for(const r of raw.days[dates[i]]){
  if(!ctx.validRow(r))continue;
  const [c,name,market,o,h,l,p,v]=r,id=ctx.idOf(market,c);
  if(seen.has(id))continue;seen.add(id);
  if(!book.has(id))book.set(id,{code:c,name,market,bars:[]});
  const x=book.get(id);x.name=name;x.bars.push([i,o,h,l,p,v]);if(x.bars.length>100)x.bars.shift();changed.push(x);
 }
 const row=changed.find(x=>x.code===code&&x.market==="上櫃");
 if(i<59){if(row)out.push({date:dates[i],close:row.bars.at(-1)[4],warmup:true});continue;}
 const healthy=changed.map(x=>ctx.features(x,i)).filter(Boolean);
 const pool=healthy.filter(x=>x.contiguous&&Number.isFinite(x.ret20));
 const market={breadth:pool.length?pool.filter(x=>x.p>x.m20).length/pool.length:NaN,median20:ctx.median(pool.map(x=>x.ret20)),count:pool.length};
 const x=healthy.find(x=>x.code===code&&x.market==="上櫃");if(!x)continue;
 const pct=n=>Number((n*100).toFixed(2));
 const entry={date:dates[i],close:x.p,dayret:Number(x.dayret.toFixed(2)),ret5:pct(x.ret5),ret20:pct(x.ret20),breadth:pct(market.breadth),median20:pct(market.median20),marketCount:market.count,pToMA20:pct(x.p/x.m20-1),rsi:Number(x.r.toFixed(2)),atrPct:pct(x.atr/x.p),turnoverM:Number((x.turnover/1e6).toFixed(2)),rules:{}};
 for(const mode of ["short","swing"])for(const type of ["trend","pull","relative"]){
  const g=ctx.gates(x,market,mode,type);
  entry.rules[mode+"_"+type]={score:g.score,pass:g.pass,parts:g.parts.map(p=>p[1]?1:0).join("")};
 }
 out.push(entry);
}
assert.ok(out.length,"Stock absent");
console.log("AUDIT_META "+JSON.stringify({stock:code,from:dates[0],to:dates.at(-1),totalDays:dates.length,full:raw.complete===true,positions:"market,liquidity,volatility/anti-chase,relative strength,trend,timing"}));
for(const row of out)console.log("AUDIT "+JSON.stringify(row));
