import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {seed,upgradeDemo} from '../lib/data.mjs';
import {mutate} from '../lib/control.mjs';
import {dockerArgs} from '../agent.mjs';
import {benchPlan,benchRow} from '../lib/features.mjs';
import {runBench} from '../lib/bench.mjs';
import {trial} from '../lib/inference.mjs';

const state=seed(true);
upgradeDemo(state);
const cfg={demo:true,modelImage:'test/vllm',pdImage:'test/pd'};
const base={action:'deploy',cluster:'c0',kind:'model',model:'Qwen/test',name:'service',gpu:1,cpu:2,ram:4,output:800,input:200};
function deploy(s,opts){
 mutate(s,s.users[0],{...base,...opts},cfg);
 return s.jobs[0];
}
test('PD reserves distinct devices and applies only SGLang parameters',()=>{
 const pd={pd:true,prefill:1,decode:2,params:[{key:'context-length',value:'4096'}]};
 const j=deploy(structuredClone(state),pd);
 assert.equal(new Set(j.slots).size,3);
 assert.equal(j.gpu,3);
 const args=dockerArgs(j,{UNIGPU_PD_IMAGE:'test/pd',UNIGPU_ALLOWED_IMAGES:'test/pd'});
 assert.deepEqual(args.slice(-4),['1','2','--context-length','4096']);
 assert.ok(args.some(a=>a.includes('--pd-disaggregation')));
 for(const wrong of [{mode:'vgpu'},{task:'image'},{prefill:0},{decode:5},{params:[{key:'max-model-len',value:'4096'}]}])
   assert.throws(()=>deploy(structuredClone(state),{...pd,...wrong}));
});
test('vLLM arguments are separate and validated',()=>{
 const pair={key:'max-model-len',value:'8192'};
 const j=deploy(structuredClone(state),{params:[pair]});
 assert.deepEqual(dockerArgs(j,{UNIGPU_ALLOWED_IMAGES:'test/vllm'}).slice(-2),['--max-model-len','8192']);
 for(const params of [[pair,pair],[{key:'api-key',value:'test'}],[{...pair,value:'8192 --port 1'}]])
  assert.throws(()=>deploy(structuredClone(state),{params}));
});
test('custom vGPU has 1MiB precision and independent compute and memory limits',()=>{
 const s=structuredClone(state),n=s.nodes.find(x=>x.id==='n6');
 n.count=5;
 const cap=n.cards?.[4]?.total||n.vram*1024;
 const spec={mode:'vgpu',profile:'custom',core:25,memory:1};
 const j=deploy(s,spec);
 assert.deepEqual(j.slice,{core:25,memory:1});
 assert.equal(j.gpu,0.25);
 assert.throws(()=>dockerArgs(j,{UNIGPU_ALLOWED_IMAGES:'test/vllm'}),/HAMi-core/);
 for(const wrong of [{memory:0},{core:0},{memory:1.5},{core:76},{memory:cap}])
  assert.throws(()=>deploy(structuredClone(s),{...spec,name:'next',...wrong}));
 const second=deploy(s,{...spec,name:'second',memory:cap-1,core:75});
 assert.deepEqual(second.slots,j.slots);
});
async function local(t,fn){
 const server=http.createServer(async(req,res)=>{
   let body='';for await(const b of req)body+=b;
   fn(req,res,body);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>new Promise(r=>server.close(r)));
 return server.address().port;
}
test('live trial sends explicit thinking setting and only attaches valid search sources',async t=>{
 const s=structuredClone(state),j=s.jobs.find(x=>x.id==='j0'),u=s.users[0];
 let query,body;
 j.publicPort=await local(t,(req,res,raw)=>{
  if(req.url==='/search'){
   query=new URLSearchParams(raw);
   res.end(JSON.stringify({results:[{url:'javascript:ignored'},{url:'https://example.org',content:'sample source'}]}));
  }else{
   body=JSON.parse(raw);
   res.end(JSON.stringify({choices:[{message:{content:'ok'}}],usage:{prompt_tokens:12,completion_tokens:5}}));
  }
 });
 const hosts={[s.nodes.find(n=>n.id===j.node).name]:'http://127.0.0.1'};
 const opts={job:j.id,q:'test',web:true,thinking:false};
 await assert.rejects(trial(s,u,opts,hosts,false),/UNIGPU_SEARCH_URL/);
 const {result,line}=await trial(s,u,opts,hosts,false,'http://127.0.0.1:'+j.publicPort+'/search');
 assert.equal(query.get('q'),'test');
 assert.equal(query.get('format'),'json');
 assert.equal(result.sources.length,1);
 assert.match(body.messages[0].content,/sample source/);
 assert.equal(body.chat_template_kwargs.enable_thinking,false);
 assert.equal(line.amount,12*j.input+5*j.output);
 await trial(s,u,{job:j.id,q:'plain'},hosts,false);
 assert.equal(body.chat_template_kwargs,undefined);
 assert.equal(body.messages.at(-1).content,'plain');
});
test('SSE benchmark measures concurrency and bills only valid samples',async t=>{
 const s=structuredClone(state),j=s.jobs.find(x=>x.id==='j0'),u=s.users[0];
 const spec={job:j.id,levels:'2,1',count:4,limit:64,slo:1000};
 assert.throws(()=>benchPlan(s,u,{...spec,count:1}));
 assert.throws(()=>benchPlan(s,{...u,role:'user'},spec));
 const plan=benchPlan(s,u,spec),lines=[],rows=[];
 let active=0,peak=0,requests=0;
 const port=await local(t,(req,res,body)=>{
  const seq=++requests;
  peak=Math.max(peak,++active);
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
  setTimeout(()=>{
   active--;
   const usage={prompt_tokens:12,completion_tokens:seq===1?-1:5};
   res.end('data: '+JSON.stringify({choices:[],usage})+'\n\ndata: [DONE]\n\n');
  },12);
 });
 const abort=new AbortController();
 const run=()=>runBench(plan,j,u,'http://127.0.0.1:'+port,'sample',abort.signal,l=>lines.push(l),r=>rows.push(r));
 await run();
 assert.equal(peak,2);
 assert.deepEqual(rows.map(r=>[r.c,r.n,r.ok,r.output]),[[1,4,3,15],[2,4,4,20]]);
 assert.equal(lines.length,7);
 assert.ok(lines.every(l=>l.source==='压测评估'&&l.amount===6400));
 assert.ok(rows.every(r=>r.tps>0&&Number.isFinite(r.p99)&&r.latency>=r.p99));
 assert.equal(benchRow(1,[null],100).p99,null);
 abort.abort();await run();assert.equal(requests,8);
});
