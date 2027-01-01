import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hash,seed,token} from '../lib/data.mjs';
import {dockerArgs,inventory} from '../agent.mjs';
import {deployment} from '../lib/features.mjs';
import {scopeClient} from '../lib/modelscope.mjs';
import {validateModel,downloadAsset,partialSize} from '../lib/model-files.mjs';
import {checkQwenDeployment} from '../lib/engines.mjs';
import {mutate,visible} from '../lib/control.mjs';
import {sync} from '../lib/worker.mjs';
import {redact,diagnose} from '../lib/runtime.mjs';
const model='Qwen/Qwen4-35B-A3B',image='vllm/vllm-openai:custom',imageId='sha256:'+'a'.repeat(64);
const admin={role:'admin',account:'admin',id:'uid'};
async function temp(t){
 const path=await mkdtemp(join(tmpdir(),'unigpu-l20-'));
 t.after(()=>rm(path,{recursive:true,force:true}));return path;
}
const params=values=>Object.entries(values).map(([key,value])=>({key,value}));
const options=values=>deployment({params:params(values)},true,false,'chat','full',{engineFamily:'vllm'});
test('L20 inventory, pinned engine, Qwen4 resource gates and typed launch parameters',async t=>{
 const s=seed(false,{admin:token(),security:token(),audit:token()}),cfg={demo:false};
 const act=(action,b)=>mutate(s,admin,{action,...b},cfg);
 const {id:tenant}=act('tenant',{name:'team',quota:4});
 const {id:node,secret}=act('node',{name:'local',kind:'Docker',tenant});
 const info=await inventory({},async(cmd,args)=>{
  if(cmd==='docker')return args[0]==='info'?'{"nvidia":{}}':'27';
  if(args[0].includes('driver_version'))return '590.00';
  return Array.from({length:4},(_,i)=>'NVIDIA L20, 46068, 0, 16, 37, 50, [N/A], '+i+', GPU-abcd00'+i).join('\n');
 });
 Object.assign(info,{cpu:64,ram:512});
 const beat=(engineReports=[],reports=[])=>sync(s,{id:node,kind:'Docker',info,reports,engineReports},secret);
 beat();
 assert.equal(s.nodes[0].toolkit,true);assert.equal(s.nodes[0].driver,'590.00');
 const {id:cluster}=act('cluster',{name:'maas',type:'MaaS',tenant,nodes:[node]});
 const {id:engineId}=act('engineSave',{name:'vllm',tenant,node,image,source:'community',family:'vllm'});
 const [e]=beat().engines;
 const probe={native:true,flashinfer:true,version:'dev',cuda:'13.0'};
 beat([{id:e.id,attempt:e.attempt,status:'ready',imageId,probe}]);
 const repositoryId='a123456789abcdef';
 s.repositories=[{tenant,id:repositoryId,model,revision:'master',source:'modelscope',profile:{qwen4:true},status:'ready',task:'chat',files:[],skipped:[]}];
 const spec={cluster,name:'q4',kind:'model',gpu:4,ram:128,cpu:16,shm:24,input:1,output:1,repositoryId,engineId,
  params:params({'max-model-len':'8192','kv-cache-dtype':'nvfp4','attention-config.indexer_kv_dtype':'fp8','enable-prefix-caching':'true','reasoning-parser':'qwen4','speculative-config':'{"method":"mtp","num_speculative_tokens":2}'})};
 const {id}=act('deploy',spec);
 const [j]=beat().jobs;
 assert.deepEqual(j.slots,[0,1,2,3]);assert.ok(j.qwen4);
 const args=dockerArgs(j,{},join(await temp(t),repositoryId));
 const arg=k=>args[args.indexOf(k)+1];
 assert.equal(arg('--shm-size'),'24g');assert.equal(arg('--tensor-parallel-size'),'4');
 assert.equal(arg('--gpus'),'"device=0,1,2,3"');
 assert.ok(args.includes(imageId)&&args.includes('--enable-prefix-caching')&&!args.includes('true'));
 assert.equal(arg('--reasoning-parser'),'qwen4');assert.equal(arg('--kv-cache-dtype'),'nvfp4');
 assert.throws(()=>checkQwenDeployment(s,{...j,ram:32}),/内存/);
 assert.throws(()=>checkQwenDeployment(s,{...j,shm:2}),/共享内存/);
 assert.throws(()=>checkQwenDeployment(s,{...j,engineId:'missing'}),/分词器/);
 beat([],[{id,status:'pending',diagnostic:{logs:'Authorization: Bearer '+secret+'\nLoading weights\n'+j.secret,stage:'启动'}}]);
 const state=visible(s,admin,cfg);
 assert.match(state.jobs[0].diagnostic.logs,/Loading/);
 assert.ok(!JSON.stringify(state.jobs[0]).includes(j.secret));
 assert.equal(visible(s,{role:'user',id:'dev',tenant},cfg).jobs[0].diagnostic,undefined);
});
test('typed options reject script execution, flag injection and arbitrary speculative configs',()=>{
 for(const value of [{'trust-remote-code':'true'},{'enforce-eager':'--privileged'},{'reasoning-parser':'abc;id'},{'speculative-config':'{"method":"mtp","num_speculative_tokens":2,"model":"untrusted"}'},{'attention-config.indexer_kv_dtype':'xx'}])assert.throws(()=>options(value));
 assert.throws(()=>deployment({ram:8,shm:12},true,false,'chat','full',{}),/共享内存/);
 assert.match(diagnose('CUDA out of memory'),/显存/);
 assert.match(diagnose('Bus error'),/共享/);
 assert.doesNotMatch(redact('prompt: private\nug-123456789\nTOKEN=abc\nok'),/private|123456789|abc/);
});
test('Qwen4 validates tokenizer and processor assets plus architecture',async t=>{
 const root=await temp(t);
 const files=[];
 for(const [path,value] of Object.entries({'config.json':'{"architectures":["Qwen4MoeForConditionalGeneration"]}','model.safetensors':'sample','tokenizer_config.json':'{}','tiktoken.model':'vocab','processor_config.json':'{}','preprocessor_config.json':'{}'})){
  files.push({path,size:value.length});await writeFile(join(root,path),value);
 }
 await assert.rejects(validateModel(root,files.filter(f=>f.path!=='tiktoken.model')),/缺少必要文件/);
 const p=await validateModel(root,files);assert.equal(p.qwen4,true);assert.equal(p.shards,1);
});
for(const mode of ['range','full','wrong','corrupt'])test('ModelScope resume '+mode,async t=>{
 const root=await temp(t),r={model,revision:'master'},body='abcdefgh';
 const f={path:'tokenizer.json',size:body.length,expected:hash(body)};
 let requests=0;
 const client=scopeClient({},100,async(url,{headers})=>{
  if(!requests++)return new Response('abc');
  assert.equal(headers.range,'bytes=3-');
  if(mode==='full')return new Response(body);
  return new Response(mode==='corrupt'?'XXXXX':body.slice(3),{status:206,headers:{'content-range':mode==='wrong'?'bytes 1-5/8':'bytes 3-7/8'}});
 });
 const fetchFile=()=>downloadAsset(client,r,root,f,()=>{},AbortSignal.timeout(5000));
 await assert.rejects(fetchFile(),/传输不完整/);
 assert.equal(await partialSize(root,f),3);
 if(mode==='wrong')return assert.rejects(fetchFile(),/续传区间/);
 if(mode==='corrupt'){
  await assert.rejects(fetchFile(),/SHA-256/);assert.equal(await partialSize(root,f),0);return;
 }
 assert.equal(await fetchFile(),f.expected);
 assert.equal(await readFile(join(root,f.path),'utf8'),body);
});
