import {version} from './version.mjs';
import {readFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {Worker} from 'node:worker_threads';
import {check,str} from './data.mjs';

// Only the host operator can register endpoints, credential references and SQL.
// Clients choose a scoped alias. No shell, arbitrary URLs or generated SQL.
export function agentConnectors(env,demo){
 if(demo)return {demo:true,tools:[]};
 const file=env.UNIGPU_AGENT_TOOLS_FILE;
 const entries=file?JSON.parse(readFileSync(file,'utf8')):[];
 check(Array.isArray(entries)&&entries.length<=100,'工具配置必须是数组，最多100个连接');
 const tools=[];
 for(const x of entries){
  const {kind,key}=x,tenant=str(x.tenant);
  check(['db','mcp'].includes(kind)&&typeof key==='string'&&/^[a-zA-Z][\w-]{0,47}$/.test(key)&&key!=='inventory'&&
    !tools.some(v=>v.key===key&&v.tenant===tenant),'工具类型、标识或租户配置无效');
  const t={kind,key,tenant,name:str(x.name,60),description:str(x.description,300)};
  if(kind==='db'){
   check(isAbsolute(x.path)&&/^select\s/i.test(x.sql)&&!x.sql.includes(';')&&x.sql.split('?').length===2,'SQLite工具需配置绝对路径及带一个?参数的SELECT');
   t.path=x.path;t.sql=x.sql;
  }else{
   const url=new URL(x.url);
   check(!url.username&&!url.password&&!url.hash&&!url.search&&(url.protocol==='https:'||
    url.protocol==='http:'&&['127.0.0.1','[::1]'].includes(url.hostname)),'MCP地址须为HTTPS或本机回环HTTP');
   check(x.readOnly===true&&typeof x.tool==='string'&&/^[\w.-]{1,100}$/.test(x.tool),'仅可批准已确认只读的MCP工具');
   if(x.tokenEnv)check(/^[A-Z][A-Z0-9_]+$/.test(x.tokenEnv)&&env[x.tokenEnv],'MCP凭据未设置');
   t.url=url;t.token=x.tokenEnv?env[x.tokenEnv]:null;t.tool=x.tool;t.field=x.field===null?null:str(x.field||'query',60);
  }
  tools.push(t);
 }
 return {tools,demo:false,async invoke(tenant,key,query){
  const t=tools.find(v=>v.key===key&&v.tenant===tenant);
  check(t,'未授权的工具',403);
  try{return t.kind==='db'?await lookup(t,query):await mcp(t,query)}
  catch{check(false,t.name+' 查询失败，请核对'+(t.kind==='db'?'只读文件和预设查询':'MCP地址、凭据、工具参数或响应格式'),502)}
 }};
}
function lookup(t,query){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./agent-sqlite.mjs',import.meta.url),{workerData:{path:t.path,sql:t.sql,query},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:64}});
  const timer=setTimeout(()=>{worker.terminate();reject(Error('timeout'))},4500);
  worker.once('message',resolve);
  worker.once('error',reject);
  worker.once('exit',()=>{clearTimeout(timer);reject(Error('worker ended'))});
 });
}
async function rpcBody(r,id){
 const stream=r.headers.get('content-type')?.startsWith('text/event-stream');
 let text='',bytes=0;
 const decode=new TextDecoder();
 for await(const chunk of r.body){
  if((bytes+=chunk.length)>512*1024)throw Error('oversize');
  text+=decode.decode(chunk,{stream:true});
  if(stream){
   const frames=text.split(/\r?\n\r?\n/);text=frames.pop();
   for(const event of frames){
    const raw=event.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
    if(raw){const data=JSON.parse(raw);if(data.id===id)return data}
   }
  }
 }
 return JSON.parse(text+decode.decode());
}
async function mcp(t,query){
 const headers={'content-type':'application/json',accept:'application/json, text/event-stream'};
 if(t.token)headers.authorization='Bearer '+t.token;
 const signal=AbortSignal.timeout(15000);
 const call=async(method,params,id)=>{
  const r=await fetch(t.url,{method:'POST',headers,signal,redirect:'error',body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
  if(!r.ok){await r.body?.cancel();throw Error('http')}
  if(!id){await r.body?.cancel();return}
  const data=await rpcBody(r,id);
  if(data.jsonrpc!=='2.0'||data.id!==id||!data.result||data.error)throw Error('rpc');
  if(id===1&&r.headers.has('mcp-session-id'))headers['mcp-session-id']=r.headers.get('mcp-session-id');
  return data.result;
 };
 try{
  const init=await call('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'UniGPU-Hub',version}},1);
  if(!init.capabilities?.tools||!['2025-03-26','2025-06-18','2025-11-25'].includes(init.protocolVersion))throw Error('protocol');
  headers['mcp-protocol-version']=init.protocolVersion;
  await call('notifications/initialized',{});
  const r=await call('tools/call',{name:t.tool,arguments:t.field?{[t.field]:query}:{}},2);
  if(r.isError)throw Error('tool');
  const result=r.structuredContent?JSON.stringify(r.structuredContent):r.content?.filter(x=>x.type==='text').map(x=>x.text).join('\n');
  if(!result)throw Error('empty');
  return result;
 }finally{
  if(headers['mcp-session-id'])await fetch(t.url,{headers,method:'DELETE',redirect:'error',signal:AbortSignal.timeout(2000)}).then(r=>r.body?.cancel()).catch(()=>{});
 }
}
