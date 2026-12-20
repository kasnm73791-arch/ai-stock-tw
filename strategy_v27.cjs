// V2.7 predeclared rules. No optimization by choosing the best backtest retrospectively.
const RULES={
 short:{hold:5,rankDays:21,rank:.65,breadth:.55,atr:1.25,min:.02,max:.045,target:1.5,trailAt:1.25,trail:1,risk:.0075,gap:.02},
 swing:{hold:15,rankDays:63,rank:.65,breadth:.50,atr:1.75,min:.03,max:.065,target:2.2,trailAt:1.5,trail:1.5,risk:.0075,gap:.025},
 long60:{hold:60,rankDays:120,rank:.70,breadth:.45,atr:2.5,min:.05,max:.10,target:null,trailAt:2,trail:2.5,risk:.0075,gap:.035},
 long120:{hold:120,rankDays:120,rank:.70,breadth:.45,atr:3,min:.06,max:.12,target:null,trailAt:2,trail:3,risk:.0075,gap:.035}
};
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length,ma=(a,n)=>avg(a.slice(-n)),finite=Number.isFinite;
function valid(b,n,i){return b?.length===n&&b.at(-1)[0]===i&&b.every((q,j)=>q.slice(1,6).every(finite)&&q[1]>0&&q[3]>0&&q[4]>0&&q[5]>0&&q[2]>=Math.max(q[1],q[4])&&q[3]<=Math.min(q[1],q[4])&&(!j||q[0]===b[j-1][0]+1&&Math.abs(q[4]/b[j-1][4]-1)<=.20))}
function raw(item,i,mode){
 const r=RULES[mode],long=mode.startsWith("long"),n=long?220:Math.max(65,r.rankDays+1),b=(long?item?.maBars:item?.bars)?.slice(-n);
 if(!valid(b,n,i))return null;
 const q=b.at(-1),c=b.map(x=>x[4]),p=q[4],prev=c.at(-2),m5=ma(c,5),m10=ma(c,10),m20=ma(c,20),m60=ma(c,60),p20=ma(c.slice(0,-5),20),p60=ma(c.slice(0,-5),60);
 const atr=avg(b.slice(-14).map((x,j)=>{const z=b[b.length-15+j][4];return Math.max(x[2]-x[3],Math.abs(x[2]-z),Math.abs(x[3]-z));})),turnover=avg(b.slice(-21,-1).map(q=>q[4]*q[5])),vr=q[5]/avg(b.slice(-21,-1).map(q=>q[5])),clv=q[2]>q[3]?(p-q[3])/(q[2]-q[3]):0;
 const liquid=p>=10&&turnover>=1.5e7,ret=p/c.at(-r.rankDays-1)-1,warning=atr<=0||p/m20>1.18||p/c.at(-6)-1>.16||vr>2.5&&clv<.35;
 let trend=false,setup=false,level=null,kind="";
 if(mode==="short"){
  // Pullback within last 3 completed bars; fresh recovery of 5-day MA on volume and firm close.
  trend=m10>=m20&&m20>=m60&&m20>=p20&&p>=m10;
  const touch=b.slice(-4,-1).some(x=>x[3]<=m10+.5*atr&&x[4]>=m20-.5*atr);
  setup=touch&&prev<=ma(c.slice(0,-1),5)&&p>m5&&p>prev&&p-m10<=1.25*atr&&vr>=.8&&vr<=1.8&&clv>=.6;
  level=m10;kind="短線拉回收復";
 }else if(mode==="swing"){
  // Prior resistance frozen before recent five days; breakout then a retest, not the first breakout.
  level=Math.max(...b.slice(-26,-6).map(x=>x[2]));
  const recent=b.slice(-6,-1),index=recent.findIndex(x=>x[4]>level*1.003);
  const touched=index>=0&&recent.slice(index+1).concat([q]).some(x=>x[3]<=level+.5*atr&&x[3]>=level-1.2*atr);
  trend=m20>=m60&&m20>=p20&&p>=m20;
  setup=touched&&p>=level&&p>prev&&p-level<=1.5*atr&&clv>=.55&&vr<=1.5;kind="波段突破回踩";
 }else{
  const m120=ma(c,120),m200=ma(c,200),old200=ma(c.slice(0,-20),200);
  trend=p>m200&&m200>=old200&&m60>=m120&&m120>=m200&&m60>=p60;
  level=mode==="long60"?m20:m60;
  const touch=b.slice(-6,-1).some(x=>x[3]<=level+.75*atr&&x[4]>=level-1.25*atr);
  setup=touch&&p>=level&&p>prev&&p-level<=1.75*atr&&clv>=.5&&vr<=1.5;kind="長線順勢回檔";
 }
 return {p,atr,turnover,vr,clv,liquid,ret,trend,setup,level,kind,warning,near:finite(level)&&Math.abs(p-level)<=2*atr,exitLine:mode==="short"?m10:mode==="swing"?m20:mode==="long60"?m60:ma(c,120)};
}
function chipValue(chip){return Array.isArray(chip)&&chip.length===5&&chip.every(a=>Array.isArray(a)&&a.length===5&&a.every(x=>[-1,0,1].includes(x)))?avg(chip.map(x=>x[4]===1?1:x[4]===0?.5:0)):null}
function assess(x,rank,f,chip,market,mode,risk=null){
 if(!x)return {tier:"U",eligible:false,entry:false,score:null,why:["有效行情不足"]};
 const r=RULES[mode],long=mode.startsWith("long"),cs=chipValue(chip),fund=finite(f?.revYoY)&&finite(f?.eps),goodFund=fund&&f.eps>0&&f.revYoY>=0&&(!long||finite(f.epsGrowth)&&f.epsGrowth>=0);
 const marketKnown=market?.count>=500&&finite(market.breadth)&&finite(market.median20),marketOK=marketKnown&&market.breadth>=r.breadth&&market.median20>0;
 const checks=[["流動性",x.liquid],["趨勢結構",x.trend],["回踩確認",x.setup],["相對強度",finite(rank)?rank>=r.rank:null],["基本面",fund&&(!long||finite(f.epsGrowth))?goodFund:null],["法人籌碼",cs===null?null:cs>=(long?.4:.5)],["大盤",marketKnown?marketOK:null],["波動／追價風險",!x.warning&&x.atr/x.p*r.atr<=r.max]];
 const pass=checks.filter(a=>a[1]===true).length,known=checks.filter(a=>typeof a[1]==="boolean").length,score=Math.round(100*pass/checks.length);
 const entry=pass===checks.length&&risk!=="red",eligible=entry&&risk==="green";
 const tier=risk==="red"||x.warning?"X":entry&&(risk===null||eligible)?"S":x.trend&&x.setup&&pass>=5?"A":x.trend&&x.near&&pass>=4?"B":x.trend&&pass>=4?"C":known<6?"U":"O";
 const why=checks.filter(a=>a[1]!==true).map(a=>a[0]+(a[1]===null?"資料不足":"未達"));
 if(risk!==null&&risk!=="green")why.push("風控非綠燈");
 return {tier,entry,eligible,score,known,why,rank,chip:cs,kind:x.kind,p:x.p,level:x.level,risk,marketOK};
}
function entryPlan(x,mode,open){
 const r=RULES[mode];if(!x?.entry||!finite(open)||open<=0||Math.abs(open/x.raw.p-1)>r.gap||open<x.raw.level-.5*x.raw.atr||open>x.raw.level+2*x.raw.atr)return null;
 const frac=Math.max(r.min,r.atr*x.raw.atr/open);if(frac>r.max)return null;
 return {frac,stop:open*(1-frac),target:r.target===null?null:open*(1+r.target*frac)};
}
function metrics(trades,equity,positions,signals,blocked,capital,invested){
 const w=trades.filter(x=>x.pnl>0),l=trades.filter(x=>x.pnl<0),g=w.reduce((s,x)=>s+x.pnl,0),loss=-l.reduce((s,x)=>s+x.pnl,0);
 let peak=capital,dd=0;for(const e of equity){peak=Math.max(peak,e);dd=Math.min(dd,e/peak-1)}
 return {pnl:equity.at(-1)-capital,win:trades.length?w.length/trades.length:null,payoffRatio:w.length&&l.length?(g/w.length)/(loss/l.length):null,cashProfitFactor:loss?g/loss:null,dd,trades:trades.length,open:positions.length,signals,blocked,meanInvested:invested/(equity.length-1),tradeLog:trades};
}
function simulate(db,daily,mode,from,to,cfg,capital=1e6,overlay=null){
 const r=RULES[mode],equity=[capital],positions=[],trades=[],exits=new Map();let cash=capital,signals=0,blocked=0,invested=0,partials=0,overlayExits=0;
 const costRate=2*cfg.slip+2*cfg.fee+cfg.tax;
 for(let i=from;i<=to;i++){
  const q=db.quotes[i],prev=db.quotes[i-1],signal=daily[i-1];
  for(let j=positions.length-1;j>=0;j--){
   const p=positions[j],b=prev.get(p.id),next=q.get(p.id);
   if(!p.reason&&b){
    p.peak=Math.max(p.peak,b[4]);const R=p.entry*p.frac;
    if(p.peak-p.entry>=r.trailAt*R)p.stop=Math.max(p.stop,p.peak-r.trail*p.atr,p.entry*(1+costRate));
    const n=mode==="short"?10:mode==="swing"?20:mode==="long60"?60:120,history=db.quotes.slice(Math.max(0,i-n-1),i).map(d=>d.get(p.id)),ok=history.length===n+1&&history.every(Boolean),line=ok?ma(history.map(z=>z[4]),n):null,priorLine=ok?ma(history.slice(0,-1).map(z=>z[4]),n):null,prior=db.quotes[i-2]?.get(p.id);
    if(b[4]<=p.stop)p.reason="ATR停損／移動停利";
    else if(p.target!==null&&b[4]>=p.target)p.reason="目標停利";
    else if(i-p.day>=r.hold)p.reason="持有到期";
    else if(mode==="short"&&i-p.day>=3&&b[4]<p.entry&&finite(line)&&b[4]<line)p.reason="短線逾時未轉強";
    else if(mode==="swing"&&prior&&b[4]<p.level&&prior[4]<p.level)p.reason="回踩支撐連續失守";
    else if(mode.startsWith("long")&&prior&&finite(line)&&finite(priorLine)&&b[4]<line&&prior[4]<priorLine)p.reason="長線均線連續轉弱";
   }
   if(!p.reason&&i-p.day>=r.hold)p.reason="持有到期";
   // Existing hard risk / time / target exits always take priority.
   if(!p.reason&&b&&overlay){
    const z=overlay(p,i-1);
    if(z?.action==="exit"){p.reason="V3.3 SAR＋週期趨勢破位";overlayExits++;}
    else if(z?.action==="reduce"&&!p.partial&&p.qty>=2&&b[4]>p.entry*(1+costRate)){
      // One half-position exit maximum; execute next open, not observation close.
      if(next&&next[1]>b[4]*.905){
       const qty=Math.floor(p.qty/2),proceeds=qty*next[1]*(1-cfg.slip)*(1-cfg.fee-cfg.tax);
       if(proceeds>0){p.qty-=qty;p.realized=(p.realized||0)+proceeds;cash+=proceeds;p.partial=true;partials++;
        p.stop=Math.max(p.stop,b[4]-r.trail*p.atr);}
      }else blocked++;
    }
   }
   if(!p.reason)continue;if(!b||!next||next[1]<=b[4]*.905){blocked++;continue}
   const proceeds=p.qty*next[1]*(1-cfg.slip)*(1-cfg.fee-cfg.tax);cash+=proceeds;exits.set(p.id,i);
   trades.push({id:p.id,buy:db.dates[p.day],sell:db.dates[i],pnl:proceeds+(p.realized||0)-p.cost,ret:(proceeds+(p.realized||0))/p.cost-1,reason:p.reason,days:i-p.day,kind:p.kind});positions.splice(j,1);
  }
  const gross=positions.reduce((s,p)=>s+p.qty*(q.get(p.id)?.[1]||p.mark),0),total=cash+gross;
  let planned=positions.reduce((s,p)=>s+p.qty*Math.max(0,(q.get(p.id)?.[1]||p.mark)-p.stop),0),held=new Set(positions.map(p=>p.id));
  signals+=signal?.pool?.length||0;
  for(const z of signal?.pool||[]){
   if(positions.length>=cfg.slots||cash<=0)break;
   if(held.has(z.id)||i-(exits.get(z.id)??-Infinity)<(mode==="short"?3:mode==="swing"?5:10))continue;
   const b=prev.get(z.id),n=q.get(z.id);if(!b||!n||n[1]>=b[4]*1.095||n[1]<=b[4]*.905){blocked++;continue}
   const plan=entryPlan(z,mode,n[1]);if(!plan)continue;
   const effective=plan.frac+costRate,budget=Math.min(cash,total/cfg.slots,total*r.risk/effective,Math.max(0,total*.035-planned)/effective),unit=n[1]*(1+cfg.slip)*(1+cfg.fee),qty=Math.floor(budget/unit);
   if(qty<=0)continue;const cost=qty*unit;cash-=cost;planned+=cost*effective;held.add(z.id);
   positions.push({id:z.id,day:i,qty,cost,entry:n[1],peak:n[1],mark:n[1],atr:z.raw.atr,level:z.raw.level,kind:z.raw.kind,...plan});
  }
  let grossClose=0;for(const p of positions){const b=q.get(p.id);if(b)p.mark=b[4];grossClose+=p.qty*p.mark*(1-cfg.slip)*(1-cfg.fee-cfg.tax)}
  equity.push(cash+grossClose);invested+=cash+grossClose>0?grossClose/(cash+grossClose):0;
 }
 const out=metrics(trades,equity,positions,signals,blocked,capital,invested);return overlay?{...out,partials,overlayExits}:out;
}
function attribution(trades,lookup,db){
 const groups={exit:{},setup:{},market:{},holding:{}};const idx=new Map(db.dates.map((d,i)=>[d,i]));
 function add(group,k,t){const a=groups[group][k]||={trades:0,wins:0,pnl:0,grossWin:0,grossLoss:0};a.trades++;a.wins+=Number(t.pnl>0);a.pnl+=t.pnl;if(t.pnl>0)a.grossWin+=t.pnl;else if(t.pnl<0)a.grossLoss-=t.pnl}
 for(const t of trades){const i=idx.get(t.buy),j=idx.get(t.sell),c=lookup?.[i-1]?.contexts?.get(t.id);add("exit",t.reason||"未知",t);add("setup",c?.raw?.breakout&&c?.raw?.retest?"突破＋回踩":c?.raw?.breakout?"突破":c?.raw?.retest?"回踩":t.kind||"未知",t);add("market",c?c.marketOK?"偏多":"逆勢":"未知",t);const days=j-i;add("holding",days<=3?"1–3日":days<=10?"4–10日":days<=30?"11–30日":"31日以上",t)}
 for(const group of Object.values(groups))for(const a of Object.values(group)){a.win=a.wins/a.trades;a.profitFactor=a.grossLoss?a.grossWin/a.grossLoss:null}
 return groups;
}
module.exports={RULES,raw,assess,entryPlan,simulate,attribution};
