import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createServer} from '../server.mjs';
import {inventory,provision,dockerArgs,dcgmCards} from '../agent.mjs';
import {hash} from '../lib/data.mjs';
import {mutate} from '../lib/control.mjs';
import {sync} from '../lib/worker.mjs';
import {trial} from '../lib/inference.mjs';

const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve(s.address().port)));
const close=s=>new Promise(resolve=>s.close(resolve));
const user={id:'a',account:'admin',role:'admin'};
const base={name:'qwen',kind:'model',cluster:'pool',model:'Qwen/test',cpu:2,ram:4,gpu:1,action:'deploy',input:300,output:1000,rate:30};
const cfg={modelImage:'vllm/vllm-openai:latest',omniImage:'example/omni:test'};
function state(demo=false){
 return {tenants:[{id:'unit',quota:1}],clusters:[{id:'pool',type:'MaaS',tenant:'unit'}],jobs:[],events:[],series:[],
 nodes:[{tenant:'unit',name:'agent',kind:'Docker',id:'n',cluster:'pool',cpu:64,ram:256,count:1,sim:demo,vram:80,seen:Date.now(),nvidia:true,runtime:true,auth:hash('worker')}]};
}
test('four 1/4 shares are unique, full cards cannot overlap, stop releases a share',()=>{
 const s=state(true);
 const deploy=(name,profile='4')=>mutate(s,user,{...base,mode:'vgpu',profile,name},{...cfg,demo:true});
 deploy('a');
 assert.throws(()=>deploy('mixed','2'),/分区/);s.jobs.shift();
 for(const n of ['b','c','d'])deploy(n);
 assert.equal(new Set(s.jobs.map(j=>j.partition.part)).size,4);
 assert.equal(s.jobs.reduce((a,j)=>a+j.gpu,0),1);
 assert.equal(s.jobs[0].partition.memory,20);
 const tx=structuredClone(s);
 assert.throws(()=>mutate(tx,user,base,{...cfg,demo:true}),/在线节点/);
 assert.throws(()=>deploy('fifth'),/分区/);s.jobs.shift();
 mutate(s,user,{action:'stop',id:s.jobs[0].id},{demo:true});
 deploy('e');
 assert.equal(s.jobs[0].partition.part,3);
});
const uuid='GPU-abcdefab-cdef-0000-1111-000000000003';
const layout='1g.10gb,1g.10gb';
const env={UNIGPU_MIG_LAYOUTS:JSON.stringify({[uuid]:layout})};
function stub(hasParts=false,calls=[]){
 return async(bin,args)=>{
  calls.push([bin,...args]);if(bin==='docker')return '27';
  if(args[0].startsWith('--query-gpu'))return 'NVIDIA A100, 81920, [N/A], 4096, 68, 201.1, Enabled, 0, '+uuid;
  if(args[0]==='-L')return 'GPU 0: NVIDIA A100 (UUID: '+uuid+')\n'+(hasParts?'  MIG 1g.10gb Device 0: (UUID: MIG-abcd)\n  MIG 1g.10gb Device 1: (UUID: MIG-efab)':'');
  if(args.includes('-lgi'))return 'No GPU instances found';
  if(args.includes('-cgi'))return 'test';
  throw Error('unexpected call');
 };
}
test('GPU telemetry and opt-in MIG creation with a fake CLI, exclusivity and Docker binding',async()=>{
 const s=state(),calls=[];
 const beat=async hasParts=>sync(s,{id:'n',kind:'Docker',reports:[],info:await inventory(env,stub(hasParts))},'worker');
 await beat(false);
 const card=s.nodes[0].cards[0];
 assert.deepEqual([card.temp,card.util,card.power,card.mem],[68,null,201,5]);
 assert.equal(s.series[0].cards[0][1],5);
 assert.throws(()=>mutate(structuredClone(s),user,base,cfg),/在线节点/);
 const plan={...base,mode:'vgpu',profile:'create:'+layout};
 assert.throws(()=>mutate(structuredClone(s),{id:'u',tenant:'unit',role:'operator'},plan,cfg),/权限/);
 mutate(s,user,plan,cfg);
 assert.ok(s.jobs[0].partition.pending);
 await assert.rejects(provision(s.jobs[0],{},stub(false)),/许可/);
 await assert.rejects(provision(s.jobs[0],env,stub(true)),/状态/);
 await provision(s.jobs[0],env,stub(false,calls));
 assert.deepEqual(calls.at(-1),['nvidia-smi','mig','-i',uuid,'-cgi',layout,'-C']);
 await beat(true);
 assert.equal(s.jobs[0].partition.uuid,'MIG-abcd');
 const args=dockerArgs(s.jobs[0],{});
 assert.ok(args.includes('"device=MIG-abcd"'));assert.equal(args[args.indexOf('--tensor-parallel-size')+1],'1');
 const next={...base,mode:'vgpu',name:'q2',profile:'1g.10gb'};
 mutate(s,user,next,cfg);assert.equal(s.jobs[0].partition.uuid,'MIG-efab');
 assert.throws(()=>mutate(s,user,{...next,name:'q3'},cfg),/分区/);
});
test('two cards retain separate values including unsupported sensors',async()=>{
 const result=await inventory({},async(name)=>name==='docker'?'26':'H800, 81920, 10, 1024, 44, 100, Disabled, 0, GPU-a\nH800, 81920, 90, 61440, 72, N/A, Disabled, 1, GPU-b');
 assert.equal(result.util,50);assert.equal(result.cards[1].mem,75);
 assert.equal(result.cards[1].power,null);assert.equal(result.cards[0].power,100);
 assert.equal(result.cards[0].temp,44);assert.equal(result.cards[1].util,90);
});
test('five service adapters consume the right request parameters and calculate usage from mock HTTP upstream',async t=>{
 const requests=[];
 const upstream=http.createServer(async(req,res)=>{
  const body=[];for await(const part of req)body.push(part);
  const raw=Buffer.concat(body).toString();
  requests.push([req.url,raw,req.headers.authorization]);
  const responses={
   '/v1/chat/completions':{choices:[{message:{content:'OK'}}],usage:{prompt_tokens:200,completion_tokens:80}},
   '/v1/images/generations':{data:[{b64_json:'iVBORw0KGgo='}]},
   '/v1/embeddings':{data:[{index:1,embedding:[0,1]},{index:0,embedding:[1,0]}],usage:{prompt_tokens:20}},
   '/v1/rerank':{results:[{index:0,relevance_score:.04},{index:1,relevance_score:.91}]}
  };
  if(req.url==='/v1/videos/sync')return res.end(Buffer.from('0000ftypisom'));
  res.end(JSON.stringify(responses[req.url]));
 });
 const port=await listen(upstream);t.after(()=>close(upstream));
 const hosts={agent:'http://127.0.0.1'};
 for(const task of ['chat','image','video','embedding','rerank']){
  const s=state();mutate(s,user,{...base,task},cfg);
  const j=s.jobs[0];j.status='running';j.publicPort=port;
  const b={job:j.id,q:'first\nsecond',history:[{role:'user',content:'prior'},{role:'assistant',content:'context'}],docs:'low\nhigh',size:task==='image'?'1024x1024':'832x480',seconds:4};
  const {result:r,line}=await trial(s,user,b,hosts,false);
  const [,body,auth]=requests.at(-1);
  assert.equal(auth,'Bearer '+j.secret);
  assert.equal(line.amount,task==='embedding'?6000:task==='chat'?140000:30000000);
  if(task==='chat')assert.equal(JSON.parse(body).messages.length,3);
  if(task==='image')assert.match(r.src,/^data:image\/png/);
  if(task==='video'){assert.match(r.src,/^data:video\/mp4/);assert.match(body,/832x480/)}
  if(task==='embedding')assert.deepEqual(r.vectors,[[1,0],[0,1]]);
  if(task==='rerank')assert.equal(r.results[0].text,'high');
  await assert.rejects(trial(s,{role:'user',tenant:'other'},b,hosts,false),/无权/);
 }
 assert.equal(requests.length,5);
});
test('trial UI API: one record per successful response, CSV and aggregate reconcile',async t=>{
 const server=createServer({UNIGPU_MODE:'demo'},{memory:true});
 const port=await listen(server);t.after(()=>close(server));
 const baseUrl='http://127.0.0.1:'+port+'/api/';
 const headers={'Content-Type':'application/json'};
 const api=(p,b)=>fetch(baseUrl+p,{method:b?'POST':'GET',headers,body:b?JSON.stringify(b):undefined});
 const login=await api('login',{account:'admin',pw:'UniGPU@Demo01'});headers.cookie=login.headers.get('set-cookie').split(';')[0];
 const before=await (await api('state')).json();
 const image=before.jobs.find(j=>j.task==='image');
 const b={q:'test',job:image.id,size:'1024x1024'};
 const results=await Promise.all([api('trial',b),api('trial',b)]);
 assert.ok(results.every(r=>r.ok));
 assert.equal((await api('trial',{...b,size:'invalid'})).status,400);
 const after=await (await api('state')).json();
 assert.equal(after.ledger.length-before.ledger.length,2);
 const csv=await (await api('export?job='+image.id)).text();
 assert.equal(csv.split('\r\n').length,3);
 assert.equal(after.ledger.filter(l=>l.job===image.id).reduce((a,x)=>a+x.amount,0),16000000);
});
test('Kubernetes physical GPU sensors retain missing readings and ignore MIG child series',()=>{
 const metrics=[
   '# HELP DCGM_FI_DEV_GPU_UTIL GPU utilization',
   'DCGM_FI_DEV_GPU_UTIL{gpu="0",modelName="A100"} 72',
   'DCGM_FI_DEV_FB_USED_BYTES{gpu="0"} 1073741824',
   'DCGM_FI_DEV_FB_CAPACITY_BYTES{gpu="0"} 4294967296',
   'DCGM_FI_DEV_GPU_TEMP{gpu="0"} 49',
   'DCGM_FI_DEV_GPU_TEMP{gpu="1"} 9223372036854775794',
   'DCGM_FI_DEV_GPU_UTIL{gpu="1",UUID="MIG-xxx"} 45',
   'DCGM_FI_DEV_GPU_UTIL{gpu="0",GPU_I_ID="2"} 88',
   'DCGM_FI_DEV_FB_USED{gpu="1"} 0',
   'DCGM_FI_DEV_FB_FREE{gpu="1"} 10240',
 ].join('\n');
 const [a,b]=dcgmCards({count:2,host:'node-a',model:'NVIDIA'},metrics);
 assert.deepEqual([a.member,a.model,a.local,a.util,a.used,a.total,a.mem,a.temp,a.power],['node-a','A100',0,72,1024,4096,25,49,null]);
 assert.deepEqual([b.local,b.util,b.temp,b.used,b.total,b.mem],[1,null,null,0,10240,0]);
});
