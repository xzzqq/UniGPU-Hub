import {version,releaseName} from './lib/version.mjs';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8').replaceAll('\r\n','\n');
const inline=s=>s.replace(/^import .+;\n/gm,'').replaceAll('export ','');
const data=inline(read('lib/data.mjs'));
const control=inline(read('lib/control.mjs'));
const server=read('server.mjs');
const app=read('public/app.js');
const icon='data:image/svg+xml;base64,'+Buffer.from(read('public/logo.svg')).toString('base64');
const offline=`
const offlineEngine=(()=>{
 const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(24))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const id=()=>token().slice(0,16),password=()=>'',hash=()=>'offline';
 ${data.slice(data.indexOf('function check('))}
 ${inline(read('lib/external.mjs'))}
 ${inline(read('lib/gateway.mjs'))}
 ${inline(read('lib/features.mjs'))}
 ${inline(read('lib/engines.mjs'))}
 ${inline(read('lib/repository.mjs'))}
 ${inline(read('lib/parallel.mjs'))}
 ${control}
 ${inline(read('lib/workflows.mjs'))}
 ${inline(read('lib/agents.mjs'))}
 ${inline(read('lib/apps.mjs'))}
 ${server.slice(server.indexOf('const money='),server.indexOf('async function body('))}
 const cfg={version:${JSON.stringify(version)},demo:true,offline:true,sso:true,search:true,images:['nginx:alpine'],labImage:'quay.io/jupyter/pytorch-notebook:latest',modelImage:'vllm/vllm-openai:latest'};
 const key='unigpu.offline.v4';
 let db=JSON.parse(localStorage.getItem(key)||'null')||seed(true);
 upgradeDemo(db);initGateway(db,true);demoExternals(db);demoEngines(db);demoRepositories(db);db.usage??=demoGatewayUsage(db);
 let member=()=>db.users.find(u=>u.id===sessionStorage.uniPrincipal&&!u.disabled);
 function persist(s){localStorage.setItem(key,JSON.stringify(s));db=s}
 function download(q){
  const u=member(),rows=filtered(db,u,new URLSearchParams(q));
  const csv=[['流水号','北京时间','租户','模型服务','调用方','请求数','输入词元','输出词元','输入单价(元/百万词元)','输出单价(元/百万词元)','费用(元)','来源','模型类型','每次单价(元)','网关路由','策略','请求ID','首词延迟(ms)','总耗时(ms)','服务商','上游模型ID'],...rows.map(x=>{const [tenantLabel,caller]=billIdentity(db,x);return [x.id,iso(x.time),tenantLabel,x.model,caller,x.requests,x.input,x.output,(x.ip/100).toFixed(2),(x.op/100).toFixed(2),money(x.amount),x.source,x.task||'chat',x.rate==null?'':(x.rate/100).toFixed(2),x.route||'',x.policy||'',x.requestId||'',x.ttft??'',x.duration??'',cloudCatalog[x.provider]?.label||'',x.upstream||'']})];
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\\ufeff'+csv.map(row=>row.map(quote).join(',')).join('\\r\\n')],{type:'text/csv;charset=utf-8'}));
  a.download='UniGPU-Hub-bill-'+iso(Date.now()).slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  event(db,u,'导出演示账单',rows.length+'笔');persist(db);
 }
 async function request(path,b={}){
  const u=member();
  if(path==='info')return {...cfg,sso:false,providers:(db.providers||[]).filter(p=>p.enabled),authenticated:!!u,accounts:demoAccounts(db.users,true)};
  if(path==='login'){
   const account=db.users.find(x=>x.account===String(b.account).toLowerCase()&&!x.disabled&&!x.sso);
   check(account&&demoAccounts([account],true)[0].demoPassword===b.pw,'账号或密码错误');
   sessionStorage.uniPrincipal=account.id;event(db,account,'登录演示控制台',account.account);persist(db);return {};
  }
  if(path==='logout'){sessionStorage.removeItem('uniPrincipal');return {}}
  check(u,'请登录');
  if(path==='state')return structuredClone({...visible(db,u,cfg),...gatewayView(db,u,db.usage),...agentView(db,u,cfg),...appsView(db,u)});
  if(path==='apps/manage'){
   const next=structuredClone(db),r=appAction(next,u,b,cfg);persist(next);return r;
  }
  if(path.startsWith('apps/')){
   const [,key,channel]=path.split('/');
   check(channel==='gallery','离线版请在应用广场体验对话');
   try{return await runApplication(db,u,key,channel,b,{...cfg,charge:l=>db.ledger.unshift(l),record:l=>appendRun(db,l)})}
   finally{persist(db)}
  }
  if(path==='workflows/save'){
   const next=structuredClone(db);
   const result=storeWorkflow(next,u,b,cfg);persist(next);return result;
  }
  if(path==='workflows/run'){
   try{return await testWorkflow(db,u,b,{...cfg,charge:line=>db.ledger.unshift(line)})}
   finally{persist(db)}
  }
  if(path==='agents/save'){
   const next=structuredClone(db);
   const result=saveAgent(next,u,b,cfg);persist(next);return result;
  }
  if(path==='agents/chat'){
   const result=await runAgentChat(db,u,b,{...cfg,charge:line=>db.ledger.unshift(line)});
   persist(db);return result;
  }
  if(path.startsWith('models/')){
   const next=structuredClone(db);
   const r=simulateRepository(next,u,path.slice(7),b);
   persist(next);return structuredClone(r);
  }
  if(path==='action'){
   check(b.action!=='password','离线演示不保存本地密码');
   const next=structuredClone(db);
   const r=mutate(next,find(next.users,u.id),b,cfg);
   if(b.action==='routeDelete')delete next.usage[r.id];
   persist(next);return r;
  }
  if(path==='benchmark'){
    const plan=simulateBench(benchPlan(db,u,b));db.benchmarks=[plan,...db.benchmarks||[]].slice(0,100);persist(db);return {id:plan.id};
  }
  if(path==='search'){check(inScope(u,find(db.books,b.book)),'无权访问');return search(db,b.book,str(b.q,300))}
  if(path==='gateway-test'){
   check(['admin','operator'].includes(u.role),'无权测试网关路由',403);
   const r=db.routes.find(x=>x.id===b.route&&inScope(u,x));check(r,'路由不存在');
   const x=db.usage[r.id]??=gatewayStats(),q=str(b.q,5000);
   const messages=[{role:'user',content:q}],limit=num(b.max_tokens??1024,1,8192);
   let ticket;
   try{
    ticket=admit(db,r,x,{messages,limit,key:'test-'+u.id,caller:u.account});
    const j=ticket.j,result=demoTrial(j,trialInput(j,{q,limit}));
    result.output=Math.min(result.output,limit);
    const line=recordTrial(j,u,result,true,Date.now()-ticket.req.time);
    Object.assign(line,{route:r.name,routeId:r.id,policy:r.policy,source:'网关模拟',requestId:ticket.req.id});
    settle(x,ticket,line);ticket=null;
    db.ledger.unshift(line);
    return {content:result.content,line};
   }finally{if(ticket)settle(x,ticket,null);persist(db)}
  }
  if(path==='external-test'){
   const j=find(db.externals,b.id);
   check(['admin','operator'].includes(u.role)&&inScope(u,j)&&j.status==='running','无法测试此模型');
   const line=recordTrial(j,u,{input:5,output:1},true,0);
   j.probe={ok:true,time:Date.now(),ms:0,detail:'模拟通过'};
   line.source='外部测试模拟';db.ledger.unshift(line);persist(db);
   return {line,reply:'模拟通过，未向供应商发送请求。'};
  }
  if(path==='trial'){
   const j=find(['admin','operator'].includes(u.role)?gatewayModels(db):db.jobs,b.job);
   check(j.kind==='model'&&inScope(u,j)&&j.status==='running'&&(j.external||online(find(db.nodes,j.node))),'模型不可用');
   const result=demoTrial(j,trialInput(j,b));result.simWeb=b.web;result.simThink=b.thinking;
   const line=recordTrial(j,u,result,true,0);
   db.ledger.unshift(line);persist(db);return {result,line};
  }
  if(path==='chat'){
   const j=find(db.jobs,b.job);check(inScope(u,j)&&j.status==='running','模型服务不可用');
   const refs=b.book?search(db,b.book,str(b.q,300)):[];
   check(!b.book||refs.length,'没有检索到相关片段，未调用模型');
   const content=refs.length?'【演示检索】'+refs[0].content:'【模拟回复】已收到请求，离线版仅演示调用与计费流程，未执行模型推理。';
   const input=Math.ceil((str(b.q,5000).length+refs.map(x=>x.content).join('').length)*.8),output=Math.ceil(content.length*.8);
   const line={id:id(),tenant:j.tenant,model:j.name,job:j.id,user:u.id,time:Date.now(),input,output,amount:input*j.input+output*j.output,ip:j.input,op:j.output,requests:1,source:'离线模拟'};
   db.ledger.unshift(line);persist(db);return {line,refs,content};
  }
  throw Error('离线版不支持此操作');
 }
 return {request,download};
})();
`;
const client=app.slice(0,app.indexOf('async function api('))+'const api=offlineEngine.request;\n'+app.slice(app.indexOf('async function showLogin('));
const adapted=client
 .replace("location.href='/api/export?'+new URLSearchParams({...billFilter,tenant:scope})","offlineEngine.download({...billFilter,tenant:scope})")
 .replaceAll("history.replaceState(null,'','/')","history.replaceState(null,'',location.pathname)")
 .replaceAll('location.origin',"'http://127.0.0.1:8787'")
 .replaceAll("S.me.sso?'':link","true?'':link")
 .replace('本环境使用独立的演示数据库。','离线演示在本浏览器内保存模拟数据，请勿录入真实凭据或敏感内容。')
 .replace('本机演示 · 模拟工作负载','离线演示 · 模拟工作负载')
 .replace('请复制并保存密钥，关闭后无法再次查看。','离线模拟密钥，仅演示创建流程，无法访问服务。')
 .replace('OpenAI兼容地址','服务端版本调用示例')
 .replace('初始密码（至少12位）','演示占位密码（任意12位，不会保存）')
 .replaceAll('演示环境</button>','离线演示</button>');
