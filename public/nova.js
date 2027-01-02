'use strict';
paths.bench='M3 20V4m0 16h18M7 14l4-5 4 3 6-8M16 4h5v5';
paths.globe='M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20';
function loginScreen(info){
 const samples=info.demo?info.accounts:[];
 const auth=`<label>用户名<input name="account" placeholder="请输入用户名" autocomplete="${info.demo?'off':'username'}" autocapitalize="none" spellcheck="false" required></label>
 <label>密码<input type="password" name="pw" autocomplete="${info.demo?'off':'current-password'}" placeholder="请输入密码" required></label>`;
 const quick=samples.length?`<div class="loginSamples" role="group" aria-label="开发测试账号">
  <div class="sampleHeading">开发测试账号<span>点击自动填入</span></div>
  <div class="sampleGrid">${samples.map(a=>`<button type="button" class="sampleAccount" data-sample="${esc(a.account)}" aria-pressed="false"><strong>${esc(a.label===a.name?a.name:a.name+' · '+a.label)}</strong><span>${esc(a.account)}</span></button>`).join('')}</div></div>`:'';
 const links=(info.providers||[]).map(x=>info.demo?btn(esc(x.name),'mockSSO','shield'):`<a class="btn" href="${esc(x.path)}">${icon('shield',16)}${esc(x.name)}</a>`).join('');
 const plane=Array.from({length:15},(_,i)=>`<path d="M-80 ${110+i*14}h${200+(i%3)*30}l93 53v80l100 57" transform="translate(${i*9},${-i*4})"/>`).join('');
 return `<div class="entry"><div class="intro"><div class="brand"><img src="/logo.svg" alt="">UniGPU-Hub</div>
 <div class="pitch"><small>AI INFRASTRUCTURE</small><h1>统一算力与模型服务平台</h1><p>异构算力管理　 ·　模型推理　 ·　AI网关</p></div>
 <div class="siliconStage"><svg viewBox="0 0 700 390" fill="none" stroke="#46e7cf" stroke-opacity=".24">${plane}<g transform="rotate(180 350 195)">${plane}</g></svg>${silicon()}</div><span>UniGPU-Hub　 /　 v${esc(info.version)}</span></div>
 <div class="sign"><form id="login"><div class="brand"><img src="/logo.svg" alt="">UniGPU-Hub</div>
 <h1>登录控制台</h1><p>${info.demo?'演示环境，请使用下方测试账号。':'使用组织分配的账号访问工作空间。'}</p>
 ${auth}${quick}<p class="error" role="alert"></p><button class="btn primary" type="submit">登录 ${icon('arrow')}</button>
 ${links||info.sso?'<div class="identityLinks">'+links+(info.sso?btn('企业单点登录','sso','shield'):'')+'</div>':''}
 </form></div></div>`;
}
const providers={LDAP:['目录服务','uid'],OIDC:['企业身份中心','preferred_username'],CAS:['统一认证','user'],OAuth2:['授权登录','login'],SAML2:['企业联合身份','NameID']};
function providerPanel(){
 if(S.me.role!=='security')return '';
 return panel('单点登录',`<p class="explain">${S.demo?'演示环境仅保存配置。':'通过受信身份代理接入。'}协议认证由企业代理完成，平台按绑定的认证源和账号匹配用户。</p>`+
 table(['协议','登录入口','代理路径','账号属性','状态','操作'],Object.keys(providers).map(k=>{
  const v=S.providers.find(p=>p.protocol===k);
  return [k,esc(v?.name||providers[k][0]),esc(v?.path||'—'),esc(v?.claim||'—'),v?.enabled?tag(S.demo?'模拟启用':'已启用','blue'):tag('未启用'),link('配置','providerForm',k)];
 })));
}
function providerForm(protocol){
 const v=S.providers.find(p=>p.protocol===protocol)||{};
 pop(protocol+' · 身份代理接入',input('登录按钮名称','name',v.name||providers[protocol][0])+input('认证入口路径','path',v.path||'/identity/'+protocol.toLowerCase())+
 pair(input('代理账号属性','claim',v.claim||providers[protocol][1]),pick('启用状态','enabled',[['0','关闭'],['1','启用']],v.enabled?'1':'0'))+
 note('企业身份代理认证成功后，需将认证结果转发至 /api/federated/'+protocol+'。请在“组织与用户”中绑定相同的认证源。凭据和证书保留在代理端。'),
 b=>change('provider',{...b,protocol,enabled:b.enabled==='1'}),'保存配置');
}
function thinkControls(){
 return `<div class="assistOpts">${icon('smart',16)}思考模式<select id="thinking" aria-label="思考模式">${options([['auto','模型默认'],['on','开启'],['off','关闭']],studio.thinking)}</select>
 <label>${icon('globe',16)}联网查询<input type="checkbox" id="webLookup" ${studio.web?'checked':''} ${!S.search?'disabled':''}></label>
 ${S.demo?'':'<small>'+(S.search?'联网后将发送当前问题至搜索服务':'未配置搜索服务')+' · 思考模式需模型支持</small>'}</div>`;
}
function sourceList(r){
 if(r.sample)return (r.simWeb||r.simThink!=null)?`<small>演示设置　${r.simThink==null?'模型默认':r.simThink?'思考开启':'思考关闭'}　${r.simWeb?'联网模拟，未执行检索':''}</small>`:'';
 return r.sources?.length?'<div class="sourceSet">'+r.sources.map((x,i)=>`<a target="_blank" rel="noopener noreferrer" href="${esc(x.url)}">[${i+1}] ${esc(x.title)}</a>`).join('')+'</div>':'';
}
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='thinking')studio.thinking=t.value;
 if(t.id==='webLookup')studio.web=t.checked;
 if(t.id==='report'){selectedBench=t.value;renderContent()}
});
function deploymentDetails(j){
 if(j.kind!=='model')return [];
 return [['共享内存',(j.shm||2)+'GiB'],...(j.repositoryId?[['模型版本',esc(j.modelRevision)+' · '+(j.modelSource==='local'?'本地上传':'ModelScope')]]:[]),['推理引擎',esc(j.engineName||'系统预设')],...(j.imageId?[['镜像ID','<span class="engineHash">'+esc(j.imageId)+'</span>']]:[]),...(j.plan?parallelDetails(j):[]),['部署架构',j.plan?(j.ranks.length>1?'跨机分布式':'单机模板'):j.pd?'PD分离 · SGLang / Mooncake':'标准部署'],...(j.pd?[['Prefill设备',j.slots.slice(0,j.pd.prefill).join(', ')],['Decode设备',j.slots.slice(j.pd.prefill).join(', ')]]:[]),
 ...Object.entries(j.params||{}).map(([k,v])=>['--'+esc(k),esc(v)])];
}
const engineKeys={normal:['max-model-len','max-num-seqs','gpu-memory-utilization','dtype','seed','max-num-batched-tokens','reasoning-parser','kv-cache-dtype','attention-config.indexer_kv_dtype','enable-prefix-caching','disable-flashinfer-autotune','enforce-eager','speculative-config'],pd:['context-length','max-running-requests','mem-fraction-static','dtype']};
function addParam(){
 const sg=$('[name=arch]').value==='pd'||row(S.engines,$('[name=engineId]').value).family==='sglang',keys=engineKeys[sg?'pd':'normal'];
 const area=$('#paramRows');
 if(area.children.length>=keys.length)return toast('已达到当前引擎可选参数数量');
 const used=[...area.querySelectorAll('select')].map(x=>x.value);
 area.insertAdjacentHTML('beforeend',`<div class="paramRow"><select aria-label="参数名">${options(keys.map(k=>[k,k]),keys.find(k=>!used.includes(k)))}</select><input placeholder="Value" aria-label="参数值" required maxlength="256">${ib('close','removeParam','移除参数')}</div>`);
 const tr=area.lastElementChild,select=tr.querySelector('select'),input=tr.querySelector('input');
 const help=()=>{input.placeholder=({'reasoning-parser':'qwen4','attention-config.indexer_kv_dtype':'fp8','kv-cache-dtype':'nvfp4','enable-prefix-caching':'true / false','disable-flashinfer-autotune':'true','enforce-eager':'true','speculative-config':'{"method":"mtp","num_speculative_tokens":2}'})[select.value]||'Value';input.title=input.placeholder};
 select.onchange=help;help();
 area.lastElementChild.querySelector('button').onclick=e=>{e.stopPropagation();e.currentTarget.parentNode.remove()};
}
function suggestedServiceName(model,jobs){
 const stem=(model||'').split('/').pop().toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,48).replace(/^-+|-+$/g,'');
 if(!stem)return '';
 const taken=new Set(jobs.map(j=>j.name.toLowerCase()));
 let next=stem;
 for(let i=2;taken.has(next);i++)next=stem+'-'+i;
 return next;
}
function modelForm(preferred='',asset=''){
 const chosenRepo=row(S.repositories,asset);
 const initial=row(S.engines,preferred),target=row(S.nodes,initial.node).cluster;
 const clusters=scoped(S.clusters).filter(c=>c.type==='MaaS'&&(!asset||c.tenant===chosenRepo.tenant));
 if(!clusters.length)return pop('部署模型',note('请先创建MaaS集群。')+btn('前往集群','go','cluster','primary','clusters'));
 const f=pop('部署模型服务',
 '<div class="deployHeading"><strong>服务配置</strong><div>'+link('选择推理模板','chooseRecipe')+link('粘贴配置','templateImport')+'</div></div>'+
 pair(input('服务名称','name','','text','maxlength="60" placeholder="例如 qwen3-chat"'),pick('模型类型','task',Object.entries(kinds).map(([k,v])=>[k,v.name])))+
 pair(pick('MaaS集群','cluster',clusters.map(c=>[c.id,c.name+' · '+row(S.tenants,c.tenant).name])),pick('部署架构','arch',[['normal','标准部署'],['distributed','跨机分布式 · RoCE / TCP'],['pd','PD分离 · SGLang']]))+
 '<div class="engineSelector"><label>模型来源与版本<select name="repositoryId"></select></label>'+link('管理模型仓库','repoManage')+'</div>'+
 '<div id="manualModel">'+input('远程模型ID（由推理引擎下载）','model',kinds.chat.model)+'</div>'+
 '<div class="engineSelector"><label>推理引擎与版本<select name="engineId" required></select></label>'+link('管理引擎','engineManage')+'</div><small id="runtime"></small><div class="deployHeading"><strong>算力分配</strong><button type="button" class="btn link" id="l20Preset" hidden>套用L20四卡配置</button></div><div class="modeSelect"><label><input type="radio" name="mode" value="full" checked>整卡独占</label><label><input type="radio" name="mode" value="vgpu">vGPU切分</label></div>'+
 '<div id="place" class="pair"></div><div id="fine"></div><div id="capacity"></div>'+
 '<div id="sizeAdvice" aria-live="polite"></div>'+
 placementFields(true)+'<details class="deployOptions"><summary>主机资源<small id="hostSummary"></small></summary><div class="hostOptions">'+
 integer('CPU（核）','cpu',8,1)+integer('内存（GiB）','ram',32,1)+integer('共享内存（GiB）','shm',16,1,512)+'</div></details>'+
 '<details class="deployOptions" id="tuning"><summary>引擎启动参数<small id="paramSummary">默认参数</small></summary><div class="limitTitle">'+btn('添加K-V参数','addParam','plus','link')+'</div><div id="paramRows"></div><small id="kvHelp"></small></details>'+
 '<details class="deployOptions"><summary>计费单价<small id="rateSummary"></small></summary><div id="rates"></div></details>',
 b=>{
  priceCents(b);
  const params=[...f.querySelectorAll('.paramRow')].map(el=>({key:el.querySelector('select').value,value:el.querySelector('input').value}));
  return change('deploy',{...b,kind:'model',pd:b.arch==='pd',params,accelerator:b.accelerator==='auto'?'':b.accelerator}).then(()=>{if(['engines','repository'].includes(page))go('model')});
 },'确认部署');
 modal.classList.add('deployment','newDeploy');
 const field=k=>f.elements.namedItem(k);
 if(target)field('cluster').value=target;
 if(asset)field('task').value=chosenRepo.task;
 bindSizing(f);
 let sourceKey='',manuallyChosen=false,lastName='';
 const saved={};
 const keep=keys=>{
  for(const k of keys)if(field(k))saved[k]=field(k).value;
 };
 const restore=keys=>{
  for(const k of keys)if(saved[k]!=null&&field(k))field(k).value=saved[k];
 };
 function suggest(){
  const name=field('name');
  if(!name||name.value&&name.value!==lastName)return;
  const model=source.value?row(S.repositories,source.value).model:field('model').value;
  lastName=suggestedServiceName(model,S.jobs);
  name.value=lastName;
 }
 const summary=()=>{
  const val=k=>field(k)?.value||'0';
  $('#scheduleSummary').textContent=field('placement').selectedOptions[0].text.split(' · ')[0]+' · '+val('replicas')+' 个服务'+(field('distinct').value==='yes'?' · 不同节点':'');
  $('#hostSummary').textContent=val('cpu')+' 核 · '+val('ram')+' GiB · 共享 '+val('shm')+' GiB';
  const n=f.querySelectorAll('.paramRow').length;
  $('#paramSummary').textContent=n?n+' 个自定义参数':'默认参数';
  $('#rateSummary').textContent=field('rate')?'¥'+val('rate')+' / 次':'输入 ¥'+val('input')+(field('output')?' · 输出 ¥'+val('output'):'')+' / 百万词元';
 };
 f.addEventListener('input',summary);
 f.addEventListener('invalid',e=>{const section=e.target.closest('details');if(section)section.open=true},true);
 // The parameter editor adds/removes rows without firing form input events.
 if(typeof MutationObserver!=='undefined')new MutationObserver(summary).observe($('#paramRows'),{childList:true});
 field('model').oninput=suggest;
 const source=field('repositoryId');
 let previousType='';
 const draw=()=>{
  const task=field('task').value;
  field('arch').disabled=task!=='chat';
  if(task!=='chat')field('arch').value='normal';
  const pd=field('arch').value==='pd',omni=['image','video'].includes(task);
  const cluster=field('cluster').value;
  const tenant=row(clusters,cluster).tenant;
  if(sourceKey!==tenant+'|'+task){
   const ready=S.repositories.filter(r=>r.tenant===tenant&&r.task===task&&r.status==='ready');
   const selected=ready.some(r=>r.id===asset)?asset:manuallyChosen?'':ready[0]?.id||'';
   source.innerHTML=options([...ready.map(r=>[r.id,r.model+'  ·  '+r.revision+'  ·  '+repoSize(r.bytes)]),['','手动填写远程模型ID']],selected);
   sourceKey=tenant+'|'+task;
  }
  const fromStore=!!source.value;
  suggest();
  const repo=row(S.repositories,source.value);
  $('#l20Preset').hidden=task!=='chat'||!(repo.profile?.qwen4||/^Qwen\/Qwen4-35B-A3B(?:-FP8)?$/i.test(repo.model||''));
  keep(['gpu','profile','prefill','decode','core','memory']);
  $('#manualModel').hidden=fromStore;
  field('model').disabled=fromStore;
  const pool=S.nodes.filter(n=>n.cluster===cluster&&n.kind!=='Kubernetes'&&(!fromStore||n.sim||n.repositorySupport));
  const eligible=S.engines.filter(e=>availableEngine(e)&&pool.some(n=>n.id===e.node&&canRunEngine(n,e.family))&&S.engineCatalog[e.family].tasks.includes(task)&&(!pd||e.supportsPd));
  const fallback=omni?'vLLM-Omni':pd?'SGLang · PD分离':'vLLM';
  const canDefault=!pool.length||pool.some(n=>!isAscendNode(n));
  const choices=eligible.map(e=>[e.id,engineChoice(e)+' · '+row(S.nodes,e.node).name]);
  if(canDefault&&(S.demo||!pd||S.pdImage||!choices.length))choices.unshift(['default',fallback+' · 系统预设']);
  const selector=field('engineId');
  const chosen=preferred||selector.value;
  preferred='';
  selector.innerHTML=options(choices.length?choices:[['','当前任务暂无兼容引擎']],chosen);
  const engine=eligible.find(e=>e.id===selector.value);
  const fixed=pd||!!engine;
  field('replicas').disabled=field('distinct').disabled=fixed;
  if(fixed){field('replicas').value='1';field('distinct').value='no'}
  const sg=pd||engine?.family==='sglang',asc=engine?.family==='ascend';
  if(previousType!==selector.value)$('#paramRows').innerHTML='';
  previousType=selector.value;
  const vRadio=f.querySelector('[value=vgpu]');
  vRadio.disabled=pd||asc;
  if(pd||asc)field('mode').value='full';
  const v=field('mode').value==='vgpu';
  const image=engine?.image||(pd?S.pdImage:omni?S.omniImage:S.modelImage);
  $('#runtime').textContent=!selector.value?'请先在工作节点上准备匹配的推理引擎。':'镜像　'+(image||(S.demo?fallback+'（模拟）':'请配置'+(pd?'UNIGPU_PD_IMAGE':'UNIGPU_OMNI_IMAGE')))+(asc?' · 仅支持昇腾整卡':'');
  $('#tuning').hidden=omni;
  $('#kvHelp').textContent=sg?'示例　context-length = 8192，mem-fraction-static = 0.85'+(pd?'，参数同时应用于P和D。':''):'示例　max-model-len = 8192，gpu-memory-utilization = 0.85';
  const nodes=pool.filter(n=>n.online&&!n.drain&&(engine?n.id===engine.node:!isAscendNode(n)&&(n.sim||n.runtime&&n.nvidia&&(!pd||n.pd))));
  const models=[...new Set(nodes.map(n=>n.model))],prev=field('accelerator')?.value;
  $('#place').innerHTML=pick('加速卡型号','accelerator',[['auto','自动选择'],...models.map(k=>[k,k])],prev)+'<div id="spec"></div>';
  const spec=()=>{
   const pool=nodes.filter(n=>field('accelerator').value==='auto'||n.model===field('accelerator').value);
   const cards=pool.flatMap(n=>Array.from({length:n.count},(_,i)=>({n,i,c:n.cards?.[i],peers:reservedAt(n,i)})));
   const full=cards.filter(x=>!x.c?.mig&&!x.peers.length);
   const free=Math.max(0,...pool.map(n=>full.filter(x=>x.n===n).length));
   const parts=cards.flatMap(({c,peers})=>c?.mig&&!peers.some(x=>x.mode!=='vgpu')?c.partitions.filter(p=>!peers.some(x=>x.partition?.uuid===p.uuid)):[]);
   const profiles=S.demo?[['2','1/2卡 · 50%'],['4','1/4卡 · 25%'],['8','1/8卡 · 12.5%']]:[...new Set(parts.map(p=>p.profile))].map(k=>[k,k+' · '+parts.filter(p=>p.profile===k).length+'个可用']);
   if(admin()&&!S.demo)for(const plan of new Set(cards.filter(x=>x.c?.plan&&!x.peers.length).map(x=>x.c.plan)))profiles.push(['create:'+plan,'新建分区 · '+plan]);
   profiles.unshift(['custom','自定义算力与显存']);
   keep(['gpu','profile']);
   $('#spec').innerHTML=v?pick('切分规格','profile',profiles):pd?'<div class="pdChip">Prefill → KV传输 → Decode</div>':integer('整卡数量（张）','gpu',1,1,128);
   restore(['gpu']);
   if(v&&profiles.some(([value])=>value===saved.profile))field('profile').value=saved.profile;
   const preview=()=>{
    let ok=true,msg='';
    if(pd){
     const p=+field('prefill').value,d=+field('decode').value;
     ok=p+d<=free;msg='同一节点需要'+(p+d)+'张独占卡，最多可分配'+free+'张。P、D独立进程，共用一个推理入口。';
    }else if(!v){ok=free>=+field('gpu').value;msg='整卡空闲 '+full.length+'张，单台节点最多可分配'+free+'张。'}
    else{
     const k=field('profile').value;
     if(k==='custom'){
      const a=+field('core').value,b=+field('memory').value;
      const fit=cards.filter(({n,c,peers})=>(n.sim||n.hami)&&!c?.mig&&peers.every(j=>j.slice)&&sum(peers,j=>j.slice.core)+a<=100&&sum(peers,j=>j.slice.memory)+b<=(c?.total||n.vram*1024));
      ok=fit.length>0;msg=ok?`${fit.length}张卡满足条件 · 算力 ${a}% · 显存 ${b}MiB。最低1MiB，须满足模型实际显存需求。`:'无匹配卡，请检查剩余算力、显存及HAMi-core配置。';
     }else if(S.demo){
      const fit=cards.filter(x=>x.n.vram&&x.peers.length<+k&&x.peers.every(j=>j.mode==='vgpu'&&j.profile===k));
      ok=fit.length>0;msg=ok?'分区显存 '+[...new Set(fit.map(x=>x.n.vram/+k))].join('/')+'GB，可分配'+sum(fit,x=>+k-x.peers.length)+'个分区。':'暂无可用分区';
     }else msg=k.startsWith('create:')?'将在MIG空卡上按预设创建分区，本次占用一个。':'占用一个已有MIG硬件分区。';
    }
    $('#capacity').innerHTML=`<div class="capacity ${ok?'':'unavailable'}">${S.demo?'模拟分配 · ':''}${esc(msg)}</div>`;
    f.querySelector('[type="submit"]').disabled=!ok||!selector.value||(!S.demo&&!image);
   };
   const fine=()=>{
    keep(['prefill','decode','core','memory']);
    $('#fine').innerHTML=pd?pair(integer('Prefill整卡数','prefill',1,1,64),integer('Decode整卡数','decode',1,1,64)):v&&field('profile').value==='custom'?pair(integer('算力上限（%）','core',25,1,100),integer('显存（MiB）','memory',20480,1,1048576)):'';
    restore(['prefill','decode','core','memory']);
    for(const x of f.querySelectorAll('#fine input,[name=gpu]'))x.oninput=preview;
    preview();
   };
   if(v)field('profile').onchange=fine;fine();
  };
  field('accelerator').onchange=spec;spec();summary();sizeAdvice(f);
 };
 const reset=()=>{const k=field('task').value;field('model').value=kinds[k].model;$('#rates').innerHTML=pricing(k);$('#paramRows').innerHTML='';draw()};
 source.onchange=()=>{manuallyChosen=!source.value;asset=source.value;draw()};
 field('task').onchange=reset;field('cluster').onchange=draw;field('engineId').onchange=draw;
 field('arch').onchange=()=>{
  if(field('arch').value==='distributed')return distributedForm(f,source.value);
  $('#paramRows').innerHTML='';draw()
 };
 f.querySelectorAll('[name=mode]').forEach(r=>r.onchange=draw);reset();
}
let mapType='fleet',selectedBench='';
function topologyPage(){
 const view=`<div class="seg mapSwitch">${btn('集群视图','mapType','home',mapType==='fleet'?'chosen':'','fleet')}${btn('层级拓扑','mapType','topology',mapType==='tree'?'chosen':'','tree')}</div>`;
 if(mapType==='tree')return view+treePage();
 return fleet3D.page(view);
}
function benchForm(){
 const jobs=scoped(S.jobs).filter(j=>j.kind==='model'&&(!j.task||j.task==='chat')&&active(j));
 if(!jobs.length)return pop('新建压测',note('请先部署并启动对话模型。'));
 pop('新建压测',pick('对话模型','job',jobs.map(j=>[j.id,j.name+' · '+row(S.tenants,j.tenant).name]))+
 pair(input('并发档位（逗号分隔）','levels','1,4,8,16'),integer('每档请求数','count',16,1,128))+
 pair(integer('最大输出词元','limit',128,1,1024),integer('首词P99目标（ms）','slo',1000,1,60000))+
 '<label>测试提示词<textarea name="prompt" maxlength="4096" required>请介绍GPU推理的主要优化方法。</textarea></label>'+
 note(S.demo?'模拟评估仅演示报告结构，不代表实测性能。':'直接压测上游，会消耗算力并产生账单。最多6档、每档128次，请在受控测试环境执行。')+
 (!S.demo?'<label class="check"><input type="checkbox" required>已确认测试窗口和费用</label>':''),
 async b=>{selectedBench=(await api('benchmark',b)).id;modal.close();await reload()},'开始评估');
}
const benchList=()=>scoped(S.benchmarks||[]);
const currentBench=()=>benchList().find(b=>b.id===selectedBench)||benchList()[0];
const benchColumns=['并发','成功 / 请求','成功率','输出词元/s','请求/s','首词样本','首词P50','首词P95','首词P99','总耗时P99'];
const benchValues=r=>[r.c,r.ok+' / '+r.n,(100*r.ok/r.n).toFixed(1)+'%',r.tps.toFixed(2),r.rps.toFixed(2),r.ttftSamples??r.ok,...[r.p50,r.p95,r.p99,r.latency].map(v=>v==null?'—':v+'ms')];
function benchPage(){
 const b=currentBench();
 if(!b)return panel('性能评估',`<div class="benchEmpty">${icon('bench',46)}<h2>比较不同并发下的吞吐和首词延迟</h2><p>选择已部署的对话服务，设置并发档位与延迟目标。完成后可查看分位数并导出报告。</p>${btn('新建压测','benchForm','plus','primary')}</div>`);
 const rows=b.rows,ok=rows.filter(x=>x.ok===b.count&&(x.ttftSamples??x.ok)===x.ok&&x.p99!=null&&x.p99<=b.slo),best=ok.at(-1);
 const chart=(k,title,unit,accent)=>{
  const peak=Math.max(1,...rows.map(r=>r[k]||0),k==='p99'?b.slo:0);
  return panel(title,`<div class="benchChart">${k==='p99'?`<i style="bottom:${100*b.slo/peak}%"></i>`:''}${rows.map(r=>`<div><div style="height:${100*(r[k]||0)/peak}%;background:${accent}"><b>${statNum(r[k])}</b></div><small>${r.c}并发</small></div>`).join('')}</div>`,`<small>${unit}</small>`);
 };
 return panel('',`<div class="filters"><select id="report" aria-label="历史压测">${options(benchList().map(v=>[v.id,v.model+' · '+stamp(v.time)]),b.id)}</select>${tag(({running:'运行中',done:'已完成',failed:'执行失败',interrupted:'已中断',stopped:'已停止'})[b.state],'blue')}${b.demo?tag('模拟报告 · 非实测','orange'):''}${b.state==='running'?btn('停止压测','benchStop','','red',b.id):rows.length?btn('导出CSV','benchExport','download'):''}</div>`)+
 `<div class="sumrow panel"><div>峰值输出词元/s<b>${fmt(Math.max(0,...rows.map(r=>r.tps)))}</b></div><div>首词P99目标<b>${b.slo}ms</b></div><div>达标最高并发<b>${best?.c??'—'}</b></div><div>完成档位<b>${rows.length} / ${b.levels.length}</b></div></div>`+
 (rows.length?`<div class="testGraphs">${chart('tps','输出吞吐','词元/s','#12ac96')}${chart('p99','首词延迟P99','ms · 虚线为目标','#647ae2')}</div>`+panel('并发测试结果',table(benchColumns,rows.map(benchValues))+`<p class="explain">每档${b.count}次请求，最多输出${b.limit}词元。达标需全部成功、首词采样完整且P99不超过目标。${b.demo?'模拟数据仅用于演示。':'仅统计有有效用量的成功响应。'}</p>`):blank('等待第一档结果'))+(b.state==='failed'?note('压测失败，请检查上游的流式响应、usage和模型状态。'):'');
}
function benchExport(){
 const b=currentBench(),a=document.createElement('a');
 const csv=[['模型',b.model],['数据来源',b.demo?'模拟数据':'实际请求'],['时间',stamp(b.time)],['目标ms',b.slo],['每档请求数',b.count],['最大输出词元',b.limit],['状态',b.state],benchColumns,...b.rows.map(benchValues)].map(r=>r.join(',')).join('\r\n');
 a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='UniGPU-'+(b.demo?'demo-':'')+b.model+'-'+b.id+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
setInterval(async()=>{
 if(S&&page==='bench'&&!document.hidden&&!modal.open&&benchList().some(b=>b.state==='running')&&!refreshing){
  refreshing=true;try{await reload()}catch(e){toast(e.message,true)}finally{refreshing=false}
 }
},2500);
Object.assign(extraActions,{providerForm,addParam,benchForm,benchExport,
 benchStop:async id=>{await api('bench-stop',{id});await reload()},
 mockSSO:()=>toast('演示入口，实际登录需要受信身份代理。'),
 mapType:k=>{mapType=k;renderContent()}
});

function probeLabel(e){
 if(!e?.probe)return '尚未检测';
 const p=e.probe;
 return p.native&&p.cuda&&p.flashinfer&&!p.error?'原生分词器、CUDA构建和FlashInfer已检测到':'未通过 · '+[!p.native&&'分词器',!p.cuda&&'CUDA',!p.flashinfer&&'FlashInfer',p.error&&'检测异常'].filter(Boolean).join('、');
}
function sizeAdvice(f){
 const r=row(S.repositories,f.elements.repositoryId.value);
 const engine=row(S.engines,f.elements.engineId.value);
 const count=+f.elements.gpu?.value||1;
 const host=+f.elements.ram.value;
 const area=$('#sizeAdvice');
 if(!area)return;
 const qwen=r.profile?.qwen4||/^Qwen\/Qwen4-35B-A3B/i.test(r.model||'');
 const fp8=/-FP8$/i.test(r.model||'');
 const weight=qwen?(fp8?39.7:72.7)*1e9/2**30:r.profile?.weightBytes/2**30;
 const warnings=[];
 if(+f.elements.shm.value>host)warnings.push('共享内存超过容器上限');
 if(qwen&&host<(fp8?64:128))warnings.push('建议主机内存上限至少'+(fp8?64:128)+'GiB');
 if(qwen&&count>1&&+f.elements.shm.value<8)warnings.push('多卡共享内存过小');
 if(qwen&&!S.demo&&(!engine.probe?.native||!engine.probe.cuda||!engine.probe.flashinfer))warnings.push('请选择通过原生Qwen4自检的vLLM引擎');
 const n=row(S.nodes,engine.node);
 if(weight&&n.vram&&weight/count>n.vram)warnings.push('单卡显存不足');
 const hostEstimate=qwen?(fp8?64:128):Math.ceil(weight*0.4+16);
 const text=weight?'权重显存估算 '+(weight/count).toFixed(1)+'GiB/卡 · 建议主机内存 '+hostEstimate+'GiB起。按整卡均分估算，另需KV缓存及运行时空间。':'';
 if(!text&&!warnings.length){area.innerHTML='';return}
 area.innerHTML='<div class="capacity '+(warnings.length?'unavailable':'')+'">'+esc(text)+(warnings.length?(text?'<br>':'')+esc(warnings.join(' · ')):'')+'</div>';
}
function bindSizing(f){
 f.addEventListener('input',()=>sizeAdvice(f));
 f.addEventListener('change',()=>sizeAdvice(f));
 $('#l20Preset').onclick=()=>{
  const el=f.elements;
  const r=row(S.repositories,el.repositoryId.value);
  if(el.task.value!=='chat')return toast('该配置适用于对话模型');
  if(!/^Qwen\/Qwen4-35B-A3B(?:-FP8)?$/i.test(r.model||'')&&!r.profile?.qwen4)return toast('请先在模型仓库同步并选择Qwen4-35B-A3B版本');
  el.arch.value='normal';el.mode.value='full';el.arch.onchange();
  const eligible=S.engines.filter(e=>availableEngine(e)&&e.family==='vllm'&&[...el.engineId.options].some(o=>o.value===e.id)&&
   (S.demo||e.probe?.native&&e.probe.cuda&&e.probe.flashinfer&&!e.probe.error));
  const engine=eligible.find(e=>e.id===el.engineId.value)||eligible.find(e=>/L20/i.test(row(S.nodes,e.node).model))||eligible[0];
  if(!engine)return toast('请先在本集群准备通过原生Qwen4自检的vLLM镜像');
  el.engineId.value=engine.id;el.engineId.onchange();
  el.cpu.value=16;el.ram.value=128;el.shm.value=16;el.gpu.value=4;
  if(!el.namedItem('name').value)el.namedItem('name').value='qwen4-35b-local';
  $('#paramRows').innerHTML='';
  for(const [key,value] of Object.entries({'max-model-len':'8192','max-num-seqs':'4','gpu-memory-utilization':'0.85','reasoning-parser':'qwen4','enable-prefix-caching':'true','kv-cache-dtype':'nvfp4','attention-config.indexer_kv_dtype':'fp8','disable-flashinfer-autotune':'true'})){
   addParam();
   const tr=$('#paramRows').lastElementChild;
   tr.querySelector('select').value=key;tr.querySelector('select').onchange();tr.querySelector('input').value=value;
  }
  $('#tuning').open=true;
  el.gpu.dispatchEvent(new Event('input',{bubbles:true}));
  toast('已填入单机TP=4试跑配置，请核对所选节点及显存');
 };
}
function runtimeView(j,nodes){
 const n=row(nodes,j.node),d=j.diagnostic;
 const cards=(j.slots||[]).map(i=>n.cards?.find(c=>c.index===i)).filter(Boolean);
 return '<h3>部署与运行日志</h3>'+note(esc(n.online?(d?.stage||'等待工作节点上报'):'节点离线，显示上次采样')+' · '+status(j.status)+' · '+(d?.at?stamp(d.at):'约10秒刷新'))+
 (cards.length?'<div class="capacity">'+cards.map(c=>'GPU '+c.index+' · '+(c.used==null?'—':fmt(c.used/1024))+' / '+fmt(c.total/1024)+' GiB').join('　')+'</div>':'')+
 (d?.hint?note(esc(d.hint)):'')+'<pre style="max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;background:#0b1930;color:#cbe3ff;padding:14px;border-radius:9px">'+esc(d?.logs||'等待容器输出…')+'</pre>'+
 '<small>保留最近50行，最多6000字符。分布式服务显示主节点日志。</small>';
}
let runtimeBusy=false;
setInterval(async()=>{
 const panel=$('#runtimePanel');
 if(!panel||!modal.open||!S||S.demo||document.hidden||runtimeBusy)return;
 runtimeBusy=true;
 try{
  const s=await api('state'),j=row(s.jobs,panel.dataset.job);
  if(!j.id||!panel.isConnected)return;
  const pre=panel.querySelector('pre'),atEnd=pre.scrollHeight-pre.scrollTop-pre.clientHeight<12,top=pre.scrollTop;
  panel.innerHTML=runtimeView(j,s.nodes);
  const next=panel.querySelector('pre');next.scrollTop=atEnd?next.scrollHeight:top;
 }catch{if(panel.isConnected)panel.innerHTML=note('日志更新失败，请重新登录或检查网络。')+'<pre></pre>'}
 finally{runtimeBusy=false}
},5000);

function placementFields(batch){
 const policy=pick('调度策略','placement',[['pack','紧凑优先 · 保留空闲节点'],['spread','分散优先 · 减少同机任务'],['balanced','负载均衡 · CPU、内存与卡位']]);
 if(!batch)return policy;
 return '<details class="deployOptions"><summary>调度与批量部署<small id="scheduleSummary">默认紧凑优先 · 单服务</small></summary>'+policy+
   pair(integer('服务数量','replicas',1,1,32),pick('同批服务分布','distinct',[['no','允许同机'],['yes','必须分布在不同节点']]))+
   note('批量部署适用于标准模型和非节点绑定引擎。资源按每个服务分配，名称依次为原名、原名-2等，任一无法分配则整批取消。部署后各自管理。')+'</details>';
}
