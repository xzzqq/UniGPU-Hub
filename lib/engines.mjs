import {check,str,id} from './data.mjs';

export const engineCatalog={
 vllm:{name:'vLLM',device:'NVIDIA GPU',repo:'vllm/vllm-openai',tag:'latest',tasks:['chat','embedding','rerank']},
 sglang:{name:'SGLang',device:'NVIDIA GPU',repo:'lmsysorg/sglang',tag:'latest',tasks:['chat']},
 ascend:{name:'vLLM-Ascend',device:'昇腾 NPU',repo:'quay.io/ascend/vllm-ascend',tag:'v0.11.0',tasks:['chat']}
};
export const pinnedImage=v=>typeof v==='string'&&/^sha256:[0-9a-f]{64}$/.test(v);
export function engineCompatible(n,family){
 if(!n||!n.count||n.kind==='Kubernetes')return false;
 if(n.sim)return family==='ascend'?/昇腾|ascend/i.test(n.model):/NVIDIA/i.test(n.model);
 return n.engineSupport&&n.runtime&&(family==='ascend'?n.ascend:n.nvidia);
}
export function engineReference(image){
 const value=str(image,180);
 const match=/^((?:[a-z0-9][a-z0-9.-]*:[0-9]{1,5}\/)?(?:[a-z0-9]+(?:[._-][a-z0-9]+)*\/)*[a-z0-9]+(?:[._-][a-z0-9]+)*)(?::([a-zA-Z0-9_][\w.-]{0,127})|@(sha256:[a-f0-9]{64}))$/.exec(value);
 check(match,'请填写完整镜像名及版本标签，或使用仓库名@sha256:摘要');
 return {image:value,repo:match[1],version:match[2]||match[3]};
}
export function engineInput(s,u,b){
 check(['admin','operator'].includes(u.role),'无权管理推理引擎',403);
 const n=s.nodes.find(n=>n.id===b.node);
 check(n&&n.tenant===b.tenant&&(u.role==='admin'||n.tenant===u.tenant),'请选取本租户的工作节点',403);
 check(typeof b.family==='string'&&Object.hasOwn(engineCatalog,b.family),'请选择支持的引擎');
 check(engineCompatible(n,b.family),'节点需要匹配的加速卡、Docker和新版Agent');
 check(['community','upload'].includes(b.source),'镜像来源错误');
 const ref=engineReference(b.image);
 check(b.source!=='upload'||!ref.image.includes('@'),'上传时请填写归档内的完整镜像名和标签');
 check(!b.supportsPd||b.family==='sglang','PD分离需要SGLang');
 check(!(s.engines||[]).some(e=>e.node===n.id&&e.image===ref.image&&e.family===b.family),'此节点已登记该引擎版本');
 return {...ref,name:str(b.name,60),tenant:n.tenant,node:n.id,family:b.family,source:b.source,supportsPd:!!b.supportsPd};
}
export function configureEngine(s,u,b,cfg,archive){
 check(['admin','operator'].includes(u.role),'无权管理推理引擎',403);
 s.engines??=[];
 let e,title;
 if(b.action==='engineSave'){
  const input=engineInput(s,u,b);
  check(input.source!=='upload'||cfg.demo||pinnedImage(archive?.digest),'请通过文件上传接口导入镜像');
  e={...input,id:archive?.key||id(),created:Date.now(),enabled:true};
  if(archive)Object.assign(e,{digest:archive.digest,bytes:archive.bytes});
  s.engines.unshift(e);
  title=e.source==='upload'?'上传引擎镜像':'拉取引擎镜像';
 }else{
  e=s.engines.find(e=>e.id===b.id);
  check(e&&(u.role==='admin'||e.tenant===u.tenant),'无权访问该引擎',403);
  if(b.action==='engineDelete'){
   check(!s.jobs.some(j=>j.engineId===e.id),'请先删除引用该版本的模型服务');
   s.engines=s.engines.filter(x=>x!==e);
   return {title:'移除推理引擎',e};
  }
  if(b.action==='engineSwitch'){
   check(e.status==='ready','仅就绪版本支持启停');
   e.enabled=!e.enabled;
   return {title:e.enabled?'启用推理引擎':'停用推理引擎',e};
  }
  check(b.action==='engineRetry'&&(['approval','failed'].includes(e.status)||e.family==='vllm'&&e.status==='ready'&&!s.jobs.some(j=>j.engineId===e.id)),'仅等待核验和失败的任务允许重试');
  delete e.probe;title='重试引擎准备';
 }
 Object.assign(e,{attempt:id(),status:cfg.demo?'ready':'pending',error:'',updated:Date.now()});
 return {title,e};
}
export function resolveEngine(s,engineId,c,task,mode,pd){
 if(!engineId||engineId==='default')return {};
 const e=(s.engines||[]).find(x=>x.id===engineId&&x.tenant===c.tenant);
 check(e&&e.enabled&&e.status==='ready','推理引擎未就绪、已停用或不属于当前租户',409);
 const n=s.nodes.find(x=>x.id===e.node&&x.cluster===c.id&&x.tenant===c.tenant);
 check(engineCompatible(n,e.family)&&(n.sim||pinnedImage(e.imageId)),'引擎与集群、节点或加速卡不匹配');
 check(engineCatalog[e.family].tasks.includes(task)&&(!pd||e.supportsPd),'此引擎不支持选定的任务或PD模式');
 check(e.family!=='ascend'||mode==='full','昇腾适配器仅支持整卡');
 return {engineId:e.id,engineNode:e.node,engineFamily:e.family,engineName:e.name,engineSource:e.source,
  imageId:e.imageId,engineDigest:e.digest,image:e.image};
}
export function checkQwenDeployment(s,j,sim){
 if(sim||j.kind!=='model'||j.plan?.machines>1)return;
 const repo=s.repositories?.find(x=>x.id===j.repositoryId);
 const target=/^Qwen\/Qwen4-35B-A3B(?:-FP8)?$/i.test(j.model);
 if(!target&&!repo?.profile?.qwen4)return;
 if(j.engineFamily==='sglang'||j.engineFamily==='ascend')return;
 check(repo?.profile?.qwen4,'请在模型仓库同步并校验Qwen4，再选择已就绪版本。旧版本需重新校验');
 const engine=s.engines?.find(x=>x.id===j.engineId&&x.imageId===j.imageId);
 check(engine?.probe?.native&&!engine.probe.error&&engine.probe.cuda&&engine.probe.flashinfer,'请选择通过CUDA、FlashInfer和原生Qwen4分词器检查的vLLM引擎。请在推理引擎页检测镜像',409);
 check(j.task==='chat'&&j.mode==='full'&&[1,2,4,8,16].includes(j.gpu),'Qwen4单机方案要求整卡对话服务，TP为1、2、4、8或16');
 const fp8=/-FP8$/i.test(j.model);
 check(j.ram>=(fp8?32:64),'Qwen4主机内存不足，BF16建议128GiB，FP8建议64GiB');
 check(j.gpu===1||j.shm>=8,'Qwen4多卡部署至少配置8GiB共享内存，建议16GiB');
 const n=s.nodes.find(x=>x.id===engine.node);
 const total=n.cards?.length?Math.min(...n.cards.map(c=>c.total))/1024:n.vram;
 if(total)check(total*j.gpu>=(fp8?39.7:72.7)*1e9/2**30,'显存低于Qwen4常驻权重估算值，请增加整卡数');
 j.qwen4=true;
}
export function demoEngines(s){
 if(s.engines)return;
 s.engines=[];
 if(!s.nodes.some(n=>n.sim&&n.tenant==='ai'&&n.cluster==='c0'))return;
 const node={id:id(),name:'npu-cn-01',model:'昇腾 910B',host:'10.24.6.11',kind:'Docker',tenant:'ai',cluster:id(),
  count:8,cpu:128,ram:1024,vram:64,seen:Date.now(),sim:true,util:0,mem:0};
 s.nodes.push(node);
 s.clusters.push({id:node.cluster,name:'昇腾推理集群',type:'MaaS',tenant:'ai'});
 for(const family of ['ascend','sglang','vllm']){
  const n=family==='ascend'?node:s.nodes.find(n=>n.sim&&n.cluster==='c0'&&n.id==='n6');
  if(!n)continue;
  const x=engineCatalog[family];
  configureEngine(s,{role:'admin'},{action:'engineSave',node:n.id,family,name:x.name,tenant:'ai',source:'community',
    image:x.repo+':'+x.tag,supportsPd:family==='sglang'},{demo:true});
 }
}
