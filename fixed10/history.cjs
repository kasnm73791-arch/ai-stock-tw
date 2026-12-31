'use strict';
// Build a compact, public, read-only history from the existing verified daily archive.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const codes=['7765','1477','6782','6416','2471','2033','9933','1476','4571','3029'];
const baseline=[
 ['2026-12-21',[567,292,338,170,98.3,68.8,59.7,390.5,200.5,171.5]],
 ['2026-12-22',[614,298,345.5,168.5,101,67.6,58.8,396.5,204,172.5]],
 ['2026-12-23',[675,290.5,359,169.5,102,67.6,59,386.5,197,164.5]],
 ['2026-12-24',[688,292,361,177,94.3,71,58.4,386.5,196,165.5]],
 ['2026-12-28',[643,289,349.5,194.5,84.9,78.1,57.6,379,195,164]],
 ['2026-12-29',[707,283,346.5,208.5,91.8,85.9,58.2,376,198.5,170.5]],
 ['2026-12-30',[777,282.5,348,220.5,100.5,79.2,58,374.5,192.5,184.5]]
];
const start=baseline[0][0],positive=n=>Number.isFinite(n)&&n>0,date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
function build(journals,latest){
 assert(date(latest?.date)&&latest.source?.actionThrough===latest.date,'Unverified official snapshot');
 const days=[];let blocked=null,prev='';
 for(const j of journals.filter(j=>j.date>=start&&j.date<=latest.date).sort((a,b)=>a.date.localeCompare(b.date))){
  assert(date(j.date)&&j.date>prev,'Duplicate/invalid journal date');prev=j.date;
  if(!Array.isArray(j.rows)||j.rows.length<800||!Array.isArray(j.actions)){blocked={date:j.date,reason:'官方資料不完整'};break;}
  // Reference factors are not a verified cash/share ledger. Do not invent adjustments.
  const hit=j.actions.filter(a=>codes.includes(a.id?.split(':')[1]));
  if(hit.length){blocked={date:j.date,reason:'固定持股公司行動待核對實際股數／股利',codes:hit.map(a=>a.id.split(':')[1])};break;}
  const quotes=codes.map(c=>{const r=j.rows.filter(r=>r[0]===c&&r[2]==='上市');return r.length===1?r[0][6]:null});
  if(!quotes.every(positive)){blocked={date:j.date,reason:'固定持股收盤缺漏'};break;}
  days.push({date:j.date,quotes});
 }
 // The original fixed history and its official 12/30 replacement must remain unchanged.
 for(const [i,[d,q]] of baseline.entries())assert(days[i]?.date===d&&JSON.stringify(days[i].quotes)===JSON.stringify(q),'Pinned fixed10 history changed: '+d);
 if(!blocked&&days.at(-1)?.date!==latest.date)blocked={date:latest.date,reason:'最新交易日封存尚缺'};
 return {schema:1,codes,start,through:days.at(-1).date,officialThrough:latest.date,blocked,days};
}
if(require.main===module){
 const root=process.argv[2]||'.',out=process.argv[3];assert(out,'Output path required');
 const dir=path.join(root,'data/research-web/journal'),read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
 const journals=fs.readdirSync(dir).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map(f=>{const j=read(path.join(dir,f));assert.equal(j.date,f.slice(0,10));return j});
 const result=build(journals,read(path.join(root,'data/research-web/latest.json')));
 fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(result)+'\n');console.log('Fixed10 archive',result.through,result.days.length,'sessions',result.blocked?.reason||'verified');
}
module.exports={build,codes,baseline};
