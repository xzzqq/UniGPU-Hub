import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createServer} from '../server.mjs';
import {token,hash} from '../lib/data.mjs';
import {repoFind,repoSelection,repoIdentity,repoManifest,modelPath} from '../lib/repository.mjs';
import {scopeClient} from '../lib/modelscope.mjs';
import {stageModel} from '../lib/model-files.mjs';
import {dockerArgs} from '../agent.mjs';

function weights(){
 const header=Buffer.from('{"x":{"dtype":"F32","shape":[1],"data_offsets":[0,4]}}  ');
 const len=Buffer.alloc(8);len.writeBigUInt64LE(BigInt(header.length));
 return Buffer.concat([len,header,Buffer.alloc(4)]);
}
const sample={'config.json':Buffer.from('{"model_type":"tiny"}'),'model.safetensors':weights(),'tokenizer.json':Buffer.from('{}'),'sub/f.txt':Buffer.from('abc'),'ignore.py':Buffer.from('ignored')};
const files=Object.entries(sample).map(([path,data])=>({path,size:data.length}));
const descriptor={model:'org/test',revision:'master',task:'chat'};
const response=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
const mock=(intercept)=>async(url,opts)=>{
 const x=await intercept?.(url,opts);
 if(x)return x;
 if(url.pathname==='/openapi/v1/models')return response({data:{models:[{id:'org/test',tasks:['text-generation'],license:'MIT',downloads:20}],total_count:1}});
 if(url.pathname.endsWith('/repo/files'))return response({Code:200,Data:{Files:[{Path:'sub',Type:'tree'},...files.map(f=>({Path:f.path,Size:f.size,Type:'blob',Sha256:hash(sample[f.path])}))]}});
 const file=url.pathname.split('/resolve/master/')[1];
 if(sample[file])return new Response(sample[file]);
 return new Response('',{status:404});
};
async function harness(t,modelRequest=mock()){
 const dir=mkdtempSync(join(tmpdir(),'unigpu-repo-'));
 const credentials={admin:token(),security:token(),audit:token()};
 const env={UNIGPU_MODE:'live',UNIGPU_DATA:dir,UNIGPU_MODELSCOPE_TOKEN:token(),UNIGPU_MODEL_LIMIT_MIB:2};
 let server,origin,cookie='';
 async function start(){
  server=createServer(env,{credentials,modelRequest});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  await call('/api/login',{account:'admin',pw:credentials.admin});
 }
 const close=()=>new Promise(resolve=>server.close(resolve));
 t.after(async()=>{await close();rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 async function call(path,data,status=200,headers={}){
  const response=await fetch(origin+path,{method:data?'POST':'GET',headers:{cookie,'content-type':'application/json',...headers},body:data?(Buffer.isBuffer(data)?data:JSON.stringify(data)):undefined});
  const out=await response.json();
  assert.equal(response.status,status,path+' '+(out.error||''));if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  return out;
 }
 const models=(op,b,code)=>call('/api/models/'+op,b,code);
 const send=(id,index,buf,code,headers)=>call('/api/model-file?id='+id+'&index='+index,buf,code,{'content-type':'application/octet-stream',...headers});
 const action=(action,fields,code)=>call('/api/action',{...fields,action},code);
 await start();
 const {id:tenant}=await action('tenant',{name:'lab',quota:8});
 const begin=()=>models('begin',{...descriptor,tenant,files});
 async function wait(id,status){
  for(let i=0;i<100;i++){
   const r=await models('detail',{id});
   if(r.status===status)return r;
   await sleep(20);
  }
  throw Error('unexpected state: '+(await models('detail',{id})).status);
 }
 return {origin,getOrigin:()=>origin,dir,tenant,call,models,action,send,begin,wait,login:(account,pw)=>call('/api/login',{account,pw:pw||credentials[account]}),restart:async()=>{await close();await start()}};
}
test('local uploads survive restarts, protect immutable versions, and use only assigned worker caches',async t=>{
 const {dir,tenant,call,models,action,send,begin,restart}=await harness(t);
 const manifest=await models('inspect',{files});
 assert.deepEqual(manifest.skipped,['ignore.py']);assert.equal(manifest.files.length,4);
 assert.equal((await call('/api/state')).repositories.length,0);
 const {id}=await begin();
 const r=await models('detail',{id});
 assert.deepEqual(r.skipped,['ignore.py']);assert.equal(r.files.length,4);
 await models('begin',{...descriptor,tenant,files},409);
 await send(id,0,sample['config.json'],401,{cookie:''});
 await send(id,0,sample['config.json'],403,{origin:'https://x.invalid'});
 await send(id,0,Buffer.from('wrong'),400);
 await send(id,0,sample['config.json']);
 await restart();
 const resumed=await models('detail',{id});
 assert.equal(resumed.status,'failed');assert(resumed.files[0].digest);
 for(const [i,f] of resumed.files.entries())if(!f.digest)await send(id,i,sample[f.path]);
 assert.equal((await models('detail',{id})).status,'ready');
 await send(id,0,sample['config.json'],409);
 const state=await call('/api/state');
 assert.equal(state.repositories[0].files,undefined);assert.equal(state.repositories[0].complete,4);
 assert.equal(state.repositories[0].received,state.repositories[0].bytes);
 assert(!existsSync(join(dir,'models',id,'ignore.py')));
 const a=await action('node',{name:'work-a',tenant,kind:'Docker'}),b=await action('node',{name:'work-b',tenant,kind:'Docker'});
 const info={host:'worker',model:'NVIDIA A100',count:2,cpu:16,ram:32,runtime:true,nvidia:true,repositorySupport:true};
 const beat=(n=a,support=true)=>call('/worker/sync',{id:n.id,kind:'Docker',info:{...info,repositorySupport:support},reports:[]},200,{authorization:'Bearer '+n.secret});
 await beat(a,false);await beat(b);
 const {id:cluster}=await action('cluster',{name:'MaaS',type:'MaaS',tenant,nodes:[a.id,b.id]});
 const spec={kind:'model',name:'test',cluster,repositoryId:id,model:'spoof/model',gpu:1,cpu:2,ram:8,input:1,output:2};
 await action('deploy',{...spec,task:'embedding'},409);
 await action('deploy',spec);
 await models('remove',{id},409);
 const [j]=(await beat(b)).jobs;
 assert.equal(j.model,'org/test');assert.equal(j.modelRevision,'master');assert.equal(j.node,b.id);
 assert.equal((await beat(b,false)).jobs.length,0);
 await call('/worker/model-file?node='+a.id+'&job='+j.id+'&index=0',null,403,{authorization:'Bearer '+a.secret});
 const localRoot=join(dir,'models');
 const source=await stageModel(j,{localRoot});
 assert.equal(source,join(localRoot,id));
 const run=dockerArgs(j,{},source);
 assert(run.includes('type=bind,source='+source+',target=/models/unigpu,readonly'));
 assert(run.includes('/models/unigpu')&&run.includes('HF_HUB_OFFLINE=1')&&!run.includes('spoof/model'));
 assert.throws(()=>dockerArgs(j,{}));
});
test('ModelScope list, preview, background copy, retry and distributed cache integrity',async t=>{
 let broken=true,seen=0,configs=0;
 const {models,tenant,dir,action,call,wait,origin}=await harness(t,mock((url,opts)=>{
  assert.equal(url.origin,'https://modelscope.cn');assert.match(opts.headers.authorization,/^Bearer /);seen++;
  if(url.pathname==='/openapi/v1/models'){
   assert.equal(url.searchParams.get('search'),'Qwen');assert.equal(url.searchParams.get('page_number'),'1');
  }
  if(url.pathname.endsWith('/config.json'))configs++;
  if(broken&&url.pathname.endsWith('model.safetensors'))return new Response(Buffer.alloc(weights().length));
 }));
 const result=await models('catalog',{search:'Qwen',page:1});
 assert.equal(result.models[0].model,'org/test');assert.equal(result.total,1);
 const preview=await models('preview',descriptor);
 assert.equal(preview.files.length,4);
 await models('sync',{...descriptor,tenant,fingerprint:'bad'},409);
 const {id}=await models('sync',{...descriptor,tenant,fingerprint:preview.fingerprint});
 const failed=await wait(id,'failed');
 assert.match(failed.error,/SHA-256/);broken=false;
 await models('retry',{id});
 const ready=await wait(id,'ready');
 assert.equal(configs,1);assert(seen>5);
 assert.deepEqual(readFileSync(join(dir,'models',id,'model.safetensors')),weights());
 const worker=await action('node',{name:'remote',kind:'Docker',tenant});
 const info={host:'remote',model:'NVIDIA A100',count:2,cpu:16,ram:32,runtime:true,nvidia:true,repositorySupport:true};
 const beat=()=>call('/worker/sync',{id:worker.id,kind:'Docker',info,reports:[]},200,{authorization:'Bearer '+worker.secret});
 await beat();
 const {id:cluster}=await action('cluster',{name:'maas',tenant,type:'MaaS',nodes:[worker.id]});
 await action('deploy',{kind:'model',name:'stored',cluster,repositoryId:id,gpu:1,cpu:2,ram:8,input:1,output:2});
 const [job]=(await beat()).jobs;
 const ctx={server:origin,cache:join(dir,'worker'),node:worker.id,secret:worker.secret};
 const cache=await stageModel(job,ctx);
 assert.equal(readFileSync(join(cache,'sub','f.txt'),'utf8'),'abc');
 await stageModel(job,{...ctx,secret:'invalid'});
 writeFileSync(join(cache,'sub','f.txt'),'xyz');
 await stageModel(job,ctx);assert.equal(readFileSync(join(cache,'sub','f.txt'),'utf8'),'abc');
 writeFileSync(join(dir,'models',id,'sub','f.txt'),'xyz');
 await assert.rejects(stageModel(job,{...ctx,cache:join(dir,'worker2')}),/SHA-256/);
 assert(ready.files.every(f=>f.digest));
});
test('malformed weights and missing shards cannot become deployable; deletion cleans files',async t=>{
 const {begin,models,send,dir,tenant}=await harness(t);
 const {id}=await begin();
 const r=await models('detail',{id});
 const i=r.files.findIndex(f=>f.path.endsWith('safetensors'));
 await send(id,i,Buffer.alloc(weights().length),400);
 assert.equal((await models('detail',{id})).status,'failed');
 await models('remove',{id});assert(!existsSync(join(dir,'models',id)));
 const idx=Buffer.from(JSON.stringify({weight_map:{a:'missing.safetensors'}}));
 const version=await models('begin',{tenant,...descriptor,files:[...files,{path:'model.safetensors.index.json',size:idx.length}]});
 const next=await models('detail',version);
 for(const [k,f] of next.files.entries())await send(next.id,k,sample[f.path]||idx,k===next.files.length-1?400:200);
 assert.match((await models('detail',version)).error,/分片/);
});
test('repository boundaries: traversal, duplicate, size, namespace, tenant and roles',()=>{
 for(const s of ['../model.json','/a','foo//bar','file\\a','con.json','D:/x','folder/..','a:stream','x /foo.txt'])assert.throws(()=>modelPath(s));
 for(const s of ['https://abc','../a','org/../model','repo'])assert.throws(()=>repoIdentity({model:s}));
 assert.throws(()=>repoManifest([...files,{path:'CONFIG.JSON',size:2}],10000));
 assert.throws(()=>repoManifest(files,10));
 const s={repositories:[{id:'r',tenant:'a',task:'chat',status:'ready'}]};
 assert.throws(()=>repoFind(s,{role:'operator',tenant:'b'},'r'));
 assert.throws(()=>repoFind(s,{role:'user',tenant:'a'},'r'));
 assert.throws(()=>repoSelection(s,{role:'admin'},'r',{tenant:'b'},'chat'));
});
test('ModelScope file redirect never forwards credentials outside the API origin',async()=>{
 const env={UNIGPU_MODELSCOPE_TOKEN:'test-token'},f={path:'model.safetensors',size:1};
 const blocked=scopeClient(env,200,async()=>new Response(null,{status:302,headers:{location:'http://localhost/file'}}));
 await assert.rejects(blocked.file(descriptor,f),/重定向/);
 let calls=0;
 const allowed=scopeClient(env,200,async(url,opts)=>{
  if(!calls++){assert.equal(opts.headers.authorization,'Bearer test-token');return new Response(null,{status:302,headers:{location:'https://cdn.modelscope.cn/data'}})}
  assert.equal(opts.headers.authorization,undefined);return new Response('x');
 });
 await allowed.file(descriptor,f);assert.equal(calls,2);
});
test('tenant administrators cannot borrow the private ModelScope token from the server',async t=>{
 const observed=[];
 const {models,tenant,action,login,call,wait}=await harness(t,mock((url,opts)=>{observed.push(!!opts.headers.authorization)}));
 await models('catalog',{});
 const other=await action('tenant',{name:'other',quota:1});
 const {id:hidden}=await models('begin',{...descriptor,tenant:other.id,files});
 const {id:dept}=await action('dept',{name:'dev',tenant});
 await login('security');
 const pw=token();
 await action('user',{name:'op',account:'op',role:'operator',tenant,dept,pw});
 await login('op',pw);
 await models('detail',{id:hidden},404);
 await models('begin',{...descriptor,tenant:other.id,files},403);
 await models('catalog',{});
 const {fingerprint}=await models('preview',descriptor);
 const {id}=await models('sync',{...descriptor,tenant,fingerprint});
 await wait(id,'ready');
 assert.deepEqual((await call('/api/state')).repositories.map(x=>x.id),[id]);
 assert(observed.length>=6);assert(observed[0]&&observed.slice(1).every(x=>!x));
});
test('cancel stops a background synchronisation; non-deployed records can be removed',async t=>{
 let transferring;
 const started=new Promise(resolve=>transferring=resolve);
 const {models,tenant,wait}=await harness(t,mock((url,opts)=>{
  if(url.pathname.endsWith('/config.json'))return new Promise((_,reject)=>{
   opts.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});transferring();
  });
 }));
 const {fingerprint}=await models('preview',descriptor);
 const {id}=await models('sync',{...descriptor,tenant,fingerprint});
 await started;await models('cancel',{id});assert.match((await wait(id,'failed')).error,/停止/);
 await models('remove',{id});
});

