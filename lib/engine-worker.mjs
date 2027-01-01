import {probeImage} from './runtime.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {engineCatalog,engineReference,pinnedImage} from './engines.mjs';
import {storeArchive} from './engine-files.mjs';

const list=value=>(value||'').split(',').map(x=>x.trim()).filter(Boolean);
const docker=async args=>(await promisify(execFile)('docker',args,{timeout:7200000,windowsHide:true,maxBuffer:32*1024*1024})).stdout.trim();
export function approveEngine(e,env){
 const {repo}=engineReference(e.image);
 if(!Object.hasOwn(engineCatalog,e.family))throw Error('不支持的引擎适配器');
 if(e.source==='upload'){
  if(!pinnedImage(e.digest)||!list(env.UNIGPU_ENGINE_UPLOADS).includes(e.digest))throw Object.assign(Error('等待管理员核验归档SHA-256。请在工作端设置UNIGPU_ENGINE_UPLOADS，重启Agent后重试。'),{approval:true});
 }else if(e.source==='community'){
  const repos=env.UNIGPU_ENGINE_REPOS==null&&!env.UNIGPU_ALLOWED_IMAGES?[engineCatalog[e.family].repo]:list(env.UNIGPU_ENGINE_REPOS);
  if(!repos.includes(repo)&&!list(env.UNIGPU_ALLOWED_IMAGES).includes(e.image))throw Error('工作端未批准该仓库，请核对UNIGPU_ENGINE_REPOS');
 }else throw Error('无效的镜像来源');
}
export function pinnedRunImage(j,env){
 if(j.kind!=='model'||!pinnedImage(j.imageId))throw Error('缺少已核验的模型引擎镜像ID');
 approveEngine({family:j.engineFamily,image:j.image,source:j.engineSource,digest:j.engineDigest},env);
 return j.imageId;
}
async function loadArchive(e,ctx,run){
 let tmp,path;
 try{
  if(ctx.localPath){
   path=ctx.localPath(e.id);
   const digest=createHash('sha256');
   for await(const chunk of createReadStream(path))digest.update(chunk);
   if('sha256:'+digest.digest('hex')!==e.digest)throw Error('归档SHA-256不匹配');
  }else{
   const url=new URL('/worker/engine',ctx.server);
   url.search=new URLSearchParams({node:ctx.node,id:e.id,attempt:e.attempt});
   const r=await fetch(url,{redirect:'error',headers:{authorization:'Bearer '+ctx.secret},signal:AbortSignal.timeout(7200000)});
   if(!r.ok||Number(r.headers.get('content-length'))!==e.bytes){
    await r.body?.cancel();throw Error('无法下载引擎归档，请检查工作端凭据与文件大小');
   }
   tmp=await mkdtemp(join(tmpdir(),'unigpu-engine-'));
   path=join(tmp,'image.tar');
   const archive=await storeArchive(r.body,path,e.bytes);
   if(archive.digest!==e.digest)throw Error('归档SHA-256不匹配');
  }
  const logs=await run(['image','load','--input',path]);
  const tags=logs.split(/\r?\n/).filter(line=>line.startsWith('Loaded image: '));
  if(tags.length!==1||tags[0]!=='Loaded image: '+e.image)throw Error('请确认归档只包含一个镜像且标签与填写内容一致');
 }finally{if(tmp)await rm(tmp,{recursive:true,force:true})}
}
export async function prepareEngine(e,ctx,env=process.env,run=docker){
 approveEngine(e,env);
 if(e.source==='community')await run(['pull','--quiet',e.image]);
 else await loadArchive(e,ctx,run);
 const imageId=await run(['image','inspect','--format','{{.Id}}',e.image]);
 if(!pinnedImage(imageId))throw Error('Docker未返回有效的镜像ID');
 const probe=e.family==='vllm'&&run===docker?await probeImage(imageId):undefined;
 return {status:'ready',imageId,...(probe?{probe}:{})};
}
// Sequential transfers. A failed heartbeat must not lose a completed task.
export function engineQueue(ctx,prepare=prepareEngine){
 let busy=false;
 const reports=new Map();
 return {
  reports:()=>Array.from(reports.values()),
  sync(engines=[]){
   for(const attempt of reports.keys())if(!engines.some(e=>e.attempt===attempt))reports.delete(attempt);
   const next=engines.find(e=>!reports.has(e.attempt));
   if(!next||busy)return;
   busy=true;
   const {attempt,id}=next;
   prepare(next,ctx).then(result=>reports.set(attempt,{id,attempt,...result})).catch(err=>{
    const error=err.code||err.message.startsWith('Command failed')?'镜像准备失败，请检查Docker、归档、仓库访问权限和磁盘空间。':err.message.slice(0,170);
    reports.set(attempt,{id,attempt,status:err.approval?'approval':'failed',error});
   }).finally(()=>{busy=false});
  }
 };
}
