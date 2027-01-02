'use strict';
const $=s=>document.querySelector(s), app=$('#app'), modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:1});
const cash=(n,d=2)=>(n/1e8).toLocaleString('zh-CN',{minimumFractionDigits:d,maximumFractionDigits:d});
const stamp=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ');
const nowDay=()=>stamp(Date.now()).slice(0,10);
const sum=(rows,f)=>rows.reduce((a,x)=>a+f(x),0);
const row=(rows,id)=>rows.find(x=>x.id===id)||{};
const tenantName=id=>esc(row(S.tenants,id).name||(S.retiredTenants?.[id]?S.retiredTenants[id]+'（已删除）':'平台'));
const modelName=id=>esc(row(S.clusters,id).name||'未分配');
const status=(v)=>{const [name,style]=({running:['运行中','ok'],pending:['部署中','warn'],failed:['部署失败','bad'],stopping:['停止中','warn'],stopped:['已停止','muted'],online:['在线','ok'],offline:['离线','bad'],paused:['暂停调度','warn'],ready:['正常','ok'],partial:['部分离线','warn'],wait:['待接入','muted']})[v]||[v,'muted'];return `<span class="status ${style}"><i></i>${esc(name)}</span>`};
const btn=(label,action,ico='',cls='',id='',extra='')=>`<button type="button" class="btn ${cls}" data-do="${action}" data-id="${esc(id)}" ${extra}>${ico?icon(ico,16):''}${label}</button>`;
const link=(label,action,id='',cls='')=>btn(label,action,'','link '+cls,id);
const ib=(i,a,label,id='')=>btn('',a,i,'iconbtn',id,`aria-label="${esc(label)}" title="${esc(label)}"`);
const tag=(txt,cls='')=>`<span class="tag ${cls}">${esc(txt)}</span>`;
const options=(rows,value)=>rows.map(r=>`<option value="${esc(r[0])}" ${r[0]===value?'selected':''}>${esc(r[1])}</option>`).join('');
const pairs=rows=>rows.map(x=>[x.id,x.name]);
const blank=(msg='暂无记录')=>`<div class="empty">${icon('db',28)}${esc(msg)}</div>`;
const table=(heads,rows,empty)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table>${rows.length?'':blank(empty)}</div>`;
const panel=(title,main,right='',cls='')=>`<section class="panel ${cls}">${title?`<div class="paneltop"><h2>${title}</h2>${right}</div>`:''}${main}</section>`;
const pages={home:'算力概览',nodes:'算力节点',clusters:'集群管理',topology:'算力拓扑',templates:'推理模板',repository:'模型仓库',model:'模型服务',engines:'推理引擎',play:'试验场',bench:'压测评估',lab:'容器实例',app:'应用部署',books:'知识库',agents:'智能体管理',workflow:'工作流编排',skills:'Skills管理',mcpTools:'MCP工具管理',sources:'数据源管理',gallery:'应用广场',myApps:'我的应用',releases:'发布管理',appLogs:'运行日志',appUsage:'用量统计',gateway:'AI网关',external:'外部模型',bill:'用量与账单',keys:'API密钥',org:'组织与用户',audit:'审计日志',settings:'系统设置'};
const groups=[['',['home']],['算力资源',['nodes','clusters','topology']],['模型与推理',['model','repository','templates','engines','play','bench']],['开发资源',['lab','app','books']],['智能体开发',['agents','workflow','skills','mcpTools','sources']],['应用中心',['gallery','myApps','releases','appLogs','appUsage']],['运营管理',['gateway','external','keys','bill']],['系统管理',['org','audit','settings']]];
const glyph={workflow:'cluster',skills:'agentSkills',mcpTools:'agentMcp',sources:'db',gallery:'app',myApps:'agents',releases:'upload',appLogs:'audit',appUsage:'bill',templates:'templates',nodes:'node',clusters:'cluster',books:'book',keys:'key'};
let S,info,scope='',page='home',range=24,billFilter={},pageIndex=1,orgTab='',keyword='',facet='',bookId='',lastUpdate,hideTimer,delay,refreshing=false;
const admin=()=>S.me.role==='admin',manage=()=>['admin','operator'].includes(S.me.role);
const scoped=rows=>rows.filter(x=>!scope||x.tenant===scope);
const inTenant=()=>S.tenants.filter(t=>!scope||t.id===scope);
const onlineNode=id=>row(S.nodes,id).online;
const active=j=>j.available??(j.status==='running'&&(j.external||onlineNode(j.node)));
const allowed=k=>['bench','external','engines','templates','repository'].includes(k)?manage():k==='settings'||(S.me.role==='audit'?k==='audit':S.me.role==='security'?k==='org':k!=='audit'&&(k!=='org'||manage()));
const isMobile=()=>innerWidth<=840;
function toast(msg,bad=false){
 const el=$('#toast');clearTimeout(hideTimer);el.className=bad?'bad show':'show';el.innerHTML=icon(bad?'help':'check',17)+esc(msg);hideTimer=setTimeout(()=>el.className='',3400);
}
async function api(path,body){
 if(path==='state')path='state?compact=1';
 const r=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();
 if(!r.ok){if(r.status===401&&S&&path!=='login'){S=null;modal.close();await showLogin()}throw Error(data.error||'操作失败')}
 return data;
}
async function showLogin(){
 agentStudio.reset();workflowStudio.reset();taskGuide.reset();
 fleet3D.unmount();
 info=await api('info');
 app.innerHTML=loginScreen(info);
 const form=$('#login'),error=form.querySelector('.error'),submit=form.querySelector('[type=submit]');
 const buttons=form.querySelectorAll('[data-sample]');
 const select=selected=>{
  for(const button of buttons)button.setAttribute('aria-pressed',String(button===selected));
  error.textContent='';
 };
 for(const button of buttons)button.onclick=()=>{
  const sample=info.accounts.find(a=>a.account===button.dataset.sample);
  if(!info.demo||!sample)return;
  form.elements.account.value=sample.account;
  form.elements.pw.value=sample.demoPassword;
  select(button);
 };
 form.oninput=()=>select(null);
 form.onsubmit=async e=>{
  e.preventDefault();
  if(submit.disabled)return;
  submit.disabled=true;
  try{
   await api('login',{account:form.elements.account.value.trim(),pw:form.elements.pw.value});
   await init();
  }catch(err){error.textContent=err.message}
  finally{submit.disabled=false}
 };
}
function statePath(k){
 return info?.paging&&workspace.paged(k)?'state?compact=1&shell=1':'state';
}
async function ensureFull(){
 if(!S?.shell)return;
 const previous=S,data=await api('state');
 if(previous===S){workspace.rebind(previous,data);S=data}
 if(!S||S.me.id!==previous.me.id||S.shell)throw Error('页面已更新，请重试');
}
async function init(){
 try{
  info=await api('info');
  if(!info.authenticated)return showLogin();
  try{S=await api(statePath(location.hash.slice(1)))}catch{return showLogin()}
  agentStudio.reset();workflowStudio.reset();taskGuide.reset();fleet3D.reset();resetRepository();sessionStorage.removeItem('signedOut');scope='';billFilter={};gatewayTab='list';topCluster='';nodeCondition='';lastUpdate=Date.now();resetLab();navigate();
 }catch(e){app.innerHTML='<div class="empty">'+esc(e.message)+' '+btn('重新连接','retry')+'</div>'}
}
async function navigate(){
 workspace.reset();clearTimeout(delay);
 if(!S)return;
 page=location.hash.slice(1)||'home';if(!Object.hasOwn(pages,page)||!allowed(page))page=Object.keys(pages).find(allowed);
 keyword='';facet='';pageIndex=1;bookId='';orgTab=S.me.role==='security'?'users':'tenants';
 modal.close();document.body.classList.remove('mobile');
 if(S.shell&&!workspace.paged(page)){
  const target=page;
  try{await ensureFull()}catch(e){if(S)toast(e.message,true);return}
  if(page!==target)return;
 }
 render();window.scrollTo(0,0);
}
function go(k){if(location.hash==='#'+k)navigate();else location.hash=k}
window.addEventListener('hashchange',navigate);
async function reload(redraw=true,partial=false){
 const before=S,target=page;
 const data=await api(partial?statePath(page):'state');if(!S||S!==before&&partial||data.shell&&page!==target)return;S=data;lastUpdate=Date.now();
 if(scope&&!S.tenants.some(t=>t.id===scope))scope='';
 if(redraw)render();
}
// The sidebar owns its scroll position. Keep it mounted while the workspace changes.
function renderSidebar(){
 let nav=$('#sideNav');
 const first=!nav||nav.dataset.role!==S.me.role;
 if(first){
  const links=groups.map(([name,ids])=>workspace.section(name,ids)).join('');
  app.innerHTML=`<div class="shade" data-do="toggle"></div><aside>
   <a class="brand" href="#${Object.keys(pages).find(allowed)}"><img src="/logo.svg" alt="" width="35"><span>UniGPU-Hub</span></a>
   <nav id="sideNav" aria-label="主导航">${links}</nav>
   <div class="navbottom">${btn('使用指南','help','help','navhelp')}<span>v${esc(info.version)}</span></div></aside>
   <div class="work"></div><div id="taskGuide"></div>`;
  nav=$('#sideNav');
  nav.dataset.role=S.me.role;
 }
 const previous=nav.querySelector('.selected'),current=nav.querySelector('a[href="#'+page+'"]');
 if(previous!==current){
  workspace.reveal(current);
  previous?.classList.remove('selected');previous?.removeAttribute('aria-current');
  current?.classList.add('selected');current?.setAttribute('aria-current','page');
 }
 // Reveal deep links once on entry. Normal navigation must not reposition the menu.
 if(first&&!isMobile())current?.scrollIntoView({block:'nearest'});
}
function render(){
 renderSidebar();
 const alerts=S.shell?S.alerts.filter(t=>!scope||scope===t).length:scoped(S.nodes).filter(x=>!x.online).length+scoped(S.jobs).filter(x=>x.status==='failed').length;
 $('#app>.work').innerHTML=`<header><div class="crumb">${ib(isMobile()?'menu':'collapse','toggle','展开或收起导航')}<i></i><span>${groups.find(x=>x[1].includes(page))[0]||'控制台'}</span>${icon('right',13)}<b>${pages[page]}</b></div>
 <div class="tools">${S.demo?'<button class="demo" data-do="mode"><i></i>演示环境</button>':''}
 <button class="qsearch" data-do="search">${icon('search',16)}<span>搜索页面或资源</span><kbd>Ctrl K</kbd></button>
 ${ib(dimmed()?'sun':'moon','theme',dimmed()?'切换浅色模式':'切换深色模式')}<div class="alerts">${ib('bell','alerts','消息通知')}${alerts?'<em></em>':''}</div><i></i>
 <button class="profile" data-do="profile"><strong>${esc(admin()?'管':S.me.name[0])}</strong><span>${esc(S.me.name)}</span>${icon('down',15)}</button></div></header>
 <main><div id="heading"></div><div id="content"></div></main>`;
 renderContent();
}
function pageShortcuts(){
 switch(page){
  case 'templates':return btn('自定义部署','quickCustom','model');
  case 'repository':return btn('按ID同步','repoDirect','download');
  case 'engines':return btn('上传镜像','engineUpload','upload');
  case 'external':return btn('AI网关','go','gateway','','gateway');
  case 'gateway':return (manage()?btn('外部模型','go','external','','external'):'')+btn('接入指南','routeGuide','guide');
  case 'model':return manage()?workspace.more('部署资源', ['repository','templates','engines'].map(k=>btn(pages[k],'go',glyph[k]||k,'',k)).join(''),'部署资源'):'';
  case 'nodes':return btn('算力拓扑','go','topology','','topology');
  case 'play':return btn('新建会话','freshPlay','plus')+playTenant();
  default:return '';
 }
}
function renderContent(){
 workspace.closeMenu();
 fleet3D.unmount();
 const actions={workflow:['新建工作流','wfNew'],skills:['新建技能','centerSkill'],myApps:['新建智能体','centerNew'],agents:['新建智能体','agentNew'],templates:['导入模板','templateImport'],repository:['上传模型','repoUpload'],engines:['拉取镜像','engineNew'],external:['接入模型','cloudNew'],bench:manage()?['新建压测','benchForm']:null,gateway:manage()?['新建路由','routeNew']:null,home:admin()?['纳管节点','node']:null,nodes:admin()?['纳管节点','node']:null,clusters:manage()?['创建集群','cluster']:null,model:manage()?['部署模型','deploy']:null,lab:['新建实例','deploy'],app:['部署应用','deploy'],books:bookId?null:['新建知识库','book'],keys:['创建密钥','key'],bill:['导出账单','export'],org:orgTab==='users'?(S.me.role==='security'?['创建账号','user']:null):orgTab==='depts'?(manage()?['新建部门','dept']:null):admin()&&(!S.dedicated||!S.tenants.length)?['创建租户','tenant']:null};
 const act=actions[page],showScope=S.tenants.length>1&&!['workflow','org','settings','audit','play'].includes(page)&&!bookId;
 app.dataset.section=page;
 const book=bookId?row(S.books,bookId):null;
 $('#heading').innerHTML=`<div class="headingLeft">${bookId?ib('back','backBooks','返回知识库'):''}<h1>${bookId?esc(book.name):pages[page]}</h1>${page==='home'?`<small class="ago">${icon("clock",13)} ${stamp(lastUpdate).slice(11)} 更新</small>`:''}</div>
 <div class="actions">${pageShortcuts()}${showScope?`<select id="scope" aria-label="租户">${options([['','全部租户'],...pairs(S.tenants)],scope)}</select>`:''}${ib('refresh','refresh','刷新数据')}${act?btn(act[0],act[1],page==='bill'?'download':'plus','primary'):''}</div>`;
 if(workspace.loading())return;
 app.dataset.loaded=page;
 $('#content').removeAttribute('aria-busy');
 $('#content').innerHTML=({home:hubOverview,templates:templatePage,repository:repositoryPage,engines:enginesPage,external:externalPage,bench:benchPage,gateway:gatewayPage,topology:topologyPage,play:playPage,nodes:nodePage,clusters:clusterPage,model:jobsPage,lab:jobsPage,app:appPage,books:booksPage,agents:agentStudio.page,...appCenter.pages,bill:billPage,org:orgPage,audit:auditPage,keys:keysPage,settings:settingsPage})[page]();
 if(page==='topology'&&mapType==='fleet')fleet3D.mount();
 if(page==='agents')agentStudio.mount();
 if(appCenter.pages[page])appCenter.mount();
 if(page==='repository')afterRepository();if(page==='home')chartHover();if(page==='play')afterPlay();
 taskGuide.draw();
}
const colors=['#00a58e','#596fe5','#80c3ed','#eea447','#9971d9','#ef7c7e','#607790'];
function curve(arr,w,h,top=0){
 const p=arr.map((v,i)=>[+(i*w/Math.max(1,arr.length-1)).toFixed(1),+(top+h*(1-v/100)).toFixed(1)]);
 return p.map(([x,y],i)=>{if(i===0)return `M${x},${y}`;
 const [a,b]=p[i-1],k=+(x-a).toFixed(2)/2;
 return `C${a+k},${b} ${x-k},${y} ${x},${y}`}).join(' ');
}
function spark(data,index){
 const c=colors[index],path=curve(data,100,38);
 return `<svg class="spark" viewBox="0 0 100 42" preserveAspectRatio="none"><defs><linearGradient id="s${index}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".22"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${path}L100 42H0Z" fill="url(#s${index})"/><path d="${path}" stroke="${c}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
