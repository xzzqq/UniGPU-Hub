import {check,id,str,search} from './data.mjs';
import {event,inScope} from './control.mjs';

const wfMember=u=>u&&!u.disabled&&['admin','operator','user'].includes(u.role);
const wfOwner=(u,w)=>wfMember(u)&&w.owner===u.id&&inScope(u,w);
const wfKinds=['start','branch','template','knowledge','tool','llm','end'];
const wfPorts=n=>n.type==='end'?[]:n.type==='branch'?['yes','no']:['next'];
const wfText=(v,limit=100)=>v==null||v===''?'':str(v,limit);
function wfTenant(s,u,t){
 check(wfMember(u)&&s.tenants.some(x=>x.id===t)&&inScope(u,{tenant:t}),'无权使用该租户的工作流',403);
}
function wfModel(s,u,tenant,key){
 return [...s.jobs,...(u.role==='user'?[]:s.externals||[])].find(j=>j.tenant===tenant&&j.id===key&&j.kind==='model'&&(!j.task||j.task==='chat'));
}
function wfRemote(s,u,t,g,tools){
 return g.nodes.some(n=>n.type==='llm'&&n.model&&wfModel(s,u,t,n.model)?.external||
  n.type==='tool'&&tools.some(x=>x.tenant===t&&x.key===n.tool&&x.kind==='mcp'));
}
export function workflowView(s,u,tools){
 if(!wfMember(u))return [];
 return (s.workflows||[]).filter(w=>wfOwner(u,w)).map(({versions,...w})=>({...w,versions:versions.map(v=>({
  name:v.name,version:v.version,time:v.time,remote:wfRemote(s,u,w.tenant,v.graph,tools)
 }))}));
}
function wfGraph(s,u,t,g,tools,strict){
 check(Array.isArray(g?.nodes)&&g.nodes.length<=40&&Array.isArray(g.edges)&&g.edges.length<=80,'工作流最多40个节点、80条连线');
 const index=new Map(),outputs=new Map();
 const nodes=g.nodes.map(x=>{
  check(typeof x?.id==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(x.id)&&!index.has(x.id)&&wfKinds.includes(x.type),'节点类型或标识无效');
  check([x.x,x.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=50000),'节点坐标超出范围');
  const n={id:x.id,type:x.type,name:str(x.name,40),x:Math.round(x.x),y:Math.round(x.y)};
  if(['template','end','llm'].includes(n.type))n.text=wfText(x.text,3000);
  if(n.type==='template'&&strict)check(n.text,n.name+'需要填写模板');
  if(n.type==='branch'){
   n.op=x.op||'includes';
   check(['includes','equals','starts'].includes(n.op),'条件运算符无效');
   n.match=wfText(x.match,200);
   if(strict)check(n.match,n.name+'需要填写匹配内容');
  }
  if(n.type==='knowledge'){
   n.book=wfText(x.book);
   if(strict)check(s.books.some(v=>v.tenant===t&&v.id===n.book),n.name+'需要选择本租户知识库',403);
  }
  if(n.type==='tool'){
   n.tool=wfText(x.tool);
   if(strict)check(tools.some(v=>v.tenant===t&&v.key===n.tool&&!v.disabled),n.name+'需要选择已启用的工具',403);
  }
  if(n.type==='llm'){
   n.model=wfText(x.model);
   if(strict&&n.model)check(wfModel(s,u,t,n.model),n.name+'无法使用此模型',403);
  }
  index.set(n.id,n);outputs.set(n.id,new Map());
  return n;
 });
 const edges=g.edges.map(e=>{
  const from=index.get(e?.from),to=index.get(e?.to);
  check(from&&to&&from!==to&&to.type!=='start'&&wfPorts(from).includes(e.port),'连线端点无效');
  check(!outputs.get(from.id).has(e.port),from.name+'的同一出口只能连接一次');
  outputs.get(from.id).set(e.port,to);
  return {from:from.id,to:to.id,port:e.port};
 });
 if(strict){
  const starts=nodes.filter(n=>n.type==='start');
  check(starts.length===1,'请保留一个开始节点');
  check(nodes.some(n=>n.type==='end'),'请添加结束节点');
  const stack=new Set(),done=new Set();
  function visit(n){
   if(done.has(n))return;
   check(!stack.has(n),'检测到循环连线，请检查「'+n.name+'」');
   stack.add(n);
   for(const port of wfPorts(n)){
    const next=outputs.get(n.id).get(port);
    check(next,'请连接「'+n.name+'」的'+({yes:'满足',no:'否则',next:'输出'})[port]+'端口');
    visit(next);
   }
   stack.delete(n);done.add(n);
  }
  visit(starts[0]);
  const orphan=nodes.find(n=>!done.has(n));
  if(orphan)check(false,'节点「'+orphan.name+'」无法从开始节点到达');
  check(nodes.filter(n=>n.type==='llm').length<=6&&nodes.filter(n=>n.type==='tool').length<=6,'模型和工具节点各不超过6个');
 }
 return {nodes,edges};
}
export function saveWorkflow(s,u,b,tools){
 wfTenant(s,u,b.tenant);
 const list=s.workflows??=[];
 const w=b.id?list.find(x=>x.id===b.id&&x.tenant===b.tenant&&wfOwner(u,x)):null;
 if(b.id)check(w,'工作流不存在或无权访问',404);
 if(w)check(b.revision===w.revision,'工作流已更新，请重新载入后再保存',409);
 if(b.op==='delete'){
  check(w,'请选择工作流');
  check(!s.agents?.some(a=>[a.draft,a.published].some(c=>c?.workflow?.id===w.id)),'仍有智能体草稿或发布版本关联，请先解除关联并重新发布',409);
  list.splice(list.indexOf(w),1);event(s,u,'删除工作流',w.name);return {};
 }
 check(['save','publish'].includes(b.op),'未知工作流操作');
 const name=str(b.name,64),publish=b.op==='publish';
 check(!list.some(x=>x!==w&&x.owner===u.id&&x.tenant===b.tenant&&x.name===name),'工作流名称已存在',409);
 check(w||list.filter(x=>x.owner===u.id).length<100,'最多保存100个工作流');
 const graph=wfGraph(s,u,b.tenant,b.graph,tools,publish);
 const entry=w||{id:id(),owner:u.id,tenant:b.tenant,revision:0,versions:[]};
 if(publish)check(entry.versions.length<100,'版本数量已达100，请另存为新工作流');
 if(!w)list.unshift(entry);
 Object.assign(entry,{name,draft:graph,updated:Date.now(),revision:entry.revision+1});
 if(publish)entry.versions.push({name,version:entry.versions.length+1,time:entry.updated,graph:structuredClone(graph)});
 event(s,u,publish?'发布工作流':'保存工作流草稿',name+(publish?' v'+entry.versions.length:''));
 return {id:entry.id,revision:entry.revision,version:entry.versions.length};
}
export function resolveWorkflow(s,u,t,ref,tools){
 const w=s.workflows?.find(x=>x.id===ref.id&&x.tenant===t&&wfOwner(u,x));
 const v=w?.versions.find(x=>x.version===ref.version);
 check(v,'无权关联该工作流或该版本未发布',403);
 const graph=wfGraph(s,u,t,v.graph,tools,true);
 return {graph,remote:wfRemote(s,u,t,graph,tools),ref:{id:w.id,version:v.version,name:v.name}};
}
export function workflowPreview(s,u,b,tools){
 wfTenant(s,u,b.tenant);
 const graph=wfGraph(s,u,b.tenant,b.graph,tools,true);
 return {graph,remote:wfRemote(s,u,b.tenant,graph,tools)};
}
// Exactly one path executes. Branches can merge but cannot fan out or loop.
export async function executeWorkflow(s,graph,q,generate,invoke){
 const start=Date.now(),query=str(q,5000),steps=[],path=[],trace=[],sources=[],usage={input:0,output:0,calls:0},skills=new Set();
 let n=graph.nodes.find(x=>x.type==='start'),value=query,context='',model='工作流直接回复';
 const fill=text=>text.replace(/\{\{(query|input|context)\}\}/g,(_,k)=>({query,input:value,context})[k]);
 for(let i=0;i<graph.nodes.length;i++){
  const now=Date.now();
  let port='next';
  if(n.type==='branch'){
   const yes=n.op==='equals'?value===n.match:n.op==='starts'?value.startsWith(n.match):value.includes(n.match);
   port=yes?'yes':'no';
  }else if(n.type==='template'||n.type==='end'){
   if(n.text)value=fill(n.text);
  }else if(n.type==='knowledge'){
   const book=s.books.find(x=>x.id===n.book);
   const hits=search(s,book.id,value.slice(0,300)).slice(0,3).map(x=>({...x,book:book.name}));
   sources.push(...hits);context=hits.map(x=>x.content).join('\n');
  }else if(n.type==='tool'){
   const r=await invoke(n.tool,value);
   trace.push(r);context=r.content;
  }else if(n.type==='llm'){
   const r=await generate(n,value,context);
   for(const k of Object.keys(usage))usage[k]+=r.usage[k];
   for(const x of r.skills)skills.add(x);
   trace.push(...r.trace);sources.push(...r.sources);model=r.model;value=r.content;
  }
  check(value.length<=32000,'「'+n.name+'」输出超过32000字符');
  const elapsed=Date.now()-now;
  steps.push(n.name+(port==='next'?'':port==='yes'?' · 满足':' · 否则')+' · '+elapsed+'ms');
  path.push({id:n.id,name:n.name,ms:elapsed,port,output:(['tool','knowledge'].includes(n.type)?context:value).slice(0,1200)});
  if(n.type==='end'){
   check(value.trim(),'结束节点输出为空，请检查输入变量');
   return {content:value,steps,path,ms:Date.now()-start,usage,model,trace,sources,skills:[...skills]};
  }
  const next=graph.edges.find(e=>e.from===n.id&&e.port===port);
  n=graph.nodes.find(x=>x.id===next.to);
 }
 check(false,'流程未到达结束节点');
}
