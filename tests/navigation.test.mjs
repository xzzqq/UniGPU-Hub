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
 const context={crypto,structuredClone,URLSearchParams,console,innerWidth:1280,setInterval:noop,
  document:{addEventListener:noop,documentElement:el,querySelector:q=>({'#app':app,'#modal':modal,'#sideNav':nav,'#app>.work':work,'#form':form})[q]},
  window:el,localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{}};
 const run=script=>runInNewContext(script,context);
 run(source+"\n info={version:'test'}; S={me:{role:'admin',name:'管理员'},tenants:[{id:'t',name:'测试'}],nodes:[],jobs:[],demo:true};renderContent=()=>{};page='nodes';render()");
 return {run,modal,get nav(){return nav},get selected(){return selected},get autoScrolls(){return autoScrolls}};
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
