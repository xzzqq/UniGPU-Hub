'use strict';
paths.external='M6 18a4.5 4.5 0 0 1-1-8.9 7 7 0 0 1 13.5-1A5 5 0 0 1 19 18M8 14l4-4 4 4m-4-4v11';
const allModels=()=>S.jobs.concat(S.externals||[]);
const cloudLabel=k=>S.catalog?.[k]?.label||({bailian:'阿里云百炼',ark:'火山引擎方舟',deepseek:'DeepSeek',compatible:'OpenAI兼容'})[k]||k;
const cloudIcon=(k)=>{
 const shapes={
   bailian:'M8 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3m8-14h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3M9 12h6',
   ark:'M3 18l6-12 3 6-3 6H3zm9-6 3-6 6 12h-6z',
   deepseek:'M2 11c4 0 6 6 11 4s4-8 9-8c-1 4 0 9-6 12S5 17 2 11Zm5-1 4-3 3 3',
   compatible:'M9 5H5v14h4m6-14h4v14h-4M13 8l-2 8'
 };
 return `<i class="cloudMark ${k}"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="${shapes[k]}"/></svg></i>`;
};
const boundRoutes=j=>S.routes.filter(r=>r.targets?.some(t=>t.id===j.id));
function externalPage(){
 const all=scoped(S.externals);
 const tiles=Object.entries(S.catalog).map(([k,x])=>{
   const group=all.filter(j=>j.provider===k);
   return `<button type="button" class="panel cloudTile" data-do="cloudNew" data-id="${k}" aria-label="接入${x.label}">${cloudIcon(k)}<span><strong>${x.label}</strong><small>${group.length?group.length+'个模型 · '+group.filter(active).length+'个启用':'点击配置接口'}</small></span>${icon('plus',17)}</button>`;
 }).join('');
 const list=all.filter(j=>(!facet||facet===cloudLabel(j.provider))&&match(j.name,j.model,j.baseURL,cloudLabel(j.provider),row(S.tenants,j.tenant).name));
 const rows=list.map(j=>{
   const routes=boundRoutes(j),p=j.probe;
   return [
    link(esc(j.name),'cloudDetail',j.id,'strong')+'<small class="sub">'+tenantName(j.tenant)+'</small>',
    '<div class="cloudVendor">'+cloudIcon(j.provider)+'<div>'+esc(cloudLabel(j.provider))+'<small class="sub">'+esc(j.model)+'</small></div></div>',
    '¥'+fmtCloud(j.input)+' / ¥'+fmtCloud(j.output),
    routes.length?link(routes.length+'条路由','cloudDetail',j.id):tag('未发布'),
    active(j)?tag('已启用','blue'):tag('已停用'),
    p?`<span class="status ${p.ok?'ok':'bad'}" title="${esc(p.detail)}"><i></i>${S.demo?'模拟通过':p.ok?'成功 · '+p.ms+'ms':'连接失败'}</span><small class="sub">${stamp(p.time).slice(5)}</small>`:'<span class="hint">未测试</span>',
    (active(j)?link('测试','cloudTest',j.id):link('启用','cloudToggle',j.id))+workspace.more(j.name+'的更多操作',link('详情','cloudDetail',j.id)+(active(j)?link('创建路由','cloudRoute',j.id):'')+link('编辑','cloudEdit',j.id))
   ];
 });
 return `<div class="cloudTiles">${tiles}</div>`+panel('已接入模型',tools('搜索服务名称、模型ID或服务商',Object.values(S.catalog).map(x=>x.label)).replace('全部类型','全部服务商')+
 table(['服务名称 / 租户','服务商 / 模型ID','输入 / 输出（元/百万词元）','网关关联','状态','最近测试','操作'],rows,all.length?'没有符合筛选条件的模型':'选择上方服务商，接入第一个外部对话模型'),
 tag('共'+all.length+'个'),'cloudList')+
 `<div class="footnote">${icon('guide',15)} ${S.demo?'演示环境不会访问公有云，请勿填写真实密钥。':'保存后可先测试连接，再创建路由。对外调用时请使用平台密钥，实际费用以服务商账单为准。'}${link('接入说明','cloudHelp')}</div>`;
}
const fmtCloud=n=>(n/100).toFixed(2);
function cloudForm(id,provider){
 if(!inTenant().length)return pop('接入外部模型',note('请先创建租户。')+btn('组织与用户','go','org','primary','org'));
 const j=row(S.externals,id);
 const f=pop(id?'编辑外部模型':'接入外部模型',
   pair(id?'<label>所属租户<input disabled value="'+tenantName(j.tenant)+'"></label>':tenantField(),
     pick('模型服务商','provider',Object.entries(S.catalog).map(([k,x])=>[k,x.label]),j.provider||provider||'bailian'))+
   '<div id="cloudAddress"></div>'+
   pair(input('平台服务名称','name',j.name||'','text','maxlength="64" placeholder="例如 qwen-cloud"'),
        input('上游模型ID / 接入点ID','model',j.model||'','text','maxlength="180"'))+
   (S.demo?note('演示环境使用模拟凭据，不会请求外部服务。'):'<label>供应商API Key<input type="password" name="apiKey" maxlength="2048" autocomplete="new-password" spellcheck="false" placeholder="'+(id?'当前 '+esc(j.hint)+'，留空保留原密钥':'仅填写密钥，无需Bearer前缀')+'"></label>')+
   '<div class="cloudPrice"><b>平台计费</b><small>按实际用量记录，填0表示该项不计费</small></div>'+
   priceFields(id?j:{input:0,output:0})+
   '<small>仅支持OpenAI兼容的文本对话接口。保存后可在试验场测试，创建网关路由后再向应用分发。</small>',
   async b=>{
     priceCents(b);
     const result=await api('action',{...b,id,action:'externalSave'});
     if(f.elements.apiKey)f.elements.apiKey.value='';
     modal.close();keyword='';facet='';await reload();
     cloudDetail(result.id);
   },id?'保存修改':'保存接入');
 modal.classList.add('cloudForm');
 const field=k=>f.elements.namedItem(k);
 const draw=()=>{
   const key=field('provider').value,x=S.catalog[key];
   field('model').placeholder=x.sample;
   $('#cloudAddress').innerHTML=pair(pick('接口地址','base',x.bases.map(([name,url])=>[url,name]),j.base),'<div id="spaceField"></div>')+'<div class="basePreview"><small>Base URL</small><code></code></div>';
   const show=()=>{
     const base=field('base').value;
     $('#spaceField').innerHTML=base.includes('{workspace}')?input('业务空间ID','workspace',j.workspace||'','text','placeholder="填写百炼Workspace ID"'):'<label>接入协议<input value="OpenAI Chat Completions" disabled></label>';
     const refresh=()=>{
       const ws=field('workspace')?.value.trim()||'{workspace}';
       const url=base.replace('{workspace}',ws);
       f.querySelector('.basePreview code').textContent=url;
       if(field('apiKey'))field('apiKey').required=!id||key!==j.provider||url!==j.baseURL;
     };
     if(field('workspace'))field('workspace').oninput=refresh;
     refresh();
   };
   field('base').onchange=()=>{if(field('apiKey'))field('apiKey').value='';show()};
   show();
 };
 field('provider').onchange=()=>{field('model').value='';if(field('apiKey'))field('apiKey').value='';draw()};draw();
}
function cloudDetail(id){
 const j=row(S.externals,id),routes=boundRoutes(j),logs=S.ledger.filter(l=>l.job===id),p=j.probe;
 pop(j.name,detail([
  ['服务商',esc(cloudLabel(j.provider))],['所属租户',tenantName(j.tenant)],['上游模型ID',esc(j.model)],
  ['Base URL','<span class="cloudURL">'+esc(j.baseURL)+'</span>'],['API Key',esc(j.hint)],
  ['输入 / 输出','¥'+fmtCloud(j.input)+' / ¥'+fmtCloud(j.output)+' 每百万词元'],
  ['最近测试',p?esc(p.detail)+' · '+stamp(p.time):'未测试'],
  ['累计用量',fmt(sum(logs,l=>l.requests))+'次 · ¥'+cash(sum(logs,l=>l.amount),6)],
  ['关联路由',routes.map(r=>link(esc(r.name)+(r.enabled?'':'（停用）'),'routeInfo',r.id)).join(' ')||'未发布']
 ])+'<div class="actions cloudBtns">'+(active(j)?btn('测试连接','cloudTest','start','',id)+btn('试验场','tryJob','play','',id)+btn('创建路由','cloudRoute','gateway','primary',id):'')+
 btn('编辑','cloudEdit','pencil','',id)+btn(active(j)?'停用':'启用','cloudToggle','','',id)+(!active(j)?btn('删除','cloudDelete','','red',id):'')+'</div>');
}
function cloudTest(id){
 const j=row(S.externals,id);
 pop('测试连接 · '+j.name,note(S.demo?'本次仅模拟连通性测试。':'将向'+esc(cloudLabel(j.provider))+'发送“请只回复 OK”，最多输出64个词元。可能产生服务商费用，成功请求进入平台账单。')+
 detail([['模型ID',esc(j.model)],['请求地址','<span class="cloudURL">'+esc(j.baseURL)+'/chat/completions</span>']]),async()=>{
  try{
    const {line,reply}=await api('external-test',{id});
    if(!modal.open||$('#form')!==form)return;
    pop(S.demo?'模拟测试通过':'连接成功',detail([['模型',esc(j.name)],['响应耗时',S.demo?'模拟数据':line.duration+'ms'],['输入 / 输出',line.input+' / '+line.output+' 词元'],['平台费用','¥'+cash(line.amount,8)],['回复',esc(reply||'无可见文本')]])+
    '<div class="actions">'+btn('试验场','tryJob','play','',id)+btn('创建路由','cloudRoute','gateway','primary',id)+'</div>');
  }finally{await reload()}
 },'确认测试');
 const form=$('#form');
}
Object.assign(extraActions,{
 cloudNew:k=>cloudForm('',k),cloudEdit:id=>cloudForm(id),cloudDetail,cloudTest,
 cloudRoute:id=>routeForm('',row(S.externals,id)),
 cloudGateway:()=>{gatewayTab='list';go('gateway')},
 cloudToggle:id=>pop(active(row(S.externals,id))?'停用外部模型':'启用外部模型',note('状态变更会影响关联路由的后续请求。已发送的请求仍可能完成并产生费用。'),()=>change('externalSwitch',{id}),'确认'),
 cloudDelete:id=>pop('删除外部模型',note('删除后无法恢复接入配置。已有历史用量与账单将保留。'),()=>change('externalDelete',{id}),'删除'),
 cloudHelp:()=>pop('外部模型接入说明',note('1. 在供应商控制台开通模型并获取API Key。百炼业务空间地址需填写Workspace ID，方舟可填模型ID或已开通的接入点ID。')+
 note('2. 设置平台服务名称和单价。管理员可测试连接，也可以进入试验场与本地模型对比。外部请求会把对话内容发给服务商。')+
 note('3. 创建网关路由，选择直连、轮询、加权或智能路由。给应用签发同租户的平台密钥，并使用虚拟模型名调用。')+
 note('更多兼容服务可由管理端通过UNIGPU_EXTERNAL_BASES配置受信HTTPS基础地址。'))
});
