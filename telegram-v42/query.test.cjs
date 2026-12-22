'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('./state.cjs'),Q=require('./query.cjs'),V41=require('../telegram-v41/notify.cjs');
const DAY='2026-12-21',NOW=Date.parse('2026-12-21T12:00:00Z'),CODE='4763',ID='上市:'+CODE;
const TOKEN='12345:abcdefghijklmnopqrstuvwxyz123456789',CHAT='1234567',ENV={TELEGRAM_BOT_TOKEN:TOKEN,TELEGRAM_CHAT_ID:CHAT,TELEGRAM_WATCHLIST:CODE+':swing'};
function data(date=DAY){
  const signal={id:ID,name:'測試股',p:100,stage:'watch',score:90,officialRisk:'green',proxyRisk:'green',pending:false,liquid:true,factors:{fund:true,relative:true},level:101};
  const e={stage:'watch',officialRisk:'green',proxyRisk:'green',entry:false,eligible:false};
  const risk={action:'hold',risk:20,hold:80,coverage:100,why:[]};
  return {
    v30:{engineVersion:30,date,complete:true,riskAsOf:date,modes:{short:{rows:[signal]},swing:{rows:[]}}},
    v33:{engineVersion:33,date,complete:true,rows:[{id:ID,name:'測試股',p:100,pending:false,entry:{short:e,swing:{...e,stage:'none'}},modes:{short:{...risk},swing:{...risk},long60:{...risk,coverage:40},long120:{...risk}}}]},
    v35:{engineVersion:35,date,complete:true,rows:[{id:ID,modes:{short:{score:null,rsScore:85},swing:{score:70,rsScore:65}}}]},
    v37:{engineVersion:37,date,complete:true,dataQuality:{officialCorporateActions:true,corporateActionStatus:{tpex_reduction:{state:'ok'}}},rows:[]}
  };
}
test('stock query uses only genuine source fields, zero is distinct from missing',()=>{
  const d=data();d.v33.rows[0].modes.short.risk=0;
  const s=Q.quote(d,DAY,CODE);assert.match(s,/上市:4763 測試股/);assert.match(s,/收盤 100 元/);assert.match(s,/評分 90\/100/);assert.match(s,/V3.5 綜合 未知/);assert.match(s,/相對強度 85\/100/);assert.match(s,/賣出風險 0\/100/);assert.match(s,/賣出風險 未知｜資料覆蓋 40%/);assert.match(s,/起漲推播門檻：短線觀察/);
});
test('future, incomplete, stale and mismatched source data fail closed for confirmation',()=>{
  assert.match(Q.quote(data('2026-12-22'),DAY,CODE),/暫停/);
  const stale=data('2026-12-18');assert.match(Q.quote(stale,DAY,CODE),/非今日/);
  const d=data();d.v35.date='2026-12-18';d.v37.dataQuality.officialCorporateActions=false;
  const s=Q.quote(d,DAY,CODE);assert.match(s,/暫不判定/);assert.doesNotMatch(s,/相對強度 85/);assert.match(Q.top(d,DAY),/暫停/);
  d.v33.complete=false;assert.match(Q.quote(d,DAY,CODE),/暫停/);
});
test('top ranks actual qualifying rows, never forces picks',()=>{
  const d=data();assert.match(Q.top(d,DAY),/上市:4763 測試股/);
  d.v30.modes.short.rows[0].officialRisk='gray';assert.match(Q.top(d,DAY),/沒有符合/);
  assert.match(Q.top(data('2026-12-18'),DAY),/非今日/);
});
test('status reports official source failure without claiming valid data',()=>{
  const d=data();d.v37.dataQuality.officialCorporateActions=false;d.v37.dataQuality.corporateActionStatus.tpex_reduction.state='error';
  assert.match(Q.status(d,DAY,[]),/tpex_reduction/);assert.match(Q.status(d,DAY,[]),/停止發送/);
});
test('watchlist initial secret, add, duplicate, remove one/all and reset',()=>{
  let s=S.empty(),d=data(),raw=CODE+':swing';
  assert.deepEqual(S.effectiveList(s,raw),[raw]);
  s=Q.command('/watch '+CODE+':short',s,raw,d,DAY).state;assert.deepEqual(s.watchlist,[CODE+':short',CODE+':swing']);
  assert.deepEqual(Q.command('/watch '+CODE+':short',s,raw,d,DAY).state.watchlist,s.watchlist);
  s=Q.command('/remove '+CODE+':short',s,raw,d,DAY).state;assert.deepEqual(s.watchlist,[raw]);
  s=Q.command('/remove '+CODE,s,raw,d,DAY).state;assert.deepEqual(s.watchlist,[]);assert.deepEqual(S.effectiveList(s,raw),[]);
  assert.match(Q.command('/list',s,raw,d,DAY).text,/沒有賣出監控/);
  s=Q.command('/resetwatch',s,raw,d,DAY).state;assert.deepEqual(S.effectiveList(s,raw),[raw]);
  assert.match(Q.command('/watch 9999',s,raw,d,DAY).text,/未找到/);
});
test('invalid watchlist is not accepted or logged',()=>{
  assert.throws(()=>S.parseList('bad secret content'),e=>!e.message.includes('bad secret content'));
  assert.throws(()=>S.check({...S.empty(),watchlist:['9999:buy']}));
  assert.throws(()=>S.parseList(Array.from({length:51},(_,i)=>String(1000+i)).join(',')),/50/);
});
test('private state encryption randomized, authenticates tampering and wrong token',()=>{
  const s={...S.empty(),watchlist:[CODE+':swing'],offset:123,lastSeen:NOW};
  const key=S.key(TOKEN,CHAT),a=S.seal(s,key),b=S.seal(s,key);
  assert.notEqual(a.body,b.body);assert.doesNotMatch(JSON.stringify(a),/4763:swing|watchlist|1234567|abcdefghijklmnopqrstuvwxyz/);
  assert.deepEqual(S.unseal(a,key),s);
  const raw=Buffer.from(a.body,'base64');raw[0]^=1;assert.throws(()=>S.unseal({...a,body:raw.toString('base64')},key),/無法解密/);
  assert.throws(()=>S.unseal(a,S.key(TOKEN+'X',CHAT)),/無法解密/);
});
function update(id,chat=CHAT,text=CODE,delta=0,type='private',from=chat){return {update_id:id,message:{chat:{id:Number(chat),type},from:{id:Number(from),is_bot:false},text,date:NOW/1000+delta}};}
test('only configured owner in a recent private chat can trigger commands',()=>{
  assert.equal(Q.isOwner(update(1),CHAT,NOW),true);
  for(const u of [update(1,'7654321'),update(2,CHAT,CODE,0,'group'),update(3,CHAT,CODE,-3601),update(4,CHAT,CODE,61),update(5,CHAT,CODE,0,'private','7654321')])assert.equal(Q.isOwner(u,CHAT,NOW),false);
});
test('poll persists before reply, unauthorized and duplicate updates ignored, cursor acked',async()=>{
  const calls=[],saved=[];const store={state:S.empty(),save(s){saved.push(s);this.state=s;}};
  const api=async(method,body)=>{calls.push({method,body});if(method==='getUpdates')return body.offset?[]:[update(1,'7654321','/watch '+CODE),update(2,CHAT,'/watch '+CODE+':short'),update(2,CHAT,'/remove '+CODE),update(3,CHAT,'/list')];assert.equal(saved.length,1);return {};};
  const result=await Q.poll({api,store,chat:CHAT,raw:ENV.TELEGRAM_WATCHLIST,data:data(),now:NOW,pause:async()=>{}});
  assert.deepEqual(result,{received:4,replied:2});assert.deepEqual(store.state.watchlist,[CODE+':short',CODE+':swing']);
  assert.equal(store.state.offset,4);assert.equal(calls.filter(c=>c.method==='sendMessage').length,2);
  assert(calls.filter(c=>c.method==='sendMessage').every(c=>c.body.chat_id===CHAT));
  assert.equal(calls.at(-1).body.offset,4);
  assert.deepEqual(await Q.poll({api,store,chat:CHAT,raw:ENV.TELEGRAM_WATCHLIST,data:data(),now:NOW,pause:async()=>{}}),{received:0,replied:0});
});
test('reserved cursor survives Telegram error, no duplicate response after rerun',async()=>{
  let attempts=0;const store={state:S.empty(),save(s){this.state=s;}};
  const api=async(method,body)=>{if(method==='getUpdates')return body.offset?[]:[update(8)];attempts++;throw Error('ambiguous');};
  await assert.rejects(Q.poll({api,store,chat:CHAT,data:data(),now:NOW}),/ambiguous/);
  assert.equal(store.state.offset,9);await Q.poll({api,store,chat:CHAT,data:data(),now:NOW});assert.equal(attempts,1);
});
test('Git state remains encrypted on independent branch, V4.1 reads same effective watchlist and rejects conflicting state writes',()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
  const cwd=process.cwd(),parent=fs.mkdtempSync(path.join(os.tmpdir(),'v42-state-'));
  const git=(args,dir=parent)=>execFileSync('git',args,{cwd:dir,stdio:'pipe',encoding:'utf8'}).trim();
  try{
    git(['init','--bare','remote.git']);git(['init','work']);const work=path.join(parent,'work');git(['remote','add','origin',path.join(parent,'remote.git')],work);process.chdir(work);
    assert.deepEqual(S.watchlistForAlerts(ENV),[{code:CODE,mode:'swing'}]);
    const one=S.open(ENV),two=S.open(ENV),state={...S.empty(),watchlist:[CODE+':short'],offset:3,lastSeen:NOW};
    one.save(state);assert.deepEqual(S.open(ENV).state,state);assert.deepEqual(S.watchlistForAlerts(ENV),[{code:CODE,mode:'short'}]);
    assert.throws(()=>two.save({...state,offset:4}),/Git 操作失敗/);
    const payload=git(['--git-dir='+path.join(parent,'remote.git'),'show','refs/heads/telegram-v42-state:private-state.json']);
    assert.doesNotMatch(payload,/4763:short|watchlist|1234567|abcdefghijklmnopqrstuvwxyz/);
    assert.throws(()=>S.open({...ENV,TELEGRAM_BOT_TOKEN:TOKEN+'A'}),/無法解密/);
    one.save({...state,watchlist:[]});assert.deepEqual(S.watchlistForAlerts(ENV),[]);
  }finally{process.chdir(cwd);fs.rmSync(parent,{recursive:true,force:true});}
});

test('market labels reflect the verified stock ID and never guess from code',()=>{
  const d=data();const r=d.v33.rows[0];r.id='上櫃:'+CODE;
  assert.match(Q.quote(d,DAY,CODE),/上櫃:4763 測試股/);
  r.id='未知:'+CODE;assert.match(Q.quote(d,DAY,CODE),/未在已驗證/);
});
