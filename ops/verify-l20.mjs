import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {statfs} from 'node:fs/promises';
import {totalmem} from 'node:os';
import {scopeClient} from '../lib/modelscope.mjs';
import {probeImage} from '../lib/runtime.mjs';
import {fileURLToPath,pathToFileURL} from 'node:url';

const command=async (cmd,...args)=>(await promisify(execFile)(cmd,args,{timeout:60000})).stdout.trim();

export async function verifyL20({env,accept,run=command,memory=totalmem,log=console.log,modelRequest,diskInfo=statfs,probe=probeImage}){

const model='Qwen/Qwen4-35B-A3B';
const adminPassword=env.UNIGPU_TEST_PASSWORD,key=env.UNIGPU_API_KEY;
delete env.UNIGPU_TEST_PASSWORD;
delete env.UNIGPU_API_KEY;
function verify(condition,info){
 if(!condition)throw Error(info+' 未通过');
 log('✓ '+info);
}
const base='http://127.0.0.1:'+(Number(env.PORT)||8787);
let cookie='';
async function request(path,data,options={}){
 const {url=base,auth}=options;
 const r=await fetch(url+path,{method:data?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(200000),
  headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{cookie})},
  body:data?JSON.stringify(data):undefined});
 if(!r.ok)throw Error(path+' HTTP '+r.status);
 if(!auth&&r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
 if(data?.stream)return {id:r.headers.get('x-request-id'),text:await r.text()};
 return {id:r.headers.get('x-request-id'),data:await r.json()};
}
async function preflight(){
 const rows=(await run('nvidia-smi','--query-gpu=index,name,memory.total,driver_version','--format=csv,noheader,nounits')).split(/\r?\n/).map(s=>s.split(',').map(v=>v.trim()));
 verify(rows.length===4&&rows.every(([i,name,mem,driver],k)=>+i===k&&/\bL20\b/i.test(name)&&+mem>42000&&/^\d+\./.test(driver)),'4张L20及驱动 '+rows[0]?.[3]);
 verify(memory()>140*2**30,'主机内存大于140GiB');
 const docker=await run('docker','version','--format','{{.Server.Version}}');
 verify(docker,'Docker服务 '+docker);
 verify((await request('/health')).data.mode==='live','本机管理端live模式');
 if(accept)return;
 const repo=await scopeClient({},2**40,modelRequest).preview({model});
 const disk=await diskInfo(env.UNIGPU_DATA||fileURLToPath(new URL('../data/',import.meta.url)));
 verify(repo.files.some(x=>x.path==='tiktoken.model')&&repo.files.some(x=>x.path==='model.safetensors.index.json'),'ModelScope清单与分词文件');
 verify(disk.bavail*disk.bsize>repo.bytes+32*2**30,'模型盘可用空间覆盖权重并预留32GiB');
 if(!env.UNIGPU_TEST_IMAGE)throw Error('请设置UNIGPU_TEST_IMAGE为已经拉取的可信vLLM镜像');
 const id=await run('docker','image','inspect','--format','{{.Id}}',env.UNIGPU_TEST_IMAGE);
 const p=await probe(id,[0,1,2,3]);
 verify(!p.error&&p.count===4&&p.cuda,'容器四卡CUDA计算与NCCL支持 '+(p.error||p.cuda||''));
 verify(p.native&&p.flashinfer&&p.version,'vLLM原生Qwen4及FlashInfer '+(p.version||'版本未知')+' · '+id);
}
async function verifyService(){
 if(!adminPassword||!key)throw Error('请在环境变量中提供UNIGPU_TEST_PASSWORD及UNIGPU_API_KEY');
 const gateway=new URL(env.UNIGPU_TEST_URL||base);
 verify((gateway.origin===base||gateway.protocol==='https:')&&gateway.pathname==='/'&&!gateway.username&&!gateway.password,'网关地址为本机或HTTPS域名根路径');
 const auth={url:gateway.origin,auth:key};
 const alias=env.UNIGPU_TEST_ROUTE||'qwen4';
 await request('/api/login',{account:env.UNIGPU_TEST_USER||'admin',pw:adminPassword});
 const state=(await request('/api/state')).data;
 const grants=state.keys.filter(k=>k.prefix===key.slice(0,10));
 verify(grants.length===1&&grants[0].grants?.type==='route'&&grants[0].grants.ids.length===1,'密钥仅授权一条虚拟路由');
 const route=state.routes.find(r=>r.id===grants[0].grants.ids[0]&&r.name===alias);
 verify(route?.enabled&&route.policy==='direct','启用直连路由 '+alias);
 const j=state.jobs.find(x=>x.id===route.targets[0].id);
 verify(j?.status==='running'&&j.qwen4&&j.model===model&&j.engineFamily==='vllm'&&j.gpu===4&&j.slots.join(',')==='0,1,2,3','Qwen4原版vLLM四卡独占');
 const node=state.nodes.find(n=>n.id===j.node);
 verify(node?.local&&node.online&&node.cards.length===4&&node.cards.every(c=>/L20/i.test(c.model)&&c.used>0),'本机拓扑逐卡上报显存');
 verify(state.repositories.some(r=>r.id===j.repositoryId&&r.status==='ready'&&r.source==='modelscope'&&r.profile?.qwen4),'ModelScope模型已校验');
 verify(state.clusters.some(c=>c.id===j.cluster&&c.type==='MaaS'),'MaaS集群');
 const name='aaos-'+j.id;
 const info=JSON.parse(await run('docker','inspect','--format','[{{json .Image}},{{json .State.Running}},{{json .Config.Cmd}},{{json .Mounts}}]',name));
 verify(info[0]===j.imageId&&info[1]&&info[2].includes('--tensor-parallel-size')&&info[2][info[2].indexOf('--tensor-parallel-size')+1]==='4'&&info[3].some(m=>m.Destination==='/models/unigpu'&&!m.RW),'镜像ID、TP=4及只读模型卷');
 const q='只回复大写字母OK。';
 const trial=(await request('/api/trial',{job:j.id,q,limit:512,thinking:false})).data;
 verify(trial.result?.content?.trim()&&trial.result.output>0,'试验场真实对话与用量');
 const ids=(await request('/v1/models',null,auth)).data.data.map(x=>x.id);
 verify(ids.length===1&&ids[0]===alias,'网关只返回已授权路由');
 const payload={model:alias,messages:[{role:'user',content:q}],max_tokens:1024,temperature:0,chat_template_kwargs:{enable_thinking:false}};
 const normal=await request('/v1/chat/completions',payload,auth);
 verify(normal.id&&normal.data.model===alias&&normal.data.usage?.completion_tokens>0&&normal.data.choices[0].message.content?.trim(),'非流式响应、请求ID与用量');
 const stream=await request('/v1/chat/completions',{...payload,stream:true},auth);
 const events=stream.text.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trim());
 verify(stream.id&&stream.id!==normal.id&&events.pop()==='[DONE]'&&events.map(v=>JSON.parse(v)).some(c=>c.choices?.[0]?.delta?.content),'SSE正文与结束事件');
 const ledger=(await request('/api/state')).data.ledger;
 verify([normal.id,stream.id].every(id=>ledger.some(l=>l.requestId===id&&l.key===grants[0].id&&l.job===j.id&&l.routeId===route.id&&l.output>0)),'两笔网关用量与模型、路由、密钥一致');
}
try{
 await preflight();
 if(accept)await verifyService();
 log(accept?'实机验收通过':'部署前检查通过，尚未验证模型推理');
}
finally{if(cookie)await request('/api/logout',{}).catch(()=>{})}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const arg=process.argv[2];
 if(!['--preflight','--accept'].includes(arg))throw Error('需要指定 --preflight 或 --accept');
 try{await verifyL20({env:process.env,accept:arg==='--accept'})}
 catch(e){console.error('检查失败',e.message);process.exitCode=1}
}
