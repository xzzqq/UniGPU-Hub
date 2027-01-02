import {runsOn,assignPlan,templateSpec,deploymentPlan} from './parallel.mjs';
import {repoSummary,repoSelection} from './repository.mjs';
import {checkQwenDeployment,configureEngine,resolveEngine,engineCatalog,engineCompatible} from './engines.mjs';
import {configureExternal,cloudCatalog} from './external.mjs';
import {deployment,setupProvider} from './features.mjs';
import {configureRoute} from './gateway.mjs';
import {id,token,hash,check,str,num,password,roles,types,reserve,online,byCall,tasks} from './data.mjs';
export const find=(arr,k)=>{const row=arr.find(x=>x.id===k);check(row,'记录不存在',404);return row};
export const inScope=(u,obj)=>u.role==='admin'||(!!u.tenant&&obj.tenant===u.tenant);
export function allow(u,...roles){check(roles.includes(u.role),'该账号无此操作权限',403)}
export function event(s,u,action,target){
  s.events.unshift({id:id(),actor:u.account,time:Date.now(),action,target});
}
function scoped(s,u,key,k){
  const row=find(s[key],k);check(inScope(u,row),'禁止访问其他租户',403);return row;
}
function unique(arr,name){check(!arr.some(x=>x.name.toLowerCase()===name.toLowerCase()),'名称已存在')}
const publicUser=({pw,...row})=>row;
const memberRoles=['operator','user'];
// Only active references block deletion. Ledger entries and logs retain their original IDs.
function orgReferences(s){
  const refs={tenants:Object.create(null),depts:Object.create(null),users:Object.create(null)};
  function count(kind,key,label){
    if(!key)return;
    const totals=refs[kind][key]??={};
    totals[label]=(totals[label]||0)+1;
  }
  const resources={depts:'部门',users:'用户',nodes:'节点',clusters:'集群',jobs:'工作负载',books:'知识库',
    keys:'平台密钥',repositories:'仓库模型',engines:'推理引擎',externals:'外部模型',routes:'网关路由',
    templates:'推理模板',workflows:'工作流',agents:'智能体',skillLibrary:'技能'};
  for(const [key,label] of Object.entries(resources)){
    for(const x of s[key]||[]){
      count('tenants',x.tenant,label);
      count('users',x.owner,label);
      if(key==='users')count('depts',x.dept,'部门成员');
      const r=key==='agents'&&x.release;
      if(r?.enabled&&['users','depts'].includes(r.scope)){
        for(const target of r.targets)count(r.scope,target,'应用授权');
      }
    }
  }
  return refs;
}
function ensureRemovable(s,kind,key){
  const counts=orgReferences(s)[kind][key]||{};
  const reasons=Object.entries(counts).map(([name,n])=>name+' × '+n);
  check(!reasons.length,'请先处理关联项：'+reasons.join('、'),409);
}
function revokeUserAccess(s,user){
  user.rev=(user.rev||0)+1;
  s.keys=s.keys.filter(k=>k.user!==user.id);
  s.appKeys=(s.appKeys||[]).filter(k=>k.user!==user.id);
}
export function billIdentity(s,line){
  return [
    s.tenants.find(t=>t.id===line.tenant)?.name??s.retiredTenants?.[line.tenant]??line.tenant,
    s.users.find(u=>u.id===line.user)?.account??s.retiredUsers?.[line.user]??line.user
  ];
}
export function visible(s,u,config){
  const filter=rows=>rows.filter(x=>inScope(u,x));
  const management=['admin','security'].includes(u.role);
  const out={...config,me:publicUser(u),roles,users:(management?s.users:[u]).map(publicUser),
    tenants:management?s.tenants:s.tenants.filter(t=>t.id===u.tenant),
    depts:management?s.depts:filter(s.depts),events:u.role==='audit'?s.events.slice(0,1000):[],
    nodes:filter(s.nodes).map(({auth,...n})=>({...n,online:online(n)})),
    clusters:filter(s.clusters),jobs:filter(s.jobs).map(({secret,diagnostic,...j})=>['admin','operator'].includes(u.role)?{...j,diagnostic}:j),
    books:filter(s.books),keys:filter(s.keys).filter(k=>u.role!=='user'||k.user===u.id).map(({auth,...k})=>k),
    ledger:filter(s.ledger).filter(l=>u.role!=='user'||l.user===u.id),series:filter(s.series)};
  const routing=['admin','operator'].includes(u.role);
  if(u.role==='admin'){
    out.orgReferences=orgReferences(s);
    out.retiredTenants=s.retiredTenants||{};
  }
  out.templates=routing?filter(s.templates||[]):[];
  for(const j of out.jobs)if(j.ranks&&j.status==='running'&&j.ranks.some(r=>!s.nodes.some(n=>n.id===r.node&&online(n)))){j.status='pending';j.error='存在离线节点'}
  out.repositories=routing?filter(s.repositories||[]).map(repoSummary):[];
  out.engines=routing?filter(s.engines||[]).map(({attempt,...e})=>e):[];
  out.engineCatalog=routing?engineCatalog:{};
  out.externals=routing?filter(s.externals||[]).map(({credential,...j})=>j):[];
  out.catalog=routing?(config.catalog||cloudCatalog):{};
  out.sso=config.demo||config.sso;
  out.providers=u.role==='security'?(s.providers||[]):[];
  out.benchmarks=['admin','operator'].includes(u.role)?filter(s.benchmarks||[]):[];
  out.docs=s.docs.filter(d=>out.books.some(b=>b.id===d.book)).map(({content,...d})=>({...d,length:content.length}));
  return out;
}
// Build occupancy once for a complete placement request (including a batch).
export function allocationIndex(s,job){
 const byNode=new Map(),partitions=new Set();
 let used=0;
 function add(j){
  if(j.tenant===job.tenant)used+=j.gpu;
  if(j.partition?.uuid)partitions.add(j.partition.uuid);
  for(const r of j.ranks||[j]){
   if(!byNode.has(r.node))byNode.set(r.node,{cpu:0,ram:0,count:0,slots:new Map()});
   const n=byNode.get(r.node);
   n.cpu+=j.cpu;n.ram+=j.ram;n.count++;
   for(const i of r.slots||[]){
    if(!n.slots.has(i))n.slots.set(i,[]);
    n.slots.get(i).push(j);
   }
  }
 }
 for(const j of s.jobs)if(j.id!==job.id&&reserve(j))add(j);
 return {byNode,partitions,add,get used(){return used}};
}
export function schedule(s,j,sim,indexed=allocationIndex(s,j),exclude=null){
  checkQwenDeployment(s,j,sim);
  const tenant=find(s.tenants,j.tenant);
  const remaining=tenant.quota-indexed.used;
  if(j.plan)return assignPlan(s,j,sim,s.jobs.filter(x=>x.id!==j.id&&reserve(x)),remaining);
  const virtual=j.mode==='vgpu';
  let best=null,feasible=false;
  function consider(option){
    feasible=true;
    if(option.gpu>remaining+1e-8)return;
    const {n}=option,load=indexed.byNode.get(n.id);
    const pressure=Math.max(((load?.cpu||0)+j.cpu)/n.cpu,((load?.ram||0)+j.ram)/n.ram,
      n.count?((load?.slots.size||0)+option.slots.filter(i=>!load?.slots.has(i)).length)/n.count:0);
    const score=j.placement==='spread'?[load?.count||0,pressure,n.util??100]:
      j.placement==='balanced'?[pressure,n.util??100,load?.count||0]:[option.weight];
    if(!best||score.some((v,i)=>v<best.score[i]&&score.slice(0,i).every((x,k)=>x===best.score[k])))best={...option,score};
  }
  for(const n of s.nodes){
    if(exclude?.has(n.id))continue;
    if(j.kind==='lab'&&j.node&&n.id!==j.node)continue;
    if(!sim&&j.repositoryId&&!n.repositorySupport)continue;
    if(j.engineId&&(n.id!==j.engineNode||!engineCompatible(n,j.engineFamily)))continue;
    if(!sim&&(j.slice&&!n.hami||j.pd&&!j.engineId&&!n.pd))continue;
    if(j.kind==='model'&&!j.engineId&&(n.ascend||n.sim&&/昇腾|ascend/i.test(n.model)))continue;
    if(n.tenant!==j.tenant||n.cluster!==j.cluster||!online(n)||n.drain||n.kind==='Kubernetes'||(j.accelerator&&n.model!==j.accelerator))continue;
    if(!sim&&(j.gpu>0&&!n.nvidia&&j.engineFamily!=='ascend'||!n.runtime))continue;
    const load=indexed.byNode.get(n.id);
    if((load?.cpu||0)+j.cpu>n.cpu||(load?.ram||0)+j.ram>n.ram)continue;
    const available=[];
    for(let index=0;index<n.count;index++){
      const card=n.cards?.[index];
      const occupants=load?.slots.get(index)||[];
      if(!virtual){
        if(!card?.mig&&!occupants.length)available.push(index);
        continue;
      }
      if(occupants.some(x=>x.mode!=='vgpu'))continue;
      if(j.slice){
        const cap=card?.total||n.vram*1024;
        if(!cap||card?.mig||occupants.some(o=>!o.slice))continue;
        const core=occupants.reduce((a,o)=>a+o.slice.core,j.slice.core);
        const mem=occupants.reduce((a,o)=>a+o.slice.memory,j.slice.memory);
        if(core>100||mem>cap)continue;
        const gpu=j.slice.core/100;
        consider({n,slots:[index],gpu,partition:{profile:j.slice.core+'%',memory:j.slice.memory/1024},weight:100-core});
      }else if(sim){
        const parts=Number(j.profile);
        check([2,4,8].includes(parts),'请选择有效的切分规格');
        if(!n.vram||occupants.length>=parts||occupants.some(x=>x.profile!==j.profile))continue;
        const part=Array.from({length:parts},(_,i)=>i).find(i=>!occupants.some(x=>x.partition?.part===i));
        consider({n,slots:[index],gpu:1/parts,partition:{part,memory:n.vram/parts,profile:'1/'+parts},weight:parts-occupants.length});
      }else if(card?.mig){
        if(!occupants.length&&!card.partitions.length&&card.plan&&j.layout===card.plan){
          const memory=Number(/(\d+)gb/i.exec(j.profile)[1]);
          const share=memory/Math.max(card.total/1024,card.plan.split(',').length*memory);
          consider({n,slots:[index],gpu:Math.floor(share*1000)/1000,partition:{pending:true,profile:j.profile,memory,card:card.uuid},weight:1000});
        }
        if(j.layout||occupants.some(x=>x.partition?.pending))continue;
        for(const part of card.partitions){
          if(part.profile!==j.profile||indexed.partitions.has(part.uuid))continue;
          const memory=card.total/1024;
          const share=Math.min(1,part.memory/Math.max(memory,card.partitions.reduce((a,x)=>a+x.memory,0)));
          consider({n,slots:[index],gpu:Math.floor(share*1000)/1000,partition:part,weight:card.partitions.length-occupants.length});
        }
      }
    }
    if(!virtual&&available.length>=j.gpu)consider({n,slots:available.slice(0,j.gpu),gpu:j.gpu,weight:available.length});
  }
  check(feasible,virtual?'没有可分配的匹配分区。请核对切分规格和节点资源。':j.kind==='lab'&&j.node?'原节点不可用或容量不足。为保留工作卷，实例仅能在原节点启动。':'没有满足卡型、卡数、CPU和内存的在线节点。Kubernetes接入仅供查看。');
  check(best,'分配后将超过租户GPU配额');
  delete j.diagnostic;
  Object.assign(j,{slots:best.slots,node:best.n.id,gpu:best.gpu,partition:best.partition,desired:'running',status:sim?'running':'pending',error:'',publicPort:null});
}
export function mutate(s,u,b,cfg,seal,archive){
  const {action:a}=b; let result={};let title='',target='';
  const admin=()=>allow(u,'admin');
  const tenant=()=>{
    const t=find(s.tenants,b.tenant);
    check(['admin','security'].includes(u.role)||u.tenant===t.id,'无权访问该租户',403);return t.id;
  };
  const name=()=>str(b.name);
  const add=(key,row)=>{result.id=row.id=id();s[key].unshift(row);target=row.name;return row};
  switch(a){
    case 'engineSave':case 'engineDelete':case 'engineRetry':case 'engineSwitch':{
      const change=configureEngine(s,u,b,cfg,archive);
      title=change.title;target=change.e.name+' · '+change.e.image;result.id=change.e.id;break;
    }
    case 'externalSave':case 'externalSwitch':case 'externalDelete':{
      const {title:label,job}=configureExternal(s,u,b,cfg,seal);
      title=label;target=job.name;result.id=job.id;break;
    }
    case 'route':case 'routeSwitch':case 'routeDelete':{
      const saved=configureRoute(s,u,b);
      title=saved.title;target=saved.route.name;result.id=saved.route.id;break;
    }
    case 'provider':target=setupProvider(s,u,b,cfg);title='配置单点登录';break;
    case 'password':{
      check(!u.sso,'请在身份提供方修改密码');
      check(str(b.pw,128).length>=12,'密码至少12位');u.pw=password(b.pw);if(cfg.demo)u.customPassword=true;u.rev=(u.rev||0)+1;
      title='更新个人密码';target=u.account;break;
    }
    case 'deleteTenant':{
      admin();const t=find(s.tenants,b.id);
      ensureRemovable(s,'tenants',t.id);
      (s.retiredTenants??={})[t.id]=t.name;
      s.tenants=s.tenants.filter(x=>x!==t);
      s.managedTenants=(s.managedTenants||[]).filter(k=>k!==t.id);
      s.disabledTools=(s.disabledTools||[]).filter(x=>x.tenant!==t.id);
      title='删除租户';target=t.name+' · '+t.id;break;
    }
    case 'tenant':case 'quota':case 'editTenant':{
      admin();const quota=num(b.quota,0,100000);
      if(a!=='tenant'){
        const t=find(s.tenants,b.id);check(quota>=s.jobs.filter(j=>j.tenant===t.id&&reserve(j)).reduce((x,y)=>x+y.gpu,0),'配额小于当前已分配量');
        target=t.name+' · '+t.quota+'卡';title='调整配额';
        if(a==='editTenant'){
          unique(s.tenants.filter(x=>x!==t),name());
          t.name=name();title='编辑租户';
        }
        t.quota=quota;target+=' → '+t.name+' · '+quota+'卡';
      }else{unique(s.tenants,name());add('tenants',{name:name(),quota});title='创建租户'}break;
    }
    case 'editDept':case 'deleteDept':{
      admin();const d=find(s.depts,b.id);
      target=find(s.tenants,d.tenant).name+' / '+d.name;
      if(a==='editDept'){
        check(b.tenant===undefined||b.tenant===d.tenant,'不能跨租户移动部门');
        unique(s.depts.filter(x=>x!==d&&x.tenant===d.tenant),name());
        d.name=name();title='编辑部门';target+=' → '+d.name;
      }else{
        ensureRemovable(s,'depts',d.id);
        s.depts=s.depts.filter(x=>x!==d);title='删除部门';
      }
      break;
    }
    case 'dept':{
      allow(u,'admin','operator');const t=tenant();unique(s.depts.filter(x=>x.tenant===t),name());add('depts',{name:name(),tenant:t});title='创建部门';break;
    }
    case 'user':{
      allow(u,'security');const account=str(b.account,80).toLowerCase();
      check(/^[a-z0-9][a-z0-9@._-]*$/.test(account)&&!s.users.some(x=>x.account===account),'账号格式错误或已存在');
      check(Object.hasOwn(roles,b.role),'请选择角色');const platform=['admin','security','audit'].includes(b.role);
      const t=platform?'':tenant(),dept=platform?'':find(s.depts,b.dept).id;
      if(!platform)check(find(s.depts,dept).tenant===t,'部门不属于该租户');
      const sso=b.auth==='sso';check(!sso||cfg.demo||cfg.sso,'未配置SSO代理');
      if(!sso)check(str(b.pw,128).length>=12,'密码至少12位');
      const provider=sso&&b.provider?str(b.provider):'';
      if(provider)check(s.providers?.some(p=>p.enabled&&p.protocol===provider),'请先启用该认证源');
      add('users',{provider,name:name(),account,tenant:t,dept,role:b.role,sso,pw:password(sso?token():b.pw)});
      target=account;title='创建账号 · '+roles[b.role];break;
    }
    case 'editUser':case 'deleteUser':{
      allow(u,'admin','security');
      const x=find(s.users,b.id),member=memberRoles.includes(x.role);
      check(member||u.role==='security','平台级账号由安全管理员管理',403);
      check(x.id!==u.id,'不能在此修改或删除自己的账号');
      target=x.account+' · '+x.name+' · '+roles[x.role];
      if(a==='deleteUser'){
        check(member||s.users.some(y=>y.id!==x.id&&y.role===x.role&&!y.disabled),'必须保留一位该角色的有效账号');
        ensureRemovable(s,'users',x.id);
        revokeUserAccess(s,x);
        (s.retiredUsers??={})[x.id]=x.account;
        s.users=s.users.filter(y=>y!==x);title='删除账号';
      }else{
        check(['pw','auth','sso','provider','disabled','account','tenant'].every(k=>!Object.hasOwn(b,k)),'不能修改账号、认证信息、状态或租户',403);
        const role=b.role===undefined?x.role:b.role,dept=b.dept===undefined?x.dept:b.dept;
        check(role===x.role||u.role==='security'&&member&&memberRoles.includes(role),'无权变更此角色',403);
        check(member?find(s.depts,dept).tenant===x.tenant:!dept,'部门不属于该账号的租户');
        const nextName=name();
        if(dept!==x.dept||role!==x.role){
          target+=' · '+find(s.depts,x.dept).name;
          revokeUserAccess(s,x);
        }
        Object.assign(x,{name:nextName,dept,role});title='编辑账号';
        target+=' → '+x.name+' · '+roles[role]+(member?' · '+find(s.depts,dept).name:'');
      }
      break;
    }
    case 'toggleUser':{
      allow(u,'security');const x=find(s.users,b.id);check(x!==u,'不能停用自己');
      check(x.disabled||s.users.some(y=>y!==x&&x.role===y.role&&!y.disabled)||!['admin','security','audit'].includes(x.role),'必须保留一位该角色的有效账号');
      x.disabled=!x.disabled;x.rev=(x.rev||0)+1;title=x.disabled?'停用账号':'启用账号';target=x.account;break;
    }
    case 'node':{
      admin();const t=tenant();unique(s.nodes,name());check(types.includes(b.kind),'接入类型错误');
      const row=add('nodes',{tenant:t,name:name(),kind:b.kind,cluster:'',sim:cfg.demo,count:0,cpu:0,ram:0,util:null,mem:null,seen:0,model:'待采集',host:'—'});
      if(cfg.demo)Object.assign(row,{host:str(b.host,100),count:num(b.count,0,1024),cpu:num(b.cpu,1),ram:num(b.ram,1),model:str(b.model),vram:num(b.vram),util:0,mem:0,seen:Date.now()});
      else {result.secret=token();row.auth=hash(result.secret)}
      title='纳管节点';break;
    }
    case 'drain':case 'removeNode':case 'rotate':{
      admin();const n=find(s.nodes,b.id);target=n.name;
      check(!n.local||a==='drain','内置工作站随启动器管理，不使用外部凭据');
      if(a==='drain'){n.drain=!n.drain;title=n.drain?'暂停调度':'恢复调度'}
      else if(a==='rotate'){check(!n.sim,'演示节点无需凭据');result.secret=token();result.id=n.id;n.auth=hash(result.secret);title='轮换节点凭据'}
      else{check(!s.engines?.some(e=>e.node===n.id),'请先移除该节点上的推理引擎');check(!s.jobs.some(x=>runsOn(x,n.id)),'请先删除节点上的工作负载');s.nodes=s.nodes.filter(x=>x!==n);title='移除节点'}
      break;
    }
    case 'cluster':{
      allow(u,'admin','operator');const t=tenant();
      check(['MaaS','GPU'].includes(b.type),'集群类型错误');
      const prev=b.id?scoped(s,u,'clusters',b.id):null;
      unique(s.clusters.filter(c=>c!==prev&&c.tenant===t),name());
      check(Array.isArray(b.nodes)&&b.nodes.length,'请至少选择一个节点');
      const selected=b.nodes.map(k=>scoped(s,u,'nodes',k));
      check(selected.every(n=>n.tenant===t&&(!n.cluster||n.cluster===prev?.id)),'节点属于其他租户或已被分配');
      if(prev)check(prev.tenant===t&&prev.type===b.type,'已创建的集群不能更换类型或租户');
      const row=prev||add('clusters',{name:name(),type:b.type,tenant:t});
      for(const n of s.nodes)if(n.cluster===row.id&&!selected.includes(n)){
        check(!s.jobs.some(j=>runsOn(j,n.id)&&(reserve(j)||j.kind==='lab')),'节点仍有工作负载或绑定的开发实例');n.cluster='';
      }
      for(const n of selected)n.cluster=row.id;
      row.name=name();target=row.name;title=prev?'编辑集群':'创建集群';break;
    }
    case 'deleteCluster':{
      allow(u,'admin','operator');const c=scoped(s,u,'clusters',b.id);
      check(!s.jobs.some(x=>x.cluster===c.id),'请先删除集群下的服务和实例');
      s.nodes.forEach(n=>{if(n.cluster===c.id)n.cluster=''});s.clusters=s.clusters.filter(x=>x!==c);
      target=c.name;title='删除集群';break;
    }
    case 'templateSave':case 'templateDelete':{
      allow(u,'admin','operator');s.templates??=[];
      if(a==='templateDelete'){
        const entry=scoped(s,u,'templates',b.id);s.templates=s.templates.filter(t=>t!==entry);target=entry.name;title='删除推理模板';
      }else{
        const t=tenant();const list=s.templates.filter(x=>x.tenant===t);
        check(list.length<100,'单租户最多100个自定义模板');unique(list,name());
        add('templates',{...templateSpec(b),tenant:t,name:name(),owner:u.id,created:Date.now()});title='保存推理模板';
      }
      break;
    }
    case 'deploy':{
      allow(u,'admin','operator','user');const c=scoped(s,u,'clusters',b.cluster);
      const kind=b.kind,model=kind==='model',lab=kind==='lab';
      check(['model','lab','app'].includes(kind)&&c.type===(model?'MaaS':'GPU'),'请选择匹配的集群');
      if(model)check(/^[a-zA-Z0-9][\w.-]*$/.test(name()),'服务名须以字母或数字开头，支持短横线、下划线和点');
      unique([...s.jobs,...(s.externals||[])].filter(j=>j.tenant===c.tenant),name());
      const task=model?b.task??'chat':null;
      check(!model||Object.hasOwn(tasks,task),'模型类型无效');
      const mode=model?b.mode??'full':'full';
      check(['full','vgpu'].includes(mode),'GPU分配方式错误');
      const layout=mode==='vgpu'&&String(b.profile).startsWith('create:')?str(b.profile,170).slice(7):null;
      if(layout){admin();check(!cfg.demo&&/^[1-9]g\.\d{1,3}gb(,[1-9]g\.\d{1,3}gb){0,7}$/.test(layout),'无效的分区预设')}
      const omni=task==='image'||task==='video';
      check(!omni||cfg.demo||cfg.omniImage,'请先配置UNIGPU_OMNI_IMAGE及工作端镜像白名单');
      if(b.plan)check(model&&task==='chat'&&!b.engineId&&!b.pd&&mode==='full','推理模板仅支持独占整卡对话服务，请勿混用PD、vGPU或节点绑定引擎');
      const engine=b.plan?deploymentPlan(b):model?resolveEngine(s,b.engineId,c,task,mode,b.pd):{};
      const extra=deployment(b,model,lab,task,mode,{...cfg,engineFamily:engine.engineFamily});
      const image=engine.image?engine.image:extra.pd?cfg.pdImage||'demo/sglang:local':omni?(cfg.omniImage||'demo/omni:local'):model?cfg.modelImage:lab?cfg.labImage:str(b.image,180);
      check(/^[a-zA-Z0-9][\w./:@-]*$/.test(image),'镜像名称不合法');
      if(!cfg.demo&&!lab&&!model)check(cfg.images.includes(image),'镜像未加入管理端允许列表');
      const stored=model&&b.repositoryId?repoSelection(s,u,b.repositoryId,c,task):null;
      if(model&&!stored)check(/^[\w][\w.-]*\/[\w][\w.-]*$/.test(b.model)&&b.model.length<=160,'请输入组织名/模型名');
      const j=add('jobs',{...extra,...engine,tenant:c.tenant,cluster:c.id,name:name(),kind,image,model:model?b.model:'',...stored,task,mode,layout,profile:layout?layout.split(',')[0]:mode==='vgpu'?str(b.profile):'',gpu:engine.plan?engine.plan.cards*engine.plan.machines:extra.pd?extra.pd.prefill+extra.pd.decode:mode==='vgpu'?1:num(b.gpu,model?1:0,128),accelerator:b.accelerator?str(b.accelerator,120):'',
        cpu:num(b.cpu,1,4096),ram:num(b.ram,1,65536),port:model?engine.plan?.api||8000:lab?8888:num(b.port,1,65535),
        owner:u.id,created:Date.now(),secret:token(),rate:byCall(task)?num(b.rate):0,input:model&&!byCall(task)?num(b.input):0,output:task==='chat'?num(b.output):0});
      if(model&&u.role==='user')throw Object.assign(new Error('请由管理员部署计费服务'),{status:403});
      j.placement=b.placement??'pack';
      check(['pack','spread','balanced'].includes(j.placement),'不支持的调度策略');
      const replicas=num(b.replicas??1,1,32);
      check(replicas===1||model&&!j.plan&&!j.pd&&!j.engineId&&!j.layout,'批量部署仅适用于标准模型和非节点绑定引擎');
      check(replicas===1||j.name.length<=57,'批量部署的服务名前缀最多57个字符');
      const occupied=allocationIndex(s,j),excluded=new Set(),batch=[];
      const names=new Set([...s.jobs,...(s.externals||[])].filter(x=>x.tenant===j.tenant).map(x=>x.name.toLowerCase()));
      for(let i=0;i<replicas;i++){
        const next=i?{...j,id:id(),secret:token(),name:j.name+'-'+(i+1)}:j;
        if(i)check(!names.has(next.name.toLowerCase()),'批量服务名已存在：'+next.name,409);
        schedule(s,next,cfg.demo,occupied,excluded);
        occupied.add(next);
        if(b.distinct===true||b.distinct==='yes')excluded.add(next.node);
        batch.push(next);
      }
      if(replicas>1){
        s.jobs.splice(1,0,...batch.slice(1));
        result.ids=batch.map(x=>x.id);target+=' × '+replicas;
      }
      title='部署'+({model:'模型',lab:'实例',app:'应用'})[kind];break;
    }
    case 'start':case 'stop':case 'deleteJob':case 'price':{
      const j=scoped(s,u,'jobs',b.id);check(u.role!=='user'||j.owner===u.id,'仅能操作自己创建的实例',403);
      target=j.name;
      if(a==='price'){allow(u,'admin','operator');check(j.kind==='model','该资源不支持定价');if(byCall(j.task))j.rate=num(b.rate);else{j.input=num(b.input);j.output=j.task==='embedding'?0:num(b.output)}title='调整计量单价'}
      if(a==='start'){check(j.status==='stopped','请先停止');if(j.engineId)resolveEngine(s,j.engineId,find(s.clusters,j.cluster),j.task,j.mode,j.pd);schedule(s,j,cfg.demo);title='启动'}
      if(a==='stop'){check(j.status!=='stopped','已停止');j.status=cfg.demo?'stopped':'stopping';j.desired='stopped';if(cfg.demo&&j.ranks)for(const r of j.ranks)r.status='stopped';title='停止'}
      if(a==='deleteJob'){check(!s.routes?.some(r=>r.targets.some(t=>t.id===j.id)),'请先在AI网关中解除对该模型的引用');check(j.status==='stopped','请先停止并等待资源释放');s.jobs=s.jobs.filter(x=>x!==j);title='删除工作负载'}
      break;
    }
    case 'book':{
      allow(u,'admin','operator','user');const t=tenant();unique(s.books.filter(x=>x.tenant===t),name());
      add('books',{name:name(),desc:String(b.desc||'').slice(0,180),tenant:t,owner:u.id});title='创建知识库';break;
    }
    case 'doc':case 'deleteBook':case 'deleteDoc':{
      const book=scoped(s,u,'books',b.book);check(u.role!=='user'||book.owner===u.id,'仅创建人或管理员可编辑',403);
      if(a==='doc'){add('docs',{book:book.id,name:name(),content:str(b.content,240000),time:Date.now()});title='导入文档'}
      else if(a==='deleteBook'){s.books=s.books.filter(x=>x!==book);s.docs=s.docs.filter(x=>x.book!==book.id);title='删除知识库';target=book.name}
      else{const d=find(s.docs,b.id);check(d.book===book.id,'不属于该知识库');s.docs=s.docs.filter(x=>x!==d);title='删除文档';target=d.name}
      break;
    }
    case 'key':{
      allow(u,'admin','operator','user');const t=tenant();result.secret='ug-'+token();
      let grants;
      if(b.access==='limited'||b.grants!==undefined){
        const routed=s.managedTenants?.includes(t);
        const candidates=routed?(s.routes||[]):s.jobs.filter(j=>j.kind==='model'&&(!j.task||j.task==='chat'));
        check(Array.isArray(b.grants)&&b.grants.length>0&&b.grants.length<=256,'请至少选择一个授权模型');
        const ids=[...new Set(b.grants)];
        check(ids.every(id=>candidates.some(r=>r.id===id&&r.tenant===t&&(!routed||r.enabled))),'授权目标不存在、已停用或不属于当前租户',403);
        grants={type:routed?'route':'job',ids};
      }
      add('keys',{name:name(),tenant:t,user:u.id,grants,auth:hash(result.secret),prefix:result.secret.slice(0,10),created:Date.now()});title='创建API密钥';break;
    }
    case 'revoke':{
      const k=scoped(s,u,'keys',b.id);check(u.role!=='user'||k.user===u.id,'无权撤销',403);
      s.keys=s.keys.filter(x=>x!==k);title='撤销API密钥';target=k.name;break;
    }
    default:check(false,'未知操作');
  }
  event(s,u,title,target);
  return result;
}
