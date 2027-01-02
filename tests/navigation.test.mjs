import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {demoHTML} from '../build-demo.mjs';

const source=demoHTML.split('<script>')[1].split('</script>')[0].trim().replace(/init\(\);$/,'');
function ui(){
 const noop=()=>{},el={addEventListener:noop,classList:{add:noop,contains:()=>false}};
 const modal={...el,showModal(){this.open=true}};
 const form={},app={...el},work={};
 let nav,selected,autoScrolls=0;
 Object.defineProperty(app,'innerHTML',{set(html){
  selected=null;
  const anchors=new Map(Array.from(html.matchAll(/<a href="#(\w+)" title=/g),([,key])=>[key,{
   classList:{add(){selected=key},remove(){selected=null}},setAttribute:noop,removeAttribute:noop,
   scrollIntoView(){autoScrolls++}
  }]));
  nav={dataset:{},scrollTop:0,querySelector:q=>anchors.get(q==='.selected'?selected:q.split('#')[1]?.split('"')[0])};
 }});
 const keyHandlers=[];
 const context={crypto,structuredClone,URLSearchParams,console,innerWidth:1280,setInterval:noop,
  document:{addEventListener:(type,handler)=>{if(type==="keydown")keyHandlers.push(handler)},documentElement:el,querySelector:q=>({'#app':app,'#modal':modal,'#sideNav':nav,'#app>.work':work,'#form':form})[q]},
  window:el,localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{}};
 const run=script=>runInNewContext(script,context);
 run(source+"\n info={version:'test'}; S={me:{role:'admin',name:'管理员'},tenants:[{id:'t',name:'测试'}],nodes:[],jobs:[],demo:true};renderContent=()=>{};page='nodes';render()");
 return {run,modal,keyHandlers,get nav(){return nav},get selected(){return selected},get autoScrolls(){return autoScrolls}};
}

test('switching pages and refreshing keep the sidebar mounted and only reveal the initial link',()=>{
 const uiState=ui(),nav=uiState.nav;
 nav.scrollTop=285;
 for(const page of ['gateway','external','external','model','nodes']){
  uiState.run("page='"+page+"';render()");
  assert.equal(uiState.nav,nav);
  assert.equal(uiState.selected,page);
  assert.equal(uiState.nav.scrollTop,285);
  assert.equal(uiState.autoScrolls,1);
 }
 uiState.run("S.me.role='audit';page='audit';render()");
 assert.notEqual(uiState.nav,nav);
 assert.equal(uiState.selected,'audit');
 assert.equal(uiState.nav.querySelector('a[href="#gateway"]'),undefined);
});

test('onboarding uses the shared drawer and keeps live node credentials out of demo fields',()=>{
 const {run,modal}=ui();
 run('nodeForm()');
 assert.equal(modal.open,true);
 assert.equal(modal.className,'drawer');
 assert.match(modal.innerHTML,/节点信息/);
 assert.match(modal.innerHTML,/硬件配置/);
 assert.match(modal.innerHTML,/确认纳管/);
 modal.open=false;
 run('S.demo=false;nodeForm()');
 assert.match(modal.innerHTML,/生成接入命令/);
 assert.doesNotMatch(modal.innerHTML,/硬件配置|name="host"/);
});

