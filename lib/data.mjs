import {randomBytes,scryptSync, timingSafeEqual, createHash} from 'node:crypto';
export const token=()=>randomBytes(24).toString('hex');
export const id=()=>randomBytes(8).toString('hex');
export const hash=s=>createHash('sha256').update(s).digest('hex');
export function password(value,salt=id()+id()){
  return salt+':'+scryptSync(value,salt,48).toString('hex');
}
export function same(a,b){
  return typeof a==='string' && typeof b==='string' && timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
}
export function check(p,msg,status=400){
  if(!p)throw Object.assign(new Error(msg),{status});
}
export function str(v,len=60){
  check(typeof v==='string'&&v.trim().length>0&&v.trim().length<=len,'请填写有效内容，最多'+len+'个字符');
  return v.trim();
}
export function num(v,lo=0,hi=1000000){
  check(v!==''&&v!=null&&Number.isSafeInteger(+v)&&+v>=lo&&+v<=hi,'请输入范围内的整数');
  return +v;
}
export const roles={admin:'系统管理员',security:'安全管理员',audit:'审计管理员',operator:'租户管理员',user:'开发者'};
// Public sample credentials for the isolated demo only. Never expose stored passwords.
export function demoAccounts(users,offline=false){
 const samples=['admin','security','audit','lin.yuan','song.ning','zhou.ming'];
 return users.filter(u=>!u.disabled&&!u.sso&&(offline||(!u.customPassword&&samples.includes(u.account)))).map(({account,name,role})=>{
  const index=samples.indexOf(account);
  return {account,name,role,label:roles[role],demoPassword:'UniGPU@Demo'+String(index+1).padStart(2,'0')};
 });
}
export const types=['Docker','工作站','Kubernetes'];
export function seed(demo,credentials={}){
  const s={tenants:[],depts:[],users:[],nodes:[],clusters:[],jobs:[],books:[],docs:[],keys:[],ledger:[],events:[],series:[]};
  for(const role of ['admin','security','audit']){
    const pw=credentials[role]||token().slice(0,20);
    if(!demo&&!credentials[role])console.log('首次初始化，请妥善保存 '+role+'  '+pw);
    s.users.push({id:role,name:roles[role],account:role,role,pw:password(pw),tenant:'',dept:''});
  }
  if(!demo)return s;
  s.tenants=[{id:'ai',name:'人工智能研究院',quota:96},{id:'lab',name:'联合创新实验室',quota:48},{id:'tech',name:'技术中心',quota:32}];
  s.depts=[{id:'d1',name:'大模型研发部',tenant:'ai'},{id:'d2',name:'算法工程部',tenant:'lab'},{id:'d3',name:'平台研发部',tenant:'tech'}];
  for(const [i,role] of ['operator','user','user'].entries()){
    s.users.push({id:'u'+i,name:['林远','宋宁','周铭'][i],role,tenant:s.tenants[i].id,dept:'d'+(i+1),account:['lin.yuan','song.ning','zhou.ming'][i],pw:password(token())});
  }
  let n=0;
  for(const [name,type,tenant,models] of [
    ['大模型推理集群','MaaS','ai',['NVIDIA H800','NVIDIA H800','NVIDIA H800','NVIDIA H800','NVIDIA A100','NVIDIA A100']],
    ['算法研发集群','GPU','lab',['昇腾 910B','昇腾 910B','昇腾 910B','昇腾 910B']],
    ['通用计算集群','GPU','tech',['海光 BW100','海光 BW100','海光 BW100']],
    ['多模态服务集群','MaaS','ai',['NVIDIA A100','NVIDIA A100']],
    ['工作站资源池','GPU','tech',['NVIDIA RTX 4090','NVIDIA RTX 4090']]
  ]){
    const cluster='c'+s.clusters.length;
    s.clusters.push({id:cluster,name,type,tenant});
    for(const model of models){
      const ws=model.includes('4090'),count=ws?4:8;
      n++;
      const kind=ws?'工作站':n===13?'Kubernetes':'Docker';
      s.nodes.push({id:'n'+n,name:('gpu-'+['cn','lab','dev'][['ai','lab','tech'].indexOf(tenant)]+'-'+('0'+n).slice(-2)),
        tenant,cluster,kind,host:'10.24.'+s.clusters.length+'.'+(10+n),model,count,cpu:ws?32:128,ram:ws?128:1024,
        vram:ws?24:model.startsWith('NVIDIA')?80:64,util:[84,74,81,67,66,77,53,78,41,64,62,46,37,74,69,46,0][n-1],
        mem:[75,82,71,73,61,54,43,45,56,63,45,36,29,64,71,53,0][n-1],seen:n===17?0:Date.now(),sim:true});
    }
  }
  for(const [k,i,gpu,name,model] of [
    ['model',1,8,'deepseek-r1','deepseek-ai/DeepSeek-R1-Distill-Llama-70B'],
    ['model',2,8,'qwen3-32b','Qwen/Qwen3-32B'],['model',3,8,'qwen3-coder','Qwen/Qwen3-Coder-30B-A3B-Instruct'],
    ['model',4,8,'qwen2-72b','Qwen/Qwen2.5-72B-Instruct'],['model',5,4,'qwen3-8b','Qwen/Qwen3-8B'],
    ['lab',7,8,'模型微调实验'],['lab',8,8,'图像分类训练'],['lab',9,4,'向量模型评估'],['lab',10,4,'语音识别实验'],
    ['lab',11,8,'多卡训练环境'],['lab',12,4,'推理性能评测'],['app',12,0,'文档服务','nginx:alpine'],
    ['model',14,4,'qwen-vl','Qwen/Qwen2.5-VL-32B-Instruct'],['model',15,4,'bge-chat','Qwen/Qwen2.5-7B-Instruct'],
    ['lab',16,2,'视觉算法工作站']
  ]){
    const node=s.nodes[i-1];
    s.jobs.push({id:'j'+s.jobs.length,name,kind:k,image:k==='model'?'vllm/vllm-openai:latest':model||'quay.io/jupyter/pytorch-notebook:latest',model:k==='model'?model:'',
      tenant:node.tenant,node:node.id,cluster:node.cluster,gpu,slots:Array.from({length:gpu},(_,j)=>j),status:'running',desired:'running',
      cpu:8,ram:32,port:k==='lab'?8888:k==='app'?80:8000,owner:'admin',created:Date.now()-i*3600000,input:200,output:800});
  }
  const now=Date.now();
  for(let h=0;h<24*8;h++){
    for(const [i,j] of s.jobs.filter(j=>j.kind==='model').entries()){
      const t=now-3600000*h;
      const input=Math.round((1165300+394000*(1+Math.sin(h*0.4+i))+i*45665)*(.68+.29*Math.cos(h*.54)+.19*Math.sin(h*.86)));
      const output=Math.round((565060+262000*(1+Math.sin(h*0.2+i)))*(.7+.27*Math.cos(h*.54)+.12*Math.sin(h*1.8)));
      s.ledger.push({id:id(),tenant:j.tenant,model:j.name,job:j.id,user:'u0',time:t,input,output,amount:input*j.input+output*j.output,ip:j.input,op:j.output,requests:Math.round((901+i*107+h)*(.75+.22*Math.cos(h*.54)+.17*Math.sin(h*.86))),source:'示例汇总'});
    }
  }
  s.books.push({id:'kb',name:'研发团队使用手册',tenant:'ai',desc:'算力申请、开发环境与模型服务的操作说明'});
  s.docs.push({id:id(),book:'kb',name:'开发环境指南.md',content:'如何申请GPU开发环境？在容器实例中选择新建实例，选择GPU算力集群后，指定卡数和内存。实例运行后，点击进入JupyterLab。停止前请先保存文件。\n\n模型如何调用？在模型服务页面创建服务，待服务就绪后，在API密钥页面创建租户密钥，使用服务名称作为请求中的model参数。',time:now});
  s.events.push({id:id(),actor:'admin',time:now,action:'初始化演示环境',target:'UniGPU-Hub'});
  return s;
}
export const online=n=>!!n.seen&&(n.sim||Date.now()-n.seen<90000);
export const reserve=j=>j.status!=='stopped';
export function search(s,book,q){
  const toTerms=t=>[...t.toLowerCase().matchAll(/[\u3400-\u9fff]|[a-z0-9_]+/gu)].map(x=>x[0]);
  const terms=[...new Set(toTerms(q))];
  const pairs=terms.slice(1).map((x,i)=>terms[i]+x);
  return s.docs.filter(d=>d.book===book).flatMap(d=>{
    const chunks=[];
    for(const para of d.content.split(/\n\s*\n/)){
      for(let i=0;i<para.length;i+=350){
        const content=para.slice(i,i+420),lower=content.toLowerCase();
        const score=terms.filter(t=>lower.includes(t)).length+3*pairs.filter(t=>lower.includes(t)).length;
        if(score)chunks.push({name:d.name,content,score});
      }
    }return chunks;
  }).sort((a,b)=>b.score-a.score).slice(0,5);
}
export const tasks={chat:'大语言模型',image:'文生图',video:'视频生成',embedding:'向量化',rerank:'重排'};
export const byCall=type=>['image','video','rerank'].includes(type);
export function upgradeDemo(s){
  if(!s.fabricDemo&&s.tenants.some(t=>t.id==='ai')&&s.nodes.some(n=>n.sim&&n.id==='n1')){
    s.fabricDemo=true;
    s.clusters.push({id:'demo-fabric',name:'RoCE推理集群',type:'MaaS',tenant:'ai'});
    for(let i=0;i<2;i++)s.nodes.push({id:'fabric-'+i,name:'rdma-0'+(i+1),host:'10.33.8.'+(11+i),cluster:'demo-fabric',tenant:'ai',kind:'Docker',model:'NVIDIA H800',count:8,vram:80,cpu:128,ram:1024,util:0,mem:0,seen:Date.now(),sim:true});
  }
  if(s.release>=2)return;
  s.release=2;
  // Only augment the original sample inventory. Do not recreate user-deleted resources.
  const samples=[
   ['image','qwen-image','Qwen/Qwen-Image','n6',[0,1]],
   ['image','flux-dev','black-forest-labs/FLUX.1-dev','n6',[2,3]],
   ['video','wan-video','Wan-AI/Wan2.2-T2V-A14B-Diffusers','n15',[4,5]],
   ['video','hunyuan-video','tencent/HunyuanVideo','n15',[6,7]],
   ['embedding','bge-m3','BAAI/bge-m3','n5',[4]],
   ['embedding','qwen3-embedding','Qwen/Qwen3-Embedding-0.6B','n5',[5]],
   ['rerank','bge-reranker','BAAI/bge-reranker-v2-m3','n5',[6]],
   ['rerank','qwen3-reranker','Qwen/Qwen3-Reranker-0.6B','n5',[7]]
  ];
  for(const [task,name,model,node,slots] of samples){
    const n=s.nodes.find(x=>x.id===node&&x.sim&&x.tenant==='ai'&&x.kind==='Docker'&&!x.drain);
    if(!n||!s.clusters.some(x=>x.id===n.cluster&&x.type==='MaaS')||s.jobs.some(j=>j.name===name||j.node===node&&reserve(j)&&slots.some(i=>j.slots.includes(i))))continue;
    const held=s.jobs.filter(j=>reserve(j)&&j.tenant===n.tenant).reduce((a,j)=>a+j.gpu,0);
    if(held+slots.length>s.tenants.find(t=>t.id===n.tenant).quota)continue;
    s.jobs.push({id:'sample-'+name,kind:'model',task,name,model,node,cluster:n.cluster,tenant:n.tenant,slots,gpu:slots.length,
      image:['image','video'].includes(task)?'vllm-omni (演示)':'vllm/vllm-openai:latest',cpu:4,ram:16,port:8000,owner:'admin',
      created:Date.now()-3600000,status:'running',desired:'running',input:80,output:0,rate:task==='video'?50:task==='image'?8:1});
  }
}
export function trialInput(j,b){
  const task=j.task||'chat';
  const q=str(b.q,task==='rerank'?1500:5000);
  const p={task,q};
  if(task==='chat'){
    const history=b.history||[];
    check(Array.isArray(history)&&history.length<=20&&history.every((m,i)=>m&&m.role===(i%2?'assistant':'user')&&typeof m.content==='string'&&m.content.length<=32000)&&history.length%2===0,'历史消息格式无效');
    p.messages=[...history.map(({role,content})=>({role,content})),{role:'user',content:q}];
    p.temperature=Number(b.temperature??0.7);
    check(Number.isFinite(p.temperature)&&p.temperature>=0&&p.temperature<=2,'温度超出范围');
    p.limit=num(b.limit??1024,1,8192);
  }
  if(task==='rerank'||task==='embedding'){
    const lines=task==='rerank'?str(b.docs,10000):q;
    p.texts=lines.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    check(p.texts.length>=1&&p.texts.length<=16,'请输入1到16行文本');
    if(task==='rerank')p.top=Math.min(num(b.top??3,1,16),p.texts.length);
  }
  if(task==='image'||task==='video'){
    check((task==='image'?['1024x1024','1280x720','720x1280']:['832x480','1280x720','480x832']).includes(b.size),'该分辨率不可用');
    p.size=b.size;
    if(task==='video')p.seconds=num(b.seconds,1,10);
  }
  return p;
}
export function recordTrial(j,u,output,demo,duration){
  const task=j.task||'chat',flat=byCall(task);
  const input=num(output.input??0,0,10000000),out=num(output.output??0,0,10000000);
  const amount=flat?j.rate*1000000:input*j.input+out*j.output;
  check(Number.isSafeInteger(amount)&&amount>=0,'计费配置错误');
  return {id:id(),time:Date.now(),job:j.id,tenant:j.tenant,user:u.id,model:j.name,task,requests:1,source:demo?'试验场模拟':'试验场',...(j.external?{provider:j.provider,upstream:j.model}:{}),
    input,output:out,ip:flat?0:j.input,op:flat?0:j.output,rate:flat?j.rate:null,amount,duration};
}
function mockVector(text,seed){
  const v=Array(32).fill(0);
  for(const c of text.toLowerCase())v[(c.codePointAt(0)*31+seed)%v.length]++;
  const norm=Math.hypot(...v)||1;
  return v.map(x=>+(x/norm).toFixed(6));
}
export function demoTrial(j,p){
  const seed=Array.from(j.name).reduce((a,c)=>a+c.charCodeAt(0),0);
  const res={task:p.task,sample:true,seed};
  if(p.task==='chat'){
    const snippet=p.q.slice(0,65);
    const reply=/首字|TTFT|延迟/.test(p.q)?[
      '首字延迟（TTFT）表示从发出请求到收到第一个输出词元的等待时间。建议在相同并发数下同时比较P50和P99，后者更容易暴露高峰期的排队问题。',
      '先区分排队、输入预处理与首个词元生成的耗时。若并发增加后吞吐量持平，但TTFT P99上升，说明少量用户的等待时间变长了。',
      '把请求发出和首个词元到达的时间相减，即可得到TTFT。对话场景要同时观察长输入、并发升高和缓存命中变化带来的影响。'
    ]:/整卡|切分|显存|GPU/i.test(p.q)?[
      '持续高负载推理适合整卡。多个小模型并发较低且显存占用稳定时，可按模型权重、KV缓存和运行时开销选择分区。',
      '先统计模型峰值显存，再用相同请求对比整卡和切分实例的吞吐量与首字延迟。若小模型只占一部分显存，分区有助于提高资源利用率。',
      '例如，同一张80GB卡可在演示环境模拟四个20GB实例。实际部署需核对硬件支持的分区规格，并为推理过程预留显存。'
    ]:[
      '收到你的问题“'+snippet+'”。可以先确认使用场景和约束，再选择一组可重复测试的样例。',
      '关于“'+snippet+'”，建议先列出验收条件，使用同一组输入比较结果、耗时和成本。',
      '你提到了“'+snippet+'”。建议从目标、输入和预期结果三方面补充信息，再做对照测试。'
    ];
    res.content=(p.messages.at(-3)?.role==='user'?'结合上一轮“'+p.messages.at(-3).content.slice(0,30)+'”的讨论，':'')+reply[j.name==='qwen3-coder'?1:seed%3];
    res.input=Math.ceil(p.messages.reduce((a,m)=>a+m.content.length,0)*.8);
    res.output=Math.ceil(res.content.length*.8);
  }else if(p.task==='embedding'){
    res.vectors=p.texts.map(t=>mockVector(t,seed));res.input=Math.ceil(p.q.length*.8);
  }else if(p.task==='rerank'){
    const tokens=[...new Set(p.q.toLowerCase())];
    res.results=p.texts.map((text,index)=>({text,index,score:+(tokens.filter(c=>text.toLowerCase().includes(c)).length/tokens.length*.9+((seed+index)%7)/100).toFixed(4)})).sort((a,b)=>b.score-a.score).slice(0,p.top);
  }else{res.size=p.size;res.seconds=p.seconds}
  return res;
}
