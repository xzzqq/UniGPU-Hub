import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer as http} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from '../server.mjs';
import {agentView,saveAgent,runAgentChat} from '../lib/agents.mjs';
import {agentConnectors} from '../lib/agent-connectors.mjs';
import {infer} from '../lib/inference.mjs';
import {seed,token} from '../lib/data.mjs';
import {demoHTML} from '../build-demo.mjs';
import {runInNewContext} from 'node:vm';

const bot={tenant:'ai',name:'助手',model:'llm',prompt:'回答问题',skills:[{name:'调试',text:'先给出结论'}],
 books:['kb'],tools:['inventory'],top:2,history:1,limit:1024,temperature:0.3,mode:'always'};
const make=()=>{
 const s=seed(true),u=s.users[0];
 s.jobs.unshift({id:'llm',name:'q4',task:'chat',tenant:'ai',kind:'model',node:s.nodes.find(n=>n.tenant==='ai').id,status:'running',input:1,output:2});
 return {s,u};
};
const listen=async(t,server)=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return 'http://127.0.0.1:'+server.address().port;
};
test('agent HTTP endpoints save drafts, publish snapshots, isolate owners, charge and delete',async t=>{
 const url=await listen(t,createServer({UNIGPU_MODE:'demo'},{memory:true}));
 let cookie='';
 const api=async(path,b,status=200)=>{
  const r=await fetch(url+'/api/'+path,{method:b?'POST':'GET',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(b)});
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  const v=await r.json();assert.equal(r.status,status,v.error);return v;
 };
 const users=(await api('info')).accounts;
 const login=i=>api('login',{account:users[i].account,pw:users[i].demoPassword});
 await login(0);
 const j=(await api('state')).jobs.find(j=>j.tenant==='ai'&&j.kind==='model'&&j.status==='running'&&(!j.task||j.task==='chat'));
 const config={...bot,model:j.id,tools:['inventory','clock']};
 const a=await api('agents/save',{config,op:'publish'});
 assert.equal(a.version,1);
 const updated=await api('agents/save',{...a,op:'save',config:{...config,books:[],tools:[]}});
 await api('agents/save',{...a,op:'save',config},409);
 const q='如何申请GPU开发环境？';
 const reply=await api('agents/chat',{id:a.id,q,published:true});
 assert.equal(reply.sources[0].book,'研发团队使用手册');assert.equal(reply.trace.length,2);
 assert.match(reply.content,/模拟回复/);
 const answer=await api('agents/chat',{id:a.id,q:'然后呢',config:{...config,books:[],tools:[]},history:[{role:'user',content:q},{role:'assistant',content:reply.content}]});
 assert.match(answer.content,/上一轮/);assert.equal(answer.trace.length,0);
 const view=await api('state');
 assert.equal(view.ledger.filter(x=>x.agent===a.id).length,2);
 assert.deepEqual(view.agents[0].draft.tools,[]);assert.deepEqual(view.agents[0].published.tools,config.tools);
 await login(3);
 assert.equal((await api('state')).agents.length,0);
 await api('agents/chat',{id:a.id,q,published:true},404);
 await api('agents/save',{...updated,op:'delete'},404);
 await login(0);
 await api('agents/save',{...updated,op:'delete'});
 assert.equal((await api('state')).agents.length,0);
});
test('offline demo can compile agent UI, save the initial assistant and answer a knowledge question',async()=>{
 const js=demoHTML.split('<script>')[1].split('</script>')[0].trim().replace(/init\(\);$/,'');
 const noop=()=>{},el={addEventListener:noop,classList:{add:noop,contains:()=>false}};
 const context={crypto,structuredClone,URLSearchParams,console,document:{querySelector:()=>el,addEventListener:noop,documentElement:el},window:el,localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{},setInterval:noop,bot};
 const result=await runInNewContext(js+`
 (async()=>{
  await api('login',{account:'admin',pw:'UniGPU@Demo01'});S=await api('state');
  const html=agentStudio.page();
  const model=S.jobs.find(j=>j.kind==='model'&&j.tenant==='ai'&&active(j)&&(!j.task||j.task==='chat')).id;
  const saved=await api('agents/save',{op:'publish',config:{...bot,model}});
  return [html,await api('agents/chat',{id:saved.id,published:true,q:'GPU开发'})];
 })()`,context);
 assert.match(result[0],/智能体编排/);assert.match(result[1].content,/GPU/);
});
test('empty drafts can be saved before a tenant onboards its first model',async()=>{
 const {s,u}=make(),config={...bot,model:''};
 const saved=saveAgent(s,u,{op:'save',config},{demo:true});
 assert.ok(saved.id);
 assert.throws(()=>saveAgent(s,u,{...saved,op:'publish',config},{demo:true}),/对话模型/);
 await assert.rejects(runAgentChat(s,u,{config,q:'test'},{demo:true}),/对话模型/);
});
test('rejects unauthorized resources, escalation, invalid roles and fabricated tools',async()=>{
 const {s,u}=make();
 for(const diff of [{tenant:'tech'},{books:['missing']},{model:'unknown'},{tools:['unknown']},{history:11},{skills:[{}]}]){
  assert.throws(()=>saveAgent(s,u,{config:{...bot,...diff},op:'save'},{demo:true}));
 }
 assert.throws(()=>saveAgent(s,s.users[1],{config:bot,op:'publish'},{demo:true}));
 await assert.rejects(runAgentChat(s,u,{config:bot,q:'hello',history:[{role:'system',content:'x'}]},{demo:true}),/历史/);
 await assert.rejects(runAgentChat(s,u,{config:{...bot,mode:'auto'},q:'hello'},{tools:[],charge:()=>{},
  complete:async()=>({input:3,output:2,calls:[{type:'function',id:'x',function:{name:'shell',arguments:'{}'}}]})}),/未授权/);
});
test('real read-only SQLite, MCP handshake, SSE, scoped catalog, OpenAI tool calls and itemized usage',async t=>{
 const root=mkdtempSync(join(tmpdir(),'unigpu-agents-')),path=join(root,'assets.sqlite'),file=join(root,'tools.json');
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}));
 const db=new DatabaseSync(path);
 db.exec("CREATE TABLE stock(model text,n int);INSERT INTO stock VALUES ('L20',4)");db.close();
 const secret=token(),events=[],messages=[];
 const url=await listen(t,http(async(req,res)=>{
  if(req.method==='DELETE'){events.push('closed');res.writeHead(204);res.end();return}
  let data='';for await(const c of req)data+=c;
  const b=JSON.parse(data);
  if(req.url==='/llm'){
   messages.push(b);
   const message=b.tools?{content:null,tool_calls:b.tools.map((t,i)=>({type:'function',id:'id'+i,function:{name:t.function.name,arguments:JSON.stringify({query:'L20'})}}))}:{content:'库存为4张'};
   return res.end(JSON.stringify({usage:{prompt_tokens:7,completion_tokens:5},choices:[{message}]}));
  }
  assert.equal(req.headers.authorization,'Bearer '+secret);events.push(b.method);
  if(b.method==='initialize'){
   res.setHeader('Mcp-Session-Id','abc');
   return res.end(JSON.stringify({jsonrpc:'2.0',id:b.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}}}}));
  }
  assert.equal(req.headers['mcp-session-id'],'abc');
  if(b.method==='notifications/initialized'){res.writeHead(202);return res.end()}
  assert.deepEqual(b.params,{name:'price',arguments:{model:'L20'}});
  res.setHeader('content-type','text/event-stream');
  res.end('data: '+JSON.stringify({jsonrpc:'2.0',id:b.id,result:{content:[{type:'text',text:'price=100'}]}})+'\n\n');
 }));
 const tools=[{kind:'db',tenant:'ai',key:'stock',name:'库存',description:'GPU数量',path,sql:'SELECT n FROM stock WHERE model=?'},
  {kind:'mcp',tenant:'ai',key:'price',name:'报价',description:'GPU价格',url:url+'/mcp',readOnly:true,tool:'price',field:'model',tokenEnv:'MCP_KEY'}];
 writeFileSync(file,JSON.stringify(tools));
 const env={UNIGPU_AGENT_TOOLS_FILE:file,MCP_KEY:secret},ports=agentConnectors(env,false);
 const {s,u}=make();
 const catalog=JSON.stringify(agentView(s,u,ports));for(const value of [secret,'SELECT','assets.sqlite','/mcp'])assert.ok(!catalog.includes(value));
 await assert.rejects(ports.invoke('tech','stock','L20'),/授权/);
 assert.equal(await ports.invoke('ai','stock',"' OR 1=1"),'[]');
 s.jobs[0].external=true;s.jobs[0].model='llm';
 const bills=[];
 const args={config:{...bot,tools:['stock','price'],mode:'auto'},q:'查询GPU L20库存',history:[{role:'user',content:'a'},{role:'assistant',content:'b'}]};
 const runtime={...ports,charge:x=>bills.push(x),complete:(j,p)=>infer(s,j,p,{},()=>({url:url+'/llm',secret:'test'}))};
 await assert.rejects(runAgentChat(s,u,args,runtime),/确认/);
 const reply=await runAgentChat(s,u,{...args,confirmed:true},runtime);
 assert.deepEqual(events,['initialize','notifications/initialized','tools/call','closed']);
 assert.equal(messages[0].messages[1].content,'a');
 assert.match(messages[0].messages[0].content,/先给出结论/);
 assert.match(messages[0].messages[0].content,/知识库检索结果/);
 assert.match(messages[1].messages.at(-2).content,/"n":4/);
 assert.match(messages[1].messages.at(-1).content,/price=100/);
 assert.equal(bills.length,2);assert.equal(reply.usage.input,14);assert.equal(reply.content,'库存为4张');
 tools[1].readOnly=false;writeFileSync(file,JSON.stringify(tools));
 assert.throws(()=>agentConnectors(env,false),/只读/);
});
