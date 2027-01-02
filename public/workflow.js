'use strict';
const workflowStudio=(()=>{
 const kinds={
  start:['开始','send','#148570'],llm:['大模型','agentSkills','#5068e5'],knowledge:['知识检索','book','#1389bd'],
  branch:['条件分支','cluster','#9160d6'],template:['文本模板','templates','#d58021'],tool:['工具调用','agentMcp','#167a95'],end:['结束','agents','#d65b78']
 };
 const exits={next:'下一步',yes:'满足',no:'否则'},ops={includes:'包含',equals:'等于',starts:'开头是'};
 const ports=n=>n.type==='end'?[]:n.type==='branch'?['yes','no']:['next'];
 const h=n=>n.type==='branch'?128:88,W=204;
 const node=(id,type,x,y,data={})=>({id,type,x,y,name:kinds[type][0],...data});
 const edge=(from,to,port='next')=>({from,to,port});
 function preset(kind){
  const start=node('start','start',0,150),end=node('end','end',804,150);
  if(kind==='blank')return {nodes:[start,{...end,x:580}],edges:[]};
  if(kind==='kb')return {nodes:[start,node('search','knowledge',268,150),node('model','llm',536,150),end],
   edges:[edge('start','search'),edge('search','model'),edge('model','end')]};
  return {nodes:[start,node('check','branch',268,130,{op:'includes',match:'申请'}),
   node('reply','template',536,34,{name:'申请指引',text:'请前往「容器实例」，选择「新建实例」，按需选择GPU规格和镜像。'}),
   node('model','llm',536,266,{name:'智能问答'}),end],
   edges:[edge('start','check'),edge('check','reply','yes'),edge('check','model','no'),edge('reply','end'),edge('model','end')]};
 }
 let s,drag,pending;
 const list=()=>S.workflows||[],find=id=>s.graph.nodes.find(n=>n.id===id);
 const models=()=>[...S.jobs,...S.externals||[]].filter(j=>j.tenant===s.tenant&&j.kind==='model'&&(!j.task||j.task==='chat'));
 const books=()=>S.books.filter(x=>x.tenant===s.tenant),tools=()=>(S.agentTools||[]).filter(x=>x.tenant===s.tenant&&!x.disabled);
 function reset(){s=drag=pending=null}
 function load(w,tenant,name='算力服务助手',kind='sample'){
  reset();
  s={id:w?.id||'',revision:w?.revision,tenant:w?.tenant||tenant,name:w?.name||name,version:w?.versions.length||0,
   graph:w?structuredClone(w.draft):preset(kind),past:[],future:[],dirty:!w,q:'如何申请GPU开发环境？',zoom:1,x:0,y:0};
  s.model=(models().find(j=>active(j)&&!j.external)||models()[0])?.id||'';
 }
 function guard(next){
  if(s?.busy)return toast('请等待当前操作结束',true);
  if(!s?.changed)return next();
  pop('放弃未保存的修改？',note('继续后，画布中未保存的修改将丢失。'),()=>{modal.close();next()},'放弃修改');
 }
 function create(){
  guard(()=>pop('新建工作流',input('工作流名称','name','','text','maxlength="64" required')+tenantField(s?.tenant,true)+
   pick('起点','kind',[['blank','空白画布'],['sample','条件分支 · 算力服务助手'],['kb','知识检索 · 模型问答']],'blank')+
   note('先在画布上连接节点并试运行，再发布版本，供同一租户下的智能体关联。'),b=>{
    if(!b.name.trim())throw Error('请填写名称');
    load(null,b.tenant,b.name.trim(),b.kind);s.changed=true;modal.close();renderContent();
   },'进入画布'));
 }
 function open(tenant,id){
  const enter=()=>{if(page==='workflow')renderContent();else go('workflow')};
  if(s?.tenant===tenant&&(!id||s.id===id))return enter();
  guard(()=>{load(list().find(w=>w.tenant===tenant&&(!id||w.id===id)),tenant);enter()});
 }
 Object.assign(extraActions,{wfNew:create,wfStudio:()=>open(agentStudio.tenant(),agentStudio.workflow())});
 const button=(action,text,title='',cls='')=>`<button type="button" data-wf="${action}" class="btn ${cls}" title="${title||text}">${text}</button>`;
 const badge=t=>`<i style="--t:${kinds[t][2]}">${icon(kinds[t][1],17)}</i>`;
 const status=()=>[s.dirty?'未保存':'已保存',s.version?'已发布 v'+s.version:'草稿'].join(' · ');
 function pageView(){
  if(!S.tenants.length)return panel('',blank('请先创建租户'));
  if(!s||!S.tenants.some(t=>t.id===s.tenant))load(list().find(w=>!scope||w.tenant===scope),inTenant()[0]?.id||S.tenants[0].id);
  const latest=list().find(w=>w.id===s.id);
  if(s.id&&!s.dirty&&!s.busy&&latest?.revision!==s.revision)load(latest||list()[0],s.tenant);
  const choices=list().map(w=>[w.id,w.name+' · '+row(S.tenants,w.tenant).name]);
  if(!s.id)choices.unshift(['','当前草稿']);
  return `<section class="wf"><div class="wfBar">
   <select id="wfPick" aria-label="切换工作流">${options(choices,s.id)}</select>
   <label><input aria-label="工作流名称" maxlength="64" id="wfTitle" value="${esc(s.name)}"><small>${esc(row(S.tenants,s.tenant).name)} · <span id="wfStatus">${status()}</span></small></label>
   ${s.version?button('bind','去关联','在智能体管理中选择已发布版本','link'):''}
   ${s.id?button('delete','删除','删除工作流','link red'):''}
   ${button('test','▷ 试运行')+button('save','保存草稿')+button('publish','发布','发布新版本','primary')}
   </div><div class="wfBody"><div class="wfBoard" tabindex="0" aria-label="工作流画布">
   <div class="wfWorld"></div>
   <div class="wfPalette"><strong>添加节点</strong>${Object.entries(kinds).map(([k,[title]])=>`<button type="button" data-add="${k}" title="拖到画布或点击添加${title}">${badge(k)}<span>${title}</span><b>⠿</b></button>`).join('')}<small>拖至画布添加</small></div>
   <div class="wfControls">${button('undo','↶','撤销')+button('redo','↷','重做')+button('minus','−','缩小')}<span id="wfZoom"></span>${button('plus','+','放大')+button('fit','适应')+button('layout','自动布局')}</div>
   <div class="wfTip"></div></div><div class="wfSide" hidden></div></div></section>`;
 }
 const board=()=>$('.wfBoard'),side=()=>$('.wfSide');
 function hint(n){
  switch(n.type){
   case 'start':return '用户输入 · query';
   case 'end':return n.text||'返回上一步结果';
   case 'branch':return (ops[n.op]||'包含')+'「'+(n.match||'未设置')+'」';
   case 'llm':return n.model?row(models(),n.model).name||'模型不可用':'跟随智能体模型';
   case 'template':return n.text||'请填写文本模板';
   case 'knowledge':return row(books(),n.book).name||'请选择知识库';
   case 'tool':return tools().find(x=>x.key===n.tool)?.name||'请选择工具';
  }
 }
 function position(n,p){return [n.x+(p?W:0),n.y+(p==='yes'?78:p==='no'?108:h(n)/2)]}
 function curve([x,y],[a,b]){
  const dx=Math.max(46,Math.abs(a-x)*.48);
  return `M${x},${y} C${x+dx},${y} ${a-dx},${b} ${a},${b}`;
 }
 function wires(pointer){
  const svg=$('.wfWorld svg.wfEdges');
  svg.innerHTML=s.graph.edges.map((e,i)=>{
   const d=curve(position(find(e.from),e.port),position(find(e.to)));
   const on=s.result?.path.some(p=>p.id===e.from&&p.port===e.port);
   return `<path class="${on?'on':e.port}" d="${d}"/><path data-cut="${i}" class="hit" d="${d}"><title>双击删除连线</title></path>`;
  }).join('')+(pointer?`<path class="pending" d="${curve(position(find(pending.from),pending.port),pointer)}"/>`:'');
 }
 function draw(){
  $('.wfWorld').innerHTML='<svg width="1" height="1" class="wfEdges"></svg>'+s.graph.nodes.map(n=>{
   const step=s.result?.path.findIndex(p=>p.id===n.id)??-1;
   return `<div data-node="${n.id}" class="wfNode ${s.selected===n.id?'selected':''} ${step>=0?'visited':''}" style="left:${n.x}px;top:${n.y}px;height:${h(n)}px">
    <div>${badge(n.type)}<strong>${esc(n.name)}</strong>${step>=0?'<em>✓ '+(step+1)+'</em>':''}</div>
    <small title="${esc(hint(n))}">${esc(hint(n))}</small>
    ${n.type!=='start'?'<b class="wfPort in" title="输入"></b>':''}
    ${ports(n).map(p=>`<b class="wfPort ${p} ${pending?.from===n.id&&pending.port===p?'chosen':''}" data-port="${p}" title="拖向下一节点或点击后选择节点">${p==='next'?'':'<span>'+exits[p]+'</span>'}</b>`).join('')}</div>`;
  }).join('');
  wires();camera();
  $('.wfTip').textContent=pending?'选择目标节点 · Esc 取消':s.graph.nodes.length+' 个节点 · 拖动圆点连线 · 双击连线删除';
  for(const [k,a] of [['undo',s.past],['redo',s.future]])$('[data-wf="'+k+'"]').disabled=!a.length;
 }
 function camera(){
  $('.wfWorld').style.transform=`translate(${s.x}px,${s.y}px) scale(${s.zoom})`;
  $('#wfZoom').textContent=Math.round(s.zoom*100)+'%';
 }
 const left=()=>$('.wfPalette').offsetWidth+28;
 function fit(){
  const nodes=s.graph.nodes,b=board(),l=left();
  if(!nodes.length)return;
  const x=Math.min(...nodes.map(n=>n.x)),y=Math.min(...nodes.map(n=>n.y));
  const w=Math.max(...nodes.map(n=>n.x+W))-x,hg=Math.max(...nodes.map(n=>n.y+h(n)))-y;
  s.zoom=Math.max(.18,Math.min(1.15,(b.clientWidth-l-40)/w,(b.clientHeight-112)/hg));
  s.x=l+(b.clientWidth-l-w*s.zoom)/2-x*s.zoom;
  s.y=(b.clientHeight-30-hg*s.zoom)/2-y*s.zoom;camera();
 }
 function zoom(by,x=board().clientWidth/2,y=board().clientHeight/2){
  const z=Math.min(2,Math.max(.18,s.zoom*by));
  s.x=x-(x-s.x)*z/s.zoom;s.y=y-(y-s.y)*z/s.zoom;s.zoom=z;camera();
 }
 function changed(){
  s.changed=s.dirty=true;s.result=null;s.error='';s.future=[];
  $('#wfStatus').textContent=status();
 }
 function record(){s.past.push(structuredClone(s.graph));if(s.past.length>60)s.past.shift();changed()}
 function historyStep(undo){
  const stack=undo?s.past:s.future;
  if(!stack.length)return;
  const next=stack.pop(),future=s.future;
  changed();s.future=future;(undo?s.future:s.past).push(s.graph);s.graph=next;
  select();fit();
 }
 function layout(){
  record();
  const levels=new Map(),todo=new Set(s.graph.nodes.map(n=>n.id)),rows=[];
  while(todo.size){
   const ready=[...todo].filter(id=>!s.graph.edges.some(e=>e.to===id&&todo.has(e.from)));
   if(!ready.length)ready.push(...todo);
   for(const id of ready){
    const level=Math.max(0,...s.graph.edges.filter(e=>e.to===id).map(e=>(levels.get(e.from)??-1)+1));
    levels.set(id,level);(rows[level]??=[]).push(find(id));todo.delete(id);
   }
  }
  rows.forEach((col,i)=>col.forEach((n,j)=>{n.x=i*290;n.y=Math.round(200+(j-(col.length-1)/2)*188-h(n)/2)}));
  select();fit();
 }
 function connect(from,port,to){
  pending=null;
  if(to&&(from===to||find(to).type==='start')){draw();return toast('不能连接自身或开始节点',true)}
  record();s.graph.edges=s.graph.edges.filter(e=>e.from!==from||e.port!==port);
  if(to)s.graph.edges.push(edge(from,to,port));
  select(s.selected);
 }
 function add(type,pt){
  if(s.graph.nodes.length>=40)return toast('最多添加40个节点',true);
  if(type==='start'&&s.graph.nodes.some(n=>n.type==='start'))return toast('画布已有开始节点',true);
  const n=node('n'+Date.now().toString(36)+s.graph.nodes.length,type,0,0);
  if(type==='branch')n.op='includes';
  if(type==='template')n.text='{{input}}';
  if(pt){n.x=Math.round(pt[0]-W/2);n.y=Math.round(pt[1]-h(n)/2)}
  else{n.x=Math.max(0,...s.graph.nodes.map(v=>v.x+264));n.y=150}
  record();s.graph.nodes.push(n);select(n.id);if(!pt)fit();
 }
 const selectField=(label,k,pairs,v)=>`<label>${label}<select data-field="${k}">${options(pairs,v||'')}</select></label>`;
 function config(n){
  const inputField=(title,key,size)=>`<label>${title}<input data-field="${key}" maxlength="${size}" value="${esc(n[key]||'')}"></label>`;
  let html=inputField('节点名称','name',40);
  if(n.type==='start')html+='<p>接收用户提问，写入 {{query}} 和 {{input}}。</p>';
  if(n.type==='branch')html+=selectField('判断当前输入','op',Object.entries(ops),n.op)+inputField('匹配文本','match',200);
  if(n.type==='knowledge')html+=selectField('知识库','book',[['','请选择'],...pairs(books())],n.book)+'<p>检索最相关的3条片段，写入 {{context}}。</p>';
  if(n.type==='tool')html+=selectField('已授权工具','tool',[['','请选择'],...tools().map(x=>[x.key,x.name])],n.tool)+'<p>将当前输入传给工具，结果写入 {{context}}。</p>';
  if(n.type==='llm')html+=selectField('对话模型','model',[['','跟随智能体模型'],...pairs(models())],n.model);
  if(['template','end','llm'].includes(n.type)){
   html+=`<label>${({template:'文本模板',end:'最终回复 · 留空沿用上一步',llm:'附加系统指令（可选）'})[n.type]}<textarea rows="5" data-field="text" maxlength="3000">${esc(n.text||'')}</textarea></label>`;
   html+=n.type==='llm'?'<p>模型接收当前输入和最近一次检索或工具结果。</p>':'<p>{{query}} 原始提问<br>{{input}} 当前输入<br>{{context}} 最近的检索或工具结果</p>';
  }
  const targets=s.graph.nodes.filter(v=>v!==n&&v.type!=='start').map(v=>[v.id,v.name]);
  for(const p of ports(n))html+=selectField(exits[p],'link-'+p,[['','未连接'],...targets],s.graph.edges.find(e=>e.from===n.id&&e.port===p)?.to);
  return html+button('remove','删除节点','删除节点及相关连线','link red');
 }
 function runView(){
  const r=s.result;
  return selectField('默认对话模型','preview',[['','未指定'],...pairs(models())],s.model)+
   `<label>测试输入<textarea rows="3" maxlength="5000" data-field="q">${esc(s.q)}</textarea></label>
   <p>${S.demo?'离线模拟 · 不调用外部服务':'试运行按实际模型用量计费。'}</p>
   ${!S.demo&&hasRemote()?'<label class="wfConsent"><input type="checkbox" id="wfConsent">允许本次向外部模型或MCP服务发送相关数据</label>':''}
   ${button('run',s.busy?'执行中…':'开始运行','','primary')}
   ${s.error?'<p class="red">'+esc(s.error)+'</p>':''}
   ${r?`<h4>输出 · ${r.ms}ms</h4><div class="wfOutput">${esc(r.content)}</div><h4>执行路径 · ${r.usage.calls}次模型调用</h4>
    ${r.path.map((p,i)=>`<details><summary>${i+1}. ${esc(p.name)} ${p.port==='next'?'':exits[p.port]} · ${p.ms}ms</summary><p>${esc(p.output)}</p></details>`).join('')}`:''}`;
 }
 function hasRemote(){
  return s.graph.nodes.some(n=>n.type==='llm'&&row(models(),n.model||s.model).external||n.type==='tool'&&tools().some(t=>t.key===n.tool&&t.kind==='mcp'));
 }
 function select(id,testing=false){
  pending=null;s.selected=id;s.testing=testing;
  const el=side(),n=find(id),was=el.hidden;
  board().classList.toggle('testing',testing);
  el.hidden=!n&&!testing;
  el.innerHTML=el.hidden?'':`<header>${testing?'试运行':badge(n.type)+kinds[n.type][0]}${button('close','×','关闭面板','link')}</header>${testing?runView():config(n)}`;
  draw();
  if(was!==el.hidden||testing){
   if(testing||el.hidden)fit();
   else if(n){
    s.x=Math.max(left()-n.x*s.zoom,Math.min(s.x,board().clientWidth-24-(n.x+W)*s.zoom));camera();
   }
  }
 }
 function coords(e){
  const r=board().getBoundingClientRect();
  return [(e.clientX-r.left-s.x)/s.zoom,(e.clientY-r.top-s.y)/s.zoom];
 }
 function down(e){
  if(e.button!==0||s.busy||e.target.closest('.wfControls,.wfTip,.hit'))return;
  const card=e.target.closest('[data-node]'),id=card?.dataset.node,port=e.target.closest('[data-port]')?.dataset.port,add=e.target.closest('[data-add]')?.dataset.add;
  if(pending&&id&&!port)return connect(pending.from,pending.port,id);
  if(port)pending={from:id,port};else pending=null;
  drag={id,add,port,x:e.clientX,y:e.clientY,ox:id?find(id).x:s.x,oy:id?find(id).y:s.y,card};
  board().focus({preventScroll:true});board().setPointerCapture(e.pointerId);e.preventDefault();
  if(port)draw();
 }
 function move(e){
  if(!drag){if(pending)wires(coords(e));return}
  const d=drag,dx=e.clientX-d.x,dy=e.clientY-d.y;
  if(!d.moved&&Math.hypot(dx,dy)<4)return;
  if(d.port)wires(coords(e));
  else if(d.add){
   if(!d.ghost){
    d.ghost=document.createElement('div');d.ghost.className='wfGhost';d.ghost.textContent=kinds[d.add][0];board().append(d.ghost);
   }
   d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';
  }else if(d.id){
   if(!d.moved)record();
   const n=find(d.id);n.x=Math.round(d.ox+dx/s.zoom);n.y=Math.round(d.oy+dy/s.zoom);
   d.card.style.left=n.x+'px';d.card.style.top=n.y+'px';wires();
  }else{s.x=d.ox+dx;s.y=d.oy+dy;camera()}
  d.moved=true;
 }
 function up(e){
  const d=drag;if(!d)return;
  drag=null;d.ghost?.remove();
  const el=document.elementFromPoint(e.clientX,e.clientY);
  if(e.type==='pointercancel'){pending=null;draw();return}
  if(d.add){
   if(!d.moved||el?.closest('.wfBoard')&&!el.closest('.wfPalette'))add(d.add,d.moved?coords(e):null);
  }else if(d.port){
   const target=el?.closest('[data-node]')?.dataset.node;
   if(d.moved&&target)connect(d.id,d.port,target);
   else{if(d.moved)pending=null;draw()}
  }else if(!d.moved)select(d.id);
  else if(d.id)select(s.selected,s.testing);
 }
 async function action(k){
  if(s.busy)return;
  if(k==='save'||k==='publish'||k==='run'){
   const local=s;
   try{
    const confirmed=!!$('#wfConsent')?.checked;
    if(k==='run'&&!S.demo&&hasRemote()&&!confirmed)return toast('请确认允许向外部服务发送数据',true);
    s.busy=true;$('.wf').inert=true;
    if(k==='run'){
     s.result=null;s.error='';select(null,true);
     local.result=await api('workflows/run',{tenant:s.tenant,graph:s.graph,model:s.model,q:s.q,confirmed});
    }else{
     const result=await api('workflows/save',{op:k,id:s.id,revision:s.revision,tenant:s.tenant,name:s.name,graph:s.graph});
     if(s!==local)return;
     Object.assign(s,result,{dirty:false,changed:false});
     await reload(false);
     const saved=list().find(w=>w.id===result.id);
     if(saved&&saved.revision===result.revision){local.graph=structuredClone(saved.draft);local.name=saved.name}
     toast(k==='save'?'草稿已保存':'已发布 v'+result.version+'，可在智能体管理中关联');
    }
   }catch(err){if(k==='run')local.error=err.message;else toast(err.message,true)}
   finally{
    local.busy=false;
    if(s===local&&page==='workflow'){
     $('.wf').inert=false;
     if(k==='run')select(null,true);else renderContent();
    }
   }
  }else if(k==='bind')agentStudio.chooseWorkflow(s.tenant);
  else if(k==='delete'){
   const w=s;
   pop('删除工作流',note('将删除「'+esc(w.name)+'」的草稿和所有版本。已关联的工作流需要先在智能体中解除关联。'),async()=>{
    await api('workflows/save',{op:'delete',tenant:w.tenant,id:w.id,revision:w.revision});
    modal.close();reset();await reload(false);renderContent();
   },'确认删除');
  }else if(k==='remove'){
   record();s.graph.nodes=s.graph.nodes.filter(n=>n.id!==s.selected);
   s.graph.edges=s.graph.edges.filter(e=>e.from!==s.selected&&e.to!==s.selected);select();
  }else if(k==='test')select(null,true);
  else if(k==='close')select();
  else if(k==='fit')fit();
  else if(k==='layout')layout();
  else if(k==='undo'||k==='redo')historyStep(k==='undo');
  else if(k==='plus'||k==='minus')zoom(k==='plus'?1.18:1/1.18);
 }
 function mount(){
  const b=board();if(!b)return;
  drag=pending=null;
  $('#wfTitle').oninput=e=>{s.name=e.target.value;s.dirty=s.changed=true;$('#wfStatus').textContent=status()};
  $('#wfPick').onchange=e=>{
   const w=list().find(v=>v.id===e.target.value);e.target.value=s.id;
   if(w)guard(()=>{load(w);renderContent()});
  };
  $('.wf').inert=!!s.busy;
  $('.wf').onclick=e=>{
   const key=e.target.closest('[data-wf]')?.dataset.wf;
   if(key)action(key);
   if(e.detail===0&&e.target.closest('[data-add]'))add(e.target.closest('[data-add]').dataset.add);
  };
  b.onpointerdown=down;b.onpointermove=move;b.onpointerup=b.onpointercancel=up;
  b.ondblclick=e=>{
   const idx=e.target.dataset.cut;if(idx==null)return;
   record();s.graph.edges.splice(+idx,1);select(s.selected);
  };
  b.onwheel=e=>{
   e.preventDefault();const r=b.getBoundingClientRect();zoom(e.deltaY<0?1.1:1/1.1,e.clientX-r.left,e.clientY-r.top);
  };
  $('.wf').onkeydown=e=>{
   if(e.key==='Escape')select();
   if(e.target.matches('input,textarea,select'))return;
   if((e.ctrlKey||e.metaKey)&&e.key==='z'){e.preventDefault();historyStep(!e.shiftKey)}
   if(e.key==='Delete'&&s.selected)action('remove');
  };
  side().oninput=e=>{
   const el=e.target,k=el.dataset.field;if(!k)return;
   if(k==='q'){s.q=el.value;if($('#wfConsent'))$('#wfConsent').checked=false;return}
   if(k==='preview'){s.model=el.value;s.result=null;select(null,true);return}
   if(k.startsWith('link-'))return connect(s.selected,k.slice(5),el.value);
   if(!el.dataset.edit){record();el.dataset.edit='1'}
   find(s.selected)[k]=el.value;draw();
  };
  side().onfocusout=e=>{delete e.target.dataset.edit};
  select(s.selected,s.testing);fit();
 }
 return {page:pageView,mount,reset};
})();
