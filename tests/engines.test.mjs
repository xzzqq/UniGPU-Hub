import {test} from 'node:test';
import {demoHTML as html} from '../build-demo.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from '../server.mjs';
import {inventory,dockerArgs} from '../agent.mjs';
import {demoEngines,engineReference,engineInput,resolveEngine} from '../lib/engines.mjs';
import {engineQueue,prepareEngine} from '../lib/engine-worker.mjs';
import {archivePath} from '../lib/engine-files.mjs';
import {hash,token,seed,upgradeDemo} from '../lib/data.mjs';
import {mutate,visible} from '../lib/control.mjs';
import {runInNewContext} from 'node:vm';

const imageId='sha256:'+'a'.repeat(64),base={name:'test-model',kind:'model',model:'Qwen/test',gpu:1,cpu:2,ram:4,input:1,output:2};
function manifestTar(image){
 const header=Buffer.alloc(512);
 const data=Buffer.from(JSON.stringify([{RepoTags:[image],Config:'config.json',Layers:[]}]));
 header.write('manifest.json');header.write(data.length.toString(8).padStart(11,'0'),124);
 header.fill(32,148,156);header.write('0',156);header.write('ustar',257);
 header.write(header.reduce((a,b)=>a+b,0).toString(8).padStart(6,'0')+'\0 ',148);
 return Buffer.concat([header,data,Buffer.alloc(1536-data.length)]);
}
async function harness(t){
 const dir=mkdtempSync(join(tmpdir(),'unigpu-engine-'));
 const credentials={admin:token(),security:token(),audit:token()};
 const server=createServer({UNIGPU_MODE:'live',UNIGPU_DATA:dir,UNIGPU_ENGINE_LIMIT_MIB:1},{credentials});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true,maxRetries:3});
 });
 const origin='http://127.0.0.1:'+server.address().port;
 let cookie='';
 async function call(path,data,code=200,headers={}){
  const r=await fetch(origin+path,{method:data?'POST':'GET',headers:{cookie,'content-type':'application/json',...headers},body:data?(Buffer.isBuffer(data)?data:JSON.stringify(data)):undefined});
  const out=await r.json();assert.equal(r.status,code,path+' '+(out.error||''));
  if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return out;
 }
 const action=(action,fields,status)=>call('/api/action',{action,...fields},status);
 await call('/api/login',{account:'admin',pw:credentials.admin});
 const {id:tenant}=await action('tenant',{name:'test',quota:16});
 const a=await action('node',{name:'work-a',kind:'Docker',tenant}),b=await action('node',{name:'work-b',kind:'Docker',tenant});
 const info={host:'worker',model:'NVIDIA T4',runtime:true,nvidia:true,engineSupport:true,count:2,vram:16,cpu:16,ram:32};
 const beat=(engineReports=[],n=a,reports=[],code)=>call('/worker/sync',{id:n.id,kind:'Docker',info,engineReports,reports},code,{authorization:'Bearer '+n.secret});
 await beat();await beat([],b);
 const {id:cluster}=await action('cluster',{tenant,name:'pool',type:'MaaS',nodes:[a.id,b.id]});
 const spec={tenant,node:a.id,family:'sglang',source:'community',image:'lmsysorg/sglang:latest',name:'SGLang'};
 const ctx={server:origin,node:a.id,secret:a.secret};
 return {a,b,ctx,cluster,tenant,spec,dir,call,action,beat};
}
test('community queue: only the assigned worker can prepare, retry discards stale reports, launches by ID',async t=>{
 const {a,b,spec,call,action,cluster,beat}=await harness(t);
 const {id}=await action('engineSave',spec);
 await action('engineSave',spec,400);
 await action('deploy',{...base,cluster,engineId:id},409);
 await action('removeNode',{id:a.id},400);
 const [old]=(await beat()).engines;
 assert.equal((await beat([],b)).engines.length,0);
 const report={id,attempt:old.attempt,status:'ready',imageId};
 await beat([report],b);
 assert.equal((await beat()).engines.length,1);
 await beat([{...report,imageId:'invalid'}],a,[],400);
 await beat([{...report,status:'failed',error:'offline'}]);
 await action('engineRetry',{id});
 const [e]=(await beat([report])).engines;
 assert.notEqual(e.attempt,old.attempt);
 const calls=[];
 const prepared=await prepareEngine(e,{}, {},async args=>{calls.push(args);return imageId});
 assert.deepEqual(calls[0],['pull','--quiet',spec.image]);assert.equal(calls[1].at(-1),spec.image);
 await beat([{id,attempt:e.attempt,...prepared}]);
 const {engines}=await call('/api/state');
 assert.equal(engines[0].attempt,undefined);assert.equal(engines[0].imageId,imageId);
 const deploy={...base,cluster,engineId:id,image:'wrong',params:[{key:'context-length',value:'8192'}]};
 await action('deploy',{...deploy,params:[{key:'max-model-len',value:'100'}]},400);
 await action('deploy',{...deploy,task:'embedding'},400);
 await action('deploy',{...deploy,pd:true,prefill:1,decode:1},400);
 const {id:job}=await action('deploy',deploy);
 const [j]=(await beat()).jobs;
 assert.equal(j.node,a.id);assert.equal(j.image,spec.image);assert.equal(j.imageId,imageId);
 const args=dockerArgs(j,{});
 for(const s of ['--pull=never',imageId,'sglang.launch_server','--tp-size','--context-length','8192'])assert.ok(args.includes(s),s);
 assert(!args.includes(spec.image));
 assert.throws(()=>dockerArgs(j,{UNIGPU_ENGINE_REPOS:'corp/private'}));
 assert.throws(()=>dockerArgs(j,{UNIGPU_ALLOWED_IMAGES:'corp/private:1'}));
 await action('engineSwitch',{id});await action('stop',{id:job});
 await beat([],a,[{id:job,status:'stopped'}]);
 await action('start',{id:job},409);await action('engineDelete',{id},400);
 await action('engineSwitch',{id});await action('start',{id:job});
 assert.equal((await beat()).jobs[0].imageId,imageId);
});
test('binary uploads: authentication, limits, manifest, scoped download, approval, digest, cleanup',async t=>{
 const {a,b,ctx,dir,spec,action,beat,call}=await harness(t);
 const image='corp/vllm:one',input={...spec,source:'upload',family:'vllm',image};
 const tar=manifestTar(image),digest='sha256:'+hash(tar);
 const path='/api/engine-upload?'+new URLSearchParams(input);
 const send=(data,status,headers)=>call(path,data,status,{'content-type':'application/octet-stream',...headers});
 await action('engineSave',{...input,digest},400);
 await send(tar,401,{cookie:''});await send(tar,403,{origin:'https://elsewhere.invalid'});
 await send(Buffer.alloc(2**21),413);await send(Buffer.alloc(1024),400);
 await send(manifestTar('other:v1'),400);
 assert.equal(readdirSync(join(dir,'engines')).length,0);
 const {id}=await send(tar,200);
 const [e]=(await beat()).engines;
 assert.equal(e.digest,digest);assert.equal(e.bytes,tar.length);
 const archive=archivePath(dir,id);
 assert.deepEqual(readFileSync(archive),tar);
 const url='/worker/engine?'+new URLSearchParams({id,node:a.id,attempt:e.attempt});
 await call(url,null,401,{authorization:'Bearer '+b.secret});
 await call(url.replace(a.id,b.id),null,404,{authorization:'Bearer '+b.secret});
 const queue=engineQueue(ctx,(e,c)=>prepareEngine(e,c,{}));
 queue.sync([e]);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(queue.reports()[0].status,'approval');await beat(queue.reports());
 await call(url,null,404,{authorization:'Bearer '+a.secret});
 await action('engineRetry',{id});
 const [next]=(await beat()).engines;
 const env={UNIGPU_ENGINE_UPLOADS:digest};
 const mock=async args=>{
  if(args[1]==='load'){assert.deepEqual(readFileSync(args.at(-1)),tar);return 'Loaded image: '+image}
  return imageId;
 };
 const result=await prepareEngine(next,ctx,env,mock);
 assert.equal(result.imageId,imageId);
 assert.equal((await prepareEngine(next,{localPath:()=>archive},env,mock)).imageId,imageId);
 await assert.rejects(prepareEngine(next,ctx,env,async()=>'Loaded image: other:v1'),/标签/);
 writeFileSync(archive,Buffer.alloc(tar.length));
 await assert.rejects(prepareEngine(next,ctx,env,mock),/SHA-256/);
 await beat([{id,attempt:next.attempt,...result}]);
 await action('engineDelete',{id});assert(!existsSync(archive));
});
test('engine access, tenant and cluster isolation, task and hardware compatibility',()=>{
 const s=seed(true);upgradeDemo(s);demoEngines(s);
 const e=s.engines.find(x=>x.family==='ascend'),c=s.clusters.at(-1),other=s.clusters[0];
 const u=s.users.find(u=>u.role==='operator');
 assert.equal(visible(s,s.users.find(u=>u.role==='user'),{demo:true}).engines.length,0);
 assert.throws(()=>engineInput(s,{role:'user'},e));
 assert.throws(()=>engineInput(s,{...u,tenant:'lab'},e));
 assert.throws(()=>resolveEngine(s,e.id,other,'chat','full'));
 assert.throws(()=>resolveEngine(s,e.id,c,'chat','vgpu'));
 assert.throws(()=>resolveEngine(s,e.id,c,'embedding','full'));
 const cfg={demo:true,modelImage:'vllm/vllm-openai:latest'};
 assert.throws(()=>mutate(structuredClone(s),u,{...base,action:'deploy',cluster:c.id},cfg));
 mutate(s,u,{...base,action:'deploy',cluster:c.id,engineId:e.id},cfg);
 assert.equal(s.jobs[0].node,e.node);
 const args=dockerArgs({...s.jobs[0],imageId},{UNIGPU_ASCEND_COUNT:'8'});
 assert(args.includes('--runtime=ascend')&&args.includes('ASCEND_VISIBLE_DEVICES=0')&&!args.includes('--gpus')&&args.includes('serve'));
 const sg=s.engines.find(x=>x.family==='sglang');
 mutate(s,u,{...base,name:'pd-test',action:'deploy',cluster:other.id,engineId:sg.id,pd:true,prefill:1,decode:1},cfg);
 assert(dockerArgs({...s.jobs[0],imageId},{}).some(k=>k.includes('--pd-disaggregation')));
 const v=s.engines.find(x=>x.family==='vllm');
 mutate(s,u,{...base,name:'pooling',action:'deploy',cluster:other.id,engineId:v.id,task:'embedding'},cfg);
 const pooling=dockerArgs({...s.jobs[0],imageId},{});
 assert(pooling.includes('pooling')&&pooling.includes('serve')&&pooling.includes('--gpus'));
});
test('Ascend inventory requires accessible devices, npu-smi, Docker and runtime configuration',async()=>{
 const env={UNIGPU_ASCEND_COUNT:'2',UNIGPU_ASCEND_MODEL:'Ascend 910B'};
 const run=async(cmd,args)=>{
   if(cmd==='docker')return args[0]==='info'?'{"ascend":{}}':'28';
   if(cmd==='npu-smi')return 'device ready';
   throw Error('not installed');
 };
 const n=await inventory(env,run,true,()=>true);
 assert(n.ascend&&n.count===2&&!n.nvidia&&n.model==='Ascend 910B');
 assert(!(await inventory(env,run,true,()=>false)).ascend);
 assert(!(await inventory(env,run,false,()=>true)).ascend);
 assert(!(await inventory(env,async()=>'',true,()=>true)).ascend);
});
test('only supported references and approved repositories are passed as individual Docker arguments',async()=>{
 assert.equal(engineReference('host:5000/team/repo@'+imageId).repo,'host:5000/team/repo');
 for(const value of ['bad','--privileged','repo:tag --entrypoint','vllm/vllm-openai:', 'https://example.com/r:x','a/../x:tag'])assert.throws(()=>engineReference(value));
 const e={source:'community',family:'sglang',image:'private/sg:v2'};
 await assert.rejects(prepareEngine(e,{},{}),/未批准/);
 assert.equal((await prepareEngine(e,{},{UNIGPU_ENGINE_REPOS:'private/sg'},async()=>imageId)).imageId,imageId);
});
test('engine preparation serializes transfers, preserves reports across failed heartbeats and clears acknowledged work',async()=>{
 const calls=[],resolvers=[],queue=engineQueue({},e=>{calls.push(e.id);return new Promise(resolve=>resolvers.push(resolve))});
 const a={attempt:'a1',id:1},b={attempt:'b1',id:2};
 queue.sync([a,b]);queue.sync([a,b]);assert.deepEqual(calls,[1]);
 resolvers.shift()({status:'ready',imageId});await new Promise(resolve=>setImmediate(resolve));
 queue.sync([a,b]);assert.deepEqual(calls,[1,2]);assert.equal(queue.reports()[0].id,1);
 queue.sync([b]);assert.equal(queue.reports().length,0);
 resolvers.shift()({status:'ready',imageId});await new Promise(resolve=>setImmediate(resolve));
 queue.sync([]);assert.equal(queue.reports().length,0);
});
test('offline build loads the actual catalog, renders three engines and simulates a new version without a network',async()=>{
 const js=html.split('<script>')[1].split('</script>')[0].trim().replace(/init\(\);$/,'');
 const noop=()=>{},noopEl={addEventListener:noop,classList:{add:noop,contains:()=>false}};
 const context={crypto,structuredClone,URLSearchParams,console,document:{querySelector:()=>noopEl,addEventListener:noop,documentElement:noopEl},window:noopEl,localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{},setInterval:noop};
 const output=await runInNewContext(js+`
 (async()=>{
  await api('login',{account:'admin',pw:'UniGPU@Demo01'});S=await api('state');
  const seeded=S.engines.length;
  await api('action',{action:'engineSave',family:'sglang',source:'community',image:'lmsysorg/sglang:custom',name:'custom',tenant:'ai',node:'n6'});
  S=await api('state');
  return [seeded,allowed('engines'),enginesPage(),engineChoice(S.engines[0])];
 })()`,context);
 assert.equal(output[0],3);assert(output[1]);assert.match(output[2],/vLLM-Ascend/);assert.match(output[2],/部署模型/);assert.match(output[3],/custom/);
});
test('deployment form switches engine, validates PD and filters choices for Ascend and pooling tasks',async()=>{
 const js=html.split('<script>')[1].split('</script>')[0].trim().replace(/init\(\);$/,'');
 const noop=()=>{},fields={},parts={};
 for(const [name,value] of Object.entries({placement:'pack',replicas:'1',distinct:'no',task:'chat',cluster:'c0',arch:'normal',repositoryId:'',engineId:'',mode:'full',accelerator:'auto',gpu:'1',cpu:'4',ram:'32',shm:'2',prefill:'1',decode:'1',model:''}))fields[name]={value};
 fields.placement.selectedOptions=[{text:'紧凑优先'}];
 Object.defineProperty(fields.engineId,'innerHTML',{set(markup){
   this.options=markup;
   const choices=[...markup.matchAll(/<option value="([^"]*)" (selected)?>/g)];
   this.value=(choices.find(x=>x[2])||choices[0])[1];
 }});
 const part=k=>parts[k]??={addEventListener:noop,classList:{add:noop,contains:()=>false}};
 const form=part('#form');part('#modal').showModal=noop;
 form.elements={...fields,namedItem:k=>fields[k]};form.querySelectorAll=()=>[];form.querySelector=part;
 const context={crypto,structuredClone,URLSearchParams,console,document:{querySelector:part,addEventListener:noop,documentElement:part('root')},window:part('win'),localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{},setInterval:noop};
 await runInNewContext(js+`
 (async()=>{
  await api('login',{account:'admin',pw:'UniGPU@Demo01'});S=await api('state');
  modelForm(S.engines.find(e=>e.family==='sglang').id);
 })()`,context);
 assert.match(part('#runtime').textContent,/lmsysorg\/sglang/);
 assert.match(part('#kvHelp').textContent,/context-length/);
 fields.arch.value='pd';fields.arch.onchange();
 assert(!fields.engineId.options.includes('vLLM'));
 assert(part('[value=vgpu]').disabled);
 fields.task.value='embedding';fields.task.onchange();
 assert.match(fields.engineId.options,/vLLM/);assert(!fields.engineId.options.includes('SGLang'));
 fields.task.value='chat';fields.task.onchange();
 const state=runInNewContext('S',context);
 fields.cluster.value=state.clusters.find(c=>c.name==='昇腾推理集群').id;
 fields.cluster.onchange();
 assert.match(fields.engineId.options,/vLLM-Ascend/);assert(!fields.engineId.options.includes('系统预设'));
 assert(part('[value=vgpu]').disabled);assert(!part('[type="submit"]').disabled);
 fields.task.value='video';fields.task.onchange();
 assert(part('[type="submit"]').disabled);
});
