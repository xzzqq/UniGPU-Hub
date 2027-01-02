import {manifest} from '../ops/controller-manifest.mjs';
import {dockerArgs} from '../agent.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from '../server.mjs';
import {billingStore} from '../lib/pages.mjs';
import {schedule} from '../lib/control.mjs';
import {token,hash} from '../lib/data.mjs';
import {sync} from '../lib/worker.mjs';

function temp(t){
 const path=mkdtempSync(join(tmpdir(),'unigpu-domain-'));
 const cleanup=[];
 t.cleanup=fn=>cleanup.unshift(fn);
 t.after(async()=>{for(const fn of cleanup)await fn();rmSync(path,{recursive:true,force:true,maxRetries:5})});
 return path;
}
const credentials={admin:token(),security:token(),audit:token()};
async function client(t,env={},user='admin'){
 const server=createServer(env,{credentials,memory:!env.UNIGPU_DATA});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 (t.cleanup||t.after.bind(t))(async()=>{if(server.listening)await new Promise(r=>server.close(r))});
 const base='http://127.0.0.1:'+server.address().port;
 let cookie='';
 async function call(path,body,status=200){
  const res=await fetch(base+'/api/'+path,{headers:{cookie,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)});
  const result=await res.json();
  assert.equal(res.status,status,path+' '+(result.error||''));
  if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
  return result;
 }
 const info=await call('info');
 await call('login',{account:user,pw:info.demo?info.accounts.find(x=>x.account===user).demoPassword:credentials[user]});
 return {server,call,base,cookie};
}

test('remote resource pages count before slicing, scope before filtering and omit private data',async t=>{
 const {call}=await client(t,{},'lin.yuan');
 const shell=await call('state?compact=1&shell=1');
 assert.equal(shell.shell,true);assert.equal(shell.jobs.length+shell.nodes.length+shell.ledger.length,0);
 const a=await call('resources?kind=model&limit=3'),b=await call('resources?kind=model&limit=3&page=2');
 assert.equal(a.rows.length,3);assert.ok(a.count>=6);
 assert.ok(b.rows.every(x=>x.tenant==='ai'&&!a.rows.some(y=>x.id===y.id)&&!('secret' in x)));
 const match=await call('resources?kind=model&q=qwen3-32b&page=9');
 assert.equal(match.page,1);assert.equal(match.count,1);assert.deepEqual(match.stats,a.stats);
 const nodes=await call('resources?kind=nodes&state=online&limit=2');
 assert.ok(nodes.rows.every(n=>n.tenant==='ai'&&n.online&&!n.auth));
 await call('resources?kind=model&tenant=tech',undefined,403);
 await call('ledger?tenant=tech',undefined,403);
 for(const query of ['limit=101','page=0','page=NaN'])await call('resources?kind=model&'+query,undefined,400);
 await call('ledger?from=2026-02-30',undefined,400);
});

test('billing detail pages agree with legacy state, filtered charts and new usage',async t=>{
 const {call}=await client(t);
 const old=await call('state'),compact=await call('state?compact=1');
 const page=await call('ledger?page=2&limit=7');
 assert.deepEqual(page.rows,old.ledger.slice(7,14));
 assert.equal(page.count,old.ledger.length);
 const sum=rows=>rows.reduce((v,r)=>v+r.amount,0);
 assert.equal(sum(old.ledger),sum(compact.ledger));
 assert.equal(sum(old.ledger),sum(page.chart));
 const j=old.jobs.find(j=>j.name==='qwen3-32b');
 await call('trial',{job:j.id,q:'hello',limit:50});
 const filtered=await call('ledger?job='+j.id+'&tenant=ai&limit=1');
 assert.equal(filtered.count,old.ledger.filter(x=>x.job===j.id).length+1);
 assert.equal(filtered.rows.length,1);
 assert.ok(filtered.chart.every(x=>x.tenant==='ai'&&x.job===j.id));
});

