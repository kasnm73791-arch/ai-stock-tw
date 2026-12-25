'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const S=require('./engine/research/v60-five-regimes/strategy.cjs'),U=require('./engine/research/v61-loss-fuse/simulator.cjs'),G=require('./engine/research/v62-bear-reentry/reentry.cjs');
const config=require('./v62-config.json'),fixedIndex=require('./v62-index.json'),fixedChoices=require('./v62-choices.json');
const START='2026-01-15',BASE_END='2026-12-18',FORWARD_AFTER='2026-12-23',CAPITAL=1e6;
// Proposed 12/25 cutover (holiday): 12/24 close may be used only for future signals; never revise a completed trade or sealed decision.
const LISTED_FROM_SIGNAL='2026-12-24';
const NAMES={strong:'強勢牛市',mild:'溫和牛市',range:'震盪整理',weak:'弱勢熊市',extreme:'極端熊市',unknown:'資料不足'};
const key=d=>d.slice(0,7),goodDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function sha(s){return crypto.createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');}
function validateFlow(v){
 if(!v||typeof v!=='object')return null;let result={};
 for(const m of ['上市','上櫃']){const r=v[m];if(!r||typeof r!=='object')return null;const entries=Object.entries(r).filter(([k,x])=>/^\d{4}$/.test(k)&&Array.isArray(x)&&x.length===5&&x.every(n=>[-1,0,1].includes(n)));if(entries.length<100)return null;result[m]=Object.fromEntries(entries.sort((a,b)=>a[0].localeCompare(b[0])));}
 return result;
}
function inputs({root,dates,marketReport,indexCache,chipSource,journal,fixedChips}){
 const flat=Object.assign({},...Object.values(fixedIndex)),live=Object.assign({},...Object.values(indexCache)),last=dates.at(-1);
 assert(marketReport?.ok===true&&marketReport.latest?.date===last&&live[last]===marketReport.latest.close,'官方指數與股票盤後資料未同步');
 // Historical dates are held fixed and any overlapping official revision must be reviewed.
 for(const [d,v] of Object.entries(flat))if(d<=BASE_END&&Object.hasOwn(live,d))assert.equal(live[d],v,'歷史指數修正 '+d);
 const index={},chips={...fixedChips},newJournal={};
 for(const [d,v] of Object.entries(flat))if(d<=BASE_END)(index[key(d)]??={})[d]=v;
 for(const d of dates.filter(d=>d>BASE_END)){
  const j=journal[d],v=j?.index??live[d];assert(Number.isFinite(v)&&v>0,'缺正式指數 '+d);
  if(j&&Object.hasOwn(live,d))assert.equal(live[d],v,'已封存指數修正 '+d);
  (index[key(d)]??={})[d]=v;
  const flow=j?j.flow:validateFlow(chipSource?.chips?.[d]);if(flow)chips[d]=flow;
  newJournal[d]={date:d,index:v,flow:flow??null};
 }
 return {index,chips,newJournal};
}
function historyFor(db,act,signals,market,cfg){
 const first=market.findIndex(x=>x.close!==null)+1,h={};
 for(const s of S.TIERS){if(s==='extreme')continue;h[s]={};
 const candidates=(S.family(s)==='bull'?S.bull:S.defense).filter(c=>!S.proxy.has(c));
 for(const c of candidates){
 const z=U.simulate(db,act,signals,S.shadow(market,c,s),first,db.hi,cfg),a=[],entries={};let prev=CAPITAL;
 for(const t of z.trace)entries[t.date]=(entries[t.date]??0)+1;
 for(let i=first;i<=db.hi;i++){const q=z.curve[i-first];a[i]={log:Math.log(q.eq/prev),entries:entries[q.date]??0,invested:q.invested};prev=q.eq;}h[s][c]=a;
 }}
 return {h,first};
}
function compute({db,act,names,cfg,index,chips,journal}){
 const {dates,hi}=db,market=S.market(dates,index),last=dates[hi],start=dates.indexOf(START),benchmarkEnd=dates.indexOf(BASE_END);
 assert(start>=1&&benchmarkEnd>=start&&market[hi].full,'市場暖機不足');
 for(let i=market.findIndex(m=>m.close!==null);i<=hi;i++)assert(market[i].close!==null,'指數交易日缺漏 '+dates[i]);
 const mixed=S.scan(db,act,market,chips,[]),{h,first}=historyFor(db,act,mixed.signals,market,cfg),base=S.choose(market,h,first,'tech'),stored=new Map(fixedChoices.map(x=>[x.date,x]));
 for(let i=first-1;i<=benchmarkEnd;i++){const p=stored.get(dates[i]);assert(p&&p.state===market[i].state&&p.raw===market[i].raw&&p.dd===market[i].dd,'V6.0 市場重現不同 '+dates[i]);assert.deepEqual(base[i],p.tech,'V6.0 選組重現不同 '+dates[i]);}
 // Rank the entire listed universe before taking Top10. Keep historical mixed policy and marks unchanged.
 const signals=mixed.signals,dist=mixed.dist;let listedDist=null;
 if(last>=LISTED_FROM_SIGNAL){
  const listed=S.scan(db,act,market,chips,[],'上市');listedDist=listed.dist;
  // Strategy-family learning on listed-only historical shadows applies to future EOD choices only.
  const lh=historyFor(db,act,listed.signals,market,cfg),lp=S.choose(market,lh.h,lh.first,'tech');
  for(let i=0;i<=hi;i++)if(dates[i]>=LISTED_FROM_SIGNAL){
   for(const g of S.GROUPS){assert(listed.signals[g][i].picks.every(x=>x.id.startsWith('上市:')),'Nonlisted signal');signals[g][i]=listed.signals[g][i];}
   // Retain the already-sealed 12/24 policy & gating inputs; only its future candidates are changed.
   if(dates[i]>LISTED_FROM_SIGNAL){dist[i]=listed.dist[i];base[i]=lp[i];}
  }
 }
 const paperCache=new Map,shadowFor=(i,horizon)=>{
  const k=i+'|'+horizon; if(i>hi)return {curve:[],ledger:[],jumps:[]};
  if(!paperCache.has(k)){paperCache.set(k,U.simulate(db,act,signals,market.map(()=>({state:'bear',group:'PULLBACK',horizon,cap:.20})),i,hi,cfg));}return paperCache.get(k);
 };
 const gov=G.create(market,dates,start,{window:'calendar',threshold:.5,horizon:10,shadowFor}),eff=[];
 const adapt={events:gov.events,daily:gov.daily,at(i,eq,curve,p){let z=gov.at(i,eq,curve,p);
 // Data coverage safety only for forward flow-based decisions; missing signs are not zero.
 if(dates[i-1]>BASE_END&&['FLOW','BULL_FLOW','STABLE'].includes(z.group)&&dist[i-1].flowCovered<.6*dist[i-1].eligible)z={...z,state:'bear',group:'E',horizon:1,cap:0,reason:'法人資料覆蓋不足，暫停新增候選'};
 eff[i-1]=z;return z;}};
 const ref=U.simulate(db,act,signals,base,start,hi,cfg,adapt);
 assert(ref.trace.filter(t=>t.signalDate>=LISTED_FROM_SIGNAL).every(t=>t.id.startsWith('上市:')),'Nonlisted forward entry');
 const match=ref.curve[benchmarkEnd-start];assert(Math.abs(match.eq-config.benchmarkEquity)<1e-6,'V6.2 歷史重現不同');
 // Calculate the next-session policy from the final completed close, with no fictitious trade date or trade.
 const d=adapt.at(hi+1,ref.curve.at(-1).eq,ref.curve,base[hi]),g=gov.daily.at(-1),m=market[hi],rank=signals[d.group][hi].picks;
 const futureStart=dates.findIndex(x=>x>FORWARD_AFTER);
 const sim=futureStart>=0?U.simulate(db,act,signals,eff,futureStart,hi,cfg):null;
 assert(!sim||sim.trace.filter(t=>t.signalDate>=LISTED_FROM_SIGNAL).every(t=>t.id.startsWith('上市:')),'Nonlisted paper entry');
 const summarized=sim?{pnl:sim.pnl,equity:CAPITAL+sim.pnl,dd:sim.dd,trades:sim.trades,win:sim.win,open:sim.open,entries:sim.entries,unresolved:sim.ledger.filter(e=>!['verified','announcedTerms','declinedSubscription'].includes(e.quality)||(e.cashClaim>0&&!e.payDate)||e.fractionalDiscarded>1e-8).length,jumps:sim.jumps.length,curve:sim.curve.map(q=>({date:q.date,equity:q.eq,invested:q.invested,open:q.open,group:q.group}))}:{pnl:0,equity:CAPITAL,dd:0,trades:0,win:null,open:0,entries:0,unresolved:0,jumps:0,curve:[]};
 const events=gov.events.map(({nextSession,...e})=>e);
 const rows=rank.map((x,j)=>{const p=x.p,defensive=d.state!=='bull',stop=p-Math.max((defensive?.02:.03)*p,Math.min((defensive?.05:.12)*p,(defensive?1.5:2)*x.atr));return {rank:j+1,id:x.id,name:names.get(x.id)||x.id,price:p,stop,take:p*(defensive?1.05:1.10),atr:x.atr,relative:x.relative,flow:x.flow?.sum??null,rsi:x.rsi};});
 assert(rows.length<=10&&(!d.cap?rows.length===0:true),'Invalid candidate count');
 if(last>=LISTED_FROM_SIGNAL)assert(rows.every(x=>x.id.startsWith('上市:')),'Nonlisted output');
 const listedActive=last>=LISTED_FROM_SIGNAL;
 const shownDist=listedActive?listedDist[hi]:dist[hi];
 const result={version:'6.2',date:last,complete:true,paperOnly:true,source:{...(listedActive?{universe:'TWSE',scopeSignalFrom:LISTED_FROM_SIGNAL}:{}),quotes:db.quotes[hi].size,eligible:shownDist.eligible,flowCovered:shownDist.flowCovered,indexDate:last,actionsThrough:last,benchmarkEnd:BASE_END},market:{state:m.state,label:NAMES[m.state],raw:m.raw,close:m.close,drawdown:m.dd,ma60:m.ma60,ma240:m.ma240,confirmDays:m.streak},strategy:{group:d.group,horizon:d.horizon,cap:d.cap,reason:d.reason??base[hi].reason,locked:g.locked,recovered:g.defensive,baseGroup:base[hi].group},reference:{equity:ref.curve.at(-1).eq,rolling:g.rolling,shadow:g.shadow,source:'連續模擬風控帳戶（含部署前歷史模擬）',lastEvent:events.at(-1)??null},paper:{authorizedAfter:FORWARD_AFTER,start:futureStart>=0?dates[futureStart]:null,...summarized},events:events.filter(e=>e.signalDate>=FORWARD_AFTER),ranks:rows,historical:config.historical};
 // Persist EOD decisions/marks from all already archived forward sessions; refuse to overwrite.
 const records={};
 for(let i=benchmarkEnd+1;i<=hi;i++){const date=dates[i],q=journal[date],r=ref.curve[i-start],decision=eff[i],day=gov.daily[i-start+1],p=sim?.curve.find(x=>x.date===date);
 assert(q&&decision&&day&&day.signalDate===date,'Incomplete ledger '+date);
 records[date]={...q,policy:decision,locked:day.locked,recovered:day.defensive,referenceEquity:r.eq,forwardEquity:p?.eq??null};
 }
 return {result,records};
}
function generate({root,db,act,names,cfg,write}){
 const out=path.join(root,'data/v62'),readRoot=p=>read(path.join(root,p));
 try{
 const fixedChips={};for(const [p,h] of Object.entries(config.chipBlobs)){const s=fs.readFileSync(path.join(root,p),'utf8');assert.equal(sha(s),h,'歷史籌碼指紋不符 '+p);Object.assign(fixedChips,JSON.parse(s));}
 const journal={};const jdir=path.join(out,'journal');if(fs.existsSync(jdir))for(const f of fs.readdirSync(jdir).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x))){const j=read(path.join(jdir,f));assert(j.date===f.slice(0,10),'journal date');journal[j.date]=j;}
 const marketReport=readRoot('data/research-web/market.json'),indexCache=readRoot('data/research-web/market-index-cache.json');let chipSource=null;try{chipSource=readRoot('data/v10/chips.json');}catch{}
 const i=inputs({root,dates:db.dates,marketReport,indexCache,chipSource,journal,fixedChips}),{result,records}=compute({db,act,names,cfg,index:i.index,chips:i.chips,journal:i.newJournal});
 for(const [d,r] of Object.entries(journal)){assert(records[d],'股價來源日期倒退 '+d);assert.deepEqual(records[d],r,'已封存決策或淨值異動 '+d);}
 for(const [d,r] of Object.entries(records))if(!journal[d])write(path.join(jdir,d+'.json'),r);
 write(path.join(out,'latest.json'),result);write(path.join(out,'status.json'),{version:'6.2',ok:true,date:result.date,requested:db.dates[db.hi]});console.log('V6.2 verified',result.date,result.market.label,result.strategy.group,result.strategy.locked,'paper sessions',result.paper.curve.length);
 return result;
 }catch(e){write(path.join(out,'status.json'),{version:'6.2',ok:false,requested:db.dates[db.hi],reason:String(e.message).slice(0,240)});console.error('V6.2 withheld:',e.message);return null;}
}
module.exports={inputs,compute,generate,validateFlow};