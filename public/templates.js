'use strict';
paths.templates='M4 3h6v7H3V4a1 1 0 0 1 1-1zm10 0h6a1 1 0 0 1 1 1v6h-7zm-11 11h7v7H4a1 1 0 0 1-1-1zm11 3h7m-3.5-3.5v7';
const recipeImages={vllm:'vllm/vllm-openai:latest',sglang:'lmsysorg/sglang:latest'};
const recipeLabel=k=>k==='sglang'?'SGLang':'vLLM';
const recipeBuiltins=[
 ['Qwen/Qwen3-8B','vllm',1,1,8192,'单卡对话'],
 ['Qwen/Qwen3-32B','vllm',2,2,16384,'跨机流水线并行'],
 ['deepseek-ai/DeepSeek-R1-Distill-Qwen-32B','sglang',2,2,8192,'跨机张量并行'],
 ['Qwen/Qwen3-0.6B','vllm',1,1,4096,'轻量验证'],
 ['Qwen/Qwen3-8B','sglang',1,1,16384,'单机推理'],
 ['deepseek-ai/DeepSeek-R1-Distill-Llama-70B','vllm',2,4,8192,'多卡推理']
].map(([model,family,machines,cards,ctx,name],i)=>({id:'preset-'+i,model,family,cards,machines,name,tp:family==='vllm'?cards:cards*machines,image:recipeImages[family],params:[{key:family==='vllm'?'max-model-len':'context-length',value:String(ctx)}]}));
function allRecipes(){return [...scoped(S.templates||[]),...recipeBuiltins]}
function templatePage(){
 const cards=allRecipes().filter(t=>{
  const family=recipeLabel(t.family),arch=t.machines>1?'跨机分布式':'单机';
  return (!facet||[arch,family,t.tenant?'我的模板':'内置模板'].includes(facet))&&match(t.name,t.model,family,t.image,arch,...t.params.map(k=>k.value));
 }).map(t=>{
  const ctx=t.params.find(p=>['max-model-len','context-length'].includes(p.key));
  return `<article class="recipeCard panel">
  <div class="recipeLink"><b class="engineBadge ${t.family}">${recipeLabel(t.family)}</b><small>${t.tenant?tenantName(t.tenant):'内置模板'}</small></div>
  <h3 title="${esc(t.model)}">${esc(t.model.split('/')[1])}</h3><div class="recipeDesc">${esc(t.name)} · ${esc(t.model.split('/')[0])}</div>
  <div class="recipeFacts"><div>资源规格<b>${t.machines}机 × ${t.cards}卡</b></div><div>并行策略<b>TP ${t.tp} · PP ${t.cards*t.machines/t.tp}</b></div><div>上下文<b>${ctx?esc(ctx.value):'引擎默认'}</b></div></div>
  <div class="recipeImg" title="${esc(t.image)}">${icon('engines',15)} ${esc(t.image)}</div>
  <div class="recipeLink"><div>${link('查看配置','recipeDetail',t.id)}${t.tenant?link('删除','recipeDelete',t.id,'red'):''}</div>${btn('使用模板','recipeUse','model','primary',t.id)}</div></article>`;
 }).join('');
 return `<div class="recipeBar panel">${tools('搜索模型、引擎、镜像或上下文',['单机','跨机分布式','vLLM','SGLang','我的模板','内置模板'])}
 <div class="actions"><a href="https://flitai.io/marketplace" target="_blank" rel="noopener noreferrer">FlitAI模型广场 ↗</a><a href="https://docs.gpustack.ai/latest/user-guide/model-catalog/" target="_blank" rel="noopener noreferrer">GPUStack目录 ↗</a></div></div>
 <div class="repoTop"><span>${S.demo?'演示环境 · 模拟拉取与部署':'内置模板为参考配置，请核对显存、引擎版本与镜像授权。'}</span>${link('如何复用第三方配置','recipeHelp')}</div>`+(cards?'<div class="recipeGrid">'+cards+'</div>':blank('没有匹配的模板'));
}
function parallelDetails(j){
 const p=j.plan;
 return [['使用模板',esc(p.title)],['并行配置',p.machines+'机 × '+p.cards+'卡 · TP '+p.tp+' / PP '+p.pp],
 ['网络',p.network==='bridge'?'Docker端口映射':esc(p.network.toUpperCase())+' · '+esc(j.ranks[0].addr)+':'+p.master+' · API '+p.api],
 ...(p.network==='roce'?[['GID / TC',(p.gid??'自动')+' / '+(p.tc??'默认')]]:[]),
 ...j.ranks.map(r=>['Rank '+r.rank,esc(row(S.nodes,r.node).name)+' · GPU '+r.slots.join(',')+' · '+esc([r.iface,r.hca].filter(Boolean).join(' '))+' '+esc(({prepared:'准备完成',pending:'准备中',stopped:'已停止',running:'运行中',failed:'失败'})[r.status])])];
}
function importRecipe(){
 const f=pop('导入推理模板',
  note('粘贴一份GPUStack spec、GPUWorks模型规格、UniGPU-Hub JSON或受支持的vLLM / SGLang启动参数。请先确认许可并删除凭据。')+
  '<label>粘贴配置<textarea name="raw" rows="10" required maxlength="65536" placeholder="backend: vLLM&#10;huggingface_repo_id: Qwen/Qwen3-8B&#10;backend_parameters:&#10;  - --max-model-len=8192"></textarea></label>'+
  '<div class="recipeLink">'+btn('填入GPUStack格式示例','sampleStack')+btn('填入GPUWorks格式示例','sampleWorks')+'</div><label>或读取本地文件<input type="file" accept=".yaml,.yml,.json,.txt"></label>',
  b=>quickForm(parseRecipe(b.raw)),'解析并预览');
 f.querySelector('input[type=file]').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  if(file.size>65536)return toast('模板超过64KiB',true);
  f.elements.raw.value=await file.text();
 };
}
function distributedForm(f,asset){
 const t=row(S.engines,f.elements.engineId.value),r=row(S.repositories,asset);
 const family=t.family==='sglang'?'sglang':'vllm';
 const params=[...f.querySelectorAll('.paramRow')].map(el=>({key:el.querySelector('select').value,value:el.querySelector('input').value})).filter(x=>x.value);
 const cluster=f.elements.cluster.value;
 quickForm({...recipeBuiltins[family==='vllm'?1:2],name:'跨机分布式',model:r.model||f.elements.model.value,image:t.image||recipeImages[family],tenant:row(S.clusters,cluster).tenant,cluster:S.demo&&!t.id?null:cluster,asset,service:f.elements.namedItem('name').value,params:params.length?params:[]});
}
function quickForm(t){
 const clusters=scoped(S.clusters).filter(c=>c.type==='MaaS'&&(!t.tenant||t.tenant===c.tenant));
 if(!clusters.length)return pop('模板部署',note('请先在该租户下创建MaaS集群。')+btn('前往集群','go','cluster','primary','clusters'));
 const chosen=t.cluster||(S.demo&&t.machines>1&&clusters.find(c=>c.id==='demo-fabric')?.id)||clusters[0].id;
 const f=pop('配置推理服务',
  (t.ignored?.length?note('请核对以下未映射字段或默认值 · '+esc(t.ignored.join('、'))):'')+
  pair(input('服务名称','name',t.service||t.model.split('/')[1].toLowerCase().slice(0,48),'text','maxlength="60"'),pick('MaaS集群','cluster',clusters.map(c=>[c.id,c.name+' · '+row(S.tenants,c.tenant).name]),chosen))+
  pair(pick('推理引擎','family',[['vllm','vLLM'],['sglang','SGLang']],t.family),input('镜像与版本','image',t.image))+
  pair('<label>模型来源<select name="repositoryId"></select></label>',input('模型ID','model',t.model))+
  '<div class="recipeLink"><strong>节点与并行</strong><small>仅支持同型号NVIDIA整卡 · 单机或跨机</small></div>'+
  '<div class="recipeLine">'+integer('节点数','machines',t.machines,1,16)+integer('每机卡数','cards',t.cards,1,64)+'<label>并行策略<select name="parallel"></select></label><label>通信网络<select name="network"></select></label></div>'+
  '<div id="rankSet"></div><div id="netSet" class="recipeLine"></div><div id="planSummary"></div>'+
  '<details class="tuneBox"><summary>启动参数与资源</summary><div class="tuneInner">'+
  pair(integer('每机CPU（核）','cpu',8,1),integer('每机内存（GiB）','ram',32,1))+integer('每机共享内存（GiB）','shm',16,1,512)+
  '<div class="recipeLink"><b>引擎参数</b>'+btn('添加参数','recipeKV','plus','link')+'</div><div id="recipeKV"></div>'+
  pricing('chat')+'</div></details>'+
  '<details class="tuneBox"><summary>预览各节点启动配置</summary><pre id="rankPreview"></pre></details>'+
  pair(input('模板名','templateName',t.name.slice(0,60)), '<div class="actions">'+btn('保存为租户模板','savePreset','save')+'</div>')+
  note(S.demo?'演示环境不会下载镜像或启动容器。':'确认部署后按节点白名单拉取镜像，拉取失败时检查本地镜像。跨机使用主机网络，请先隔离通信网络并确认端口空闲。'),
  async b=>{
   const data=read();priceCents(b);
   await change('deploy',{name:b.name,kind:'model',mode:'full',task:'chat',cluster:b.cluster,model:data.model,repositoryId:b.repositoryId,cpu:b.cpu,ram:b.ram,shm:b.shm,input:b.input,output:b.output,params:data.params,plan:data.plan});
   go('model');
  },'确认部署');
 modal.classList.add('planModal');
 const field=k=>f.elements.namedItem(k),val=k=>field(k)?.value||'';
 const multi=()=>+val('machines')>1;
 const dialogError=m=>f.querySelector('.error').textContent=m;
 const candidates=()=>S.nodes.filter(n=>n.cluster===val('cluster')&&n.online&&!n.drain&&n.kind!=='Kubernetes'&&(n.sim?/NVIDIA/i.test(n.model):n.templateSupport&&n.runtime&&n.nvidia));
 const net=n=>n.sim?{addr:n.host,iface:'ens5f0',hcas:['mlx5_0:1','mlx5_1:1']}:n.fabric;
 const free=n=>Array.from({length:n.count},(_,i)=>i).filter(i=>!n.cards?.[i]?.mig&&!reservedAt(n,i).length).length;
 const area=$('#recipeKV');
 function addKV(k='',v=''){
  const keys=engineKeys[val('family')==='sglang'?'pd':'normal'];
  if(k&&!keys.includes(k))throw Error('参数不适用于当前引擎 · '+k);
  if(area.children.length>=keys.length)throw Error('已达到可选参数数量');
  const used=[...area.querySelectorAll('select')].map(s=>s.value);
  area.insertAdjacentHTML('beforeend','<div class="paramRow"><select aria-label="参数名">'+options(keys.map(x=>[x,x]),k||keys.find(x=>!used.includes(x)))+'</select><input aria-label="参数值" value="'+esc(v)+'" required maxlength="256">'+ib('close','removeKV','移除参数')+'</div>');
  area.lastElementChild.querySelector('button').onclick=e=>{e.stopPropagation();e.currentTarget.parentNode.remove();summary()};
 }
 function read(){
  const nodes=[...f.querySelectorAll('[name=rank]:checked')].map(x=>x.value);
  const leader=val('leader');
  if(nodes.includes(leader))nodes.unshift(...nodes.splice(nodes.indexOf(leader),1));
  const cards=+val('cards'),machines=+val('machines'),tp=cards*(val('parallel')==='tp'?machines:1);
  const params=[...area.children].map(q=>({key:q.querySelector('select').value,value:q.querySelector('input').value}));
  const plan={title:val('templateName'),family:val('family'),image:val('image'),cards,nodes,tp,network:val('network'),api:val('api'),master:val('master'),gid:val('gid'),tc:val('tc'),links:nodes.map(k=>val('hca-'+k).trim())};
  return {model:val('model'),params,plan,machines};
 }
 function summary(){
  const {params,plan:p,machines,model}=read();
  const ok=machines>0&&machines===p.nodes.length&&p.cards*machines<=128&&(!multi()||p.nodes.includes(val('leader')))&&p.nodes.every(k=>free(row(S.nodes,k))>=p.cards)&&new Set(p.nodes.map(k=>row(S.nodes,k).model)).size===1;
  const count=p.cards*machines,head=net(row(S.nodes,p.nodes[0]))?.addr;
  $('#planSummary').innerHTML='<div class="capacity '+(ok?'':'unavailable')+'">已选 '+p.nodes.length+' / '+machines+' 台 · 共 '+count+' 张整卡 · TP '+p.tp+' / PP '+(p.tp?count/p.tp:0)+(ok?(multi()?' · 主节点 '+esc(head):''):' · 请选足同型号空闲节点并指定主节点')+'</div>';
  f.querySelector('[type=submit]').disabled=!ok;
  $('#rankPreview').textContent=[p.image,model,params.map(k=>'--'+k.key+' '+k.value).join(' '),...p.nodes.map((k,i)=>'Rank '+i+'  '+row(S.nodes,k).name+'  '+p.cards+' GPU  '+(multi()?net(row(S.nodes,k))?.addr+' → '+head+':'+p.master:'Docker')+(p.network==='roce'?'  HCA '+p.links[i]:''))].join('\n');
 }
 function ranks(){
  const prev=[...f.querySelectorAll('[name=rank]:checked')].map(x=>x.value);
  const old=val('leader'),roce=val('network')==='roce';
  let left=+val('machines'),first=true,model='';
  const rows=candidates().sort((a,b)=>free(b)-free(a)).map(n=>{
   const l=net(n),available=free(n),enabled=available>=+val('cards')&&(!multi()||l&&(!roce||l.hcas.length));
   if(enabled&&!model)model=n.model;
   const selected=enabled&&model===n.model&&left>0&&(!prev.length||prev.includes(n.id));
   const lead=selected&&(old===n.id||(!prev.includes(old)&&first));
   if(selected){left--;first=false}
   return `<div class="nodePick ${enabled?'':'muted'}"><label><input type="checkbox" name="rank" value="${esc(n.id)}" ${enabled?'':'disabled'} ${selected?'checked':''}> <b>${esc(n.name)}</b></label><span>${esc(n.model)} · 空闲 ${available}/${n.count}卡</span>${multi()?'<span>'+esc(l?l.iface+' · '+l.addr:'未启用跨机通信')+'</span><label><input type="radio" name="leader" value="'+esc(n.id)+'" '+(enabled?'':'disabled')+' '+(lead?'checked':'')+'> 主节点</label>':''}
    ${roce&&enabled?'<label class="hcaInput">HCA端口<input name="hca-'+esc(n.id)+'" value="'+esc(val('hca-'+n.id)||l.hcas.join(','))+'" placeholder="mlx5_0:1,mlx5_1:1"></label>':''}</div>`;
  }).join('');
  $('#rankSet').innerHTML=rows||note('没有可选的新版NVIDIA工作节点。请检查集群、运行时和Agent版本。');
  $('#netSet').innerHTML=multi()?integer('通信端口','master',val('master')||29501,1024,65535)+integer('服务端口','api',val('api')||18000,1024,65535)+(roce?'<label>GID Index<input name="gid" type="number" min="0" max="255" placeholder="自动" value="'+esc(val('gid'))+'"></label><label>Traffic Class<input name="tc" type="number" min="0" max="255" placeholder="默认" value="'+esc(val('tc'))+'"></label>':''):'';
  summary();
 }
 function layout(reset=false){
  if(reset)$('#rankSet').innerHTML='';
  const sg=val('family')==='sglang';
  field('parallel').innerHTML=options(multi()&&!sg?[['pp','机内TP + 机间PP'],['tp','全局TP']]:[['tp','全局TP']],val('parallel')||(t.tp===t.cards&&t.machines>1?'pp':'tp'));
  field('network').innerHTML=options(multi()?[['tcp','TCP'],['roce','RoCE']]:[['bridge','单机桥接']],val('network')||(S.demo?'roce':'tcp'));
  ranks();
 }
 function models(){
  const tenant=row(S.clusters,val('cluster')).tenant;
  const ready=S.repositories.filter(x=>x.tenant===tenant&&x.task==='chat'&&x.status==='ready');
  const same=ready.filter(x=>x.model===t.model);
  const choice=ready.find(x=>x.id===t.asset)||(same.length===1?same[0]:null);
  field('repositoryId').innerHTML=options([['','远程模型ID'],...ready.map(r=>[r.id,r.model+' · '+r.revision])],choice?.id||'');
  field('repositoryId').onchange=()=>{
   field('model').readOnly=!!val('repositoryId');
   field('model').value=ready.find(r=>r.id===val('repositoryId'))?.model||t.model;
   summary();
  };
  field('repositoryId').onchange();
 }
 field('cluster').onchange=()=>{models();layout(true)};
 field('family').onchange=()=>{area.innerHTML='';field('image').value=recipeImages[val('family')];layout()};
 field('machines').onchange=field('cards').onchange=()=>layout(true);
 field('network').onchange=()=>ranks();
 field('parallel').onchange=summary;
 f.oninput=summary;
 f.onchange=e=>{
  if(e.target.name==='leader'){
   const item=[...f.querySelectorAll('[name=rank]')].find(q=>q.value===e.target.value);
   if(item)item.checked=true;
  }
  if(e.target.name==='rank'){
   if(!multi()&&e.target.checked)for(const q of f.querySelectorAll('[name=rank]'))if(q!==e.target)q.checked=false;
   const chosen=f.querySelector('[name=rank]:checked');
   if(multi()&&chosen&&!read().plan.nodes.includes(val('leader')))for(const radio of f.querySelectorAll('[name=leader]'))radio.checked=radio.value===chosen.value;
  }
  summary();
 };
 f.querySelector('[data-do=recipeKV]').onclick=e=>{e.stopPropagation();try{addKV()}catch(err){dialogError(err.message)}};
 f.querySelector('[data-do=savePreset]').onclick=async e=>{
  e.stopPropagation();
  const {plan:p,model,params,machines}=read();
  try{
   await change('templateSave',{name:p.title,model,params,machines,cards:p.cards,tp:p.tp,image:p.image,family:p.family,tenant:row(S.clusters,val('cluster')).tenant});go('templates');
  }catch(err){dialogError(err.message)}
 };
 for(const k of t.params)addKV(k.key,k.value);
 models();layout(true);
}
Object.assign(extraActions,{
 templateImport:importRecipe,chooseRecipe:()=>{modal.close();go('templates')},quickCustom:()=>quickForm({...recipeBuiltins[0],name:'自定义模板'}),
 recipeUse:id=>quickForm(allRecipes().find(x=>x.id===id)),
 recipeDelete:id=>pop('删除推理模板',note('已部署的服务保留原有配置。'),()=>change('templateDelete',{id}),'确认删除'),
 recipeDetail:id=>{
  const {name,model,family,image,cards,machines,tp,params}=allRecipes().find(x=>x.id===id);
  pop('模板配置',note('模板只保存可复用的部署参数。实际节点、网络、密钥、模型文件与价格在部署时配置。')+'<pre class="recipeCode">'+esc(JSON.stringify({model,family,image,cards,machines,tp,params},null,2))+'</pre>'+btn('使用模板','recipeUse','model','primary',id));
 },
 recipeHelp:()=>pop('复用第三方配置',note('在来源网站确认使用许可后，复制一条规格。点击导入模板，粘贴JSON或简化YAML。支持模型ID、镜像、引擎、并行度和部分启动参数。')+note('平台不执行第三方脚本、环境变量和挂载指令。预览时检查跳过的字段、引擎版本及显存。镜像须由节点管理员加入UNIGPU_ALLOWED_IMAGES。')+btn('导入模板','templateImport','upload','primary')),
 sampleStack:()=>{$('#form').elements.raw.value='backend: vLLM\nhuggingface_repo_id: Qwen/Qwen3-8B\nbackend_parameters:\n  - --max-model-len=8192\n  - --gpu-memory-utilization=0.85'},
 sampleWorks:()=>{$('#form').elements.raw.value='models:\n  - model_id: Qwen/Qwen3-8B\n    specs:\n      - engine: sglang\n        image: lmsysorg/sglang:latest\n        args: [--context-length, 8192, --tp-size, 1]'}
});
