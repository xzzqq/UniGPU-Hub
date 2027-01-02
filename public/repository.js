'use strict';
paths.repository='M3 5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18m-12 5h6';
let libraryTab='local',scopeCatalog,scopeTerm='',scopeOrder='downloads',scopePage=1,scopeSerial=0,repoPoll;
function resetRepository(){
 libraryTab='local';scopeCatalog=null;scopeTerm='';scopeOrder='downloads';scopePage=1;scopeSerial++;clearTimeout(repoPoll);
}
const repoSize=n=>{
 const units=['B','KiB','MiB','GiB','TiB'];let i=0;
 while(n>=1024&&i<4){n/=1024;i++}
 return n.toLocaleString('zh-CN',{maximumFractionDigits:i>1?2:1})+' '+units[i];
};
const repoTask=t=>kinds[t]?.name||'其他';
const repoTaskField=t=>pick('模型类型','task',Object.keys(kinds).map(k=>[k,kinds[k].name]),t);
const repoName=r=>esc(r.model)+'<small class="sub">'+tenantName(r.tenant)+'</small>';
const failedCheck=r=>r.status==='failed'&&(r.files?r.files.every(f=>f.digest):r.complete===r.count);
const repoStatus=r=>{
 if(r.status==='ready'&&r.activeFile)return '<span class="status warn">正在复核</span>';
 if(failedCheck(r))return '<span class="status bad"><i></i>校验失败</span>';
 const [label,cls]=({ready:['已就绪','ok'],uploading:['待上传','warn'],syncing:['同步中','warn'],failed:['未完成','bad']})[r.status];
 const running=r.status!=='ready';
 const pct=Math.floor(r.received*100/Math.max(1,r.bytes));
 return `<span class="status ${cls}"><i></i>${r.activeFile&&r.status==='uploading'?'上传中':label}${running?' · '+pct+'%':''}</span>${running?'<progress value="'+pct+'" max="100"></progress>':''}`;
};
const repoJobs=id=>S.jobs.filter(j=>j.repositoryId===id);
function repositoryPage(){
 const all=scoped(S.repositories);
 const cloud=libraryTab==='scope';
 const tabs=`<div class="repoTabs"><div class="repoNav">${btn('本地仓库　'+all.length,'repoTab','repository',cloud?'':'selected','local')}${btn('ModelScope社区','repoTab','external',cloud?'selected':'','scope')}</div>${link('接入说明','repoHelp')}</div>`;
 if(cloud)return tabs+catalogPage();
 const list=all.filter(r=>(!facet||repoTask(r.task)===facet)&&match(r.model,r.revision,repoTask(r.task),row(S.tenants,r.tenant).name));
 const rows=list.map(r=>{
  const count=repoJobs(r.id).length;
  const operation=r.status==='ready'?link('部署','repoDeploy',r.id):r.status==='syncing'?link('停止','repoCancel',r.id):r.source==='local'?(failedCheck(r)||r.activeFile?'':link('继续上传','repoResume',r.id)):link('重试','repoRetry',r.id);
  return [
   link(esc(r.model),'repoDetail',r.id,'strong')+`<small class="sub">${tenantName(r.tenant)}</small>`,
   tag(repoTask(r.task),'blue')+'<small class="sub">'+esc(r.revision)+'</small>',
   (r.source==='local'?'本地上传':'ModelScope')+'<small class="sub">'+stamp(r.updated).slice(0,16)+'</small>',
   repoSize(r.bytes)+'<small class="sub">'+r.complete+' / '+r.count+' 个文件</small>',
   repoStatus(r)+(r.error?'<small class="sub" title="'+esc(r.error)+'">'+esc(r.error)+'</small>':''),
   count?link(count+'个服务','repoDetail',r.id):'—',
   (operation||link('详情','repoDetail',r.id))+workspace.more(r.model+'的更多操作',(operation?link('详情','repoDetail',r.id):'')+(!count&&!r.activeFile&&r.status!=='syncing'?link('移除','repoDelete',r.id,'red'):''))
  ];
 });
 const summary=`<div class="repoSummary panel">${[['已就绪版本',all.filter(r=>r.status==='ready').length],['传输中',all.filter(r=>r.status==='syncing'||r.activeFile).length],['已接收文件大小',repoSize(sum(all,r=>r.received))],['引用服务',sum(all,r=>repoJobs(r.id).length)]].map(([label,n])=>'<section><small>'+label+'</small><b>'+n+'</b></section>').join('')}</div>`;
 return tabs+summary+panel('模型版本',tools('搜索模型ID、版本、租户',Object.keys(kinds).map(repoTask))+
  (all.length?table(['模型ID / 租户','类型 / 版本','来源 / 更新时间','模型大小','状态','已部署','操作'],rows,'没有匹配的模型'):
  `<div class="repoEmpty">${icon('repository',38)}<h3>添加第一个模型</h3><p>从社区同步模型，或选择本地模型目录。完成校验后即可部署。</p><div class="actions">${btn('浏览ModelScope','repoTab','external','primary','scope')}${btn('上传模型','repoUpload','upload')}</div></div>`),
  btn('从ModelScope同步','repoTab','download','link','scope'),'cloudList repoList')+
  '<div class="footnote">'+icon('guide',15)+(S.demo?'演示环境仅模拟文件和部署状态，不读写真实权重。':'每个版本独立保存。已就绪表示文件通过入库检查，模型能否运行还需验证引擎和硬件兼容性。')+'</div>';
}
function afterRepository(){
 clearTimeout(repoPoll);
 if(libraryTab==='scope'&&!scopeCatalog){searchScope(1);return}
 if(libraryTab==='local'&&S.repositories.some(r=>r.activeFile||['syncing','uploading'].includes(r.status))&&!S.demo){
  repoPoll=setTimeout(async()=>{
   if(!S||page!=='repository'||libraryTab!=='local')return;
   if(modal.open||document.hidden||document.activeElement?.id==='filter'){afterRepository();return}
   try{await reload(false);if(page==='repository'&&!modal.open)renderContent()}catch{}
  },3500);
 }
}
function catalogPage(){
 const search=`<div class="repoSearch panel"><div class="filterfield">${icon('search',17)}<input aria-label="搜索ModelScope" id="scopeTerm" maxlength="120" placeholder="输入模型名称或组织，例如 Qwen、DeepSeek" value="${esc(scopeTerm)}"></div>
  <select aria-label="排序" id="scopeOrder">${options([['downloads','下载量优先'],['last_modified','最近更新']],scopeOrder)}</select>${btn('搜索','scopeSearch','','primary')}</div>`;
 const hint=`<div class="repoTop"><span>${S.demo?'演示目录 · 示例模型与体积':'ModelScope · 选择版本后可预览文件和总大小'}</span>${btn('刷新列表','scopeRefresh','refresh','link')}</div>`;
 if(!scopeCatalog||scopeCatalog.loading)return search+hint+blank('正在获取模型列表…');
 if(scopeCatalog.error)return search+hint+'<div class="repoEmpty panel">'+icon('external',34)+'<h3>无法获取社区列表</h3><p>'+esc(scopeCatalog.error)+'</p><div class="actions">'+btn('重试','scopeRefresh','refresh')+btn('按模型ID同步','repoDirect','download','primary')+'</div></div>';
 const cards=scopeCatalog.models.map((m,i)=>{
  const [publisher,name]=m.model.split('/');
  const saved=scoped(S.repositories).filter(r=>r.model===m.model&&r.status==='ready').length;
  return `<article class="repoCard panel"><header><i>${esc(publisher.slice(0,1).toUpperCase())}</i><div><small>${esc(publisher)}</small><h3 title="${esc(name)}">${esc(name)}</h3></div></header>
  <div class="repoTags">${tag(repoTask(m.task),'blue')}${m.license?tag(m.license):''}${saved?tag('已入库 '+saved):''}</div><footer><span>${m.downloads!=null?icon('download',14)+' '+fmt(m.downloads):'ModelScope'}</span>${btn('同步到仓库','scopePick','download','',String(i))}</footer></article>`;
 }).join('');
 const pager=`<div class="repoPager">${btn('上一页','scopePrevious','','','',scopePage<=1?'disabled':'')}<span>第${scopePage}页 · 共${fmt(scopeCatalog.total)}个</span>${btn('下一页','scopeNext','','','',scopePage*8>=scopeCatalog.total?'disabled':'')}</div>`;
 return search+hint+(cards?'<div class="repoGrid">'+cards+'</div>':blank('没有找到模型，可以换个关键词或按完整模型ID同步'))+pager;
}
async function searchScope(pageNumber){
 const seq=++scopeSerial;
 scopeTerm=$('#scopeTerm')?.value.trim()??scopeTerm;
 scopeOrder=$('#scopeOrder')?.value||scopeOrder;
 scopePage=pageNumber;scopeCatalog={loading:true};renderContent();
 let result;
 try{result=await api('models/catalog',{page:pageNumber,search:scopeTerm,sort:scopeOrder})}
 catch(err){result={error:err.message}}
 if(seq!==scopeSerial)return;
 scopeCatalog=result;
 if(S&&page==='repository'&&libraryTab==='scope')renderContent();
}
function repoFiles(r){
 return `<div class="repoFiles"><div><strong>${r.files.length}个文件</strong><b>${repoSize(r.bytes)}</b></div><section>${r.files.map(f=>'<div title="'+esc(f.digest?'SHA-256  '+f.digest:f.path)+'"><span>'+esc(f.path)+'</span><small>'+repoSize(f.size)+'</small></div>').join('')}</section>
 ${r.skipped?.length?'<details><summary>已跳过'+r.skipped.length+'个不支持的文件</summary>'+r.skipped.map(k=>'<small>'+esc(k)+'</small>').join('')+'</details>':''}</div>`;
}
async function backToStore(msg){
 modal.close();libraryTab='local';keyword='';facet='';await reload();
 if(page!=='repository')go('repository');
 toast(msg);
}
function scopeImport(m){
 if(!inTenant().length)return pop('同步模型',note('请先创建租户。'));
 let preview,seq=0;
 const f=pop('从ModelScope同步',
  input('ModelScope模型ID','model',m?.model||'','text','maxlength="160" placeholder="例如 Qwen/Qwen3-8B"')+
  pair(tenantField(),repoTaskField(m?.task||'chat'))+
  '<div class="repoRevision">'+input('分支、标签或提交ID','revision','master','text','maxlength="80"')+btn('查看文件','scopePreview','refresh')+'</div>'+
  '<div id="repoPreview"></div>'+note(S.demo?'演示模式显示样例清单，不连接ModelScope。':'请确认模型许可证和可用空间。仅同步Safetensors权重、配置和分词器等文件，跳过脚本。'),
  async b=>{
   if(!preview||preview.model!==b.model.trim()||preview.revision!==b.revision.trim()){await load();return}
   await api('models/sync',{...b,fingerprint:preview.fingerprint});await backToStore(S.demo?'模拟同步完成':'已开始后台同步');
  },'确认同步');
 modal.classList.add('repoDialog');
 const submit=f.querySelector('[type=submit]'),box=$('#repoPreview');
 const invalidate=()=>{seq++;preview=null;submit.disabled=true;box.innerHTML=''};
 async function load(){
  invalidate();const serial=seq;
  const {model,revision}=Object.fromEntries(new FormData(f));
  if(!model.trim()||!revision.trim())return;
  box.innerHTML=note('正在获取文件清单…');
  try{
   const data=await api('models/preview',{model,revision});
   if(seq!==serial||f!==$('#form'))return;
   preview=data;box.innerHTML=repoFiles(data);submit.disabled=false;
  }catch(err){if(seq===serial)box.innerHTML=note(esc(err.message))}
 }
 f.elements.namedItem('model').oninput=f.elements.namedItem('revision').oninput=invalidate;
 f.querySelector('[data-do=scopePreview]').onclick=e=>{e.stopPropagation();load()};
 invalidate();if(m)load();
}
function postAsset(key,index,file,update){
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest(),abort=()=>xhr.abort();
  xhr.open('POST','/api/model-file?'+new URLSearchParams({id:key,index}));
  xhr.setRequestHeader('Content-Type','application/octet-stream');
  modal.addEventListener('close',abort,{once:true});
  xhr.onloadend=()=>modal.removeEventListener('close',abort);
  xhr.upload.onprogress=e=>update(e.loaded);
  xhr.onload=()=>{
   let data;try{data=JSON.parse(xhr.responseText)}catch{}
   if(xhr.status===200&&data?.id===key)return resolve();
   reject(Error(data?.error||'上传失败，请检查代理限制和网络'));
  };
  xhr.onabort=()=>reject(Error('已中断，可继续上传'));
  xhr.onerror=()=>reject(Error('网络中断，请重新选择目录继续上传'));
  xhr.send(file);
 });
}
function localImport(r){
 if(!inTenant().length)return pop('上传模型',note('请先创建租户。'));
 let files=[],key=r?.id,selection=0;
 const f=pop(r?'继续上传模型':'上传本地模型',
   (r?detail([['模型ID',esc(r.model)],['版本',esc(r.revision)]]):
    pair(tenantField(),repoTaskField('chat'))+pair(input('模型ID','model','','text','maxlength="160" placeholder="组织名/模型名"'),input('版本','revision','v1','text','maxlength="80"')))+
   `<div class="repoDrop">${icon('upload',26)}<b>选择模型根目录或多个文件</b><small>根目录需包含config.json或model_index.json，以及.safetensors权重。</small>
    <div class="actions"><label class="btn" tabindex="0">选择文件夹<input type="file" webkitdirectory multiple hidden></label><label class="btn" tabindex="0">选择文件<input type="file" multiple hidden></label></div></div>`+
   '<div id="localPreview"></div><progress id="repoProgress" hidden max="100"></progress><small id="repoProgressText"></small>'+
   note(S.demo?'演示模式只读取所选文件名与大小，不上传文件内容。':'请保留完整的分片和分词器文件。上传过程中请保持窗口打开。中断后可重新选择同一目录，跳过已传完的文件。'),
   async b=>{
    if(!files.length)throw Error('请先选择模型文件');
    const payload=files.map(({path,file})=>({path,size:file.size}));
    const status=$('#repoProgressText'),bar=$('#repoProgress');
    const fields=[...f.querySelectorAll('input,select')];
    fields.forEach(i=>i.disabled=true);
    try{
     if(!key)key=(await api('models/begin',{...b,files:payload})).id;
     if(!S.demo){
      const manifest=await api('models/detail',{id:key});
      const byPath=new Map(files.map(x=>[x.path,x.file]));
      if(manifest.files.some(x=>!x.digest&&byPath.get(x.path)?.size!==x.size))throw Error('文件名或大小与原清单不同，请重新选择原文件目录');
      let bytes=sum(manifest.files,x=>x.digest?x.size:0);
      bar.hidden=false;
      for(const [index,x] of manifest.files.entries()){
       if(x.digest)continue;
       if(!modal.open||f!==$('#form'))return;
       const update=sent=>{
        bar.value=(bytes+sent)*100/manifest.bytes;
        status.textContent=Math.floor(bar.value)+'% · '+repoSize(bytes+sent)+' / '+repoSize(manifest.bytes)+' · '+x.path;
       };
       update(0);await postAsset(key,index,byPath.get(x.path),update);bytes+=x.size;
      }
      const checked=await api('models/detail',{id:key});
      if(checked.status!=='ready')throw Error(checked.error||'文件还未全部传输完成');
     }
     if(f===$('#form')&&modal.open)await backToStore(S.demo?'模拟上传完成':'模型已入库');
     }catch(err){
     if(key){
      await reload();
      const row=S.repositories.find(x=>x.id===key);
      if(row&&failedCheck(row)&&modal.open&&f===$('#form')){modal.close();await repoDetail(key);return}
     }
     throw err;
    }
    finally{fields.forEach(i=>i.disabled=!!key&&i.type!=='file')}
   },'开始上传');
 modal.classList.add('repoDialog');
 const confirm=f.querySelector('[type=submit]');
 confirm.disabled=true;
 f.querySelectorAll('input[type=file]').forEach(el=>el.onchange=async()=>{
  const serial=++selection;
  confirm.disabled=true;
  f.querySelector('.error').textContent='';
  const preview=$('#localPreview');
  preview.innerHTML=note('正在检查文件清单…');
  files=Array.from(el.files).map(file=>({file,path:file.webkitRelativePath?file.webkitRelativePath.split('/').slice(1).join('/'):file.name}));
  const folder=el.files[0]?.webkitRelativePath?.split('/')[0];
  if(!r&&folder&&!f.elements.namedItem('model').value)f.elements.namedItem('model').value='local/'+folder.replace(/[^\w.-]/g,'-');
  try{
   if(files.length>5000)throw Error('请选择最多5000个文件的模型目录');
   const manifest=await api('models/inspect',{files:files.map(({path,file})=>({path,size:file.size}))});
   if(serial!==selection||f!==$('#form'))return;
   preview.innerHTML=repoFiles(manifest);
   confirm.disabled=false;
  }catch(err){if(serial===selection)preview.innerHTML=note(esc(err.message))}
 });
}
async function repoDetail(id){
 const r=await api('models/detail',{id});
 const jobs=repoJobs(id);
 pop('模型版本详情',detail([['模型ID',esc(r.model)],['版本',esc(r.revision)],['租户',tenantName(r.tenant)],['模型类型',repoTask(r.task)],['来源',r.source==='local'?'本地上传':'ModelScope'],['引用服务',jobs.map(j=>link(esc(j.name),'jobInfo',j.id)).join('')||'无']])+
  (r.profile?note(esc(r.profile.architecture||'通用架构')+' · '+r.profile.shards+'个权重文件 · '+repoSize(r.profile.weightBytes)+(r.verified?' · 已复核 '+stamp(r.verified):' · 入库校验通过')):'')+
  (r.error?note(esc(r.error)):'')+(failedCheck(r)&&r.source==='local'?note('所有文件都已接收，模型未通过完整性检查。请核对配置和分片，修正本地目录后移除此版本并重新上传。'):'')+repoFiles(r)+'<div class="actions">'+(r.status==='ready'&&!S.demo?btn('复核完整性','repoVerify','refresh','',id):'')+(r.status==='ready'?btn('部署模型','repoDeploy','model','primary',id):'')+(!jobs.length&&r.status!=='syncing'?btn('移除版本','repoDelete','','red',id):'')+'</div>');
 modal.classList.add('repoDialog');
}
document.addEventListener('keydown',e=>{
 if(e.target.id==='scopeTerm'&&e.key==='Enter'&&!e.isComposing){e.preventDefault();searchScope(1)}
});
Object.assign(extraActions,{
 repoTab:id=>{libraryTab=id;keyword='';facet='';renderContent()},
 repoUpload:()=>localImport(),repoResume:id=>localImport(row(S.repositories,id)),repoDetail,
 repoManage:()=>{modal.close();libraryTab='local';go('repository')},
 repoDeploy:id=>modelForm('',id),repoDirect:()=>scopeImport(),scopePick:i=>scopeImport(scopeCatalog.models[+i]),
 scopeRefresh:()=>searchScope(scopePage),scopeSearch:()=>searchScope(1),scopeNext:()=>searchScope(scopePage+1),scopePrevious:()=>searchScope(scopePage-1),
 repoVerify:async id=>{await api('models/verify',{id});await backToStore('已开始逐文件复核，请稍后刷新查看结果')},
 repoRetry:async id=>{await api('models/retry',{id});await backToStore('正在继续同步')},
 repoCancel:async id=>{await api('models/cancel',{id});await backToStore('已停止，已完成文件会保留')},
 repoDelete:id=>pop('移除模型版本',note('将删除管理端的 '+esc(row(S.repositories,id).model)+' 版本 '+esc(row(S.repositories,id).revision)+' 及其文件。已缓存的工作节点副本需另行清理。'),async()=>{await api('models/remove',{id});await backToStore('已移除')},'确认移除'),
 repoHelp:()=>pop('模型仓库使用说明',note('本地上传支持文件夹或多文件。选择包含Safetensors权重的完整模型目录。每个租户可为同一模型保存多个版本。')+
 note('打开ModelScope社区搜索模型，也可按组织名/模型名和指定版本同步。管理端需要能访问ModelScope。租户管理员以匿名方式访问公开模型。受限模型需由系统管理员配置UNIGPU_MODELSCOPE_TOKEN并取得授权后同步。')+
 note('入库完成后，点击部署，选择同租户MaaS集群与引擎。远端工作节点会先校验并缓存文件，再挂载到推理容器。'))
});
