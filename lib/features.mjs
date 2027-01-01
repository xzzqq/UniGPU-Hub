import {check,str,num,id} from './data.mjs';

export const protocols=['LDAP','OIDC','CAS','OAuth2','SAML2'];
function validDraft(value){
 try{
  const spec=JSON.parse(value);
  return spec?.method==='mtp'&&Number.isInteger(spec.num_speculative_tokens)&&spec.num_speculative_tokens>=1&&spec.num_speculative_tokens<=8&&
   Object.keys(spec).every(k=>['method','num_speculative_tokens','index_share_for_mtp_iteration'].includes(k))&&
   (!('index_share_for_mtp_iteration' in spec)||typeof spec.index_share_for_mtp_iteration==='boolean');
 }catch{return false}
}
export function deployment(b,model,lab,task,mode,cfg){
 const opt={};
 if(model){
  const ram=num(b.ram??32,1,65536);
  opt.shm=num(b.shm??Math.min(ram,(b.gpu||b.plan?.cards||1)>1?16:2),1,512);
  check(opt.shm<=ram,'共享内存不能超过容器内存上限');
 }
 if(model&&b.pd!=null)check(typeof b.pd==='boolean','PD模式无效');
 if(model&&b.pd){
  check(task==='chat'&&mode==='full','PD分离需要对话模型与独占整卡');
  check(cfg.demo||cfg.engineFamily==='sglang'||cfg.pdImage,'请配置UNIGPU_PD_IMAGE');
  opt.pd={prefill:num(b.prefill,1,64),decode:num(b.decode,1,64)};
 }
 if(model&&mode==='vgpu'&&b.profile==='custom'){
  opt.slice={core:num(b.core,1,100),memory:num(b.memory,1,1048576)};
 }
 if(model&&b.params!=null){
  check(Array.isArray(b.params)&&b.params.length<=20,'参数最多20项');
  const sg=!!opt.pd||cfg.engineFamily==='sglang';
  const kv={};
  for(const item of b.params){
   const k=str(item?.key,60),v=str(item?.value,256);
   if(k==='trust-remote-code')check(false,'禁止执行模型仓库脚本，请使用内置分词器的受信镜像');
   const vllm=!sg&&cfg.engineFamily!=='ascend'&&task==='chat';
   check(!Object.hasOwn(kv,k),'参数重复');
   const allowed={
    'max-model-len':!sg&&/^[1-9]\d{1,6}$/.test(v),'max-num-seqs':!sg&&/^[1-9]\d{0,3}$/.test(v),
    'gpu-memory-utilization':!sg&&/^0\.\d{1,4}$/.test(v)&&+v>0,
    'dtype':/^(auto|float16|bfloat16|float32)$/.test(v),
    'kv-cache-dtype':vllm&&/^(auto|fp8|fp8_e4m3|fp8_e5m2|nvfp4)$/.test(v),
    'reasoning-parser':vllm&&/^(qwen4|qwen3|deepseek_r1)$/.test(v),
    'attention-config.indexer_kv_dtype':vllm&&v==='fp8',
    'speculative-config':vllm&&validDraft(v),
    'max-num-batched-tokens':vllm&&/^[1-9]\d{1,6}$/.test(v),
    'enable-prefix-caching':vllm&&/^(true|false)$/.test(v),
    'disable-flashinfer-autotune':vllm&&/^(true|false)$/.test(v),
    'enforce-eager':vllm&&v==='true',
    'seed':!sg&&/^\d{1,9}$/.test(v),
    'context-length':sg&&/^[1-9]\d{1,6}$/.test(v),
    'mem-fraction-static':sg&&/^0\.\d{1,4}$/.test(v)&&+v>0,
    'max-running-requests':sg&&/^[1-9]\d{0,3}$/.test(v)
   };
   check(Object.hasOwn(allowed,k)&&allowed[k]&&!['image','video'].includes(task),'参数名、参数值或引擎不匹配，请检查 '+k);
   kv[k]=v;
  }
  opt.params=kv;
 }
 return opt;
}
export function setupProvider(s,u,b,cfg){
 check(u.role==='security','请使用安全管理员账号',403);
 const protocol=b.protocol;
 check(protocols.includes(protocol),'认证协议无效');
 check(typeof b.enabled==='boolean','启用状态无效');
 const enabled=b.enabled;
 check(!enabled||cfg.demo||cfg.sso,'管理端未配置可信代理密钥');
 const name=str(b.name,40);
 const path=str(b.path,150);
 check(/^\/[a-zA-Z0-9_-]+(\/[a-zA-Z0-9_-]+)*$/.test(path)&&!/^\/(api|v1|worker|auth)(\/|$)/.test(path),'请输入同域代理入口，例如 /identity/oidc');
 const claim=str(b.claim,80);
 check(/^[\w.@:/-]+$/.test(claim),'属性名称无效');
 s.providers??=[];
 check(!s.providers.some(p=>p.protocol!==protocol&&p.path===path),'入口路径已被其他协议使用');
 s.providers=s.providers.filter(p=>p.protocol!==protocol);
 s.providers.push({name,protocol,path,claim,enabled});
 return name;
}
export function benchPlan(s,u,b){
 check(['admin','operator'].includes(u.role),'无权执行压测',403);
 const j=s.jobs.find(j=>j.id===b.job&&j.kind==='model'&&(!j.task||j.task==='chat')&&(u.role==='admin'||u.tenant===j.tenant));
 check(j&&j.status==='running'&&s.nodes.some(n=>n.id===j.node&&n.seen&&(n.sim||Date.now()-n.seen<90000)),'请选择同租户的在线对话模型',403);
 const levels=[...new Set(str(b.levels,40).split(/[,，]/).map(v=>num(v.trim(),1,64)))].sort((a,b)=>a-b);
 check(levels.length<=6,'最多6档并发');
 const count=num(b.count,1,128);
 check(count>=levels.at(-1),'单档请求数不能小于最高并发');
 return {id:id(),job:j.id,tenant:j.tenant,model:j.name,levels,count,limit:num(b.limit,1,1024),slo:num(b.slo,1,60000),time:Date.now(),rows:[],state:'running'};
}
export function benchRow(c,items,elapsed){
 const good=items.filter(x=>x&&Number.isFinite(x.latency));
 const percentile=(key,p)=>{const values=good.map(x=>x[key]).filter(Number.isFinite).sort((a,b)=>a-b);return values[Math.ceil(p*values.length)-1]??null};
 const output=good.reduce((a,x)=>a+x.output,0);
 return {c,n:items.length,ok:good.length,output,tps:output*1000/Math.max(1,elapsed),rps:good.length*1000/Math.max(1,elapsed),ttftSamples:good.filter(x=>Number.isFinite(x.ttft)).length,p50:percentile('ttft',.5),p95:percentile('ttft',.95),p99:percentile('ttft',.99),latency:percentile('latency',.99),elapsed};
}
export function simulateBench(plan){
 const rows=[];
 for(const c of plan.levels){
   const items=Array.from({length:plan.count},(_,i)=>{
    const ttft=Math.round((64+c*4+c*c*1.2)*(.87+(i*17%43)/100));
    return {ttft,latency:Math.round(ttft+plan.limit*(9+.9*c)),output:plan.limit};
   });
   rows.push(benchRow(c,items,Math.ceil(plan.count/c)*Math.max(...items.map(x=>x.latency))));
 }
 return {...plan,rows,state:'done',demo:true};
}
