'use strict';
// Independent C-group alert. No orders, rankings, holding changes, or data writes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const valid=r=>Array.isArray(r)&&r.length===8&&typeof r[0]==='string'&&/^[1-9]\d{3}$/.test(r[0])&&typeof r[1]==='string'&&r[2]==='上市'&&r.slice(3).every(Number.isFinite)&&r[7]>0&&r[5]>0&&r[5]<=Math.min(r[3],r[6])&&r[4]>=Math.max(r[3],r[6]);
const sha=s=>crypto.createHash('sha1').update(s).digest('hex');
const norm=o=>JSON.stringify(Object.keys(o).sort().map(d=>[d,o[d].map(r=>r.map((v,i)=>i===1&&typeof v==='string'?'':v))])).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const rowKey=rows=>sha(JSON.stringify(rows.filter(valid).map(r=>[r[0],...r.slice(3)]).sort((a,b)=>a[0].localeCompare(b[0]))));
const taipei=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function scan(dates,raw,actions){
 const seen=new Set(),byDate=new Map();
 for(const a of actions){
  if(!/^上市:[1-9]\d{3}$/.test(a.id))continue;
  assert(/^\d{4}-\d{2}-\d{2}$/.test(a.date)&&[a.previous,a.reference,a.factor].every(x=>Number.isFinite(x)&&x>0)&&Math.abs(a.factor-a.reference/a.previous)<1e-10,'Invalid action');
  const k=a.date+'|'+a.id;assert(!seen.has(k),'Duplicate action '+k);seen.add(k);
  if(a.date<dates[0]||a.date>dates.at(-1))continue;
  const d=dates.find(x=>x>=a.date);if(!byDate.has(d))byDate.set(d,new Map);
  const m=byDate.get(d);assert(!m.has(a.id),'Ambiguous action');m.set(a.id,a.factor);
 }
 const state=new Map(),daily=[];
 for(let i=0;i<dates.length;i++){
  const d=dates[i],rows=raw[d],q=new Map(),events=byDate.get(d)||new Map();
  for(const [id,f] of events){const z=state.get(id);if(z)for(const p of z.bars)p.close*=f;}
  for(const r of rows)if(valid(r)){const id='上市:'+r[0];if(!q.has(id))q.set(id,r)}
  assert(q.size>=800,'Incomplete listed quotes '+d);
  const signals=[];let ready=0;
  for(const [id,r] of q){
   const p=r[6],v=r[7];let z=state.get(id);
   if(!z||z.last!==i-1||Math.abs(p/z.bars.at(-1).close-1)>.2){z={bars:[],widths:[],prev:null};state.set(id,z);}
   z.last=i;z.bars.push({close:p,turn:p*v});if(z.bars.length>21)z.bars.shift();
   if(z.bars.length<21)continue;
   const bs=z.bars,closes=bs.slice(1).map(x=>x.close),mid=closes.reduce((a,b)=>a+b,0)/20,sd=Math.sqrt(closes.reduce((a,b)=>a+(b-mid)**2,0)/20);
   const upper=mid+2*sd,width=4*sd/mid,avgTurn=bs.slice(0,20).reduce((a,b)=>a+b.turn,0)/20,turnRatio=avgTurn>0?p*v/avgTurn:null;
   const w=z.widths,prev=z.prev;let pct=null,sq=false;
   if(w.length>=60){const x=w.slice(-60).map(a=>a.width).sort((a,b)=>a-b);pct=x.filter(a=>a<=width).length/60;sq=width<=x[11];ready++}
   const recent=w.slice(-5).filter(a=>a.sq);
   if(prev&&recent.length&&p>upper&&prev.close<=prev.upper&&width>prev.width&&turnRatio>=1.2)
    signals.push({id,code:r[0],name:r[1],price:p,upper,width,prevWidth:prev.width,squeezePct:Math.min(...recent.map(a=>a.pct)),turnRatio,avgTurn,eligible:p>=10&&avgTurn>=3e7});
   w.push({width,pct,sq});if(w.length>65)w.shift();z.prev={width,close:p,upper};
  }
  daily.push({date:d,listed:q.size,ready,signals:signals.sort((a,b)=>a.squeezePct-b.squeezePct||b.avgTurn-a.avgTurn||a.id.localeCompare(b.id))});
 }
 return daily;
}
function loadSource(root,date){
 const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
 const s=read('data/v40-d5/status.json'),l=read('data/v40-d5/latest.json'),u=read('data/research-web/status.json'),h=read('data/v03/history.json');
 // Fail closed on stale/future data even if a scheduled run slips to another day.
 if(!s.ok||!u.ok||s.date!==date||u.date!==date||s.requested!==date||u.requested!==date||l.date!==date||!l.complete||l.source.actionsThrough!==date||!h.complete)return null;
 const dates=Object.keys(h.days).sort();assert(dates.length===160&&dates.at(-1)===date,'Incomplete or stale rolling history');
 const base=read('research-web/engine/base.json'),archive=read('research-web/engine/baseline-actions.json'),pins=read('research-web/engine/research/v49-volume-add/pins.json').quotes;
 assert(base.complete&&archive.complete&&archive.end===base.actualEnd,'Incomplete baseline actions');
 const raw={},actions=[...archive.rows],checked=new Set();
 for(const d of dates.filter(d=>d<=base.actualEnd)){
  const f='data/v12/quotes/'+d.slice(0,7)+'.json';assert(pins[f],'Unpinned quote month');
  if(!checked.has(f)){const m=read(f);for(const k of Object.keys(m))if(k>base.actualEnd)delete m[k];assert.equal(sha(norm(m)),pins[f].normalizedSha,'Pinned quote mismatch '+f);Object.assign(raw,m);checked.add(f);}
  assert(raw[d]&&rowKey(raw[d])===rowKey(h.days[d]),'Historical OHLC mismatch '+d);
 }
 const dir='data/research-web/journal';
 const journalDates=fs.readdirSync(path.join(root,dir)).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f=>f.slice(0,10)).sort();
 assert(journalDates.every(d=>d>base.actualEnd&&d<=date),'Unexpected journal date');
 // Verify all dates since base, and compare overlap with current rolling history.
 assert.deepEqual(journalDates.filter(d=>d>=dates[0]),dates.filter(d=>d>base.actualEnd),'Journal session gap');
 for(const d of journalDates){const j=read(dir+'/'+d+'.json');assert(j.date===d&&Array.isArray(j.actions)&&Array.isArray(j.rows),'Invalid journal '+d);for(const a of j.actions)assert(a.date>base.actualEnd&&a.date<=d,'Invalid journal action date');
  if(h.days[d]){assert.equal(rowKey(j.rows),rowKey(h.days[d]),'Journal/rolling OHLC mismatch '+d);raw[d]=j.rows;}
  actions.push(...j.actions);
 }
 const latest=raw[date];assert(latest,'Missing latest session');
 const q=new Map(latest.filter(valid).map(r=>['上市:'+r[0],r]));
 assert.equal(q.size,l.source.quotes,'Listed quote count differs from V4.0');
 for(const r of l.ranks){assert.equal(q.get(r.id)?.[6],r.price,'V4.0 rank price mismatch');}
 const result=scan(dates,raw,actions).at(-1);assert(result.ready>=500,'Insufficient Bollinger history');
 const rank=new Map(l.ranks.map(r=>[r.id,r.rank]));
 for(const s of result.signals)s.v40Rank=rank.get(s.id)||null;
 return {...result,method:'C-v1',historySessions:dates.length};
}
if(require.main===module){
 const root=process.argv[2]||'.',date=taipei();
 const result=loadSource(root,date);process.stdout.write(JSON.stringify(result)+'\n');
}
module.exports={scan,loadSource,valid,taipei};
