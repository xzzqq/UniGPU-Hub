'use strict';
paths.agents='M12 2v4M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 11v2m8-2v2m-6 3h4M1 11v4m22-4v4';
paths.agentSkills='m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8z';
paths.agentMcp='M8 2v6m8-6v6M5 8h14v3a7 7 0 0 1-14 0zM12 18v4';
const agentStudio=(()=>{
 const skills=[
  {name:'引用溯源',text:'引用知识库时，在每条结论后标注对应的文档编号。没有命中资料时说明依据不足。'},
  {name:'故障排查',text:'先明确故障现象和影响范围，再按可能性列出检查步骤、判断标准与恢复建议。不要假设已执行任何命令。'},
  {name:'数据分析',text:'核对数据来源和统计范围，用表格列出指标、数值与单位，标明异常与缺失项。'},
  {name:'会议纪要',text:'将讨论内容整理成决定、待办事项、负责人和截止时间。未提及的内容标记为待定。'}
 ];
 const starters=[
  ['算力助手','结合平台台账和知识库，帮助用户申请算力、部署模型并排查问题。给出简明操作步骤，不编造资源状态。','你好，我可以帮你了解算力资源，或解答开发环境的使用问题。'],
  ['知识问答','根据关联知识库回答问题，注明资料出处。没有可靠依据时，请说明缺失的信息。','你好，请告诉我你想查阅的问题。'],
  ['空白智能体','你是一个专业、严谨的助手。请用简体中文回答问题。','有什么可以帮你？']
 ];
 const groups=[
  ['books','知识库','book','检索文档片段'],
  ['skills','Skills','agentSkills','添加可复用指令'],
  ['mcp','MCP工具','agentMcp','连接已批准的工具'],
  ['db','数据库','db','查询只读数据源']
 ];
 let state,pendingNew=false;
 function reset(){state=null;pendingNew=false}
 const agentRows=()=>scoped(S.agents||[]);
 function switchScope(select){
  const target=select.value;
  if(!state||!target||target===state.tenant||(!state.busy&&!(state.dirty&&state.touched)))return false;
  select.value=scope;
  discard(()=>{reset();scope=target;topCluster='';pageIndex=1;facet='';billFilter={};resetLab();render()});
  return true;
 }
 // Keep the floating walkthrough clear of the composer at any scroll position.
 function avoidComposer(){
  const root=$('#taskGuide');
  if(!root||page!=='agents')return;
  const box=$('.agBottom')?.getBoundingClientRect();
  const inset=box&&box.bottom>innerHeight-68?innerHeight-box.top+6:14;
  root.style.setProperty('--guide-bottom',Math.max(14,Math.min(innerHeight-130,inset))+'px');
 }
 window.addEventListener('resize',avoidComposer);
 window.addEventListener('scroll',avoidComposer,{passive:true});
 const models=t=>[...S.jobs,...S.externals||[]].filter(j=>j.tenant===t&&j.kind==='model'&&(!j.task||j.task==='chat'));
 const tools=(c,k)=>S.agentTools.filter(t=>!t.disabled&&t.tenant===c.tenant&&t.kind===k);
 function fresh(t,i=0,name){
  const [label,prompt,opening]=starters[i],list=models(t);
  const j=list.find(v=>!v.external&&active(v))||list.find(active)||list[0];
  const book=S.books.find(v=>v.tenant===t);
  return {tenant:t,name:name||label,model:j?.id||'',prompt,opening,temperature:0.4,limit:1024,history:4,top:3,mode:'always',
   skills:i===2?[]:[skills[0]],books:i!==2&&book?[book.id]:[],flow:[],tools:i===0&&S.agentTools.some(v=>v.tenant===t&&v.key==='inventory'&&!v.disabled)?['inventory']:[]};
 }
 function load(row,c){
  state={id:row?.id||'',rev:row?.revision,tenant:row?.tenant||c.tenant,draft:structuredClone(row?.draft||c),
   published:row?.published,version:row?.version||0,view:false,dirty:!row,chat:[],question:'',busy:false};
 }
 function current(){return state.view?state.published:state.draft}
 function update(){
  state.dirty=true;
  const status=$('#agentStatus');
  if(status)status.textContent='未保存';
 }
 function discard(fn){
  if(state.busy)return toast('请等待本次对话结束',true);
  if(!state.dirty||!state.touched)return fn();
  pop('放弃未保存的修改？',note('切换后将清空当前调试会话和未保存的配置。'),()=>{modal.close();fn()},'继续');
 }
 function pageView(){
  if(!inTenant().length)return panel('',blank('请先创建租户并绑定账号'));
  if(state?.id&&!state.dirty&&!state.busy){
   const latest=agentRows().find(a=>a.id===state.id);
   if(!latest)reset();
   else if(state.rev!==latest.revision)load(latest);
  }
  if(!state||!inTenant().some(t=>t.id===state.tenant)){
   const existing=agentRows()[0];
   load(existing,existing?null:fresh(inTenant()[0].id));
  }
  const c=current(),s=state;
  const menu=agentRows().map(a=>[a.id,a.draft.name+(scope?'':' · '+row(S.tenants,a.tenant).name)]);
  const locked=s.view||s.busy?'disabled':'';
  const modelOptions=models(c.tenant).map(j=>[j.id,j.name+(j.external?' · 外部':'')+(active(j)?'':' · 未运行')]);
  const missing=!modelOptions.some(([id])=>id===c.model);
  const header='<div class="agToolbar panel"><div class="agPick">'+icon('agents',22)+'<select id="agentPick" aria-label="我的智能体" '+(s.busy?'disabled':'')+'>'+options(s.id?menu:[['','新草稿 · '+row(S.tenants,c.tenant).name],...menu],s.id)+'</select><span id="agentStatus">'+(s.dirty?'未保存':'已保存')+'</span></div>'+
   '<div class="agButtons">'+(s.id?btn('删除','agentDelete','','link red','',s.busy?'disabled':''):'')+
   btn('保存草稿','agentSave','','','',locked)+btn('发布版本','agentPublish','upload','primary','',locked)+'</div></div>';
  const fields='<div class="agFields"><label>智能体名称<input data-ag="name" maxlength="64" value="'+esc(c.name)+'"></label><label>对话模型<select data-ag="model">'+options(missing?[['','请选择可用模型'],...modelOptions]:modelOptions,c.model)+'</select></label></div>';
  const more='<details class="agParams"><summary>模型与会话参数<span>温度 '+esc(c.temperature)+' · '+esc(c.limit)+' Tokens · '+esc(c.history)+'轮</span></summary><div class="agFields">'+
   [['温度','temperature',0,2,0.1],['最大输出词元','limit',1,8192,1],['历史对话轮数','history',0,10,1],['知识检索 Top K','top',1,5,1]].map(([name,key,min,max,step])=>'<label>'+name+'<input type="number" data-ag="'+key+'" value="'+esc(c[key])+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>').join('')+
   '</div><label>开场白<input data-ag="opening" maxlength="600" value="'+esc(c.opening)+'"></label></details>';
  const resources=groups.map(([k,label,g,hint])=>{
   const names=k==='skills'?c.skills.map(x=>x.name):k==='books'?c.books.map(id=>row(S.books,id).name||'资料已移除'):tools(c,k).filter(t=>c.tools.includes(t.key)).map(t=>t.name);
   return '<button type="button" data-do="agentLink" data-id="'+k+'" class="agResource"><i>'+icon(g,18)+'</i><span><b>'+label+(names.length?' <em>'+names.length+'</em>':'')+'</b><small>'+esc(names.join('、')||hint)+'</small></span>'+icon(names.length?'right':'plus',15)+'</button>';
  }).join('');
  const mode='<label class="agMode">工具调用<select data-ag="mode">'+options([['always','每轮查询'],['auto','模型按需调用']],c.mode)+'</select></label>';
  const workflows=(S.workflows||[]).filter(w=>w.tenant===c.tenant).flatMap(w=>w.versions.slice().reverse().map(v=>({...v,id:w.id,key:w.id+':'+v.version})));
  const legacy=c.flow?.length>0,linked=workflows.find(v=>v.id===c.workflow?.id&&v.version===c.workflow?.version);
  const choices=[['','不关联 · 使用默认对话流程'],...workflows.map(v=>[v.key,v.name+' · v'+v.version])];
  if(legacy)choices.push(['legacy','保留原版顺序规则']);
  if(c.workflow&&!linked)choices.push(['missing','关联版本不可用']);
  const binding='<div class="agBinding"><label>关联工作流<select id="agentWorkflow">'+options(choices,legacy?'legacy':linked?.key||(c.workflow?'missing':''))+'</select></label>'+btn('去编排','wfStudio','cluster')+'</div>';
  const editor='<section class="panel agConfig"><div class="agHead"><h2>智能体编排</h2><span>'+esc(row(S.tenants,c.tenant).name)+'</span></div><fieldset '+locked+'>'+fields+
   (missing?note('请先部署本租户的对话模型或接入外部模型。'):'')+binding+more+
   '<label class="agPrompt">系统提示词<textarea data-ag="prompt" maxlength="12000" rows="4" placeholder="设定角色、目标与回答要求">'+esc(c.prompt)+'</textarea></label>'+
   '<div class="agLine"><b>知识与工具</b>'+mode+'</div><div class="agResources">'+resources+'</div></fieldset></section>';
  const external=models(c.tenant).some(j=>j.id===c.model&&j.external);
  const hasMcp=tools(c,'mcp').some(t=>c.tools.includes(t.key));
  const remote=external||hasMcp||linked?.remote;
  const confirm=remote&&!S.demo?'<label class="agConsent"><input type="checkbox" id="agentConsent">允许将'+(linked?.remote?'工作流相关数据发送给外部模型或MCP服务':external?'会话、技能、知识片段及查询结果发送给外部模型':'查询内容发送给MCP服务')+(external&&hasMcp?'，并向MCP服务发送查询':'')+'</label>':'';
  const chat='<section class="panel agPreview"><div class="agHead"><h2>对话调试</h2><div class="agTabs">'+btn('草稿','agentVersion','','link '+(!s.view?'agChosen':''),'draft')+(s.version?btn('已发布 v'+s.version,'agentVersion','','link '+(s.view?'agChosen':''),'published'):'')+'</div>'+ib('refresh','agentClear','清空对话')+'</div>'+
   (s.view?'<div class="agNotice">正在测试已发布快照。切回草稿可继续编辑。</div>':'')+
   '<div id="agentThread" role="log" aria-live="polite">'+thread()+'</div>'+
   '<div class="agBottom">'+confirm+'<form id="agentComposer"><textarea id="agentQuestion" rows="2" maxlength="5000" placeholder="输入问题，Enter发送，Shift+Enter换行" aria-label="对话测试问题" '+(s.busy?'disabled':'')+'>'+esc(s.question)+'</textarea><div><small>'+ (S.demo?'模拟对话 · 仅使用演示数据':'真实推理 · 按模型用量计费')+'</small><button class="btn primary" type="submit" '+(s.busy||missing?'disabled':'')+'>'+icon('send',15)+(s.busy?'生成中':'发送')+'</button></div></form></div></section>';
  return '<div class="agentStudio">'+header+'<div class="agColumns">'+editor+chat+'</div></div>';
 }
 function thread(){
  const s=state,c=current();
  if(!s.chat.length&&!s.busy)return '<div class="agWelcome"><i>'+icon('agents',32)+'</i><h3>'+esc(c.name)+'</h3><p>'+esc(c.opening||'发送一条消息开始调试')+'</p>'+
   (c.tools.includes('inventory')?btn('当前租户有多少张GPU？','agentExample','','','当前租户有多少张GPU？'):'')+
   (c.books.length?btn('如何申请GPU开发环境？','agentExample','','','如何申请GPU开发环境？'):'')+'</div>';
  return s.chat.map(m=>{
   if(m.role==='user')return '<div class="agAsk">'+esc(m.content)+'</div>';
   if(m.error)return '<div class="agProblem">'+esc(m.error)+'</div>';
   const info=(m.path?.length?m.path.map((p,i)=>esc(m.steps[i])+'<p>'+esc(p.output)+'</p>'):(m.steps||[]).map(esc)).concat(m.skills.map(x=>'Skill · '+esc(x))).concat(m.sources.map((d,i)=>'['+(i+1)+'] '+esc(d.book)+' / '+esc(d.name)+'<p>'+esc(d.content)+'</p>'),
    m.trace.map(t=>esc(t.name)+' · '+t.ms+'ms<p>'+esc(t.content)+'</p>'));
   return '<div class="agReply"><strong>'+icon('agents',16)+esc(m.model)+'</strong><div>'+esc(m.content)+'</div><details><summary>执行详情 · '+m.ms+'ms · '+(m.usage.input+m.usage.output)+' Tokens</summary><small>模型调用 '+m.usage.calls+' 次，输入 '+m.usage.input+'，输出 '+m.usage.output+'</small>'+
    info.map(x=>'<div>'+x+'</div>').join('')+'</details></div>';
  }).join('')+(s.busy?'<div class="agReply">正在处理问题…</div>':'');
 }
 function refresh(){if(page==='agents')renderContent()}
 function mount(){
  if(!$('#agentComposer'))return;
  requestAnimationFrame(avoidComposer);
  const s=state,c=current();
  $('#agentWorkflow').onchange=e=>{
   if(s.view||s.busy)return;
   const [id,version]=e.target.value.split(':');
   const v=S.workflows?.find(w=>w.id===id&&w.tenant===c.tenant)?.versions.find(v=>v.version===+version);
   if(v)c.workflow={id,version:v.version,name:v.name};else delete c.workflow;
   c.flow=[];s.chat=[];s.touched=true;update();refresh();
  };
  $('.agParams').ontoggle=avoidComposer;
  $('#agentPick').onchange=e=>{
   const id=e.target.value;e.target.value=s.id;
   if(id)discard(()=>{load(row(S.agents,id));refresh()});
  };
  document.querySelectorAll('[data-ag]').forEach(el=>{
   el.oninput=()=>{
    if(s.view||s.busy)return;
    c[el.dataset.ag]=el.type==='number'?el.valueAsNumber:el.value;s.touched=true;const agree=$('#agentConsent');if(agree)agree.checked=false;update();
    if(!s.chat.length)$('#agentThread').innerHTML=thread();
   };
   el.onchange=()=>{
    if(el.dataset.ag==='model'){s.chat=[];refresh()}
    else if(el.type==='number')$('.agParams summary span').textContent='温度 '+c.temperature+' · '+c.limit+' Tokens · '+c.history+'轮';
   };
  });
  const q=$('#agentQuestion'),form=$('#agentComposer');
  q.oninput=()=>{s.question=q.value};
  q.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit()}};
  const area=$('#agentThread');area.scrollTop=area.scrollHeight;
  if(pendingNew){pendingNew=false;create()}
  const consent=$('#agentConsent');
  if(consent)consent.checked=false;
  form.onsubmit=async e=>{
   e.preventDefault();
   const question=q.value.trim();
   if(!question||s.busy)return;
   if(!form.reportValidity())return;
   if(consent&&!consent.checked)return toast('请先确认允许发送相关数据',true);
   const confirmed=!!consent?.checked;
   const history=s.chat.filter(m=>!m.error).slice(-20).map(({role,content})=>({role,content:content.slice(0,32000)}));
   s.busy=true;s.question='';s.chat=s.chat.filter(m=>!m.error);
   s.chat.push({role:'user',content:question});refresh();
   try{
    const reply=await api('agents/chat',{id:s.id,published:s.view,config:s.view?undefined:c,confirmed,q:question,history});
    s.chat.push({...reply,role:'assistant'});
    if(s.chat.length>40)s.chat.splice(0,2);
   }catch(err){s.chat.pop();s.question=question;s.chat.push({error:err.message})}
   finally{if(state===s){s.busy=false;refresh();$('#agentQuestion')?.focus({preventScroll:true})}}
  };
 }
 function create(){
  if(!inTenant().length)return toast('请先创建租户',true);
  discard(()=>pop('新建智能体',tenantField()+input('名称','name','','text','maxlength="64" placeholder="例如 GPU运维助手"')+
   pick('起始模板','starter',starters.map(([name],i)=>[String(i),name]),'0')+note('创建个人草稿后可以自由编辑，首次保存时写入平台。'),
   b=>{load(null,fresh(b.tenant,+b.starter,b.name));state.touched=true;modal.close();refresh()},'开始编排'));
 }
 function editLinks(k){
  if(state.busy||state.view)return;
  const c=state.draft;
  const isSkill=k==='skills',isBook=k==='books';
  const savedSkills=agentRows().filter(a=>a.tenant===c.tenant).flatMap(a=>a.draft.skills);
  const available=[...new Map([...skills,...savedSkills,...S.skillLibrary.filter(v=>v.tenant===c.tenant),...c.skills].map(x=>[x.name,x])).values()];
  const list=isBook?S.books.filter(x=>x.tenant===c.tenant).map(x=>({key:x.id,name:x.name,description:x.desc||'本租户知识库'})):
   isSkill?available.map(x=>({...x,key:x.name,description:x.text})):tools(c,k);
  const selected=isBook?c.books:isSkill?c.skills.map(x=>x.name):c.tools;
  const title=groups.find(v=>v[0]===k)[1];
  const tips={books:'选中的知识库会按当前问题检索，按相关性合并引用片段。',skills:'可复用同租户个人草稿里的技能，或导入SKILL.md。填写同名指令可替换当前智能体的技能。只加载文本，不运行脚本。',mcp:'仅允许已批准的只读MCP工具。每轮查询会发送当前问题，按需调用要求模型支持工具调用。',db:'可选平台台账或管理员配置的SQLite只读查询。每轮查询使用当前问题作为检索词。'};
  const rows=list.map((x,i)=>'<label class="agOption"><input type="checkbox" name="resource" value="'+i+'" '+(selected.includes(x.key)?'checked':'')+'><span><b>'+esc(x.name)+'</b><small>'+esc(x.description)+'</small></span></label>').join('');
  const extra=isSkill?'<div class="agImport"><label>自定义Skill名称<input name="skillName" maxlength="50" placeholder="例如 技术评审"></label><label>技能指令<textarea name="skillText" rows="4" maxlength="6000" placeholder="填写指令，或从下方导入Markdown文件"></textarea></label><input type="file" accept=".md,.txt" id="skillFile"></div>':
   isBook?'':note(S.demo?'演示环境不连接外部服务。':'管理员可在 UNIGPU_AGENT_TOOLS_FILE 配置资源。本租户ID为 '+esc(c.tenant));
  const f=pop('关联'+title,note(tips[k])+(rows||blank('当前租户没有可选'+title))+extra,(b,form)=>{
   const chosen=new FormData(form).getAll('resource').map(i=>list[+i]);
   if(isSkill){
    const result=chosen.map(({name,text})=>({name,text}));
    const name=b.skillName.trim(),text=b.skillText.trim();
    if(name||text){
     if(!name||!text)throw Error('请同时填写Skill名称和指令');
     const existing=result.find(x=>x.name===name);
     if(existing)existing.text=text;else result.push({name,text});
    }
    if(result.length>8)throw Error('最多关联8个Skill');
    c.skills=result;
   }else if(isBook){
    if(chosen.length>6)throw Error('最多关联6个知识库');
    c.books=chosen.map(v=>v.key);
   }else{
    const keys=[...c.tools.filter(v=>tools(c,k==='db'?'mcp':'db').some(t=>t.key===v)),...chosen.map(v=>v.key)];
    if(keys.length>4)throw Error('数据库和MCP工具合计最多4个');
    c.tools=keys;
   }
   state.chat=[];state.touched=true;state.dirty=true;modal.close();refresh();
  },'应用配置');
  if(isSkill)$('#skillFile').onchange=async e=>{
   const file=e.target.files[0];if(!file)return;
   if(file.size>24000)return toast('文件过大，技能内容最多6000个字符',true);
   const text=await file.text();
   if(text.length>6000)return toast('技能内容最多6000个字符',true);
   f.elements.skillText.value=text;
   f.elements.skillName.value=(text.match(/^name:\s*(.+)$/m)?.[1]||file.name.replace(/\.[^.]+$/,'')).trim().slice(0,50);
  };
 }
 async function save(op,release){
  const s=state;
  if(!s||s.busy)return;
  s.busy=true;refresh();
  try{
   const r=await api('agents/save',{id:s.id,revision:s.rev,config:s.draft,op,release});
   if(state!==s)return;
   if(op!=='delete'){s.id=r.id;s.rev=r.revision;s.dirty=false;s.touched=false;s.version=r.version;if(op==='publish')s.published=structuredClone(s.draft)}
   await reload(false);
   if(state!==s)return;
   if(op==='delete')reset();
   modal.close();toast(op==='save'?'已保存草稿':op==='delete'?'已删除智能体':'已发布 v'+r.version);
   if(op==='publish')appCenter.access(r.id);
  }finally{if(s===state)s.busy=false;if(S)refresh()}
 }
 Object.assign(extraActions,{
  agentNew:create,agentLink:editLinks,agentSave:()=>save('save'),
  agentPublish:()=>appCenter.publish(state.draft,row(S.agents,state.id),r=>save('publish',r)),
  agentDelete:()=>pop('删除智能体',note('将移除该智能体的草稿和已发布版本，已有用量记录保留。'),()=>save('delete'),'删除'),
  agentClear:()=>{if(!state.busy){state.chat=[];state.question='';refresh()}},
  agentVersion:k=>{if(!state.busy&&state.view!==(k==='published')){state.view=k==='published';state.chat=[];state.question='';refresh()}},
  agentExample:q=>{state.question=q;$('#agentQuestion').value=q;$('#agentQuestion').focus()}
 });
 function chooseWorkflow(tenant){
  const open=()=>{
   if(state?.tenant!==tenant)reset();
   if(state)state.view=false;
   scope=tenant;go('agents');
   toast('选择智能体和工作流版本，调试后保存草稿');
  };
  if(state&&state.tenant!==tenant)return discard(open);
  open();
 }
 function edit(id){
  if(id===state?.id){state.view=false;return go('agents')}
  discard(()=>{load(row(S.agents,id));go('agents')});
 }
 return {chooseWorkflow,tenant:()=>state.tenant,workflow:()=>current().workflow?.id,page:pageView,mount,reset,switchScope,edit,skills,startNew:()=>{pendingNew=true}};
})();
