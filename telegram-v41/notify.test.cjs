'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {parseWatchlist,taipei,validData,collect,emptyState,checkState,plan,batches,botApi,pair}=require('./notify.cjs');
const DAY='2026-12-21',NEXT='2026-12-22',KEY='test-key-not-a-real-secret';
const id='上市:4763';
function fixture(day=DAY){
  const row={id,name:'測試股',p:100,stage:'watch',officialRisk:'green',proxyRisk:'green',pending:false,liquid:true,score:90,factors:{fund:true,relative:true},level:101};
  const hold={action:'hold',risk:20,coverage:100,why:[]};
  return {v30:{engineVersion:30,date:day,complete:true,riskAsOf:day,modes:{short:{rows:[row]},swing:{rows:[]}}},
    v33:{engineVersion:33,date:day,complete:true,rows:[{id,name:'測試股',p:100,pending:false,modes:{short:{...hold},swing:{...hold}}}]},
    v37:{engineVersion:37,date:day,complete:true,dataQuality:{officialCorporateActions:true},rows:[]}};
}
test('Taipei dates across UTC midnight',()=>assert.equal(taipei(new Date('2026-12-20T16:05:00Z')),DAY));
test('strict private watchlist format',()=>{
  assert.deepEqual(parseWatchlist('4763:short, 2330，4763:short'),[{code:'4763',mode:'short'},{code:'2330',mode:'swing'}]);
  assert.throws(()=>parseWatchlist('2330:buy'));assert.deepEqual(parseWatchlist(''),[]);
});
test('stale, mixed, future risk date, incomplete and missing corporate-action coverage all fail closed',()=>{
  assert.equal(validData(fixture(),DAY),true);
  for(const mutate of [d=>d.v30.date='2026-12-18',d=>d.v33.complete=false,d=>d.v30.riskAsOf=NEXT,d=>d.v37.dataQuality.officialCorporateActions=false,d=>d.v37.engineVersion=40,d=>d.v33.rows=[]]){
    const d=fixture();mutate(d);assert.deepEqual(collect(d,DAY,[]),{valid:false,events:[],unknown:[]});
  }
});
test('onset from V3.0, no forced stock, no red/unknown official risk or missing relative strength',()=>{
  let d=fixture();assert.equal(collect(d,DAY,[]).events[0].level,1);
  for(const mutate of [r=>r.officialRisk='gray',r=>r.proxyRisk='yellow',r=>r.liquid=false,r=>r.factors.relative=false,r=>r.pending=true,r=>r.score=79]){
    d=fixture();mutate(d.v30.modes.short.rows[0]);assert.equal(collect(d,DAY,[]).events.length,0);
  }
});
test('confirm requires actual eligibility, V3.7 research strong takes precedence and is labeled',()=>{
  const d=fixture(),r=d.v30.modes.short.rows[0];r.stage='confirm';
  assert.equal(collect(d,DAY,[]).events.length,0);
  Object.assign(r,{v30Eligible:true,entry:true});assert.equal(collect(d,DAY,[]).events[0].level,2);
  d.v37.rows.push({id,name:'測試股',p:100,modes:{short:{tier:'strong',entry:true,researchEntry:true,officialVerified:true,officialRisk:'green',proxyRisk:'green',score:95}}});
  const c=collect(d,DAY,[]);assert.equal(c.events.length,1);assert.equal(c.events[0].level,3);assert.match(batches(c.events,DAY)[0].text,/研究/);assert.match(batches(c.events,DAY)[0].text,/上市:4763 測試股/);
});
test('sell only monitored stock and mode; conflicting onset blocked; coverage unknown suppressed',()=>{
  const d=fixture();Object.assign(d.v33.rows[0].modes.short,{action:'exit',risk:85,why:['趨勢轉弱']});
  assert.equal(collect(d,DAY,[]).events.length,0);
  assert.equal(collect(d,DAY,parseWatchlist('4763')).events.length,0);
  const watch=parseWatchlist('4763:short'),c=collect(d,DAY,watch);
  assert.equal(c.events.length,1);assert.equal(c.events[0].type,'exit');assert.equal(c.events[0].level,2);
  d.v33.rows[0].modes.short.coverage=40;assert.deepEqual(collect(d,DAY,watch).unknown,['exit:4763:short']);
});
test('same-day rerun and repeated active days are quiet; severity escalates; rearm after cleared',()=>{
  const c=collect(fixture(),DAY,[]),p=plan(c,emptyState(),DAY,KEY);
  assert.equal(p.events.length,1);assert.equal(plan(c,p.final,DAY,KEY).events.length,0);
  assert.equal(plan(collect(fixture(NEXT),NEXT,[]),p.final,NEXT,KEY).events.length,0);
  const d=fixture(NEXT);Object.assign(d.v30.modes.short.rows[0],{stage:'confirm',entry:true,v30Eligible:true});
  assert.equal(plan(collect(d,NEXT,[]),p.final,NEXT,KEY).events[0].level,2);
  const day3='2026-12-23',day4='2026-12-24';
  const cleared=plan({valid:true,events:[],unknown:[]},p.final,day3,KEY).final;
  assert.equal(plan(collect(fixture(day4),day4,[]),cleared,day4,KEY).events.length,1);
  assert.equal(plan(c,p.final,'2026-12-20',KEY),null);
});
test('unknown sell preserves state, reduce to exit escalates; secret hashes do not expose codes',()=>{
  const watch=parseWatchlist('4763:short'),d=fixture();
  Object.assign(d.v33.rows[0].modes.short,{action:'reduce',risk:65});
  const p=plan(collect(d,DAY,watch),emptyState(),DAY,KEY);
  assert.equal(p.events[0].level,1);assert.doesNotMatch(JSON.stringify(p.final),/exit:4763|測試股/);
  const d2=fixture(NEXT);Object.assign(d2.v33.rows[0].modes.short,{action:'unknown',coverage:40});
  const u=plan(collect(d2,NEXT,watch),p.final,NEXT,KEY);
  assert.deepEqual(u.final.active,p.final.active);
  Object.assign(d2.v33.rows[0].modes.short,{action:'exit',risk:90,coverage:100});
  assert.equal(plan(collect(d2,NEXT,watch),u.final,NEXT,KEY).events[0].level,2);
});
test('malformed state fails closed, unknown person never included in message',()=>{
  assert.throws(()=>checkState({version:1,date:DAY,active:{'4763':1},sent:{}}));
  assert.deepEqual(batches([],DAY),[]);
});
test('pair only exact recent challenge in unique private chat, consume update; no real API',async()=>{
  const now=Date.parse('2026-12-21T10:00:00Z'),code='SafeTestCode1234',calls=[];
  const update=(id,type,text,delta=0)=>({update_id:id,message:{chat:{id,type},text,date:now/1000+delta}});
  const api=async(m,b)=>{calls.push([m,b]);return m==='getUpdates'?[update(1,'group','/start '+code),update(2,'private','/start wrong'),update(3,'private','/start '+code,-901),update(4,'private','/start '+code)]:{};};
  await pair(api,code,now);assert.equal(calls[1][1].chat_id,4);assert.equal(calls[2][1].offset,5);
  await assert.rejects(pair(async()=>[update(4,'private','/start '+code),update(5,'private','/start '+code)],code,now),/唯一/);
});
test('Telegram request failure sanitized, no automatic retry',async()=>{
  let calls=0;
  const api=botApi('123:abcdefghijklmnopqrstuvwxyz',async()=>{calls++;throw new Error('secret token URL');});
  await assert.rejects(api('sendMessage',{}),e=>!e.message.includes('secret')&&/不自動重送/.test(e.message));assert.equal(calls,1);
});
test('deduplication state persists on independent Git branch (local bare remote)',()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'v41-state-')),cwd=process.cwd();
  const git=(args,dir=parent)=>execFileSync('git',args,{cwd:dir,stdio:'pipe',encoding:'utf8'}).trim();
  try{
    git(['init','--bare','remote.git']);
    git(['init','work']);const work=path.join(parent,'work');
    git(['remote','add','origin',path.join(parent,'remote.git')],work);
    process.chdir(work);
    const {stateStore}=require('./notify.cjs'),store=stateStore();
    assert.deepEqual(store.state,emptyState());
    const state=plan(collect(fixture(),DAY,[]),store.state,DAY,KEY).final;
    store.save(state);const loaded=stateStore();
    assert.deepEqual(loaded.state,state);
    const next={...state,date:NEXT};loaded.save(next);assert.deepEqual(stateStore().state,next);
    assert.throws(()=>store.save({...state,date:'2026-12-23'}),/Git/);
    assert.deepEqual(stateStore().state,next);
  }finally{process.chdir(cwd);fs.rmSync(parent,{recursive:true,force:true});}
});
