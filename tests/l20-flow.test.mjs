import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {hash,token} from '../lib/data.mjs';
import {createServer} from '../server.mjs';
import {verifyL20} from '../ops/verify-l20.mjs';

test('acceptance script against live control plane with simulated L20, ModelScope, Docker and inference',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'unigpu-accept-'));
 const servers=[];
 t.after(async()=>{
  for(const s of servers)await new Promise(resolve=>s.close(resolve));
  await rm(dir,{recursive:true,force:true,maxRetries:3});
 });
 const listen=async s=>{
  await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
  servers.unshift(s);
  return s.address().port;
 };
 const upstream=[];
 const publicPort=await listen(httpServer(async(req,res)=>{
  let text='';for await(const chunk of req)text+=chunk;
  const payload=JSON.parse(text);
  upstream.push(payload);
  const usage={prompt_tokens:4,completion_tokens:2,total_tokens:6};
  if(payload.stream){
   res.setHeader('content-type','text/event-stream');
   for(const part of [{choices:[{index:0,delta:{content:'OK'}}]},{choices:[],usage}])res.write('data: '+JSON.stringify(part)+'\n\n');
   res.end('data: [DONE]\n\n');
  }else res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'}}],usage}));
 }));
 const header=Buffer.from('{"x":{"dtype":"F32","shape":[1],"data_offsets":[0,4]}}  ');
 const len=Buffer.alloc(8);len.writeBigUInt64LE(BigInt(header.length));
 const assets={'config.json':'{"architectures":["Qwen4MoeForConditionalGeneration"]}','processor_config.json':'{}','preprocessor_config.json':'{}','tiktoken.model':'vocab','tokenizer_config.json':'{}','model.safetensors':Buffer.concat([len,header,Buffer.alloc(4)])};
 const modelRequest=async url=>url.pathname.endsWith('/repo/files')?
  Response.json({Code:200,Data:{Files:Object.entries(assets).map(([Path,data])=>({Path,Size:data.length,Type:'blob',Sha256:hash(data)}))}}):
  new Response(assets[url.pathname.split('/').at(-1)]);
 let beat,cookie='';
 const server=createServer({UNIGPU_MODE:'live',UNIGPU_DATA:dir},{setup:true,modelRequest,sample:async submit=>{beat=submit}});
 const PORT=await listen(server);
 async function call(path,b){
  const r=await fetch('http://127.0.0.1:'+PORT+path,{method:b?'POST':'GET',headers:{cookie,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});
  const data=await r.json();
  assert.equal(r.status,200,path+' '+(data.error||''));
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return data;
 }
 const admin=token();
 await call('/api/initialize',{key:server.setupKey(),admin,security:token(),audit:token(),tenant:'team',local:true});
 await call('/api/login',{account:'admin',pw:admin});
 const info={platform:'linux',processor:'test',host:'ecs',execution:true,ram:512,cpu:64,totalMiB:524288,freeMiB:400000,
  model:'NVIDIA L20',count:4,vram:46,cards:[0,1,2,3].map(index=>({index,model:'NVIDIA L20',total:46068,used:16})),
  runtime:true,nvidia:true,engineSupport:true,repositorySupport:true,toolkit:true,engineRepos:['vllm/vllm-openai']};
 beat(info,[],[]);
 const {id:node,tenant}=(await call('/api/state')).nodes[0];
 const act=(action,b)=>call('/api/action',{action,tenant,...b});
 const {id:cluster}=await act('cluster',{name:'maas',type:'MaaS',nodes:[node]});
 const descriptor={tenant,model:'Qwen/Qwen4-35B-A3B',revision:'master',task:'chat'};
 const {fingerprint}=await call('/api/models/preview',descriptor);
 const {id:repositoryId}=await call('/api/models/sync',{...descriptor,fingerprint});
 for(let i=0;i<100;i++){
  const row=await call('/api/models/detail',{id:repositoryId});
  assert.notEqual(row.status,'failed',row.error);
  if(row.status==='ready')break;
  await sleep(30);
 }
 const {id:engineId}=await act('engineSave',{name:'vllm',node,image:'vllm/vllm-openai:custom',source:'community',family:'vllm'});
 const [e]=beat(info,[],[]).engines;
 const imageId='sha256:'+'a'.repeat(64);
 beat(info,[],[{id:e.id,attempt:e.attempt,status:'ready',imageId,probe:{native:true,flashinfer:true,version:'dev',cuda:'13.0'}}]);
 const params=Object.entries({'max-model-len':'8192','max-num-seqs':'4','gpu-memory-utilization':'0.85','reasoning-parser':'qwen4','enable-prefix-caching':'true','kv-cache-dtype':'nvfp4','attention-config.indexer_kv_dtype':'fp8','disable-flashinfer-autotune':'true'}).map(([key,value])=>({key,value}));
 const {id}=await act('deploy',{params,cluster,name:'qwen4-35b-local',kind:'model',gpu:4,ram:128,cpu:16,shm:16,input:1,output:1,repositoryId,engineId});
 beat(info,[{id,status:'running',publicPort}],[]);
 const route=await act('route',{name:'qwen4',targets:[{id}],policy:'direct'});
 const {secret}=await act('key',{name:'app',grants:[route.id]});
 const run=async(cmd,op)=>{
  if(cmd==='nvidia-smi')return info.cards.map(c=>c.index+', NVIDIA L20, 46068, 590.1').join('\n');
  if(cmd==='docker'&&op==='version')return '27';
  assert.equal(op,'inspect');
  return JSON.stringify([imageId,true,['--tensor-parallel-size','4'],[{Destination:'/models/unigpu',RW:false}]]);
 };
 const logs=[];
 const preflight={env:{PORT,UNIGPU_TEST_IMAGE:imageId},accept:false,memory:()=>512*2**30,
  run:(cmd,op)=>op==='image'?imageId:run(cmd,op),log:s=>logs.push(s),
  diskInfo:async()=>({bavail:100,bsize:2**30}),
  modelRequest:async()=>Response.json({Code:200,Data:{Files:[...Object.keys(assets),'model.safetensors.index.json'].map(Path=>({Path,Size:256,Type:'blob'}))}}),
  probe:async(id,slots)=>{
   assert.equal(id,imageId);assert.deepEqual(slots,[0,1,2,3]);
   return {native:true,flashinfer:true,count:4,cuda:'13.0',version:'test'};
  }};
 await verifyL20(preflight);
 await assert.rejects(verifyL20({...preflight,probe:async()=>({count:3})}),/四卡CUDA/);
 await assert.rejects(verifyL20({...preflight,diskInfo:async()=>({bavail:1,bsize:4096})}),/模型盘/);
 await verifyL20({env:{PORT,UNIGPU_TEST_PASSWORD:admin,UNIGPU_API_KEY:secret},accept:true,memory:()=>512*2**30,run,log:s=>logs.push(s)});
 assert.equal(upstream.length,3);
 assert.ok(upstream.every(p=>p.chat_template_kwargs?.enable_thinking===false&&p.model==='qwen4-35b-local'));
 assert.ok(!logs.join('').includes(secret)&&!logs.join('').includes(admin));
 const config={tenant,model:id,name:'四卡助手',prompt:'使用台账回答',temperature:0.1,limit:256,history:2,top:1,skills:[],tools:['inventory']};
 const agent=await call('/api/agents/save',{op:'publish',config});
 const response=await call('/api/agents/chat',{id:agent.id,published:true,q:'有几张卡？'});
 assert.equal(response.content,'OK');
 assert.equal(upstream.length,4);
 assert.equal(upstream.at(-1).model,'qwen4-35b-local');
 assert.match(upstream.at(-1).messages[0].content,/"GPU总数":4/);
 const line=(await call('/api/state')).ledger.find(l=>l.agent===agent.id);
 assert.equal(line.agentVersion,1);assert.equal(line.source,'智能体对话');assert.equal(line.output,2);
 const appReply=await call('/api/apps/'+agent.id+'/gallery',{q:'统计GPU',version:1});
 assert.equal(appReply.content,'OK');
 const state=await call('/api/state');
 assert.equal(state.appLogs[0].id,appReply.requestId);
 assert.equal(state.appLogs[0].amount,state.ledger.find(v=>v.appRun===appReply.requestId).amount);
 assert.equal(upstream.length,5);
});
