'use strict';
// One entry per physical accelerator, even when multiple jobs share it.
function fleetInventory(clusters,nodes,jobs,readDevices){
 const reservations=new Map(),groups=new Map(clusters.map(c=>[c.id,{c,servers:[]}]));
 for(const j of jobs){
  if(j.status==='stopped')continue;
  for(const rank of j.ranks||[j]){
   if(!reservations.has(rank.node))reservations.set(rank.node,new Map());
   const slots=reservations.get(rank.node);
   for(const index of rank.slots||[]){
    if(!slots.has(index))slots.set(index,[]);
    slots.get(index).push(j);
   }
  }
 }
 function usage(card,server){
  if(!server.online)return server.state==='wait'?'unknown':'offline';
  if(card.peers.length)return card.peers.some(p=>p.mode==='vgpu'||p.partition||p.slice)?'shared':'occupied';
  // Sample telemetry is generated independently from the demo scheduler.
  if(server.source.sim)return 'free';
  if(card.util>0||card.used>0||card.mem>0)return 'activity';
  if(card.util===0&&(card.used===0||(card.used==null&&card.mem===0)))return 'free';
  return 'unknown';
 }
 for(const n of nodes){
  const group=groups.get(n.cluster);
  if(!group&&!groups.has('none'))groups.set('none',{c:{id:'none',name:'未分配节点'},servers:[]});
  const target=group||groups.get('none');
  const reserved=reservations.get(n.id);
  const raw=readDevices(n,0,n.count,(_,index)=>reserved?.get(index)||[]);
  const members=n.kind==='Kubernetes'&&n.members?.length?n.members:[null];
  const byHost=new Map();
  for(const card of raw)if(card.member){
   if(!byHost.has(card.member))byHost.set(card.member,[]);
   byHost.get(card.member).push(card);
  }
  let offset=0;
  for(const member of members){
   const count=member?.count??n.count;
   const online=n.online&&(!member||member.ready);
   const server={source:n,member,name:member?.host||n.name,online,count,
    state:!n.seen&&!n.sim?'wait':!online?'offline':n.drain?'paused':'online'};
   const entries=member?byHost.get(member.host)||[]:raw;
   const models=new Map();
   server.cards=Array.from({length:count},(_,i)=>{
    const d=entries[i]||{index:offset+i,local:i,peers:[],model:member?.model||n.model,missing:true};
    if(!online)Object.assign(d,{util:null,mem:null,used:null,temp:null,power:null});
    d.state=usage(d,server);
    const name=d.model||member?.model||n.model||'未知卡型';
    models.set(name,(models.get(name)||0)+1);
    return d;
   });
   server.models=Array.from(models,([name,count])=>({name,count}));
   target.servers.push(server);
   offset+=count;
  }
 }
 return Array.from(groups.values());
}