let points=[];
function trend(){
 const N=range===168?28:24,now=Date.now();
 const base=[34,42,37,46,62,57,72,65,68,46,42,54,47,64,69,83,74,61,64,48,55,72,66,77,68];
 const low=[16,24,21,30,38,34,47,40,48,32,26,36,29,38,49,55,46,39,43,28,31,48,41,50,43];
 const nodes=scoped(S.nodes).filter(x=>x.online&&x.util!=null&&x.count>0);
 const avg=(list,k)=>{const a=list.filter(x=>x[k]!=null&&x.count);return a.length?Math.round(sum(a,x=>x[k]*x.count)/sum(a,x=>x.count)):null};
 const width=range*3600000/N;
 points=Array.from({length:N+1},(_,i)=>{
  const time=now-(N-i)*width;
  const samples=scoped(S.series).filter(x=>x.time>time-width&&x.time<=time&&x.count);
  const demo=S.demo&&nodes.length;
  const shift=range===24?0:range===1?7:12;
  const val=(k,b)=>i===N?avg(nodes,k):demo?b[(i+shift)%25]+(scope?Math.round(6*Math.sin(i)):0):avg(samples,k);
  return {time,util:val('util',base),mem:val('mem',low)};
 });
 const draw=(k,c)=>{
  let parts=[],arr=[],start=0;
  const finish=()=>{
   if(!arr.length)return;
   const w=arr.length-1,path=curve(arr,w,100);
   parts.push(`<g transform="translate(${start} 0)">${w?`<path d="${path}L${w},100H0Z" fill="url(#g${k})"/><path d="${path}" stroke="${c}" fill="none" vector-effect="non-scaling-stroke" stroke-width="2.4"/>`:`<path d="${path}h.001" stroke="${c}" stroke-linecap="round" stroke-width="6" vector-effect="non-scaling-stroke"/>`}</g>`);arr=[];
  };
  points.forEach((p,i)=>{if(p[k]==null)finish();else{if(!arr.length)start=i;arr.push(p[k])}});finish();
  return `<defs><linearGradient id="g${k}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".19"/><stop offset="1" stop-color="${c}" stop-opacity=".01"/></linearGradient></defs>`+parts.join('');
 };
 const ticks=range===168?7:6;
 return `<div class="legend"><span><i></i>GPU利用率</span><span><i></i>显存使用率</span></div><div class="plot">
 ${[0,25,50,75,100].map(v=>`<div class="gridline" style="bottom:${v}%"><span>${v}%</span></div>`).join('')}
 ${Array.from({length:ticks+1},(_,i)=>`<small style="left:${i*100/ticks}%">${stamp(points[i*N/ticks].time).slice(range===168?5:11,range===168?10:16)}</small>`).join('')}
 ${points.some(x=>x.util!=null)?`<svg viewBox="0 0 ${N} 100" preserveAspectRatio="none">${draw('util',colors[0])+draw('mem',colors[1])}</svg>`:blank('暂未采集到GPU指标')}
 <div id="cross"></div><div id="tooltip"></div></div>`;
}
function chartHover(){
 const p=$('.plot');if(!p)return;
 p.onpointermove=e=>{
  const box=p.getBoundingClientRect(),idx=Math.max(0,Math.min(points.length-1,Math.round((e.clientX-box.left)/box.width*(points.length-1)))),v=points[idx],left=idx/(points.length-1)*100;
  $('#cross').style.cssText='display:block;left:'+left+'%';
  $('#cross').innerHTML=['util','mem'].map((k,i)=>v[k]!=null?`<i style="bottom:${v[k]}%;background:${colors[i]}"></i>`:'').join('');
  $('#tooltip').style.cssText='display:block;left:'+Math.min(box.width-154,Math.max(0,box.width*left/100+12))+'px';
  $('#tooltip').innerHTML=`<b>${stamp(v.time).slice(5,16)}</b><p>GPU利用率 <b>${v.util??'—'}%</b></p><p>显存使用率 <b>${v.mem??'—'}%</b></p>`;
 };
 p.onpointerleave=()=>{$('#cross').style.display='none';$('#tooltip').style.display='none'};
}
function donut(nodes,cards){
 if(!cards)return blank('暂无GPU资源');
 const groups=new Map();
 nodes.forEach(n=>{if(n.count)groups.set(n.model,(groups.get(n.model)||0)+n.count)});
 const list=[...groups].sort((a,b)=>b[1]-a[1]);
 if(list.length>6)list.push(['其他',sum(list.splice(5),x=>x[1])]);
 let at=0;
 const rings=list.map((x,i)=>{
 const size=x[1]*100/cards,gap=list.length>1?Math.min(1.4,size/3):0;
 const el=`<circle cx="60" cy="60" r="50" pathLength="100" stroke="${colors[i]}" stroke-width="14" stroke-dasharray="${size-gap} ${100-size+gap}" stroke-dashoffset="${-at}" fill="none"><title>${esc(x[0])} · ${x[1]}张</title></circle>`;at+=size;return el}).join('');
 return `<div class="donut"><div class="ring"><svg viewBox="0 0 120 120">${rings}</svg><div><b>${cards}</b><small>GPU总量</small></div></div><div class="models">${list.map(([name,n],i)=>`<div><i style="background:${colors[i]}"></i><span title="${esc(name)}">${esc(name.replace('NVIDIA RTX','RTX'))}</span><b>${n}</b><small>${fmt(n/cards*100)}%</small></div>`).join('')}</div></div>`;
}
const statNum=(v,u='')=>v==null?'—':fmt(v)+u;
const rankOn=(j,n)=>j.ranks?j.ranks.find(r=>r.node===n.id):j.node===n.id?j:null;
const used=n=>n.allocated??sum(S.jobs.filter(j=>rankOn(j,n)&&j.status!=='stopped'),j=>j.plan?.cards||j.gpu);
function bar(value,total=100){
 const ratio=total?Math.round(value/total*100):0;
 return `<div class="progress"><div><i style="width:${Math.min(100,ratio)}%;background:${ratio>89?'#f69e3e':'#00a48f'}"></i></div>${gpuQty(value)} / ${total}</div>`;
}
function clusterTable(rows,overview=false){
 return table(['集群名称','集群类型',...(overview?[]:['所属租户']),'在线节点','GPU分配（张）','GPU利用率','状态','操作'],rows.map(c=>{
 const nodes=S.nodes.filter(n=>n.cluster===c.id),on=nodes.filter(n=>n.online),cap=on.filter(n=>n.util!=null);
 const total=sum(nodes,n=>n.count),count=sum(cap,n=>n.count);
 const util=count?Math.round(sum(cap,n=>n.util*n.count)/count)+'%':'—';
 return [`<span class="name"><em class="sym ${c.type==='GPU'?'purple':''}">${icon(c.type==='MaaS'?'model':'chip',17)}</em>${link(esc(c.name),'clusterInfo',c.id,'strong')}</span>`,tag(c.type==='GPU'?'GPU算力':'MaaS',c.type==='GPU'?'violet':'blue'),...(overview?[]:[tenantName(c.tenant)]),on.length+' / '+nodes.length,bar(sum(nodes,used),total),util,status(on.length?on.length===nodes.length?'ready':'partial':'offline'),link('详情','clusterInfo',c.id)+(!overview&&manage()?link('编辑','cluster',c.id):'')];
 }),'尚未创建集群');
}
function tools(placeholder,items=[]){
 return `<div class="filters"><div class="filterfield">${icon('search',16)}<input id="filter" placeholder="${placeholder}" aria-label="${placeholder}" value="${esc(keyword)}"></div>${items.length?`<select id="facet" aria-label="筛选类型">${options([['','全部类型'],...items.map(v=>[v,v])],facet)}</select>`:''}</div>`;
}
const match=(...args)=>args.join(' ').toLowerCase().includes(keyword.toLowerCase().trim());
function clusterPage(){
 return panel('',tools('搜索集群名称',['MaaS','GPU'])+clusterTable(scoped(S.clusters).filter(c=>match(c.name)&&(!facet||c.type===facet))));
}
function nodePage(){
 const list=workspace.current()?.rows??scoped(S.nodes).filter(n=>(!facet||n.kind===facet)&&match(n.name,n.host,n.model,row(S.clusters,n.cluster).name));
 return workspace.list(list,workspace.nodeState,tools('搜索节点、地址、卡型或集群',['Docker','工作站','Kubernetes']),nodeTable,
  '<div class="listEmpty">当前范围暂无节点'+(admin()?btn('纳管节点','node','plus'):'请联系系统管理员接入节点')+'</div>');
}
function nodeTable(rows){
 return table(['节点名称 / 地址','接入方式','所属集群','加速卡型号','已分配 / 总量','利用率','状态','操作'],rows.map(n=>[
 link(esc(n.name),'nodeInfo',n.id,'strong')+'<small class="sub">'+esc(n.host)+'</small>',esc(n.kind)+(n.local?tag(n.runtime?'本机':'本机只读'):n.kind==='Kubernetes'?tag('只读'):''),
 modelName(n.cluster),esc(n.model),n.kind==='Kubernetes'?'— / '+n.count:workspace.meter(used(n),n.count),n.online?workspace.meter(n.util,100,'%'):'—',
 status(workspace.nodeState(n)),link('详情','nodeInfo',n.id)+(admin()&&n.kind!=='Kubernetes'?workspace.more(n.name+'的更多操作',link(n.drain?'恢复调度':'暂停调度','drain',n.id)):'')]),'未找到节点');
}
const canControl=j=>manage()||S.me.id===j.owner;
function jobActions(j,detailView=false){
 const details=link('详情','jobInfo',j.id);
 const launch=active(j)&&(j.kind==='model'||canControl(j))?link(({model:'试验场',lab:'进入JupyterLab',app:'访问'})[j.kind],j.kind==='model'?'tryJob':'open',j.id):'';
 const route=manage()&&j.kind==='model'&&active(j)&&(!j.task||j.task==='chat')?link('创建路由','localRoute',j.id):'';
 const start=canControl(j)&&j.status==='stopped'?link('启动','start',j.id):'';
 const operations=!canControl(j)||j.status==='stopping'?'':j.status==='stopped'?link('删除','deleteJob',j.id,'red'):link('停止','stop',j.id,'red');
 if(detailView)return launch+start+route+operations;
 return (launch||start||details)+workspace.more(j.name+'的更多操作',((launch||start)?details:'')+route+operations);
}
function appPage(){
 const templates=[['Nginx','nginx:alpine','静态网站与反向代理',80,'app'],['Apache HTTP Server','httpd:alpine','轻量Web服务器',80,'node'],['Whoami','traefik/whoami:latest','查看请求头与网络信息',80,'pulse']];
 const list=templates.filter(t=>S.demo||S.images.includes(t[1]));
 return (list.length?'<div class="templates">'+list.map(([name,image,desc,port,ico])=>
  '<button data-do="template" data-id="'+esc(image)+'" class="panel template"><em class="sym">'+icon(ico,20)+'</em><div><b>'+name+'</b><small>'+desc+'</small></div>'+icon('plus',17)+'</button>').join('')+'</div>':'')+jobsPage();
}
function jobsPage(){
 const kind=page,model=kind==='model';
 const data=workspace.current(),summary=data?.stats;
 const all=data?[]:scoped(S.jobs).filter(j=>j.kind===kind);
 const list=data?.rows??all.filter(j=>match(j.name,j.model,j.image,j.engineName,row(S.nodes,j.node).name)&&(!facet||j.cluster===facet));
 const clusters=scoped(S.clusters).filter(x=>x.type===(model?'MaaS':'GPU'));
 const running=all.filter(active),held=all.filter(j=>j.status!=='stopped');
 const ids=new Set(all.map(j=>j.id)),today=nowDay();
 const calls=scoped(S.ledger).filter(l=>ids.has(l.job)&&stamp(l.time).slice(0,10)===today);
 const stats=[
  [model?'在线服务':'运行实例',summary?.running??running.length,'/ '+(summary?.total??all.length),model?'model':'lab'],
  ['已分配GPU',gpuQty(summary?.gpu??sum(held,j=>j.gpu)),'张','node'],
  ...(model?[['今日调用',fmt(summary?.requests??sum(calls,l=>l.requests)),'次','pulse'],['今日费用','¥'+cash(summary?.amount??sum(calls,l=>l.amount),4),'','bill']]:
   [['已分配CPU',summary?.cpu??sum(held,j=>j.cpu),'核','cluster'],['已分配内存',fmt(summary?.ram??sum(held,j=>j.ram)),'GB','db']])
 ];
 const strip=page==='app'?'':'<div class="sumrow jobStats panel">'+stats.map(([name,v,unit,ico])=>'<div><span>'+icon(ico,15)+name+'</span><b>'+v+'<small>'+unit+'</small></b></div>').join('')+'</div>';
 const filters=tools(model?'搜索服务、模型、引擎或节点':'搜索名称、镜像或节点')+'<select id="facet" aria-label="集群">'+options([['','全部集群'],...pairs(clusters)],facet)+'</select>';
 return strip+workspace.list(list,workspace.jobState,filters,rows=>table([model?'服务 / 模型':'名称 / 镜像',...(model?['类型 / 引擎']:[]),'集群 / 节点','GPU / CPU / 内存',...(model?['计费单价']:[]),'状态','操作'],rows.map(j=>[
 link(esc(j.name),'jobInfo',j.id,'strong')+`<small class="sub" title="${esc(j.model||j.image)}">${esc(j.model||j.image)}</small>`,
 ...(model?[tag(kinds[j.task||'chat'].name,'blue')+'<small class="sub" title="'+esc(j.image)+'">'+esc(j.engineName||(j.pd?'SGLang':'系统预设'))+'</small>']:[]),modelName(j.cluster)+'<small class="sub">'+esc(j.host||row(S.nodes,j.node).name||'待分配')+(j.ranks?.length>1?' · 跨机 '+j.ranks.length+'节点':'')+'</small>',gpuText(j)+' / '+j.cpu*(j.ranks?.length||1)+'核 / '+j.ram*(j.ranks?.length||1)+'GB',...(model?[priceText(j)]:[]),
 status(workspace.jobState(j)),jobActions(j)])), '<div class="listEmpty">当前范围暂无'+pages[page]+(model&&!manage()?'，请联系租户管理员':btn(model?'部署模型':kind==='lab'?'新建实例':'部署应用','deploy','plus'))+'</div>');
}
function booksPage(){
 if(bookId){
  const b=row(S.books,bookId),docs=S.docs.filter(d=>d.book===b.id),edit=manage()||b.owner===S.me.id;
  return `<div class="bookgrid">${panel('文档管理',`<p class="explain">${esc(b.desc||'支持导入TXT、Markdown或直接粘贴文本。')}</p>`+
  table(['文档名称','字符数','导入日期','操作'],docs.map(d=>[esc(d.name),fmt(d.length),stamp(d.time).slice(0,10),edit?link('删除','deleteDoc',d.id,'red'):'只读'])),edit?btn('添加文档','doc','plus'):'')}
  ${panel('检索与问答',`<form id="ask"><label>问答方式<select name="job">${options([['','仅检索原文，不计费'],...S.jobs.filter(j=>j.tenant===b.tenant&&j.kind==='model'&&(!j.task||j.task==='chat')&&active(j)).map(j=>[j.id,j.name+' · 按词元计费'])])}</select></label>
  <label>问题<textarea name="q" required maxlength="300" placeholder="例如，如何申请GPU开发环境？"></textarea></label>
  <button class="btn primary">提交</button><div id="answer"></div></form>`,edit?link('删除知识库','deleteBook',b.id,'red'):'')}</div>`;
 }
 return `<div class="tiles">${scoped(S.books).map(b=>`<button class="tile panel" data-do="bookInfo" data-id="${b.id}"><em class="sym">${icon('book',22)}</em><h2>${esc(b.name)}</h2><p>${esc(b.desc||'暂无描述')}</p><div>${tenantName(b.tenant)} · ${S.docs.filter(d=>d.book===b.id).length}份文档 ${icon('arrow',16)}</div></button>`).join('')||panel('',blank('创建知识库后即可导入文档'))}</div>`;
}
function billPage(){
 const data=workspace.current(),rows=data?.chart??scoped(S.ledger);
 const models=data?.models??[...new Map(rows.map(l=>[l.job,l.model]))];
 const list=rows.filter(x=>(!billFilter.from||stamp(x.time).slice(0,10)>=billFilter.from)&&(!billFilter.to||stamp(x.time).slice(0,10)<=billFilter.to)&&(!billFilter.job||x.job===billFilter.job));
 const total=data?.count??list.length,max=Math.max(1,Math.ceil(total/15));pageIndex=Math.min(pageIndex,max);
 const totals=[['费用合计','¥'+cash(sum(list,x=>x.amount),4)],['请求次数',fmt(sum(list,x=>x.requests))],['输入词元',fmt(sum(list,x=>x.input))],['输出词元',fmt(sum(list,x=>x.output))]];
 return `<div class="sumrow panel">${totals.map(([k,v])=>'<div>'+k+'<b>'+v+'</b></div>').join('')}</div>`+panel('',`<div class="filters billing"><select data-bound="job" aria-label="模型">${options([['','全部模型'],...models],billFilter.job)}</select><input aria-label="开始日期" data-bound="from" type="date" value="${billFilter.from||''}"> 至 <input aria-label="结束日期" data-bound="to" type="date" value="${billFilter.to||''}">${link('重置','resetBill')}${btn('今日','dateSpan','','','1')}${btn('近7天','dateSpan','','','7')}${btn('近30天','dateSpan','','','30')}<span class="hint">北京时间 · 人民币</span></div>`)+billCharts(list)+panel('计量明细',
 table(['计量时间','租户','模型服务 / 网关','调用次数','输入词元','输出词元','费用（元）','来源'],(data?.rows??list.slice((pageIndex-1)*15,pageIndex*15)).map(l=>[stamp(l.time),tenantName(l.tenant),esc(l.model)+(l.provider?'<small class="sub">'+esc(cloudLabel(l.provider))+' · '+esc(l.upstream)+'</small>':'')+(l.route?'<small class="sub">'+esc(l.route)+'</small>':''),fmt(l.requests),fmt(l.input),fmt(l.output),link(cash(l.amount,8),'billInfo',l.id),esc(l.source)]))+
 `<div class="pager">共${total}条 ${btn('上一页','prev','','','',pageIndex<=1?'disabled':'')} ${pageIndex} / ${max} ${btn('下一页','next','','','',pageIndex>=max?'disabled':'')}</div>`);
}
function keysPage(){
 return panel('访问密钥',`<p class="explain">OpenAI兼容地址　<code>${esc(location.origin)}/v1</code>　${link('查看调用示例','example')}</p>`+
 table(['名称','密钥前缀','租户','授权范围','创建时间','操作'],scoped(S.keys).map(k=>[esc(k.name),esc(k.prefix)+'••••••',tenantName(k.tenant),k.grants?(k.grants.type==='route'?'路由 · ':'服务 · ')+k.grants.ids.map(id=>esc(row(k.grants.type==='route'?S.routes:S.jobs,id).name||'已失效')).join('、'):'全部模型',stamp(k.created),link('撤销','revoke',k.id,'red')]),'暂无密钥，创建后仅显示一次完整内容'));
}
function orgPage(){
 const security=S.me.role==='security';
 const tabs=[['tenants','租户管理'],['depts','部门管理'],...(security||admin()?[['users','用户管理']]:[])];
 const actions=(kind,id,extra='')=>'<div class="orgActions">'+link('编辑','edit'+kind,id)+extra+(S.dedicated&&kind==='Tenant'?'':link('删除','delete'+kind,id,'red'))+'</div>';
 const tenantOf=x=>row(S.tenants,x.tenant).name;
 const memberCount=(field,id)=>S.users.filter(x=>x[field]===id).length;
 const showMembers=admin()||security;
 let content;
 if(orgTab==='tenants'){
  content=tools('搜索租户名称')+table(['租户名称','部门数',...(showMembers?['用户数']:[]),...(security?[]:['节点数','集群数','已分配 / GPU配额']),...(admin()?['操作']:[])],
   S.tenants.filter(t=>match(t.name)).map(t=>[esc(t.name),S.depts.filter(d=>d.tenant===t.id).length,...(showMembers?[memberCount('tenant',t.id)]:[]),
    ...(security?[]:[S.nodes.filter(n=>n.tenant===t.id).length,S.clusters.filter(c=>c.tenant===t.id).length,bar(sum(S.jobs.filter(j=>j.tenant===t.id&&j.status!=='stopped'),j=>j.gpu),t.quota)]),
    ...(admin()?[actions('Tenant',t.id)]:[])]),'没有匹配的租户');
 }else if(orgTab==='depts'){
  content=tools('搜索部门或租户名称')+table(['部门名称','所属租户',...(showMembers?['成员数']:[]),...(admin()?['操作']:[])],
   S.depts.filter(d=>match(d.name,tenantOf(d))).map(d=>[esc(d.name),tenantName(d.tenant),...(showMembers?[memberCount('dept',d.id)]:[]),...(admin()?[actions('Dept',d.id)]:[])]),'没有匹配的部门');
 }else{
  const controls=x=>{
   if(x.id===S.me.id)return tag('当前账号','muted');
   if(!security&&!x.tenant)return '<span class="hint">由安全管理员管理</span>';
   return actions('User',x.id,security?link(x.disabled?'启用':'停用','toggleUser',x.id):'');
  };
  content=tools('搜索姓名、账号、租户或部门')+table(['用户名称','登录账号','所属租户','所属部门','角色','认证方式','状态','操作'],
   S.users.filter(x=>match(x.name,x.account,tenantOf(x),row(S.depts,x.dept).name,S.roles[x.role])).map(x=>[
    esc(x.name),esc(x.account),tenantName(x.tenant),esc(row(S.depts,x.dept).name||'—'),esc(S.roles[x.role]),x.sso?'SSO':'本地账号',
    x.disabled?tag('已停用','muted'):status('ready'),controls(x)]),'没有匹配的用户');
  if(admin())content+='<p class="explain">可修改租户用户的姓名和部门，也可删除账号。创建账号、启停、角色分配和平台账号管理由安全管理员负责。</p>';
 }
 return panel('',`<div class="tabs">${tabs.map(([k,n])=>btn(n,'tab','',orgTab===k?'chosen':'',k)).join('')}</div>`+content);
}
function editOrganization(kind,id){
 const x=row(S[kind],id);
 const submit=(action,b)=>change(action,{...b,id});
 if(kind==='tenants'){
  const used=sum(S.jobs.filter(j=>j.tenant===id&&j.status!=='stopped'),j=>j.gpu);
  return pop('编辑租户',input('租户名称','name',x.name)+integer('GPU配额（张）','quota',x.quota,Math.ceil(used))+
   note('已分配 '+gpuQty(used)+' 张卡。修改名称不会改变租户ID或资源归属。'),b=>submit('editTenant',b),'保存修改');
 }
 if(kind==='depts')return pop('编辑部门',detail([['所属租户',tenantName(x.tenant)]])+input('部门名称','name',x.name)+
  note('更名后保留现有成员和应用授权。'),b=>submit('editDept',b),'保存修改');
 const roleEdit=x.tenant&&S.me.role==='security';
 const summary=detail([['登录账号',esc(x.account)],['所属租户',tenantName(x.tenant)],...(!roleEdit?[['权限角色',esc(S.roles[x.role])]]:[]),['认证方式',x.sso?'单点登录':'本地密码']]);
 const fields=input('用户姓名','name',x.name)+(x.tenant?pick('所属部门','dept',pairs(S.depts.filter(d=>d.tenant===x.tenant)),x.dept):'')+
  (roleEdit?pick('权限角色','role',['operator','user'].map(k=>[k,S.roles[k]]),x.role):'');
 return pop('编辑用户',summary+fields+(x.tenant?note('更换部门或角色会退出该用户的现有会话，并撤销其平台和应用密钥。仅改姓名不影响登录。'):''),
  b=>submit('editUser',b),'保存修改');
}
function deleteOrganization(kind,id){
 const x=row(S[kind],id);
 const [label,action]=({tenants:['租户','deleteTenant'],depts:['部门','deleteDept'],users:['用户','deleteUser']})[kind];
 const summary=detail([[label+'名称',esc(x.name)],...(kind==='users'?[['登录账号',esc(x.account)],['权限角色',esc(S.roles[x.role])]]:[]),
  ...(kind!=='tenants'?[['所属租户',tenantName(x.tenant)]]:[])]);
 const blocks=Object.entries(S.orgReferences?.[kind]?.[id]||{});
 if(blocks.length)return pop('暂时无法删除'+label,summary+note('请先处理以下关联项，再重新尝试删除。')+
  '<section class="drawerGroup"><h3>关联项</h3>'+detail(blocks)+'</section>');
 const warning=kind==='users'?'该账号将无法登录，所有会话和密钥将失效。':'删除后无法恢复。';
 const f=pop('删除'+label,summary+note(warning+'历史账单和审计记录会保留。'),()=>change(action,{id}),'确认删除');
 f.querySelector('[type="submit"]').classList.add('orgDelete');
}
function auditPage(){
 return panel('最近1000条操作',tools('搜索账号、操作或对象')+table(['时间','操作账号','事件','对象'],S.events.filter(e=>match(e.actor,e.action,e.target)).map(e=>[stamp(e.time),esc(e.actor),esc(e.action),esc(e.target)])));
}
const detail=items=>`<dl>${items.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
function settingsPage(){
 return providerPanel()+`<div class="bookgrid">${panel('运行环境',detail([['版本','UniGPU-Hub v'+esc(info.version)],['运行模式',S.demo?'本机演示 · 模拟工作负载':'实际接入 · Agent上报'],['管理端',esc(location.origin)],['管理面',S.ha?'主备模式 · 当前为活动进程':'单进程'],['租户模式',S.dedicated?'独立隔离域':'共享管理端'],['部署方式','管理端与Agent可同机或分离运行'],['企业单点登录',S.demo?'模拟认证配置':S.sso?'已启用可信身份代理':'未配置'],['计费口径','对话和向量化按词元计费，图片、视频和重排按次计费'],['接入文档',link('查看使用指南','help')]]))}
 ${panel('账户与权限',detail([['当前账号',esc(S.me.account)],['身份',esc(S.roles[S.me.role])],['租户',tenantName(S.me.tenant)],['系统管理员','管理资源、租户、部门和租户成员'],['安全管理员','创建和启停账号、分配角色、管理平台账号和单点登录'],['审计管理员','查阅操作日志，无资源变更权限'],['账户操作',(S.me.sso?'':link('修改密码','password'))+link('退出登录','logout','', 'red')]]))}</div>`;
}
const input=(label,name,val='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(val)}" required ${extra}></label>`;
const pick=(label,name,items,val='')=>`<label>${label}<select required name="${name}">${options(items,val)}</select></label>`;
const pair=(...items)=>'<div class="pair">'+items.join('')+'</div>';
const note=msg=>'<p class="note">'+msg+'</p>';
const tenantField=(value='',all=false)=>pick('所属租户','tenant',pairs(all?S.tenants:inTenant()),value);
const integer=(label,k,val,min=0,max=100000)=>input(label,k,val,'number',`min="${min}" max="${max}"`);
const priceFields=(j={input:200,output:800})=>pair(...['input','output'].map((k,i)=>input((i?'输出':'输入')+'单价（元/百万词元）',k,j[k]/100,'number','min="0" max="10000" step="0.01"')));
const priceCents=b=>{for(const k of ['input','output','rate'])if(k in b)b[k]=Math.round(+b[k]*100)};
function pop(title,content,submit,confirm='确定',wide=false){
 modal.className=wide?'drawer wide':'drawer';
 const section=groups.find(([,ids])=>ids.includes(page))?.[0];
 modal.innerHTML=`<div class="modalhead"><span class="drawerIcon">${icon(glyph[page]||page,21)}</span><div class="drawerHeading"><small>${esc(section||'控制台')} ${icon('right',12)} ${esc(pages[page])}</small><h2 id="drawerTitle" tabindex="-1" autofocus>${esc(title)}</h2></div>${ib('close','close','关闭')}</div><form id="form"><div class="modalbody">${taskGuide.hint(title)}${content}<div class="error" role="alert"></div></div>${submit?`<div class="modalfoot">${btn('取消','close')}<button class="btn primary" type="submit">${confirm}</button></div>`:''}</form>`;
 if(!modal.open)modal.showModal();
 else $('#drawerTitle').focus({preventScroll:true});
 const f=$('#form');
 f.onsubmit=async e=>{
  e.preventDefault();if(!submit)return;
  const el=f.querySelector('[type="submit"]');if(el.disabled||f.dataset.sending)return;
  f.dataset.sending='1';el.disabled=true;
  try{await submit(Object.fromEntries(new FormData(f)),f)}
  catch(err){
   const error=f.querySelector('.error');error.textContent=err.message;
   if(modal.open&&f.isConnected)error.scrollIntoView({block:'nearest'});
  }
  finally{delete f.dataset.sending;el.disabled=false}
 };
 return f;
}
function secretBox(action,r){
 const isKey=action==='key';
 const node=row(S.nodes,r.id);
 const vars={UNIGPU_SERVER:location.origin,UNIGPU_NODE:r.id,UNIGPU_SECRET:r.secret,UNIGPU_KIND:node.kind,...(S.dedicated?{UNIGPU_WORKER_TENANT:node.tenant}:{})};
 const shell=Object.entries(vars).map(([k,v])=>k+"='"+v+"'").join(' ')+' bash start.sh --agent';
 const powershell=Object.entries(vars).map(([k,v])=>"$env:"+k+"='"+v+"'").join('\n')+'\n.\\start.cmd --agent';
 const env='# Linux\n'+shell+'\n\n# Windows PowerShell\n'+powershell;
 pop(isKey?'密钥已创建':'工作节点接入',note(isKey?'请复制并保存密钥，关闭后无法再次查看。':'在工作节点解压程序包，选择以下一组命令执行。跨主机时请将管理地址换成可达的HTTPS地址。凭据仅显示一次。')+`<pre id="copytext">${esc(isKey?r.secret:env)}</pre>${isKey?btn('复制','copy','copy'):''}`);
}
async function change(action,values={}){
 const r=await api('action',{...values,action});
 if(action==='password'){modal.close();await logout();return}
 if(action==='deleteBook')bookId='';
 if(action==='deploy'||action==='node'){keyword=facet='';workspace.reset()}
 taskGuide.submitted(action,values,r);
 if(S.demo&&['user','toggleUser','editUser','deleteUser'].includes(action))info=await api('info');
 modal.close();await reload();
 if(r.secret)secretBox(action,r);else toast('操作成功');
}
function basic(action,id='',route=null){
 const t=row(S.tenants,id),j=row(S.jobs,id);
 const forms={
  tenant:['新建租户',input('租户名称','name')+integer('GPU配额（张）','quota',32)],
  quota:['调整配额 · '+t.name,integer('GPU配额（张）','quota',t.quota)],
  dept:['新建部门',tenantField('',true)+input('部门名称','name')],
  price:['修改计费单价',pricing(j.task||'chat',j)+note('新单价只对之后发起的调用生效。')],
  password:['修改密码',input('新密码（至少12位）','pw','','password','minlength="12" maxlength="128" autocomplete="new-password"')+note('修改成功后需重新登录。')],
  book:['新建知识库',tenantField()+input('知识库名称','name')+'<label>描述<textarea name="desc" maxlength="180"></textarea></label>'],
  key:['创建API密钥',tenantField(route?.tenant)+input('密钥名称','name',route?(route.name.slice(0,54)+'-key'):'')+pick('模型授权','access',[['limited','指定模型（推荐）'],['all','全部模型（含后续新增）']])+'<div id="keyScope"></div>'+note('已启用网关的租户通过虚拟模型名访问对话服务。密钥仅在创建时显示。')],
  doc:['添加文档','<label>读取本地文件（可选）<input type="file" accept=".txt,.md" id="upload"></label>'+input('文档名称','name')+'<label>文档正文<textarea name="content" rows="8" required maxlength="240000" placeholder="粘贴文本，或从本地读取UTF-8格式的TXT、Markdown文件"></textarea></label>']
 };
 const [title,fields]=forms[action];
 const f=pop(title,fields,b=>{priceCents(b);
   if(action==='key'&&b.access==='limited')b.grants=[...f.querySelectorAll('#keyScope input:checked')].map(el=>el.value);
   return change(action,{...b,id,book:bookId})});
  if(action==='key'){
   const drawGrants=()=>{
    const t=f.elements.tenant.value,routed=S.managedTenants.includes(t);
    const list=(routed?S.routes.filter(r=>r.enabled):S.jobs.filter(j=>j.kind==='model'&&(!j.task||j.task==='chat'))).filter(x=>x.tenant===t);
    $('#keyScope').innerHTML=f.elements.access.value==='all'?note('当前租户后续新增的模型也将可用。'):
     note(routed?'选择允许访问的虚拟路由。删除路由后授权失效。':'选择允许访问的服务。启用网关后须重新签发路由密钥。')+
     (list.map(x=>'<label style="display:flex;align-items:center;gap:8px"><input style="width:auto" type="checkbox" value="'+esc(x.id)+'" '+(routed&&route?.id===x.id?'checked':'')+'>'+esc(x.name)+'</label>').join('')||note('没有可授权的模型，请先部署服务或启用路由。'));
   };
   f.elements.tenant.onchange=f.elements.access.onchange=drawGrants;drawGrants();
  }
 if(action==='doc')$('#upload').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  if(file.size>1000000)return f.querySelector('.error').textContent='文件过大，请使用1MB以内的纯文本';
  f.elements.namedItem('name').value=file.name;f.elements.content.value=await file.text();
 };
}
function nodeForm(){
 const access=pick('接入方式','kind',[['Docker','Docker容器节点'],['工作站','GPU工作站'],['Kubernetes','Kubernetes集群（只读）']]);
 const group=(title,fields)=>'<section class="drawerGroup"><h3>'+title+'</h3>'+fields+'</section>';
 const basic=group('节点信息',tenantField()+pair(input('节点名称','name','','text','placeholder="例如 gpu-node-01"'),access)+
  (S.demo?input('IP地址或主机名','host','','text','placeholder="例如 10.10.1.28"'):''));
 const hardware=S.demo?group('硬件配置',
  pair(input('加速卡型号','model','NVIDIA H800'),integer('卡数','count',8))+
  pair(integer('CPU核数','cpu',128,1),integer('内存（GB）','ram',1024,1))+
  integer('单卡显存（GB）','vram',80)):'';
 const hint=S.demo?'当前为演示环境，仅登记模拟节点。真实接入请用live模式启动管理端。':'提交后生成专属接入命令，工作端上线后自动采集配置。Kubernetes仅采集资源清单，不下发任务。';
 pop('纳管节点',basic+hardware+note(hint),b=>change('node',b),S.demo?'确认纳管':'生成接入命令');
}
function clusterForm(id){
 const c=row(S.clusters,id);
 const f=pop(id?'编辑集群':'创建集群',input('集群名称','name',c.name)+
 (id?note(tenantName(c.tenant)+' · '+esc(c.type)):pair(tenantField(),pick('集群类型','type',[['MaaS','MaaS集群'],['GPU','GPU算力集群']])))+
 '<div><h3>选择节点</h3><div id="checks"></div></div>'+note('同一节点只能加入一个集群，Kubernetes资源只参与统计。'),
 b=>change('cluster',{...b,id,tenant:c.tenant||b.tenant,type:c.type||b.type,nodes:new FormData(f).getAll('nodes')}),id?'保存':'创建集群');
 const draw=()=>{
  const t=c.tenant||f.elements.tenant?.value;
  $('#checks').innerHTML=S.nodes.filter(n=>n.tenant===t&&(!n.cluster||n.cluster===id)).map(n=>`<label class="check"><input name="nodes" type="checkbox" value="${n.id}" ${id&&id===n.cluster?'checked':''}>${esc(n.name)}<small>${n.count?esc(n.model)+' × '+n.count:n.cpu+'核 CPU'}</small>${status(n.online?'online':'offline')}</label>`).join('')||note('该租户没有可选节点，请先纳管新节点或调整其他集群的分配。');
 };
 if(!id)f.elements.tenant.onchange=draw;draw();
}
function deployForm(template=''){
 if(page==='model')return modelForm();
 const lab=page==='lab';
 const clusters=scoped(S.clusters).filter(c=>c.type==='GPU');
 if(!clusters.length)return pop('暂无可用集群',note('请先为当前租户准备GPU算力集群。')+btn('查看集群','go','cluster','primary','clusters'));
 const f=pop(lab?'新建容器实例':'部署Docker应用',
 input(lab?'实例名称':'应用名称','name','','text','maxlength="60"')+
 (lab?note('JupyterLab镜像　'+esc(S.labImage)+'<br>工作目录 /home/jovyan/work 使用持久卷。'):
 (S.demo?input('镜像地址','image','nginx:alpine'):pick('已批准的镜像','image',S.images.map(x=>[x,x])))+integer('容器内HTTP端口','port',80,1,65535))+
 placementFields(false)+pick('目标集群','cluster',clusters.map(c=>[c.id,c.name+' · '+row(S.tenants,c.tenant).name]))+'<div id="placement"></div>'+
 pair(integer('CPU（核）','cpu',4,1),integer('内存（GB）','ram',8,1))+
 note(S.demo?'此操作仅模拟资源分配，不会启动真实容器。':'请确认工作节点已配置可信访问地址和镜像白名单。'),
 b=>change('deploy',{...b,accelerator:b.accelerator==='auto'?'':b.accelerator,kind:lab?'lab':'app'}),'确认部署');
 const draw=()=>{
  const nodes=S.nodes.filter(n=>n.cluster===f.elements.cluster.value&&n.online&&!n.drain&&n.kind!=='Kubernetes'&&(S.demo||n.runtime));
  const models=[...new Set(nodes.filter(n=>n.count&&(S.demo||n.nvidia)).map(n=>n.model))];
  const gpu=f.elements.gpu?.value??(lab?1:0);
  $('#placement').innerHTML=pair(pick('加速卡型号','accelerator',[['auto','自动选择'],...models.map(k=>[k,k])],f.elements.accelerator?.value),integer('GPU（张）','gpu',gpu,0,128))+'<div id="placeHint" aria-live="polite"></div>';
  const checkCapacity=()=>{
   const type=f.elements.accelerator.value;
   const pool=nodes.filter(n=>type==='auto'||n.model===type);
   const free=Math.max(0,...pool.map(n=>S.demo||n.nvidia?n.count-reserved(n):0));
   const ok=pool.length>0&&+f.elements.gpu.value<=free;
   $('#placeHint').innerHTML='<div class="capacity '+(ok?'':'unavailable')+'">'+(pool.length?pool.length+' 个可用节点，单机最多可分配 '+free+' 张整卡'+(ok?'':'，请减少卡数或切换集群。'):'没有在线且可调度的节点，请切换集群或检查节点状态。')+'</div>';
   f.querySelector('[type=submit]').disabled=!ok;
  };
  f.elements.gpu.oninput=f.elements.accelerator.onchange=checkCapacity;checkCapacity();
 };
 const reserved=n=>Array.from({length:n.count},(_,i)=>i).filter(i=>n.cards?.[i]?.mig||reservedAt(n,i).length).length;
 modal.classList.add('deployment');if(template)f.elements.image.value=template;
 f.elements.cluster.onchange=draw;draw();
}
function userForm(){
 const f=pop('创建账号',pair(input('用户姓名','name'),input('登录账号','account'))+pair(pick('权限角色','role',Object.entries(S.roles),'user'),pick('认证方式','auth',[['local','本地密码'],...(S.sso?[['sso','单点登录']]:[])]))+'<div id="assign"></div><div id="pwd"></div>',b=>change('user',{...b,provider:b.provider==='general'?'':b.provider}));
 const draw=()=>{
 const user=['operator','user'].includes(f.elements.role.value);
 $('#assign').innerHTML=user?pair(tenantField('',true),pick('部门','dept',[])):'';
 if(user){
  const deps=()=>f.elements.dept.innerHTML=options(pairs(S.depts.filter(d=>d.tenant===f.elements.tenant.value)));
  f.elements.tenant.onchange=deps;deps();
 }
 $('#pwd').innerHTML=f.elements.auth.value==='local'?input('初始密码（至少12位）','pw','','password','minlength="12" autocomplete="new-password"'):pick('认证源','provider',[['general','通用可信代理'],...S.providers.filter(p=>p.enabled).map(p=>[p.protocol,p.name])])+note('登录账号必须与可信身份代理传递的账号一致。');
 };
 f.elements.role.onchange=f.elements.auth.onchange=draw;draw();
}
function nodeSettings(id){
 const n=row(S.nodes,id);
 pop(n.name,detail([['所属租户',tenantName(n.tenant)],['集群',modelName(n.cluster)],['接入类型',esc(n.kind)],['主机',esc(n.host)],['加速卡',n.count?esc(n.model)+' × '+n.count:'未检测到支持的加速卡'],...(!n.sim&&n.kind!=='Kubernetes'?[['NVIDIA驱动',esc(n.driver||'未检测到')],['Docker服务',n.runtime?'已连接':'不可用或只读'],['NVIDIA运行时',n.toolkit?'已注册':'未检测到，需执行GPU容器自检']]:[]),['单卡显存',n.vram?n.vram+'GB':'—'],['CPU / 内存',n.cpu?n.cpu+'核 / '+(n.totalMiB?fmt(n.totalMiB/1024):n.ram)+'GiB':'—'],...(n.local?[['本机系统',esc(n.platform||'—')],['处理器',esc(n.processor||'—')],['CPU利用率',n.online?statNum(n.cpuUsage,'%'):'—']]:[]),['GPU利用率',n.online?statNum(n.util,'%'):'—'],['显存使用率',n.online?statNum(n.mem,'%'):'—'],['最近心跳',n.sim?'模拟节点':n.seen?stamp(n.seen):'尚未连接'],['调度能力',n.kind==='Kubernetes'?'只读':n.sim?'模拟调度':n.local&&!n.execution?'只读采集，需要调度时使用 --docker 启动':n.runtime?n.nvidia?(n.cards?.some(c=>c.mig)?'NVIDIA分区及非MIG整卡、CPU':'NVIDIA整卡与CPU'):'CPU容器':'Docker不可用']])+
 (n.members?table(['成员节点','加速卡','数量','状态'],n.members.map(m=>[esc(m.host),esc(m.model),m.count,status(m.ready?'ready':'offline')])):'')+
 (admin()&&!n.local?`<div class="actions">${!S.demo?btn('轮换接入凭据','rotate','','',id):''}${btn('移除节点','removeNode','','red',id)}</div>`:''));
}
function clusterInfo(id){
 const c=row(S.clusters,id);
 pop(c.name,note(tenantName(c.tenant)+' · '+esc(c.type)+'集群')+nodeTable(S.nodes.filter(n=>n.cluster===id))+
 (manage()?`<div class="actions">${btn('编辑集群','cluster','','primary',id)}${btn('删除集群','deleteCluster','','red',id)}</div>`:''),null,'',true);
}
function jobInfo(id){
 const j=row(S.jobs,id);
 pop(j.name,detail([['租户',tenantName(j.tenant)],['集群',modelName(j.cluster)],[j.ranks?.length>1?'主节点':'工作节点',esc(row(S.nodes,j.node).name)],['状态',status(j.status)],['容器镜像',esc(j.image)],['调度策略',j.plan?'指定节点':({pack:'紧凑优先',balanced:'负载均衡',spread:'分散优先'})[j.placement||'pack']],...deploymentDetails(j),...(j.model?[['模型',esc(j.model)],['类型',kinds[j.task||'chat'].name],['计费单价',priceText(j)]]:[]),['资源',gpuText(j)+' · '+(j.ranks?.length>1?'每机':'')+j.cpu+'核 · '+j.ram+'GB'],[j.ranks?.length>1?'主节点设备编号':'设备编号',j.status!=='stopped'&&j.slots.length?j.slots.join(', '):'—'],['容器端口',j.port],['创建时间',stamp(j.created)]])+
 (manage()&&!S.demo&&j.kind==='model'?'<section id="runtimePanel" data-job="'+esc(id)+'">'+runtimeView(j,S.nodes)+'</section>':'')+
 (j.error?note(esc(j.error)):'')+(S.demo?note('模拟工作负载，未启动真实容器。'):'')+'<div class="actions">'+jobActions(j,true)+(manage()&&j.kind==='model'?link('修改单价','price',id):'')+'</div>');
}
function billInfo(id){
 const l=row(workspace.current()?.rows??S.ledger,id);
 if(l.rate!=null)return pop('计量明细',detail([['模型服务',esc(l.model)],['计量时间',stamp(l.time)],['模型类型',kinds[l.task].name],['按次计费',l.requests+'次 × ¥'+(l.rate/100).toFixed(2)],['合计','¥'+cash(l.amount,8)],['来源',esc(l.source)]]));
 pop('计量明细',detail([['流水号',esc(l.id)],...(l.route?[['网关路由',esc(l.route)+' · '+policyText[l.policy]],['请求ID',esc(l.requestId)]]:[]),['计量时间',stamp(l.time)],['模型服务',esc(l.model)],...(l.provider?[['外部服务商',esc(cloudLabel(l.provider))],['上游模型ID',esc(l.upstream)]]:[]),['调用次数',l.requests],['输入费用',fmt(l.input)+' × '+l.ip/100+' ÷ 100万 = ¥'+cash(l.input*l.ip,8)],['输出费用',fmt(l.output)+' × '+l.op/100+' ÷ 100万 = ¥'+cash(l.output*l.op,8)],['合计','¥'+cash(l.amount,8)],['记录来源',esc(l.source)]]));
}
function chat(id){
 const j=row(S.jobs,id);
 pop('模型调试 · '+j.name,note(S.demo?'演示调用会记录模拟用量，不会发起真实推理。':'本次调用将按当前服务单价计费。')+
 '<label>输入消息<textarea name="q" required maxlength="5000" placeholder="输入问题"></textarea></label><div id="reply"></div>',
 async b=>{const r=await api('chat',{job:id,q:b.q});$('#reply').innerHTML=reply(r);await reload()},'发送');
}
const reply=r=>`<div class="reply">${esc(r.content)}</div><small class="hint">输入${r.line.input}词元 · 输出${r.line.output}词元 · ¥${cash(r.line.amount,8)}</small>`;
document.addEventListener('submit',async e=>{
 if(e.target.id!=='ask')return;
 e.preventDefault();const f=e.target,ans=f.querySelector('#answer'),button=f.querySelector('button');
 const b={...Object.fromEntries(new FormData(f)),book:bookId};button.disabled=true;ans.textContent='检索中…';
 try{
  const r=await api(b.job?'chat':'search',b);
  ans.innerHTML=(b.job?reply(r):'')+((b.job?r.refs:r).map(x=>`<div class="ref"><strong>${esc(x.name)}</strong><p>${esc(x.content)}</p></div>`).join('')||note('未匹配到片段，请尝试其他关键词。'));
  if(b.job)await reload(false);
 }catch(err){ans.textContent=err.message}finally{button.disabled=false}
});
function help(){
 pop('UniGPU-Hub使用指南',`<div class="guide"><h3>1　准备资源</h3><p>系统管理员创建租户和部门，纳管容器节点、GPU工作站或只读Kubernetes集群。安全管理员创建账号并分配角色，审计管理员查看操作日志。</p>
 <h3>2　创建集群</h3><p>选择同一租户下的空闲节点。MaaS集群用于部署模型，GPU算力集群用于启动JupyterLab实例和Docker应用。</p>
 <h3>3　使用模型</h3><p>部署模型时选择整卡或vGPU。打开试验场，可对比最多3个同类型模型。对话模型还可用API密钥从外部调用。向知识库导入TXT或Markdown文档，可单独检索，也可选择同租户的模型回答。</p>
 <h3>4　管理网关</h3><p>使用公有云对话模型时，先到“运营管理 → 外部模型”选择服务商并填写模型ID、密钥和单价。测试通过后，创建路由对外提供服务。打开运营管理中的AI网关，创建虚拟模型路由，设置流量限制和月配额。进入测试页面连发请求后，可在调用记录中查看命中结果。</p><h3>5　核对用量</h3><p>在算力拓扑中点击节点查看逐卡负载。在用量与账单中查看趋势和排行，按时间、租户与模型筛选后可导出CSV。只有经管理端的模型请求计入账单。</p>
 <h3>6　真实部署</h3><p>Windows双击start.cmd，Linux执行bash start.sh。首次可勾选本机只读采集。需要在本机部署容器时用 --docker 参数重启。在其他机器上可用 --agent 接入。详见部署指南。</p></div>`);
}
async function logout(){
 await api('logout',{});modal.close();S=null;sessionStorage.signedOut='1';history.replaceState(null,'','/');await showLogin();
}
const confirmActions={removeNode:'移除节点并撤销接入凭据',deleteCluster:'删除集群并释放已纳管节点',stop:'停止该工作负载并释放算力。容器内部未持久化的文件将丢失',deleteJob:'删除该工作负载记录',deleteDoc:'从知识库移除文档',deleteBook:'删除知识库及其全部文档',revoke:'撤销该密钥，已有调用方将无法继续访问',rotate:'轮换节点凭据，原凭据将立即失效',toggleUser:'更改账号启用状态并使现有会话失效'};
async function act(a,id){
 if(S?.shell&&!['prev','next','resetBill','dateSpan','meter','pickModel','billInfo','export','refresh','resourcePrev','resourceNext','clearResource','theme','toggle','logout'].includes(a)&&!(a==='go'&&id!=='jobs'))await ensureFull();
 if(Object.hasOwn(extraActions,a))return extraActions[a](id);
 if(Object.hasOwn(confirmActions,a))return pop('确认操作',note(confirmActions[a]+'，是否继续？'),()=>change(a,{id,book:bookId}),'确认');
 if(['quota','tenant','dept','price','password','book','doc','key'].includes(a))return basic(a,id);
 if(['drain','start'].includes(a))return change(a,{id});
 switch(a){
 case 'go':if(id==='jobs')pop('运行中负载',table(['名称','所属集群','操作'],scoped(S.jobs).filter(active).map(j=>[esc(j.name),modelName(j.cluster),link('详情','jobInfo',j.id)])));else go(id);break;
 case 'retry':return init();
 case 'toggle':document.body.classList.toggle(isMobile()?'mobile':'compact');break;
 case 'close':modal.close();break;
 case 'refresh':if(page==='repository'&&libraryTab==='scope')return searchScope(1);await reload(true,true);toast('数据已刷新');break;
 case 'range':range=+id;renderContent();break;
 case 'node':nodeForm();break;
 case 'nodeInfo':deviceView(id);break;
 case 'nodeSettings':nodeSettings(id);break;
 case 'cluster':clusterForm(id);break;
 case 'clusterInfo':clusterInfo(id);break;
 case 'deploy':deployForm();break;
 case 'template':deployForm(id);break;
 case 'jobInfo':jobInfo(id);break;
 case 'localRoute':{
  const j=row(S.jobs,id);
  if(!manage()||j.kind!=='model'||!active(j)||(j.task&&j.task!=='chat'))return toast('请先选择在线的对话服务',true);
  routeForm('',j);break;
 }
 case 'routeKey':{
  const route=scoped(S.routes).find(r=>r.id===id&&r.enabled);
  if(!route||!manage())return toast('当前范围内没有可用路由',true);
  basic('key','',route);break;
 }
 case 'billInfo':billInfo(id);break;
 case 'user':userForm();break;
 case 'editTenant':return editOrganization('tenants',id);
 case 'editDept':return editOrganization('depts',id);
 case 'editUser':return editOrganization('users',id);
 case 'deleteTenant':return deleteOrganization('tenants',id);
 case 'deleteDept':return deleteOrganization('depts',id);
 case 'deleteUser':return deleteOrganization('users',id);
 case 'chat':chat(id);break;
 case 'bookInfo':modal.close();if(page!=='books'){history.pushState(null,'','#books');page='books'}bookId=id;render();break;
 case 'backBooks':bookId='';renderContent();break;
 case 'open':{
  if(S.demo)return pop('演示环境',note('此实例没有启动实际容器。请用live模式接入Docker节点，在实例运行后通过此入口访问。')+btn('查看接入说明','help','help'));
  const win=window.open('about:blank','_blank');if(win)win.opener=null;
  try{const r=await api('open',{id});if(win)win.location.replace(r.url);else location.assign(r.url)}catch(e){win?.close();throw e}break;
 }
 case 'search':workspace.search();break;
 case 'profile':pop(S.me.name,detail([['账号',esc(S.me.account)],['角色',esc(S.roles[S.me.role])],['所属租户',tenantName(S.me.tenant)]])+
 (S.demo?'<h3>切换演示账号</h3>'+info.accounts.filter(x=>x.account!==S.me.account).map(x=>btn(esc(x.name)+' · '+esc(S.roles[x.role]),'switch','','result',x.account)).join(''):'')+
 '<div class="actions">'+btn('账户设置','go','settings','','settings')+btn('退出登录','logout','log','red')+'</div>');break;
 case 'logout':return logout();
 case 'sso':await api('sso',{});return init();
 case 'switch':await api('login',{account:id,pw:info.accounts.find(a=>a.account===id)?.demoPassword});modal.close();history.replaceState(null,'','/');return init();
 case 'mode':pop('本机演示环境',note('本环境使用独立的演示数据库。资源、趋势、推理回复与用量均为示例。新增记录会保存在本机，切换至live模式后不会带入真实环境。')+btn('查看使用指南','help','help'));break;
 case 'alerts':pop('资源通知',scoped(S.nodes).filter(n=>!n.online).map(n=>btn(tag(n.seen||n.sim?'节点离线':'尚未接入','orange')+esc(n.name),'nodeInfo','','result',n.id)).join('')+scoped(S.jobs).filter(j=>j.status==='failed').map(j=>btn(tag('部署失败','orange')+esc(j.name),'jobInfo','','result',j.id)).join('')||blank('当前没有资源告警'));break;
 case 'help':help();break;
 case 'export':location.href='/api/export?'+new URLSearchParams({...billFilter,tenant:scope});break;
 case 'copy':try{await navigator.clipboard.writeText($('#copytext').innerText);const b=$('[data-do="copy"]');b.textContent='已复制'}catch{const r=document.createRange();r.selectNodeContents($('#copytext'));getSelection().removeAllRanges();getSelection().addRange(r);$('#form .error').textContent='已选中，请按Ctrl+C复制'}break;
 case 'example':pop('调用示例','<pre id="copytext">'+esc(`curl ${location.origin}/v1/chat/completions \\\n -H "Authorization: Bearer $UNIGPU_API_KEY" \\\n -H "Content-Type: application/json" \\\n -d '${JSON.stringify({model:scoped(S.routes).find(r=>r.enabled)?.name||scoped(S.jobs).find(j=>j.kind==='model'&&!S.managedTenants.includes(j.tenant)&&(!j.task||j.task==='chat'))?.name||'虚拟模型名',messages:[{role:'user',content:'你好'}],stream:false})}'`)+'</pre>'+btn('复制','copy','copy')+note('将环境变量UNIGPU_API_KEY设为已创建的密钥，model填写同租户已启用的虚拟模型名。未开通网关的租户仍使用原服务名。'));break;
 case 'tab':orgTab=id;keyword='';renderContent();break;
 case 'prev':pageIndex--;renderContent();break;
 case 'next':pageIndex++;renderContent();break;
 case 'resetBill':billFilter={};pageIndex=1;renderContent();break;
 }
}
document.addEventListener('click',async e=>{
 const t=e.target.closest('[data-do]');if(!t||t.disabled)return;
 try{await act(t.dataset.do,t.dataset.id||'')}catch(err){if(modal.open)$('#form .error').textContent=err.message;else toast(err.message,true)}
});
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='scope'&&agentStudio.switchScope(t))return;
 if(t.id==='scope'){workspace.reset();scope=t.value;if(scope&&scope!==studio?.tenant)resetLab(studio?.type);topCluster='';pageIndex=1;facet='';billFilter={};render()}
 if(t.id==='facet'){pageIndex=1;facet=t.value;renderContent()}
 if(t.dataset.bound){billFilter[t.dataset.bound]=t.value;pageIndex=1;renderContent()}
});
document.addEventListener('input',e=>{
 if(e.target.id==='filter'&&!e.isComposing){
  keyword=e.target.value;pageIndex=1;clearTimeout(delay);
  delay=setTimeout(()=>{if(!$('#filter'))return;const cursor=$('#filter').selectionStart;renderContent();$('#filter')?.focus();$('#filter')?.setSelectionRange(cursor,cursor)},180);
 }
});
document.addEventListener('keydown',e=>{if(S&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!modal.open){e.preventDefault();workspace.closeMenu();if(S.shell)act('search').catch(e=>toast(e.message,true));else workspace.search()}});
// Only dismiss on a complete backdrop click, not when dragging out of a field.
let onBackdrop=false;
const outsideDrawer=e=>e.target===modal&&e.clientX<modal.getBoundingClientRect().left;
modal.addEventListener('pointerdown',e=>{onBackdrop=outsideDrawer(e)});
modal.addEventListener('click',e=>{
 if(onBackdrop&&outsideDrawer(e))modal.close();
 onBackdrop=false;
});
setInterval(async()=>{if(S&&!S.demo&&!document.hidden&&!modal.open&&!keyword&&['home','nodes','clusters','topology','model','engines','app','lab','gateway'].includes(page)&&!refreshing&&!workspace.busy()&&!$('#filter:focus, #content select:focus, #content input:focus')){
 refreshing=true;try{await reload(true,true)}catch{}finally{refreshing=false}
}},20000);
init();
