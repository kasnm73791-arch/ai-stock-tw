'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const C=require('./corporate.cjs'),S=require('./sim.cjs');
const args=process.argv.slice(2),arg=(flag,def)=>{const n=args.indexOf(flag);return n<0?def:args[n+1]};
const repo=path.resolve(arg('--repo',path.join(__dirname,'../..')));
const actionsPath=path.resolve(arg('--actions',path.join(repo,'data/v37/actions.json')));
const out=path.resolve(arg('--out',path.join(__dirname,'results')));
if(!out.startsWith(path.resolve(__dirname) + path.sep))throw Error('Output must stay under research/v40-actions');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const base=read(path.join(repo,'data/v40/backtest.json')),actionsDoc=read(actionsPath),terms=read(path.resolve(arg('--terms',path.join(__dirname,'terms.json'))));
const old=require(path.join(repo,'compare_v40.cjs')),M=require(path.join(repo,'momentum_v37.cjs'));
const actions=C.prepare(actionsDoc,terms);
const raw={},dir=path.join(repo,'data/v12/quotes');
for(const f of fs.readdirSync(dir).sort())if(/^\d{4}-\d{2}\.json$/.test(f))Object.assign(raw,read(path.join(dir,f)));
const closed=new Set(read(path.join(repo,'data/v12/progress.json')).closed||[]),dates=[];
for(let dt=new Date(base.actualEnd+'T00:00:00Z');dates.length<base.days+base.warmup;dt.setUTCDate(dt.getUTCDate()-1)){
 const d=dt.toISOString().slice(0,10);if([0,6].includes(dt.getUTCDay()))continue;
 if(raw[d])dates.push(d);else if(!closed.has(d))throw Error('Gap in quote calendar '+d);
}
dates.reverse();const validRow=r=>Array.isArray(r)&&r.length===8&&typeof r[0]==='string'&&/^[1-9]\d{3}$/.test(r[0])&&typeof r[1]==='string'&&['上市','上櫃'].includes(r[2])&&r.slice(3).every(Number.isFinite)&&r[7]>0&&r[5]>0&&r[5]<=Math.min(r[3],r[6])&&r[4]>=Math.max(r[3],r[6]);
const names=new Map();
const quotes=dates.map((d,i)=>{const q=new Map();for(const r of raw[d])if(validRow(r)){const [code,name,m,o,h,l,c,v]=r,id=m+':'+code;if(!q.has(id)){q.set(id,[i,o,h,l,c,v]);if(name)names.set(id,name)}}return q});
const db={dates,quotes,actions},lo=dates.indexOf(base.actualFrom),hi=dates.indexOf(base.actualEnd),cut=dates.indexOf(base.split);
assert.equal(lo,base.warmup);assert.equal(hi-lo+1,base.days);assert.ok(cut>lo&&cut<=hi);
assert.ok(actions.start<=base.actualFrom&&actions.end>=base.actualEnd,'Action coverage incomplete inside evaluation');
let noCalendar=[];for(const [d,list] of [...actions.byDate])if(d>=dates[0]&&d<=dates.at(-1)&&!dates.includes(d)){
 const next=dates.find(x=>x>d);if(!next)throw Error('Event date after calendar '+d);
 const later=actions.byDate.get(next)||new Map();
 for(const [id,e] of list){if(later.has(id))throw Error('Overlapping events when shifting '+e.key);later.set(id,e)}
 actions.byDate.delete(d);actions.byDate.set(next,later);noCalendar.push({sourceDate:d,effectiveSession:next,count:list.size});
}
console.log('Scanning baseline',dates.length);const before=old.scan(quotes);
console.log('Scanning point-in-time adjusted');const after=C.scan(db);
const periods={short:5,swing:15,long60:60,long120:120},groups=['A','B','C','D','E'],metrics=['trades','win','payoffRatio','pnl','cagr','dd','meanInvested','open'];
const summary=z=>Object.fromEntries([...metrics,'entries','blocked','stale'].map(k=>[k,z[k]]));
let maxBaselineDiff=0,checks=0,rows=[],unresolvedEvents=new Map(),heldEvents=new Map();const eps=1e-7;
for(const [period,h] of Object.entries(periods))for(const [range,start] of [['full',lo],['test',cut]])for(const [cost,mult] of [['groups',1],['stress',2]])for(const group of groups){
 const cfg={...base.assumptions,slip:base.assumptions.slip*mult};
 const a=M.measure(old.simulate(db,before,start,hi,h,cfg,group),dates[start],dates[hi],true);
 const expected=base.strategies[period][range][cost][group];
 for(const k of metrics){const av=a[k],ev=expected[k];if(av===ev){checks++;continue}if(!Number.isFinite(av)||!Number.isFinite(ev)||Math.abs(av-ev)>eps)throw Error('Baseline differs from published V4.0 '+[period,range,cost,group,k,av,ev].join('/'));maxBaselineDiff=Math.max(maxBaselineDiff,Math.abs(av-ev));checks++}
 const b=M.measure(S.simulate(db,after,start,hi,h,cfg,group,(args.includes('--proxy')?'proxy':'strict')),dates[start],dates[hi],true);
 const label=[period,range,cost,group].join('/');
 for(const e of b.events){const key=e.key;if(!heldEvents.has(key))heldEvents.set(key,{...actions.byKey.get(key),runs:[]});heldEvents.get(key).runs.push(label);if(e.proxy)unresolvedEvents.set(key,heldEvents.get(key))}
 const status=b.unresolved.length?'proxyTerms':b.jumps.length?'unexplainedJump':'conditionalSettlement';
 rows.push({period,horizon:h,range,cost,group,status,before:summary(a),after:summary(b),delta:Object.fromEntries(metrics.map(k=>[k,Number.isFinite(a[k])&&Number.isFinite(b[k])?b[k]-a[k]:null])),eventCount:b.events.length,unresolved:b.unresolved,receivable:b.receivable,jumps:b.jumps,oldJumps:a.jumps,events:b.events});
}
const rank=dates.map((date,i)=>{let a=before[i],b=after[i];let old=a.picks.map(x=>x.id),now=b.picks.map(x=>x.id);return {date,oldTotal:a.total,newTotal:b.total,oldBreadth:a.breadth,newBreadth:b.breadth,overlap:old.filter(id=>now.includes(id)).length,old:old.map((id,j)=>({rank:j+1,id,name:names.get(id)||null,...a.picks[j]})),new:now.map((id,j)=>({rank:j+1,id,name:names.get(id)||null,...b.picks[j]}))}});
const hashed=p=>crypto.createHash('sha1').update(Buffer.from('blob '+fs.statSync(p).size+'\0')).update(fs.readFileSync(p)).digest('hex');
const result={mode:args.includes('--proxy')?'proxy':'strict-unknown-held-terms',researchOnly:true,formalDeployment:false,actualFrom:base.actualFrom,actualEnd:base.actualEnd,days:base.days,warmup:base.warmup,warmupStart:dates[0],actionCoverage:[actions.start,actions.end],sourceRows:actionsDoc.rows.length,stockEvents:actions.counts,nonTradingEventMapping:noCalendar,baselineVerified:{checks,maxBaselineDiff},assumptions:base.assumptions,capital:base.capital,checksums:{actions:hashed(actionsPath),compare:hashed(path.join(repo,'compare_v40.cjs')),backtest_v31:hashed(path.join(repo,'backtest_v31.cjs')),published:hashed(path.join(repo,'data/v40/backtest.json'))},rankSummary:{days:base.days,changedTop10:rank.slice(lo).filter(r=>r.overlap!==10).length,changedOrder:rank.slice(lo).filter(r=>r.old.map(p=>p.id).join()!==r.new.map(p=>p.id).join()).length,meanOverlap:rank.slice(lo).reduce((a,r)=>a+r.overlap,0)/base.days,last:rank.at(-1)},unresolvedEvents:[...unresolvedEvents.values()],heldEvents:[...heldEvents.values()],rows};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'comparison.json'),JSON.stringify(result,null,2)+'\n');fs.writeFileSync(path.join(out,'rankings.json'),JSON.stringify(rank.slice(lo))+'\n');
const fields=['period','horizon','range','cost','group','status',...metrics.flatMap(k=>['before_'+k,'after_'+k,'delta_'+k]),'eventCount','unresolvedCount','receivable'];
const csv=[fields.join(',')];for(const r of rows)csv.push([r.period,r.horizon,r.range,r.cost,r.group,r.status,...metrics.flatMap(k=>[r.before[k],r.after[k],r.delta[k]]),r.eventCount,r.unresolved.length,r.receivable].map(v=>v??'').join(','));
fs.writeFileSync(path.join(out,'comparison.csv'),csv.join('\n')+'\n');
const ranks=['date,version,rank,id,momentum,raw_close,turnover,volatility'];for(const r of rank.slice(lo))for(const version of ['old','new'])for(const p of r[version])ranks.push([r.date,version,p.rank,p.id,p.mom,p.p,p.turn,p.vol].join(','));
fs.writeFileSync(path.join(out,'rankings.csv'),ranks.join('\n')+'\n');
const compact={...result,rows:rows.map(({events,...r})=>({...r,eventKeys:events.map(e=>e.key)}))};
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(compact)+'\n');
const daily=['date,old_breadth,new_breadth,old_eligible_history,new_eligible_history,overlap,old_top10,new_top10'];
for(const r of rank.slice(lo))daily.push([r.date,r.oldBreadth,r.newBreadth,r.oldTotal,r.newTotal,r.overlap,r.old.map(x=>x.id).join(';'),r.new.map(x=>x.id).join(';')].join(','));
fs.writeFileSync(path.join(out,'daily-top10.csv'),daily.join('\n')+'\n');
console.log(JSON.stringify({baseline:result.baselineVerified,counts:actions.counts,rankSummary:{...result.rankSummary,last:undefined},unresolvedEvents:result.unresolvedEvents},null,2));
