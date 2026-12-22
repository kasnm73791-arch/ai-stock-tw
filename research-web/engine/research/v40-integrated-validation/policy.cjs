'use strict';
// Independent, deterministic research-only validator. No I/O or trading here.
const POLICY=Object.freeze({fullMinTrades:30,recentMinTrades:10,windowMinTrades:5,minWindowCoverage:0.75,minPositiveWindowRatio:0.75,minCagr:0.20,maxDrawdown:0.15,windows:[{length:126,step:63},{length:252,step:63}]});
const HORIZONS={short:5,swing:15,long60:60,long120:120}, GROUPS=['A','B','C','D','E'];
function validRow(r){return Array.isArray(r)&&r.length===8&&typeof r[0]==='string'&&/^[1-9]\d{3}$/.test(r[0])&&typeof r[1]==='string'&&['上市','上櫃'].includes(r[2])&&r.slice(3).every(Number.isFinite)&&r[7]>0&&r[5]>0&&r[5]<=Math.min(r[3],r[6])&&r[4]>=Math.max(r[3],r[6]);}
function buildDb(raw,closed,base){
 if(base.engineVersion!==40||base.complete!==true||base.capital!==1e6||!Number.isInteger(base.days)||base.days<450||!Number.isInteger(base.warmup)||base.warmup<121)throw Error('Not a complete V4.0 two-year source');
 const dates=[],d=new Date(base.actualEnd+'T00:00:00Z');for(let j=0;j<1300;j++,d.setUTCDate(d.getUTCDate()-1)){const k=d.toISOString().slice(0,10);if(d.getUTCDay()===0||d.getUTCDay()===6)continue;if(Object.hasOwn(raw,k))dates.push(k);else if(!closed.has(k))break;if(dates.length===base.days+base.warmup)break;}
 dates.reverse();const lo=dates.indexOf(base.actualFrom),hi=dates.indexOf(base.actualEnd),cut=dates.indexOf(base.split);if(lo!==base.warmup||hi-lo+1!==base.days||cut<=lo||cut>hi||dates.length!==base.days+base.warmup)throw Error('Noncontiguous or mismatched source dates');
 const quotes=dates.map((d,i)=>{const q=new Map();for(const r of raw[d])if(validRow(r)){const id=r[2]+':'+r[0];if(!q.has(id))q.set(id,[i,r[3],r[4],r[5],r[6],r[7]])}if(q.size<500)throw Error('Insufficient quote universe '+d);return q});return {dates,quotes,lo,hi,cut};
}
function windows(lo,hi,length,step){if(hi-lo+1<length)return [];const end=hi-length+1,starts=[];for(let s=lo;s<=end;s+=step)starts.push(s);if(starts.at(-1)!==end)starts.push(end);return starts.map(s=>[s,s+length-1]);}
function costs(a){if(!['fee','tax','slip'].every(k=>Number.isFinite(a[k])&&a[k]>=0&&a[k]<.1)||a.slip===0)throw Error('Invalid source assumptions');return [
 {id:'base',label:'原始成本',...a}, {id:'slip2',label:'2 倍滑價',...a,slip:a.slip*2}, {id:'slip3',label:'3 倍滑價',...a,slip:a.slip*3}, {id:'slip5_fee15',label:'5 倍滑價＋1.5 倍手續費',...a,slip:a.slip*5,fee:a.fee*1.5}
];}
function compact(z,from,to,capital){const years=(Date.parse(to)-Date.parse(from))/86400000/365.25;return {from,to,entries:z.entries,trades:z.trades,win:z.win,payoffRatio:z.payoffRatio,pnl:z.pnl,return:z.pnl/capital,cagr:years>0?Math.pow(1+z.pnl/capital,1/years)-1:null,dd:z.dd,meanInvested:z.meanInvested,open:z.open,blocked:z.blocked,stale:z.stale,jumps:z.jumps.length};}
const KEYS=['entries','trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open','blocked','stale'];
function reconcile(actual,expected){if(!expected)return ['missing'];return KEYS.filter(k=>{const a=actual[k],b=expected[k];return a!==b&&!(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b)));}).concat(actual.jumps!==expected.jumps?.length?['jumps']:[]);}
function summarize(ws,p){const eligible=ws.filter(w=>w.base.trades>=p.windowMinTrades&&w.slip2.trades>=p.windowMinTrades&&w.base.jumps===0&&w.slip2.jumps===0);const pos=eligible.filter(w=>w.base.pnl>0&&w.slip2.pnl>0).length;return {total:ws.length,eligible:eligible.length,coverage:ws.length?eligible.length/ws.length:0,positive:pos,positiveRatio:eligible.length?pos/eligible.length:null,worstPnl:ws.length?Math.min(...ws.map(w=>w.base.pnl)):null,worstStressPnl:ws.length?Math.min(...ws.map(w=>w.slip2.pnl)):null,worstDD:ws.length?Math.min(...ws.flatMap(w=>[w.base.dd,w.slip2.dd])):null};}
function grade(row,p=POLICY){const fail=[],missing=[],target=[];const f=row.costs[0].full,t=row.costs[0].recent;
 if(row.mismatches.length)missing.push('原始回測重現不一致');
 if(row.costs.some(x=>x.full.jumps||x.recent.jumps)||row.rolling.some(x=>x.windows.some(w=>w.base.jumps||w.slip2.jumps)))missing.push('存在未解析價格跳變');
 if(f.trades<p.fullMinTrades)missing.push(`全期平倉未達 ${p.fullMinTrades} 筆`);
 if(t.trades<p.recentMinTrades)missing.push(`近期平倉未達 ${p.recentMinTrades} 筆`);
 for(const {label,full,recent} of row.costs){if(full.pnl<=0)fail.push(`${label}：全期非正獲利`);if(recent.pnl<=0)fail.push(`${label}：近期非正獲利`);if(full.dd< -p.maxDrawdown||recent.dd< -p.maxDrawdown)fail.push(`${label}：回撤超過 ${p.maxDrawdown*100}%`);if(full.trades<p.fullMinTrades||recent.trades<p.recentMinTrades)missing.push(`${label}：平倉樣本不足`);}
 for(const x of row.rolling){const s=x.summary;if(s.coverage<p.minWindowCoverage)missing.push(`${x.length} 日滾動有效視窗不足 ${p.minWindowCoverage*100}%`);if(s.positiveRatio!==null&&s.positiveRatio<p.minPositiveWindowRatio)fail.push(`${x.length} 日雙成本正獲利視窗不足 ${p.minPositiveWindowRatio*100}%`);if(s.worstDD!==null&&s.worstDD< -p.maxDrawdown)fail.push(`${x.length} 日最差回撤超限`);}
 if(f.cagr===null||f.cagr<p.minCagr)target.push(`全期年化未達 ${p.minCagr*100}%`);
 // Data mismatch is never a definitive strategy verdict; other known hard failures remain visible.
 const tier=row.mismatches.length?'U':fail.length?'C':missing.length?'U':target.length?'B':'A';return {tier,pass:tier==='A',fail:[...new Set(fail)],missing:[...new Set(missing)],target};}
