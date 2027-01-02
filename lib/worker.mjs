import {safeProbe,redact} from './runtime.mjs';
import {networkReport,rankJob,rankReport,runsOn} from './parallel.mjs';
import {hash,check,same,str,num,online} from './data.mjs';
import {pinnedImage,engineCompatible} from './engines.mjs';
import {event} from './control.mjs';
export function sync(s,b,secret,embedded=false){
  const n=s.nodes.find(x=>x.id===b.id);
  check(n&&!n.sim&&(embedded?n.local:!n.local&&secret&&same(hash(secret),n.auth)),'节点凭据错误',401);
  check(b.tenant===undefined||b.tenant===n.tenant,'工作节点绑定的租户不一致',403);
  check(n.kind===b.kind,'接入类型不匹配');
  const x=b.info,k=n.kind==='Kubernetes';
  const pct=value=>value==null?null:num(value,0,100);
  Object.assign(n,{host:str(x.host,253),cpu:num(x.cpu),ram:num(x.ram),model:str(x.model,240),count:num(x.count),vram:num(x.vram||0),runtime:!k&&!!x.runtime,nvidia:!k&&!!x.nvidia,util:pct(x.util),mem:pct(x.mem),seen:Date.now()});
  if(embedded){
    n.platform=str(x.platform,80);
    n.processor=str(x.processor,200);
    n.freeMiB=num(x.freeMiB,0,1e10);
    n.totalMiB=num(x.totalMiB,1,1e10);
    n.cpuUsage=pct(x.cpuUsage);
    n.execution=!!x.execution;
  }
  n.templateSupport=!k&&!!x.templateSupport;
  n.fabric=n.templateSupport?networkReport(x.fabric):null;
  n.repositorySupport=!k&&!!x.repositorySupport;
  n.engineSupport=!k&&!!x.engineSupport;
  n.engineRepos=Array.isArray(x.engineRepos)?x.engineRepos.filter(v=>typeof v==='string'&&/^[a-z0-9][a-z0-9./:_-]{1,160}$/.test(v)).slice(0,32):[];
  n.driver=String(x.driver||'').replace(/[^0-9.]/g,'').slice(0,30);
  n.toolkit=!!x.toolkit;
  n.ascend=!k&&!n.nvidia&&!!x.ascend;
  n.pd=!k&&!!x.pd;n.hami=!k&&!!x.hami;
  n.cards=[];
  if(x.cards){
    check(Array.isArray(x.cards)&&x.cards.length===n.count,'单卡清单与卡数不一致');
    const nullable=(v,max)=>v==null?null:num(v,0,max);
    const ids=new Set();
    n.cards=x.cards.map((c,index)=>{
      check(c.index===index,'GPU编号异常');
      const card={index,model:str(c.model,160),total:k?nullable(c.total,1000000):num(c.total,1),used:nullable(c.used,1000000),util:pct(c.util),mem:pct(c.mem),
        temp:nullable(c.temp,250),power:nullable(c.power,10000),mig:!k&&!!c.mig,partitions:[]};
      if(k){card.member=str(c.member,253);card.local=num(c.local)}
      if(card.mig)card.partitions=(c.partitions||[]).map(p=>{
        const uuid=str(p.uuid,120);
        check(/^MIG-[\w/-]+$/.test(uuid)&&!ids.has(uuid),'分区编号无效或重复');ids.add(uuid);
        return {uuid,profile:str(p.profile,40),memory:num(p.memory,1,1024),part:num(p.part,0,128)};
      });
      if(card.mig&&!card.partitions.length&&typeof c.plan==='string'&&/^[1-9]g\.\d{1,3}gb(,[1-9]g\.\d{1,3}gb){0,7}$/.test(c.plan)&&new Set(c.plan.split(',')).size===1&&/^GPU-[a-f0-9-]{36}$/i.test(c.uuid)){
        card.plan=c.plan;
      }
      if(card.mig)card.uuid=str(c.uuid||'unknown',100);
      return card;
    });
  }
  const assigned=new Map(s.jobs.filter(j=>j.tenant===n.tenant&&runsOn(j,n.id)).map(j=>[j.id,j]));
  for(const j of s.jobs.filter(j=>j.tenant===n.tenant&&j.node===n.id&&j.partition?.pending&&j.desired==='running')){
    const card=n.cards[j.slots[0]];
    if(!card||card.uuid!==j.partition.card||!card.partitions.length)continue;
    const part=card.partitions.find(x=>x.profile===j.profile);
    if(part&&card.partitions.length===j.layout.split(',').length&&card.partitions.every(x=>x.profile===j.profile)){
      j.partition=part;j.layout=null;
      event(s,{account:n.name},'按预设分配MIG分区',j.name);
    }
  }
  if(k)n.members=x.members.map(m=>({host:str(m.host,253),count:num(m.count),model:str(m.model,240),ready:!!m.ready}));
  for(const report of b.reports){
    const j=assigned.get(report.id);
    if(!j||j.status==='stopped')continue;
    if((j.desired==='stopped'&&report.status!=='stopped')||(j.desired==='running'&&report.status==='stopped'))continue;
    if(j.kind==='model'&&report.diagnostic&&(!j.ranks||j.node===n.id)){
      const d=report.diagnostic;
      j.diagnostic={at:Date.now(),stage:String(d.stage||'').slice(0,60),logs:redact(d.logs,j.secret),hint:redact(d.hint,j.secret).slice(0,200)};
    }
    if(j.ranks){
      const before=j.status;rankReport(j,n,report);
      if(before!==j.status)event(s,{account:n.name},'分布式任务 · '+j.status,j.name);
      continue;
    }
    check(['stopped','running','pending','failed'].includes(report.status),'未知状态');
    if(j.status!==report.status)event(s,{account:n.name},'工作负载状态 · '+report.status,j.name);
    j.status=report.status;j.error=redact(report.error,j.secret).slice(0,180);
    j.publicPort=j.status==='running'?num(report.publicPort,1024,65535):null;
  }
  const t=Math.floor(Date.now()/300000)*300000;
  if(!s.series.some(x=>x.node===n.id&&x.time===t)&&(n.util!=null||n.cards.length)){
    s.series=s.series.filter(x=>x.time>t-7*86400000);
    s.series.push({time:t,node:n.id,tenant:n.tenant,util:n.util,mem:n.mem,count:n.count,cards:n.cards.map(c=>[c.util,c.mem,c.member,c.local])});
  }
  const pending=(s.engines||[]).filter(e=>e.node===n.id&&e.tenant===n.tenant&&e.status==='pending');
  for(const r of b.engineReports||[]){
    const e=pending.find(x=>x.id===r.id&&x.attempt===r.attempt);
    if(!e||e.status!=='pending'||!engineCompatible(n,e.family))continue;
    check(r.status==='failed'||r.status==='approval'&&e.source==='upload'||r.status==='ready'&&pinnedImage(r.imageId),'引擎回报无效');
    if(r.status==='ready'){e.imageId=r.imageId;e.probe=safeProbe(r.probe)}
    e.status=r.status;e.updated=Date.now();
    e.error=e.status!=='ready'?String(r.error||'工作端未能加载镜像').slice(0,180):'';
    event(s,{account:n.name},e.status==='ready'?'引擎镜像已就绪':e.status==='approval'?'等待核验引擎归档':'引擎准备失败',e.image);
  }
  const engines=pending.filter(e=>e.status==='pending'&&engineCompatible(n,e.family)).reverse();
  // Legacy Agents do not understand pinned IDs or alternate engine entrypoints.
  const jobs=[...assigned.values()].filter(j=>j.status!=='stopped'&&(!j.plan||n.templateSupport)&&
    (!j.engineId||j.desired==='stopped'||engineCompatible(n,j.engineFamily))&&
    (!j.repositoryId||j.desired==='stopped'||n.repositorySupport)).map(j=>{
     j=rankJob(j,n);
     if(j.diagnostic){j={...j};delete j.diagnostic}
     if(!j.repositoryId||j.desired==='stopped')return j;
     const r=s.repositories?.find(r=>r.id===j.repositoryId&&r.tenant===n.tenant&&r.status==='ready');
     return {...j,modelFiles:r?.files.map(({path,size,digest})=>({path,size,digest}))};
    });
  return {...(b.tenant?{tenant:n.tenant}:{}),engines,jobs};
}
export function endpoint(s,j,hosts){
  const n=s.nodes.find(n=>n.id===j.node&&n.tenant===j.tenant);
  check((!j.ranks||j.ranks.every(r=>s.nodes.some(x=>x.id===r.node&&x.tenant===j.tenant&&online(x))))&&n&&online(n)&&j.status==='running'&&j.publicPort,'工作负载尚未就绪',409);
  const raw=n.local?(j.plan?.machines>1?'http://'+j.ranks[0].addr:'http://127.0.0.1'):Object.hasOwn(hosts,n.name)?hosts[n.name]:null;
  check(raw,'请在管理端UNIGPU_HOSTS中设置该节点的可信访问地址',409);
  const url=new URL(raw);
  check(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password,'工作节点访问地址不合法');
  url.port=String(j.publicPort);url.pathname='/';url.search='';url.hash='';
  return url;
}
