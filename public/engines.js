'use strict';
paths.engines='M3 7l9-5 9 5-9 5z M3 12l9 5 9-5M3 17l9 5 9-5';
paths.upload='M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5';
const isAscendNode=n=>n.sim?/昇腾|ascend/i.test(n.model):n.ascend;
const canRunEngine=(n,k)=>n.kind!=='Kubernetes'&&n.count&&(n.sim?(k==='ascend'?isAscendNode(n):/NVIDIA/i.test(n.model)):n.engineSupport&&n.runtime&&(k==='ascend'?n.ascend:n.nvidia));
const shortVersion=e=>e.version.startsWith('sha256:')?e.version.slice(0,19)+'…':e.version;
const engineChoice=e=>(e.name===S.engineCatalog[e.family].name?e.name:e.name+' / '+S.engineCatalog[e.family].name)+' · '+shortVersion(e);
const engineState=e=>{
 const n=row(S.nodes,e.node);
 const [label,cls]=e.status==='approval'?['待核验','warn']:e.status==='failed'?['准备失败','bad']:!n.online?['节点离线','bad']:!canRunEngine(n,e.family)?['环境不可用','bad']:e.status==='pending'?[e.source==='upload'?'等待加载':'等待拉取','warn']:!e.enabled?['已停用','muted']:n.drain?['暂停调度','warn']:['已就绪','ok'];
 return '<span class="status '+cls+'"><i></i>'+label+'</span>';
};
const availableEngine=e=>{
 const n=row(S.nodes,e.node);
 return e.enabled&&e.status==='ready'&&n.online&&!n.drain&&canRunEngine(n,e.family)&&row(S.clusters,n.cluster).type==='MaaS';
};
function enginesPage(){
 const all=scoped(S.engines);
 const tiles=Object.entries(S.engineCatalog).map(([family,x])=>{
  const shapes={vllm:'M6 5v14l10-7M11 5l9 7-9 7',sglang:'M19 5H9a3.5 3.5 0 0 0 0 7h6a3.5 3.5 0 0 1 0 7H5M3 9h2m14 6h2',ascend:'M2 19 12 4l10 15H2m5 0 5-7 5 7'};
  return `<button class="panel cloudTile engineTile" type="button" data-do="engineNew" data-id="${family}">
   <i class="cloudMark ${family}"><svg width="26" height="26" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${shapes[family]}"/></svg></i>
   <span><strong>${x.name}</strong><small>${x.device} · ${family==='sglang'?'对话 / PD分离':family==='ascend'?'对话 / 整卡':'对话 / 向量 / 重排'}</small></span>
   <b>${icon('download',15)} 拉取</b></button>`;
 }).join('');
 const list=all.filter(e=>(!facet||facet===S.engineCatalog[e.family].name)&&match(e.name,e.image,S.engineCatalog[e.family].name,row(S.nodes,e.node).name,row(S.tenants,e.tenant).name));
 const rows=list.map(e=>{
  const n=row(S.nodes,e.node);
  return [
   link(esc(e.name),'engineInfo',e.id,'strong')+'<small class="sub">'+tenantName(e.tenant)+'</small>',
   esc(S.engineCatalog[e.family].name)+' '+tag(shortVersion(e),'blue')+'<small class="sub">'+esc(e.repo)+'</small>',
   (e.source==='upload'?'本地上传':'社区拉取')+(e.supportsPd?'<small class="sub">支持PD分离</small>':''),
   esc(n.name)+'<small class="sub">'+modelName(n.cluster)+' · '+esc(n.model)+'</small>',
   engineState(e)+(e.status==='failed'?'<small class="sub">'+link('查看原因','engineInfo',e.id)+'</small>':''),
   (availableEngine(e)?link('部署模型','engineDeploy',e.id):['approval','failed'].includes(e.status)?link('重试','engineRetry',e.id):'')+
     (e.status==='ready'&&e.enabled?workspace.more(e.name+'的更多操作',link('详情','engineInfo',e.id)+link('停用','engineToggle',e.id,'red')):(e.status==='ready'?link('启用','engineToggle',e.id):'')+link('详情','engineInfo',e.id))
  ];
 });
 return '<div class="engineTiles">'+tiles+'</div>'+
 panel('节点镜像',tools('搜索引擎、镜像或节点',Object.values(S.engineCatalog).map(x=>x.name))+
 table(['名称 / 租户','引擎 / 版本','来源','工作节点','状态','操作'],rows,all.length?'没有符合条件的镜像':'选择上方引擎拉取社区镜像，或上传本地Docker归档。'),
 tag('可部署 '+all.filter(availableEngine).length+' / '+all.length),'cloudList engineList')+
 '<div class="footnote">'+icon('guide',15)+(S.demo?'演示环境仅模拟镜像操作，不传输文件。':'就绪表示节点已取得镜像。模型能否启动还取决于驱动、权重和显存。')+link('接入说明','engineHelp')+'</div>';
}
function uploadEngine(data,file,f){
 return new Promise((resolve,reject)=>{
  const progress=f.querySelector('progress'),label=f.querySelector('#fileStatus');
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/api/engine-upload?'+new URLSearchParams(data));
  xhr.setRequestHeader('Content-Type','application/octet-stream');
  const cancel=()=>xhr.abort();
  modal.addEventListener('close',cancel,{once:true});
  xhr.onloadend=()=>modal.removeEventListener('close',cancel);
  xhr.upload.onprogress=ev=>{
   const pct=Math.floor(ev.loaded/file.size*100);
   progress.hidden=false;progress.value=pct;
   label.textContent=pct===100?'正在确认归档…':'正在上传 '+pct+'%';
  };
  xhr.onload=()=>{
   let result;
   try{result=JSON.parse(xhr.responseText)}catch{}
   if(xhr.status===200&&result?.id)return resolve(result);
   label.textContent='上传未完成';
   reject(Error(result?.error||'上传失败，请检查代理与文件大小限制'));
  };
  xhr.onerror=()=>reject(Error('上传中断，请检查网络连接'));
  xhr.onabort=()=>reject(Error('已取消上传'));
  xhr.send(file);
 });
}
function engineForm(family='vllm',upload=false){
 if(!inTenant().length)return pop('添加推理引擎',note('请先创建租户。')+btn('组织与用户','go','org','primary','org'));
 const initial=family||'vllm';
 const first=S.nodes.find(n=>inTenant().some(t=>t.id===n.tenant)&&canRunEngine(n,initial)&&n.online);
 const f=pop(upload?'上传引擎镜像':'拉取社区镜像',
  pair(tenantField(first?.tenant),pick('推理引擎','family',Object.entries(S.engineCatalog).map(([k,v])=>[k,v.name]),initial))+
  '<div id="engineTarget"></div>'+
  input('引擎名称','name','','text','maxlength="60"')+
  input(upload?'归档中的镜像名和标签':'仓库地址与版本','image','','text','maxlength="180" autocomplete="off" spellcheck="false"')+
  '<small id="refHelp"></small><div id="mirrorList"></div>'+
  (upload?'<label class="engineFile">Docker镜像归档（.tar）<input type="file" required accept=".tar"><progress hidden max="100" value="0"></progress><small id="fileStatus">仅支持docker save导出的单标签归档，工作端须核准文件SHA-256。</small></label>':'')+
  '<label id="pdSupport" class="pdSupport"><input type="checkbox" name="supportsPd">镜像已包含SGLang Router与Mooncake，允许PD分离</label>'+
  (S.demo?note('演示模式仅模拟操作，不读取上传文件内容，也不会连接镜像仓库。'):''),
  async b=>{
   b.supportsPd=b.family==='sglang'&&b.supportsPd==='on';
   b.source=upload?'upload':'community';
   if(!upload||S.demo)return change('engineSave',b);
   const file=f.querySelector('input[type=file]').files[0];
   if(!file||!file.name.toLowerCase().endsWith('.tar'))throw Error('请选择.tar格式的镜像归档');
   if(file.size>S.engineLimit)throw Error('文件超过管理端限制 '+fmt(S.engineLimit/1048576)+'MiB');
   const fields=[...f.querySelectorAll('input,select')].filter(x=>!x.disabled);
   fields.forEach(x=>x.disabled=true);
   try{
    const result=await uploadEngine(b,file,f);
    if(!modal.open||$('#form')!==f)return;
    modal.close();await reload();engineInfo(result.id);
   }finally{fields.forEach(x=>x.disabled=false)}
  },upload?'上传镜像':'开始拉取');
 modal.classList.add('engineForm');
 const el=k=>f.elements.namedItem(k);
 function targets(){
  const k=el('family').value;
  const nodes=S.nodes.filter(n=>n.tenant===el('tenant').value&&canRunEngine(n,k)&&n.online);
  const spare=n=>Array.from({length:n.count},(_,i)=>i).filter(i=>!reservedAt(n,i).length&&!n.cards?.[i]?.mig).length;
  const ranked=nodes.map(n=>({n,free:spare(n),maas:row(S.clusters,n.cluster).type==='MaaS'})).sort((a,b)=>b.maas-a.maas||b.free-a.free);
  $('#engineTarget').innerHTML=nodes.length?pick('目标工作节点','node',ranked.map(({n,free})=>[n.id,n.name+' · '+n.model+' · '+(row(S.clusters,n.cluster).name||'未加入集群')+' · 空闲整卡 '+free])):note('当前租户没有可用的'+S.engineCatalog[k].device+'节点。请先接入已启用Docker的新版工作节点。')+link('查看算力节点','engineNodes');
  f.querySelector('[type=submit]').disabled=!nodes.length;
  const mirrors=()=>{
   const list=row(S.nodes,el('node')?.value).engineRepos||[];
   const area=$('#mirrorList');
   area.innerHTML=upload?'':(list.length?'<label>工作节点批准的镜像仓库<select id="approvedRepo">'+options([['','选择仓库或手动填写'],...list.map(x=>[x,x])])+'</select></label>':note('使用国内ACR或私有镜像库时，在工作节点设置UNIGPU_ENGINE_REPOS，再填写完整地址与标签。'));
   if($('#approvedRepo'))$('#approvedRepo').onchange=ev=>{if(ev.target.value)el('image').value=ev.target.value+':'+S.engineCatalog[k].tag};
  };
  if(el('node'))el('node').onchange=mirrors;
  mirrors();
 }
 function template(){
  const k=el('family').value,x=S.engineCatalog[k];
  el('name').value=x.name;
  el('image').value=x.repo+':'+x.tag;
  $('#refHelp').textContent=upload?'填写导出时的完整标签，需与归档一致。':'可使用指定版本或镜像摘要。vLLM镜像会在断网的临时容器内检查版本、CUDA和分词器。';
  $('#pdSupport').hidden=k!=='sglang';el('supportsPd').checked=false;
  targets();
 }
 el('tenant').onchange=targets;el('family').onchange=template;template();
}
function engineInfo(id){
 const e=row(S.engines,id);
 if(!e.id)return;
 const n=row(S.nodes,e.node),jobs=S.jobs.filter(j=>j.engineId===id);
 const hash=v=>'<span class="engineHash">'+esc(v)+'</span>';
 pop('引擎详情 · '+e.name,detail([
  ['引擎版本',esc(engineChoice(e))],['状态',engineState(e)],['工作节点',esc(n.name)+' · '+modelName(n.cluster)],
  ['镜像引用',hash(e.image)],['Docker镜像ID',hash(e.imageId||(S.demo?'模拟镜像':'尚未获取'))],
  ...(e.digest?[['归档SHA-256',hash(e.digest)],['归档大小',fmt(e.bytes/1048576)+' MiB']]:[]),
  ...(e.family==='vllm'?[['实测版本',esc(e.probe?.version||'未检测')+' · CUDA '+esc(e.probe?.cuda||'—')],['原生Qwen4',probeLabel(e)],['检测信息',esc(e.probe?.error||'实际GPU和模型文件在部署前检测')]]:[]),
  ['适用任务',S.engineCatalog[e.family].tasks.map(t=>kinds[t].name).join('、')+(e.supportsPd?' · 支持PD分离':'')],
  ['引用服务',jobs.length?jobs.map(j=>link(esc(j.name),'jobInfo',j.id)).join(''):'无'],
  ['最近更新',stamp(e.updated)]
 ])+(e.error?note(esc(e.error)):'')+
 (e.digest&&e.status!=='ready'?note('请管理员对照可信源文件核验摘要。在工作端配置UNIGPU_ENGINE_UPLOADS，重启Agent。配置完成后点击重试。'):'')+
 (row(S.clusters,n.cluster).type!=='MaaS'?note('部署模型前，请将工作节点加入MaaS集群。'):'')+
 '<div class="actions cloudBtns">'+(availableEngine(e)?btn('部署模型','engineDeploy','model','primary',id):'')+
 (e.family==='vllm'&&e.status==='ready'&&!jobs.length&&!S.demo?btn('重新准备并检测','engineRetry','refresh','',id):'')+
 (['approval','failed'].includes(e.status)?btn('重试','engineRetry','refresh','',id):'')+(!jobs.length?btn('移除','engineDelete','','red',id):'')+'</div>');
}
Object.assign(extraActions,{
 engineNew:k=>engineForm(k),engineUpload:()=>engineForm('vllm',true),engineInfo,
 engineDeploy:id=>modelForm(id),engineRetry:id=>change('engineRetry',{id}),
 engineManage:()=>{modal.close();go('engines')},engineNodes:()=>{modal.close();go('nodes')},
 engineToggle:id=>pop(row(S.engines,id).enabled?'停用引擎':'启用引擎',note('停用后无法新建或重启引用此版本的服务，已在运行的服务不受影响。'),()=>change('engineSwitch',{id}),'确认'),
 engineDelete:id=>pop('移除推理引擎',note('移除该版本及管理端保存的归档。工作节点上的镜像会保留，已经开始的传输可能继续完成。'),()=>change('engineDelete',{id}),'确认移除'),
 engineHelp:()=>pop('推理引擎接入',note('1. 将已安装Docker、驱动和相应容器运行时的工作节点加入MaaS集群。Kubernetes目前仅采集资源。')+
 note('2. 拉取镜像时填写仓库和版本，生产环境建议使用固定摘要。上传时请选择docker save导出的单标签.tar文件，并在工作节点配置核验过的归档SHA-256。')+
 note('3. 镜像就绪后点击部署模型，或在模型服务中选择对应的集群、引擎和版本。系统会按引擎切换启动参数。')+
 note('昇腾使用vLLM-Ascend与Ascend Docker Runtime。请在工作端设置UNIGPU_ASCEND_COUNT。'))
});
