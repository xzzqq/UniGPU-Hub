'use strict';
const appCenter=(()=>{
 const channelNames={gallery:'应用广场',web:'Web应用',api:'API服务',embed:'网站嵌入',mcp:'MCP服务'};
 const scopes={self:'仅自己',users:'指定用户',depts:'指定部门',tenant:'当前租户',public:'公开访问'};
 const base=()=>S.offline?'http://127.0.0.1:8787':location.origin;
 const mine=()=>scoped(S.agents);
 const label=(text,inner)=>'<label>'+text+inner+'</label>';
 const checkBox=(key,value,checked,caption)=>'<label class="acChoice"><input type="checkbox" name="'+key+'" value="'+esc(value)+'" '+(checked?'checked':'')+'>'+esc(caption)+'</label>';
 const call=b=>api('apps/manage',b);
 const chan=r=>r.channels.map(k=>channelNames[k]).join(' · ');
 const appState=a=>a.release?.enabled?tag('已上线 v'+a.version,'green'):tag(a.release?'已下架':a.version?'个人快照':'草稿');
 const bar=(text,buttons='')=>'<div class="acBar"><span>'+text+'</span><div>'+buttons+'</div></div>';
 const noApps=()=>panel('',blank('还没有智能体，先创建并保存一份草稿。')+bar('',btn('前往智能体管理','go','agents','primary','agents')));
 function publish(c,a,commit){
  const r=a.release||{channels:['gallery','web'],scope:'self',targets:[]};
  const channels=Object.entries(channelNames).map(([k,name])=>checkBox('channels',k,r.channels.includes(k),name)).join('');
  const f=pop('发布应用 · '+c.name,
   note('发布至 '+tenantName(c.tenant)+' · v'+((a.version||0)+1)+'。'+(a.release?'再次发布会替换在线版本并撤销原有应用密钥。':'发布后可在应用中心查看渠道与使用记录。'))+
   label('应用简介','<textarea name="description" maxlength="200" rows="2" placeholder="描述应用能解决的问题">'+esc(r.description||'')+'</textarea>')+
   '<b>发布渠道</b><div class="acChoices">'+channels+'</div>'+
   pair(pick('访问范围','audience',Object.entries(scopes).filter(([k])=>admin()||k!=='public'),r.scope),integer('应用限速（请求/分钟）','rpm',r.rpm||30,1,600))+
   '<div id="acTargets"></div><div id="acOrigin">'+label('嵌入网站来源（留空仅限同源）','<input name="origin" value="'+esc(r.origin)+'" placeholder="https://portal.example.com">')+'</div>'+
   note('所有渠道共用访问范围。API与MCP始终需要专用密钥。公开的Web与嵌入页面允许匿名提问，费用计入发布者。请检查知识库、工具和外部模型的数据权限。')+
   '<label class="acChoice"><input type="checkbox" name="approve" required>确认授权所选受众使用应用及其关联数据和服务</label>',
   async(b,form)=>{
    const d=new FormData(form),channels=d.getAll('channels');
    if(!channels.length)throw Error('至少选择一个发布渠道');
    await commit({scope:b.audience,channels,targets:d.getAll('targets'),origin:b.audience==='public'?b.origin.trim():'',description:b.description.trim(),rpm:+b.rpm,approve:!!b.approve});
   },'确认发布',true);
  function targets(){
   const k=f.elements.audience.value;
   const list=k==='users'?S.appUsers:k==='depts'?S.depts:null;
   $('#acTargets').innerHTML=list?'<div class="acChoices">'+(list.filter(x=>x.tenant===c.tenant).map(x=>checkBox('targets',x.id,r.targets.includes(x.id),x.name+' · '+x.id.slice(-5))).join('')||'当前租户没有可选对象')+'</div>':'';
  }
  function origin(){$('#acOrigin').hidden=!(f.elements.audience.value==='public'&&new FormData(f).getAll('channels').includes('embed'))}
  f.onchange=e=>{if(e.target.name==='audience')targets();origin()};targets();origin();
 }
 function access(id){
  const a=row(S.apps,id);
  if(!a.id)return toast('应用不可用，请刷新后重试',true);
  const web=base()+'/apps/'+id,frame=base()+'/embed/'+id;
  const embed='<iframe title="智能体对话" src="'+frame+'" width="100%" height="640" style="border:0"></iframe>';
  const widget='<details style="position:fixed;bottom:24px;right:24px;z-index:9999;background:white;box-shadow:0 6px 24px #2343;border-radius:14px;padding:12px"><summary style="cursor:pointer">在线助手</summary>'+embed.replace('width="100%" height="640"','width="360" height="520"')+'</details>';
  const path=base()+'/api/apps/'+id+'/';
  const curl='curl '+path+'api -H "Authorization: Bearer $APP_KEY" -H "Content-Type: application/json" -d \''+JSON.stringify({q:'你好',...(a.remote?{confirmed:true}:{})})+'\'';
  const block=(title,text)=>'<div class="acBlock"><b>'+title+'</b><textarea readonly rows="'+(text.length>120?4:2)+'" aria-label="'+title+'">'+esc(text)+'</textarea>'+btn('复制','acCopy','copy','link',title)+'</div>';
  const keySection=k=>{
   const keys=S.appKeys.filter(x=>x.channel===k&&x.app===id);
   return '<div class="acKeys">'+bar(channelNames[k]+'专用密钥',S.tenants.some(t=>t.id===a.tenant)?btn('创建密钥','acIssue','key','',id+':'+k):'仅限所属租户领取')+
   keys.map(x=>bar(esc(x.prefix)+'… · '+(x.mine?'本人':'授权用户')+' · '+stamp(x.time),link('撤销','acRevoke',x.id,'red'))).join('')+'</div>';
  };
  const fragments={
   gallery:bar('应用广场 · '+scopes[a.scope],btn('开始对话','acChat','send','primary',id)),
   web:block('Web访问地址',web)+(S.offline?'':'<a class="acOpen" href="'+web+'" target="_blank" rel="noopener">在新窗口打开 ↗</a>'),
   embed:block('嵌入页面',embed)+block('悬浮聊天窗口',widget),
   api:block('API调用示例',curl)+keySection('api'),
   mcp:block('MCP地址',path+'mcp')+note('Streamable HTTP · Bearer认证 · 工具 ask_agent，参数 query 为问题文本。'+(a.remote?'需传 confirmed=true。':''))+keySection('mcp')
  };
  pop(a.name+' · v'+a.version+' 访问方式',note(S.offline?'离线版仅支持广场对话。地址和密钥为演示示例，请在服务端重新发布。':'API和MCP密钥仅显示一次。重新发布或下架将使原密钥失效。')+
   a.channels.map(k=>'<section class="acChannel">'+fragments[k]+'</section>').join('')+
   (a.own?btn('发布管理','go','upload','','releases'):''),null,'',true);
 }
 async function issue(value){
  const [id,channel]=value.split(':');
  const r=await call({op:'issue',id,channel});await reload();
  pop(channelNames[channel]+'密钥已创建',note(S.offline?'离线模拟密钥，不能用于外部调用。':'请立即复制保存，关闭后无法再次查看。请勿放在前端代码中。')+
   '<pre id="copytext">'+esc(r.secret)+'</pre>'+btn('复制','copy','copy')+btn('返回访问方式','acAccess','back','',id));
 }
 function chat(id){
  const a=row(S.apps,id),history=[];
  const f=pop(a.name+' · v'+a.version,'<div id="acThread" role="log" aria-live="polite"></div>'+
   (a.remote?'<label class="acChoice"><input type="checkbox" name="confirmed" required>允许本轮将相关数据发送到外部模型或MCP工具</label>':'')+
   '<textarea name="q" aria-label="应用问题" maxlength="5000" rows="3" required placeholder="输入问题，Enter发送"></textarea>'+
   note(S.demo?'模拟对话 · 使用演示数据':'按模型实际用量计费'),async b=>{
    const q=b.q.trim();if(!q)return;
    const t=f.elements.q;t.disabled=true;add('agAsk',q);
    try{
     const reply=await api('apps/'+id+'/gallery',{q,history,version:a.version,confirmed:!!b.confirmed});
     history.push({role:'user',content:q},{role:'assistant',content:reply.content.slice(0,32000)});
     if(history.length>20)history.splice(0,2);
     add('agReply',reply.content);t.value='';
     await reload(false);
    }finally{t.disabled=false;t.focus();if(f.elements.confirmed)f.elements.confirmed.checked=false}
   },'发送',true);
  const area=$('#acThread');
  function add(cls,text){
   const el=document.createElement('div');el.className=cls;el.textContent=text;area.appendChild(el);area.scrollTop=area.scrollHeight;
  }
  add('agReply',a.opening||'你好，请输入问题。');
  f.elements.q.focus();
  f.elements.q.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();f.requestSubmit()}};
 }
 function overview(){
  const gallery=page==='gallery';
  const list=gallery?scoped(S.apps).filter(a=>a.channels.includes('gallery')):[...mine(),...scoped(S.apps).filter(a=>!a.own)];
  const cards=list.map(a=>{
   const r=a.draft?a.release:a,c=a.draft||a;
   const names=!a.draft?scopes[a.scope]:r?.enabled?chan(r):'尚未上线';
   const tools=!a.draft?link('访问方式','acAccess',a.id)+(a.channels.includes('gallery')?btn('开始对话','acChat','send','primary',a.id):''):
    (r?.enabled?link('访问方式','acAccess',a.id):'')+btn('编辑智能体','acEdit','agents','',a.id);
   return '<article class="panel acCard" data-name="'+esc(c.name)+'"><div class="acLine"><i>'+icon('agents',23)+'</i><strong>'+esc(c.name)+'</strong>'+(a.draft?appState(a):tag((!gallery?'已授权 · ':'')+'v'+a.version))+'</div>'+
    '<p>'+esc((gallery?a.description:r?.description)||c.opening||'暂未填写应用简介')+'</p><small>'+esc(names)+'</small>'+
    bar(esc(row(S.tenants,a.tenant).name||'公开应用'),tools)+'</article>';
  }).join('');
  return '<div class="acShelf">'+bar('<b>'+list.length+' 个'+(gallery?'可用应用':'自建及授权应用')+'</b>', '<input id="acSearch" type="search" placeholder="搜索应用名称" aria-label="搜索应用名称">')+
   '<div class="acGrid">'+cards+'</div><div id="acEmpty" '+(cards?'hidden':'')+'>'+blank(list.length?'没有匹配的应用':gallery?'还没有可用应用。请在智能体管理中发布到应用广场。':'创建智能体即可开始编排应用。')+btn('前往智能体管理','go','agents','primary','agents')+'</div></div>';
 }
 function releases(){
  const list=mine().filter(a=>a.version);
  return panel('版本与发布渠道',table(['应用名称','版本状态','访问范围','发布渠道','限速 / 分钟','最近发布','操作'],list.map(a=>{
   const r=a.release;
   return [esc(a.published.name),appState(a),scopes[r?.scope||'self'],r?esc(chan(r)):'—',r?.rpm||'—',stamp(a.publishedAt),
    (r?.enabled?link('访问方式','acAccess',a.id)+link('下架','acOffline',a.id,'red'):'')+link('编辑发布','acEdit',a.id)];
  }),'尚未发布应用。请在智能体管理中点击「发布版本」。'),btn('智能体管理','go','agents','','agents'));
 }

 const types={branch:'条件回复',prefix:'提问前缀',suffix:'输出追加'};
 function diagram(nodes=[]){
  const steps=['开始',...nodes.filter(n=>n.type!=='suffix').map(n=>types[n.type]),'知识与工具','模型生成',...nodes.filter(n=>n.type==='suffix').map(n=>types[n.type]),'结束'];
  return '<div class="acFlow">'+steps.map(x=>'<span>'+x+'</span>').join(icon('right',14))+'</div>';
 }
 function workflow(){
  return mine().length?mine().map(a=>panel(esc(a.draft.name),diagram(a.draft.flow),btn('编排流程','centerFlow','cluster','',a.id))).join(''):noApps();
 }
 function flow(c,apply){
  const nodes=structuredClone(c.flow||[]);
  const f=pop('工作流编排 · '+c.name,note('条件命中时直接回复并结束。未命中时继续执行，输出追加节点固定在模型之后。最多10个自定义节点。')+
   '<div id="acDiagram"></div><div class="acChoices">'+Object.entries(types).map(([k,name])=>'<button class="btn" type="button" data-add="'+k+'">＋ '+name+'</button>').join('')+'</div><div id="acNodes"></div>',
   ()=>apply(nodes),'应用到草稿',true);
  function draw(){
   $('#acDiagram').innerHTML=diagram(nodes);
   $('#acNodes').innerHTML=nodes.map((v,i)=>'<section class="acNode" data-i="'+i+'">'+
    bar('<b>'+types[v.type]+'</b>','<button type="button" class="btn link" data-move="-1">上移</button><button type="button" class="btn link" data-move="1">下移</button><button class="btn link red" type="button" data-move="0">移除</button>')+
    (v.type==='branch'?input('问题包含','match',v.match,'text','maxlength="100"'):'')+
    label(v.type==='branch'?'直接回复内容':types[v.type],'<textarea required name="text" maxlength="1000" rows="2">'+esc(v.text)+'</textarea>')+'</section>').join('');
  }
  f.oninput=e=>{const parent=e.target.closest('[data-i]');if(parent)nodes[+parent.dataset.i][e.target.name]=e.target.value};
  f.onclick=e=>{
   const {add,move}=e.target.dataset;
   if(add){
    if(nodes.length>=10)return f.querySelector('.error').textContent='最多配置10个节点';
    nodes.push({type:add,text:'',match:''});nodes.sort((a,b)=>(a.type==='suffix')-(b.type==='suffix'));
   }else if(move!==undefined){
    const i=+e.target.closest('[data-i]').dataset.i,j=i+(+move);
    if(!+move)nodes.splice(i,1);
    else if(nodes[j]&&(nodes[j].type==='suffix')===(nodes[i].type==='suffix'))[nodes[i],nodes[j]]=[nodes[j],nodes[i]];
   }else return;
   f.querySelector('.error').textContent='';draw();
  };
  draw();
 }
 function resources(){
  if(page==='skills'){
   const rows=[...scoped(S.skillLibrary),...agentStudio.skills];
   return panel('可复用技能',table(['名称','所属租户','技能指令','操作'],rows.map(v=>[esc(v.name),v.id?tenantName(v.tenant):'平台内置','<div class="acDesc">'+esc(v.text)+'</div>',v.id?link('编辑','centerSkill',v.id)+link('删除','acRemove',v.id,'red'):'只读'])),
    btn('关联到智能体','go','agents','','agents'));
  }
  const tools=scoped(S.agentTools).filter(t=>t.kind===(page==='sources'?'db':'mcp'));
  return panel('已登记连接',table(['名称','租户','说明','状态','操作'],tools.map(t=>[esc(t.name),tenantName(t.tenant),'<div class="acDesc">'+esc(t.description)+'</div>',tag(t.disabled?'已停用':'已启用'),manage()?link(t.disabled?'启用':'停用','acToggle',S.agentTools.indexOf(t)): '只读']),'当前没有登记的连接')+
   bar('由运维人员在 UNIGPU_AGENT_TOOLS_FILE 登记连接。启停对该租户的所有关联应用生效。',btn('智能体管理','go','agents','','agents')));
 }
 function skill(id){
  const v=row(S.skillLibrary,id);
  pop(id?'编辑技能':'新建技能',(id?'':tenantField())+input('技能名称','name',v.name,'text','maxlength="50"')+
   label('技能指令','<textarea rows="7" required maxlength="6000" name="text">'+esc(v.text)+'</textarea>')+note('使用时在智能体管理中选择 Skills。修改或删除技能库条目不会改变已复制到智能体的指令。'),
   async b=>{await call({op:'skill',id,...b});modal.close();await reload()},'保存');
 }
 function report(){
  const logs=scoped(S.appLogs);
  const filter=facet?logs.filter(v=>v.app===facet):logs;
  const selection='<select id="facet" aria-label="筛选应用">'+options([['','全部应用'],...new Map(logs.map(v=>[v.app,v.name])).entries()],facet)+'</select>';
  const stats=l=>[fmt(l.length),fmt(l.filter(x=>x.ok).length),fmt(sum(l,x=>x.input)),fmt(sum(l,x=>x.output)),cash(sum(l,x=>x.amount),6)];
  const title=bar('仅统计本人发布的应用 · 平台保留最近5000条运行记录',selection);
  if(page==='appLogs'){
   const rows=filter.slice((pageIndex-1)*30,pageIndex*30);
   return panel('',title+table(['时间','应用','调用方','渠道','结果','耗时','输入 / 输出','费用（元）','请求ID'],rows.map(x=>[stamp(x.time),esc(x.name)+' · v'+x.version,esc(x.caller),channelNames[x.channel],tag(x.ok?'成功':'失败 '+x.status),x.ms+' ms',fmt(x.input)+' / '+fmt(x.output),cash(x.amount,6),esc(x.id)]),'暂无运行日志')+
   bar('共 '+filter.length+' 条',(pageIndex>1?link('上一页','prev'):'')+(pageIndex*30<filter.length?link('下一页','next'):'')));
  }
  const total=stats(filter);
  return panel('',title+'<div class="acStats">'+['调用次数','成功次数','输入词元','输出词元','费用（元）'].map((v,i)=>'<div>'+v+'<strong>'+total[i]+'</strong></div>').join('')+'</div>'+
   table(['发布渠道','调用占比','调用次数','成功次数','输入词元','输出词元','费用（元）'],Object.entries(channelNames).map(([k,name])=>{
    const part=filter.filter(x=>x.channel===k);
    return [name,'<progress max="'+(filter.length||1)+'" value="'+part.length+'"></progress> '+fmt(part.length*100/(filter.length||1))+'%',...stats(part)];
   })));
 }
 function mount(){
  const input=$('#acSearch');
  if(input)input.oninput=()=>{
   let found=false;
   for(const card of document.querySelectorAll('.acCard')){
    card.hidden=!card.dataset.name.toLowerCase().includes(input.value.toLowerCase().trim());
    if(!card.hidden)found=true;
   }
   $('#acEmpty').hidden=found;
  };
 }
 function confirmChange(title,text,payload,after){
  pop(title,note(text),async()=>{await call(payload);modal.close();await reload();if(after)after()},'确认');
 }
 Object.assign(extraActions,{
  centerFlow:id=>agentStudio.edit(id,true),acEdit:id=>agentStudio.edit(id),centerNew:()=>{go('agents');agentStudio.startNew()},
  acAccess:access,acIssue:issue,acChat:chat,centerSkill:skill,
  acRevoke:key=>{const id=row(S.appKeys,key).app;confirmChange('撤销密钥','该密钥将立即失效。',{op:'revoke',id,key},()=>access(id))},
  acOffline:id=>confirmChange('下架应用','所有渠道将停止接受新请求，已签发密钥将永久撤销。草稿和历史用量保留。',{op:'offline',id,revision:row(S.agents,id).revision}),
  acRemove:id=>confirmChange('删除技能','不会改变智能体中已有的指令。',{op:'removeSkill',id}),
  acToggle:i=>{const {key,tenant,disabled}=S.agentTools[i];confirmChange(disabled?'启用工具':'停用工具','变更将影响租户内全部关联智能体。停用后需移除引用或重新启用才能继续调用。',{op:'tool',key,tenant,disabled:!disabled})},
  acCopy:async label=>{
   const el=Array.from(modal.querySelectorAll('textarea')).find(x=>x.getAttribute('aria-label')===label);
   try{await navigator.clipboard.writeText(el.value);toast('已复制')}
   catch{el.select();$('#form .error').textContent='已选中，请按Ctrl+C复制'}
  }
 });
 return {publish,access,flow,mount,pages:{gallery:overview,myApps:overview,releases,appLogs:report,appUsage:report,workflow,skills:resources,mcpTools:resources,sources:resources}};
})();
