import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../server.mjs';
import {demoHTML} from '../build-demo.mjs';
import {runInNewContext} from 'node:vm';

async function fixture(t){
 const server=createServer({UNIGPU_MODE:'demo'},{memory:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port;
 function client(){
  let cookie='';
  return async (p,b,status=200,secret)=>{
   const r=await fetch(url+'/api/'+p,{method:b?'POST':'GET',headers:{cookie,'content-type':'application/json',...(secret?{authorization:'Bearer '+secret}:{})},body:JSON.stringify(b)});
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
   const data=r.status===202?null:await r.json();
   assert.equal(r.status,status,p+' '+data?.error);
   return data;
  };
 }
 const admin=client(),other=client(),peer=client(),guest=client();
 const accounts=(await admin('info')).accounts;
 for(const [i,api] of [[0,admin],[3,peer],[4,other]])await api('login',{account:accounts[i].account,pw:accounts[i].demoPassword});
 const model=(await admin('state')).jobs.find(j=>j.tenant==='ai'&&j.kind==='model'&&j.status==='running'&&(!j.task||j.task==='chat')).id;
 const config={tenant:'ai',name:'应用',prompt:'仅供本团队开发使用',model,skills:[],tools:['inventory'],temperature:0.5,limit:128,history:1,top:2,
  flow:[{type:'branch',match:'帮助',text:'请描述遇到的问题'},{type:'prefix',text:'请回答'},{type:'suffix',text:'完毕'}]};
 const publish=(scope,targets=[],extra={},prev={},code=200)=>admin('agents/save',{...prev,op:'publish',config,
  release:{scope,targets,approve:true,channels:['gallery','web','embed','api','mcp'],...extra}},code);
 return {admin,peer,other,guest,config,publish,url};
}
test('gallery and web respect all audiences, preserve draft isolation, and exclude internals',async t=>{
 const {admin,peer,other,guest,config,publish}=await fixture(t);
 await publish('users',['u1'],{},{},400);
 await publish('tenant',[],{approve:false},{},409);
 await peer('agents/save',{op:'publish',config,release:{scope:'public',approve:true}},403);
 let a=await publish('self');
 const path='apps/'+a.id+'/';
 await peer(path+'web',undefined,404);
 for(const [scope,targets] of [['users',['u0']],['depts',['d1']],['tenant',[]]]){
  a=await publish(scope,targets,{},a);
  const data=await peer('state');
  assert.equal(data.apps[0].id,a.id);assert.equal(data.agents.length,0);
  assert.ok(!JSON.stringify(data).includes(config.prompt));
  assert.equal((await peer(path+'web')).version,a.version);
  await other(path+'web',undefined,404);await guest(path+'web',undefined,404);
 }
 await admin('agents/save',{...a,op:'save',config:{...config,flow:[]}});
 const quick=await peer(path+'gallery',{q:'帮助',config:{flow:[]}});
 assert.equal(quick.content,'请描述遇到的问题');assert.equal(quick.usage.calls,0);
 const full=await peer(path+'gallery',{q:'GPU有多少张？'});
 assert.match(full.content,/完毕$/);assert.equal(full.usage.calls,1);
 assert.equal(full.trace,undefined);assert.equal(full.sources,undefined);
 assert.equal((await peer('state')).appLogs.length,0);
 const view=await admin('state');
 assert.equal(view.appLogs.length,2);
 assert.equal(view.ledger.find(x=>x.appRun===full.requestId).user,'u0');
 assert.equal(view.appLogs[0].caller,'lin.yuan');
 assert.ok(!JSON.stringify(view.appLogs).includes('GPU有多少张'));
});
test('app keys are channel specific, single display, revocable and void on re-publish and takedown',async t=>{
 const {admin,guest,peer,publish,url}=await fixture(t);
 let a=await publish('tenant');
 const id=a.id,path='apps/'+id+'/';
 const issue=async channel=>(await peer('apps/manage',{id,channel,op:'issue'})).secret;
 const api=await issue('api'),mcp=await issue('mcp');
 const keys=(await admin('state')).appKeys;
 assert.ok(keys.every(x=>!x.auth&&!x.secret));
 await guest(path+'api',{q:'测试'},401,mcp);
 await guest(path+'mcp',{method:'ping'},401,api);
 await guest(path+'api',{q:'测试'},200,api);
 const rpc=(method,params={},id=1,status=200)=>guest(path+'mcp',{jsonrpc:'2.0',id,method,params},status,mcp);
 assert.ok((await rpc('initialize')).result.capabilities.tools);
 await guest(path+'mcp',{jsonrpc:'2.0',method:'notifications/initialized'},202,mcp);
 assert.equal((await rpc('tools/list')).result.tools[0].name,'ask_agent');
 const answer=await rpc('tools/call',{name:'ask_agent',arguments:{query:'帮助'}});
 assert.equal(answer.result.content[0].text,'请描述遇到的问题');
 await admin('apps/manage',{op:'revoke',id,key:keys.find(k=>k.channel==='api').id});
 await guest(path+'api',{q:'测试'},401,api);
 a=await publish('tenant',[],{},a);
 await guest(path+'mcp',{jsonrpc:'2.0',method:'ping'},401,mcp);
 const api2=await issue('api');
 await peer('apps/manage',{op:'offline',...a},403);
 await admin('apps/manage',{op:'offline',...a});
 await guest(path+'api',{q:'测试'},401,api2);
 await peer(path+'gallery',{q:'测试'},404);
 assert.equal((await fetch(url+'/apps/'+id)).status,404);
 assert.equal((await admin('state')).appKeys.length,0);
});
test('API-only grants appear in shared apps, not gallery, without exposing drafts',async t=>{
 const {publish,peer,guest,other}=await fixture(t);
 const a=await publish('users',['u0'],{channels:['api']});
 const view=await peer('state');
 assert.deepEqual(view.apps[0].channels,['api']);
 assert.equal(view.apps[0].own,false);
 assert.equal(view.apps[0].prompt,undefined);
 const request={id:a.id,op:'issue',channel:'api'};
 await other('apps/manage',request,403);
 const {secret}=await peer('apps/manage',request);
 await guest('apps/'+a.id+'/api',{q:'应用对话'},200,secret);
 await peer('apps/'+a.id+'/gallery',{q:'应用对话'},404);
});
test('public web and embed limit origins, enabled channels, rate and version',async t=>{
 const {publish,guest,url}=await fixture(t);
 await publish('public',[],{origin:'https://example.org/unsafe'},{},400);
 const a=await publish('public',[],{channels:['web','embed'],origin:'https://example.org',rpm:2});
 const path='apps/'+a.id+'/';
 const frame=await fetch(url+'/embed/'+a.id);
 assert.match(frame.headers.get('content-security-policy'),/frame-ancestors 'self' https:\/\/example.org/);
 assert.match(await frame.text(),/chat-app.js/);
 const web=await fetch(url+'/apps/'+a.id);
 assert.match(web.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 await guest(path+'gallery',{q:'帮助'},404);
 await guest(path+'web',{q:'帮助',version:9},409);
 await guest(path+'embed',{q:'帮助'});
 await guest(path+'web',{q:'帮助'},429);
});
test('skill ownership, tool disablement and recovery',async t=>{
 const {admin,peer,other,publish}=await fixture(t);
 await admin('apps/manage',{op:'skill',tenant:'ai',name:'复述',text:'简短复述'});
 const id=(await admin('state')).skillLibrary[0].id;
 await peer('apps/manage',{op:'removeSkill',id},404);
 await admin('apps/manage',{op:'removeSkill',id});
 const a=await publish('tenant'),p='apps/'+a.id+'/gallery';
 const toggle={op:'tool',tenant:'ai',key:'inventory',disabled:true};
 await other('apps/manage',toggle,403);await peer('apps/manage',toggle);
 await peer(p,{q:'test'},403);
 await peer('apps/manage',{...toggle,disabled:false});await peer(p,{q:'test'});
 assert.equal((await admin('state')).appLogs[1].ok,false);
});
test('offline application center renders every section and records gallery usage',async()=>{
 const js=demoHTML.split('<script>')[1].split('</script>')[0].trim().replace(/init\(\);$/,'');
 const noop=()=>{},el={addEventListener:noop,classList:{add:noop,contains:()=>false}};
 const context={crypto,structuredClone,URLSearchParams,console,document:{querySelector:()=>el,addEventListener:noop,documentElement:el},window:el,localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{},setInterval:noop};
 const r=await runInNewContext(js+`
 (async()=>{
  await api('login',{account:'admin',pw:'UniGPU@Demo01'});S=await api('state');
  const model=S.jobs.find(j=>j.kind==='model'&&j.tenant==='ai'&&active(j)&&(!j.task||j.task==='chat')).id;
  const a=await api('agents/save',{op:'publish',config:{tenant:'ai',name:'工作台助手',model,prompt:'回答问题',skills:[],temperature:0.2,limit:100,top:2,history:2}});
  await api('apps/'+a.id+'/gallery',{q:'如何使用'});S=await api('state');
  return Object.entries(appCenter.pages).map(([key,fn])=>{page=key;return fn()}).join('');
 })()`,context);
 assert.match(r,/工作台助手/);assert.match(r,/开始对话/);assert.match(r,/100%/);
});

test('organization deletion respects application grants and invalidates application keys',async t=>{
 const {admin,peer,publish}=await fixture(t);
 let app=await publish('users',['u0']);
 const refused=await admin('action',{action:'deleteUser',id:'u0'},409);
 assert.match(refused.error,/应用授权/);
 assert.equal((await admin('state')).orgReferences.users.u0['应用授权'],1);
 assert.equal((await peer('state')).orgReferences,undefined);
 const dept=await admin('action',{action:'dept',name:'新部门',tenant:'ai'});
 app=await publish('depts',[dept.id],{},app);
 await admin('action',{action:'deleteDept',id:dept.id},409);
 await admin('action',{action:'editUser',id:'u0',name:'林远',dept:dept.id});
 await peer('state',undefined,401);
 const account=(await peer('info')).accounts.find(x=>x.account==='lin.yuan');
 await peer('login',{account:account.account,pw:account.demoPassword});
 assert.ok((await peer('state')).apps.some(a=>a.id===app.id));
 const active=await peer('apps/manage',{op:'issue',id:app.id,channel:'api'});
 await admin('action',{action:'deleteUser',id:'u0'});
 await peer('apps/'+app.id+'/api',{q:'帮助'},401,active.secret);
 assert.equal((await admin('state')).appKeys.length,0);
 await admin('action',{action:'deleteDept',id:dept.id},409);
 await publish('self',[],{},app);
 await admin('action',{action:'deleteDept',id:dept.id});
});
