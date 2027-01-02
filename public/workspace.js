'use strict';
// Shared navigation and resource-list controls. Page-specific permissions stay with the callers.
const workspace=(()=>{
 let state='',limit=10,sequence=0,activeMenu=null;
 const groupKey=k=>'unigpu.nav.folded.'+k;
 function section(name,ids){
  const list=ids.filter(allowed);
  if(!list.length)return '';
  const key=ids[0],closed=name&&!ids.includes(page)&&localStorage.getItem(groupKey(key))==='1';
  const toggle=name?`<h4><button data-fold="${key}" aria-expanded="${!closed}" aria-controls="group-${key}">${name}${icon('down',13)}</button></h4>`:'';
  return `<div class="navgroup">${toggle}<div id="group-${key}" class="navItems">${list.map(k=>`<a href="#${k}" title="${pages[k]}">${icon(glyph[k]||k,18)}<span>${pages[k]}</span></a>`).join('')}</div></div>`;
 }
 function reveal(current){
  current?.closest?.('.navgroup')?.querySelector('[data-fold]')?.setAttribute('aria-expanded','true');
 }
 function closeMenu(){
  if(!activeMenu)return;
  const {menu,trigger}=activeMenu;
  activeMenu=null;trigger.setAttribute('aria-expanded','false');
  if(menu.matches(':popover-open'))menu.hidePopover();
 }
 function more(title,items,caption=''){
  if(!items)return '';
  const id='actions-'+(++sequence);
  return `<button type="button" class="btn overflowToggle ${caption?'':'iconbtn'}" data-menu="${id}" aria-controls="${id}" aria-expanded="false" aria-label="${esc(title)}" title="${esc(title)}">${caption?caption+icon('down',14):icon('moreDots',18)}</button><div id="${id}" class="actionSheet" role="group" aria-label="${esc(title)}" popover>${items}</div>`;
 }
 function openMenu(trigger){
  const menu=$('#'+trigger.dataset.menu);
  if(!menu.showPopover)return pop(trigger.title,'<div class="actionSheet fallback">'+menu.innerHTML+'</div>');
  if(activeMenu?.menu===menu)return closeMenu();
  closeMenu();
  const rect=trigger.getBoundingClientRect();
  activeMenu={menu,trigger,rect};trigger.setAttribute('aria-expanded','true');
  menu.ontoggle=()=>{
   if(!menu.matches(':popover-open')&&activeMenu?.menu===menu)closeMenu();
  };
  menu.showPopover();
  menu.style.left=Math.max(8,Math.min(innerWidth-8,rect.right)-menu.offsetWidth)+'px';
  menu.style.top=(rect.bottom+menu.offsetHeight+8<innerHeight?rect.bottom+5:Math.max(6,rect.top-menu.offsetHeight-5))+'px';
  menu.querySelector('button')?.focus({preventScroll:true});
 }
 function search(){
  pop('快速查找','<div class="filterfield">'+icon('search',18)+'<input id="find" type="search" autocomplete="off" aria-label="搜索页面和资源" placeholder="搜索页面、节点、服务、应用或知识库"></div><div id="matches"></div><small class="hint">↑ ↓ 选择　Enter 打开　Esc 关闭</small>');
  const input=$('#find'),area=$('#matches');
  let index=0;
  function highlight(){
   const rows=area.querySelectorAll('button');
   rows.forEach((el,i)=>el.classList.toggle('pointed',i===index));
   rows[index]?.scrollIntoView({block:'nearest'});
  }
  function draw(){
   const q=input.value.trim().toLowerCase();
   const aliases={model:'部署模型 maas',repository:'modelscope 上传 下载',agents:'开发智能体 agent',nodes:'纳管 gpu',workflow:'流程画布 workflow',lab:'jupyterlab',gateway:'模型路由 限流 配额',keys:'api key',org:'租户 部门 成员',settings:'单点登录 sso',bill:'计费 计量',play:'模型对比 对话'};
   const pagesFound=groups.flatMap(([group,ids])=>ids.filter(k=>allowed(k)&&[group,pages[k],aliases[k]].join(' ').toLowerCase().includes(q)).map(k=>
    btn(icon(glyph[k]||k,17)+pages[k]+'<small>'+esc(group||'控制台')+'</small>','go','','result',k)));
   const resources=[[S.nodes,'节点','nodeInfo'],[S.clusters,'集群','clusterInfo'],[S.jobs,'负载','jobInfo'],[S.books,'知识库','bookInfo']];
   const matches=[];
   for(const [rows,label,action] of resources){
    if(matches.length>=30)break;
    for(const x of rows||[]){
     if(scope&&x.tenant!==scope)continue;
     const target={nodeInfo:'nodes',clusterInfo:'clusters',bookInfo:'books'}[action]||x.kind;
     if(!allowed(target)||![x.name,x.model,x.host].join(' ').toLowerCase().includes(q))continue;
     matches.push(btn(tag(label)+esc(x.name)+'<small>'+tenantName(x.tenant)+'</small>',action,'','result',x.id));
     if(matches.length>=30)break;
    }
   }
   area.scrollTop=0;
   const block=(title,rows)=>rows.length?'<h3>'+title+'</h3>'+rows.join(''):'';
   area.innerHTML=block('页面',pagesFound.slice(0,q?30:6))+block('当前范围内的资源',matches)||blank('没有匹配项，请尝试其他关键词');
   index=0;highlight();
  }
  input.oninput=draw;
  input.onkeydown=e=>{
   if(e.isComposing)return;
   const rows=area.querySelectorAll('button');
   if(!rows.length)return;
   if(e.key==='Enter'){e.preventDefault();rows[index].click()}
   if(['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();index=(index+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length;highlight();
   }
  };
  draw();input.focus();
 }
 const nodeState=n=>!n.seen&&!n.sim?'wait':!n.online?'offline':n.drain?'paused':'online';
 const jobState=j=>j.resourceState||(j.status==='running'&&!onlineNode(j.node)?'offline':j.status);
 // Remote responses are tied to the current account snapshot, query and page.
 const paged=k=>['nodes','model','lab','app','bill'].includes(k);
 let entry=null,serial=0;
 const current=()=>entry?.source===S&&entry.section===page?entry.data:null;
 function params(){
  return page==='bill'?'ledger?'+new URLSearchParams({...billFilter,tenant:scope,page:pageIndex,limit:15}):
   'resources?'+new URLSearchParams({kind:page,tenant:scope,q:keyword,state,facet,page:pageIndex,limit});
 }
 function loading(){
  if(!S.paging||!paged(page))return false;
  const path=params();
  if(current()&&entry.path===path)return false;
  const source=S,section=page,request=++serial,content=$('#content');
  if(!content.children.length||app.dataset.loaded!==section)content.innerHTML='<div class="panel empty" role="status">正在加载…</div>';
  content.setAttribute('aria-busy','true');
  const valid=()=>serial===request&&source===S&&section===page&&params()===path;
  api(path).then(data=>{
   if(!valid())return;
   const focused=document.activeElement,id=focused?.id,cursor=id==='filter'?focused.selectionStart:null;
   pageIndex=data.page;
   entry={data,source,section,path:params()};
   content.removeAttribute('aria-busy');
   renderContent();
   if(['filter','resourceState','resourceLimit','facet'].includes(id)){
    const input=$('#'+id);input?.focus({preventScroll:true});if(cursor!=null)input?.setSelectionRange(cursor,cursor);
   }
  }).catch(error=>{
   if(!valid())return;
   content.removeAttribute('aria-busy');
   content.innerHTML='<div class="panel empty" role="alert">'+esc(error.message)+' '+btn('重试','refresh')+(section==='bill'?btn('清空筛选','resetBill'):btn('清空筛选','clearResource'))+'</div>';
  });
  return true;
 }
 function list(rows,getState,filters,makeTable,emptyAction=''){
  const choices=getState===nodeState?{online:'在线',paused:'暂停调度',offline:'离线',wait:'待接入'}:
   {running:'运行中',pending:'部署中',failed:'部署失败',stopped:'已停止',stopping:'停止中',offline:'离线'};
  const data=current();
  const filtered=data?data.rows:state?rows.filter(x=>getState(x)===state):rows;
  const count=data?.count??filtered.length,max=Math.max(1,Math.ceil(count/limit));
  pageIndex=Math.min(max,Math.max(pageIndex,1));
  const slice=data?.rows??filtered.slice((pageIndex-1)*limit,pageIndex*limit);
  const reset=!!(state||keyword||facet);
  const head=`<div class="filters resourceBar">${filters}<select id="resourceState" aria-label="按状态筛选">${options([['','全部状态'],...Object.entries(choices)],state)}</select>
   ${reset?link('清空筛选','clearResource'):''}<small role="status">共 ${count} 条</small></div>`;
  const footer=count>10?`<div class="pager listPager"><span>第 ${(pageIndex-1)*limit+1}–${Math.min(pageIndex*limit,count)} 条，共 ${count} 条</span>
   <select id="resourceLimit" aria-label="每页条数">${options([10,20,50].map(x=>[x,x+' 条 / 页']),limit)}</select>
   ${btn('上一页','resourcePrev','','','',pageIndex===1?'disabled':'')}${pageIndex} / ${max}${btn('下一页','resourceNext','','','',pageIndex===max?'disabled':'')}</div>`:'';
  const empty=reset?'<div class="listEmpty">未找到符合条件的资源'+link('清空筛选','clearResource')+'</div>':emptyAction;
  return panel('',head+(!count&&empty?empty:makeTable(slice))+footer,'','resourcePanel');
 }
 function meter(value,total,unit=''){
  if(!Number.isFinite(value)||!total)return '—';
  const percent=Math.min(100,Math.max(0,value*100/total));
  return `<div class="usageMeter"><span>${unit?fmt(value)+unit:gpuQty(value)+' / '+total}</span><i><b class="${percent>=95?'hot':''}" style="width:${percent}%"></b></i></div>`;
 }
 function pageStep(delta){
  pageIndex+=delta;renderContent();
  $('.resourcePanel')?.scrollIntoView({behavior:'instant',block:'start'});
 }
 function reset(){state='';pageIndex=1;entry=null;serial++}
 Object.assign(extraActions,{
  resourcePrev:()=>pageStep(-1),resourceNext:()=>pageStep(1),
  clearResource:()=>{keyword=facet='';reset();renderContent();$('#filter')?.focus()}
 });
 document.addEventListener('change',e=>{
  if(e.target.id==='resourceState'){state=e.target.value;pageIndex=1;renderContent();$('#resourceState')?.focus()}
  if(e.target.id==='resourceLimit'){limit=+e.target.value;pageIndex=1;renderContent();$('#resourceLimit')?.focus()}
 });
 document.addEventListener('click',e=>{
  const fold=e.target.closest('[data-fold]'),button=e.target.closest('[data-menu]');
  if(fold){
   const closed=fold.getAttribute('aria-expanded')==='true';
   fold.setAttribute('aria-expanded',String(!closed));
   localStorage.setItem(groupKey(fold.dataset.fold),closed?'1':'0');
  }
  if(button)openMenu(button);
  else if(activeMenu)closeMenu();
 });
 document.addEventListener('keydown',e=>{
  if(!activeMenu)return;
  const {menu,trigger}=activeMenu;
  if(e.key==='Escape'){e.preventDefault();closeMenu();trigger.focus();return}
  if(['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault();
   const items=[...menu.querySelectorAll('button')],i=items.indexOf(document.activeElement);
   items[(i+items.length+(e.key==='ArrowUp'?-1:1))%items.length].focus();
  }
 });
 window.addEventListener('resize',closeMenu);
 window.addEventListener('scroll',()=>{
  if(!activeMenu)return;
  const {trigger,rect}=activeMenu,now=trigger.getBoundingClientRect();
  if(now.top!==rect.top||now.left!==rect.left)closeMenu();
 },true);
 return {current,loading,paged,rebind(before,after){if(entry?.source===before&&before.me.id===after.me.id)entry.source=after},section,reveal,search,more,list,meter,nodeState,jobState,reset,closeMenu,busy:()=>!!activeMenu};
})();
paths.moreDots='M5 12h.01M12 12h.01M19 12h.01';
