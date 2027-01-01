import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const source=read('v2.js');
const ctx={paths:{},page:'topology',mapType:'fleet'};
const devices=runInNewContext(source.slice(source.indexOf('function devices('),source.indexOf('function treePage('))+'\ndevices',ctx);
const inventory=runInNewContext(read('topology.js')+'\nfleetInventory',ctx);
const node={id:'n1',name:'compute-1',cluster:'a',count:8,model:'H800',online:true,seen:1,kind:'Docker'};
const clusters=[{id:'a',name:'推理集群'}];
function fleet(nodes,jobs=[]){return inventory(clusters,nodes,jobs,devices)}
const states=s=>Array.from(s.cards,c=>c.state);

test('physical slots count ranks on each server, shared users once, and keep reserved cards even at zero usage',()=>{
 const nodes=[node,{...node,id:'n2',count:2}].map(n=>({...n,cards:Array.from({length:n.count},(_,index)=>({index,util:0,used:0,model:'H800'}))}));
 const jobs=[
  {status:'pending',ranks:[{node:'n1',slots:[0]},{node:'n2',slots:[1]}]},
  {node:'n1',slots:[2],mode:'vgpu',status:'running'},
  {node:'n1',slots:[2],partition:{},status:'stopping'},
  {node:'n1',slots:[7],status:'stopped'}
 ];
 const [a,b]=fleet(nodes,jobs)[0].servers;
 assert.deepEqual(states(a),['occupied','free','shared','free','free','free','free','free']);
 assert.equal(a.cards[2].peers.length,2);
 assert.deepEqual(states(b),['free','occupied']);
});
test('only zero observed use and zero memory indicate an idle unreserved card',()=>{
 const readings=[{util:0,used:0},{util:0,used:8},{util:2,used:null},{util:0},{mem:0},{}];
 const cards=readings.map((d,index)=>({...d,index,model:index<4?'A100':'H800'}));
 const s=fleet([{...node,cards,count:cards.length}])[0].servers[0];
 assert.deepEqual(states(s),['free','activity','activity','unknown','unknown','unknown']);
 assert.deepEqual(Array.from(s.models,m=>m.count),[4,2]);
});
test('inventory expands Kubernetes hosts, keeps local numbering, and preserves unknown data',()=>{
 const members=[{host:'a',count:2,ready:true},{host:'b',count:1,ready:false},{host:'c',count:0,ready:true}];
 const k={...node,kind:'Kubernetes',members,count:3};
 const [a,b,c]=fleet([k])[0].servers;
 assert.deepEqual(states(a),['unknown','unknown']);
 assert.deepEqual(states(b),['offline']);
 assert.equal(c.count,0);
 const cards=['a','a','b'].map((member,index)=>({member,index,local:index===2?0:index,model:'NVIDIA A100',util:0,used:0}));
 const measured=fleet([{...k,cards}])[0].servers;
 assert.equal(measured[1].cards[0].index,2);
 assert.equal(measured[1].cards[0].local,0);
 assert.equal(measured[1].cards[0].util,null);
 assert.equal(measured[0].cards[0].state,'free');
 assert.equal(cards[2].util,0);
});
test('no 24-card truncation, uncovered nodes are distinct from real clusters, empty and CPU hosts survive',()=>{
 const empty=fleet([{...node,cluster:'',count:0}]);
 assert.equal(empty[0].servers.length,0);
 assert.equal(empty[1].c.id,'none');
 assert.equal(empty[1].servers[0].cards.length,0);
 const [s]=fleet([{...node,sim:true,count:32,util:77,mem:50}],[{node:'n1',slots:[31],status:'running'}])[0].servers;
 assert.equal(s.cards.length,32);assert.equal(s.cards[31].state,'occupied');
 assert.equal(s.cards[0].util,0);
 assert.equal(fleet([{...node,online:false,seen:0}])[0].servers[0].state,'wait');
});
