import {check,str,num,id,tasks} from './data.mjs';

// Shared by the controller, deployment form's offline demo and the worker.
export function repoAccess(u){
 check(u&&['admin','operator'].includes(u.role)&&!u.disabled,'仅系统管理员或租户管理员可管理模型仓库',403);
}
export function repoFind(s,u,key){
 repoAccess(u);
 const r=s.repositories?.find(x=>x.id===key&&(u.role==='admin'||x.tenant===u.tenant));
 check(r,'模型版本不存在或不属于当前租户',404);
 return r;
}
export function repoIdentity(b){
 const model=str(b.model,160),revision=str(b.revision||'master',80);
 check(/^[\w][\w.-]*\/[\w][\w.-]*$/.test(model),'模型ID格式应为 组织名/模型名');
 check(/^[\w][\w.-]*$/.test(revision),'版本仅支持字母、数字、下划线、短横线和点');
 return {model,revision};
}
export function modelPath(value){
 check(typeof value==='string'&&value.length>0&&value.length<=240&&value===value.normalize('NFC')&&
  value.split('/').every(part=>part.length>0&&part.length<=160&&!/^\s|[. ]$|[<>:"\\|?*\x00-\x1f\x7f]|^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)),
  '不支持的模型文件路径');
 return value;
}
export const isModelAsset=path=>/\.(?:safetensors|json|txt|model|vocab|tiktoken|merges|bpe|jinja|jinja2|yaml|yml|md|spm|tekken)$/i.test(path)||/^LICENSE(?:\.[a-z]+)?$/i.test(path);
export function repoManifest(entries,limit){
 check(Array.isArray(entries)&&entries.length>0&&entries.length<=5000,'请选择包含配置和权重的模型目录，最多5000个文件');
 const files=[],seen=new Set(),skipped=[];
 let bytes=0;
 for(const x of entries){
  const path=modelPath(x?.path);
  if(!isModelAsset(path)){skipped.push(path);continue}
  const size=num(x.size,0,limit);
  check(!seen.has(path.toLowerCase()),'存在重名文件，请检查目录大小写');
  seen.add(path.toLowerCase());
  bytes+=size;
  check(Number.isSafeInteger(bytes)&&bytes<=limit,'模型超过单版本存储限制，请检查UNIGPU_MODEL_LIMIT_MIB',413);
  const f={path,size};
  if(x.sha256){check(/^[0-9a-f]{64}$/i.test(x.sha256),'无效的文件摘要');f.expected=x.sha256.toLowerCase()}
  files.push(f);
 }
 check(files.some(x=>/^(config|model_index)\.json$/.test(x.path)&&x.size),'目录根部需要config.json或model_index.json');
 check(files.some(x=>x.path.endsWith('.safetensors')&&x.size>8),'此版本需要Safetensors权重，未发现可用的.safetensors文件');
 files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 for(const f of files){
  const parts=f.path.split('/');parts.pop();
  while(parts.length){check(!seen.has(parts.join('/').toLowerCase()),'文件与目录同名');parts.pop()}
 }
 return {files,bytes,skipped};
}
export function repoCreate(s,u,b,source,manifest,sim=false){
 repoAccess(u);
 const {model,revision}=repoIdentity(b);
 const tenant=s.tenants.find(t=>t.id===b.tenant&&(u.role==='admin'||u.tenant===t.id));
 check(tenant,'请选择当前权限范围内的租户',403);
 check(typeof b.task==='string'&&Object.hasOwn(tasks,b.task),'模型类型无效');
 s.repositories??=[];
 check(!s.repositories.some(x=>x.tenant===tenant.id&&x.model.toLowerCase()===model.toLowerCase()&&x.revision===revision),'该租户已存在这个模型版本，请更换版本或查看已有记录',409);
 const r={id:id(),tenant:tenant.id,owner:u.id,model,revision,task:b.task,source,...manifest,
  status:sim?'ready':source==='local'?'uploading':'syncing',created:Date.now(),updated:Date.now(),error:''};
 s.repositories.unshift(r);
 return r;
}
export function repoRemove(s,u,key){
 const r=repoFind(s,u,key);
 check(!s.jobs.some(j=>j.repositoryId===r.id),'仍有模型服务引用此版本，请先解除引用并删除服务',409);
 s.repositories=s.repositories.filter(x=>x.id!==key);
 return r;
}
export function repoSummary(r){
 const {files,skipped,...other}=r;
 const done=files.filter(f=>f.digest||r.status==='ready');
 return {...other,count:files.length,skippedCount:skipped.length,complete:done.length,received:done.reduce((a,f)=>a+f.size,0)};
}
export function repoSelection(s,u,key,cluster,task){
 const r=repoFind(s,u,key);
 check(r.tenant===cluster.tenant&&r.task===task&&r.status==='ready','请选择同租户、同类型且已就绪的模型版本',409);
 return {repositoryId:r.id,model:r.model,modelRevision:r.revision,modelSource:r.source};
}
const sampleModels=[
 ['Qwen/Qwen3-8B',16,'chat'],['Qwen/Qwen3-0.6B',1.2,'chat'],['deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',15,'chat'],
 ['BAAI/bge-m3',2.3,'embedding'],['BAAI/bge-reranker-v2-m3',2.3,'rerank'],['Qwen/Qwen3-Embedding-0.6B',1.2,'embedding'],
 ['Qwen/Qwen3-32B',65,'chat'],['Qwen/Qwen3-14B',29,'chat'],['Qwen/Qwen3-Reranker-0.6B',1.2,'rerank'],['Qwen/Qwen4-35B-A3B',113.68,'chat']
];
function sampleManifest(model){
 const size=sampleModels.find(x=>x[0]===model)?.[1]||1;
 return repoManifest([{path:'config.json',size:860},{path:'tokenizer.json',size:4500123},{path:'model.safetensors',size:Math.round(size*1e9)}],2**40);
}
export function demoRepositories(s){
 if(s.repositories)return;
 s.repositories=[];
 if(!s.tenants.some(t=>t.id==='ai'))return;
 for(const [model,,task] of [sampleModels[3],sampleModels[0]])repoCreate(s,{role:'admin',id:'admin'},{tenant:'ai',model,task,revision:'master'},'modelscope',sampleManifest(model),true);
}
export function simulateRepository(s,u,op,b){
 repoAccess(u);
 if(op==='catalog'){
  const q=String(b.search||'').toLowerCase(),list=sampleModels.filter(([name])=>name.toLowerCase().includes(q));
  return {total:list.length,models:list.slice((b.page-1)*8,b.page*8).map(([model,,task])=>({model,task,tags:[tasks[task]]}))};
 }
 if(op==='preview')return {...repoIdentity(b),...sampleManifest(b.model)};
 if(op==='inspect')return repoManifest(b.files,2**40);
 if(op==='detail')return repoFind(s,u,b.id);
 if(op==='remove'){repoRemove(s,u,b.id);return {ok:true}}
 check(['sync','begin'].includes(op),'模拟环境不支持此操作');
 const local=op==='begin';
 return {id:repoCreate(s,u,b,local?'local':'modelscope',local?repoManifest(b.files,2**40):sampleManifest(b.model),true).id};
}
