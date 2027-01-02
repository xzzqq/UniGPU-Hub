'use strict';
// Each step points at an existing control. Only the user submits forms.
const taskGuide=(()=>{
 let expanded=false,task='',position=0,created='',reveal=false;
 const step=(page,title,text,target,form='')=>({page,title,text,target,form});
 const head=action=>'#heading [data-do="'+action+'"]';
 const locate=action=>'#content [data-do="'+action+'"]'+
  (created&&['jobInfo','open','routeTest'].includes(action)?'[data-id="'+created+'"]':'');
 function tasks(){
  const adminAccess=admin(),canManage=manage();
  const node=step('nodes','确认工作节点在线',adminAccess?
   '已有在线的Docker节点或GPU工作站可直接继续。新节点请点「纳管节点」，按提示接入并等待上线。Kubernetes节点仅用于查看。':
   '确认目标租户有在线的Docker节点或GPU工作站。如没有可调度节点，请联系系统管理员接入。',adminAccess?head('node'):'#content .scroll','纳管节点');
  const cluster=type=>{
   const label=type==='GPU'?'GPU算力集群':'MaaS集群';
   const has=scoped(S.clusters).find(c=>c.type===type);
   return step('clusters','准备'+label,(has?'已有'+label+'，可点集群名称核对租户和在线节点。':'当前范围内没有'+label+'。')+
    (canManage?'需要新建时点「创建集群」，选择「'+label+'」，勾选同租户的空闲节点。':'如需新建，请联系租户管理员。'),
    has?'#content [data-do="clusterInfo"][data-id="'+has.id+'"]':canManage?head('cluster'):'#content .scroll','创建集群');
  };
  const checkJob=(kind)=>step(kind,'检查运行状态','找到刚才创建的'+pages[kind]+'，点击「详情」核对工作节点与资源。等状态变为「运行中」再继续。若部署失败，请先查看错误信息。',locate('jobInfo'));
  const testModel=step('play','在试验场验证','选好租户和模型类型，在下拉框中选择已运行的模型。填入示例或自己的问题，点击发送并检查返回结果。','[data-comparison]');
  const items={
   model:['部署模型','从模型入库到试验场验证','model',[
    node,cluster('MaaS'),
    step('repository','准备模型文件','点击「按ID同步」，填写ModelScope模型ID和版本，核对清单后确认同步。也可用「上传模型」导入本地文件。等版本就绪后继续。',head('repoDirect')),
    step('engines','选择推理引擎','点击「拉取镜像」，选择MaaS集群里的节点、引擎及版本，等待镜像就绪。已有兼容镜像可以跳过。',head('engineNew'),'拉取'),
    step('model','配置并部署模型','点击「部署模型」，选择集群、模型版本和推理引擎，核对自动生成的服务名。按需选择整卡或vGPU，展开「主机资源」「引擎启动参数」和「计费单价」可修改默认值。',head('deploy'),'部署模型服务'),
    checkJob('model'),testModel]],
   app:['部署Docker应用','用镜像发布Web服务','app',[
    cluster('GPU'),
    step('app','填写镜像和端口','点击「部署应用」或选择应用模板。填写应用名称，选择已批准的镜像，端口填写容器内的HTTP监听端口。例如Nginx默认使用80。',head('deploy'),'部署Docker应用'),
    checkJob('app'),
    step('app','访问应用','在刚部署的应用行点击「访问」。若打不开，核对容器内HTTP端口、工作节点地址和访问网络。',locate('open'))]],
   cluster:['查看集群与单卡','核对节点、卡型和GPU使用率','topology',[
    step('clusters','查看集群概况','查看在线节点、已分配卡数和GPU利用率。点击集群名称查看所属的服务器，关闭详情后继续。',locate('clusterInfo')),
    step('topology','浏览三维拓扑','点「集群视图」，点击集群聚焦。拖动旋转、滚轮缩放，切换占用状态、GPU利用率和显存使用率。','.mapSwitch [data-id="fleet"]'),
    step('nodes','查看每张卡的负载','点目标节点名称或「详情」，逐卡检查型号、利用率、显存和占用服务。也可以在三维拓扑中直接点击卡片。',locate('nodeInfo'))]],
   lab:['创建容器实例','分配算力并进入JupyterLab','lab',[
    cluster('GPU'),
    step('lab','配置开发环境','点击「新建实例」，填写实例名并选择GPU算力集群。按需分配卡型、GPU张数、CPU和内存，确认资源足够后再部署。',head('deploy'),'新建容器实例'),
    checkJob('lab'),
    step('lab','进入JupyterLab','在实例行点击「进入JupyterLab」。将代码和数据保存到持久化目录 /home/jovyan/work，避免停止实例后丢失。',locate('open'))]],
   gateway:['发布模型API','创建路由、测试并授权密钥','gateway',[
    step('model','确认有可用的对话模型','检查模型服务是否运行，也可以使用已启用的外部对话模型。请记住模型所属租户。',locate('jobInfo')),
    step('gateway','新建模型路由','点击「新建路由」，选择相同租户和虚拟模型名。也可从模型服务行的「更多」创建路由，自动带入模型。首次可选直连并勾选一个模型，按需配置限流与配额。',head('routeNew'),'新建'),
    step('gateway','验证目标模型','在路由列表找到刚建立的路由，点击「测试」，提交简短问题，核对命中的上游和返回结果。',locate('routeTest')),
    step('keys','签发API密钥','点击「创建密钥」，选择相同租户和「指定模型」，只勾选所需路由。创建后立即妥善保存密钥。',head('key'),'创建API密钥'),
    step('gateway','获取调用示例','点「接入指南」，使用刚创建的密钥和虚拟模型名发起调用。在调用记录中核对请求结果。',head('routeGuide'))]],
   play:['测试已部署模型','选择模型并发送测试请求','play',[testModel,
    step('play','比较模型回复','选择同一类型的多个在线模型，提交同一个输入，比较各个模型的结果。最多可同时对比3个模型。','#composer')]],
   workflow:['编排工作流','拖放节点、试运行并关联智能体','cluster',[
    step('workflow','新建或选择工作流','从空白画布、条件分支或知识问答模板开始。也可以直接使用首次进入时的示例。',head('wfNew'),'新建工作流'),
    step('workflow','拖放与连线','从左侧拖入节点，拖动节点右侧圆点连到下一步。点击节点可在右侧配置条件、模型和输入输出。','.wfBoard'),
    step('workflow','检查执行路径','点击「试运行」。对示例分别输入「申请GPU」和「你好」，查看高亮路径和每步输出。','[data-wf="test"]'),
    step('workflow','发布工作流','点击「发布」生成独立版本。保存草稿不会变更智能体正在使用的版本。','[data-wf="publish"]'),
    step('agents','关联并调试','选择相同租户的智能体和刚发布的工作流版本，测试对话，保存草稿。在线应用还需重新发布。','#agentWorkflow')]],
   agents:['开发智能体','关联知识与工具，调试并发布','agents',[
    step('agents','选择起始模板','点击「新建智能体」，选择租户、起始模板并填写名称。也可以从已有的草稿继续编辑。',head('agentNew'),'新建智能体'),
    step('agents','配置对话模型','选择本租户的对话模型，设置角色和回答要求。在「模型与会话参数」中修改温度、输出上限和记忆轮数。','[data-ag="model"]'),
    step('agents','关联知识与工具','选择知识库、Skills、MCP工具或数据库。可先选平台资源台账，配置「每轮查询」后试问租户GPU总数。','.agResources'),
    step('agents','对话测试','发送问题，展开「执行详情」查看引用文档、实际工具结果、延迟与词元用量。演示环境仅模拟回复。','#agentQuestion'),
    step('agents','保存或发布','点击「发布版本」，选择渠道与访问范围。发布后在「应用中心 → 发布管理」获取链接、密钥或嵌入代码，在「应用广场」试用。','[data-do="agentPublish"]')]],
   bill:['查询与导出账单','筛选时间、核对用量与费用','bill',[
    step('bill','选择统计范围','设置时间范围，按需筛选租户和模型，查看用量趋势与费用明细。','#content [data-bound]'),
    step('bill','导出明细','确认筛选条件后，点击「导出账单」下载CSV文件。',head('export'))]],
   users:['创建用户','选择角色、租户与认证方式','org',[
    step('org','添加账号','在「用户管理」中点击「创建账号」，填写姓名和登录账号，选择角色、认证方式及所属组织。',head('user'),'创建账号'),
    step('org','核对账号状态','确认账号、所属租户、部门与权限角色。检查启用状态和认证方式。','#content .tabs')]],
   sso:['配置单点登录','设置组织的身份认证入口','key',[
    step('settings','选择认证协议','在单点登录列表找到组织使用的协议，点击「配置」。实际环境需事先配置受信身份代理。',locate('providerForm')),
    step('org','绑定用户','在「用户管理」中为新账号选择单点登录和对应认证源，使用组织账号验证登录。',head('user'),'创建账号')]],
   audit:['查找审计记录','按账号、操作或对象定位事件','audit',[
    step('audit','筛选操作记录','输入操作账号、事件或对象名称，筛选最近的操作记录。','#filter'),
    step('audit','核对操作详情','按时间顺序检查操作账号、事件和目标对象，清空搜索框可恢复全部记录。','#content .scroll')]]
  };
  const keys=S.me.role==='security'?['users','sso']:S.me.role==='audit'?['audit']:
   canManage?['model','app','cluster','lab','agents','workflow','gateway','bill']:['cluster','lab','app','play','agents','workflow','bill'];
  return Object.fromEntries(keys.filter(k=>items[k][3].every(s=>allowed(s.page))).map(k=>[k,items[k]]));
 }
 const compass='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9.2"/><path d="m16.7 7.3-2.9 6.5-6.5 2.9 2.9-6.5z" stroke-linejoin="round"/><circle cx="12" cy="12" r=".75" fill="currentColor"/></svg>';
 const control=(cmd,label,html,cls='')=>'<button type="button" class="'+cls+'" data-guide="'+cmd+'" aria-label="'+label+'">'+html+'</button>';
 const action=(cmd,label,cls='')=>control(cmd,label,label,cls);
 const mark=(target)=>target?.classList.add('guideFocus');
 function clear(){
  document.querySelectorAll('.guideFocus').forEach(el=>el.classList.remove('guideFocus'));
 }
 function reset(){task='';position=0;expanded=false;created='';reveal=false}
 function submitted(action,values,result){
  if(!expanded||!task||!result.id)return;
  const steps=tasks()[task]?.[3],current=steps?.[position];
  if(!current||current.page!==page)return;
  if(action==='deploy'&&task===values.kind&&current.target===head('deploy')||
     action==='route'&&task==='gateway'&&current.target===head('routeNew')){
   created=result.id;
   position++;
   reveal=true;
  }
 }
 function positionGuide(root,target,scroll){
  if(!target?.isConnected||!root.isConnected||!expanded||!target.classList.contains('guideFocus'))return;
  if(scroll){
   target.scrollIntoView({block:'nearest',inline:'nearest'});
   const menu=$('nav .guideFocus');
   if(menu&&!isMobile())menu.scrollIntoView({block:'nearest'});
  }
  const rect=target.getBoundingClientRect(),box=root.getBoundingClientRect();
  if(rect.right>box.left-12&&rect.bottom>box.top-12){
   if(innerWidth>840&&rect.left>innerWidth-box.right+box.width+$('aside').offsetWidth+44){
    root.classList.add('guideLeft');
   }else if(scroll){
    window.scrollBy(0,Math.max(0,Math.min(rect.top-88,rect.bottom-box.top+20)));
   }
  }
 }
 function draw(focus=false){
  const root=$('#taskGuide');
  if(!root||!S)return;
  clear();
  root.classList.remove('guideLeft');
  const all=expanded?tasks():{},item=all[task];
  if(expanded&&task&&!item){reset();expanded=true}
  const launch=task?'继续向导':'操作向导';
  const old=root.contains(document.activeElement)?document.activeElement.dataset.guide:'';
  if(!expanded){
   root.innerHTML=control('show',launch,compass+'<span>'+launch+'</span>','guideLaunch');
  }else{
   let body='';
   const title=item?item[0]:'操作向导';
   const top='<div class="guideTop">'+(item?control('list','返回全部任务',icon('back'),'guideIcon'):compass)+'<strong>'+title+'</strong>'+control('hide','收起向导',icon('close'),'guideIcon')+'</div>';
   if(!item){
    body='<div class="guideList"><div class="guideIntro">选择任务，跟着提示一步步操作</div>'+
     Object.entries(all).map(([k,[name,desc,g,steps]])=>control('start-'+k,name,'<i>'+icon(g,19)+'</i><span><b>'+name+'</b><small>'+desc+'</small></span><small>'+steps.length+'步</small>'+icon('right',15),'guideRow')).join('')+'</div>';
   }else{
    const steps=item[3],s=steps[position],here=page===s.page;
    const hit=here&&$(s.target);
    const path=groups.find(([,ids])=>ids.includes(s.page))[0]+' / '+pages[s.page];
    const tip=!here?'已离开当前步骤，点击下方按钮返回。':
     !hit&&['app','lab','model'].includes(page)?'未找到对应操作，请确认已部署、运行状态和筛选条件。':
     !hit&&page==='play'?'当前没有可测试的模型，请先确认租户和服务状态。':
     !hit&&page==='clusters'?'还没有可见的集群，请先确认租户或联系管理员。':
     !hit&&page==='nodes'?'当前范围没有节点，请联系管理员接入。':
     !hit&&page==='gateway'?'请切到路由列表，确认目标路由已启用。':'';
    body='<div class="guideStep" aria-live="polite"><div class="guideTrail"><span>'+path+'</span><b>'+(position+1)+' / '+steps.length+'</b></div><div class="guideTrack">'+
     steps.map((v,i)=>control('step-'+i,'第'+(i+1)+'步 '+v.title,'<span title="'+esc(v.title)+'"></span>',i<=position?'filled':'')).join('')+'</div><h3>'+s.title+'</h3><p>'+s.text+'</p>'+
     (tip?'<div class="guideNote">'+tip+'</div>':'')+
     (S.demo&&['model','lab','app','gateway','play'].includes(task)?'<small>演示环境仅模拟运行结果</small>':'')+
     '</div><div class="guideFoot">'+action('list','全部任务','guideText')+
     (position?action('prev','上一步'):'')+(!here?action('resume','返回'+pages[s.page],'guidePrimary'):position===steps.length-1?action('finish','结束指引','guidePrimary'):action('next','下一步','guidePrimary'))+'</div>';
    if(here){
     const target=hit||$('#heading h1');
     mark(target);
     const scroll=focus||reveal;
     reveal=false;
     requestAnimationFrame(()=>positionGuide(root,target,scroll));
     mark($('nav a[href="#'+page+'"]'));
    }
   }
   root.innerHTML='<section class="guideBox" aria-label="操作向导">'+top+body+'</section>';
  }
  root.onclick=e=>{
   const b=e.target.closest('[data-guide]');
   if(!b)return;
   const [cmd,arg]=b.dataset.guide.split('-');
   if(cmd==='show'||cmd==='hide'){expanded=cmd==='show';return draw(true)}
   if(cmd==='finish'||cmd==='list'){reset();expanded=cmd==='list';return draw(true)}
   if(cmd==='start'){task=arg;position=0;created=''}
   if(cmd==='step')position=Number(arg);
   if(cmd==='prev')position--;
   if(cmd==='next')position++;
   const next=all[task][3][position];
   reveal=true;
   const refresh=(next.page==='gateway'&&gatewayTab!=='list')||(next.page==='topology'&&mapType!=='fleet');
   if(next.page==='gateway')gatewayTab='list';
   if(next.page==='topology')mapType='fleet';
   if(page!==next.page)go(next.page);
   else if(refresh)renderContent();
   else draw(true);
  };
  if(focus||old){
   const button=(!focus&&root.querySelector('[data-guide="'+old+'"]'))||root.querySelector('.guidePrimary,.guideRow,.guideLaunch');
   button?.focus({preventScroll:true});
  }
 }
 function hint(title){
  if(!expanded||!task||!S)return '';
  const s=tasks()[task]?.[3][position];
  if(!s?.form||page!==s.page||!title.startsWith(s.form))return '';
  return '<div class="guideTip">'+compass+'<div><strong>第'+(position+1)+'步 · '+s.title+'</strong><p>'+s.text+'</p></div></div>';
 }
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&expanded&&!modal.open){expanded=false;draw(true)}
 });
 return {draw,reset,hint,submitted};
})();
