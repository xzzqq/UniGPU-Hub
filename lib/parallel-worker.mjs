import os from 'node:os';
import {existsSync} from 'node:fs';
import {networkReport} from './parallel.mjs';
import {pinnedImage} from './engines.mjs';
import {check} from './data.mjs';

export function discoverFabric(env,interfaces=os.networkInterfaces(),platform=process.platform,exists=existsSync){
 if(platform!=='linux'||!env.UNIGPU_DIST_ADDR||!env.UNIGPU_DIST_IFACE)return null;
 const addr=env.UNIGPU_DIST_ADDR,iface=env.UNIGPU_DIST_IFACE;
 if(!interfaces[iface]?.some(x=>!x.internal&&x.family==='IPv4'&&x.address===addr))return null;
 try{
  const fabric=networkReport({addr,iface,hcas:(env.UNIGPU_DIST_HCA||'').split(',').filter(Boolean)});
  fabric.hcas=fabric.hcas.filter(k=>{
   const [name,port]=k.split(':');
   return exists('/dev/infiniband')&&exists('/sys/class/infiniband/'+name+'/ports/'+port);
  });
  return fabric;
 }catch{return null}
}
export function planArgs(j,args,params,fabric){
 const p=j.plan,dist=p.machines>1;
 check(j.kind==='model'&&!j.engineId&&p.cards===j.slots.length&&p.tp*p.pp===j.gpu&&p.cards*p.machines===j.gpu&&Number.isInteger(j.rank)&&j.rank>=0&&j.rank<p.machines,'分布式任务与本机资源不匹配');
 if(dist){
  check(fabric&&fabric.addr===j.addr&&fabric.iface===j.iface,'分布式地址未在本机授权或网卡已变更');
  args.push('--network=host','-e','NCCL_SOCKET_IFNAME=='+j.iface,'-e','GLOO_SOCKET_IFNAME='+j.iface,'-e','VLLM_HOST_IP='+j.addr);
  if(p.network==='roce'){
   check(j.hca&&j.hca.split(',').every(k=>fabric.hcas.includes(k)),'RoCE网卡或设备不可用');
   args.push('--device=/dev/infiniband','--ulimit','memlock=-1:-1','-e','NCCL_IB_DISABLE=0','-e','NCCL_NET=IB','-e','NCCL_IB_HCA=='+j.hca);
   if(p.gid!=null)args.push('-e','NCCL_IB_GID_INDEX='+p.gid);
   if(p.tc!=null)args.push('-e','NCCL_IB_TC='+p.tc);
  }else args.push('-e','NCCL_IB_DISABLE=1','-e','NCCL_NET=Socket');
 }
 const image=j.launchImage||j.image;
 check(!j.launchImage||pinnedImage(image),'镜像ID无效');
 const common=['--served-model-name',j.name,'--host',dist?j.addr:'0.0.0.0','--port',String(p.api)];
 const ranks=dist?['--nnodes',String(p.machines),'--node-rank',String(j.rank)]:[];
 args.push('--pull=never','--init');
 if(p.family==='sglang'){
  if(dist)ranks.push('--dist-init-addr',j.masterAddr+':'+p.master);
  return [...args,'--entrypoint','python3',image,'-m','sglang.launch_server','--model-path',j.model,'--tp-size',String(p.tp),...ranks,...common,'--api-key',j.secret,...params];
 }
 if(dist)ranks.push('--distributed-executor-backend','mp','--master-addr',j.masterAddr,'--master-port',String(p.master),...(j.rank?['--headless']:[]));
 return [...args,'--entrypoint','vllm',image,'serve',j.model,'--tensor-parallel-size',String(p.tp),'--pipeline-parallel-size',String(p.pp),...ranks,...common,...params];
}
