import {check,str,num,id,online} from './data.mjs';
import {engineReference,pinnedImage} from './engines.mjs';
import {deployment} from './features.mjs';

export const runsOn=(j,node)=>j.ranks?j.ranks.some(r=>r.node===node):j.node===node;
export const localJobs=(jobs,node)=>jobs.filter(j=>runsOn(j,node)).map(j=>j.ranks?{...j,slots:j.ranks.find(r=>r.node===node).slots,gpu:j.plan.cards}:j);
export function templateSpec(b){
 const family=b.family;
 check(['vllm','sglang'].includes(family),'仅支持vLLM和SGLang');
 const model=str(b.model,160);
 check(/^[\w][\w.-]*\/[\w][\w.-]*$/.test(model),'请填写组织名/模型名');
 const image=engineReference(b.image).image;
 const params=deployment({params:b.params||[]},true,false,'chat','full',{engineFamily:family}).params;
 const machines=num(b.machines,1,16),cards=num(b.cards,1,64);
 check(machines*cards<=128,'总卡数超过128');
 const tp=num(b.tp,1,128);
 check(machines*cards%tp===0&&(family==='sglang'?tp===machines*cards:tp===cards||tp===machines*cards),'并行度须匹配每机卡数或总卡数，SGLang使用总卡数作为TP');
 return {family,model,image,params:Object.entries(params).map(([key,value])=>({key,value})),cards,machines,tp};
}
export function deploymentPlan(b){
 const spec=templateSpec({...b,model:b.model||'local/model',family:b.plan.family,image:b.plan.image,cards:b.plan.cards,machines:b.plan.nodes?.length,tp:b.plan.tp});
 const {machines,cards,tp,family}=spec;
 check(Array.isArray(b.plan.nodes)&&new Set(b.plan.nodes).size===machines&&b.plan.nodes.every(k=>typeof k==='string'&&k.length<=80),'节点不能重复');
 const network=machines===1?'bridge':b.plan.network;
 check(machines===1||['tcp','roce'].includes(network),'请选择TCP或RoCE');
 const option=v=>v==null||v===''?null:num(v,0,255);
 const api=machines===1?8000:num(b.plan.api,1024,65535);
 const master=machines===1?null:num(b.plan.master,1024,65535);
 check(api!==master,'API端口不能与通信端口相同');
 const links=network==='roce'?b.plan.links:null;
 if(links)check(Array.isArray(links)&&links.length===machines,'每台节点都需要配置HCA');
 const plan={family,machines,cards,tp,pp:cards*machines/tp,nodes:b.plan.nodes,network,api,master,
  gid:network==='roce'?option(b.plan.gid):null,tc:network==='roce'?option(b.plan.tc):null,
  links:network==='roce'?b.plan.nodes.map((_,i)=>str(links?.[i],180)):[],
  title:str(b.plan.title||'自定义部署',80)};
 return {plan,image:spec.image,engineFamily:family,engineName:family==='sglang'?'SGLang':'vLLM'};
}
export function networkReport(x){
 if(!x)return null;
 check(typeof x.addr==='string'&&Number(x.addr.split('.')[0])<224&&x.addr.split('.').length===4&&x.addr.split('.').every(v=>/^(0|[1-9]\d{0,2})$/.test(v)&&+v<=255)&&!/^(0|127)\./.test(x.addr),'通信地址无效');
 check(typeof x.iface==='string'&&/^[\w.-]{1,15}$/.test(x.iface),'网卡名无效');
 check(Array.isArray(x.hcas)&&x.hcas.length<=32&&x.hcas.every(k=>typeof k==='string'&&/^[\w.-]{1,32}:[1-9]\d?$/.test(k)),'HCA格式错误');
 return {addr:x.addr,iface:x.iface,hcas:[...new Set(x.hcas)]};
}
export function assignPlan(s,j,sim,held,remaining){
 const p=j.plan,dist=p.machines>1;
 check(p.cards*p.machines<=remaining,'总卡数超过租户剩余配额');
 let model;
 const ranks=p.nodes.map((key,rank)=>{
  const n=s.nodes.find(n=>n.id===key&&n.tenant===j.tenant&&n.cluster===j.cluster);
  check(n&&n.kind!=='Kubernetes'&&!n.drain&&online(n),'节点不属于该集群、已离线或暂停调度');
  check(sim?/nvidia/i.test(n.model):n.runtime&&n.nvidia&&n.templateSupport&&(!j.repositoryId||n.repositorySupport),'需要新版NVIDIA Docker工作节点');
  check(!model||model===n.model,'跨机推理要求各节点GPU型号相同');model=n.model;
  const peers=localJobs(held,key);
  check(peers.reduce((v,x)=>v+x.cpu,j.cpu)<=n.cpu&&peers.reduce((v,x)=>v+x.ram,j.ram)<=n.ram,n.name+' 的CPU或内存不足');
  const slots=Array.from({length:n.count},(_,i)=>i).filter(i=>!n.cards?.[i]?.mig&&!peers.some(x=>x.slots.includes(i))).slice(0,p.cards);
  check(slots.length===p.cards,n.name+' 的空闲整卡不足');
  const net=dist?(sim?{addr:n.host,iface:'ens5f0',hcas:['mlx5_0:1','mlx5_1:1']}:n.fabric):null;
  if(dist){
   check(net,n.name+' 未启用分布式网络');
   check(!peers.some(x=>x.plan?.machines>1),'跨机任务需独占节点通信环境，请选择其他节点');
   if(p.network==='roce'){
    const keys=p.links[rank].split(',');
    check(new Set(keys).size===keys.length&&keys.every(k=>net.hcas.includes(k)),n.name+' 未批准所选HCA端口');
   }
  }
  return {node:key,rank,slots,addr:net?.addr,iface:net?.iface,hca:p.links[rank],status:sim?'running':'pending'};
 });
 check(!dist||new Set(ranks.map(r=>r.addr)).size===ranks.length,'不同节点通信IP重复');
 Object.assign(j,{ranks,node:ranks[0].node,slots:ranks[0].slots,gpu:p.cards*p.machines,status:sim?'running':'pending',desired:'running',publicPort:null,run:id(),error:'',launchImage:null});
}
export function rankReport(j,n,report){
 if(report.run!==j.run)return;
 const r=j.ranks.find(r=>r.node===n.id);
 if(j.desired==='stopped'){
  if(report.status!=='stopped')return;
  r.status='stopped';
  if(j.ranks.every(x=>x.status==='stopped'))Object.assign(j,{status:'stopped',publicPort:null});
  return;
 }
 if(j.status==='failed')return;
 const state=report.status;
 check(['prepared','failed','pending','running'].includes(state),'节点状态错误');
 if(state==='prepared'){
  if(j.launchImage)return;
  check(pinnedImage(report.imageId),'未取得镜像ID');
  r.imageId=report.imageId;r.status=state;
  if(j.ranks.every(x=>x.status==='prepared')){
   if(j.ranks.some(x=>x.imageId!==r.imageId)){j.status='failed';j.desired='stopped';j.error='各节点镜像ID不一致，请使用同一摘要';return}
   j.launchImage=r.imageId;
  }
  return;
 }
 if(state==='running')check(j.launchImage,'镜像准备尚未完成');
 r.status=state;
 if(state==='failed'){
  j.status='failed';j.desired='stopped';j.error=n.name+' · '+String(report.error||'执行失败').slice(0,160);j.publicPort=null;return;
 }
 if(!r.rank&&state==='running'){
  r.port=num(report.publicPort,1024,65535);
  check(j.plan.machines===1||r.port===j.plan.api,'服务端口与配置不匹配');
 }
 j.status=j.ranks.every(x=>x.status==='running')?'running':'pending';
 j.publicPort=j.status==='running'?j.ranks[0].port:null;
}
export function rankJob(j,n){
 if(!j.ranks)return j;
 const r=j.ranks.find(r=>r.node===n.id);
 const desired=j.status==='failed'?'stopped':j.desired;
 const job={...j,node:r.node,slots:r.slots,rank:r.rank,desired,masterAddr:j.ranks[0].addr,addr:r.addr,iface:r.iface,hca:r.hca};
 delete job.ranks;
 return job;
}
