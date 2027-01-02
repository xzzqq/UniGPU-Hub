'use strict';
const dimmed=()=>document.documentElement.classList.contains('night');
try{if(localStorage.getItem('unigpu.theme')==='night')document.documentElement.classList.add('night')}catch{}
Object.assign(paths,{
 moon:'M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 gateway:'M12 8a4 4 0 1 1 0 8 4 4 0 1 1 0-8ZM2 6l3-2 3 2v3l-3 2-3-2zM16 6l3-2 3 2v3l-3 2-3-2zM9 18l3-2 3 2v3l-3 2-3-2zM7 10l2 1m8-1-2 1',
 route:'M4 14v-3a4 4 0 0 1 4-4h9m-3-3 3 3-3 3M20 10v3a4 4 0 0 1-4 4H7m3-3-3 3 3 3',
 smart:'M10 4c1.3 6 2.5 7.1 8 8-5.5 1-7 2-8 8-1.2-6-2.3-7-8-8 5.7-1 6.8-2 8-8ZM19 2v6m-3-3h6m-3 11v6m-3-3h6',
 weight:'M5 5v14m7-12v12m7-7v7',direct:'M3 12h18m-6-6 6 6-6 6',round:'M4 9a8 8 0 0 1 13-4l3 3m0-5v5h-5M20 15a8 8 0 0 1-13 4l-3-3m0 5v-5h5',
 guide:'M8 7h6m-6 4h8m-8 4h4M5 3h14v18H5z',
 forward:'M6 18 18 6M7 6h11v11',pause:'M8 5v14m8-14v14',start:'M5 4v16l15-8z',
 gauge:'M3 17a10 10 0 1 1 18 0M12 14l5-6M5 18h14',
 shield:'M12 2l8 4v5q0 7-8 11-8-4-8-11V6ZM9 12l2 2 4-5',
 pencil:'M4 20l1-5L17 3l4 4L9 19ZM14 6l4 4'
});
const policyText={direct:'直连',round:'轮询',weight:'加权轮询',smart:'智能路由'};
const policyHelp={direct:'固定转发至所选模型。',round:'依次选取在线模型，自动跳过离线服务。',weight:'按权重平滑分配请求，权重越大，获得的请求越多。',smart:'优先选择并发较低、历史响应更快、GPU负载较轻的模型。上游失败后优先避开30秒。'};
let gatewayTab='list';
function silicon(){
 const pads=Array.from({length:10},(_,i)=>[i*6+5,66-i*6].map((v,n)=>`<path d="M${v} ${n?69:1}v${n?5:-5} M${n?69:1} ${v}h${n?5:-5}"/>`).join('')).join('');
 const lines=Array.from({length:7},(_,i)=>`<path d="M${i*10+4} 70v${i%2?16:22}l8 8v18 M0 ${i*10+4}h-${i%3?12:23}l-9 9h-31"/><circle cx="${i*10+4}" cy="${i%2?86:92}" r="1.5"/>`).join('');
 return `<svg class="silicon" viewBox="0 0 174 152" aria-hidden="true">
 <defs>
 <linearGradient id="die" x2=".94" y2="1"><stop stop-color="#f2ffff"/><stop offset=".45" stop-color="#6dfae1"/><stop offset="1" stop-color="#00a993"/></linearGradient>
 <linearGradient id="base" x2=".86" y2=".9"><stop stop-color="#55d4c0"/><stop offset=".5" stop-color="#146669"/><stop offset="1" stop-color="#0e414d"/></linearGradient>
 <pattern id="logic" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="8.5" height="8.5" fill="url(#die)"/></pattern>
 </defs>
 <g transform="matrix(1 .55 -1 .55 95 31)">
 <g stroke="#56edda" stroke-width=".8" fill="#5fffe5" fill-opacity=".36" stroke-opacity=".32">${lines.replaceAll('<path ','<path fill="none" ')}<g transform="rotate(180 35 35)">${lines.replaceAll('<path ','<path fill="none" ')}</g></g>
 ${[0,-5,-10,-15].map((o,i)=>`<g transform="translate(${o},${o})"><rect x="1" y="1" width="68" height="68" rx="5" fill="#032d39" stroke="#84e8da" stroke-width=".8"/><rect width="70" height="70" rx="5" fill="url(#base)" stroke="${i===3?'#c3fff2':'#2ec8b5'}" stroke-width="1.3"/></g>`).join('')}
 <g transform="translate(-15,-15)"><g stroke="#8af8e3" stroke-width="2">${pads}</g>
 <rect x="5" y="5" width="60" height="60" rx="3" fill="#093946" stroke="#80edd9"/>
 <rect x="11" y="11" width="48" height="48" rx="2" fill="#137776" stroke="#25fbd3"/>
 <rect x="9" y="9" width="45" height="45" rx="1" fill="url(#logic)" stroke="#b0ffea"/>
 <path stroke="#edffff" stroke-width=".65" d="M9 31h45M31 9v45"/>
 </g></g></svg>`;
}
function localStatus(n){
 const mem=n.online&&n.totalMiB?Math.round(100*(1-n.freeMiB/n.totalMiB)):null;
 const meter=(label,value,hint)=>`<div class="hostMeter"><small>${label}</small><b>${statNum(value,'%')}</b><div><i style="width:${value||0}%"></i></div><span>${hint}</span></div>`;
 const state=!n.online?'等待采集':n.runtime?'允许调度':n.execution?'Docker不可用':'只读采集';
 const sample=`<div class="hostDetail">
  <div class="hostHeader"><div class="hostIcon">${icon('node',25)}</div><div><strong>${esc(n.host)}</strong><small>${esc(n.platform||'等待系统信息')}</small></div>${tag(state,n.runtime?'green':'blue')}</div>
  <div class="hostMeters">${meter('CPU利用率',n.online?n.cpuUsage:null,(n.cpu||0)+'个逻辑核')}${meter('内存使用率',mem,n.totalMiB?fmt((n.totalMiB-n.freeMiB)/1024)+' / '+fmt(n.totalMiB/1024)+' GiB':'等待采集')}</div>
  <div class="hostFooter">${esc(n.processor||'')}<span>${n.seen?'采样于 '+stamp(n.seen).slice(11):'等待心跳'}</span></div>
 </div>`;
 const actions=[
  [n.cluster?'查看所属集群':'创建集群',n.cluster?esc(row(S.clusters,n.cluster).name):'选择本机工作站，按用途划分资源','cluster','clusters'],
  ['纳管其他节点','可接入独立GPU服务器或Kubernetes','node','nodes'],
  ['管理租户与部门','为团队分配资源配额','org','org']
 ];
 const steps=actions.map(([k,desc,g,to])=>`<button data-do="go" data-id="${to}">${icon(g,19)}<div><b>${k}</b><small>${desc}</small></div>${icon('right',15)}</button>`).join('');
 return panel('本机工作站',sample,link('节点详情','nodeInfo',n.id))+panel('管理入口',`<div class="hostActions">${steps}</div>`);
}
function hubOverview(){
 const nodes=scoped(S.nodes),jobs=scoped(S.jobs),live=jobs.filter(active),models=live.filter(j=>j.kind==='model');
 const cards=sum(nodes,n=>n.count),on=nodes.filter(n=>n.online).length,held=gpuQty(sum(jobs.filter(j=>j.status!=='stopped'),j=>j.gpu));
 const bills=scoped(S.ledger),today=bills.filter(x=>stamp(x.time).startsWith(nowDay()));
 const amount=sum(today,x=>x.amount),requests=sum(today,x=>x.requests);
 const stat=(ico,title,value,desc,action,art='')=>`<button class="stat panel" data-do="go" data-id="${action}"><div class="statName">${icon(ico,17)}${title}</div><div class="statValue">${value}</div><div class="statFoot">${desc}</div>${art}</button>`;
 const hrs=Array(24).fill(0),now=Math.floor(Date.now()/3600000);
 for(const x of bills){const i=23-now+Math.floor(x.time/3600000);if(i>=0&&i<24)hrs[i]+=x.amount}
 const peak=Math.max(...hrs);
 const bars=hrs.some(Boolean)?`<div class="tinyBars" title="近24小时费用，每两小时取较高值">${Array.from({length:12},(_,i)=>Math.max(hrs[2*i],hrs[2*i+1])).map(v=>`<i style="height:${Math.max(3,100*v/peak)}%"></i>`).join('')}</div>`:'';
 const up=nodes.length?Math.round(on/nodes.length*100):0;
 const ring=`<div class="tinyRing" style="--percent:${up}%"><span>${nodes.length?up+'%':'—'}</span></div>`;
 const stack=`<div class="stack" aria-hidden="true">${[1,2,3].map(i=>`<i style="--idx:${i}"></i>`).join('')}</div>`;
 const stats=stat('chip','GPU总量',fmt(cards)+'<small>张</small>',`已分配 <b>${held}</b> <em></em> 分配率 ${cards?fmt(100*held/cards)+'%':'—'}`,'topology',silicon())+
 stat('node','在线节点',on+'<small>/ '+nodes.length+'</small>',`<i class="dot"></i>在线 ${on}<em></em><i class="dot gray"></i>离线 ${nodes.length-on}`,'nodes',ring)+
 stat('lab','运行中负载',live.length+'<small>个</small>',`模型 ${models.length}<em></em>实例 ${live.filter(j=>j.kind==='lab').length}<em></em>应用 ${live.filter(j=>j.kind==='app').length}`,'jobs',stack)+
 stat('wallet','今日MaaS费用','<b>¥</b>'+cash(amount),'今日调用 <b>'+fmt(requests)+'</b> 次','bill',bars);
 const monitor=trend(),last=points.at(-1);
 const chart=monitor.replace('GPU利用率</span>','GPU利用率 <b>'+statNum(last.util,'%')+'</b></span>').replace('显存使用率</span>','显存使用率 <b>'+statNum(last.mem,'%')+'</b></span>');
 const charts=panel('算力使用趋势',chart,`<div class="seg">${[[1,'1小时'],[24,'24小时'],[168,'7天']].map(([v,k])=>btn(k,'range','',range===v?'chosen':'',v)).join('')}</div>`,'trendPanel')+
 panel('GPU型号分布',donut(nodes,cards),btn('','go','forward','iconbtn','nodes','aria-label="查看节点"'),'donutPanel');
 const all=(label,dest)=>btn(label+icon('right',14),'go','','link',dest);
 const clusters=panel('集群概况',clusterTable(scoped(S.clusters).slice(0,5),true),all('查看全部','clusters'),'overviewTable');
 const routes=scoped(S.routes);
 const panel2=panel('AI网关',`<div class="miniRoutes"><div class="miniTitle"><div>${icon('gateway',21)}<b>${routes.filter(r=>r.enabled).length}</b> 条启用路由</div>${manage()?'<span>今日拦截 <b>'+fmt(sum(routes,r=>r.stats.blocks))+'</b></span>':''}</div>${routes.length?routes.slice(0,4).map(r=>`<button data-do="go" data-id="gateway"><span class="routeEm ${r.policy}">${icon(r.policy,17)}</span><div><strong>${esc(r.name)}</strong><small>${policyText[r.policy]}${r.targets?' · '+r.targets.length+'个模型':''}</small></div>${routeStatus(r)}</button>`).join(''):blank('尚未配置路由')}</div>`,all('进入网关','gateway'),'miniGate');
 const machine=manage()&&nodes.find(n=>n.local);
 return `<div class="hubStats">${stats}</div>${machine?'<div class="hubCharts hostPanels">'+localStatus(machine)+'</div>':''}${!machine||cards?'<div class="hubCharts">'+charts+'</div>':''}<div class="hubBottom">${clusters}${panel2}</div>`;
}
function routeStatus(r){
 const ok=!r.targets||r.targets.some(t=>active(row(allModels(),t.id)));
 return !r.enabled?status('stopped'):ok?status('online'):status('offline');
}
const policyBadge=r=>`<span class="policy ${r.policy}">${icon(r.policy,15)}${policyText[r.policy]}</span>`;
function quotaMeter(used,limit,title){
 const pct=limit?Math.min(100,Math.round(1000*used/limit)/10):0;
 return `<div class="quotaMeter"><span>${esc(title)} <b>${fmt(used)}</b> / ${limit?fmt(limit):'不限'}</span><div><i style="width:${pct}%;background:${pct>=85?'#e29931':'#0ab098'}"></i></div></div>`;
}
function gatewayPage(){
 const routes=scoped(S.routes);
 if(!manage())return panel('可用虚拟模型',table(['名称','路由策略','状态','调用方式'],routes.map(r=>[esc(r.name),policyBadge(r),tag('已启用','blue'),link('查看示例','routeGuide',r.id)]),'暂无授权路由'));
 const sums=k=>sum(routes,r=>r.stats[k]);
 const ok=sums('ok'),errors=sums('errors'),blocked=sums('blocks');
 const count=(title,value,sub,ico)=>`<div><span>${icon(ico,16)}${title}</span><b>${value}</b><small>${sub}</small></div>`;
 const stats=`<div class="panel gateStats">${count('启用路由',routes.filter(r=>r.enabled).length+'<small> / '+routes.length+'</small>','当前并发 '+sums('active'),'gateway')}
 ${count('今日成功请求',fmt(ok),'失败 '+fmt(errors)+' 次','pulse')}
 ${count('平均响应时间',ok?fmt(Math.round(sums('duration')/ok))+'<small> ms</small>':'—','今日成功请求','clock')}
 ${count('今日词元',compactValue(sums('usage')),'输入与输出合计','bars')}
 ${count('今日拦截',fmt(blocked),'限流或超额','shield')}</div>`;
 const tabs=`<div class="tabs">${[['list','模型路由'],['limits','限流与配额'],['traffic','流量分析'],['history','调用记录']].map(([k,v])=>btn(v,'gateTab','',gatewayTab===k?'chosen':'',k)).join('')}</div>`;
 if(gatewayTab==='traffic')return stats+panel('',tabs+trafficView(routes),'','gatePanel');
 const logs=gatewayTab==='history';
 const filters=`<div class="filters">${tools(logs?'搜索路由、模型或请求ID':'搜索路由、服务名称')}<select id="facet" aria-label="网关筛选">${options(logs?[['','全部结果'],['200','成功'],['429','拦截'],['err','失败']]:[['','全部策略'],...Object.entries(policyText)],facet)}</select><span class="hint">${logs?'每条路由保留最近80条记录':'对话接口 · /v1/chat/completions'}</span></div>`;
 const list=routes.filter(r=>(!facet||facet===r.policy)&&match(r.name,...r.targets.map(t=>row(allModels(),t.id).name)));
 const name=r=>link(esc(r.name),'routeInfo',r.id,'strong')+`<small class="sub">${tenantName(r.tenant)}</small>`;
 let body;
 if(logs){
  const all=routes.flatMap(r=>r.stats.logs.map(l=>({...l,alias:r.name}))).filter(l=>(!facet||(facet==='err'?l.code>=500:String(l.code)===facet))&&match(l.alias,l.model,l.id,l.caller)).sort((a,b)=>b.time-a.time);
  const total=Math.max(1,Math.ceil(all.length/15));pageIndex=Math.min(total,pageIndex);
  body=table(['时间 / 请求ID','路由 → 模型','调用方','词元','首词延迟','响应耗时','结果','说明'],all.slice((pageIndex-1)*15,pageIndex*15).map(l=>[stamp(l.time)+'<small class="sub">'+esc(l.id)+'</small>',esc(l.alias)+' → '+esc(l.model||'—'),esc(l.caller),l.tokens??'—',l.ttft==null?'—':l.ttft+'ms',l.duration==null?'—':l.duration+'ms',tag(l.code,l.code===200?'blue':'orange'),esc(l.message)]),'暂无请求记录，运行路由测试后可在此查看')+`<div class="pager">共${all.length}条 ${btn('上一页','prev','','','',pageIndex<=1?'disabled':'')} ${pageIndex} / ${total} ${btn('下一页','next','','','',pageIndex>=total?'disabled':'')}</div>`;
 }else if(gatewayTab==='limits'){
  body=table(['路由 / 租户','QPS / 并发上限','RPM / 单密钥RPM','TPM','本月请求配额','本月词元配额','操作'],list.map(r=>[name(r),(r.qps||'不限')+' / '+(r.concurrent||'不限'),(r.rpm||'不限')+' / '+(r.keyRpm||'不限'),r.tpm?fmt(r.tpm):'不限',quotaMeter(r.stats.calls,r.monthly,''),quotaMeter(r.stats.tokens,r.tokenQuota,''),link('调整','routeEdit',r.id)]));
 }else{
  body=table(['虚拟模型 / 租户','路由策略','上游模型','当前RPM / 上限','状态','操作'],list.map(r=>[name(r),policyBadge(r),
    `<div class="targets">${r.targets.slice(0,3).map(t=>{const j=row(allModels(),t.id);return `<span><i class="dot ${active(j)?'':'gray'}"></i>${esc(j.name)}${j.external?'<small> · '+esc(cloudLabel(j.provider))+'</small>':''}${r.policy==='weight'?'<small> ×'+t.weight+'</small>':''}</span>`}).join('')}${r.targets.length>3?link('+'+(r.targets.length-3),'routeInfo',r.id):''}</div>`,
    quotaMeter(r.stats.lastMinute,r.rpm,''),routeStatus(r),
    (r.enabled?link('测试','routeTest',r.id):link('启用','routeSwitch',r.id))+workspace.more(r.name+'的更多操作',link('编辑','routeEdit',r.id)+(r.enabled&&manage()?link('创建密钥','routeKey',r.id):'')+(r.enabled?link('停用','routeSwitch',r.id,'red'):link('删除','routeDelete',r.id,'red')))]),'暂无匹配路由');
 }
 return stats+panel('',tabs+filters+body,'','gatePanel gate-'+gatewayTab)+`<div class="footnote">${icon('guide',15)} 统计时间采用北京时间。网关仅统计虚拟模型调用，包含路由测试，不含试验场。${btn('查看接入方式','routeGuide','','link')}</div>`;
}
const routeById=k=>row(S.routes,k);
function routeForm(key,source){
 const r=source?{name:source.name,tenant:source.tenant,targets:[{id:source.id,weight:1}],policy:'direct'}:routeById(key);
 if(!S.tenants.length)return pop('新建路由',note('请先创建租户并部署对话模型。')+btn('组织与用户','go','org','primary','org'));
 const field=(label,k,val,max=1e9)=>integer(label,k,r[k]??val,0,max);
 const f=pop(key?'编辑路由 · '+r.name:'新建路由',
  pair(key||source?'<label>所属租户<input disabled value="'+tenantName(r.tenant)+'"></label>':tenantField(),input('虚拟模型名','name',r.name||'','text','placeholder="例如 ai-working" pattern="[a-zA-Z0-9][a-zA-Z0-9_.\\-]*" maxlength="64"'))+
  '<div id="gateWarning"></div><div class="strategy">'+Object.entries(policyText).map(([k,label])=>`<label><input type="radio" name="policy" value="${k}" ${(r.policy||'smart')===k?'checked':''}>${icon(k,16)}${label}</label>`).join('')+'</div>'+
  '<small id="policyHelp"></small><div><h3>上游对话模型</h3><div id="targets"></div></div>'+
  '<div class="limitTitle"><h3>限流与配额</h3><small>填0表示不限，按路由汇总</small></div>'+
  '<div class="triple">'+field('每秒请求数 QPS','qps',10)+field('每分钟请求数 RPM','rpm',120)+field('最大并发数','concurrent',20)+field('每分钟词元 TPM','tpm',200000)+field('单密钥每分钟请求数','keyRpm',60)+field('每月请求次数','monthly',1000000)+field('每月词元','tokenQuota',0,1e12)+'</div>'+
  '<small>词元准入按输入字节、消息开销及最大输出量预估，完成后按上游实际用量结算。月配额按北京时间重置。</small>',
  b=>{
    const targets=[...f.querySelectorAll('[name=target]:checked')].map(el=>({id:el.value,weight:el.closest('.targetRow').querySelector('[name=weight]').value}));
    return change('route',{id:key,tenant:r.tenant||b.tenant,policy:b.policy,name:b.name,targets,...Object.fromEntries(['qps','rpm','concurrent','tpm','keyRpm','monthly','tokenQuota'].map(k=>[k,b[k]]))});
  },key?'保存策略':'创建并启用');
 modal.classList.add('routeForm');
 const select=()=>{
  const policy=f.elements.policy.value;
  $('#policyHelp').textContent=policyHelp[policy];
  const keep=f.querySelector('[name=target]:checked');
  f.querySelectorAll('.targetRow').forEach(el=>{
   const box=el.querySelector('[name=target]'),weight=el.querySelector('[name=weight]');
   box.type=policy==='direct'?'radio':'checkbox';
   if(policy==='direct')box.checked=box===keep;
   weight.hidden=policy!=='weight';weight.disabled=weight.hidden||!box.checked;
  });
  if(policy==='direct'&&keep)keep.checked=true;
 };
 const renderTargets=()=>{
  const tenant=r.tenant||f.elements.tenant.value;
  const jobs=allModels().filter(j=>j.tenant===tenant&&j.kind==='model'&&(!j.task||j.task==='chat'));
  $('#gateWarning').innerHTML=S.managedTenants.includes(tenant)?'':note('该租户首次开通网关后，API密钥只能访问已启用的虚拟模型。原服务名需要配置同名路由。停用或删除路由后仍执行这一规则。');
  $('#targets').innerHTML=jobs.map(j=>{
    const target=r.targets?.find(t=>t.id===j.id);
    return `<div class="targetRow"><label><input name="target" type="checkbox" value="${j.id}" ${target?'checked':''}><b>${esc(j.name)}</b><small>${j.external?esc(cloudLabel(j.provider))+' · ':''}${esc(j.model)}</small></label>${j.external?tag(active(j)?'外部 · 启用':'外部 · 停用',active(j)?'blue':''):status(active(j)?'online':'offline')}<input name="weight" aria-label="${esc(j.name)}的权重" type="number" min="1" max="100" required value="${target?.weight||1}"></div>`;
  }).join('')||note('该租户暂无对话模型，请接入外部模型或部署本地模型。')+btn('接入外部模型','go','external','','external')+btn('前往模型服务','go','model','','model');
  if(jobs.some(j=>j.external))$('#gateWarning').innerHTML+=note('选择外部模型后，命中的请求内容会发送给相应服务商。请先确认租户允许数据外发。');
  f.querySelector('button[type=submit]').disabled=!jobs.length;
  select();
 };
 f.addEventListener('change',e=>e.target.name==='tenant'?renderTargets():select());
 renderTargets();
}
function routeInfo(key){
 const r=routeById(key),x=r.stats;
 pop(r.name,detail([['所属租户',tenantName(r.tenant)],['调度方式',policyBadge(r)],['选取条件',policyHelp[r.policy]],['近一分钟',fmt(x.lastMinute)+'次，'+fmt(x.lastTokens)+'词元（含预占）'],['月请求额度',quotaMeter(x.calls,r.monthly,'')],['月词元额度',quotaMeter(x.tokens,r.tokenQuota,'')]])+
  table(['上游模型','当前并发','平滑响应时间','健康状态'],r.targets.map(t=>{
   const h=x.health[t.id],j=row(allModels(),t.id);
   return [esc(j.name),h?.active||0,h?.latency?h.latency+'ms':'—',!active(j)?status('offline'):h?.until>Date.now()?tag('近期失败','orange'):status('online')];
  }))+`<div class="actions">${btn('调用示例','routeGuide','guide','',key)}${btn('编辑策略','routeEdit','pencil','',key)}${r.enabled&&manage()?btn('创建密钥','routeKey','key','',key):''}${r.enabled?btn('测试路由','routeTest','start','primary',key):''}</div>`);
}
function testRoute(key){
 const r=routeById(key);
 const f=pop('测试路由 · '+r.name,
  '<div class="flowPreview">'+policyBadge(r)+icon('right',15)+'<div>'+r.targets.map(t=>tag(row(allModels(),t.id).name,'blue')).join(' ')+'</div></div>'+
  '<label>测试内容<textarea name="q" maxlength="5000" required>用一句话介绍GPU的作用。</textarea></label>'+integer('最大输出词元','max_tokens',256,1,8192)+
  '<div id="resultTrail"></div><small>'+(S.demo?'模拟请求会记录演示账单。':'调用真实模型，按命中的上游单价计费。')+'连续点击可查看每次路由选择。</small>',
  async b=>{
   try{
    const a=await api('gateway-test',{route:key,...b});
    if(!f.isConnected)return;
    const l=a.line;
    $('#resultTrail').insertAdjacentHTML('afterbegin',`<div class="probe"><div>${icon('check',15)} 命中 <strong>${esc(l.model)}</strong> · ${l.input+l.output}词元 · ¥${cash(l.amount,8)}</div><p>${esc(a.content)}</p><small>${esc(l.requestId)}</small></div>`);
    $('#resultTrail').scrollTop=0;
   }finally{await reload()}
  },'发送请求');
}
function routeGuide(key){
 const r=key?routeById(key):scoped(S.routes).find(r=>r.enabled);
 const sample=`curl ${location.protocol==='file:'?'http://127.0.0.1:8787':location.origin}/v1/chat/completions \\\n  -H "Authorization: Bearer $UNIGPU_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({model:r?.name||'ai-working',messages:[{role:'user',content:'你好'}],max_tokens:256,stream:false})}'`;
 pop('接入AI网关',note('在API密钥中创建同一租户的密钥，设置UNIGPU_API_KEY。通过 /v1/models 查询可用的虚拟模型。支持流式和非流式文本对话。')+
  '<pre id="copytext">'+esc(sample)+'</pre><div class="actions">'+btn('复制示例','copy','copy')+btn('管理API密钥','go','key','primary','keys')+'</div>'+
  '<p class="explain">每次请求只选择一个上游。限流或配额不足返回HTTP 429。网关按命中模型的价格计量，失败请求不计费。'+(S.demo?'离线文件不监听端口。以上命令需配合服务端使用。':'')+'</p>');
}
Object.assign(extraActions,{
 theme:()=>{
  document.documentElement.classList.toggle('night');
  try{localStorage.setItem('unigpu.theme',dimmed()?'night':'day')}catch{}
  render();
 },
 gateTab:k=>{gatewayTab=k;keyword='';facet='';pageIndex=1;renderContent()},
 routeInfo,routeGuide,routeTest:testRoute,routeNew:()=>routeForm(''),routeEdit:routeForm,
 routeSwitch:id=>pop(routeById(id).enabled?'停用路由':'启用路由',note(routeById(id).enabled?'停用后，新请求将收到服务不可用提示，正在处理的请求将继续。':'启用后，同一租户的API密钥可调用该路由。'),()=>change('routeSwitch',{id})),
 routeDelete:id=>pop('删除路由',note('删除后该路由的配额计数和近期调用记录将被清除，已生成的账单保留。'),()=>change('routeDelete',{id}),'删除')
});
function trafficView(routes){
 const current=Math.floor(Date.now()/3600000);
 const series=Array.from({length:24},(_,i)=>({time:(current-23+i)*3600000,calls:0,tokens:0}));
 const hits=new Map(),first=[];
 for(const l of scoped(S.ledger)){
   if(!l.routeId||facet&&l.routeId!==facet)continue;
   const i=Math.floor(l.time/3600000)-current+23;
   if(!series[i])continue;
   series[i].calls+=l.requests;series[i].tokens+=l.input+l.output;
   hits.set(l.model,(hits.get(l.model)||0)+l.requests);
   if(Number.isFinite(l.ttft))first.push(l.ttft);
 }
 first.sort((a,b)=>a-b);
 const remote=S.latency?.find(x=>x.id===(facet||scope||'*'));
 const samples=remote?.count??first.length;
 const pct=v=>remote?fmt(remote.values[[.5,.95,.99].indexOf(v)])+'ms':first.length?fmt(first[Math.ceil(first.length*v)-1])+'ms':'—';
 const key=trafficMetric,max=4*Math.ceil(Math.max(1,...series.map(t=>t[key]))/4);
 const sorted=[...hits.entries()].sort((a,b)=>b[1]-a[1]);
 const total=sum(series,t=>t.calls);
 return `<div class="filters"><select id="facet" aria-label="流量分析路由">${options([['','全部路由'],...pairs(routes)],facet)}</select><div class="seg">${btn('请求数','flowMetric','',key==='calls'?'chosen':'','calls')}${btn('词元数','flowMetric','',key==='tokens'?'chosen':'','tokens')}</div><span class="hint">近24个小时段 · 仅统计成功请求</span></div>
 <div class="flowPerf"><div><h3>${key==='calls'?'请求':'词元'}趋势 <small>合计 ${fmt(sum(series,t=>t[key]))}</small></h3>
 <div class="meterChart">${[0,25,50,75,100].map(v=>`<div class="gridline" style="bottom:${v}%"><span>${compactValue(max*v/100)}</span></div>`).join('')}
 ${series.map((t,i)=>`<div class="barItem" tabindex="0"><i style="height:${t[key]*100/max}%"></i><small>${i%4?'':stamp(t.time).slice(11,16)}</small><b>${stamp(t.time).slice(5,16)}　${fmt(t[key])}</b></div>`).join('')}</div></div>
 <div><h3>上游模型请求占比</h3>${sorted.length?`<div class="leaders">${sorted.slice(0,5).map(([k,v],i)=>`<div><span><i style="background:${colors[i]}"></i>${esc(k)}<b>${fmt(v)}</b><small>${fmt(100*v/total)}%</small></span><div class="meter"><i style="width:${100*v/total}%;background:${colors[i]}"></i></div></div>`).join('')}</div>`:blank('所选路由暂无调用')}</div></div>
 <div class="latency">${icon('clock',17)} 流式首词延迟 <b>P50　${pct(.5)}</b><b>P95　${pct(.95)}</b><b>P99　${pct(.99)}</b><small>${samples?'共'+fmt(samples)+'条流式请求':'暂无流式样本。非流式对话只记录总耗时。'}</small></div>`;
}
let trafficMetric='calls';
extraActions.flowMetric=k=>{trafficMetric=k;renderContent()};