test('organization screens keep platform identities separate and show dependent objects before deletion',()=>{
 const {run,modal}=ui();
 run(`S.me.id='admin';S.tenants[0].quota=5;S.clusters=[];S.roles={admin:'系统管理员',user:'开发者',security:'安全管理员'};
 S.depts=[{id:'a',name:'同租户',tenant:'t'},{id:'b',name:'其他租户',tenant:'outside'}];
 S.users=[S.me,{id:'security',role:'security',name:'安全管理员'},{id:'u',account:'test',role:'user',name:'测试用户',tenant:'t',dept:'a'}];
 S.orgReferences={tenants:{t:{部门:1,用户:1}}};page='org';orgTab='users'`);
 const html=run('orgPage()');
 assert.match(html,/data-do="editUser" data-id="u"/);
 assert.match(html,/data-do="deleteUser" data-id="u"/);
 assert.doesNotMatch(html,/data-do="(editUser|deleteUser)" data-id="(admin|security)"/);
 run("editOrganization('users','u')");
 assert.match(modal.innerHTML,/同租户/);
 assert.doesNotMatch(modal.innerHTML,/其他租户|name="role"|name="pw"/);
 modal.open=false;
 run("deleteOrganization('tenants','t')");
 assert.match(modal.innerHTML,/暂时无法删除租户/);
 assert.doesNotMatch(modal.innerHTML,/确认删除/);
 modal.open=false;
 run("editOrganization('tenants','t')");
 assert.match(modal.innerHTML,/name="quota"/);
 modal.open=false;
 run("S.me={role:'security',id:'security'};editOrganization('users','u')");
 assert.match(modal.innerHTML,/name="role"/);
});

test('model list pages and filters keep the same tenant summary',async()=>{
 const {run}=ui();
 await run("(async()=>{const user=(await api('info')).accounts[0];await api('login',{account:user.account,pw:user.demoPassword});S=await api('state');page='model'})()");
 const initial=run("jobsPage()");
 const rows=html=>(html.match(/class="btn link strong" data-do="jobInfo"/g)||[]).length;
 assert.equal(rows(initial),10);
 const next=run('pageIndex=2;jobsPage()');
 assert.equal(rows(next),5);
 const filtered=run("keyword='qwen3-32b';jobsPage()");
 assert.equal(rows(filtered),1);
 assert.equal(run('pageIndex'),1);
 assert.equal(initial.split('resourcePanel')[0],filtered.split('resourcePanel')[0]);
 assert.match(filtered,/清空筛选/);
 assert.match(run("keyword='missing-model';jobsPage()"),/清空筛选/);
});

test('route shortcut requires an online chat model and management rights',()=>{
 const {run}=ui();
 run("S.nodes=[{id:'n',online:true}];var job={kind:'model',status:'running',task:'chat',node:'n',name:'sample'}");
 assert.match(run('jobActions(job)'),/localRoute/);
 assert.doesNotMatch(run("jobActions({...job,task:'image'})"),/localRoute/);
 assert.doesNotMatch(run("S.nodes[0].online=false;jobActions(job)"),/localRoute|tryJob/);
 assert.doesNotMatch(run("S.nodes[0].online=true;S.me={role:'user',id:'u'};jobActions(job)"),/localRoute|data-do="stop"/);
 assert.doesNotMatch(run("page='model';pageShortcuts()"),/部署资源/);
});

test('service suggestions use a safe model suffix and avoid duplicate names',()=>{
 const {run}=ui();
 assert.equal(run("suggestedServiceName('Qwen/Qwen3_8B',[{name:'QWEN3-8B'},{name:'qwen3-8b-2'}])"),'qwen3-8b-3');
 assert.equal(run("suggestedServiceName('org/',[])"),'');
 assert.equal(run("suggestedServiceName('org/'+'x'.repeat(100),[]).length"),48);
});

test('node filters distinguish unregistered, offline and drain states',()=>{
 const {run}=ui();
 assert.equal(run('workspace.nodeState({})'),'wait');
 assert.equal(run('workspace.nodeState({seen:1,online:false,drain:true})'),'offline');
 assert.equal(run('workspace.nodeState({sim:true,online:true,drain:true})'),'paused');
 assert.equal(run('workspace.nodeState({seen:1,online:true})'),'online');
});

test('Ctrl+K and Command+K open the same search, without replacing a drawer',()=>{
 const {run,modal,keyHandlers}=ui();
 run('var searches=0;workspace.search=()=>{searches++}');
 let prevented=0;
 function press(modifier){
  const e={key:'k',[modifier]:true,preventDefault(){prevented++},target:{closest(){return null}}};
  keyHandlers.forEach(handler=>handler(e));
 }
 press('ctrlKey');press('metaKey');press('shiftKey');
 modal.open=true;press('ctrlKey');
 assert.equal(prevented,2);
 assert.equal(run('searches'),2);
});
