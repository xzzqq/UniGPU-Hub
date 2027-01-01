import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mutate,visible} from '../lib/control.mjs';
import {sync,endpoint} from '../lib/worker.mjs';
import {hash} from '../lib/data.mjs';
import {dockerArgs} from '../agent.mjs';
import {discoverFabric} from '../lib/parallel-worker.mjs';
import {templateSpec} from '../lib/parallel.mjs';

const parse=runInNewContext(readFileSync(new URL('../public/recipe.js',import.meta.url),'utf8')+'\nparseRecipe');
const admin={id:'admin',role:'admin',account:'admin'};
const image='vllm/vllm-openai:latest',digest='sha256:'+'a'.repeat(64);
const base={name:'qwen',model:'Qwen/Qwen3-8B',cluster:'cluster',cpu:4,ram:16,kind:'model',input:1,output:2};
const plan={title:'demo',family:'vllm',nodes:['b','a'],cards:2,tp:2,image,network:'roce',links:['mlx5_0:1','mlx5_1:1'],gid:'3',tc:'96',api:18000,master:29501};
function setup(){
 let db={users:[admin],providers:[],depts:[],books:[],keys:[],docs:[],ledger:[],series:[],events:[],tenants:[{id:'t',quota:8},{id:'t2',quota:8}],clusters:[{id:'cluster',tenant:'t',type:'MaaS'}],jobs:[],
  nodes:['a','b','c'].map((id,i)=>({id,tenant:i===2?'t2':'t',auth:hash(id),kind:'Docker',cluster:'cluster',name:'worker-'+id}))};
 const tx=(action,b={})=>{
  const copy=structuredClone(db);
  const result=mutate(copy,admin,{...b,action},{demo:false});
  db=copy;return result;
 };
 const beat=(id,report,info={})=>sync(db,{id,kind:'Docker',info:{host:'worker-'+id,model:'NVIDIA A100',cpu:16,ram:128,count:2,vram:80,runtime:true,nvidia:true,templateSupport:true,repositorySupport:true,
 fabric:{addr:'10.1.1.'+(id.charCodeAt(0)-80),iface:'ens5',hcas:['mlx5_0:1','mlx5_1:1']},...info},
 reports:report?[{id:db.jobs[0].id,run:db.jobs[0].run,...report}]:[]},id).jobs[0];
 for(const n of db.nodes)beat(n.id);
 return {tx,beat,state:()=>db,job:()=>db.jobs[0]};
}
test('distributed jobs reserve all ranks, prepare the same image and publish only the leader',()=>{
 const {beat,tx,job,state}=setup();
 tx('deploy',{...base,plan});
 assert.equal(job().gpu,4);assert.equal(job().node,'b');
 assert.equal(beat('c'),undefined);
 assert.throws(()=>tx('deploy',{...base,gpu:1,name:'overlap'}),/没有满足/);
 assert.throws(()=>tx('removeNode',{id:'a'}),/工作负载/);
 assert.equal(beat('a',{status:'prepared',imageId:digest}).launchImage,null);
 const head=beat('b',{status:'prepared',imageId:digest});
 const tail=beat('a');
 assert.equal(tail.rank,1);assert.equal(head.rank,0);
 const args=job=>dockerArgs(job,{},undefined,state().nodes.find(n=>n.id===job.node).fabric);
 const a=args(tail),b=args(head);
 assert(a.includes('--headless')&&!b.includes('--headless'));
 assert(a.includes('--network=host')&&!a.includes('-p')&&!a.includes('--privileged'));
 assert(a.includes('NCCL_IB_HCA==mlx5_1:1')&&a.includes('NCCL_IB_GID_INDEX=3')&&a.includes('NCCL_IB_TC=96'));
 assert.equal(a[a.indexOf('--master-addr')+1],'10.1.1.18');
 assert(a.includes(digest)&&a.includes('--pull=never'));
 assert.throws(()=>dockerArgs(head,{},undefined,null),/授权/);
 beat('b',{status:'running',publicPort:18000});assert.equal(job().status,'pending');
 beat('a',{status:'running'});assert.equal(job().status,'running');
 const hosts={'worker-b':'http://10.1.1.18'};
 assert.equal(endpoint(state(),job(),hosts).port,'18000');
 state().nodes[0].seen=0;assert.throws(()=>endpoint(state(),job(),hosts));
 assert.equal(visible(state(),admin,{}).jobs[0].status,'pending');
 tx('stop',{id:job().id});
 beat('b',{status:'stopped'});assert.equal(job().status,'stopping');
 beat('a',{status:'stopped'});assert.equal(job().status,'stopped');
 const prev=job().run;
 tx('start',{id:job().id});assert.notEqual(prev,job().run);
 beat('a',{run:prev,status:'failed'});assert.equal(job().status,'pending');
});
test('multi-node validation fails without partial reservations',()=>{
 for(const patch of [{nodes:['a','c']},{nodes:['a','a']},{links:['bad','a']},{cards:3,tp:3},{tp:3},{api:29501},{network:'bad'},{tc:256}]){
  const {tx,state}=setup();
  assert.throws(()=>tx('deploy',{...base,plan:{...plan,...patch}}));assert.equal(state().jobs.length,0);
 }
 const {tx,state,beat}=setup();
 state().tenants[0].quota=3;
 assert.throws(()=>tx('deploy',{...base,plan}),/配额/);
 state().tenants[0].quota=8;beat('a',null,{model:'NVIDIA H100'});
 assert.throws(()=>tx('deploy',{...base,plan}),/型号/);
 beat('a',null,{templateSupport:false});assert.throws(()=>tx('deploy',{...base,plan}),/新版/);
 assert.throws(()=>tx('deploy',{...base,plan,pd:true}));
});
test('digest mismatch or worker failure requests cleanup and never marks a service healthy',()=>{
 for(const error of [true,false]){
  const {tx,job,beat}=setup();tx('deploy',{...base,plan});
  beat('b',{status:'prepared',imageId:digest});
  beat('a',error?{status:'failed',error:'拉取失败'}:{status:'prepared',imageId:'sha256:'+'b'.repeat(64)});
  assert.equal(job().status,'failed');assert.equal(beat('b').desired,'stopped');
  assert.match(job().error,/失败|不一致/);
  beat('a',{status:'stopped'});beat('b',{status:'stopped'});assert.equal(job().status,'stopped');
 }
});
test('SGLang uses global TP and TCP does not pass RDMA devices',()=>{
 const {tx,beat,state}=setup();
 const image='lmsysorg/sglang:latest';
 tx('deploy',{...base,plan:{...plan,image,network:'tcp',family:'sglang',tp:4},params:[{key:'context-length',value:'8192'}]});
 const job=beat('a');
 assert.throws(()=>dockerArgs(job,{},undefined,state().nodes[0].fabric),/未批准/);
 const args=dockerArgs(job,{UNIGPU_ALLOWED_IMAGES:image},undefined,state().nodes[0].fabric);
 assert(args.includes('10.1.1.18:29501')&&args.includes('NCCL_NET=Socket')&&!args.includes('--device=/dev/infiniband'));
 assert.equal(args[args.indexOf('--tp-size')+1],'4');
});
test('fabric discovery requires local Linux interface and enumerated HCA',()=>{
 const env={UNIGPU_DIST_ADDR:'10.2.3.4',UNIGPU_DIST_IFACE:'ens5',UNIGPU_DIST_HCA:'mlx5_0:1'};
 const ips={ens5:[{address:'10.2.3.4',family:'IPv4',internal:false}]};
 assert.equal(discoverFabric(env,{},'linux'),null);assert.equal(discoverFabric(env,ips,'win32'),null);
 assert.deepEqual(discoverFabric(env,ips,'linux',()=>true).hcas,['mlx5_0:1']);
 assert.deepEqual(discoverFabric(env,ips,'linux',()=>false).hcas,[]);
});
test('selected GPUStack and GPUWorks fields, JSON and command arguments normalize without executing text',()=>{
 const p=parse('backend: vLLM\nhuggingface_repo_id: Qwen/Qwen3-8B\nbackend_parameters:\n  - --max-model-len=8192');
 assert.equal(templateSpec(p).params[0].value,'8192');
 const t=parse('models:\n - model_id: Qwen/Qwen3-8B\n   specs:\n    - engine: sglang\n      image: lmsysorg/sglang:latest\n      args: [--tp-size, 4, --context-length, 4096]');
 assert.equal(templateSpec(t).cards,4);
 assert.equal(parse(JSON.stringify(t)).model,t.model);
 assert.equal(templateSpec(parse('vllm serve Qwen/Qwen3-8B --tensor-parallel-size 2 --pipeline-parallel-size 2')).machines,2);
 for(const text of ['vllm serve Qwen/Qwen3 --trust-remote-code','engine: vllm\nmodel_id: a/b\nenv: a','vllm serve x/y --max-model-len 4096;rm','{"models":[{},{}]}'])assert.throws(()=>parse(text));
});
test('tenant template reuse, editing and single-node bridge networking',()=>{
 const {tx,state,beat}=setup();
 const spec={...base,machines:1,cards:1,tp:1,image,family:'vllm',tenant:'t'};
 const {id}=tx('templateSave',spec);
 assert.equal(visible(state(),{role:'operator',tenant:'t2'},{}).templates.length,0);
 tx('deploy',{...base,plan:{family:'vllm',nodes:['a'],cards:1,tp:1,image}});
 tx('templateDelete',{id});
 const args=dockerArgs(beat('a'),{});
 assert(args.includes('-p')&&!args.includes('--network=host')&&!args.includes('--nnodes'));
 assert.equal(state().jobs.length,1);
});
