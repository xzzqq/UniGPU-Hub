import {benchRow} from './features.mjs';
import {upstreamChunks} from './stream.mjs';
import {recordTrial} from './data.mjs';

export async function runBench(plan,j,user,url,prompt,abort,charge,update){
 for(const c of plan.levels){
  if(abort.aborted)break;
  const items=[],start=performance.now();
  let next=0;
  async function worker(){
   while(!abort.aborted&&next++<plan.count){
    const begin=performance.now();
    let usage,ttft;
    try{
     const signal=AbortSignal.any([abort,AbortSignal.timeout(120000)]);
     const payload={model:j.name,messages:[{role:'user',content:prompt}],max_tokens:plan.limit,temperature:0};
     for await(const d of upstreamChunks(url,j.secret,payload,signal)){
       const x=d.choices[0]?.delta;
       if(x?.content||x?.reasoning_content||x?.reasoning)ttft??=Math.round(performance.now()-begin);
       if(d.usage)usage=d.usage;
     }
     if(![usage?.prompt_tokens,usage?.completion_tokens].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000000))throw Error();
    }catch{if(!abort.aborted)items.push(null);continue}
    const latency=Math.round(performance.now()-begin);
    const line=recordTrial(j,user,{input:usage.prompt_tokens,output:usage.completion_tokens},false,latency);
    charge({...line,source:'压测评估',benchmark:plan.id,ttft});
    items.push({latency,ttft,output:line.output});
   }
  }
  await Promise.all(Array.from({length:c},worker));
  if(!items.length)break;
  const row=benchRow(c,items,performance.now()-start);
  update(row);
  if(!row.ok)break;
 }
}
