'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),snapshot=JSON.parse(fs.readFileSync(path.join(root,'data/research-web/latest.json'))),ref=require('./engine/research/v53-dual-mode/summary.json');
const groups=['A','B','C','D','E'];
assert(snapshot.v53&&!snapshot.v53Error,'V5.3 data');
for(const g of groups){
 const a=snapshot.v53.ranks[g];assert(a.length<=10&&a.length>0);assert.equal(new Set(a.map(x=>x.id)).size,a.length);
 if(snapshot.date===ref.periods.full.to){
  assert.deepEqual(a.map(x=>x.id),ref.latestHistorical[g].map(x=>x.id));
  a.forEach((x,i)=>{assert.equal(x.eligible,ref.latestHistorical[g][i].eligible);assert(Math.abs(x.stop-ref.latestHistorical[g][i].indicativeStop)<1e-8)})
 }
}
assert.equal(snapshot.v53.backtest.rows.length,80);
assert.equal(snapshot.v53.marketFit.rows.length,40);
assert.equal(snapshot.v53.marketFit.fits.length,8);
const html=fs.readFileSync(path.join(root,'research.html'),'utf8'),home=fs.readFileSync(path.join(root,'index.html'),'utf8');
for(const id of ['tab37','tab36','tab35','tab34','tab33','tab32'])assert(new RegExp('<button[^>]*id="'+id+'"[^>]*hidden').test(home),id);
for(const id of ['tab40','tab39','tab38','tab37m','tab31','tab30'])assert(new RegExp('<button[^>]*id="'+id+'"(?![^>]*hidden)').test(home),id);
const ids=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>[x[1],new Node()]));
function Node(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.events={};this.value='';this.textContent='';this.append=(...x)=>this.children.push(...x);this.replaceChildren=(...x)=>this.children=x;this.setAttribute=(k,v)=>this.attrs[k]=v;this.addEventListener=(k,f)=>this.events[k]=f;this.querySelectorAll=()=>this.children.filter(x=>x.tag==='button')}
ids.group.value='E';ids.period.value='full';ids.horizon.value='60';ids.cost.value='base';
const buttons=['V5.3','V4.9','V5.1','V5.2'].map(v=>{let b=new Node('button');b.dataset.v=v;return b});
const context={document:{getElementById:id=>{assert(ids[id],'Missing element '+id);return ids[id]},querySelectorAll:()=>buttons,createElement:t=>new Node(t),createDocumentFragment:()=>new Node('fragment')},fetch:async p=>({ok:true,json:async()=>p.includes('latest.json')?snapshot:p.includes('status.json')?{ok:true,date:snapshot.date}:{date:snapshot.date}}),console};
function count(node,t){return +(node.tag===t)+node.children.reduce((n,x)=>n+count(x,t),0)}
(async()=>{
 vm.runInNewContext(fs.readFileSync(path.join(root,'research-web.js'),'utf8'),context);
 await new Promise(r=>setTimeout(r,15));
 for(const b of ids.groupButtons.children){b.events.click();assert.match(ids.ranktitle.textContent,new RegExp(b.dataset.g+' 組'));assert.equal(count(ids.ranks,'article'),snapshot.v53.ranks[b.dataset.g].length)}
 assert.equal(count(ids.backtest,'tr'),7);assert.equal(count(ids.marketFit,'tr'),6);
 ids.cost.value='slip2';ids.cost.events.change();assert.equal(count(ids.backtest,'tr'),6);
 for(const b of buttons){b.events.click();assert.equal(count(ids.ranks,'article'),b.dataset.v==='V5.3'?snapshot.v53.ranks[ids.group.value].length:snapshot.versions[b.dataset.v].length)}
 console.log('V5.3 exact baseline rank, five group UI interaction, historical comparison, old versions and six home controls verified');
})().catch(e=>{console.error(e);process.exitCode=1});