test('hour rollup backfills once, survives restart and follows transaction rollback and caller scope',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE ledger(id TEXT PRIMARY KEY,time INTEGER,tenant TEXT,content TEXT)');
 const add=(user,n)=>db.prepare("INSERT INTO ledger VALUES(?,?,?,?)").run(String(n),Date.now(),'t',JSON.stringify({job:'j',model:'m',tenant:'t',routeId:'r',user,ttft:n,amount:n,input:n,requests:1,output:0}));
 add('a',10);billingStore(db);add('b',20);db.exec('BEGIN');add('a',45);db.exec('ROLLBACK');
 const bills=billingStore(db),actor={id:'a',tenant:'t',role:'user'};
 assert.equal(bills.page(actor,new URLSearchParams('job=j')).count,1);
 assert.equal(bills.summary(actor)[0].amount,10);
 assert.equal(bills.summary({role:'admin'})[0].amount,30);
 assert.deepEqual(bills.latency({role:'admin'}).find(v=>v.id==='r').values,[10,20,20]);
 db.close();
});

test('atomic multi-service placement handles distinct nodes, quota and rollback',async t=>{
 const {call}=await client(t);
 const input={action:'deploy',cluster:'demo-fabric',kind:'model',model:'org/a',name:'batch',gpu:1,cpu:1,ram:8,input:25,output:50,replicas:12,placement:'spread',distinct:true};
 const initial=await call('resources?kind=model');
 await call('action',input,400);
 const fresh=await call('resources?kind=model');
 assert.deepEqual(initial.stats,fresh.stats);
 const {ids}=await call('action',{...input,replicas:2});
 const placed=(await call('resources?kind=model&q=batch')).rows;
 assert.equal(placed.length,2);assert.equal(ids.length,2);
 assert.notEqual(placed[0].node,placed[1].node);
 assert.deepEqual(placed.map(j=>j.name),['batch','batch-2']);
 await call('action',{...input,name:'invalid',placement:'unknown'},400);
});

test('allocation index accounts for every distributed rank, ignores stopped jobs and balances pressure',()=>{
 const nodes=['a','b','c'].map((id,i)=>({id,tenant:'t',cluster:'c',model:'NVIDIA',kind:'Docker',seen:1,sim:true,cpu:32,ram:64,count:2,util:i*5}));
 const s={nodes,jobs:[{tenant:'t',id:'dist',ranks:[{node:'a',slots:[0]},{node:'b',slots:[0]}],gpu:2,ram:4,cpu:4,status:'running'},
 {id:'old',node:'c',slots:[0,1],tenant:'t',status:'stopped',cpu:30,ram:63,gpu:2}],tenants:[{id:'t',quota:3}]};
 const job={tenant:'t',id:'new',kind:'model',gpu:1,cpu:4,ram:8,cluster:'c'};
 for(const placement of ['pack','spread','balanced']){
  const next={...job,placement};schedule(s,next,true);
  assert.equal(next.node,placement==='pack'?'a':'c');assert.equal(next.slots[0],placement==='pack'?1:0);
 }
 s.tenants[0].quota=2;assert.throws(()=>schedule(s,{...job},true),/配额/);
});

test('a dedicated domain is sticky across restarts and forbids tenant replacement',async t=>{
 const env={UNIGPU_MODE:'live',UNIGPU_DOMAIN:'lab-a',UNIGPU_DATA:temp(t)};
 const {call,server}=await client(t,env);
 const {id}=await call('action',{action:'tenant',name:'A',quota:8});
 await call('action',{action:'tenant',name:'B',quota:8},403);
 await call('action',{action:'deleteTenant',id},403);
 assert.throws(()=>createServer(env),{code:'WRITER_BUSY'});
 await new Promise(r=>server.close(r));
 for(const name of ['','lab-b'])assert.throws(()=>createServer({...env,UNIGPU_DOMAIN:name}),/隔离域/);
 const next=await client(t,env);
 assert.equal((await next.call('state')).tenants[0].id,id);
});

