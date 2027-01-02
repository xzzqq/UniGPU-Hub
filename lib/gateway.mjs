import {check,id,num,online,str} from './data.mjs';

// The account and API key are resolved by the server before routing.
export const policies=['direct','round','weight','smart'];
export function initGateway(s,demo){
  if(s.routes)return;
  s.routes=[];s.managedTenants=[];
  if(!demo)return;
  const presets=[
    ['ai-working','smart',['qwen3-32b','deepseek-r1','qwen2-72b'],240,600000],
    ['ai-coding','round',['qwen3-coder','qwen3-8b'],120,350000],
    ['ai-reasoning','direct',['deepseek-r1'],60,200000]
  ];
  for(const [name,policy,names,rpm,tpm] of presets){
    const targets=names.map(n=>s.jobs.find(j=>j.tenant==='ai'&&j.name===n&&j.kind==='model'&&(!j.task||j.task==='chat'))).filter(Boolean).map(j=>({id:j.id,weight:1}));
    if(!targets.length||s.jobs.some(j=>j.tenant==='ai'&&j.name===name))continue;
    s.routes.push({name,policy,targets,id:id(),tenant:'ai',enabled:true,rpm,tpm,qps:rpm/10,concurrent:rpm/4,keyRpm:rpm/2,monthly:rpm*10000,tokenQuota:0,updated:Date.now()});
  }
  if(s.routes.length)s.managedTenants.push('ai');
}
export const gatewayModels=s=>s.jobs.concat(s.externals||[]);
export function configureRoute(s,u,b){
  check(['admin','operator'].includes(u.role),'无权管理网关策略',403);
  const prev=b.id?s.routes.find(r=>r.id===b.id):null;
  check(!b.id||prev,'路由不存在',404);
  const tenant=prev?.tenant||b.tenant;
  check(s.tenants.some(t=>t.id===tenant)&&(u.role==='admin'||u.tenant===tenant),'无权管理该租户',403);
  if(b.action==='routeSwitch'||b.action==='routeDelete'){
    check(prev,'请选择路由');
    if(b.action==='routeDelete'){
      check(!prev.enabled,'请先停用路由');
      s.routes=s.routes.filter(r=>r!==prev);
      return {title:'删除网关路由',route:prev};
    }
    prev.enabled=!prev.enabled;prev.updated=Date.now();
    return {title:prev.enabled?'启用网关路由':'停用网关路由',route:prev};
  }
  const name=str(b.name,64);
  check(/^[a-zA-Z0-9][\w.-]*$/.test(name),'路由名称仅支持字母、数字、短横线、下划线和点');
  check(!s.routes.some(r=>r!==prev&&r.tenant===tenant&&r.name.toLowerCase()===name.toLowerCase()),'路由名称已存在');
  const policy=b.policy;
  check(policies.includes(policy),'不支持的路由策略');
  check(Array.isArray(b.targets)&&b.targets.length>0&&b.targets.length<=32,'请选择1到32个模型');
  check(policy!=='direct'||b.targets.length===1,'直连只能选择一个模型');
  const used=new Set();
  const targets=b.targets.map(x=>{
    const job=gatewayModels(s).find(j=>j.id===x?.id&&j.tenant===tenant&&j.kind==='model'&&(!j.task||j.task==='chat'));
    check(job&&!used.has(job.id),'模型无效、重复或不属于该租户');
    used.add(job.id);
    return {id:job.id,weight:policy==='weight'?num(x.weight,1,100):1};
  });
  // Retain the original public service name when migrating a direct endpoint.
  const limits={};
  for(const k of ['qps','rpm','tpm','concurrent','keyRpm','monthly','tokenQuota'])
    limits[k]=num(b[k]??0,0,k==='tokenQuota'?1000000000000:1000000000);
  const route={id:prev?.id||id(),tenant,name,policy,targets,enabled:prev?.enabled??true,updated:Date.now(),...limits};
  if(prev)Object.assign(prev,route);else s.routes.unshift(route);
  if(!s.managedTenants.includes(tenant))s.managedTenants.push(tenant);
  return {title:prev?'更新网关策略':'创建网关路由',route};
}
const period=t=>new Date(t+28800000).toISOString().slice(0,10);
function roll(x,t){
  const today=period(t),month=today.slice(0,7);
  if(x.month!==month){x.month=month;x.calls=0;x.tokens=0}
  if(x.today!==today){x.today=today;x.ok=0;x.errors=0;x.blocks=0;x.duration=0;x.usage=0}
  const second=Math.floor(t/1000);
  x.window=x.window.filter(b=>b.second>second-60);
}
export function gatewayStats(saved={},time=Date.now()){
  const x={logs:[],window:[],cursor:0,health:{},...saved,active:0,pending:0,reserved:0};
  for(const h of Object.values(x.health))h.active=0;
  roll(x,time);return x;
}
export function gatewayView(s,u,metrics){
  const permitted=['admin','operator'].includes(u.role);
  const routes=s.routes.filter(r=>u.role==='admin'||r.tenant===u.tenant);
  return {
    managedTenants:s.managedTenants.filter(t=>u.role==='admin'||t===u.tenant),
    routes:routes.map(r=>{
      if(!permitted)return {name:r.name,tenant:r.tenant,enabled:r.enabled,id:r.id,policy:r.policy};
      const x=metrics[r.id]||gatewayStats();
      roll(x,Date.now());
      const {window:history,...stats}=x;
      stats.lastMinute=history.reduce((a,v)=>a+v.n,0);
      stats.lastTokens=history.reduce((a,v)=>a+v.tokens,0);
      return {...r,stats};
    }).filter(r=>permitted||r.enabled)
  };
}
export function onlineTargets(s,r){
  const candidates=gatewayModels(s);
  return r.targets.map(t=>({target:t,j:candidates.find(j=>j.id===t.id&&j.tenant===r.tenant)}))
    .filter(({j})=>j&&j.kind==='model'&&(!j.task||j.task==='chat')&&j.status==='running'&&(j.external||(j.ranks||[j]).every(r=>s.nodes.some(n=>n.id===r.node&&n.tenant===j.tenant&&online(n)))));
}
function logRequest(x,record){
  x.logs.unshift(record);if(x.logs.length>80)x.logs.length=80;
}
function choose(s,r,x,t){
  let pool=onlineTargets(s,r);
  if(!pool.length)return null;
  const health=j=>x.health[j.id]??={active:0,latency:0,bad:0,until:0,weight:0};
  if(r.policy==='direct')return pool[0].j;
  if(r.policy==='smart'){
    const good=pool.filter(({j})=>health(j).until<=t);
    if(good.length)pool=good;
    const score=j=>{
      const h=health(j),node=s.nodes.find(n=>n.id===j.node);
      return (1+h.active)*(h.latency||800)*(1+(node?.util??50)/100)+h.bad*1500;
    };
    return pool.sort((a,b)=>score(a.j)-score(b.j))[0].j;
  }
  if(r.policy==='weight'){
    let total=0,best=null;
    for(const {j,target} of pool){
      total+=target.weight;health(j).weight+=target.weight;
      if(!best||health(j).weight>health(best).weight)best=j;
    }
    health(best).weight-=total;
    return best;
  }
  return pool[x.cursor++%pool.length].j;
}
// Synchronous admission before the first await prevents parallel requests overspending a quota.
export function admit(s,r,x,request,now=Date.now()){
  roll(x,now);
  const {key,caller,messages,limit}=request;
  const second=Math.floor(now/1000);
  const estimate=limit+8+messages.reduce((n,m)=>n+12+new TextEncoder().encode(m.content).length,0);
  const req={id:id(),time:now,caller};
  const deny=(message,code=429)=>{
    if(code===429)x.blocks++;else x.errors++;
    logRequest(x,{...req,code,message});
    throw Object.assign(new Error(message),{status:code,requestId:req.id});
  };
  let b=x.window.at(-1);
  if(!b||b.second!==second){b={second,n:0,tokens:0,keys:{}};x.window.push(b)}
  const total=f=>x.window.reduce((n,v)=>n+f(v),0);
  if(!r.enabled)deny('路由已停用',503);
  if(r.concurrent&&x.active>=r.concurrent)deny('并发请求已达上限');
  if(r.qps&&b.n>=r.qps)deny('每秒请求数已达上限');
  if(r.rpm&&total(v=>v.n)>=r.rpm)deny('每分钟请求数已达上限');
  if(r.keyRpm&&total(v=>v.keys[key]||0)>=r.keyRpm)deny('单个密钥每分钟请求数已达上限');
  if(r.tpm&&total(v=>v.tokens)+estimate>r.tpm)deny('每分钟词元额度不足，请减小最大输出或稍后再试');
  if(r.monthly&&x.calls+x.pending>=r.monthly)deny('本月请求配额已用尽');
  if(r.tokenQuota&&x.tokens+x.reserved+estimate>r.tokenQuota)deny('本月词元配额不足');
  const j=choose(s,r,x,now);
  if(!j)deny('路由暂无在线模型',503);
  const h=x.health[j.id]??={active:0,latency:0,bad:0,until:0,weight:0};
  h.active++;x.active++;x.pending++;x.reserved+=estimate;
  b.n++;b.keys[key]=(b.keys[key]||0)+1;b.tokens+=estimate;
  return {j,req,estimate,b,h,month:x.month};
}
export function settle(x,ticket,line,now=Date.now()){
  const {req,j,b,estimate,h,month}=ticket;
  const duration=Math.max(0,now-req.time);
  roll(x,now);
  h.active--;x.active--;x.pending--;x.reserved-=estimate;
  const tokens=line?line.input+line.output:0;
  b.tokens+=tokens-estimate;
  if(line){
    if(month===x.month){x.calls++;x.tokens+=tokens}
    x.ok++;x.duration+=duration;x.usage+=tokens;
    h.bad=0;h.until=0;
    h.latency=h.latency?Math.round(.75*h.latency+.25*duration):duration;
  }else{
    x.errors++;h.bad=Math.min(5,h.bad+1);h.until=now+30000;
  }
  logRequest(x,{...req,model:j.name,code:line?200:502,tokens,ttft:line?.ttft,duration,message:line?'已完成':'上游失败'});
}
// Fresh demos annotate existing sample bills without duplicating any charges.
export function demoGatewayUsage(s){
  const usage={};
  for(const r of s.routes)usage[r.id]=gatewayStats();
  for(const l of s.ledger){
    if(l.source!=='示例汇总')continue;
    const r=s.routes.findLast(r=>r.tenant===l.tenant&&r.targets.some(t=>t.id===l.job));
    if(!r)continue;
    const x=usage[r.id],day=period(l.time),tokens=l.input+l.output;
    const duration=510+Math.floor((1+Math.cos(l.time/4990000+l.requests))*340);
    Object.assign(l,{route:r.name,routeId:r.id,policy:r.policy,source:'网关示例汇总'});
    if(day===x.today){
      x.ok+=l.requests;x.duration+=l.requests*duration;x.usage+=tokens;
    }
    if(day.startsWith(x.month)){
      x.calls+=l.requests;x.tokens+=tokens;
    }
  }
  return usage;
}
