import {once} from 'node:events';
import {check,id} from './data.mjs';

async function* demoChunks(payload){
  const reply='【模拟回复】网关已完成流式路由测试。'.slice(0,payload.max_tokens);
  const input=Math.ceil(payload.messages.reduce((n,m)=>n+m.content.length,0)*.8);
  const base={id:'chatcmpl-'+id(),created:Math.floor(Date.now()/1000),object:'chat.completion.chunk'};
  for(const content of reply){
    yield {...base,choices:[{index:0,delta:{content},finish_reason:null}]};
  }
  yield {...base,choices:[{index:0,delta:{},finish_reason:'stop'}]};
  yield {...base,choices:[],usage:{prompt_tokens:input,completion_tokens:reply.length,total_tokens:input+reply.length}};
}

// Accept one JSON object per SSE data line. Preserve UTF-8 code points across network chunks.
export async function* upstreamChunks(url,secret,payload,signal){
  const r=await fetch(url,{method:'POST',redirect:'error',signal,
    headers:{authorization:'Bearer '+secret,'Content-Type':'application/json',Accept:'text/event-stream'},
    body:JSON.stringify({...payload,stream:true,stream_options:{include_usage:true}})});
  if(!r.ok){await r.body?.cancel();check(false,'上游流式请求失败',502)}
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let buffer='',size=0;
  for await(const bytes of r.body){
    size+=bytes.length;
    check(size<=32*1024*1024,'响应超出限制',502);
    buffer+=decoder.decode(bytes,{stream:true});
    const lines=buffer.split('\n');buffer=lines.pop();
    check(buffer.length<1_000_000,'单个事件超出限制',502);
    for(const line of lines){
      if(!line.startsWith('data:'))continue;
      const text=line.slice(5).trim();
      if(text==='[DONE]')return;
      if(text){
        const part=JSON.parse(text);
        check(part&&!part.error&&Array.isArray(part.choices),'上游事件格式无效',502);
        yield part;
      }
    }
  }
  check(buffer.trim()==='data: [DONE]','上游流提前结束',502);
}
export async function forwardStream({res,url,secret,payload,alias,start,demo}){
  const abort=new AbortController();
  const cancel=()=>abort.abort();
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(180000)]);
  res.once('close',cancel);
  let usage,ttft;
  try{
    if(res.destroyed)throw Error();
    const source=demo?demoChunks(payload):upstreamChunks(url,secret,payload,signal);
    for await(const part of source){
      if(signal.aborted)throw Error();
      const delta=part.choices[0]?.delta;
      if(delta?.content||delta?.reasoning_content||delta?.reasoning)ttft??=Date.now()-start;
      if(part.usage)usage=part.usage;
      if(!res.headersSent)res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','X-Accel-Buffering':'no'});
      part.model=alias;
      if(!res.write('data: '+JSON.stringify(part)+'\n\n'))await once(res,'drain',{signal});
    }
    const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=10_000_000;
    check(valid(usage?.prompt_tokens)&&valid(usage?.completion_tokens),'上游未返回有效用量，未计费',502);
    return {usage,ttft};
  }catch(e){
    check(false,e.status===502?e.message:'响应流中断，未计费',502);
  }finally{res.off('close',cancel);cancel()}
}
