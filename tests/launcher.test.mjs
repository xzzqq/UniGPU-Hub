import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir,cpus,totalmem} from 'node:os';
import {join} from 'node:path';
import {createServer} from '../server.mjs';
import {localInfo,runEmbedded} from '../agent.mjs';
import {token} from '../lib/data.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const accounts=()=>({admin:token(),audit:token(),security:token()});
function temp(t){
 const dir=mkdtempSync(join(tmpdir(),'UniGPU 测试-'));
 t.cleanups=[];
 t.after(async()=>{
   for(const close of t.cleanups)await close();
   rmSync(dir,{recursive:true,force:true,maxRetries:2});
 });
 return dir;
}
async function start(t,dir,opts={}){
 const sample=(submit,signal,localPath,modelRoot)=>runEmbedded(submit,signal,false,localPath,modelRoot);
 const srv=createServer({UNIGPU_MODE:'live',UNIGPU_DATA:dir},{setup:true,sample,...opts});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 let cookie='';
 const close=()=>new Promise(r=>srv.listening?srv.close(r):r());
 t.cleanups.push(close);
 const call=async(path,body,status=200,headers={})=>{
  const r=await fetch('http://127.0.0.1:'+srv.address().port+path,{
   method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
   headers:{cookie,'content-type':'application/json',...headers}
  });
  assert.equal(r.status,status,path);
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return r.headers.get('content-type').includes('json')?r.json():r.text();
 };
 return {close,call,key:srv.setupKey()};
}
test('native launcher preflight uses a disposable data directory, no initialization',t=>{
 const dir=temp(t),win=process.platform==='win32';
 const cmd=win?process.env.ComSpec||'cmd.exe':'sh';
 const args=win?['/d','/c','start.cmd','--check']:['start.sh','--check'];
 const out=execFileSync(cmd,args,{cwd:root,encoding:'utf8',windowsHide:true,env:{...process.env,UNIGPU_DATA:dir,UNIGPU_NO_PAUSE:'1'}});
 assert.match(out,/SQLite/);
 assert.match(out,/管理端运行条件已满足/);
 assert.throws(()=>readFileSync(join(dir,'live.sqlite')),e=>e.code==='ENOENT');
});
test('setup is one-time, rejects stale codes and duplicate passwords, persists across restarts',async t=>{
 const dir=temp(t);
 const first=await start(t,dir);
 const input={key:first.key,tenant:'原型验证',local:false,...accounts()};
 assert.match(await first.call('/'),/首次配置/);
 await first.call('/api/login',{account:'admin',pw:input.admin},409);
 await first.close();
 const second=await start(t,dir);
 assert.notEqual(first.key,second.key);
 await second.call('/api/initialize',input,403);
 input.key=second.key;
 await second.call('/api/initialize',{...input,security:input.admin},400);
 await second.call('/api/initialize',input,403,{origin:'http://example.org'});
 await second.call('/api/initialize',input);
 await second.call('/api/initialize',input,409);
 await second.close();
 const next=await start(t,dir);
 assert.equal(next.key,null);
 for(const account of ['admin','security','audit']){
  await next.call('/api/login',{account,pw:input[account]});
  const s=await next.call('/api/state');
  assert.equal(s.me.role,account);
  assert.equal(s.demo,false);
  assert.equal(s.nodes.length,0);
  if(account==='admin')assert.equal(s.tenants[0].name,input.tenant);
  assert.ok(!JSON.stringify(s).includes(input.admin));
 }
});
test('a storage callback cannot opt the embedded worker into Docker execution',async ()=>{
 const info=await localInfo(()=>'/example');
 assert.equal(info.execution,false);
 assert.equal(info.runtime,false);
});
test('embedded machine collects physical CPU and memory, no fabricated devices or remote control',async t=>{
 const dir=temp(t),c=await start(t,dir);
 const input={...accounts(),tenant:'本机',local:true,key:c.key};
 await c.call('/api/initialize',input);
 await c.call('/api/login',{account:'admin',pw:input.admin});
 let n;
 for(let i=0;i<100;i++){
   n=(await c.call('/api/state')).nodes[0];
   if(n.online)break;
   await new Promise(r=>setTimeout(r,100));
 }
 assert.equal(n.local,true);assert.equal(n.sim,false);assert.equal(n.execution,false);assert.equal(n.runtime,false);
 assert.equal(n.cpu,cpus().length);assert.equal(n.totalMiB,Math.round(totalmem()/1048576));
 assert.equal(n.count,(await localInfo()).count);
 await c.call('/api/action',{action:'rotate',id:n.id},400);
 await c.call('/worker/sync',{id:n.id,kind:n.kind,info:{},reports:[]},401,{authorization:'Bearer unknown'});
 const {id}=await c.call('/api/action',{action:'cluster',name:'test',nodes:[n.id],type:'GPU',tenant:n.tenant});
 await c.call('/api/action',{action:'deploy',kind:'lab',cluster:id,name:'test-cpu',cpu:1,ram:1,gpu:0},400);
 await c.close();
 const after=await start(t,dir);
 await after.call('/api/login',{account:'admin',pw:input.admin});
 const state=await after.call('/api/state');
 assert.equal(state.nodes.length,1);assert.equal(state.nodes[0].cluster,id);
});
