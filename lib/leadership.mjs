import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {hash,check} from './data.mjs';

// Held by a separate SQLite connection for the entire lifetime of the writer.
// Never steal a lock by wall clock. A suspended writer must be terminated first.
export function acquireWriter(dir,mode){
 mkdirSync(dir,{recursive:true,mode:0o700});
 const lock=new DatabaseSync(join(dir,mode+'.writer.sqlite'));
 try{
  lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
 }catch(e){
  lock.close();
  if(e.errcode===5)throw Object.assign(new Error('数据目录已有活动管理端'),{code:'WRITER_BUSY'});
  throw e;
 }
 return ()=>{if(lock.isOpen)lock.close()};
}

// Persist only session digests. Always re-check the current account revision.
export function persistentSessions(db){
 db.exec('CREATE TABLE IF NOT EXISTS ha_sessions (digest TEXT PRIMARY KEY, user TEXT, rev INTEGER, expires INTEGER)');
 const get=db.prepare('SELECT user AS id,rev,expires AS exp FROM ha_sessions WHERE digest=? AND expires>?');
 const put=db.prepare('INSERT INTO ha_sessions VALUES (?,?,?,?)');
 const remove=db.prepare('DELETE FROM ha_sessions WHERE digest=?'),expire=db.prepare('DELETE FROM ha_sessions WHERE expires<=?');
 const cache=new Map();
 return {
  get(key){
   if(!key)return;
   const current=cache.get(key);
   if(current)return current;
   const row=get.get(hash(key),Date.now());
   if(row)cache.set(key,row);
   return row;
  },
  set(key,row){expire.run(Date.now());put.run(hash(key),row.id,row.rev,row.exp);cache.set(key,row)},
  delete(key){if(key){remove.run(hash(key));cache.delete(key)}},
  [Symbol.iterator](){return cache[Symbol.iterator]()}
 };
}

// A domain is a deployment identity, not a tenant argument supplied by an HTTP client.
export function domainGuard(db,domain,s,demo){
 check(!domain||!demo&&/^[a-z0-9][a-z0-9_-]{0,62}$/.test(domain),'隔离域仅可在真实环境使用，请使用小写字母、数字、下划线或短横线');
 db.exec('CREATE TABLE IF NOT EXISTS isolation_domain(id INTEGER PRIMARY KEY,name TEXT NOT NULL)');
 const saved=db.prepare('SELECT name FROM isolation_domain WHERE id=1').get();
 check(!saved||saved.name===domain,'隔离域与数据目录不匹配，请恢复原配置或使用独立目录',409);
 if(!domain)return ()=>{};
 // No re-labelling a previously shared database as isolated.
 check(saved||!s.tenants.length&&!s.events.length&&!db.prepare('SELECT 1 FROM ledger LIMIT 1').get(),'请使用新数据目录创建独立隔离域',409);
 if(!saved)db.prepare('INSERT INTO isolation_domain VALUES(1,?)').run(domain);
 function verify(next,previous=next){
  const tenant=next.tenants[0]?.id;
  check(next.tenants.length<=1&&(!previous.tenants.length||tenant===previous.tenants[0].id),'独立隔离域禁止增加、删除或替换所属租户',403);
  for(const key of ['depts','nodes','jobs','clusters','books','keys','repositories','engines','externals','routes','agents','templates','workflows','skillLibrary']){
   for(const item of next[key]||[])check(tenant&&item.tenant===tenant,'资源不属于当前隔离域',403);
  }
  for(const user of next.users)if(['operator','user'].includes(user.role))check(tenant&&user.tenant===tenant,'成员不属于当前隔离域',403);

 }
 verify(s);
 return verify;
}
