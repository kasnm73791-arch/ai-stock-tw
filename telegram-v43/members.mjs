// Invitation-only trial. Member records live in private D1, never in the public repository.
export const MEMBER_CAP=5, GUEST_ALERT_CAP=16;
export const MEMBER_SCHEMA=[
 "CREATE TABLE IF NOT EXISTS v43_member(chat TEXT PRIMARY KEY,joined_ms INTEGER NOT NULL,state TEXT NOT NULL DEFAULT '',daily_date TEXT NOT NULL DEFAULT '')",
 "CREATE TABLE IF NOT EXISTS v43_invite(hash TEXT PRIMARY KEY,expires_ms INTEGER NOT NULL,claimed_by TEXT,claimed_ms INTEGER,claim_nonce TEXT)",
 "CREATE TABLE IF NOT EXISTS v43_member_watch(chat TEXT NOT NULL,code TEXT NOT NULL,mode TEXT NOT NULL,PRIMARY KEY(chat,code,mode))",
 "CREATE TABLE IF NOT EXISTS v43_member_alert(chat TEXT NOT NULL,code TEXT NOT NULL,ex TEXT NOT NULL CHECK(ex IN ('tse','otc')),side TEXT NOT NULL CHECK(side IN ('up','down')),target REAL NOT NULL CHECK(target>0),created_ms INTEGER NOT NULL,revision TEXT NOT NULL UNIQUE,hit_ms INTEGER,accepted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(chat,code,side))"
];
const q=(db,sql,...p)=>db.prepare(sql).bind(...p);
export async function member(db,chat){return q(db,'SELECT chat,joined_ms FROM v43_member WHERE chat=?',chat).first();}
export async function revoke(db,chat){
 await db.batch([q(db,'DELETE FROM v43_member WHERE chat=?',chat),q(db,'DELETE FROM v43_member_watch WHERE chat=?',chat),q(db,'DELETE FROM v43_member_alert WHERE chat=?',chat)]);
}
const hex=a=>[...new Uint8Array(a)].map(n=>n.toString(16).padStart(2,'0')).join('');
const hash=async code=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code)));
export async function inviteCommand(db,t,chat,isOwner,now){
 if(isOwner&&t==='/invite'){
  const code='invite_'+hex(crypto.getRandomValues(new Uint8Array(16)));
  await db.batch([q(db,'DELETE FROM v43_invite WHERE expires_ms<=?',now),q(db,'INSERT INTO v43_invite(hash,expires_ms) SELECT ?,? WHERE (SELECT count(*) FROM v43_member)< ? AND (SELECT count(*) FROM v43_invite WHERE claimed_by IS NULL)< ?',await hash(code),now+86400000,MEMBER_CAP,MEMBER_CAP)]);
  if(!await q(db,'SELECT hash FROM v43_invite WHERE hash=?',await hash(code)).first())return '免費測試名額或待使用邀請已滿。/members 查看名單；/cancelinvites 取消未使用邀請。';
  return '免費測試邀請｜限一人、24 小時有效。請只私下轉傳給朋友：\nhttps://t.me/AIStockAlertV41_bot?start='+code+'\n朋友點開並按 START 即可啟用。';
 }
 if(isOwner&&t==='/members'){
  const {results}=await q(db,'SELECT chat FROM v43_member ORDER BY joined_ms,chat').all();
  return '免費測試會員 '+results.length+'/'+MEMBER_CAP+' 人\n'+(results.map(r=>r.chat).join('\n')||'尚無會員')+'\n/invite 發出邀請；/revoke ID 移除會員；/cancelinvites 取消未使用邀請。';
 }
 if(isOwner&&t==='/cancelinvites'){await q(db,'DELETE FROM v43_invite WHERE claimed_by IS NULL').run();return '未使用的邀請已全部取消。';}
 if(isOwner&&/^\/revoke [1-9]\d{0,15}$/.test(t)){const id=t.split(' ')[1];if(id===chat)return '無法移除管理員。';await revoke(db,id);return '已移除該會員及其私人監控、到價提醒，停止後續推播。';}
 if(isOwner&&t==='/start')return null;
 if(!isOwner&&t==='/stop'){await revoke(db,chat);return '已退出免費測試，私人監控已清除，後續通知已停止。';}
 const m=/^\/start (invite_[a-f0-9]{32})$/.exec(t);
 if(!isOwner&&m){
  if(await member(db,chat))return '你已啟用免費測試，輸入 /top 查詢、/help 查看操作。';
  const h=await hash(m[1]),nonce=crypto.randomUUID();
  // D1 batch is transactional. A link may be claimed by exactly one chat.
  const r=await db.batch([
   q(db,'UPDATE v43_invite SET claimed_by=?,claimed_ms=?,claim_nonce=? WHERE hash=? AND expires_ms>? AND claimed_by IS NULL AND (SELECT count(*) FROM v43_member)< ?',chat,now,nonce,h,now,MEMBER_CAP),
   q(db,'INSERT OR IGNORE INTO v43_member(chat,joined_ms) SELECT ?,? WHERE EXISTS (SELECT 1 FROM v43_invite WHERE hash=? AND claimed_by=? AND claim_nonce=?)',chat,now,h,chat,nonce)
  ]);
  return r[0].meta.changes===1&&await member(db,chat)?'✅ 免費測試已啟用！你將收到自己的盤後選股、起漲與監控通知。\n/top 查看選股；/help 查看指令；/stop 退出。':'邀請無效、已使用、已過期或測試名額已滿，請向管理員索取新邀請。';
 }
 return null;
}
