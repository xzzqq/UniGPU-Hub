import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {open,readFile,lstat,rename,mkdir,unlink} from 'node:fs/promises';
import {join,dirname,resolve,posix} from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {check} from './data.mjs';
import {modelPath} from './repository.mjs';

export function modelFolder(root,key){
 check(typeof key==='string'&&/^[a-f0-9]{16}$/.test(key),'模型编号无效');
 return resolve(root,key);
}
export const assetPath=(root,f)=>join(root,...modelPath(f.path).split('/'));
export async function digestMatches(root,f){
 const path=assetPath(root,f);
 const stat=await lstat(path).catch(()=>null);
 if(!stat?.isFile()||stat.size!==f.size||!f.digest)return false;
 const h=createHash('sha256');
 for await(const c of createReadStream(path))h.update(c);
 return h.digest('hex')===f.digest;
}
// A partial file is reusable only with the immutable source digest.
function partialName(root,f){
 return join(root,'.part-'+createHash('sha256').update(f.path+'\0'+f.expected).digest('hex'));
}
export async function partialSize(root,f){
 if(!f.expected)return 0;
 const st=await lstat(partialName(root,f)).catch(()=>null);
 return st?.isFile()&&st.size<f.size?st.size:0;
}
export async function downloadAsset(client,r,root,f,progress,signal){
 const start=await partialSize(root,f);
 const result=await client.file(r,f,signal,start);
 return receiveAsset(root,f,start?result.body:result,progress,signal,
  f.expected?{temp:partialName(root,f),offset:start?result.offset:0}:undefined);
}
export async function receiveAsset(root,f,stream,progress=()=>{},signal,resume){
 const dest=assetPath(root,f);
 await mkdir(dirname(dest),{recursive:true,mode:0o700});
 const temp=resume?.temp??join(root,'.transfer-'+randomUUID());
 let bytes=resume?.offset||0;
 if(!bytes&&resume)await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e});
 const handle=await open(temp,bytes?'a':'wx',0o600);
 const h=createHash('sha256');
 try{
  if(bytes){
   check((await handle.stat()).size===bytes,'续传文件长度发生变化');
   progress(bytes);
   for await(const chunk of createReadStream(temp,{signal}))h.update(chunk);
  }
  const meter=new Transform({transform(c,enc,done){
   bytes+=c.length;
   if(bytes>f.size)return done(Object.assign(Error('文件超过声明大小'),{status:413}));
   h.update(c);progress(bytes);done(null,c);
  }});
  await pipeline(stream,meter,handle.createWriteStream(),{signal});
  const digest=h.digest('hex');
  check(bytes===f.size,'传输不完整，请重新传输该文件',400);
  check(!f.expected||f.expected===digest,'文件SHA-256与来源清单不一致',409);
  check(!f.digest||f.digest===digest,'工作节点收到的文件SHA-256有误',409);
  if(f.path.endsWith('.safetensors'))await checkWeights(temp,bytes);
  await rename(temp,dest);
  return digest;
 }catch(err){
  await handle.close().catch(()=>{});
  if(!resume||bytes>=f.size||err.status===409)await unlink(temp).catch(()=>{});
  throw err;
 }
}
async function checkWeights(path,size){
 const fd=await open(path,'r');
 const msg='Safetensors文件头或权重范围无效，请检查文件是否完整';
 try{
  const head=Buffer.alloc(8);
  check((await fd.read(head,0,8,0)).bytesRead===8,msg);
  const length=Number(head.readBigUInt64LE());
  check(length>=2&&length<=32*1024*1024&&length+8<size,msg);
  const buf=Buffer.alloc(length);
  check((await fd.read(buf,0,length,8)).bytesRead===length,msg);
  let obj;
  try{obj=JSON.parse(buf.toString('utf8'))}catch{check(false,msg)}
  check(obj&&typeof obj==='object'&&!Array.isArray(obj),msg);
  const ranges=Object.entries(obj).filter(([k])=>k!=='__metadata__').map(([,v])=>{
   const d=v?.data_offsets;
   check(Array.isArray(d)&&d.length===2&&d.every(Number.isSafeInteger)&&d[0]>=0&&d[1]>=d[0]&&typeof v.dtype==='string'&&Array.isArray(v.shape),msg);
   return d;
  }).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  let offset=0;
  for(const [start,end] of ranges){check(start===offset,msg);offset=end}
  check(offset+length+8===size,msg);
 }finally{await fd.close()}
}
export async function validateModel(root,files){
 const paths=new Set(files.map(f=>f.path));
 let architecture='';
 const weights=files.filter(f=>f.path.endsWith('.safetensors'));
 const weightBytes=weights.reduce((sum,f)=>sum+f.size,0);
 for(const f of files){
  if(!/^(?:config|model_index)\.json$|\.safetensors\.index\.json$/i.test(f.path))continue;
  check(f.size<=32*1024*1024,'模型配置或分片索引过大');
  let data;
  try{data=JSON.parse(await readFile(assetPath(root,f),'utf8'))}catch{check(false,'配置不是有效的JSON文件 · '+f.path)}
  check(data&&typeof data==='object'&&!Array.isArray(data),'模型配置格式不正确');
  if(f.path==='config.json')architecture=String(data.architectures?.[0]||data.model_type||'').slice(0,100);
  if(f.path.endsWith('.safetensors.index.json')){
   const weights=Object.values(data.weight_map||{});
   check(weights.length>0,'分片索引缺少weight_map');
   for(const name of new Set(weights)){
    const rel=modelPath(name);
    check(rel.endsWith('.safetensors')&&paths.has(posix.join(posix.dirname(f.path),rel)),'分片缺失或不支持 · '+rel);
   }
  }
 }
 for(const path of paths){
  const match=/^(.*)-(\d{5})-of-(\d{5})\.safetensors$/.exec(path);
  if(!match)continue;
  const [,prefix,part,total]=match;
  check(+part>0&&+part<=+total&&+total<=files.length,'权重分片不完整');
  if(+part>1)check(paths.has(prefix+'-'+String(+part-1).padStart(5,'0')+'-of-'+total+'.safetensors'),'权重前序分片缺失');
  if(+part<+total)check(paths.has(prefix+'-'+String(+part+1).padStart(5,'0')+'-of-'+total+'.safetensors'),'权重后续分片缺失');
 }
 const qwen4=['Qwen4MoeForConditionalGeneration','qwen4_moe'].includes(architecture);
 if(qwen4){
  for(const path of ['tiktoken.model','tokenizer_config.json','preprocessor_config.json','processor_config.json']){
   const f=files.find(x=>x.path===path);
   check(f?.size>0,'Qwen4缺少必要文件 · '+path);
   if(path.endsWith('.json')){
    check(f.size<=32*1024*1024,'配置文件过大');
    let value;
    try{value=JSON.parse(await readFile(assetPath(root,f),'utf8'))}catch{check(false,'无法读取配置 · '+path)}
    check(value&&typeof value==='object'&&!Array.isArray(value),'配置文件无效 · '+path);
   }
  }
  if(weights.length>1)check(paths.has('model.safetensors.index.json'),'Qwen4缺少分片索引');
 }
 return {architecture,qwen4,weightBytes,shards:weights.length};
}

