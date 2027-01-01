import {version} from './version.mjs';
import {check} from './data.mjs';
import {appInfo,released,appPrincipal,runApplication} from './apps.mjs';

export function appHttp(){
 const windows=new Map();
 return async function handle({req,res,json,s,u,b,match,bearer,env}){
  const [,key,channel]=match,post=req.method==='POST',mcp=channel==='mcp';
  if(mcp||channel==='api'){
   check(post,'仅支持POST',405);
   u=appPrincipal(s,key,channel,bearer);
  }
  const a=released(s,key,u,channel);
  if(!post)return json({...appInfo(a),demo:env.demo});
  async function invoke(input){
   const now=Date.now();
   for(const [k,v] of windows)if(!v.active&&now-v.start>=60000)windows.delete(k);
   const w=windows.get(key)||{start:now,count:0,active:0};
   if(now-w.start>=60000){w.start=now;w.count=0}
   check(w.active<4&&w.count<a.release.rpm,'应用繁忙或超过每分钟请求上限',429);
   w.count++;w.active++;windows.set(key,w);
   try{return await runApplication(s,u,key,channel,input,env)}
   finally{w.active--}
  }
  if(!mcp)return json(await invoke(b));
  const versions=['2025-03-26','2025-06-18','2025-11-25'];
  const protocol=req.headers['mcp-protocol-version'];
  check(!protocol||versions.includes(protocol),'协议版本无效');
  const answer=(result,error)=>json({jsonrpc:'2.0',id:b.id??null,...(error?{error}:{result})});
  const fail=(code,message)=>answer(null,{code,message});
  if(b.jsonrpc!=='2.0'||typeof b.method!=='string')return fail(-32600,'Invalid Request');
  if(b.id===undefined&&b.method.startsWith('notifications/')){res.writeHead(202);return res.end()}
  if(typeof b.id!=='string'&&!Number.isSafeInteger(b.id))return fail(-32600,'Missing request id');
  if(b.method==='initialize')return answer({protocolVersion:versions.includes(b.params?.protocolVersion)?b.params.protocolVersion:'2025-06-18',
   capabilities:{tools:{}},serverInfo:{name:'UniGPU-Hub',version}});
  if(b.method==='ping')return answer({});
  if(b.method==='tools/list')return answer({tools:[{name:'ask_agent',description:a.published.name+' · '+a.release.description,
   inputSchema:{type:'object',properties:{query:{type:'string',maxLength:5000},confirmed:{type:'boolean',description:'确认向外部模型或MCP传输相关数据'}},
    required:a.release.remote?['query','confirmed']:['query'],additionalProperties:false}}]});
  if(b.method!=='tools/call')return fail(-32601,'Method not found');
  const args=b.params?.arguments;
  if(b.params?.name!=='ask_agent'||typeof args?.query!=='string')return fail(-32602,'Invalid params');
  try{
   const r=await invoke({q:args.query,confirmed:args.confirmed});
   return answer({content:[{type:'text',text:r.content}]});
  }catch(e){return answer({isError:true,content:[{type:'text',text:e.status?e.message:'调用失败'}]})}
 };
}