function run(db,base,engine,provenance={}){const {dates,quotes,lo,hi,cut}=db,signals=engine.scan(quotes);if(signals.slice(lo-1,hi).some(s=>s.total<500))throw Error('Insufficient eligible universe on a signal date');const scenarios=costs(base.assumptions),rows=[];
 for(const [mode,horizon] of Object.entries(HORIZONS))for(const group of GROUPS){const simulate=(a,b,c)=>compact(engine.simulate(db,signals,a,b,horizon,c,group),dates[a],dates[b],base.capital);
  const costRows=scenarios.map(c=>({id:c.id,label:c.label,fee:c.fee,tax:c.tax,slip:c.slip,full:simulate(lo,hi,c),recent:simulate(cut,hi,c)}));
  const mismatches=[];for(const [i,key] of [[0,'groups'],[1,'stress']])for(const [period,which] of [['full','full'],['test','recent']]){const m=reconcile(costRows[i][which],base.strategies[mode][period][key][group]);if(m.length)mismatches.push({period,cost:key,fields:m});}
  const rolling=POLICY.windows.map(({length,step})=>{const ws=windows(lo,hi,length,step).map(([a,b])=>({from:dates[a],to:dates[b],base:simulate(a,b,scenarios[0]),slip2:simulate(a,b,scenarios[1])}));return {length,step,summary:summarize(ws,POLICY),windows:ws}});
  const row={mode,horizon,group,original:{pass:base.strategies[mode].full.groups[group].pass,testPass:base.strategies[mode].test.groups[group].pass,fullPnl:base.strategies[mode].full.groups[group].pnl,recentPnl:base.strategies[mode].test.groups[group].pnl},costs:costRows,mismatches,rolling};row.verdict=grade(row);rows.push(row);
 }
 return {validatorVersion:'1.0.0',engineVersion:40,scope:'V4.0 原始行情重跑；未修正公司行動、交易限制或滑價模型；研究用，不是買賣訊號',actualFrom:base.actualFrom,actualEnd:base.actualEnd,split:base.split,days:base.days,warmup:base.warmup,capital:base.capital,chipComplete:base.chipComplete,policy:POLICY,provenance,rows};}
module.exports={POLICY,HORIZONS,GROUPS,validRow,buildDb,windows,costs,compact,reconcile,summarize,grade,run};
