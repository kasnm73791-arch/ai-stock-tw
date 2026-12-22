'use strict';
// Isolated V4.0 entry-gate experiment; no production writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const V40=require('../../compare_v40.cjs'),{simulate}=require('./simulator.cjs');
const root=path.resolve(__dirname,'../..'),base=JSON.parse(fs.readFileSync(path.join(root,'data/v40/backtest.json')));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p)));
const raw=Object.assign({},...fs.readdirSync(path.join(root,'data/v12/quotes')).filter(f=>/^\d{4}-\d{2}\.json$/.test(f)).sort().map(f=>read('data/v12/quotes/'+f)));
const closed=new Set(read('data/v12/progress.json').closed||[]);
const dates=[];for(let d=new Date(base.actualEnd+'T00:00:00Z'),j=0;j<1300;j++,d.setUTCDate(d.getUTCDate()-1)){const key=d.toISOString().slice(0,10);if([0,6].includes(d.getUTCDay()))continue;if(raw[key])dates.push(key);else if(!closed.has(key))break;}dates.reverse();dates.splice(0,Math.max(0,dates.length-base.days-base.warmup));
const quotes=dates.map((d,i)=>{let q=new Map();for(const r of raw[d]){if(r.length<8||!r.slice(3,8).every(Number.isFinite)||!r.slice(3,7).every(x=>x>0)||r[7]<0)continue;const id=r[2]+':'+r[0];if(!q.has(id))q.set(id,[i,...r.slice(3,8)]);}return q;});
const db={dates,quotes},lo=dates.indexOf(base.actualFrom),cut=dates.indexOf(base.split),hi=dates.length-1;
assert.equal(hi-lo+1,base.days);assert.equal(dates[hi],base.actualEnd);
const s=V40.scan(quotes);
const {feature,policies}=require('./policy.cjs');
const features=s.map((z,i)=>z.picks.map(x=>feature(quotes,i,x.id)));
const variants=Object.fromEntries(Object.entries(policies).map(([k,gate])=>[k,s.map((z,i)=>({...z,picks:z.picks.map((x,j)=>({...x,entryOK:!!gate(features[i][j])}))}))]));
variants.pullbackWait10=variants.pullback;variants.bothWait10=variants.both;
// Wait variants permit entries only during the first ten sessions, among the frozen rotation roster still in today's top ten.
const cfg=base.assumptions,rows=[];
const fields=['pnl','dd','trades','win','payoffRatio','meanInvested','open','entries'];
const pick=z=>Object.fromEntries(fields.map(k=>[k,z[k]]));
for(const [mode,n] of Object.entries({short:5,swing:15,long60:60,long120:120})){
 for(const [period,start] of [['full',lo],['recent',cut]])for(const cost of [1,2])for(const group of ['A','B','C','D','E']){
 const baseline=base.strategies[mode][period==='full'?'full':'test'][cost===1?'groups':'stress'][group];
 for(const [policy,signals] of Object.entries(variants)){
 const z=simulate(db,signals,start,hi,n,{...cfg,slip:cost*cfg.slip},group,policy.endsWith('Wait10')?10:0);
 if(policy==='original')for(const k of fields){assert.ok(z[k]===baseline[k]||Math.abs(z[k]-baseline[k])<1e-7,[mode,period,cost,group,k,z[k],baseline[k]].join(' '));}
 const years=(Date.parse(dates[hi])-Date.parse(dates[start]))/864e5/365.25;
 rows.push({mode,period,cost,group,policy,...pick(z),cagr:(1+z.pnl/1e6)**(1/years)-1,entryWindow:policy.endsWith('Wait10')?10:1,eligibleAtRotation:signals.slice(start-1,hi).filter((_,i)=>i%n===0).reduce((v,z)=>v+z.picks.filter(x=>x.entryOK).length,0),reasons:z.reasons});
 }
 }
}
// Prefix check: no signal may change when later quotes are removed.
for(const i of [cut-1,hi-60])for(const x of s[i].picks)assert.deepEqual(feature(quotes,i,x.id),feature(quotes.slice(0,i+1),i,x.id));
const out={scope:'historical exploratory entry-only research; original raw-price execution, not production',inputCommit:'a3586f2fb3037640817fdde7adc538cd2790be99',from:dates[lo],to:dates[hi],recentFrom:dates[cut],days:base.days,capital:1e6,assumptions:cfg,rows};
const dest=process.argv[2];if(!dest)throw Error('Specify new output filename');fs.writeFileSync(dest,JSON.stringify(out,null,2)+'\n',{flag:'wx'});console.log(rows.length,'rows; original and prefix checks passed');

