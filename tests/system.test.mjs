import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from '../server.mjs';
import {dockerArgs,inventory,k8sInfo} from '../agent.mjs';
import {token} from '../lib/data.mjs';

const credentials={admin:token(),security:token(),audit:token()};
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>server.close(resolve));
async function setup(t,extra={},memory=true){
 const env={UNIGPU_MODE:'live',...extra};
 const srv=createServer(env,{memory,credentials});
 const base=await listen(srv);
 t.after(async()=>{if(srv.listening)await close(srv)});
 function client(){
  let cookie='';
  async function call(path,data,status=200,headers={}){
   const resp=await fetch(base+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',cookie,...headers},body:data?JSON.stringify(data):undefined});
   const value=resp.headers.get('content-type').includes('json')?await resp.json():await resp.text();
   assert.equal(resp.status,status,path+' '+(value.error||''));
   if(resp.headers.has('set-cookie'))cookie=resp.headers.get('set-cookie').split(';')[0];
   return value;
  }
  return {call,login:async(account,pw)=>call('/api/login',{account,pw:pw??(env.UNIGPU_MODE==='demo'?(await call('/api/info')).accounts.find(a=>a.account===account)?.demoPassword:credentials[account])}),
    action:(action,b={},status)=>call('/api/action',{...b,action},status),state:()=>call('/api/state')};
 }
 return {client,srv};
}
const auth=key=>({authorization:'Bearer '+key});
const lab={kind:'lab',cpu:2,ram:4,gpu:1};
async function onboard(t,type='GPU'){
 const {client}=await setup(t,{UNIGPU_HOSTS:JSON.stringify({host1:'http://127.0.0.1'})});
 const c=client();await c.login('admin');
 const {id:tenant}=await c.action('tenant',{name:'Ten',quota:3});
 const {id:node,secret}=await c.action('node',{name:'host1',tenant,kind:'Docker'});
 const info={host:'host1',model:'NVIDIA T4',cpu:16,ram:32,count:2,vram:16,nvidia:true,runtime:true,util:15,mem:42};
 const beat=(reports=[],pw=secret,status=200)=>c.call('/worker/sync',{id:node,kind:'Docker',reports,info},status,auth(pw));
 await beat();
 const {id:cluster}=await c.action('cluster',{name:'pool',tenant,type,nodes:[node]});
 return {c,cluster,node,tenant,beat,client};
}
test('fresh live database, enforce separation of duties and revocation',async t=>{
 const {client}=await setup(t);
 const a=client(),b=client(),c=client();
 await a.call('/api/state',undefined,401);await a.call('/api/login',{account:'admin',demo:true,pw:'incorrect'},401);
 await a.login('admin');await b.login('security');await c.login('audit');
 assert.equal((await a.state()).nodes.length,0);
 await a.action('user',{},403);await b.action('tenant',{name:'test',quota:1},403);await c.action('node',{},403);
 assert.equal((await b.state()).events.length,0);
 assert.ok((await c.state()).events.length>=3);
 await b.action('toggleUser',{id:'admin'},400);
 const pw=token(),{id}=await b.action('user',{name:'Second administrator',account:'other',role:'admin',pw});
 const other=client();await other.login('other',pw);await b.action('toggleUser',{id});
 await other.call('/api/state',undefined,401);
});
test('SSO only accepts the trusted proxy and a provisioned user',async t=>{
 const secret=token(),{client}=await setup(t,{UNIGPU_SSO_SECRET:secret});
 const sec=client();await sec.login('security');
 await sec.action('user',{name:'identity',account:'identity',role:'audit',auth:'sso'});
 const sso=client();await sso.call('/api/sso',{},403,{'x-aaos-user':'identity'});
 await sso.call('/api/sso',{},200,{'x-aaos-user':'identity','x-aaos-proxy-secret':secret});
 assert.equal((await sso.state()).me.account,'identity');
});
test('agent lifecycle, no overlapping slots, stop acknowledgement, Jupyter entry',async t=>{
 const {c,cluster,node,tenant,beat}=await onboard(t);
 await beat([],'wrong',401);
 await c.action('cluster',{name:'dupe',type:'GPU',tenant,nodes:[node]},400);
 const {id}=await c.action('deploy',{...lab,name:'first',cluster});
 await c.action('deploy',{...lab,name:'second',cluster});
 await c.action('deploy',{...lab,name:'third',cluster},400);
 const jobs=(await beat()).jobs;
 assert.deepEqual(jobs.flatMap(j=>j.slots).sort(),[0,1]);
 const one=jobs.find(j=>j.id===id);
 await beat([{id,status:'running',publicPort:34567}]);
 const dest=new URL((await c.call('/api/open',{id})).url);
 assert.equal(dest.pathname,'/lab');assert.equal(dest.searchParams.get('token'),one.secret);
 const shown=await c.state();assert.ok(!JSON.stringify(shown).includes(one.secret));
 await c.action('quota',{id:tenant,quota:1},400);
 await c.action('stop',{id});await c.action('deleteJob',{id},400);
 await beat([{id,status:'running',publicPort:34567}]);await c.action('deploy',{...lab,name:'still reserved',cluster},400);
 await beat([{id,status:'stopped'}]);await c.action('quota',{id:tenant,quota:1});
 await c.action('start',{id},400);await c.action('quota',{id:tenant,quota:2});
 await c.action('drain',{id:node});await c.action('start',{id},400);
 await c.action('drain',{id:node});await c.action('start',{id});
 assert.equal((await beat()).jobs.find(j=>j.id===id).node,node);
 await c.action('deploy',{kind:'app',name:'bad',image:'bad:latest',ram:1,cpu:1,gpu:0,port:80,cluster},400);
});
test('non-streaming model proxy with test upstream, price snapshots, CSV and revocation',async t=>{
 const {c,cluster,tenant,beat,client}=await onboard(t,'MaaS');
 const {id}=await c.action('deploy',{kind:'model',name:'test-model',model:'org/name',input:250,output:750,cluster,gpu:1,cpu:2,ram:8});
 const j=(await beat()).jobs[0];
 let n=0;
 const fake=http.createServer((req,res)=>{
  assert.equal(req.url,'/v1/chat/completions');assert.equal(req.headers.authorization,'Bearer '+j.secret);
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'test reply'}}],usage:++n===3?null:{prompt_tokens:120,completion_tokens:80}}));
 });
 await listen(fake);t.after(()=>close(fake));
 await beat([{id,status:'running',publicPort:fake.address().port}]);
 const api=client(),key=await c.action('key',{tenant,name:'key1'});
 const payload={model:j.name,messages:[{role:'user',content:'test'}]};
 const call=(status=200)=>api.call('/v1/chat/completions',payload,status,auth(key.secret));
 assert.equal((await call()).choices[0].message.content,'test reply');
 await c.action('price',{id,input:100,output:200});
 await call();await call(502);
 const lines=(await c.state()).ledger;
 assert.deepEqual(lines.map(x=>x.amount),[28000,90000]);
 const csv=await c.call('/api/export?job='+id);
 assert.match(csv,/0.00090000/);assert.match(csv,/0.00028000/);
 assert.equal(csv.split('\r\n').length,3);
 await c.action('revoke',{id:key.id});await call(401);
});
test('tenant boundary on lists, jobs, search, ledger and key creation',async t=>{
 const {client}=await setup(t,{UNIGPU_MODE:'demo'});
 const c=client();await c.login('song.ning');
 const s=await c.state();
 assert.ok(s.nodes.length>0&&s.nodes.every(n=>n.tenant==='lab'));
 assert.equal(s.ledger.length,0);
 await c.action('stop',{id:'j0'},403);await c.action('key',{name:'key',tenant:'ai'},403);
 await c.call('/api/search',{book:'kb',q:'GPU'},403);
 assert.equal((await c.call('/api/export?tenant=ai')).split('\r\n').length,1);
 const own=await c.action('book',{name:'Manual',tenant:'lab'});
 await c.action('doc',{book:own.id,name:'a.txt',content:'调度器会分配GPU设备。'});
 const refs=await c.call('/api/search',{book:own.id,q:'GPU设备'});
 assert.match(refs[0].content,/分配/);
});
test('Docker parameter generation, GPU samples and Kubernetes inventory',async()=>{
 const name='0011223344556677',image='quay.io/jupyter/pytorch-notebook:latest';
 const args=dockerArgs({id:name,image,port:8888,kind:'lab',slots:[0,2],secret:token(),cpu:2,ram:4},{});
 assert.ok(args.includes('"device=0,2"')&&args.includes('127.0.0.1::8888')&&args.includes('aaos-'+name+'-work:/home/jovyan/work'));
 assert.throws(()=>dockerArgs({id:name,image:'not-approved:latest'},{}));
 const inv=await inventory({},async bin=>bin==='docker'?'27.0':'NVIDIA A100, 81920, 45, 40960\nNVIDIA A100, 81920, 75, 40960');
 assert.deepEqual([inv.count,inv.mem,inv.util,inv.nvidia],[2,50,60,true]);
 const k=k8sInfo({items:[{metadata:{name:'kube'},status:{allocatable:{'nvidia.com/gpu':'8'},conditions:[{type:'Ready',status:'True'}]}}]},['nvidia.com/gpu']);
 assert.equal(k.count,8);assert.ok(k.members[0].ready&&!k.runtime);
});
test('SQLite restart preserves live state without seeding demo data',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'aaos-test-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const s=await setup(t,{UNIGPU_DATA:dir},false);
 const c=s.client();await c.login('admin');await c.action('tenant',{name:'persist',quota:1});await close(s.srv);
 const next=await setup(t,{UNIGPU_DATA:dir},false);
 const r=next.client();await r.login('admin');assert.deepEqual((await r.state()).tenants.map(x=>x.name),['persist']);
 await close(next.srv);
});
test('gateway end to end: route-only discovery, upstream selection, failures, throttling, audit and billing',async t=>{
 const {c,cluster,tenant,beat,client}=await onboard(t,'MaaS');
 const targets=[];
 for(const name of ['model-a','model-b'])targets.push(await c.action('deploy',{kind:'model',name,model:'org/name',input:200,output:800,cluster,gpu:1,cpu:2,ram:8}));
 const jobs=(await beat()).jobs;
 const selected=[];
 const fake=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const {model,messages,stream,stream_options}=JSON.parse(raw);
  selected.push(model);assert.ok(jobs.some(j=>j.name===model&&req.headers.authorization==='Bearer '+j.secret));
  const usage={prompt_tokens:12,completion_tokens:5};
  if(stream){
   assert.ok(stream_options.include_usage);
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   const buf=Buffer.from('data: '+JSON.stringify({model,choices:[{index:0,delta:{content:'回答'}}]})+'\r\n\r\n');
   const pos=buf.indexOf('回答')+1;
   res.write(buf.subarray(0,pos));
   await new Promise(resolve=>setTimeout(resolve,15));
   res.write(buf.subarray(pos));
   if(messages[0].content!=='broken')res.write('data: '+JSON.stringify({model,choices:[],usage})+'\n\n');
   res.end('data: [DONE]\n\n');return;
  }
  if(messages[0].content==='fail'){res.writeHead(500);res.end();return}
  res.end(JSON.stringify({model,choices:[{message:{content:'ok'}}],usage}));
 });
 await listen(fake);t.after(()=>close(fake));
 await beat(jobs.map(j=>({id:j.id,status:'running',publicPort:fake.address().port})));
 const params={name:'team-chat',tenant,targets,policy:'round',monthly:3,rpm:20,tokenQuota:10000};
 const {id}=await c.action('route',params);
 const key=await c.action('key',{name:'test-key',tenant});
 const api=client();
 const call=(q='test',stream=false,status=200,model=params.name)=>api.call('/v1/chat/completions',{model,stream,messages:[{role:'user',content:q}]},status,auth(key.secret));
 assert.deepEqual((await api.call('/v1/models',undefined,200,auth(key.secret))).data.map(v=>v.id),['team-chat']);
 await call('test',false,404,'model-a');
 assert.equal((await call()).model,'team-chat');
 const stream=await call('test',true);
 assert.match(stream,/回答/);assert.match(stream,/team-chat/);assert.match(stream,/\[DONE\]/);
 assert.deepEqual(selected,['model-a','model-b']);
 await call('fail',false,502);
 assert.doesNotMatch(await call('broken',true),/\[DONE\]/);
 await call();await call('limited',false,429);
 assert.equal(selected.length,5);
 const state=await c.state(),stats=state.routes[0].stats;
 assert.deepEqual([stats.ok,stats.errors,stats.blocks,stats.active,stats.tokens],[3,2,1,0,51]);
 assert.ok(state.ledger.some(l=>Number.isInteger(l.ttft)));
 assert.ok(state.ledger.every(l=>l.route==='team-chat'&&l.amount===6400));
 const csv=await c.call('/api/export');
 assert.match(csv,/team-chat/);
 assert.equal(csv.split('\r\n').length,4);
 await c.action('routeSwitch',{id});
 await call('stopped',false,503);
 await c.action('routeDelete',{id});
 await call('x',false,404,'model-a');
 const audit=client();await audit.login('audit');const events=(await audit.state()).events;
 assert.ok(events.some(e=>e.action==='创建网关路由'));
 assert.equal((await c.state()).ledger.length,3);
});
test('SQLite persists route policies, quota and recent events across restart',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'unigpu-gw-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const env={UNIGPU_MODE:'demo',UNIGPU_DATA:dir};
 const first=await setup(t,env,false);
 const admin=first.client();await admin.login('admin');
 const {id}=await admin.action('route',{name:'one',tenant:'ai',targets:[{id:'j0'}],policy:'direct',monthly:1});
 await admin.call('/api/gateway-test',{route:id,q:'hello'});
 await close(first.srv);
 const next=await setup(t,env,false),c=next.client();await c.login('admin');
 await c.call('/api/gateway-test',{route:id,q:'again'},429);
 const r=(await c.state()).routes.find(r=>r.id===id);
 assert.equal(r.stats.calls,1);assert.equal(r.stats.logs.length,2);
 await close(next.srv);
});
test('online database snapshot restores a live tenant into a separate control plane',async t=>{
 const {snapshot}=await import('../ops/backup.mjs');
 const {dirname}=await import('node:path');
 const root=mkdtempSync(join(tmpdir(),'unigpu-backup-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const s=await setup(t,{UNIGPU_DATA:root},false);
 const c=s.client();await c.login('admin');await c.action('tenant',{name:'backup-test',quota:3});
 const copy=await snapshot(join(root,'live.sqlite'),join(root,'archives'));
 await c.action('tenant',{name:'later-write',quota:4});
 const other=await setup(t,{UNIGPU_DATA:dirname(copy)},false);
 const a=other.client();await a.login('admin');
 assert.deepEqual((await a.state()).tenants.map(x=>x.name),['backup-test']);
 await close(other.srv);await close(s.srv);
});
test('federated sign-in checks broker, protocol, claim and bound user',async t=>{
 const secret=token();
 const {client,srv}=await setup(t,{UNIGPU_SSO_SECRET:secret});
 const c=client();await c.login('security');
 const cfg={protocol:'OIDC',enabled:true,path:'/identity/oidc',name:'oidc',claim:'sub'};
 await c.action('provider',{...cfg,path:'//example.com'},400);
 for(const protocol of ['LDAP','OIDC','CAS','OAuth2','SAML2'])
  await c.action('provider',{...cfg,protocol,path:'/identity/'+protocol.toLowerCase()});
 await c.action('user',{role:'audit',auth:'sso',provider:'OIDC',name:'tester',account:'tester'});
 const base='http://127.0.0.1:'+srv.address().port;
 const url=base+'/api/federated/';
 const headers={'X-UniGPU-Proxy-Secret':secret,'X-UniGPU-User':'tester','X-UniGPU-Provider':'OIDC','X-UniGPU-Claim':'sub'};
 const enter=(p='OIDC',h=headers)=>fetch(url+p,{redirect:'manual',headers:h});
 assert.equal((await enter('OIDC',{})).status,403);
 assert.equal((await enter('OIDC',{...headers,'X-UniGPU-Claim':'email'})).status,403);
 assert.equal((await enter('CAS',{...headers,'X-UniGPU-Provider':'CAS'})).status,403);
 const result=await enter();
 assert.equal(result.status,303);
 const cookie=result.headers.get('set-cookie').split(';')[0];
 const logged=await fetch(base+'/api/state',{headers:{cookie}});
 assert.equal((await logged.json()).me.account,'tester');
 await c.action('provider',{...cfg,enabled:false});
 assert.equal((await enter()).status,403);
});

test('live benchmark API saves stages, distinguishes missing TTFT, bills and stops',async t=>{
 const {c,cluster,beat}=await onboard(t,'MaaS');
 const {id}=await c.action('deploy',{kind:'model',name:'bench-live',model:'org/name',input:250,output:750,cluster,gpu:1,cpu:2,ram:8});
 const j=(await beat()).jobs[0];
 let n=0,hold=false;
 const fake=http.createServer((req,res)=>{
  assert.equal(req.url,'/v1/chat/completions');
  assert.equal(req.headers.authorization,'Bearer '+j.secret);
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  if(hold){res.write(': waiting\n\n');return}
  if(++n!==1)res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
  res.end('data: {"choices":[],"usage":{"prompt_tokens":4,"completion_tokens":2}}\n\ndata: [DONE]\n\n');
 });
 await listen(fake);t.after(()=>{fake.closeAllConnections();return close(fake)});
 await beat([{id,status:'running',publicPort:fake.address().port}]);
 const body={job:id,levels:'1,2',count:2,slo:1000,limit:32,prompt:'not logged'};
 const finish=async()=>{
  for(let i=0;i<100;i++){
   const s=await c.state();
   if(s.benchmarks[0].state!=='running')return s;
   await new Promise(r=>setTimeout(r,25));
  }
  assert.fail('benchmark did not finish');
 };
 const first=await c.call('/api/benchmark',body);
 const {benchmarks:[report],ledger}=await finish();
 assert.equal(report.id,first.id);
 assert.equal(report.state,'done');
 assert.deepEqual(report.rows.map(r=>[r.c,r.ok,r.ttftSamples]),[[1,2,1],[2,2,2]]);
 assert.equal(ledger.length,4);
 assert.ok(ledger.every(x=>x.amount===2500&&x.benchmark===first.id));
 assert.ok(!JSON.stringify(report).includes(body.prompt));
 hold=true;
 const second=await c.call('/api/benchmark',body);
 await c.call('/api/benchmark',body,409);
 await c.call('/api/bench-stop',{id:second.id});
 const stopped=await finish();
 assert.equal(stopped.benchmarks[0].state,'stopped');
 assert.equal(stopped.ledger.length,4);
});

test('key scopes apply before gateway admission and bind immutable IDs across routing changes',async t=>{
 const {c,cluster,tenant,beat,client}=await onboard(t,'MaaS');
 const deploy=name=>c.action('deploy',{kind:'model',name,model:'org/name',input:1,output:2,cluster,gpu:1,cpu:2,ram:8});
 const a=await deploy('one'),b=await deploy('two');
 const fake=http.createServer((req,res)=>res.end(JSON.stringify({choices:[{message:{content:'ok'}}],usage:{prompt_tokens:2,completion_tokens:3}})));
 await listen(fake);t.after(()=>close(fake));
 await beat([a,b].map(j=>({...j,status:'running',publicPort:fake.address().port})));
 const issue=async (id,code)=>(await c.action('key',{name:'client',tenant,grants:[id]},code)).secret;
 const access=client();
 const list=async key=>(await access.call('/v1/models',null,200,auth(key))).data.map(x=>x.id);
 const chat=(key,model,status=200,stream=false)=>access.call('/v1/chat/completions',{model,stream,messages:[{role:'user',content:'hi'}]},status,auth(key));
 await c.action('key',{name:'invalid',tenant,grants:[]},400);
 await issue('missing',403);
 const direct=await issue(a.id);
 assert.deepEqual(await list(direct),['one']);await chat(direct,'two',404);await chat(direct,'one');
 const route=name=>c.action('route',{tenant,name,targets:[a],policy:'direct'});
 const first=await route('first');await route('second');
 const key=await issue(first.id);
 assert.deepEqual(await list(direct),[]);await chat(direct,'first',404);
 assert.deepEqual(await list(key),['first']);await chat(key,'first');await chat(key,'second',404,true);
 await c.action('routeSwitch',first);await c.action('routeDelete',first);await route('first');
 await chat(key,'first',404);assert.deepEqual(await list(key),[]);
});

test('demo presets require matching passwords and are isolated from live accounts',async t=>{
 const demo=(await setup(t,{UNIGPU_MODE:'demo'})).client();
 const live=(await setup(t)).client();
 const {accounts}=await demo.call('/api/info');
 assert.equal(accounts.length,6);
 assert.deepEqual((await live.call('/api/info')).accounts,[]);
 const [admin,security]=accounts;
 await live.call('/api/login',{account:admin.account,pw:admin.demoPassword,demo:true},401);
 await demo.call('/api/login',{account:admin.account,demo:true},401);
 await demo.call('/api/login',{account:admin.account,pw:security.demoPassword},401);
 for(const {account,demoPassword} of accounts){
  await demo.login(account,demoPassword);
  assert.equal((await demo.state()).me.account,account);
  await demo.call('/api/logout',{});
 }
 await demo.login('security');
 await demo.action('toggleUser',{id:'u1'});
 assert.ok(!(await demo.call('/api/info')).accounts.some(a=>a.account==='song.ning'));
 await demo.call('/api/login',{account:'song.ning',pw:accounts[4].demoPassword},401);
 await demo.action('toggleUser',{id:'u1'});
 await demo.login('song.ning',accounts[4].demoPassword);
 const pw=token();
 await demo.action('password',{pw});
 assert.ok(!(await demo.call('/api/info')).accounts.some(a=>a.account==='song.ning'));
 await demo.call('/api/login',{account:'song.ning',pw:accounts[4].demoPassword},401);
 await demo.login('song.ning',pw);
});

test('organization updates preserve IDs, enforce quota, scope names and block dependent deletes',async t=>{
 const {client}=await setup(t,{UNIGPU_MODE:'demo'});
 const admin=client(),operator=client(),audit=client(),security=client();
 await admin.login('admin');await operator.login('lin.yuan');await audit.login('audit');await security.login('security');
 await admin.action('editTenant',{id:'ai',name:'不可生效',quota:0},400);
 assert.equal((await admin.state()).tenants.find(x=>x.id==='ai').name,'人工智能研究院');
 const {id:tenant}=await admin.action('tenant',{name:'New',quota:2});
 await admin.action('editTenant',{id:tenant,name:'人工智能研究院',quota:1},400);
 await admin.action('editTenant',{id:tenant,name:'研发中心',quota:5});
 const {id:dept}=await admin.action('dept',{tenant,name:'A'});
 const {id:second}=await admin.action('dept',{tenant,name:'B'});
 await admin.action('editDept',{id:dept,name:'b'},400);
 await admin.action('editDept',{id:dept,name:'A',tenant:'ai'},400);
 await admin.action('editDept',{id:dept,name:'大模型研发部'});
 for(const c of [operator,security,audit]){
  await c.action('editTenant',{id:tenant,name:'bad',quota:4},403);
  await c.action('deleteTenant',{id:tenant},403);
  await c.action('editDept',{id:dept,name:'bad'},403);
  await c.action('deleteDept',{id:dept},403);
 }
 const view=await admin.state();
 assert.deepEqual(view.tenants.find(x=>x.id===tenant),{id:tenant,name:'研发中心',quota:5});
 assert.equal(view.orgReferences.tenants[tenant]['部门'],2);
 assert.equal(view.depts.find(x=>x.id===dept).name,'大模型研发部');
 await admin.action('deleteTenant',{id:tenant},409);
 await admin.action('deleteTenant',{id:'ai'},409);
 await admin.action('deleteDept',{id:'d1'},409);
 await admin.action('deleteDept',{id:second});
 await admin.action('deleteDept',{id:dept});
 await admin.action('deleteTenant',{id:tenant});
 assert.ok(!(await admin.state()).tenants.some(t=>t.id===tenant));
 const logs=(await audit.state()).events;
 for(const name of ['编辑租户','编辑部门','删除租户','删除部门'])assert.ok(logs.some(e=>e.action===name&&e.actor==='admin'));
});

test('member edits invalidate access only on reassignment, prevent escalation and preserve platform roles',async t=>{
 const {client}=await setup(t);
 const a=client(),s=client(),member=client(),audit=client();
 await a.login('admin');await s.login('security');await audit.login('audit');
 const {id:tenant}=await a.action('tenant',{name:'A',quota:2});
 const {id:other}=await a.action('tenant',{name:'B',quota:2});
 const {id:dept}=await a.action('dept',{tenant,name:'产品'});
 const {id:dest}=await a.action('dept',{tenant,name:'研发'});
 const {id:foreign}=await a.action('dept',{tenant:other,name:'研发'});
 const pw=token(),account='member01';
 const {id}=await s.action('user',{name:'张三',account,pw,role:'user',tenant,dept});
 await member.login(account,pw);
 const key=await member.action('key',{tenant,name:'test'});
 await a.action('editUser',{id,name:'李四',dept});
 assert.equal((await member.state()).me.name,'李四');
 await member.call('/v1/models',undefined,200,auth(key.secret));
 for(const c of [audit,member]){
  await c.action('editUser',{id,name:'bad'},403);
  await c.action('deleteUser',{id},403);
 }
 for(const bad of [{tenant:other},{account:'another'},{pw:token()},{role:'operator'},{role:'admin'},{disabled:false},{auth:'sso'}]){
  await a.action('editUser',{id,name:'bad',...bad},403);
 }
 await s.action('editUser',{id,name:'bad',role:'security'},403);
 await a.action('editUser',{id,name:'bad',dept:foreign},400);
 await a.action('editUser',{id:'audit',name:'bad'},403);
 await a.action('deleteUser',{id:'security'},403);
 await s.action('deleteUser',{id:'security'},400);
 await s.action('deleteUser',{id:'audit'},400);
 await a.action('editUser',{id,name:'李四',dept:dest});
 await member.call('/api/state',undefined,401);
 assert.equal((await member.call('/api/info')).authenticated,false);
 await member.call('/v1/models',undefined,401,auth(key.secret));
 await member.login(account,pw);
 assert.equal((await member.state()).me.dept,dest);
 await s.action('editUser',{id,name:'李四',role:'operator'});
 await member.call('/api/state',undefined,401);
 await member.login(account,pw);
 assert.equal((await member.state()).me.role,'operator');
 const {id:book}=await member.action('book',{name:'个人资料',tenant});
 await a.action('deleteUser',{id},409);
 await member.action('deleteBook',{book});
 const apiKey=await member.action('key',{tenant,name:'删除测试'});
 await a.action('deleteUser',{id});
 await member.call('/api/state',undefined,401);
 await member.call('/v1/models',undefined,401,auth(apiKey.secret));
 await member.call('/api/login',{account,pw},401);
 assert.ok(!(await a.state()).users.some(x=>x.id===id));
 assert.ok((await audit.state()).events.some(x=>x.action==='删除账号'&&x.target.includes(account)));
});

test('removing an account with usage retains CSV identity and revokes demo shortcuts',async t=>{
 const {client}=await setup(t,{UNIGPU_MODE:'demo'});
 const a=client();await a.login('admin');
 await a.action('deleteUser',{id:'u0'});
 assert.ok(!(await a.call('/api/info')).accounts.some(x=>x.account==='lin.yuan'));
 assert.match(await a.call('/api/export'),/lin\.yuan/);
 await a.action('deleteDept',{id:'d1'});
 await a.action('deleteTenant',{id:'ai'},409);
});
