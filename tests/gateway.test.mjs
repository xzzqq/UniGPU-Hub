import assert from 'node:assert/strict';
import {test} from 'node:test';
import {admit,settle,gatewayStats,configureRoute,initGateway} from '../lib/gateway.mjs';
import {seed} from '../lib/data.mjs';

const request={key:'k',caller:'test',limit:10,messages:[{role:'user',content:'hi'}]};
const result={input:2,output:4};
const now=Date.UTC(2026,10,30,15,59,59,500);
function fixture(){
 const s=seed(true);
 initGateway(s,true);
 return {s,r:{...s.routes[1],rpm:0,keyRpm:0,tpm:0,qps:0,monthly:0,concurrent:0},x:gatewayStats({},now)};
}
test('smooth weighting and round robin skip unavailable services',()=>{
 const {s,r,x}=fixture();
 const run=()=>{const t=admit(s,r,x,request,now);settle(x,t,result,now);return t.j.name};
 assert.deepEqual([run(),run(),run()],['qwen3-coder','qwen3-8b','qwen3-coder']);
 r.policy='weight';r.targets[1].weight=3;
 const hits=Array.from({length:20},run);
 assert.equal(hits.filter(x=>x==='qwen3-8b').length,15);
 s.jobs.find(j=>j.name==='qwen3-8b').status='stopped';
 assert.equal(run(),'qwen3-coder');
 s.jobs.find(j=>j.name==='qwen3-coder').status='failed';
 assert.throws(run,{status:503});assert.equal(x.errors,1);
});
test('smart selection avoids an occupied or recently failed backend',()=>{
 const {s,r,x}=fixture();r.policy='smart';
 const a=admit(s,r,x,request,now),b=admit(s,r,x,request,now);
 assert.notEqual(a.j.id,b.j.id);settle(x,a,null,now);settle(x,b,result,now+15);
 const c=admit(s,r,x,request,now+16);
 assert.equal(c.j.id,b.j.id);settle(x,c,result,now+20);
 assert.equal(x.active,0);assert.equal(x.ok,2);assert.equal(x.errors,1);
});
test('rate windows and monthly quota reserve in-flight requests then settle actual usage',()=>{
 for(const [k,v] of Object.entries({concurrent:1,rpm:1,qps:1,tpm:32,keyRpm:1,monthly:1,tokenQuota:32})){
  const {s,r,x}=fixture();r[k]=v;
  const a=admit(s,r,x,request,now);
  assert.throws(()=>admit(s,r,x,request,now),{status:429},k);
  assert.equal(x.blocks,1);
  settle(x,a,result,now+1);
  assert.deepEqual([x.calls,x.tokens,x.pending,x.reserved,x.active],[1,6,0,0,0]);
  const b=admit(s,r,x,request,now+61000);settle(x,b,result,now+62000);
  assert.equal(x.calls,1);assert.equal(x.tokens,6);
 }
});
test('per-key limit is separate and month quota cannot be spent twice',()=>{
 const {s,r,x}=fixture();r.keyRpm=1;r.monthly=2;
 const a=admit(s,r,x,request,now);settle(x,a,result,now);
 assert.throws(()=>admit(s,r,x,request,now),/单个密钥/);
 const b=admit(s,r,x,{...request,key:'other'},now);settle(x,b,result,now);
 assert.throws(()=>admit(s,r,x,{...request,key:'third'},now),/本月/);
 assert.equal(x.logs.length,4);
});
test('route configuration enforces tenant, job type, duplicate and policy boundaries',()=>{
 const {s,r}=fixture();
 const admin={role:'admin'},dev={role:'user',tenant:r.tenant},other={role:'operator',tenant:'lab'};
 const save=(u,changes={})=>configureRoute(s,u,{...r,action:'route',...changes});
 assert.throws(()=>save(dev),{status:403});assert.throws(()=>save(other),{status:403});
 assert.throws(()=>save(admin,{policy:'direct'}),/只能/);
 assert.throws(()=>save(admin,{targets:[r.targets[0],r.targets[0]]}),/重复/);
 assert.throws(()=>save(admin,{targets:[{id:'j5'}]}),/模型/);
 assert.throws(()=>save(admin,{rpm:-1}));
 assert.throws(()=>save(admin,{name:'??'}));
});
