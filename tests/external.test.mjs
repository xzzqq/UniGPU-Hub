import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../server.mjs';
import {mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {token,seed,upgradeDemo} from '../lib/data.mjs';
import {cloudCatalog,externalCatalog,demoExternals} from '../lib/external.mjs';
import {mutate,visible} from '../lib/control.mjs';
import {admit,gatewayStats,settle,initGateway} from '../lib/gateway.mjs';

const cloud=(tenant,provider='deepseek')=>({
 action:'externalSave',tenant,provider,base:cloudCatalog[provider].bases[0][1],
 name:'hosted-'+provider,model:cloudCatalog[provider].sample,workspace:'llm-abc123',
 apiKey:token(),input:100,output:200
});
test('external models respect tenant and role, address allowlist, and mixed routing',()=>{
 const s=seed(true);upgradeDemo(s);initGateway(s,true);demoExternals(s);
 const root=s.users[0],dev=s.users.find(u=>u.role==='user'),cfg={demo:true};
 assert.deepEqual(visible(s,dev,cfg).externals,[]);
 const config={...cloud('ai','bailian'),name:'my-endpoint'};
 assert.throws(()=>mutate(s,dev,config,cfg),{status:403});
 assert.throws(()=>mutate(s,{role:'operator',tenant:'lab'},config,cfg),{status:403});
 assert.throws(()=>mutate(s,root,{...config,workspace:'path/other'},cfg));
 assert.throws(()=>mutate(s,root,{...config,base:'https://example.org/v1'},cfg));
 assert.throws(()=>externalCatalog('http://example.org/v1'));
 assert.throws(()=>externalCatalog('https://example.org/v1?token=x'));
 const {id}=mutate(s,root,config,cfg);
 assert.ok(!JSON.stringify(s).includes(config.apiKey));
 const mix={name:'blend',tenant:'ai',action:'route',policy:'round',targets:[{id:'j0'},{id}]};
 assert.throws(()=>mutate(s,root,{...mix,tenant:'lab'},cfg));
 mutate(s,root,mix,cfg);
 const r=s.routes.find(r=>r.name==='blend'),x=gatewayStats();
 function run(){
   const ticket=admit(s,r,x,{key:'test',caller:'tester',messages:[{role:'user',content:'Hello'}],limit:8});
   settle(x,ticket,{input:2,output:1});
   return ticket.j.id;
 }
 assert.deepEqual([run(),run()],['j0',id]);
 mutate(s,root,{action:'externalSwitch',id},cfg);
 assert.deepEqual([run(),run()],['j0','j0']);
 assert.throws(()=>mutate(s,root,{action:'externalDelete',id},cfg));
});

test('live OpenAI-compatible proxy, encrypted keys across restart, SSE, quota, charge and failure',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'hub-models-'));
 const creds={admin:token(),audit:token(),security:token()};
 const env={UNIGPU_MODE:'live',UNIGPU_DATA:dir};
 let srv,base,cookie='',failure=false;
 const close=async()=>{if(srv?.listening)await new Promise(r=>srv.close(r))};
 t.after(async()=>{await close();rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 const client=globalThis.fetch;
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
   const address=String(url);
   if(address.startsWith('http://127.0.0.1:'))return client(url,opt);
   const body=JSON.parse(opt.body);
   calls.push({address,body,key:opt.headers.authorization,redirect:opt.redirect});
   if(failure)return new Response('not exposed',{status:401});
   const usage={prompt_tokens:7,completion_tokens:3,total_tokens:10};
   if(body.stream){
     return new Response('data: '+JSON.stringify({model:body.model,choices:[{delta:{content:'hello'}}]})+'\n\ndata: '+JSON.stringify({choices:[],usage})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
   }
   return Response.json({model:body.model,choices:[{message:{content:'ok'}}],usage});
 });
 async function request(path,body,status=200,secret){
   const r=await client(base+path,{method:body?'POST':'GET',headers:{cookie,'Content-Type':'application/json',...(secret?{authorization:'Bearer '+secret}:{})},body:body&&JSON.stringify(body)});
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
   const reply=r.headers.get('content-type').includes('json')?await r.json():await r.text();
   assert.equal(r.status,status,path+' '+(reply.error||''));
   return reply;
 }
 async function boot(){
   srv=createServer(env,{credentials:creds});
   await new Promise(r=>srv.listen(0,'127.0.0.1',r));
   base='http://127.0.0.1:'+srv.address().port;
   await request('/api/login',{account:'admin',pw:creds.admin});
 }
 await boot();
 const act=(b,status)=>request('/api/action',b,status);
 const {id:tenant}=await act({action:'tenant',name:'team',quota:0});
 const config=cloud(tenant);
 const {id}=await act(config);
 assert.equal(calls.length,0);
 const state=await request('/api/state');
 assert.equal(state.jobs.length,0);assert.equal(state.nodes.length,0);
 assert.ok(!JSON.stringify(state).includes(config.apiKey));
 assert.equal(state.externals[0].credential,undefined);
 assert.ok(state.externals[0].hint.endsWith(config.apiKey.slice(-4)));
 await act({...config,id,apiKey:'',output:300});
 await act({...cloud(tenant,'ark'),id,apiKey:''},400);
 const {secret}=await act({action:'key',name:'client',tenant});
 const list=()=>request('/v1/models',null,200,secret);
 assert.equal((await list()).data.length,0);
 const {id:route}=await act({action:'route',name:'proxy',tenant,targets:[{id}],policy:'direct',monthly:2});
 await close();
 for(const name of readdirSync(dir))assert.equal(readFileSync(join(dir,name)).includes(config.apiKey),false);
 assert.equal(readFileSync(join(dir,'external.key')).length,32);
 await boot();
 assert.deepEqual((await list()).data.map(j=>j.id),['proxy']);
 const body={model:'proxy',messages:[{role:'user',content:'hi'}],max_tokens:40};
 const invoke=(b=body,status=200)=>request('/v1/chat/completions',b,status,secret);
 const first=await invoke();
 assert.equal(first.model,'proxy');
 assert.equal(calls[0].address,'https://api.deepseek.com/chat/completions');
 assert.equal(calls[0].key,'Bearer '+config.apiKey);
 assert.equal(calls[0].redirect,'error');
 assert.equal(calls[0].body.model,config.model);
 const streamed=await invoke({...body,stream:true});
 assert.match(streamed,/"model":"proxy"/);assert.match(streamed,/data: \[DONE\]/);
 assert.ok(calls[1].body.stream_options.include_usage);
 await invoke(body,429);assert.equal(calls.length,2);
 const ledger=(await request('/api/state')).ledger;
 assert.equal(ledger.length,2);
 assert.ok(ledger.every(x=>x.provider==='deepseek'&&x.upstream===config.model&&x.amount===1600&&x.routeId===route));
 assert.match(await request('/api/export'),/DeepSeek/);
 await act({action:'externalSwitch',id});
 assert.equal((await list()).data.length,0);
 await act({action:'externalDelete',id},400);
 await act({action:'externalSwitch',id});
 const newKey=token();
 await act({...config,id,apiKey:newKey});
 const trial=await request('/api/trial',{job:id,q:'hi',thinking:false});
 assert.equal(trial.result.content,'ok');
 assert.equal(calls.at(-1).key,'Bearer '+newKey);
 assert.deepEqual(calls.at(-1).body.thinking,{type:'disabled'});
 for(const [provider,url] of [['bailian','https://llm-abc123.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions'],['ark','https://ark.cn-beijing.volces.com/api/v3/chat/completions']]){
   const ext=cloud(tenant,provider),{id}=await act(ext);
   const result=await request('/api/external-test',{id});
   assert.equal(result.reply,'ok');assert.equal(calls.at(-1).address,url);
   assert.equal(calls.at(-1).key,'Bearer '+ext.apiKey);
 }
 failure=true;
 const denied=await request('/api/external-test',{id},502);
 assert.doesNotMatch(JSON.stringify(denied),/not exposed/);
 const final=await request('/api/state');
 assert.equal(final.ledger.length,5);
 assert.equal(final.externals.find(x=>x.id===id).probe.ok,false);
 assert.ok(!JSON.stringify(final).includes(newKey));
 await act({action:'routeSwitch',id:route});await act({action:'routeDelete',id:route});
 await act({action:'externalSwitch',id});await act({action:'externalDelete',id});
 assert.equal((await request('/api/state')).externals.length,2);
});
