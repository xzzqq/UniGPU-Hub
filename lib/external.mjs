import {check,str,num,id} from './data.mjs';

export const cloudCatalog={
 bailian:{label:'阿里云百炼',sample:'qwen-plus',bases:[
  ['北京 · 业务空间','https://{workspace}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'],
  ['新加坡 · 业务空间','https://{workspace}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1'],
  ['东京 · 业务空间','https://{workspace}.ap-northeast-1.maas.aliyuncs.com/compatible-mode/v1'],
  ['北京 · DashScope','https://dashscope.aliyuncs.com/compatible-mode/v1'],
  ['新加坡 · DashScope','https://dashscope-intl.aliyuncs.com/compatible-mode/v1']
 ]},
 ark:{label:'火山引擎方舟',sample:'ep-xxxxxxxx',bases:[['北京','https://ark.cn-beijing.volces.com/api/v3']]},
 deepseek:{label:'DeepSeek',sample:'deepseek-flash',bases:[['官方 API','https://api.deepseek.com']]},
 compatible:{label:'OpenAI兼容',sample:'gpt-4o-mini',bases:[['OpenAI','https://api.openai.com/v1']]}
};

export function externalCatalog(allow=''){
 const list=structuredClone(cloudCatalog);
 for(const raw of allow.split(',').map(s=>s.trim().replace(/\/+$/,'')).filter(Boolean)){
   const url=new URL(raw);
   check(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&!raw.includes('{')&&!raw.endsWith('/chat/completions'),'UNIGPU_EXTERNAL_BASES 必须为HTTPS基础地址，不能包含凭据、参数或接口后缀');
   list.compatible.bases.push([url.host+url.pathname,raw]);
 }
 return list;
}

export function cloudBase(catalog,provider,base,workspace){
 check(typeof provider==='string'&&Object.hasOwn(catalog,provider),'不支持的服务商');
 check(catalog[provider].bases.some(([,template])=>template===base),'外部服务地址未获批准');
 if(base.includes('{workspace}')){
   check(typeof workspace==='string'&&/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(workspace),'请填写正确的百炼业务空间ID');
   return base.replace('{workspace}',workspace);
 }
 return base;
}
export function configureExternal(s,u,b,cfg,seal){
 check(['admin','operator'].includes(u.role),'无权管理外部模型',403);
 const list=s.externals??=[];
 const old=b.id?list.find(j=>j.id===b.id):null;
 check(!b.id||old,'外部模型不存在',404);
 const tenant=old?.tenant||b.tenant;
 check(s.tenants.some(t=>t.id===tenant)&&(u.role==='admin'||u.tenant===tenant),'无权管理该租户',403);
 check(!old||!b.tenant||b.tenant===tenant,'不能变更租户');
 if(b.action!=='externalSave'){
   check(old,'请选择外部模型');
   if(b.action==='externalDelete'){
     check(old.status==='stopped','请先停用外部模型');
     check(!s.routes?.some(r=>r.targets.some(t=>t.id===old.id)),'请先从AI网关路由中移除此模型');
     s.externals=list.filter(j=>j!==old);
     return {title:'删除外部模型',job:old};
   }
   old.status=old.status==='running'?'stopped':'running';
   old.updated=Date.now();
   return {title:old.status==='running'?'启用外部模型':'停用外部模型',job:old};
 }
 const name=str(b.name,64),model=str(b.model,180);
 check(/^[a-zA-Z0-9][\w.-]*$/.test(name),'名称只能包含字母、数字、下划线、点和短横线');
 check(/^[a-zA-Z0-9][\w./:@+-]*$/.test(model),'上游模型ID格式不正确');
 check(![...s.jobs,...list].some(j=>j!==old&&j.tenant===tenant&&j.name.toLowerCase()===name.toLowerCase()),'租户内服务名称已存在');
 const workspace=String(b.workspace||'').trim();
 const baseURL=cloudBase(cfg.catalog||cloudCatalog,b.provider,b.base,workspace);
 const item={id:old?.id||id(),tenant,kind:'model',task:'chat',external:true,name,model,
   base:b.base,baseURL,provider:b.provider,workspace:b.base.includes('{workspace}')?workspace:'',
   input:num(b.input),output:num(b.output),status:old?.status||'running',updated:Date.now(),created:old?.created||Date.now()};
 const changed=old&&(baseURL!==old.baseURL||old.provider!==item.provider);
 if(changed)check(!s.routes?.some(r=>r.enabled&&r.targets.some(t=>t.id===old.id)),'更换服务地址前请先停用关联路由，确认数据外发范围');
 if(!cfg.demo){
   if(b.apiKey){
     const key=str(b.apiKey,2048);
     check(/^[\x21-\x7e]{8,2048}$/.test(key),'API Key格式错误，请仅填写密钥，不要带Bearer前缀');
     item.credential=seal(item,key);
     item.hint='••••'+key.slice(-4);
   }else{
     check(old?.credential&&!changed,'新增或更换服务地址时请填写新的API Key');
     item.credential=old.credential;
     item.hint=old.hint;
   }
 }else item.hint='演示凭据';
 if(old&&!changed&&!b.apiKey&&old.model===model)item.probe=old.probe;
 if(old)list[list.indexOf(old)]=item;else list.unshift(item);
 return {title:old?'修改外部模型':'接入外部模型',job:item};
}
export function demoExternals(s){
 if(s.externals)return;
 s.externals=[];
 if(!s.tenants.some(t=>t.id==='ai'))return;
 for(const [provider,name,model,i] of [['bailian','qwen-cloud','qwen-plus',3],['ark','doubao-cloud','ep-demo-doubao',0],['deepseek','deepseek-cloud','deepseek-flash',0]]){
   const base=cloudCatalog[provider].bases[i][1];
   s.externals.push({id:id(),external:true,kind:'model',task:'chat',tenant:'ai',name,model,provider,base,baseURL:base,workspace:'',status:'running',hint:'演示凭据',input:100,output:400,created:Date.now(),updated:Date.now()});
 }
}