// Agents only request the immutable manifest assigned to their own job.
const preparing=new Map();
export async function stageModel(job,ctx){
 const {repositoryId:key,modelFiles:files}=job;
 check(Array.isArray(files)&&files.length>0&&files.every(f=>/^[\da-f]{64}$/.test(f.digest)),'缺少已校验的模型文件清单');
 const local=!!ctx.localRoot,root=modelFolder(ctx.localRoot||ctx.cache,key);
 if(preparing.has(root)){await preparing.get(root).catch(()=>{});return stageModel(job,ctx)}
 const task=(async()=>{
  for(const [index,f] of files.entries()){
   if(ctx.stopped?.())throw Error('服务已停止');
   if(await digestMatches(root,f))continue;
   check(!local,'管理端模型文件缺失或已变更，请重新入库');
   const url=new URL('/worker/model-file',ctx.server);
   url.search=new URLSearchParams({node:ctx.node,job:job.id,index});
   const signal=AbortSignal.timeout(7200000);
   const r=await fetch(url,{signal,redirect:'error',headers:{authorization:'Bearer '+ctx.secret}});
   if(!r.ok||+r.headers.get('content-length')!==f.size){await r.body?.cancel();throw Error('无法获取模型文件，请检查节点权限或管理端存储')}
   await receiveAsset(root,f,r.body,undefined,signal);
  }
  await validateModel(root,files);
  return root;
 })();
 preparing.set(root,task);
 try{return await task}finally{preparing.delete(root)}
}
