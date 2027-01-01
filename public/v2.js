'use strict';
Object.assign(paths,{
 play:'M9 3h6M10 3v6L3 19a1.4 1.4 0 0 0 1 2h16a1.4 1.4 0 0 0 1-2L14 9V3M7 14h10',
 topology:'M9 12H5V5h6m4 0h4v7h-4m-3 3v4m-5 0h10 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M9 2h6v5H9zM2 17h5v5H2zM17 17h5v5h-5z',
 chat:'M4 3h16v14H9l-5 4V3ZM8 8h8m-8 4h5',
 image:'M3 3h18v18H3zM3 17l5-5 4 4 4-6 5 7M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 video:'M3 6h13v12H3zM16 10l5-3v10l-5-3',
 embedding:'M3 16V8m5 12V4m5 13V7m5 12V5m4 10V9',
 rerank:'M4 5h10M4 12h7M4 19h4M18 5v14m-4-4 4 4 4-4',
 send:'m3 4 18 8-18 8 3-8zM6 12h15',
 fullscreen:'M3 9V3h6m6 0h6v6m0 6v6h-6M3 15v6h6'
});
const kinds={
 chat:{name:'大语言模型',model:'Qwen/Qwen3-8B',hint:'输入消息，按Enter发送，Shift+Enter换行',example:'请解释首字延迟TTFT，并给出一个高并发场景的例子。'},
 image:{name:'文生图',model:'Qwen/Qwen-Image',hint:'描述主体、画面构图、色调与光线',example:'日出时分的雪山与湖泊，层叠山影，柔和的暖色晨光，广角风景摄影。'},
 video:{name:'视频生成',model:'Wan-AI/Wan2.2-T2V-A14B-Diffusers',hint:'描述画面、主体运动与镜头变化',example:'镜头向前缓慢推进，阳光从群山间升起，水面泛起微光。'},
 embedding:{name:'向量化',model:'BAAI/bge-m3',hint:'每行一段文本，最多16行。首行用于相似度对比。',example:'GPU算力资源管理\n管理GPU算力节点\n成都今天的天气'},
 rerank:{name:'重排',model:'BAAI/bge-reranker-v2-m3',hint:'输入要检索的问题',example:'如何申请GPU开发环境？'}
};
const flatFee=k=>['image','video','rerank'].includes(k);
const gpuQty=n=>Number(n.toFixed(3));
const gpuText=j=>j.pd?'P'+j.pd.prefill+' + D'+j.pd.decode:j.slice?j.slice.core+'% · '+j.slice.memory+'MiB':j.mode==='vgpu'?'vGPU '+esc(j.partition.profile)+' · '+gpuQty(j.partition.memory)+'GB':j.gpu+'卡';
const priceText=j=>flatFee(j.task)?'¥'+(j.rate/100).toFixed(2)+'/次':'输入¥'+j.input/100+(j.task==='embedding'?'':' · 输出¥'+j.output/100)+'<small class="sub">每百万词元</small>';
function pricing(k,j){
 if(flatFee(k))return input('成功调用单价（元/次）','rate',(j?.rate??({image:8,video:50,rerank:1})[k])/100,'number','step=".01" min="0" max="10000"');
 if(k==='embedding')return input('输入单价（元/百万词元）','input',(j?.input??80)/100,'number','step=".01" min="0" max="10000"');
 return priceFields(j);
}
const reservedAt=(n,index)=>S.jobs.filter(j=>j.status!=='stopped'&&rankOn(j,n)?.slots.includes(index));
let studio;
function resetLab(type='chat',job){
 studio={type,tenant:job?.tenant||scope||S?.tenants?.[0]?.id,selected:job?[job.id]:[],thinking:'auto',web:false,threads:{},draft:'',docs:'',temperature:0.7,limit:1024,seconds:4,top:3,size:type==='image'?'1024x1024':'832x480',busy:false};
}
function playTenant(){
 if(!studio||!S.tenants.some(t=>t.id===studio.tenant))resetLab(studio?.type);
 return S.tenants.length>1?`<select id="playTenant" aria-label="试验场租户">${options(pairs(S.tenants),studio.tenant)}</select>`:'';
}
const trialModels=()=>allModels().filter(j=>j.tenant===studio.tenant&&j.kind==='model'&&(j.task||'chat')===studio.type&&active(j));
const selectedThread=id=>studio.threads[id]||[];
function playPage(){
 const {type,threads,busy}=studio,meta=kinds[type],models=trialModels();
 studio.selected=studio.selected.filter(id=>models.some(j=>j.id===id));
 if(!studio.selected.length&&models.length)studio.selected=[models[0].id];
 const ids=studio.selected,locked=busy?'disabled':'';
 const tabs=Object.entries(kinds).map(([k,v])=>btn(v.name,'playType',k,k===type?'chosen':'',k,locked)).join('');
 const header=`<div class="playTabs panel"><div class="tabs">${tabs}</div>${btn('添加对比模型','compare','plus','outline','',ids.length>=Math.min(3,models.length)||busy?'disabled':'')}</div>`;
 if(!ids.length)return header+panel('',blank('该租户暂无在线的'+meta.name+'服务')+`<div class="centered">${btn('前往模型服务','go','model','primary','model')}${manage()&&type==='chat'?btn('接入外部模型','go','external','','external'):''}</div>`);
 const controls=type==='chat'?`<span>温度</span><input aria-label="温度" type="range" id="temp" min="0" max="2" step="0.1" value="${studio.temperature}"><b id="temperature">${studio.temperature}</b><span>最大输出</span><select id="limit" aria-label="最大输出">${options([256,512,1024,2048,4096,8192].map(n=>[n,n]),studio.limit)}</select>`:
 type==='rerank'?`返回前<select id="top" aria-label="返回数量">${options([1,2,3,5,10,16].map(n=>[n,n]),studio.top)}</select>条`:
 type==='embedding'?'逐行向量化，计算与第一条文本的余弦相似度':
 `分辨率<select id="size" aria-label="分辨率">${options((type==='video'?['832x480','1280x720','480x832']:['1024x1024','1280x720','720x1280']).map(n=>[n,n.replace('x',' × ')]),studio.size)}</select>${type==='video'?`时长<select id="seconds" aria-label="时长">${options([2,4,6,8,10].map(n=>[n,n+'秒']),studio.seconds)}</select>`:''}`;
 return header+`<div class="compareGrid" style="--cols:${ids.length}">${ids.map((id,i)=>{
  const j=row(models,id),history=threads[id]||[];
  return `<section class="panel testModel"><div class="testHead"><span class="modelLogo" style="--tone:${colors[[0,2,1][i]]}">${icon(type,21)}</span>
  <div><select data-comparison="${i}" aria-label="选择模型${i+1}" ${locked}>${options(models.filter(m=>!ids.includes(m.id)||m.id===id).map(m=>[m.id,m.name+(m.external?' · 外部':'')]),id)}</select><small>${esc(j.model)} · ${j.external?esc(cloudLabel(j.provider)):gpuText(j)}</small></div>${ids.length>1?ib('close','removeCompare','移除此模型',id):status('running')}</div>
  <div class="thread" id="thread-${id}">${history.length?history.map((m,index)=>messageView(m,id,index)).join(''):`<div class="welcome"><div style="color:${colors[[0,2,1][i]]}">${icon(type,34)}</div><h2>${esc(j.name)}</h2><p>${ids.length>1?'发送同一份输入，比较各模型的结果':meta.hint}</p>${btn('填入示例','prompt','','outline')}</div>`}</div></section>`
 }).join('')}</div>
 <form class="panel composer" id="composer">${!S.demo&&models.some(j=>j.external&&ids.includes(j.id))?'<div class="egressNotice">外部模型将收到本轮问题和对应会话历史。试验场直连服务商，按配置单价计费，不受网关路由配额限制。</div>':''}${type==='chat'?thinkControls():''}<div class="tune">${controls}<span class="push">${S.demo?'演示结果 · 不执行真实推理':'按各模型单价计费'}　${ids.length}个模型</span></div>
 <div class="promptBox"><textarea id="query" rows="${type==='embedding'?4:2}" aria-label="测试输入" maxlength="${type==='rerank'?1500:5000}" placeholder="${meta.hint}" required>${esc(studio.draft)}</textarea>
 ${type==='rerank'?`<textarea aria-label="候选文档" id="documents" maxlength="10000" placeholder="输入候选文档，每行一条，最多16条" rows="4" required>${esc(studio.docs)}</textarea>`:''}
 <div class="sendLine">${link('填入示例','prompt')}<span>${type==='chat'?'Enter发送':'Ctrl+Enter提交'}</span><button type="submit" class="btn primary" ${locked}>${icon('send',15)}${busy?'执行中…':ids.length>1?'对比测试':type==='chat'?'发送':'开始测试'}</button></div></div></form>`;
}
function messageView(m,id,index){
 const r=m.result,k=studio.type;
 let content='';
 if(m.pending)content='<span class="spinner"></span> 正在等待模型返回…';
 else if(m.error)content=`<p class="error">${esc(m.error)}</p>`;
 else if(k==='chat')content=`<div class="answerText">${esc(r.content)}</div>${sourceList(r)}`;
 else if(k==='rerank'){
  const max=Math.max(...r.results.map(x=>Math.abs(x.score)),.001);
  content=r.results.map((x,i)=>`<div class="rank"><span>第${i+1}名　原文${x.index+1} <b>${x.score.toFixed(4)}</b></span><div class="meter"><i style="width:${Math.abs(x.score)/max*100}%"></i></div>${esc(x.text)}</div>`).join('');
 }else if(k==='embedding'){
  const norm=v=>Math.sqrt(v.reduce((a,x)=>a+x*x,0));
  const base=r.vectors[0];
  content=r.vectors.map((v,i)=>{
   const cos=norm(v)*norm(base)?v.reduce((a,x,j)=>a+x*base[j],0)/(norm(v)*norm(base)):null,max=Math.max(...v.slice(0,64).map(Math.abs),.00001);
   return `<div class="rank"><span>第${i+1}条 · ${v.length}维 <b>${i?'相似度 '+(cos==null?'—':cos.toFixed(4)):'基准文本'}</b></span><div class="heat">${v.slice(0,64).map((x,n)=>`<i title="第${n+1}维 ${x.toFixed(5)}" style="background:${x<0?'#f29652':'#316fee'};opacity:${.1+.9*Math.abs(x)/max}"></i>`).join('')}</div><details><summary>查看向量</summary><code>${JSON.stringify(v)}</code></details></div>`;
  }).join('')+'<small>前64维 · 蓝色为正，橙色为负，颜色越深绝对值越大</small>';
 }else{
  const src=r.sample?k==='image'?sampleArt(r):'':r.src;
  content=k==='image'?`<img alt="模型图片输出" src="${src}">`:r.sample?`<div class="sampleVideo"><canvas data-clip="${id}" data-turn="${index}"></canvas>${btn('播放演示片段','clip','video','',id+':'+index)}</div>`:`<video controls preload="metadata" src="${src}"></video>`;
  if(k==='image'||!r.sample)content+=`<a download="${esc(id)}.${k==='image'?'png':'mp4'}" href="${src}" class="downloadLink">${icon('download',15)} 保存${k==='image'?'图片':'视频'}</a>`;
 }
 return `<article><div class="question">${esc(m.q)}</div><div class="replyBox">${content}${m.line?`<div class="trialStats">${r.sample?'模拟结果':m.line.duration+'ms'} · ${flatFee(k)?'1次':'输入 '+m.line.input+(k==='chat'?' / 输出 '+m.line.output:'')+' 词元'} · ¥${cash(m.line.amount,8)}</div>`:''}</div></article>`;
}
function afterPlay(){
 if(!$('#composer'))return;
 document.querySelectorAll('.thread').forEach(el=>el.scrollTop=studio.type==='chat'?el.scrollHeight:0);
 document.querySelectorAll('canvas[data-clip]').forEach(canvas=>drawScene(canvas,studio.threads[canvas.dataset.clip][canvas.dataset.turn].result,0));
 $('#composer').onsubmit=async e=>{
  e.preventDefault();
  if(studio.busy||!studio.draft.trim())return;
  const state=studio,q=state.draft.trim();
  const data={q,...(state.type==='chat'?{web:state.web,thinking:state.thinking==='auto'?null:state.thinking==='on'}:{}),docs:state.docs,size:state.size,seconds:state.seconds,temperature:state.temperature,limit:state.limit,top:state.top};
  const runs=state.selected.map(job=>{
   const thread=state.threads[job]??=[];
   const history=state.type==='chat'?thread.filter(m=>m.result?.content).slice(-10).flatMap(m=>[{role:'user',content:m.q},{role:'assistant',content:m.result.content.slice(0,32000)}]):[];
   const msg={q,pending:true};if(state.type!=='chat')thread.length=0;
   thread.push(msg);if(thread.length>20)thread.shift();return {job,history,msg};
  });
  if(state.type==='chat')state.draft='';
  state.busy=true;renderContent();
  const repaint=()=>{if(S&&state===studio&&page==='play')renderContent()};
  await Promise.all(runs.map(async({job,history,msg})=>{
   try{
    const a=await api('trial',{...data,job,history});
    Object.assign(msg,a);
    if(state===studio&&S&&!S.ledger.some(l=>l.id===a.line.id))S.ledger.unshift(a.line);
   }catch(err){msg.error=err.message}
   finally{msg.pending=false;repaint()}
  }));
  state.busy=false;repaint();
  if(state===studio&&page==='play')$('#query')?.focus();
 };
}
document.addEventListener('keydown',e=>{
 if(e.target.closest('#composer')&&e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&(studio.type==='chat'||e.ctrlKey||e.metaKey)){
  e.preventDefault();$('#composer').requestSubmit();
 }
});
document.addEventListener('input',e=>{
 if(!studio||!e.target.closest('#composer'))return;
 const k=e.target.id,v=e.target.value;
 if(k==='query')studio.draft=v;
 if(k==='documents')studio.docs=v;
 if(k==='size')studio.size=v;
 if(['top','seconds','limit'].includes(k))studio[k]=+v;
 if(k==='temp'){$('#temperature').textContent=v;studio.temperature=+v}
});
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='playTenant'){resetLab(studio.type);studio.tenant=t.value;renderContent()}
 if(t.dataset.comparison!=null){studio.selected[+t.dataset.comparison]=t.value;renderContent()}
 if(t.id==='topCluster'){topCluster=t.value;renderContent()}
 if(t.id==='nodeCondition'){nodeCondition=t.value;renderContent()}
 if(t.id==='cardRange')deviceView(t.dataset.node,+t.value);
 if(t.id==='metricGroup'){metricGroup=t.value;renderContent()}
});
// The offline player is a procedural test pattern, independent of the user's prompt.
function drawScene(canvas,result,t){
 const [w,h]=result.size.split('x').map(Number);
 if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
 const ctx=canvas.getContext('2d'),seed=result.seed,blue=seed%7<=3;
 const grad=ctx.createLinearGradient(0,0,0,h);const phase=t*Math.PI;
 const sky=blue?['#133e73','#87bede','#ffd19d','#82c7de','#0b3959']:['#482d83','#e98785','#ffce91','#ca90aa','#412456'];
 [0,.31,.57,.61,1].forEach((stop,i)=>grad.addColorStop(stop,sky[i]));ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
 const sunX=w*(.34+seed%35/100+.06*t),sunY=h*(.43-t*.16),r=Math.min(w,h)*.072;
 ctx.shadowBlur=r;ctx.shadowColor='#fff5b4';ctx.fillStyle='#fff6cc';ctx.beginPath();ctx.arc(sunX,sunY,r,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
 const palette=blue?['#8daabb','#59859d','#2d688a','#1b4967','#0b3048']:['#c28196','#975078','#673b6d','#462d54','#281d42'];
 const water=h*.61;
 for(let layer=0;layer<5;layer++){
  ctx.fillStyle=palette[layer];ctx.beginPath();ctx.moveTo(0,water);
  for(let i=0;i<=w;i+=2){
   const x=i/w+t*(layer+1)*.015;
   const height=.04+.36*(Math.abs(x-.52)*1.9)**1.3+.045*Math.sin(17*x+seed+layer*17)+.023*Math.sin(48*x+layer*13)+.012*Math.sin(121*x+layer)+.005*Math.sin(324*x);
   ctx.lineTo(i,Math.min(water,water-(height-.046*layer)*h));
  }
  ctx.lineTo(w,water);ctx.closePath();ctx.fill();
 }
 ctx.save();ctx.translate(0,water*2);ctx.scale(1,-1);ctx.globalAlpha=.52;
 ctx.drawImage(canvas,0,0,w,water,0,0,w,water);ctx.restore();
 for(let i=0;i<600;i++){
  const p=(i*.0163)%1,y=water+(h-water)*p,x=((i*.618)%1)*w;
  ctx.fillStyle=Math.abs(x-sunX)<w*.07&&i%2?'#ffdc9b99':'#ffffff26';
  ctx.fillRect(x+Math.sin(phase*4+i)*w*.012,y,w*(.006+.025*p),1+2*p);
 }
}
function sampleArt(r){
 if(!r.png){
  const canvas=document.createElement('canvas');drawScene(canvas,r,.65);r.png=canvas.toDataURL();
 }
 return r.png;
}
function playClip(key){
 const [job,index]=key.split(':'),r=studio.threads[job][+index].result;
 const canvas=document.querySelector('canvas[data-clip="'+job+'"][data-turn="'+index+'"]');
 if(!canvas)return;
 const start=performance.now();canvas.run=start;
 const button=canvas.nextElementSibling;button.disabled=true;
 const frame=now=>{
  if(!canvas.isConnected||canvas.run!==start)return;
  const t=Math.min(1,(now-start)/(1000*r.seconds));drawScene(canvas,r,t);
  button.textContent=t===1?'重新播放':(t*r.seconds).toFixed(1)+' / '+r.seconds+'秒';
  if(t<1)requestAnimationFrame(frame);else button.disabled=false;
 };requestAnimationFrame(frame);
}
const extraActions={
 tryJob:id=>{const j=row(allModels(),id);resetLab(j.task||'chat',j);go('play')},
 playType:k=>{if(studio.type===k)return;const tenant=studio.tenant;resetLab(k);studio.tenant=tenant;renderContent()},
 compare:()=>{const j=trialModels().find(j=>!studio.selected.includes(j.id));if(j&&studio.selected.length<3){studio.selected.push(j.id);renderContent()}},
 removeCompare:id=>{if(!studio.busy&&studio.selected.length>1){studio.selected=studio.selected.filter(x=>x!==id);renderContent()}},
 freshPlay:()=>{if(studio.busy)return toast('请等待本轮测试完成');studio.draft=studio.docs='';studio.threads={};renderContent()},
 prompt:()=>{studio.draft=kinds[studio.type].example;
  if(studio.type==='rerank')studio.docs='在容器实例中申请GPU开发环境，选择镜像及卡型。\n管理员可以查看租户的整体账单。\n本平台通过JupyterLab提供在线开发环境。';
  renderContent();$('#query').focus()},
 clip:playClip,
 openCard:id=>{const [node,index]=id.split(':');deviceView(node,+index)},
 expandNode:id=>{modal.close();deviceView(id)},
 refreshCard:async id=>{const [node,index]=id.split(':');await reload(false);deviceView(node,+index)},
 dateSpan:d=>{billFilter.from=stamp(Date.now()-(Number(d)-1)*86400000).slice(0,10);billFilter.to=nowDay();pageIndex=1;renderContent()},
 meter:k=>{meter=k;renderContent()},
 pickModel:id=>{billFilter.job=id;pageIndex=1;renderContent()},
 topReset:()=>{topCluster='';nodeCondition='';keyword='';renderContent()}
};
let topCluster='',nodeCondition='',meter='amount',metricGroup='model';
const nodeState=n=>!n.seen&&!n.sim?'wait':!n.online?'offline':n.drain?'paused':'online';
const loadColor=v=>v==null?'#ced6e2':v>=85?'#f59c42':v>=60?'#0b887e':v>=30?'#2ac2ad':'#a8e4d6';
const shortGPU=(m='')=>m.replaceAll('NVIDIA ','');
function devices(n,start=0,limit=24,getPeers=reservedAt){
 if(n.kind==='Kubernetes'&&!n.sim&&!n.cards?.length)return [];
 const clamp=v=>Math.min(100,Math.max(0,v));
 return Array.from({length:Math.min(Math.max(n.count-start,0),limit)},(_,offset)=>{
  const i=start+offset;
  const active=n.online,peers=getPeers(n,i);
  const mock={index:i,model:n.model,total:n.vram*1024,partitions:[]};
  if(n.sim&&n.kind==='Kubernetes'){mock.member=n.name;mock.local=i}
  if(n.sim&&active){
   const idle=page==='topology'&&mapType==='fleet'&&!peers.length;
   const util=idle?0:clamp(n.util+((i*17+n.name.length*3)%31)-15);
   const mem=idle?0:clamp(n.mem+((i*23+n.name.length)%29)-14);
   Object.assign(mock,{util,mem,used:Math.round(mem*mock.total/100),temp:Math.round(31+util*.47),power:Math.round(50+util*2.85)});
  }
  const card={...(n.cards?.[i]||mock),peers};
  if(!active)Object.assign(card,{util:null,mem:null,used:null,temp:null,power:null});
  return card;
 });
}
function treePage(){
 const nodes=scoped(S.nodes),clusters=scoped(S.clusters).slice();
 if(nodes.some(n=>!n.cluster))clusters.push({name:'未分配节点',id:'none',type:'未分组'});
 const rows=clusters.filter(c=>!topCluster||c.id===topCluster).map(c=>{
  const list=nodes.filter(n=>(n.cluster||'none')===c.id&&(!nodeCondition||nodeCondition===nodeState(n))&&match(n.name,n.host,n.model,c.name));
  if(!list.length)return '';
  const tg=c.id==='none'?'':tenantName(c.tenant);
  return `<div class="branch"><div class="branchLabel"><div class="branchIcon">${icon(c.type==='MaaS'?'model':'cluster',19)}</div><div><b>${esc(c.name)}</b><small>${tg}${tg?' · ':''}${list.length}节点</small></div></div><div class="leaves">${list.map(n=>{
    const cards=devices(n),util=n.online?n.util:null;
    return `<button class="leaf" data-do="nodeInfo" data-id="${n.id}">
    <div><b>${esc(n.name)}</b>${status(nodeState(n))}</div>
    <small>${esc(n.kind==='Kubernetes'?'K8s · 只读':shortGPU(n.model))} × ${n.count}</small>
    <div class="cardline">${cards.length?cards.slice(0,24).map(c=>`<i style="background:${loadColor(c.util)}" title="GPU ${c.index} · ${statNum(c.util,'%')}"></i>`).join(''):'<i style="background:#dbe1ed"></i>'}<strong>${statNum(util,'%')}</strong></div></button>`
  }).join('')}</div></div>`;
 }).join('');
 return panel('',`<div class="filters">${tools('搜索节点、集群、卡型')}<select id="topCluster" aria-label="集群">${options([['','全部集群'],...pairs(clusters)],topCluster)}</select><select id="nodeCondition" aria-label="节点状态">${options([['','全部状态'],['online','在线'],['offline','离线'],['paused','暂停调度'],['wait','待接入']],nodeCondition)}</select>${link('重置','topReset')}
 <span class="hint">${S.demo?'模拟数据':'心跳上报'} · 节点内色块对应单卡利用率</span></div>
 <div class="mapTitle"><b>${icon('topology',20)} 集群与节点分布</b><div class="colorKey">${[[1,'<30%'],[35,'30–59%'],[60,'60–84%'],[85,'≥85%'],[null,'无数据']].map(([v,label])=>`<span><i style="background:${loadColor(v)}"></i>${esc(label)}</span>`).join('')}</div></div>
 <div class="network">${rows?`<div class="rootTag">${icon('node',16)}UniGPU-Hub管理面</div><div class="branches">${rows}</div>`:blank('没有符合条件的节点')}</div>`);
}
function smallTrend(n,card){
 const metric=card.index;
 let points=S.series.filter(x=>x.node===n.id&&x.time>Date.now()-3600000&&x.cards?.[metric]&&(!card.member||x.cards[metric][2]===card.member&&x.cards[metric][3]===card.local)).map(x=>x.cards[metric]);
 if(n.sim&&n.online)points=Array.from({length:12},(_,i)=>[card.util,card.mem].map((v,k)=>Math.max(0,Math.min(100,Math.round(v+(k?9:16)*Math.sin(i*1.34+metric+k))))));
 if(n.online&&(card.util!=null||card.mem!=null))points.push([card.util,card.mem]);
 if(points.length<2)return note('最近1小时暂无足够的单卡采样数据。');
 const draw=k=>{
  let path='',start=true;
  points.forEach((x,i)=>{if(x[k]==null){start=true;return}path+=(start?'M':'L')+(100*i/(points.length-1))+','+(100-x[k])+' ';start=false});
  return `<path d="${path}" vector-effect="non-scaling-stroke" stroke="${colors[k]}" stroke-linejoin="round" fill="none" stroke-width="2.1"/>`;
 };
 return `<div class="cardTrend"><div>最近1小时${n.sim?' · 模拟':''}<span class="legend"><span><i></i>利用率</span><span><i></i>显存</span></span></div><svg viewBox="0 0 100 100" preserveAspectRatio="none">${draw(0)+draw(1)}</svg><small>0% – 100%　·　${points.length}个采样点</small></div>`;
}
const pctBar=(label,v,color)=>`<div class="pctLabel">${label}<b>${statNum(v,'%')}</b></div><div class="meter"><i style="background:${color};width:${v??0}%"></i></div>`;
function deviceView(id,index=0){
 const n=row(S.nodes,id);
 if(!n.id)return modal.close();
 if(!n.count||n.kind==='Kubernetes'&&!n.sim&&!n.cards?.length)return nodeSettings(id);
 index=index>=0&&index<n.count?index:0;
 const pages=[];
 for(let start=0;start<n.count;){
  const member=n.cards?.[start]?.member;
  let end=start+1;
  while(end<n.count&&end-start<16&&n.cards?.[end]?.member===member)end++;
  const first=n.cards?.[start]?.local??start,last=n.cards?.[end-1]?.local??end-1;
  pages.push([start,(member?member+' · ':'')+'GPU '+first+(last>first?' – '+last:''),end-start]);
  start=end;
 }
 const [start,,count]=pages.find(([s,,num])=>index>=s&&index<s+num);
 const cards=devices(n,start,count),c=cards[index-start];
 const picker=pages.length>1?`<select id="cardRange" aria-label="选择节点与卡号" data-node="${esc(id)}">${options(pages,start)}</select>`:'';
 const grid=cards.map(d=>`<button class="unit ${d.index===c.index?'focused':''}" data-do="openCard" data-id="${id}:${d.index}">
  <div><b>${icon('chip',17)} GPU ${d.local??d.index}</b>${d.member?tag(d.member):tag(d.mig||d.peers.some(j=>j.mode==='vgpu')?'vGPU':!n.online?'离线':d.peers.length?'已分配':'未分配',d.peers.length?'blue':'')}</div>
  ${pctBar('GPU利用率',d.util,colors[0])}${pctBar('显存使用率',d.mem,colors[1])}
  <div class="sensor"><span>${statNum(d.temp,'°C')}</span><span>${statNum(d.power,'W')}</span><span>${d.total?fmt(d.total/1024)+'GB':'—'}</span></div>
 </button>`).join('');
 const jobs=c.peers.map(j=>`<div>${link(esc(j.name),'jobInfo',j.id)} ${j.pd?(j.slots.indexOf(c.index)<j.pd.prefill?'Prefill':'Decode'):j.partition||j.slice?gpuText(j):'整卡'}　${status(j.status)}</div>`).join('');
 const parts=c.plan?'可按预设创建MIG分区 · '+esc(c.plan):c.partitions?.length?`<div class="partitionList">${c.partitions.map(p=>tag('MIG '+p.part+' · '+esc(p.profile)+(c.peers.some(x=>x.partition?.uuid===p.uuid)?' 已分配':' 空闲'))).join('')}</div>`:'';
 const info=`<div class="deviceHeader">${status(nodeState(n))}<span>${esc(n.host)}　·　${modelName(n.cluster)}　·　${esc(n.model)} × ${n.count}</span>${picker}<div>${link('节点信息','nodeSettings',id)}${ib('refresh','refreshCard','刷新单卡数据',id+':'+index)}</div></div>
 ${!n.online?note('节点已离线，当前不显示实时读数。'):!n.sim&&!n.cards?.length?note('未采集到单卡指标，请检查Agent版本和设备驱动。'):''}
 <div class="deviceGrid">${grid}</div>
 <div class="deviceBottom"><div><h3>${c.member?esc(c.member)+' · ':''}GPU ${c.local??c.index}　${esc(c.model)}</h3><p>已用显存　${c.used==null||!c.total?'未采集':fmt(c.used/1024)+' / '+fmt(c.total/1024)+'GB'}　·　${c.temp==null?'温度未采集':c.temp+'°C'}　·　${statNum(c.power,'W')}</p>
 ${n.kind==='Kubernetes'?'<small>Kubernetes只读采集</small>':jobs||'<small>该卡暂无平台分配的工作负载</small>'}${parts}</div>${smallTrend(n,c)}</div>
 <small>${n.sim?'演示环境 · 指标为模拟数据':n.seen?'最近上报 '+stamp(n.seen)+' · “—”表示该项未采集':'等待首次心跳'}　·　点击卡片查看负载与近1小时趋势</small>`;
 pop(n.name+' · 单卡监控',info,null,'',true);
 modal.classList.add('deviceModal');
}
function compactValue(v){
 return Math.abs(v)>=1e8?fmt(v/1e8)+'亿':Math.abs(v)>=1e4?fmt(v/1e4)+'万':fmt(v);
}
function billCharts(rows){
 const units={amount:'费用',requests:'请求次数',input:'输入词元',output:'输出词元'};
 const viewValue=v=>meter==='amount'?'¥'+cash(v,v<1000000?8:2):fmt(v);
 const labelValue=v=>v===0?'0':meter==='amount'?'¥'+(v<1e6?(v/1e8).toFixed(v<1000?8:5):v<1e8?(v/1e8).toFixed(2):compactValue(v/1e8)):compactValue(v);
 const pills=`<div class="seg">${Object.entries(units).map(([k,v])=>btn(v,'meter','',meter===k?'chosen':'',k)).join('')}</div>`;
 const select=`<select aria-label="排名维度" id="metricGroup">${options([['model','按服务'],['tenant','按租户'],['task','按模型类型']],metricGroup)}</select>`;
 const groups=new Map(),series=new Map(),total=sum(rows,x=>x[meter]);
 let first=Infinity,last=-Infinity;
 for(const r of rows){first=Math.min(first,r.time);last=Math.max(last,r.time)}
 const byHour=rows.length&&stamp(first).slice(0,10)===stamp(last).slice(0,10);
 const byMonth=last-first>86400000*31;
 const len=byHour?13:byMonth?7:10;
 const timeKey=t=>stamp(t).slice(0,len);
 for(const r of rows){
  const k=timeKey(r.time),name=metricGroup==='model'?r.job:metricGroup==='tenant'?r.tenant:r.task||'chat';
  series.set(k,(series.get(k)||0)+r[meter]);
  if(!groups.has(name))groups.set(name,{name:metricGroup==='model'?r.model:metricGroup==='tenant'?row(S.tenants,name).name:kinds[name]?.name||name,n:0,id:name});
  groups.get(name).n+=r[meter];
 }
 if(rows.length&&!byMonth){
  const step=byHour?3600000:86400000;
  const begin=Date.parse(stamp(first).slice(0,10)+'T00:00:00+08:00');
  const end=byHour?begin+23*step:last;
  for(let t=begin;t<=end;t+=step)if(!series.has(timeKey(t)))series.set(timeKey(t),0);
 }
 const sorted=[...series].sort((a,b)=>a[0].localeCompare(b[0])),peak=Math.max(1,Math.ceil(Math.max(0,...series.values())/4))*4,skip=Math.ceil(sorted.length/9);
 const trend=sorted.length?`<div class="meterChart">
 ${[0,25,50,75,100].map(t=>`<div class="gridline" style="bottom:${t}%"><span>${labelValue(peak*t/100)}</span></div>`).join('')}
 ${sorted.map(([t,n],i)=>`<div class="barItem" tabindex="0"><i style="height:${n/peak*100}%"></i><small>${i%skip?'':byHour?t.slice(-2)+':00':byMonth?t.slice(2):t.slice(5)}</small><b>${t}${byHour?':00':''}　${viewValue(n)}</b></div>`).join('')}</div>`:blank('所选时段暂无用量');
 const ranked=[...groups.values()].sort((a,b)=>b.n-a.n).slice(0,5);
 const leaders=ranked.length?`<div class="leaders">${ranked.map((g,i)=>`<div><span><i style="background:${colors[i]}"></i>${metricGroup==='model'?link(esc(g.name),'pickModel',g.id):esc(g.name)}<b>${viewValue(g.n)}</b><small>${total?fmt(g.n/total*100):0}%</small></span><div class="meter"><i style="background:${colors[i]};width:${total?g.n/total*100:0}%"></i></div></div>`).join('')}</div>`:blank();
 return `<div class="billingViz">${panel(units[meter]+'趋势',trend,pills)}${panel(units[meter]+'排行',leaders,select)}</div>`;
}