test('a worker cannot receive or update a job owned by another tenant',()=>{
 const secret=token(),s={nodes:[{id:'n',kind:'Docker',tenant:'a',auth:hash(secret)}],jobs:[{id:'j',tenant:'b',node:'n',secret:'private',status:'pending'}],events:[],series:[]};
 const result=sync(s,{id:'n',kind:'Docker',info:{host:'test',model:'test',ram:8,cpu:2,count:0},reports:[{id:'j',status:'failed'}]},secret);
 assert.equal(result.jobs.length,0);assert.equal(s.jobs[0].status,'pending');
});

test('real HA processes keep single writer and recover committed state and session after crash',{timeout:30000},async t=>{
 const dir=temp(t),env={UNIGPU_MODE:'live',UNIGPU_DATA:dir,UNIGPU_HOST:'127.0.0.1'};
 const initial=await client(t,env);
 const port=initial.server.address().port;
 await new Promise(r=>initial.server.close(r));
 const start=()=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url))],{windowsHide:true,env:{...process.env,...env,PORT:String(port),UNIGPU_HA:'1'},stdio:['ignore','pipe','pipe']});
  let output='';
  child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
  t.cleanup(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGKILL');await exited}});
  return {child,wait:async value=>{
   for(let n=0;n<100&&!output.includes(value)&&child.exitCode===null;n++)await delay(75);
   assert.ok(output.includes(value),output);
  }};
 };
 const leader=start();await leader.wait('http://');
 const backup=start();await backup.wait('Standby');
 const login=await fetch(initial.base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({account:'admin',pw:credentials.admin})});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const created=await fetch(initial.base+'/api/action',{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify({action:'tenant',name:'failover',quota:8})});
 assert.equal(created.status,200);await created.json();
 const exited=once(leader.child,'exit');leader.child.kill('SIGKILL');await exited;
 await backup.wait('http://');
 const status=await fetch(initial.base+'/ready');assert.equal((await status.json()).role,'active');
 const state=await (await fetch(initial.base+'/api/state',{headers:{cookie}})).json();
 assert.equal(state.tenants[0].name,'failover');
});


test('tenant pin and dedicated Docker network are enforced before container launch',()=>{
 const job={id:'1234567890abcdef',tenant:'t',slots:[],kind:'app',image:'nginx:alpine',cpu:1,ram:1,port:80};
 const env={UNIGPU_WORKER_TENANT:'t',UNIGPU_WORKER_NETWORK:'unigpu-research'};
 const args=dockerArgs(job,env);
 assert.equal(args[args.indexOf('--network')+1],env.UNIGPU_WORKER_NETWORK);
 assert.throws(()=>dockerArgs({...job,tenant:'other'},env),/租户/);
 assert.throws(()=>dockerArgs(job,{...env,UNIGPU_WORKER_NETWORK:'host'}),/网络/);
 assert.throws(()=>dockerArgs({...job,plan:{machines:2}},env),/网络/);
});

test('export uses a stable upper bound and preserves ties across batches',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE ledger(id TEXT PRIMARY KEY,time INTEGER,tenant TEXT,content TEXT)');
 const store=billingStore(db),insert=db.prepare("INSERT INTO ledger VALUES(?,100,'a',?)");
 const add=n=>insert.run(String(n),JSON.stringify({id:n,user:'owner',job:'j',amount:n}));
 for(let i=0;i<520;i++)add(i);
 const {count,batches}=store.exportRows({role:'user',id:'owner',tenant:'a'},new URLSearchParams('job=j'));
 const first=batches.next().value;add(520);
 const ids=[...first,...[...batches].flat()].map(r=>r.id);
 assert.equal(count,520);
 assert.deepEqual(ids,Array.from({length:520},(_,i)=>519-i));
 db.close();
});

test('orchestration manifest uses one writer and a pre-provisioned claim, no inline secrets',()=>{
 const {items:[deploy,service]}=manifest('local/hub:qa','research-data','research-env');
 assert.equal(deploy.spec.replicas,1);assert.equal(deploy.spec.strategy.type,'Recreate');
 assert.equal(deploy.spec.template.spec.volumes[0].persistentVolumeClaim.claimName,'research-data');
 assert.equal(service.spec.type,'ClusterIP');
 assert.throws(()=>manifest('local/hub:qa','','research-env'));
});
