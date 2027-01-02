import {schedule} from '../lib/control.mjs';
import {num} from '../lib/data.mjs';
import assert from 'node:assert/strict';
const count=num(process.argv[2]||1000,1,20000),runs=num(process.argv[3]||30,1,500);
const nodes=Array.from({length:count},(_,i)=>({id:'node-'+i,model:'NVIDIA L20',tenant:'test',cluster:'maas',
 kind:'Docker',cpu:128,ram:1024,count:8,runtime:true,nvidia:true,seen:Date.now(),util:i%80}));
const jobs=nodes.flatMap(n=>Array.from({length:6},(_,i)=>({id:n.id+'-'+i,tenant:'test',node:n.id,slots:[i],gpu:1,cpu:8,ram:32,status:'running'})));
const s={nodes,jobs,tenants:[{id:'test',quota:8*count}]};
const elapsed=[];
for(let i=0;i<runs+3;i++){
 const job={id:'probe',kind:'model',model:'test/model',tenant:'test',cluster:'maas',gpu:2,cpu:4,ram:16,placement:'balanced'};
 const start=performance.now();schedule(s,job,false);
 const ms=performance.now()-start;
 assert.deepEqual(job.slots,[6,7]);
 if(i>=3)elapsed.push(ms);
}
elapsed.sort((a,b)=>a-b);
const percentile=p=>Number(elapsed[Math.ceil(elapsed.length*p)-1].toFixed(2));
console.log(JSON.stringify({nodes:count,cards:8*count,heldJobs:jobs.length,runs,p50_ms:percentile(.5),p95_ms:percentile(.95),max_ms:percentile(1)}));