const result=read('public/index.html')
 .replace('<title>UniGPU-Hub','<title>UniGPU-Hub v'+version)
 .replace('<link rel="stylesheet" href="/workflow.css">',()=>'<style>'+read('public/workflow.css')+'</style>')
 .replace('<link rel="stylesheet" href="/center.css">',()=>'<style>'+read('public/center.css')+'</style>')
 .replace('<link rel="stylesheet" href="/agents.css">',()=>'<style>'+read('public/agents.css')+'</style>')
 .replace('<link rel="stylesheet" href="/guide.css">',()=>'<style>'+read('public/guide.css')+'</style>')
 .replace('<link rel="stylesheet" href="/topology.css">',()=>'<style>'+read('public/topology.css')+'</style>')
 .replace('<link rel="stylesheet" href="/templates.css">',()=>'<style>'+read('public/templates.css')+'</style>')
 .replace('<link rel="stylesheet" href="/repository.css">',()=>'<style>'+read('public/repository.css')+'</style>')
 .replace('<link rel="stylesheet" href="/engines.css">',()=>'<style>'+read('public/engines.css')+'</style>')
 .replace('<link rel="stylesheet" href="/cloud.css">',()=>'<style>'+read('public/cloud.css')+'</style>')
 .replace('<link rel="stylesheet" href="/nova.css">',()=>'<style>'+read('public/nova.css')+'</style>')
 .replace('<link rel="stylesheet" href="/console.css">',()=>'<style>'+read('public/console.css')+'</style>')
 .replace('<link rel="stylesheet" href="/style.css">',()=>'<style>'+read('public/style.css')+'</style>')
 .replace(/<script .+<\/script>\n/,'')
 .replace('</body>',()=>'<script>\n'+read('public/icons.js')+'\n'+read('public/v2.js')+'\n'+read('public/console.js')+'\n'+read('public/nova.js')+'\n'+read('public/cloud.js')+'\n'+read('public/engines.js')+'\n'+read('public/repository.js')+'\n'+read('public/recipe.js')+'\n'+read('public/templates.js')+'\n'+read('public/topology.js')+'\n'+read('public/guide.js')+'\n'+read('public/workflow.js')+'\n'+read('public/agents.js')+'\n'+read('public/center.js')+'\n'+offline+adapted+'\n</script></body>')
 .replaceAll('/logo.svg',icon);
if(result.includes('fetch(')||!result.includes('offlineEngine.download'))throw Error('离线构建检查失败');
export const demoHTML=result;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const topology=process.argv.includes('--topology'),agents=process.argv.includes('--agents');
 const name=releaseName+'-离线演示'+(agents?'-智能体':topology?'-拓扑':'')+'.html';
 const html=agents||topology?result.replace("page=location.hash.slice(1)||'home'","page=location.hash.slice(1)||'"+(agents?'agents':'topology')+"'"):result;
 writeFileSync(new URL(name,import.meta.url),html);
}
