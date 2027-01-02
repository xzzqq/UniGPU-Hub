import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../lib/data.mjs';
import {storeWorkflow,testWorkflow as preview,agentView,saveAgent,runAgentChat} from '../lib/agents.mjs';
import {runApplication} from '../lib/apps.mjs';
import {createServer} from '../server.mjs';

const node=(id,type,extra={})=>({id,type,name:id,x:0,y:20,...extra});
const edge=(from,to,port='next')=>({from,to,port});
const graph=()=>({
 nodes:[node('s','start'),node('b','branch',{match:'申请'}),node('t','template',{text:'办理 {{query}}'}),
  node('m','llm'),node('e','end',{text:'结果 {{input}}'})],
 edges:[edge('s','b'),edge('b','t','yes'),edge('b','m','no'),edge('t','e'),edge('m','e')]
});
function fixture(){
 const s=seed(true),u=s.users[0],charges=[];
 const env={demo:true,charge:line=>charges.push(line),record:()=>{}};
 const model=s.jobs.find(j=>j.tenant==='ai'&&j.kind==='model'&&j.status==='running'&&(!j.task||j.task==='chat')).id;
 const request={tenant:'ai',name:'问答',op:'publish',graph:graph()};
 const config={tenant:'ai',name:'助手',model,prompt:'请回答',temperature:0.3,limit:500,history:1,top:3,skills:[]};
 return {s,u,request,env,config,charges};
}
test('published agent and app pin workflow versions, deletion checks drafts and releases',async()=>{
 const {s,u,request,env,config,charges}=fixture();
 const v1=storeWorkflow(s,u,request,env);
 const a=saveAgent(s,u,{op:'publish',config:{...config,workflow:v1}},env);
 request.graph.nodes[2].text='新版';
 const v2=storeWorkflow(s,u,{...request,...v1},env);
 assert.equal(v2.version,2);
 const reply=await runApplication(s,u,a.id,'gallery',{q:'申请GPU'},env);
 assert.equal(reply.content,'结果 办理 申请GPU');
 assert.equal(reply.path,undefined);
 assert.equal(charges.length,0);
 const q='介绍产品',agent=await runAgentChat(s,u,{id:a.id,published:true,q},env);
 assert.equal(agent.usage.calls,1);
 assert.deepEqual(agent.path.map(p=>p.id),['s','b','m','e']);
 assert.equal(charges.length,1);
 assert.equal(charges[0].agent,a.id);
 const other={...config,workflow:v2,name:'助手2'};
 saveAgent(s,u,{op:'save',config:other},env);
 assert.equal((await runAgentChat(s,u,{config:other,q:'申请'},env)).content,'结果 新版');
 saveAgent(s,u,{...a,op:'save',config},env);
 assert.throws(()=>storeWorkflow(s,u,{...request,...v2,op:'delete'},env),/解除关联/);
 assert.throws(()=>storeWorkflow(s,u,{...request,...v1},env),/重新载入/);
 assert.throws(()=>saveAgent(s,u,{op:'save',config:{...other,workflow:{...v2,version:3}}},env),/未发布/);
});
test('draft can be incomplete but execution rejects incomplete, duplicate, cyclic and unreachable paths',async()=>{
 const {s,u,request:r,env}=fixture();
 r.graph.edges.pop();
 const saved=storeWorkflow(s,u,{...r,op:'save'},env);
 assert.equal(saved.version,0);
 await assert.rejects(preview(s,u,r,env),/请连接/);
 r.graph.edges.push(edge('m','b'));
 assert.throws(()=>storeWorkflow(s,u,{...r,...saved},env),/循环/);
 r.graph=graph();r.graph.nodes.push(node('extra','end'));
 await assert.rejects(preview(s,u,r,env),/无法从开始/);
 r.graph=graph();r.graph.edges.push(edge('s','e'));
 await assert.rejects(preview(s,u,r,env),/只能连接一次/);
 assert.equal(s.workflows[0].versions.length,0);
});
test('workflow ownership, tenant and tool permissions checked again at use',async()=>{
 const {s,u,request:r,env,config}=fixture();
 const other={...u,id:'other'};
 const workflow=storeWorkflow(s,u,r,env);
 assert.deepEqual(agentView(s,other,env).workflows,[]);
 assert.throws(()=>storeWorkflow(s,other,{...r,...workflow,op:'delete'},env),/无权/);
 assert.throws(()=>saveAgent(s,other,{op:'save',config:{...config,workflow}},env),/无权关联/);
 assert.throws(()=>storeWorkflow(s,{...other,role:'audit'},r,env),/无权/);
 r.graph.nodes[2]=node('t','tool',{tool:'inventory'});
 r.graph.nodes[4].text='{{query}} {{context}}';
 const result=await preview(s,u,{...r,q:'申请'},env);
 assert.match(result.content,/申请 .*GPU总数/);
 const v2=storeWorkflow(s,u,{...r,...workflow},env);
 s.disabledTools=[{tenant:'ai',key:'inventory'}];
 await assert.rejects(runAgentChat(s,u,{config:{...config,workflow:v2},q:'申请'},env),/已启用/);
 r.graph.nodes[2]=node('t','knowledge',{book:'kb'});
 const hit=await preview(s,u,{...r,q:'如何申请GPU开发环境？'},env);
 assert.ok(hit.sources.length);assert.ok(hit.content.includes(hit.sources[0].content));
 s.books.find(x=>x.id==='kb').tenant='other';
 await assert.rejects(preview(s,u,{...r,q:'申请'},env),/本租户/);
});
test('real execution adapter requires MCP consent and passes tool output to the model',async()=>{
 const {s,u,config}=fixture();
 const g={nodes:[node('s','start'),node('t','tool',{tool:'lookup'}),node('m','llm'),node('e','end')],
  edges:[edge('s','t'),edge('t','m'),edge('m','e')]};
 const tools=[{tenant:'ai',kind:'mcp',key:'lookup',name:'查询'}],calls=[];
 const env={demo:false,tools,invoke:async(t,k,q)=>{calls.push([t,k,q]);return '42 GPUs'},
  complete:async(j,p)=>{assert.match(p.messages[0].content,/42 GPUs/);return {content:'答案',input:5,output:2}},charge:()=>{}};
 const body={graph:g,tenant:'ai',model:config.model,q:'how many?'};
 await assert.rejects(preview(s,u,body,env),/确认/);
 assert.equal(calls.length,0);
 assert.equal((await preview(s,u,{...body,confirmed:true},env)).content,'答案');
 assert.deepEqual(calls,[['ai','lookup','how many?']]);
});
test('HTTP editor saves and loads layout, publishes and runs both paths',async t=>{
 const server=createServer({UNIGPU_MODE:'demo'},{memory:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 let cookie='';
 const api=async(path,body,status=200)=>{
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method:body?'POST':'GET',
   headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  const v=await r.json();assert.equal(r.status,status,v.error);return v;
 };
 const account=(await api('info')).accounts[0];
 await api('login',{account:account.account,pw:account.demoPassword});
 const b={op:'save',name:'测试',graph:graph(),tenant:'ai'};
 b.graph.nodes[2].x=760;
 const draft=await api('workflows/save',b);
 const state=await api('state');
 assert.equal(state.workflows[0].draft.nodes[2].x,760);
 const v=await api('workflows/save',{...b,...draft,op:'publish'});
 assert.equal(v.version,1);
 const model=state.jobs.find(j=>j.tenant==='ai'&&j.kind==='model'&&j.status==='running'&&(!j.task||j.task==='chat')).id;
 assert.equal((await api('workflows/run',{...b,model,q:'申请'})).usage.calls,0);
 assert.equal((await api('workflows/run',{...b,model,q:'你好'})).usage.calls,1);
 await api('workflows/save',{...b,...v,op:'delete'});
 assert.deepEqual((await api('state')).workflows,[]);
});
