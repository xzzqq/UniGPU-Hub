import {id,token,hash,same,check,str} from './data.mjs';
import {inScope,event} from './control.mjs';
import {runAgentChat} from './agents.mjs';

const appMember=u=>u&&!u.disabled&&['admin','operator','user'].includes(u.role);
const appOwner=(s,a)=>s.users.find(u=>u.id===a.owner&&appMember(u)&&inScope(u,a));
const ownedApp=(a,u)=>appMember(u)&&a.owner===u.id&&inScope(u,a);
function allowedApp(s,a,u){
 const r=a.release,owner=appOwner(s,a);
 if(!owner||!a.published||!r?.enabled)return false;
 if(r.scope==='public')return owner.role==='admin';
 if(ownedApp(a,u))return true;
 if(!appMember(u)||u.tenant!==a.tenant)return false;
 return r.scope==='tenant'||(r.scope==='users'&&r.targets.includes(u.id))||
  (r.scope==='depts'&&r.targets.includes(u.dept)&&s.depts.some(d=>d.id===u.dept&&d.tenant===a.tenant));
}
export function released(s,key,u,channel){
 const a=s.agents?.find(a=>a.id===key);
 check(a&&allowedApp(s,a,u)&&a.release.channels.includes(channel),'应用未上线、渠道未开放或没有访问权限',404);
 return a;
}
export function appInfo(a){
 return {id:a.id,name:a.published.name,opening:a.published.opening,description:a.release.description,
  version:a.version,remote:a.release.remote};
}
export function appsView(s,u){
 if(!appMember(u))return {};
 const apps=[],keys=[],owned=new Set(),available=new Set();
 for(const a of s.agents||[]){
  if(ownedApp(a,u))owned.add(a.id);
  if(!allowedApp(s,a,u))continue;
  const r=a.release;
  // Non-gallery releases can still be retrieved by explicitly authorized tenant members.
  if(!owned.has(a.id)&&!r.channels.includes('gallery')&&u.tenant!==a.tenant)continue;
  apps.push({...appInfo(a),tenant:a.tenant,own:owned.has(a.id),scope:r.scope,channels:r.channels,updated:a.publishedAt});
  available.add(a.id);
 }
 for(const {id,app,user,channel,prefix,time} of s.appKeys||[]){
  if(owned.has(app)||user===u.id&&available.has(app))keys.push({id,app,channel,prefix,time,mine:user===u.id});
 }
 return {apps,appKeys:keys,appUsers:s.users.filter(v=>v.tenant&&inScope(u,v)&&appMember(v)).map(({id,tenant,name})=>({id,tenant,name})),
  skillLibrary:(s.skillLibrary||[]).filter(v=>ownedApp(v,u)),
  appLogs:(s.appLogs||[]).filter(l=>l.owner===u.id&&inScope(u,l))};
}
export function appAction(s,u,b,env){
 check(appMember(u),'无操作权限',403);
 if(b.op==='skill'||b.op==='removeSkill'){
  const pool=s.skillLibrary??=[];
  const x=b.id?pool.find(v=>v.id===b.id&&ownedApp(v,u)):null;
  if(b.id||b.op==='removeSkill')check(x,'找不到此技能',404);
  if(b.op==='removeSkill'){pool.splice(pool.indexOf(x),1);event(s,u,'删除技能',x.name);return {}}
  const tenant=x?.tenant||str(b.tenant),name=str(b.name,50),text=str(b.text,6000);
  check(inScope(u,{tenant})&&s.tenants.some(t=>t.id===tenant),'租户无效',403);
  check(!pool.some(v=>v!==x&&v.tenant===tenant&&ownedApp(v,u)&&v.name===name),'技能已存在');
  check(x||pool.filter(v=>v.owner===u.id).length<100,'技能已达上限');
  if(x)Object.assign(x,{name,text});else pool.push({id:id(),owner:u.id,tenant,name,text});
  event(s,u,'保存技能',name);return {};
 }
 if(b.op==='tool'){
  check(['admin','operator'].includes(u.role)&&inScope(u,b),'无权管理工具',403);
  check(b.key==='inventory'||(env.demo?b.key==='clock':env.tools.some(t=>t.tenant===b.tenant&&t.key===b.key)),'未登记此工具');
  s.disabledTools=(s.disabledTools||[]).filter(v=>v.tenant!==b.tenant||v.key!==b.key);
  if(b.disabled===true)s.disabledTools.push({tenant:b.tenant,key:b.key});
  event(s,u,b.disabled?'停用智能体工具':'启用智能体工具',b.tenant+'/'+b.key);return {};
 }
 const a=s.agents?.find(a=>a.id===b.id);
 check(a?.release,'发布记录不存在',404);
 const keys=s.appKeys??=[];
 if(b.op==='revoke'){
  const k=keys.find(x=>x.id===b.key&&x.app===a.id&&(x.user===u.id||ownedApp(a,u)));
  check(k,'密钥不存在',404);
  keys.splice(keys.indexOf(k),1);event(s,u,'撤销应用密钥',k.prefix);return {};
 }
 if(b.op==='issue'){
  check(['api','mcp'].includes(b.channel)&&inScope(u,a),'只能领取自己租户的应用密钥',403);
  released(s,a.id,u,b.channel);
  check(keys.filter(x=>x.app===a.id&&x.user===u.id).length<10,'请先撤销闲置密钥');
  const secret='uga_'+token(),prefix=secret.slice(0,11);
  keys.push({app:a.id,id:id(),user:u.id,rev:u.rev||0,channel:b.channel,prefix,time:Date.now(),auth:hash(secret)});
  event(s,u,'签发应用密钥',prefix);return {secret};
 }
 check(ownedApp(a,u)&&b.op==='offline','无权操作',403);
 check(a.revision===b.revision,'版本已更新，请刷新',409);
 a.release.enabled=false;a.revision++;
 s.appKeys=keys.filter(k=>k.app!==a.id);
 event(s,u,'下架应用',a.published.name);return {};
}
export function appPrincipal(s,key,channel,bearer){
 const digest=hash(bearer);
 const k=s.appKeys?.find(k=>k.app===key&&k.channel===channel&&same(k.auth,digest));
 const u=k&&s.users.find(x=>x.id===k.user&&appMember(x)&&(x.rev||0)===k.rev);
 check(u,'应用密钥无效',401);
 const a=released(s,key,u,channel);
 check(inScope(u,a),'应用密钥已失效',403);
 return u;
}
export function appendRun(s,log){
 const logs=s.appLogs??=[];
 logs.unshift(log);
 if(logs.length>5000)logs.length=5000;
}
export async function runApplication(s,u,key,channel,b,env){
 const a=released(s,key,u,channel),owner=appOwner(s,a);
 const caller=appMember(u)&&inScope(u,a)?u:null;
 const log={id:id(),app:a.id,owner:a.owner,tenant:a.tenant,name:a.published.name,version:a.version,time:Date.now(),
  channel,caller:caller?.account||'访客',input:0,output:0,amount:0,calls:0,ok:false};
 try{
  check(b.version==null||b.version===a.version,'发布版本已变化，请重新打开应用',409);
  if(a.release.remote)check(b.confirmed===true,'请确认允许将相关数据发送到外部模型或MCP工具',409);
  const reply=await runAgentChat(s,owner,{id:key,published:true,q:b.q,history:b.history,confirmed:b.confirmed===true},{
   ...env,charge(line){
    Object.assign(line,{source:env.demo?'应用模拟':'应用调用',user:caller?.id||a.owner,appRun:log.id,channel});
    env.charge(line);
    log.input+=line.input;log.output+=line.output;log.amount+=line.amount;log.calls++;
   }});
  log.ok=true;
  return {content:reply.content,usage:reply.usage,ms:reply.ms,version:a.version,requestId:log.id};
 }catch(e){
  log.status=e.status||500;
  check(false,e.status===409?'请检查应用版本、外部传输授权或模型状态':e.status===400?'请检查问题与历史消息格式':'应用调用失败，请联系发布者',log.status);
 }finally{
  log.ms=Date.now()-log.time;env.record(log);
 }
}
