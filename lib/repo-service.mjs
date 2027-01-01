import {runsOn} from './parallel.mjs';
import {createReadStream} from 'node:fs';
import {lstat,rm,statfs,mkdir} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {check,num,same,hash} from './data.mjs';
import {event} from './control.mjs';
import {repoAccess,repoFind,repoCreate,repoRemove,repoManifest,simulateRepository} from './repository.mjs';
import {scopeClient} from './modelscope.mjs';
import {assetPath,modelFolder,digestMatches,receiveAsset,downloadAsset,partialSize,validateModel} from './model-files.mjs';

export function makeRepository({state,tx,root,env,demo,signal,request}){
 const limit=num(env.UNIGPU_MODEL_LIMIT_MIB||524288,1,4194304)*1048576;
 const privileged=scopeClient(env,limit,request);
 const anonymous=scopeClient({},limit,request);
 // A server credential can expose private models. Do not share it across tenant administrators.
 const clientFor=u=>u.role==='admin'?privileged:anonymous;
 const localManifest=b=>repoManifest(Array.isArray(b.files)?b.files.map(x=>({path:x?.path,size:x?.size})):[],limit);
 const running=new Map();
 const current=id=>state().repositories?.find(r=>r.id===id);
 const actor=(s,u)=>{
  const a=s.users.find(x=>x.id===u.id&&!x.disabled&&(x.rev||0)===(u.rev||0));
  repoAccess(a);return a;
 };
 const folder=key=>modelFolder(root,key);
 const patch=(id,fn)=>tx(s=>{
  const r=s.repositories.find(x=>x.id===id);
  check(r,'版本已移除',404);r.updated=Date.now();return fn(r,s);
 });
 if(!demo&&state().repositories?.some(r=>['syncing','uploading'].includes(r.status)))tx(s=>{
  for(const r of s.repositories)if(['syncing','uploading'].includes(r.status)){
   r.status='failed';r.error='上次传输被中断，请重试同步或重新选择本地目录。';
  }
 });
 function decorate(view){
  if(!view.repositories)return;
  for(const r of view.repositories){
   const task=running.get(r.id);
   if(task){r.activeFile=task.file;r.received=Math.min(r.bytes,r.received+task.transferred)}
  }
 }
 async function capacity(bytes){
  await mkdir(root,{recursive:true,mode:0o700});
  const stats=await statfs(root);
  check(bytes<=stats.bavail*stats.bsize,'管理端可用磁盘空间不足',507);
 }
 function launch(r,u,input){
  check(!running.has(r.id),'这个版本已有传输任务',409);
  const controller=new AbortController(),task={controller,file:'',transferred:0};
  const sig=AbortSignal.any([signal,controller.signal]);
  running.set(r.id,task);
  const execute=async()=>{
   const local=r.source==='local',dest=folder(r.id),client=clientFor(u);
   const indices=local?[input.index]:r.files.map((_,i)=>i);
   for(const i of indices){
    sig.throwIfAborted();
    const f=current(r.id).files[i];
    task.file=f.path;
    if(f.digest&&await digestMatches(dest,f))continue;
    const timed=AbortSignal.any([sig,AbortSignal.timeout(7200000)]);
    const progress=n=>{task.transferred=n};
    const digest=local?await receiveAsset(dest,f,input.req,progress,timed):
     await downloadAsset(client,r,dest,f,progress,timed);
    sig.throwIfAborted();
    if(local)check(input.valid(),'登录已失效，请重新选择目录',401);
    task.transferred=0;
    patch(r.id,(row,s)=>{
     repoFind(s,actor(s,u),row.id);
     row.files[i].digest=digest;row.error='';row.status=local?'uploading':'syncing';
    });
   }
   const all=current(r.id).files;
   if(all.every(f=>f.digest)){
    task.file='';const profile=await validateModel(dest,all);
    sig.throwIfAborted();
    patch(r.id,(row,s)=>{
     row.status='ready';row.profile=profile;row.error='';
     event(s,u,'模型入库完成',r.model+'@'+r.revision);
    });
   }
   return {id:r.id,status:current(r.id).status};
  };
  task.done=execute().catch(err=>{
   const message=controller.signal.aborted?'同步已停止，可继续未完成的文件':err.status?err.message:err.code==='ENOSPC'?'管理端存储空间不足':'传输中断，请检查网络、文件和磁盘空间';
   if(!signal.aborted&&current(r.id))patch(r.id,(row,s)=>{
    row.status='failed';row.error=(task.file?task.file+' · ':'')+message;
    event(s,u,'模型入库中断',row.model+'@'+row.revision);
   });
   if(input)check(false,message,err.status||502);
  }).finally(()=>running.delete(r.id));
  return task.done;
 }
 async function action(u,op,b){
  repoAccess(u);
  if(demo)return tx(s=>simulateRepository(s,u,op,b));
  const client=clientFor(u);
  if(op==='inspect')return localManifest(b);
  if(op==='catalog')return client.catalog(b);
  if(op==='preview')return client.preview(b);
  if(op==='begin'||op==='sync'){
   const local=op==='begin';
   const manifest=local?localManifest(b):await client.preview(b);
   if(!local)check(b.fingerprint===manifest.fingerprint,'模型清单已变化，请重新查看后确认同步',409);
   await capacity(manifest.bytes);
   const r=tx(s=>{
    const a=actor(s,u);
    const row=repoCreate(s,a,b,local?'local':'modelscope',manifest);
    event(s,a,local?'开始上传模型':'开始同步ModelScope模型',row.model+'@'+row.revision);
    return row;
   });
   if(!local)launch(r,u);
   return {id:r.id};
  }
  const r=repoFind(state(),u,b.id);
  if(op==='detail')return r;
  if(op==='verify'){
   check(r.status==='ready'&&!running.has(r.id),'仅可复核已就绪的模型版本',409);
   const verify=async()=>{
    const dest=folder(r.id);
    for(const f of r.files){
     signal.throwIfAborted();
     check(await digestMatches(dest,f),'本地文件已变更，请重新入库 · '+f.path,409);
    }
    const profile=await validateModel(dest,r.files);
    patch(r.id,(row,s)=>{
     repoFind(s,actor(s,u),row.id);
     row.profile=profile;row.verified=Date.now();
     event(s,u,'复核模型文件',row.model);
    });
   };
   const task={file:'正在复核SHA-256',transferred:0,controller:new AbortController()};
   running.set(r.id,task);
   task.done=verify().catch(err=>{if(!signal.aborted)patch(r.id,row=>{row.error=err.status?err.message:'复核失败，请检查存储';row.status='failed';delete row.profile})}).finally(()=>running.delete(r.id));
   return {id:r.id};
  }
  if(op==='cancel'){
   check(r.status==='syncing','该版本没有同步任务',409);
   const entry=running.get(r.id);entry?.controller.abort();await entry?.done;
   return {id:r.id};
  }
  if(op==='retry'){
   check(r.source==='modelscope'&&r.status==='failed'&&!running.has(r.id),'只能重试未完成的ModelScope同步',409);
   const manifest=await client.preview(r);
   check(manifest.fingerprint===r.fingerprint,'来源文件已经变化，请移除旧任务后重新确认同步',409);
   let needed=0;
   for(const f of r.files)if(!f.digest)needed+=f.size-await partialSize(folder(r.id),f);
   await capacity(needed);
   const next=patch(r.id,(row,s)=>{
    repoFind(s,actor(s,u),row.id);
    check(row.status==='failed'&&!running.has(row.id),'同步已经开始',409);
    row.status='syncing';row.error='';event(s,u,'继续同步模型',r.model);return row;
   });
   launch(next,u);return {id:r.id};
  }
  if(op==='remove'){
   check(!running.has(r.id),'传输进行中，请先停止',409);
   tx(s=>{repoRemove(s,u,r.id);event(s,u,'移除模型版本',r.model+'@'+r.revision)});
   await rm(folder(r.id),{recursive:true,force:true,maxRetries:2});
   return {ok:true};
  }
  check(false,'未知的仓库操作',404);
 }
 async function upload(u,params,req,valid){
  check(!demo,'演示模式不接收文件');
  const r=repoFind(state(),u,params.get('id'));
  check(r.source==='local'&&r.status!=='ready','不能修改已入库版本',409);
  const index=num(params.get('index'),0,r.files.length-1),f=r.files[index];
  check(!f.digest,'此文件已上传',409);
  check(req.headers['content-type']==='application/octet-stream'&&Number(req.headers['content-length'])===f.size,'文件长度或类型与清单不符');
  req.setTimeout(120000);
  return launch(r,u,{index,req,valid});
 }
 async function send(params,secret,res){
  const s=state(),n=s.nodes.find(x=>x.id===params.get('node'));
  check(!demo&&n&&!n.local&&!n.sim&&secret&&same(hash(secret),n.auth),'节点凭据错误',401);
  const j=s.jobs.find(x=>x.id===params.get('job')&&runsOn(x,n.id)&&x.status!=='failed'&&x.tenant===n.tenant&&x.kind==='model'&&x.desired==='running');
  const r=j?.repositoryId&&s.repositories?.find(x=>x.id===j.repositoryId&&x.tenant===n.tenant&&x.status==='ready');
  check(r,'无权获取此模型文件',403);
  const f=r.files[num(params.get('index'),0,r.files.length-1)],path=assetPath(folder(r.id),f);
  const stat=await lstat(path).catch(()=>null);
  check(stat?.isFile()&&stat.size===f.size,'仓库中的文件已变更',410);
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':f.size});
  await pipeline(createReadStream(path),res);
 }
 return {action,upload,send,decorate,limit};
}
