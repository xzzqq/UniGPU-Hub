for(const key of Object.keys(process.env))if(key.startsWith('AAOS_'))process.env['UNIGPU_'+key.slice(5)]??=process.env[key];
import {discoverFabric,planArgs} from './lib/parallel-worker.mjs';
import {stageModel} from './lib/model-files.mjs';
import {resolve,isAbsolute,basename} from 'node:path';
import {modelUserArgs,probeImage,tailLogs,diagnose,redact} from './lib/runtime.mjs';
import {engineQueue,pinnedRunImage} from './lib/engine-worker.mjs';
import {existsSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {promisify} from 'node:util';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import net from 'node:net';
const exec=promisify(execFile);
const cli=async(file,args)=> (await exec(file,args,{timeout:60000,maxBuffer:16*1024*1024,windowsHide:true})).stdout.trim();
export function k8sInfo(data,resources){
  const members=data.items.map(k=>{
    const cap=k.status.allocatable||{}, devices=Object.entries(cap).filter(([key])=>resources.includes(key));
    return {host:k.metadata.name,count:devices.reduce((a,[,b])=>a+Number(b),0),model:devices.map(([a])=>a).join(', ')||'CPU',
      ready:k.status.conditions?.some(c=>c.type==='Ready'&&c.status==='True')||false}
  });
  return {host:os.hostname(),members,model:[...new Set(members.filter(m=>m.count).map(x=>x.model))].join(', ')||'CPU',
    count:members.reduce((a,x)=>a+x.count,0),cpu:0,ram:0,runtime:false};
}
// One DCGM endpoint per Kubernetes member, configured locally by an operator.
export function dcgmCards(member,raw){
  const slots=Array.from({length:member.count},()=>({}));
  for(const line of raw.split(/\r?\n/)){
    const match=/^DCGM_FI_DEV_([A-Z0-9_]+)\{(.*)\}\s+([0-9.eE+-]+)/.exec(line);
    if(!match||/GPU_I_ID="\d+"|UUID="MIG-/.test(match[2]))continue;
    const slot=slots[Number(/(?:^|,)\s*gpu="(\d+)"/.exec(match[2])?.[1])];
    const v=Number(match[3]);
    if(!slot||!Number.isFinite(v)||v<0||v>1e14)continue;
    slot[match[1]]=v;
    slot.model=/modelName="([^"]+)"/.exec(match[2])?.[1]||slot.model;
  }
  const reading=(value,max)=>value>=0&&value<=max?Math.round(value):null;
  return slots.map((s,local)=>{
    const mem=k=>reading(s[k+'_BYTES']!=null?s[k+'_BYTES']/1048576:s[k],1000000);
    const used=mem('FB_USED'),free=mem('FB_FREE'),total=mem('FB_CAPACITY')??(used!=null&&free!=null?used+free:null);
    return {member:member.host,local,model:s.model||member.model,util:reading(s.GPU_UTIL,100),used,total,
      mem:used!=null&&total?Math.min(100,Math.round(100*used/total)):null,temp:reading(s.GPU_TEMP,200),power:reading(s.POWER_USAGE??s.POWER_USAGE_WATTS,10000)};
  });
}
export async function inventory(env=process.env,run=cli,allowDocker=true,deviceExists=existsSync){
  if(env.UNIGPU_KIND==='Kubernetes'){
    const info=k8sInfo(JSON.parse(await run('kubectl',['get','nodes','-o','json'])),(env.UNIGPU_RESOURCES||'nvidia.com/gpu,amd.com/gpu,huawei.com/Ascend910,hygon.com/dcu').split(','));
    if(env.UNIGPU_DCGM_URLS&&info.count<5000){
      const sources=JSON.parse(env.UNIGPU_DCGM_URLS);
      const batches=await Promise.all(info.members.sort((a,b)=>a.host.localeCompare(b.host)).map(async m=>{
        let raw='';
        if(m.ready&&m.count&&Object.hasOwn(sources,m.host)){
          try{
            const r=await fetch(sources[m.host],{signal:AbortSignal.timeout(4000),redirect:'error'});
            if(r.ok)raw=await r.text();
          }catch{}
        }
        return dcgmCards(m,raw);
      }));
      info.cards=batches.flat().map((c,index)=>({...c,index}));
      for(const k of ['util','mem']){
        const sample=info.cards.filter(c=>c[k]!=null);
        if(sample.length)info[k]=Math.round(sample.reduce((a,c)=>a+c[k],0)/sample.length);
      }
    }
    return info;
  }
  const n={host:os.hostname(),cpu:os.cpus().length,ram:Math.floor(os.totalmem()/2**30),model:'CPU',count:0,runtime:false};
  if(allowDocker)try{await run('docker',['version','--format','{{.Server.Version}}']);n.runtime=true}catch{}
  try{
    const fields='name,memory.total,utilization.gpu,memory.used,temperature.gpu,power.draw,mig.mode.current,index,uuid';
    const lines=(await run('nvidia-smi',['--query-gpu='+fields,'--format=csv,noheader,nounits'])).split(/\r?\n/).map(x=>x.split(',').map(y=>y.trim()));
    if(lines.length&&lines.every(x=>+x[1]>0)){
      const reading=v=>v!==''&&Number.isFinite(+v)?Math.round(+v):null;
      const cards=lines.map(([model,total,util,used,temp,power,mode,index,uuid],i)=>({uuid,
        index:reading(index)??i,model,total:+total,used:reading(used),util:reading(util),
        mem:reading(used)==null?null:Math.min(100,Math.round(used*100/total)),temp:reading(temp),power:reading(power),
        mig:mode==='Enabled',partitions:[]
      })).sort((a,b)=>a.index-b.index);
      if(cards.some(card=>card.mig)){
        let parent;
        const tree=await run('nvidia-smi',['-L']).catch(()=>'');
        for(const line of tree.split(/\r?\n/)){
          const gpu=/^GPU (\d+):/.exec(line);
          if(gpu){parent=cards[+gpu[1]];continue}
          const child=/^\s*MIG\s+(\S+)\s+Device\s+(\d+):\s+\(UUID:\s*(MIG-[\w/-]+)\)/i.exec(line);
          if(child&&parent?.mig){
            const memory=Number(/(\d+)gb/i.exec(child[1])?.[1]);
            if(memory)parent.partitions.push({profile:child[1],part:+child[2],uuid:child[3],memory});
          }
        }
        for(const card of cards){
          const layout=approvedLayout(env,card.uuid);
          if(layout&&card.mig&&!card.partitions.length&&tree.includes('(UUID: '+card.uuid+')'))card.plan=layout;
        }
      }
      const models=[...new Set(cards.map(x=>x.model))];
      const avg=k=>{const data=cards.filter(x=>x[k]!=null);return data.length?Math.round(data.reduce((a,x)=>a+x[k],0)/data.length):null};
      Object.assign(n,{model:models.join(' + '),count:lines.length,nvidia:models.length===1,cards,
        vram:Math.round(cards[0].total/1024),util:avg('util'),mem:avg('mem')});
    }
  }catch{}
  n.templateSupport=true;n.fabric=discoverFabric(env);
  n.repositorySupport=true;
  n.engineSupport=true;
  n.engineRepos=(env.UNIGPU_ENGINE_REPOS||'').split(',').map(x=>x.trim()).filter(Boolean);
  if(n.nvidia){
   try{n.driver=(await run('nvidia-smi',['--query-gpu=driver_version','--format=csv,noheader'])).split(/\r?\n/)[0]}catch{}
   if(n.runtime)try{n.toolkit=!!JSON.parse(await run('docker',['info','--format','{{json .Runtimes}}'])).nvidia}catch{}
  }
  const count=Number(env.UNIGPU_ASCEND_COUNT||0);
  if(!n.count&&n.runtime&&Number.isSafeInteger(count)&&count>0&&count<=128&&
     Array.from({length:count},(_,i)=>'/dev/davinci'+i).every(path=>deviceExists(path))){
    try{
      const runtimes=JSON.parse(await run('docker',['info','--format','{{json .Runtimes}}']));
      const info=await run('npu-smi',['info']);
      if(runtimes?.ascend&&info.trim())Object.assign(n,{ascend:true,model:env.UNIGPU_ASCEND_MODEL||'Ascend NPU',count,vram:Number(env.UNIGPU_VRAM||0)});
    }catch{}
  }
  if(!n.count&&env.UNIGPU_GPU_MODEL){n.model=env.UNIGPU_GPU_MODEL;n.count=Number(env.UNIGPU_GPU_COUNT||0);n.vram=Number(env.UNIGPU_VRAM||0)}
  n.hami=!!env.UNIGPU_HAMI_LIB&&existsSync(env.UNIGPU_HAMI_LIB);
  n.pd=!!env.UNIGPU_PD_IMAGE;
  return n;
}
// Operator-managed, physical GPU UUID allowlist. No resets, repartitioning or deletions.
function approvedLayout(env,uuid){
  if(!/^GPU-[0-9a-f-]{36}$/i.test(uuid||''))return;
  let raw;
  try{raw=JSON.parse(env.UNIGPU_MIG_LAYOUTS||'{}')[uuid]}catch{return}
  if(typeof raw==='string'&&/^[1-9]g\.\d{1,3}gb(,[1-9]g\.\d{1,3}gb){0,7}$/.test(raw)&&new Set(raw.split(',')).size===1)return raw;
}
export async function provision(j,env=process.env,run=cli){
  const uuid=j.partition.card,layout=approvedLayout(env,uuid);
  if(!layout||layout!==j.layout||layout.split(',')[0]!==j.profile)throw Error('MIG预设不在工作端许可清单中');
  const info=await inventory(env,run);
  if(info.cards?.[j.slots[0]]?.plan!==layout||info.cards[j.slots[0]].uuid!==uuid)throw Error('MIG设备状态已变化，请重新检查');
  const list=await run('nvidia-smi',['mig','-i',uuid,'-lgi']);
  if(!/No GPU instances found/i.test(list)||/MIG \d+g\./i.test(list))throw Error('无法确认设备为空，未创建分区');
  await run('nvidia-smi',['mig','-i',uuid,'-cgi',layout,'-C']);
  return {status:'pending'};
}
// Same-node SGLang workers share a private network namespace, not GPU slots.
const pdSupervisor=`
import os, subprocess, sys, time, signal, urllib.request
model, name, p, d = sys.argv[1:5]
children = []
def spawn(module, *args):
    children.append(subprocess.Popen([sys.executable, "-m", module, *args]))
def guard():
    if any(proc.poll() is not None for proc in children):
        raise SystemExit(1)
    time.sleep(1)
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
try:
    for role, port, start, tp in [("prefill", "30000", "0", p), ("decode", "30001", p, d)]:
        spawn("sglang.launch_server", "--model-path", model, "--served-model-name", name,
              "--disaggregation-mode", role, "--host", "127.0.0.1", "--port", port,
              "--base-gpu-id", start, "--tp-size", tp, *sys.argv[5:])
    for port in ("30000","30001"):
        while True:
            guard()
            try:
                with urllib.request.urlopen("http://127.0.0.1:"+port+"/health", timeout=3): break
            except OSError: pass
    spawn("sglang_router.launch_router", "--pd-disaggregation", "--prefill", "http://127.0.0.1:30000", "8998",
          "--decode", "http://127.0.0.1:30001", "--host", "0.0.0.0", "--port","8000","--api-key",os.environ["VLLM_API_KEY"])
    while True: guard()
finally:
    for proc in children:
        if proc.poll() is None: proc.terminate()
`;
function container(j){
  if(!/^[0-9a-f]{16}$/.test(j.id))throw Error('无效任务标识');
  return 'aaos-'+j.id;
}
export function dockerArgs(j,env=process.env,modelDir,fabric=discoverFabric(env)){
  if(env.UNIGPU_WORKER_TENANT&&j.tenant!==env.UNIGPU_WORKER_TENANT)throw Error('任务不属于当前工作节点绑定的租户');
  const name=container(j),bind=env.UNIGPU_BIND||'127.0.0.1';
  const allowed=(env.UNIGPU_ALLOWED_IMAGES||'vllm/vllm-openai:latest,quay.io/jupyter/pytorch-notebook:latest,nginx:alpine').split(',').map(v=>v.trim());
  const image=j.engineId?pinnedRunImage(j,env):j.image;
  if((!j.engineId&&!allowed.includes(j.image))||!/^[a-zA-Z0-9][\w./:@-]*$/.test(j.image)||!net.isIPv4(bind))throw Error('工作端未批准此镜像或绑定地址无效');
  const args=['run','-d','--name',name,'--label','aaos.managed='+j.id,'--security-opt=no-new-privileges','--pids-limit','2048','--cpus',String(j.cpu),'--memory',j.ram+'g'];
  if(env.UNIGPU_WORKER_NETWORK){
    const network=env.UNIGPU_WORKER_NETWORK;
    if(!env.UNIGPU_WORKER_TENANT||!/^unigpu-[a-z0-9_-]{1,63}$/.test(network)||j.plan?.machines>1)
      throw Error('专用网络需绑定租户且使用unigpu-前缀，不支持跨机主机网络');
    args.push('--network',network);
  }
  if(!(j.plan?.machines>1))args.push('-p',bind+'::'+j.port);
  if(j.repositoryId){
    if(j.kind!=='model'||!/^[0-9a-f]{16}$/.test(j.repositoryId)||!modelDir||!isAbsolute(modelDir)||basename(modelDir)!==j.repositoryId||/[,"\r\n]/.test(modelDir))throw Error('模型目录无效，请检查工作端存储路径');
    if(j.qwen4)args.push(...modelUserArgs());
    args.push('--mount','type=bind,source='+modelDir+',target=/models/unigpu,readonly','-e','HF_HUB_OFFLINE=1','-e','TRANSFORMERS_OFFLINE=1');
    j={...j,model:'/models/unigpu'};
  }
  if(j.engineId)args.push('--pull=never');
  if(j.engineFamily==='ascend'){
    if(j.mode!=='full'||!j.slots.length||!j.slots.every(i=>Number.isInteger(i)&&i>=0&&i<Number(env.UNIGPU_ASCEND_COUNT)))throw Error('昇腾NPU配置或编号无效');
    args.push('--runtime=ascend','-e','ASCEND_VISIBLE_DEVICES='+j.slots.join(','));
  }
  if(j.slice){
    const lib=env.UNIGPU_HAMI_LIB;
    if(!lib||!/^\/[\w.\/-]+$/.test(lib)||!existsSync(lib)||j.slots.length!==1)throw Error('工作端未安装HAMi-core');
    args.push('-v',lib+':/opt/unigpu/libvgpu.so:ro','-e','LD_PRELOAD=/opt/unigpu/libvgpu.so','-e','CUDA_DEVICE_SM_LIMIT='+j.slice.core,'-e','CUDA_DEVICE_MEMORY_LIMIT='+j.slice.memory+'m');
  }
  if(j.mode==='vgpu'&&!j.slice&&!/^MIG-[\w/-]+$/.test(j.partition?.uuid||''))throw Error('缺少MIG分区标识');
  if(j.slots.length&&j.engineFamily!=='ascend')args.push('--gpus','"device='+(j.mode==='vgpu'&&!j.slice?j.partition.uuid:j.slots.join(','))+'"');
  if(j.kind==='lab')args.push('-v',name+'-work:/home/jovyan/work','-e','JUPYTER_TOKEN='+j.secret);
  if(j.kind==='model')args.push('--shm-size',String(j.shm??2)+'g','-e','VLLM_API_KEY='+j.secret);
  const omni=['image','video'].includes(j.task);
  const params=Object.entries(j.params||{}).flatMap(([k,v])=>{
    if(k==='disable-flashinfer-autotune'&&v==='false')return [];
    if(['enable-prefix-caching','disable-flashinfer-autotune','enforce-eager'].includes(k))return ['--'+(v==='false'?'no-':'')+k];
    return ['--'+k,v];
  });
  if(j.plan)return planArgs(j,args,params,fabric);
  if(j.pd){
    if((j.engineId?j.engineFamily!=='sglang':j.image!==env.UNIGPU_PD_IMAGE)||j.slots.length!==j.pd.prefill+j.pd.decode)throw Error('PD镜像或卡数不匹配');
    return [...args,'--init','--entrypoint','python3',image,'-c',pdSupervisor,j.model,j.name,String(j.pd.prefill),String(j.pd.decode),...params];
  }
  if(j.engineId){
    const tp=String(j.mode==='vgpu'?1:j.gpu);
    const common=['--served-model-name',j.name,'--host','0.0.0.0','--port','8000'];
    if(j.engineFamily==='sglang')return [...args,'--entrypoint','python3',image,'-m','sglang.launch_server','--model-path',j.model,...common,'--tp-size',tp,'--api-key',j.secret,...params];
    return [...args,'--entrypoint','vllm',image,'serve',j.model,...common,'--tensor-parallel-size',tp,...params,...(['embedding','rerank'].includes(j.task)?['--runner','pooling']:[])];
  }
  if(omni)args.push('--entrypoint','vllm');
  args.push(j.image);
  if(j.kind==='model'){
    if(omni)args.push('serve',j.model,'--omni','--host','0.0.0.0','--port','8000');
    else{
      args.push('--model',j.model,'--served-model-name',j.name,'--tensor-parallel-size',String(j.mode==='vgpu'?1:j.gpu));
      args.push(...params);
      if(['embedding','rerank'].includes(j.task))args.push('--runner','pooling');
    }
  }
  return args;
}
async function reconcile(j,ctx){
  const stage=(stage,logs='',hint='')=>{
    if(j.kind==='model')reports.set(j.id,{status:'pending',run:j.run,diagnostic:{stage,logs,hint}});
  };
  const name=container(j);
  const found=await cli('docker',['ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}']);
  if(found){
    const label=await cli('docker',['inspect','--format','{{index .Config.Labels "aaos.managed"}}',name]);
    if(label!==j.id)throw Error('同名容器不属于本平台');
  }
  if(j.desired==='stopped'){
    if(found)await cli('docker',['rm','-f',name]);
    return {status:'stopped'};
  }
  if(j.partition?.pending)return provision(j);
  if(!found){
    stage('核验模型文件与分片');
    const modelDir=j.repositoryId?await stageModel(j,{...ctx,stopped:()=>desired.get(j.id)!=='running'}):undefined;
    if(desired.get(j.id)!=='running')return {status:'pending'};
    const args=dockerArgs(j,process.env,modelDir);
    if(j.qwen4){
      stage('检查'+j.gpu+'卡环境与分词器');
      const probe=await probeImage(j.imageId,j.slots,modelDir);
      if(probe.error||!probe.native||!probe.flashinfer||probe.count!==j.slots.length)throw Error('Qwen4自检失败 · '+(probe.error||'CUDA设备或原生分词器不可用'));
    }
    stage('准备容器镜像');
    if(j.plan&&!j.launchImage){
      try{await exec('docker',['pull',j.image],{timeout:1800000,maxBuffer:50*1024*1024,windowsHide:true})}
      catch{await cli('docker',['image','inspect',j.image,'--format','{{.Id}}'])}
      const imageId=await cli('docker',['image','inspect',j.image,'--format','{{.Id}}']);
      return {status:'prepared',imageId};
    }
    if(!j.engineId&&!j.plan)try{await exec('docker',['pull',j.image],{timeout:1800000,maxBuffer:50*1024*1024,windowsHide:true})}
    catch{await cli('docker',['image','inspect','--format','{{.Id}}',j.image])}
    if(desired.get(j.id)!=='running')return {status:'pending'};
    stage('启动推理容器');
    await cli('docker',args);
  }
  const running=await cli('docker',['inspect','--format','{{.State.Running}}',name]);
  const logs=j.kind==='model'?await tailLogs(name,j.secret):'';
  if(running!=='true'){
    const oom=await cli('docker',['inspect','--format','{{.State.OOMKilled}}',name]).catch(()=>'');
    const hint=diagnose(oom==='true'?'OOMKilled':logs);
    return {status:'failed',error:'容器已退出 · '+hint,diagnostic:{stage:'启动失败',logs,hint}};
  }
  const waiting={status:'pending',diagnostic:{stage:'加载权重，等待健康检查',logs}};
  if(j.plan&&j.rank>0)return {status:'running'};
  const port=j.plan?.machines>1?j.plan.api:Number((await cli('docker',['port',name,j.port+'/tcp'])).split('\n')[0].split(':').at(-1));
  if(!port)throw Error('未取得端口映射');
  const host=j.plan?.machines>1?j.addr:process.env.UNIGPU_BIND==='0.0.0.0'?'127.0.0.1':process.env.UNIGPU_BIND||'127.0.0.1';
  const uri='http://'+host+':'+port;
  try{
    const r=await fetch(uri+(j.kind==='model'?'/health':'/'),{headers:j.pd||j.engineFamily==='sglang'?{authorization:'Bearer '+j.secret}:{},signal:AbortSignal.timeout(3500),redirect:'manual'});
    await r.body?.cancel();
    if(j.kind==='model'&&!r.ok)return waiting;
    return {status:'running',publicPort:port,diagnostic:{stage:'健康检查通过',logs}};
  }catch{return waiting}
}
const busy=new Set(),reports=new Map(),desired=new Map();
function reconcileJobs(data,ctx){
  for(const key of reports.keys())if(!data.jobs.some(j=>j.id===key)){reports.delete(key);desired.delete(key)}
  for(const j of data.jobs){
    desired.set(j.id,j.desired);
    if(busy.has(j.id))continue;
    if(j.plan&&reports.get(j.id)?.run!==j.run)reports.delete(j.id);
    if(j.plan&&j.desired==='running'&&!j.launchImage&&reports.get(j.id)?.status==='prepared')continue;
    if((j.plan||j.partition?.pending||j.repositoryId)&&j.desired==='running'&&reports.get(j.id)?.status==='failed')continue;
    busy.add(j.id);
    reconcile(j,ctx).then(report=>reports.set(j.id,{...report,run:j.run})).catch(e=>{
      const logs=redact(e.stderr,j.secret);
      const error=e.message.startsWith('Command failed')?'Docker执行失败 · '+diagnose(logs):redact(e.message,j.secret).slice(0,150);
      reports.set(j.id,{status:'failed',error,run:j.run,diagnostic:{stage:'部署失败',logs,hint:error}});
    }).finally(()=>busy.delete(j.id));
  }
}
function cpuTotals(){
  let all=0,idle=0;
  for(const {times} of os.cpus()){
    for(const t of Object.values(times))all+=t;
    idle+=times.idle;
  }
  return {all,idle};
}

export async function localInfo(execution=false,previous=null){
  // Paths, callbacks and string values must never authorize local Docker execution.
  execution = execution === true;
  const env={...process.env,UNIGPU_KIND:'工作站',UNIGPU_GPU_MODEL:''};
  // Embedded jobs must not be sent to an unrelated remote Docker context.
  let permitted=false;
  if(execution){
    try{
      const host=process.env.DOCKER_HOST||await cli('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}']);
      permitted=/^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/i.test(host)&&!process.env.DOCKER_CONTEXT;
    }catch{}
  }
  const info=await inventory(env,cli,permitted);
  const now=cpuTotals(),delta=previous&&now.all-previous.all;
  return {...info,execution,platform:os.type()+' '+os.release()+' / '+os.arch(),
    processor:os.cpus()[0]?.model.trim()||os.arch(),totalMiB:Math.round(os.totalmem()/1048576),
    freeMiB:Math.round(os.freemem()/1048576),
    cpuUsage:delta>0?Math.max(0,Math.min(100,Math.round(100*(1-(now.idle-previous.idle)/delta)))):null};
}

export async function runEmbedded(submit,signal,execution=false,localPath,localRoot){
  const queue=engineQueue({localPath});
  let previous=cpuTotals();
  while(!signal.aborted){
    try{
      const info=await localInfo(execution,previous);
      previous=cpuTotals();
      if(signal.aborted)break;
      const data=submit(info,[...reports].map(([id,row])=>({id,...row})),queue.reports());
      if(!signal.aborted && info.execution === true && info.runtime){queue.sync(data.engines);reconcileJobs(data,{localRoot})}
    }catch(e){console.error('本机采集失败',e.message.slice(0,160))}
    try{await sleep(10000,null,{signal})}catch{break}
  }
}
export async function runAgent(){
  const {UNIGPU_SERVER='http://127.0.0.1:8787',UNIGPU_NODE,UNIGPU_SECRET,UNIGPU_KIND='Docker'}=process.env;
  if(!UNIGPU_NODE||!UNIGPU_SECRET)throw Error('请先在控制台纳管节点并设置接入凭据');
  const server=new URL(UNIGPU_SERVER);
  const queue=engineQueue({server,node:UNIGPU_NODE,secret:UNIGPU_SECRET});
  if(server.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(server.hostname))throw Error('跨主机接入请使用HTTPS');
  for(;;){
    try{
      const info=await inventory();
      const r=await fetch(new URL('/worker/sync',server),{redirect:'error',method:'POST',headers:{authorization:'Bearer '+UNIGPU_SECRET,'Content-Type':'application/json'},
        body:JSON.stringify({id:UNIGPU_NODE,kind:UNIGPU_KIND,tenant:process.env.UNIGPU_WORKER_TENANT,info,engineReports:queue.reports(),reports:[...reports].map(([id,row])=>({id,...row}))}),signal:AbortSignal.timeout(15000)});
      const data=await r.json();if(!r.ok)throw Error(data.error);
      const pinned=process.env.UNIGPU_WORKER_TENANT;
      if(pinned&&(data.tenant!==pinned||[...data.engines,...data.jobs].some(x=>x.tenant!==pinned)))throw Error('控制面下发的任务与工作节点租户不匹配');
      if(info.runtime)queue.sync(data.engines);
      reconcileJobs(data,{server,node:UNIGPU_NODE,secret:UNIGPU_SECRET,cache:resolve(process.env.UNIGPU_MODEL_CACHE||os.homedir()+'/.unigpu/models')});
    }catch(e){console.error('同步失败',e.message.slice(0,150))}
    await new Promise(resolve=>setTimeout(resolve,10000));
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)runAgent();
