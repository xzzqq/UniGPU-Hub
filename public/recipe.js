'use strict';
// Read one declarative preset. No shell, remote includes or YAML constructors.
function parseRecipe(raw){
 const source=raw.trim();
 if(!source||source.length>65536)throw Error('请粘贴单个模板，最多64KiB');
 const props=Object.create(null),ignored=new Set(),args=[];
 const scalar=v=>String(v).trim().replace(/^(["'])(.*)\1$/,'$2');
 const single=(k,v)=>{
  if(k in props)throw Error('发现重复字段 '+k+'，请仅保留一种部署规格');
  if(typeof v!=='string'&&typeof v!=='number')throw Error('不支持字段格式 '+k);
  props[k]=scalar(v);
 };
 const aliases={model:'model',model_id:'model',huggingface_repo_id:'model',model_scope_model_id:'model',modelscope_model_id:'model',backend:'family',engine:'family',family:'family',image:'image',gpu_count:'gpu',cards:'cards',machines:'machines',tp:'tp',nnodes:'machines',pp:'pp'};
 const containers=['models','specs','model_sets','spec','variants','configs','config','model_configs','catalog','model_spec','templates'];
 const sensitive=/^(env|environment|entrypoint|pre_start_argv|pre_start|command|volumes|mounts|devices|privileged|runtime|secrets|scripts?|assets|token|api_key|docker_args|security_opt)$/i;
 const tokens=value=>{
  if(typeof value!=='string')throw Error('参数必须使用字符串');
  const v=value.trim().replace(/^\[|\]$/g,'');
  for(const x of v.split(/[\s,]+/).filter(Boolean))args.push(scalar(x));
 };
 function field(k,v){
  if(sensitive.test(k))throw Error('请先移除执行指令、密钥或挂载字段 '+k);
  if(Object.hasOwn(aliases,k))return single(aliases[k],v);
  if(!containers.includes(k))ignored.add(k);
 }
 function walk(o,depth=0){
  if(depth>8||!o||typeof o!=='object')throw Error('请选择一个模型和一份规格');
  if(Array.isArray(o)){
   if(o.length!==1)throw Error('请只粘贴一个模型的一份spec');return walk(o[0],depth+1);
  }
  for(const [k,v] of Object.entries(o)){
   if(containers.includes(k))walk(v,depth+1);
   else if(['args','backend_parameters'].includes(k))Array.isArray(v)?v.forEach(tokens):tokens(v);
   else if(k==='params'){
    const pairs=Array.isArray(v)?v.map(x=>[x.key,x.value]):Object.entries(v);
    for(const [key,value] of pairs)args.push('--'+key,String(value));
   }else field(k,v);
  }
 }
 if(/^[{[]/.test(source))walk(JSON.parse(source));
 else if(/^(vllm\s+serve|python3?\s+-m\s+sglang\.launch_server)\s+/.test(source)){
  const cmd=source.replace(/\\\r?\n/g,' ').split(/\s+/);
  if(cmd[0]==='vllm'){single('family','vllm');single('model',cmd[2]);args.push(...cmd.slice(3))}
  else{single('family','sglang');args.push(...cmd.slice(3))}
 }else{
  let list=false;
  for(let line of source.split('\n')){
   line=line.trim().replace(/(^|\s+)#.*$/,'').trim();
   if(!line)continue;
   if(list&&line.startsWith('- ')){tokens(line.slice(2));continue}
   const m=/^(?:-\s+)?([\w-]+)\s*:\s*(.*)$/.exec(line);
   if(!m||/^[!&*|>]/.test(m[2]))throw Error('只支持单条常用YAML字段或启动参数，不支持脚本、锚点和多行表达式');
   const [,k,v]=m;
   list=['args','backend_parameters'].includes(k);
   if(list){if(v)tokens(v)}
   else field(k,v);
  }
 }
 const params=[];
 for(let i=0;i<args.length;i++){
  const m=/^--([\w-]+)(?:=(.+))?$/.exec(args[i]);if(!m)throw Error('无法识别参数，请检查启动命令');
  const key=m[1],value=scalar(m[2]??args[++i]??'');
  if(!value||value.startsWith('-'))throw Error('不支持无值参数 --'+key);
  if(['model','model-path','host','port'].includes(key)&&/^\$\{(?:GPUWORKS_)?(?:MODEL_PATH|API_HOST|API_PORT)\}$/.test(value)){ignored.add(key+' 已由平台接管');continue}
  if(['tp','tp-size','tensor-parallel-size'].includes(key))single('tp',value);
  else if(['pp','pp-size','pipeline-parallel-size'].includes(key))single('pp',value);
  else if(key==='nnodes')single('machines',value);
  else if(['model-path','model'].includes(key))single('model',value);
  else if(['max-model-len','gpu-memory-utilization','max-num-seqs','seed','dtype','context-length','mem-fraction-static','max-running-requests'].includes(key)&&/^[\w.]+$/.test(value))params.push({key,value});
  else throw Error('暂不支持启动参数 --'+key+'，请核对后删除该参数');
 }
 const family=props.family?.toLowerCase();
 if(new Set(params.map(k=>k.key)).size!==params.length||params.some(k=>!(family==='sglang'?['context-length','mem-fraction-static','max-running-requests','dtype']:['max-model-len','max-num-seqs','gpu-memory-utilization','dtype','seed']).includes(k.key)))throw Error('参数重复或与推理引擎不匹配');
 if(!['vllm','sglang'].includes(family))throw Error('需要指定backend或engine为vLLM或SGLang');
 if(!/^[\w][\w.-]*\/[\w][\w.-]*$/.test(props.model||''))throw Error('请提供明确的组织名/模型名，暂不支持本地路径或变量');
 const machines=Number(props.machines??props.pp??1);
 const cards=Number(props.cards??props.gpu??(Number(props.tp||1)*Number(props.pp||1)/machines));
 const tp=Number(props.tp|| (family==='sglang'?machines*cards:cards));
 if(![machines,cards,tp].every(n=>Number.isInteger(n)&&n>0&&n<=128)||machines>16||cards>64||props.pp&&Number(props.pp)*tp!==machines*cards)throw Error('节点数、卡数与并行度不一致，请手动指定每机cards');
 if(/model_?scope_model_id/.test(source))ignored.add('请先在模型仓库同步ModelScope版本并选择本地文件');
 if(props.image&&!/^[\w][\w.:@/-]*$/.test(props.image))throw Error('请先把镜像占位符替换为实际的仓库与版本');
 if(!props.image)ignored.add('未指定镜像，已选系统建议值');
 return {name:props.model.split('/')[1],model:props.model,family,cards,machines,tp,image:props.image||(family==='sglang'?'lmsysorg/sglang:latest':'vllm/vllm-openai:latest'),params,ignored:[...ignored]};
}