const fleet3D=(()=>{
 // Canvas colors are selected once per theme change, never in the frame loop.
 let tone,palette,heat;
 function setTheme(night){
  if(tone&&tone.night===night)return;
  const pick=(day,dark)=>night?dark:day;
  tone={night,
    plateActive:pick('#0a9782','#71f1e9'),
    plateEdge:pick('#93bfb9','#4d8caf'),
    plateShadow:pick('#375c6436','#010711ed'),
    plateBase:pick('#c7dcde','#020914'),
    baseCap:pick('#bed8d9','#295069'),
    baseFront:pick('#b7d1d2','#122d43'),
    baseSide:pick('#a2c1c5','#0e2335'),
    baseEdge:pick('#a0c4c2','#4785ad'),
    surfaceActive:pick('#dcf8f0','#205169'),
    surface:pick('#ffffff','#1b384f'),
    surfaceEnd:pick('#eaf4f4','#11273c'),
    rimFront:pick('#e2f1f0','#0a1828'),
    rimSide:pick('#c7dfdf','#192d41'),
    inset:pick('#9fc7c657','#60b9dd2c'),
    corner:pick('#3eaf9b','#81e7f5'),
    tick:pick('#4f958e80','#6fc3de70'),
    wire:pick('#7dbcb49c','#69c6f54d'),
    port:pick('#369e8e','#70eaf0'),
    cableActive:pick('#048676','#70f8ed'),
    cable:pick('#75ada7','#4aa5ba'),
    empty:pick('#586c7c','#8eb0c4'),
    serverActive:pick('#008c7a','#e7ffff'),
    serverEdge:pick('#6e8e9f','#a1c4df'),
    serverShadow:pick('#38566555','#010911dd'),
    serverBase:pick('#8ba9b183','#030c18a8'),
    body:pick('#b6ccd6','#476483'),
    bodyEdge:pick('#f8fcff','#abcbe3'),
    front:pick('#e7f0f4','#91adc7'),
    frontEnd:pick('#7894a5','#1b334b'),
    side:pick('#a4bfcd','#466786'),
    sideEnd:pick('#56768a','#152d46'),
    grille:pick('#456375','#071726'),
    trim:pick('#edf5fa','#b0cbe0'),
    bay:pick('#98afbc','#405d77'),
    vent:pick('#284656','#0b1c2c'),
    slat:pick('#7693a3','#55718a'),
    sideVent:pick('#415f73','#192a41'),
    socket:pick('#536f7e','#091828'),
    idleFill:pick('#dcf8ef','#084b47'),
    idleEdge:pick('#f6fffc','#95ffdd'),
    idleText:pick('#005b51','#a7ffeb'),
    pin:pick('#559e98b5','#85c9d886')
  };
  palette={
    occupied:['已占用',pick('#4693ee','#499fff'),'平台已分配整卡，包括预留中的卡'],
    free:['空闲',pick('#19b795','#38e7b4'),'未分配且未观测到负载，演示环境按模拟分配统计'],
    shared:['共享占用',pick('#a581ed','#b594ff'),'vGPU或MIG已分配，按物理卡去重'],
    activity:['检测到负载',pick('#f5ac3d','#ffbc59'),'无平台分配记录，检测到GPU或显存使用'],
    offline:['离线',pick('#ee7169','#ff817a'),'节点离线，暂不可用'],
    unknown:['未知',pick('#96a5b4','#8093a8'),'等待接入或未采集到完整指标']
  };
  heat=night?[['0–24%','#5084d2'],['25–49%','#39b9f2'],['50–74%','#37dbb1'],['75–89%','#ffc054'],['≥90%','#fa8368'],['无数据','#75869a']]:
   [['0–24%','#a8e4d6'],['25–49%','#52cfb9'],['50–74%','#1eb19d'],['75–89%','#0b887e'],['≥90%','#f59c42'],['无数据','#ced6e2']];
 }
 const stateName={online:'在线',paused:'暂停调度',offline:'离线',wait:'待接入'};
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 const initial=()=>({angle:0,tilt:.68,zoom:1,dx:0,dy:0});
 let camera=initial(),scrollY=0,key='',metric='occupancy',highlight='',large=false,pan=false,cleanup,groups;
 const reset=()=>{camera=initial();scrollY=0;key='';metric='occupancy';highlight='';large=pan=false};
 const unmount=()=>{
  cleanup?.();cleanup=null;groups=null;
  if(page!=='topology'||mapType!=='fleet'){large=false;highlight='';key=''}
 };
 const short=m=>m.replace(/^NVIDIA\s+/i,'').replace(/^GeForce\s+/i,'');
 const specs=(s,full=false)=>s.models.map(m=>(full?m.name:short(m.name))+' ×'+m.count).join(' · ')||(s.member||!s.source.cpu?'CPU':s.source.cpu+'核 CPU');
 const cardColor=d=>{
  if(metric==='occupancy')return palette[d.state][1];
  const n=d[metric];return heat[n==null?5:n>=90?4:n>=75?3:n>=50?2:n>=25?1:0][1];
 };
 const control=(id,label,glyph,pressed)=>`<button type="button" data-camera="${id}" title="${label}" aria-label="${label}" ${pressed==null?'':'aria-pressed="'+pressed+'"'}>${icon(glyph,16)}</button>`;
 Object.assign(paths,{
  decrease:'M5 12h14',expandView:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  reduceView:'M9 3v6H3m12-6v6h6m0 6h-6v6m-6 0v-6H3',
  frameView:'M4 9V5h4m8 0h4v4m0 6v4h-4m-8 0H4v-4M8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0',
  moveView:'M2 12h20m-10-10v20M5 9l-3 3 3 3m14-6 3 3-3 3M9 5l3-3 3 3M9 19l3 3 3-3',
  orbitView:'M4 9c-5 4-1 8 8 8s13-4 8-8M7 13l5 4-5 3M8 8l4-2 4 2v4l-4 2-4-2z',
  aboveView:'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4'
 });
 function pageView(view){
  setTheme(dimmed());
  const list=fleetInventory(scoped(S.clusters),scoped(S.nodes),scoped(S.jobs),devices);
  if(!list.some(g=>g.c.id===topCluster))topCluster='';
  const nextKey=JSON.stringify([scope,topCluster,nodeCondition,keyword]);
  if(key!==nextKey){camera=initial();scrollY=0;key=nextKey;highlight=''}
  groups=[];
  for(const {c,servers} of list){
   if(topCluster&&c.id!==topCluster)continue;
   const subset=servers.filter(s=>(!nodeCondition||nodeCondition===s.state)&&(
    match(c.name,s.name,s.source.name,s.source.host,specs(s,true))||
    s.cards.some(d=>d.peers.some(j=>match(j.name,j.model)))));
   if(!subset.length&&(servers.length||nodeCondition||!match(c.name)))continue;
   const cards=subset.flatMap(s=>s.cards);
   groups.push({c,servers:subset,cards,free:cards.filter(d=>d.state==='free').length});
  }
  const visible=groups.flatMap(g=>g.servers);
  const counts={};
  for(const group of groups)for(const d of group.cards)counts[d.state]=(counts[d.state]||0)+1;
  if(!counts[highlight])highlight='';
  const stats=[[groups.filter(g=>g.c.id!=='none').length,'集群','cluster'],[visible.length,'服务器','node'],[sum(visible,s=>s.count),'加速卡','chip']];
  const filters=`<div class="filters fleetTools">${tools('搜索集群、节点、卡型或负载')}<select id="topCluster" aria-label="集群">${options([['','全部集群'],...pairs(list.map(g=>g.c))],topCluster)}</select><select id="nodeCondition" aria-label="节点状态">${options([['','全部状态'],...Object.entries(stateName)],nodeCondition)}</select>${link('重置','topReset')}${view}</div>`;
  const legend=metric==='occupancy'?Object.entries(palette).map(([id,[title,color,desc]])=>
   counts[id]||['occupied','free'].includes(id)?`<button type="button" data-highlight="${id}" title="${desc}" aria-pressed="${id===highlight}" ${counts[id]?'':'disabled'}><i style="--tone:${color}"></i>${title} <b>${counts[id]||0}</b></button>`:''
  ).join(''):heat.map(([label,color])=>`<span><i style="--tone:${color}"></i>${label}</span>`).join('');
  return `<section class="atlas${large?' enlarged':''}" aria-label="集群三维拓扑">
   ${filters}
   <div class="atlasShell">
    <div class="atlasHeader">
     <div class="atlasStats">${stats.map(([v,title,glyph])=>`<span>${icon(glyph,17)}${title}<b>${fmt(v)}</b></span>`).join('')}</div>
     <div class="atlasModes">${[['occupancy','占用状态'],['util','GPU利用率'],['mem','显存使用率']].map(([id,title])=>`<button type="button" aria-pressed="${metric===id}" data-metric="${id}">${title}</button>`).join('')}</div>
     ${control('large',large?'退出全屏':'全屏查看',large?'reduceView':'expandView')}
    </div>
    <div class="atlasLegend">${legend}<small>${S.demo?'模拟数据':'最近更新'} · ${stamp(lastUpdate).slice(11)}</small></div>
    <div class="atlasScroll network"><div class="atlasStage">
     ${groups.length?`<canvas tabindex="0" aria-label="3D算力拓扑。拖动旋转，滚轮缩放，按住Shift平移。方向键旋转，数字0复位。"></canvas><div class="atlasLabels"></div><div class="atlasTip" hidden></div>`:blank(list.length?'没有符合筛选条件的节点':'暂无算力资源，请先纳管节点')}
    </div></div>
    <div class="atlasFoot">
     <div class="atlasHint">${topCluster?`<button data-camera="back">${icon('back',14)} 全部集群</button>${topCluster!=='none'?link('集群详情','clusterInfo',topCluster):''}`:'<span>点击集群聚焦</span>'}<span>点击卡片查看监控</span><span>拖动旋转 · 滚轮缩放</span></div>
     <div class="atlasControls">${control('orbit','旋转视角','orbitView',!pan)}${control('pan','平移视图','moveView',pan)}${control('above','正俯视','aboveView')}<i></i>${control('out','缩小','decrease')}<output>100%</output>${control('in','放大','plus')}<i></i>${control('reset','复位视角','frameView')}</div>
    </div>
   </div>
  </section>`;
 }

 // Each server has one or more banks of eight slots. Space rows using the
 // deepest chassis in each row. Keep large clusters together when wrapping.
 const home=initial(),pitch=177,skew=.46*Math.cos(home.tilt);
 const depth=s=>68+Math.max(0,Math.ceil(s.count/8)-1)*56;
 function layout(groups,width,height){
  const narrow=width<860;
  const lanes=narrow?Math.max(1,Math.floor((width+24)/352)):0;
  let best;
  // Pack tall and wide clusters first. Vary the height budget to avoid
  // wasting a full row on a smaller island at the end of the inventory.
  for(const longRow of [true,false]){
   const plans=groups.map(g=>{
    const n=g.servers.length;
    const cols=Math.max(1,Math.min(narrow?2:Infinity,n===3&&longRow?3:Math.ceil(Math.sqrt(n*(n>=5?1.35:1)))));
    const units=[];
    let length=0;
    for(let i=0;i<n;i+=cols){
     const row=g.servers.slice(i,i+cols);
     const dz=Math.max(...row.map(depth))+146;
     row.forEach((s,j)=>units.push({s,x:(j-(row.length-1)/2)*pitch,z:length+dz/2-10}));
     length+=dz;
    }
    return {g,units,w:Math.max(258,cols*pitch+2),d:length||150};
   }).sort((a,b)=>b.w-a.w||b.d-a.d);
   const gap=102;
   const total=sum(plans,p=>p.d+gap),tallest=Math.max(...plans.map(p=>p.d+gap));
   const maxCols=lanes||Math.min(plans.length,Math.ceil(Math.sqrt(plans.length*width/height))+2);
   for(let count=lanes||1;count<=maxCols;count++){
    for(const budget of [1,1.10,1.22]){
     const limit=Math.max(tallest,total/count*budget);
     const columns=[];
     for(const p of plans){
      let col=columns.find(c=>c.size+p.d+gap<=limit);
      if(!col&&lanes&&columns.length>=lanes)col=columns.reduce((a,b)=>a.size<b.size?a:b);
      if(!col){col={items:[],size:0,width:0};columns.push(col)}
      col.items.push(p);col.size+=p.d+gap;col.width=Math.max(col.width,p.w+skew*p.d);
     }
     const w=sum(columns,c=>c.width+18),d=Math.max(...columns.map(c=>c.size))*Math.sin(home.tilt);
     const scale=Math.min((width-12)/w,narrow ? .92 : (height-8)/d,1.74);
     const score=scale/(narrow?1+d*.00013:1);
     if(!best||score>best.score)best={columns,w,d,scale,score};
    }
   }
  }
  const islands=[];
  let cursor=-best.w/2;
  for(const col of best.columns){
   let top=-col.size/2;
   const x=cursor+col.width/2+9;
   for(const p of col.items){
    const cz=top+p.d/2+82,cx=x+cz*skew;
    islands.push({...p,x:cx,z:cz,units:p.units.map(u=>({...u,x:cx+u.x,z:cz+u.z-p.d/2}))});
    top+=p.d+102;
   }
   cursor+=col.width+18;
  }
  return {islands,scale:best.scale,height:narrow?Math.max(height,Math.ceil(best.d*best.scale+12)):height};
 }
 // Parallel projection, with a cabinet offset for a readable top and front
 // at the initial angle. Rotation, pitch and depth ordering all use world units.
 function projection(w,h,scale,c){
  const ca=Math.cos(c.angle),sa=Math.sin(c.angle),ct=Math.cos(c.tilt),st=Math.sin(c.tilt);
  const k=scale*c.zoom,ox=w/2+c.dx,oy=h/2+c.dy;
  const distance=(x,z)=>sa*x+ca*z;
  const point=(x,z,y=0)=>{
   const depth=distance(x,z);
   return [ox+k*(ca*x-sa*z-.46*ct*depth),oy+k*(st*depth-y*ct)];
  };
  return {k,point,distance,ct,st,ca,sa};
 }
 function drawWorld(ctx,w,h,plan,hover){
  let fit=plan.scale;
  if(camera.tilt!==home.tilt||camera.angle!==0){
   // Keep the whole fleet in frame while orbiting before explicit zoom/pan.
   const {point}=projection(0,0,1,{...camera,zoom:1,dx:0,dy:0});
   let xMax=0,yMax=0;
   for(const p of plan.islands){
    for(const dx of [-1,1])for(const dz of [-1,1]){
     const [x,y]=point(p.x+dx*p.w/2,p.z+dz*p.d/2);
     xMax=Math.max(xMax,Math.abs(x));yMax=Math.max(yMax,y+15,-y+58);
    }
   }
   fit=Math.min(fit,(w-20)/(2*xMax),(h-10)/(2*yMax));
  }
  const {point:P,k,distance,ct,st,ca,sa}=projection(w,h,fit,camera);
  plan.renderScale=fit;
  const hits=[],labels=[],items=[],silhouettes=[];
  ctx.clearRect(0,0,w,h);
  ctx.lineJoin='round';ctx.lineCap='round';
  function shape(points,color,edge,lw=1){
   const path=new Path2D();
   path.moveTo(...points[0]);
   for(let i=1;i<points.length;i++)path.lineTo(...points[i]);
   path.closePath();
   if(color){ctx.fillStyle=color;ctx.fill(path)}
   if(edge){ctx.lineWidth=lw;ctx.strokeStyle=edge;ctx.stroke(path)}
   return path;
  }
  function line(points,color,lw=1){
   ctx.beginPath();ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
   ctx.strokeStyle=color;ctx.lineWidth=lw;ctx.stroke();
  }
  function gradient(a,b,c1,c2){
   const g=ctx.createLinearGradient(...a,...b);g.addColorStop(0,c1);g.addColorStop(1,c2);return g;
  }
  const face=(x,z,y,width,depth)=>[P(x-width/2,z-depth/2,y),P(x+width/2,z-depth/2,y),P(x+width/2,z+depth/2,y),P(x-width/2,z+depth/2,y)];
  function slab(x,z,y,width,depth,ht,cap,front,side,edge,weight=1){
   const top=face(x,z,y+ht,width,depth),bottom=face(x,z,y,width,depth);
   const f=ca-.46*ct*sa>=0?2:0,r=sa+.46*ct*ca>=0?1:3;
   const wall=i=>[top[i],top[(i+1)%4],bottom[(i+1)%4],bottom[i]];
   const right=shape(wall(r),side),near=shape(wall(f),front);
   return [right,near,shape(top,cap,edge,weight)];
  }
  const visible=(x,y,r)=>x+r>=0&&x-r<=w&&y+r>=0&&y-r<=h;
  // The floor and the islands share the same camera. Lines indicate logical
  // group membership only. No physical switch or network paths are inferred.
  if(tone.night){
   const step=48*2**Math.ceil(Math.log2(20/(48*k*st)));
   const radius=Math.hypot(w,h)/(k*st)*1.4;
   const dz=-camera.dy/(k*st),dx=-camera.dx/k+.46*ct*dz;
   const cx=Math.round((ca*dx+sa*dz)/step)*step,cz=Math.round((ca*dz-sa*dx)/step)*step;
   for(let i=-Math.ceil(radius/step);i<=radius/step;i++){
    const x=cx+i*step,z=cz+i*step;
    line([P(x,cz-radius,-13),P(x,cz+radius,-13)],'#83c2ff12',.8);
    line([P(cx-radius,z,-13),P(cx+radius,z,-13)],'#83c2ff12',.8);
   }
  }
  const islands=plan.islands.slice().sort((a,b)=>distance(a.x,a.z)-distance(b.x,b.z));
  for(const plate of islands){
   const {g,x,z,w:width,d:depth,units}=plate;
   const [px,py]=P(x,z);
   if(!visible(px,py,k*(width+depth)))continue;
   const focused=hover?.g===g;
   const edge=focused?tone.plateActive:tone.plateEdge;
   const corners=face(x,z,-13,width+4,depth+4);
   ctx.shadowColor=tone.plateShadow;ctx.shadowBlur=18;ctx.shadowOffsetY=8;
   shape(corners,tone.plateBase);ctx.shadowColor='transparent';ctx.shadowBlur=ctx.shadowOffsetY=0;
   slab(x,z,-12,width,depth,8,tone.baseCap,tone.baseFront,tone.baseSide,tone.baseEdge,.85);
   const platform=slab(x,z,-4,width,depth,5,gradient(P(x,z-depth/2),P(x,z+depth/2),focused?tone.surfaceActive:tone.surface,tone.surfaceEnd),tone.rimFront,tone.rimSide,edge,1.1);
   hits.push({g,paths:platform});
   shape(face(x,z,1,width-13,depth-12),null,tone.inset,1);
   for(const dx of [-1,1])for(const dz of [-1,1]){
    const a=x+dx*(width/2-1),b=z+dz*(depth/2-1);
    line([P(a-18*dx,b,1),P(a,b,1),P(a,b-18*dz,1)],tone.corner,1.6);
   }
   if(k>.25){
    for(let j=-1;j<=1;j++){
     const v=z+j*7;
     line([P(x-width/2+12,v,2),P(x-width/2+18,v,2)],tone.tick,1);
     line([P(x+width/2-12,v,2),P(x+width/2-18,v,2)],tone.tick,1);
    }
    for(const u of units){
     const r=Math.sign(u.x-x)||1;
     const bus=u.x+r*86;
     line([P(bus,z-depth/2+10,2),P(bus,u.z,2),P(u.x,u.z,2)],tone.wire,1);
     shape(face(bus,u.z,2,4,4),tone.port);
    }
   }
   items.push(...units.map(u=>({...u,g})));
   const near=Math.min(...corners.map(q=>q[1]))-12*k;
   const anchor=[px,near-Math.max(18,29*k)];
   if(k>.5&&!camera.angle){
    const cable=focused?tone.cableActive:tone.cable;
    line([anchor,[px,near+2*k]],cable,1.25);
    line([[px-10*k,near+2*k],[px+10*k,near+2*k]],cable,2);
   }
   labels.push({el:g.el,x:anchor[0],y:anchor[1],g,priority:2,corners});
   if(!units.length){
    ctx.fillStyle=tone.empty;ctx.font='13px "Microsoft YaHei",sans-serif';ctx.textAlign='center';
    ctx.fillText('暂无服务器',px,py+4);
   }
  }
  // Paint back to front. The hit paths are stored in the same order and
  // queried in reverse so a click cannot pass through a foreground server.
  items.sort((a,b)=>distance(a.x,a.z)-distance(b.x,b.z));
  for(const {s,x,z,g} of items){
   const d=depth(s),[px,py]=P(x,z);
   if(!visible(px,py,k*(140+d)))continue;
   const hot=hover?.s===s,lit=hot?tone.serverActive:tone.serverEdge;
   const faceZ=z+(ca-.46*ct*sa>=0?1:-1)*d/2;
   const edge=(a,y)=>P(x+a,faceZ,y);
   const boxHit=[];
   ctx.shadowColor=tone.serverShadow;ctx.shadowBlur=9*k;ctx.shadowOffsetY=4*k;
   shape(face(x,z+3,1,155,d+5),tone.serverBase);
   ctx.shadowColor='transparent';ctx.shadowBlur=ctx.shadowOffsetY=0;
   boxHit.push(...slab(x,z,3,151,d,30,gradient(P(x,z-30,32),P(x,z+30,32),tone.body,tone.bodyEdge),
    gradient(edge(0,33),edge(0,3),tone.front,tone.frontEnd),gradient(edge(0,33),edge(0,3),tone.side,tone.sideEnd),lit,hot?1.8:.8));
   const bounds=[...face(x,z,40,151,d),...face(x,z,3,151,d)];
   const ymin=Math.min(...bounds.map(p=>p[1])),ymax=Math.max(...bounds.map(p=>p[1]));
   const halfWidth=Math.max(...bounds.map(p=>Math.abs(p[0]-px)));
   const area={x:px,y:(ymin+ymax)/2,width:halfWidth*2,height:ymax-ymin};
   silhouettes.push(area);
   hits.push({s,g,paths:boxHit,area});
   if(k>.31){
    const strip=(a,b,y,t,fill)=>shape([edge(a,y),edge(b,y),edge(b,y+t),edge(a,y+t)],fill);
    strip(-73,73,5,24,tone.grille);
    strip(-70,70,30,1,tone.trim);
    for(let i=0;i<7;i++){
     const a=-59+i*17;
     strip(a,a+15,7,20,tone.bay);
     strip(a+1,a+14,9,17,tone.vent);
     for(let j=0;j<5;j++)strip(a+2,a+13,10+j*2.5,1,tone.slat);
     strip(a+2,a+5,23,1.6,s.online?'#69d6df':'#826c76');
    }
    for(const r of [-1,1]){
     strip(66*r,70*r,8,17,'#9ab9d1');
     strip(62*r,64*r,16,4,s.online?'#71fbc8':'#fe8d85');
     strip(62*r,64*r,10,3,'#5994b9');
    }
    line([edge(-74,32),edge(74,32)],lit,1);
    for(const r of [sa+.46*ct*ca>=0?1:-1]){
     for(let i=0;i<6;i++){
      const q=z-d/2+7+4*i;
      line([P(x+r*75.5,q,11),P(x+r*75.5,q,20)],tone.sideVent,1.4*k);
     }
    }
   }
   shape(face(x,z,33,140,d-8),tone.socket,'#c5d9ec',.75*k);
   if(!s.count){
    for(let i=-1;i<=1;i+=2){
     shape(face(x+32*i,z,33,45,43),'#253c52','#516e8b');
     shape(face(x+32*i,z,33,34,32),'#637e98','#c8e5ed');
    }
   }
   const slots=s.cards.map((card,i)=>{
    const row=Math.floor(i/8),num=Math.min(8,s.count-row*8);
    return {card,x:x+(i%8-(num-1)/2)*16.7,z:z-d/2+34+row*56};
   });
   slots.sort((a,b)=>distance(a.x,a.z)-distance(b.x,b.z));
   for(const slot of slots){
    const {x:a,z:b,card}=slot;
    const [mx,my]=P(a,b,40);
    if(!visible(mx,my,k*55))continue;
    const selected=hover?.card===card;
    const color=cardColor(card),idle=metric==='occupancy'&&card.state==='free';
    const faint=highlight&&highlight!==card.state&&!selected;
    const y=selected?44:40;
    ctx.globalAlpha=faint ? .17 : 1;
    const top=gradient(P(a,b-23,y),P(a,b+23,y),color+'aa',color+'dd');
    top.addColorStop(.28,color);top.addColorStop(.68,color+'ed');
    if(k>.42&&!faint){
     ctx.shadowBlur=selected?12:4;ctx.shadowColor=color+(tone.night?'85':'44');
     shape(face(a,b,33,12.8,46),color+'8c');
     ctx.shadowBlur=0;ctx.shadowColor='transparent';
    }
    const paths=slab(a,b,33,12.7,48,y-33,top,color+'aa',color+'55',selected?'#fff':color,selected?1.6:.65);
    if(selected)paths.push(shape(face(a,b,40,14,48)));
    if(k>.37){
     shape(face(a,b-18,y,10,3),'#ecffffbb');
     for(let j=0;j<3;j++)shape(face(a,b+13+3*j,y,9,1.3),'#081d36a8');
     if(idle)shape(face(a,b-1,y,9.3,23),tone.idleFill,tone.idleEdge,.65);
     if(metric==='occupancy'&&['offline','unknown'].includes(card.state))
      for(let j=-1;j<=1;j++)line([P(a-5,b+j*8,y),P(a+5,b-6+j*8,y)],'#1a2947ae',1.75*k);
     if(k>.79&&(idle||card.state==='occupied'||metric!=='occupancy'||card.state==='shared')){
      ctx.font='bold '+clamp(k*11,9,17)+'px "Segoe UI",sans-serif';ctx.textAlign='center';
      ctx.fillStyle=idle?tone.idleText:!tone.night&&metric!=='occupancy'&&color===heat[3][1]?'#fff':'#06172b';
      const text=metric==='occupancy'?' '+(card.local??card.index)+' ':card[metric]??'–';
      ctx.fillText(String(text).trim(),mx,my+3,11*k);
     }
    }
    ctx.globalAlpha=1;
    hits.push({s,g,card,paths,area});
   }
   const bottom=Math.max(...face(x,z,3,151,d).map(v=>v[1]));
   labels.push({el:s.el,x:px,y:bottom+Math.max(16,k*20),s,g,priority:hot?3:1});
  }
  return {hits,labels,silhouettes};
 }

 function inspect({g,s,card}){
  const title=`<strong>${esc(s.name)}</strong> <span>${stateName[s.state]}</span>`;
  if(!card)return title+`<p>${esc(g.c.name)} · ${esc(s.source.host)}</p><p>${esc(specs(s,true))}</p><p>空闲 ${s.cards.filter(d=>d.state==='free').length} / ${s.count} 张</p>`;
  const [name,color,reason]=palette[card.state];
  const value=v=>v==null?'—':v+'%';
  const jobs=card.peers.map(j=>j.name+(j.pd?(j.slots.indexOf(card.index)<j.pd.prefill?' · Prefill':' · Decode'):j.slice?' · '+j.slice.core+'%算力':''));
  return title+`<p>卡 ${card.local??card.index}　${esc(card.model)}${card.total?' · '+fmt(card.total/1024)+' GB':''}</p>
   <div style="--tone:${color}">${name}${jobs.length?' · '+esc(jobs.join('、')):''}</div>
   ${!jobs.length&&card.state!=='free'?'<small>'+reason+'</small>':''}
   <p>GPU ${value(card.util)}　显存 ${value(card.mem)}　${card.temp==null?'':card.temp+'°C'}</p>`;
 }
 function mount(){
  const root=$('.atlas'),stage=$('.atlasStage'),canvas=stage.querySelector('canvas'),tip=$('.atlasTip');
  const ctx=canvas?.getContext('2d');
  const layer=$('.atlasLabels');
  const scroll=root.querySelector('.atlasScroll');
  const ac=new AbortController();
  const listen=(obj,event,handler,options={})=>obj.addEventListener(event,handler,{signal:ac.signal,...options});
  let plan,w=0,h=0,dpr,frame,hover,hits=[],drag,pinch;
  const pointers=new Map();
  function focus(id){topCluster=id;renderContent()}
  function button(cls,html,title,click){
   const label=document.createElement('button');
   label.type='button';label.className=cls;label.innerHTML=html;
   label.title=title;label.setAttribute('aria-label',title);label.onclick=click;
   layer.append(label);return label;
  }
  for(const group of groups){
   const {c,servers,cards,free}=group;
   const title=c.name+' · '+servers.length+'台服务器 · '+cards.length+'张卡 · '+free+'张空闲';
   group.el=button('atlasGroup',`${icon('cluster',16)}<b>${esc(c.name)}</b><span>${servers.length}台 · ${cards.length}卡</span>${icon('right',13)}`,
    title+(topCluster?' · 返回全部集群':' · 聚焦集群'),()=>focus(topCluster?'':c.id));
   for(const s of servers){
    const text=specs(s);
    s.el=button('atlasServer '+s.state,`<b><i></i>${esc(s.name)}</b><span>${esc(text)}</span>`,
     s.name+' · '+stateName[s.state]+' · '+specs(s,true),()=>deviceView(s.source.id,s.cards[0]?.index));
   }
  }
  function arrange(labels,silhouettes){
   const accepted=[];
   const present=new Set(labels.map(l=>l.el));
   for(const el of layer.children)if(!present.has(el))el.hidden=true;
   for(const l of labels.sort((a,b)=>b.priority-a.priority)){
    const {el,x,y,s}=l;
    const z=plan.renderScale*camera.zoom;
    if((s&&z<.48)||x<0||y<0||x>w||y>h){el.hidden=true;continue}
    const width=s?clamp(z*173,80,254):clamp(z*322,Math.min(230,w-10),352);
    const height=s?30:27;
    const avoid=!!camera.angle;
    const fontSize=s?clamp(z*16,12,15):clamp(z*19,14,17);
    const positions=s||!avoid?[[0,0]]:
     [[0,0],[-70,0],[70,0],[0,-32],[0,-65],[-145,0],[145,0],[-90,-44],[90,-44],[0,34]];
    if(!s&&avoid){
     const xs=l.corners.map(p=>p[0]),ys=l.corners.map(p=>p[1]);
     const below=Math.max(...ys)+18-y;
     const left=Math.min(...xs)-width/2-6-x,right=Math.max(...xs)+width/2+6-x;
     for(const offset of [0,-64,64,-144,144])positions.push([offset,below]);
     for(const dy of [below/2,32,below-35,0,below,below+30,-36])positions.push([left,dy],[right,dy]);
    }
    let placed=false;
    for(const [dx,dy] of positions){
     const center=clamp(x+dx,width/2,w-width/2);
     const cy=clamp(y+dy,height/2+1,h-height/2-1);
     const overlaps=a=>Math.abs(a.x-center)<(a.width+width)/2-3&&Math.abs(a.y-cy)<(a.height+height)/2;
     if(accepted.some(overlaps)||avoid&&silhouettes.some(overlaps))continue;
     accepted.push({x:center,y:cy,width,height});
     el.style.cssText=`left:${Math.round(center)}px;top:${Math.round(cy)}px;max-width:${Math.round(width)}px;font-size:${fontSize}px`;
     if(avoid&&!s){
      const distance=([a,b])=>Math.hypot(a-center,b-cy);
      const pin=l.corners.reduce((a,b)=>distance(a)<distance(b)?a:b);
      ctx.beginPath();ctx.moveTo(center,cy);ctx.lineTo(...pin);ctx.strokeStyle=tone.pin;ctx.lineWidth=1;ctx.stroke();
     }
     placed=true;break;
    }
    el.hidden=!placed;
   }
  }
  function draw(){
   frame=0;
   if(!ctx||!plan)return;
   ctx.setTransform(dpr,0,0,dpr,0,0);
   const scene=drawWorld(ctx,w,h,plan,hover);
   hits=scene.hits;arrange(scene.labels,scene.silhouettes);
   root.querySelector('output').textContent=Math.round(camera.zoom*100)+'%';
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(draw)};
  function hide(){
   if(!hover)return;
   hover=null;tip.hidden=true;canvas.style.cursor='';schedule();
  }
  function resize(){
   if(!canvas||!scroll.clientWidth||!scroll.clientHeight)return;
   hide();w=scroll.clientWidth;
   plan=layout(groups,w,scroll.clientHeight);
   h=Math.min(plan.height,Math.max(scroll.clientHeight,3500));
   if(h<plan.height)plan.scale*=h/plan.height;
   stage.style.height=h+'px';stage.classList.toggle('tall',h>scroll.clientHeight);
   dpr=Math.min(devicePixelRatio||1,2);
   canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
   scroll.scrollTop=scrollY;
   schedule();
  }
  function pick(x,y){
   // Path2D contains projected CSS pixels. The backing store uses device pixels.
   for(let i=hits.length-1;i>=0;i--){
    const a=hits[i].area;
    if(a&&(Math.abs(a.x-x)>a.width/2+2||Math.abs(a.y-y)>a.height/2+6))continue;
    if(hits[i].paths.some(path=>ctx.isPointInPath(path,x*dpr,y*dpr)))return hits[i];
   }
  }
  function pointer(e){
   const rect=canvas.getBoundingClientRect();
   return [e.clientX-rect.left,e.clientY-rect.top];
  }
  function preview(e){
   const [x,y]=pointer(e),hit=pick(x,y);
   if(!hit)return hide();
   if(!hit.s){
    if(hover?.g!==hit.g||hover.s){hover=hit;tip.hidden=true;canvas.style.cursor=topCluster?'':'pointer';schedule()}
    return;
   }
   if(hit.card!==hover?.card||hit.s!==hover?.s){
    hover=hit;canvas.style.cursor='pointer';tip.innerHTML=inspect(hit);tip.hidden=false;schedule();
   }
   tip.style.left=clamp(x+18+tip.offsetWidth>w?x-16-tip.offsetWidth:x+18,4,w-tip.offsetWidth-4)+'px';
   tip.style.top=clamp(y-15,4,h-tip.offsetHeight-4)+'px';
  }
  function zoom(ratio,x=w/2,y=scroll.scrollTop+scroll.clientHeight/2){
   const next=clamp(camera.zoom*ratio,.45,Math.max(4,2.6/(plan?.scale||1)));
   const r=next/camera.zoom;
   camera.dx=(camera.dx-(x-w/2))*r+(x-w/2);
   camera.dy=(camera.dy-(y-h/2))*r+(y-h/2);
   camera.zoom=next;hide();schedule();
  }
  function orient(dx,dy){
   camera.angle+=dx;camera.tilt=clamp(camera.tilt+dy,.4,Math.PI/2);
   hide();schedule();
  }
  function controlView(action){
   if(action==='back')return focus('');
   if(action==='large'){
    large=!large;root.classList.toggle('enlarged',large);
    const b=root.querySelector('[data-camera=large]');
    b.innerHTML=icon(large?'reduceView':'expandView',16);
    b.title=large?'退出全屏':'全屏查看';b.setAttribute('aria-label',b.title);
   }
   if(action==='pan'||action==='orbit'){
    pan=action==='pan';
    for(const b of root.querySelectorAll('[data-camera=orbit],[data-camera=pan]'))b.setAttribute('aria-pressed',String((b.dataset.camera==='pan')===pan));
   }
   if(action==='in'||action==='out')return zoom(action==='in'?1.24:1/1.24);
   if(action==='reset'||action==='above'){
    camera=initial();scroll.scrollTop=scrollY=0;if(action==='above')camera.tilt=Math.PI/2;
   }
   hide();schedule();
  }
  listen(root,'click',e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.dataset.camera)controlView(b.dataset.camera);
   if(b.dataset.metric){metric=b.dataset.metric;highlight='';renderContent()}
   if(b.dataset.highlight){highlight=highlight===b.dataset.highlight?'':b.dataset.highlight;renderContent()}
   if(b.dataset.do==='topReset'){highlight='';camera=initial()}
  });
  listen(document,'keydown',e=>{
   if(modal.open)return;
   if(e.key==='Escape'&&large)return controlView('large');
   if(!canvas||e.target!==canvas)return;
   const actions={ArrowLeft:()=>orient(-.15,0),ArrowRight:()=>orient(.15,0),ArrowUp:()=>orient(0,.1),ArrowDown:()=>orient(0,-.1),
    '+':()=>zoom(1.24),'=':()=>zoom(1.24),'-':()=>zoom(1/1.24),'0':()=>controlView('reset')};
   if(Object.hasOwn(actions,e.key)){e.preventDefault();actions[e.key]()}
  });
  const observer=new ResizeObserver(resize);
  cleanup=()=>{observer.disconnect();ac.abort();cancelAnimationFrame(frame)};
  if(!canvas)return;
  listen(scroll,'scroll',()=>{scrollY=scroll.scrollTop;hide()},{passive:true});
  observer.observe(scroll);
  const gap=()=>{const [a,b]=pointers.values();return Math.hypot(a[0]-b[0],a[1]-b[1])};
  listen(canvas,'pointerdown',e=>{
   if(e.button>1)return;
   const [x,y]=pointer(e);
   canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[x,y]);
   if(pointers.size===2){pinch=gap();drag=null;hide();return}
   if(pointers.size!==1)return;
   drag={x,y,lastX:x,lastY:y,move:pan||e.shiftKey||e.button===1,pick:pick(x,y)};
  });
  listen(canvas,'pointermove',e=>{
   if(!pointers.has(e.pointerId)){if(!drag&&e.pointerType!=='touch')preview(e);return}
   const [x,y]=pointer(e);pointers.set(e.pointerId,[x,y]);
   if(pointers.size===2){
    const distance=gap();
    if(pinch)zoom(distance/pinch,x,y);
    pinch=distance;return;
   }
   if(!drag||(!drag.moved&&Math.hypot(x-drag.x,y-drag.y)<4))return;
   drag.moved=true;hide();
   const dx=x-drag.lastX,dy=y-drag.lastY;
   if(drag.move){camera.dx+=dx;camera.dy+=dy;schedule()}else orient(dx*.007,-dy*.005);
   drag.lastX=x;drag.lastY=y;
  });
  function release(e){
   pointers.delete(e.pointerId);pinch=null;
   const hit=drag&&!drag.moved&&drag.pick;
   drag=null;
   if(e.type==='pointerup'&&hit){
    hide();
    if(!hit.s){if(!topCluster)focus(hit.g.c.id);return}
    deviceView(hit.s.source.id,hit.card?.index??hit.s.cards[0]?.index);
   }
  }
  listen(canvas,'pointerup',release);listen(canvas,'pointercancel',release);listen(canvas,'pointerleave',hide);
  listen(canvas,'wheel',e=>{
   if(e.ctrlKey||e.metaKey||h>scroll.clientHeight&&!e.shiftKey)return;
   e.preventDefault();
   zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode===1?16:1),-150,150)*.0016),...pointer(e));
  },{passive:false});
 }
 return {page:pageView,mount,unmount,reset};
})();
