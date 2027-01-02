import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {demoHTML} from '../build-demo.mjs';

function session(role='admin'){
 const script=demoHTML.split('<script>')[1].split('</script>')[0].trim().replace(/init\(\);$/,'');
 const noop=()=>{},selectors=[];
 const root={addEventListener:noop,classList:{remove:noop,add:noop,contains:()=>false},contains:()=>false,querySelector:()=>null};
 const context={crypto,structuredClone,URLSearchParams,console,setInterval:noop,requestAnimationFrame:noop,
  document:{addEventListener:noop,documentElement:root,querySelectorAll:()=>[],querySelector:s=>{
   if(['#app','#modal','#taskGuide'].includes(s))return root;
   selectors.push(s);return null;
  }},window:root,localStorage:{getItem:()=>null,setItem:noop},sessionStorage:{},location:new URL('http://localhost/#home'),role};
 runInNewContext(script+"\n S={me:{role},demo:true,clusters:[]};taskGuide.draw();",context);
 const run=code=>runInNewContext(code,context);
 const click=guide=>{
  assert.ok(root.innerHTML.includes('data-guide="'+guide+'"'),guide+' not offered');
  root.onclick({target:{closest:()=>({dataset:{guide}})}});
  if(context.location.hash!=='#'+run('page'))run("page=location.hash.slice(1);taskGuide.draw()");
 };
 return {run,click,selectors,html:()=>root.innerHTML};
}

test('guide walks each workflow without sending mutations and supports previous, return, hide and resume',()=>{
 const g=session();
 for(const [task,expected] of Object.entries({workflow:[...Array(4).fill('workflow'),'agents'],agents:Array(5).fill('agents'),model:['nodes','clusters','repository','engines','model','model','play'],app:['clusters','app','app','app'],lab:['clusters','lab','lab','lab'],cluster:['clusters','topology','nodes'],gateway:['model','gateway','gateway','keys','gateway'],bill:['bill','bill']})){
  g.click('show');g.click('start-'+task);
  for(const [i,page] of expected.entries()){
   if(i)g.click('next');
   assert.equal(g.run('page'),page);
   assert.ok(g.html().includes((i+1)+' / '+expected.length));
  }
  g.click('prev');g.click('hide');assert.match(g.html(),/继续向导/);
  g.click('show');g.click('next');
  g.run("location.hash='#home';page='home';taskGuide.draw()");
  g.click('resume');assert.equal(g.run('page'),expected.at(-1));
  g.click('finish');assert.match(g.html(),/操作向导/);
 }
});
test('guide follows the submitted instance and removes guidance on sign-out',()=>{
 const g=session();
 g.click('show');g.click('start-lab');g.click('next');
 assert.match(g.run("taskGuide.hint('新建容器实例')"),/配置开发环境/);
 assert.equal(g.run("taskGuide.hint('创建账号')"),'');
 g.run("taskGuide.submitted('deploy',{kind:'lab'},{id:'new-lab'});taskGuide.draw()");
 assert.match(g.html(),/3 \/ 4/);
 g.click('next');
 assert.ok(g.selectors.includes('#content [data-do="open"][data-id="new-lab"]'));
 g.run('taskGuide.reset();taskGuide.draw()');
 assert.doesNotMatch(g.html(),/继续向导/);
});
test('guide lists only tasks available for the signed-in role',()=>{
 for(const [role,expected] of Object.entries({user:['cluster','lab','app','play','agents','workflow','bill'],operator:['model','app','cluster','lab','agents','workflow','gateway','bill'],audit:['audit'],security:['users','sso']})){
  const g=session(role);g.click('show');
  assert.deepEqual([...g.html().matchAll(/data-guide="start-([a-z]+)"/g)].map(m=>m[1]),expected);
 }
});