test('HTTP multi-node service distributes one repository version to both ranks and stops as a group',async t=>{
 const {dir,tenant,call,models,action,send,begin,restart,getOrigin}=await harness(t);
 const {id}=await begin();
 const row=await models('detail',{id});
 for(const [i,f] of row.files.entries())await send(id,i,sample[f.path]);
 const nodes=await Promise.all(['lead','peer','other'].map(name=>action('node',{name,tenant,kind:'Docker'})));
 const beat=async(i,report)=>{
  const n=nodes[i];
  const info={host:'worker'+i,model:'NVIDIA H800',count:4,cpu:16,ram:128,runtime:true,nvidia:true,repositorySupport:true,templateSupport:true,
   fabric:{addr:'10.50.0.'+(i+1),iface:'ens5',hcas:['mlx5_0:1']}};
  return (await call('/worker/sync',{id:n.id,kind:'Docker',info,reports:report?[report]:[]},200,{authorization:'Bearer '+n.secret})).jobs[0];
 };
 for(let i=0;i<3;i++)await beat(i);
 const {id:cluster}=await action('cluster',{name:'MaaS',type:'MaaS',tenant,nodes:nodes.map(n=>n.id)});
 const plan={family:'vllm',image:'vllm/vllm-openai:latest',cards:2,nodes:nodes.slice(0,2).map(n=>n.id),tp:2,network:'roce',links:['mlx5_0:1','mlx5_0:1'],api:18000,master:29501};
 const spec={kind:'model',name:'two-workers',cluster,repositoryId:id,plan,cpu:2,ram:8,input:1,output:2};
 await action('deploy',{...spec,plan:{...plan,nodes:[nodes[0].id,nodes[0].id]}},400);
 assert.equal((await call('/api/state')).jobs.length,0);
 const {id:job}=await action('deploy',spec);
 const {run}=await beat(0);
 await restart();
 const report={id:job,run,status:'prepared',imageId:'sha256:'+'a'.repeat(64)};
 for(const i of [0,1]){
  const task=await beat(i);
  assert.equal(task.rank,i);
  assert.equal(task.repositoryId,id);
  const folder=await stageModel(task,{server:getOrigin(),node:nodes[i].id,secret:nodes[i].secret,cache:join(dir,'rank'+i)});
  assert.deepEqual(readFileSync(join(folder,'model.safetensors')),weights());
  const waiting=await beat(i,report);
  assert.equal(waiting.launchImage,i?report.imageId:null);
 }
 assert.equal(await beat(2),undefined);
 await call('/worker/model-file?node='+nodes[2].id+'&job='+job+'&index=0',null,403,{authorization:'Bearer '+nodes[2].secret});
 await beat(0,{id:job,run,status:'running',publicPort:18000});
 assert.equal((await call('/api/state')).jobs[0].status,'pending');
 await beat(1,{id:job,run,status:'running'});
 assert.equal((await call('/api/state')).jobs[0].status,'running');
 await action('stop',{id:job});await beat(1,{id:job,run,status:'stopped'});
 assert.equal((await call('/api/state')).jobs[0].status,'stopping');
 await beat(0,{id:job,run,status:'stopped'});
 assert.equal((await call('/api/state')).jobs[0].status,'stopped');
});
