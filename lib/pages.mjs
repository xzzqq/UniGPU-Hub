import {check,online,reserve} from './data.mjs';
import {inScope} from './control.mjs';

const hour=3600000;
function integer(p,key,fallback,max){
 const v=p.get(key)??String(fallback);
 check(/^[1-9]\d*$/.test(v)&&+v<=max,'分页参数超出范围');
 return +v;
}
function bounds(p,count){
 const limit=integer(p,'limit',15,100),page=Math.min(integer(p,'page',1,100000000),Math.max(1,Math.ceil(count/limit)));
 return {page,limit,count,offset:(page-1)*limit};
}
function tenantScope(u,p){
 const tenant=p.get('tenant')||u.tenant||'';
 check(['admin','user','operator'].includes(u.role)&&(u.role==='admin'||tenant&&tenant===u.tenant),'无权访问该租户',403);
 return tenant;
}
export function resources(s,u,p,usage){
 const tenant=tenantScope(u,p),kind=p.get('kind'),nodes=kind==='nodes';
 check(nodes||['model','lab','app'].includes(kind),'未知资源类型');
 const q=(p.get('q')||'').trim().toLowerCase(),state=p.get('state'),facet=p.get('facet');
 check(q.length<=256,'搜索内容过长');
 const include=x=>inScope(u,x)&&(!tenant||x.tenant===tenant);
 const nodeMap=new Map(s.nodes.filter(include).map(x=>[x.id,x]));
 const clusters=new Map(s.clusters.filter(include).map(x=>[x.id,x.name]));
 const stats={total:0,running:0,gpu:0,cpu:0,ram:0,requests:0,amount:0};
 const matches=[],ids=new Set(),allocated=new Map();
 const ready=x=>x.status==='running'&&(x.ranks||[x]).every(r=>{const n=nodeMap.get(r.node);return n&&n.tenant===x.tenant&&online(n)});
 for(const j of s.jobs){
  if(!include(j))continue;
  if(nodes){
   if(reserve(j))for(const r of j.ranks||[j])allocated.set(r.node,(allocated.get(r.node)||0)+(j.plan?.cards??j.gpu));
   continue;
  }
  if(j.kind!==kind)continue;
  ids.add(j.id);stats.total++;
  const running=ready(j);
  if(running)stats.running++;
  if(reserve(j)){stats.gpu+=j.gpu;stats.cpu+=j.cpu*(j.ranks?.length||1);stats.ram+=j.ram*(j.ranks?.length||1)}
  const label=j.status==='running'&&!running?(j.ranks?'pending':'offline'):j.status;
  if(state&&state!==label||facet&&j.cluster!==facet)continue;
  const host=nodeMap.get(j.node)?.name;
  if(q&&![j.name,j.model,j.image,j.engineName,host].join(' ').toLowerCase().includes(q))continue;
  matches.push({row:j,label,host});
 }
 if(nodes)for(const n of nodeMap.values()){
  const label=!n.seen&&!n.sim?'wait':!online(n)?'offline':n.drain?'paused':'online';
  if(state&&state!==label||facet&&n.kind!==facet)continue;
  if(q&&![n.name,n.host,n.model,clusters.get(n.cluster)].join(' ').toLowerCase().includes(q))continue;
  matches.push({row:n,label});
 }
 if(kind==='model'){
  const midnight=Math.floor((Date.now()+8*hour)/(24*hour))*24*hour-8*hour;
  for(const x of usage)if(x.time>=midnight&&ids.has(x.job)){stats.requests+=x.requests;stats.amount+=x.amount}
 }
 const b=bounds(p,matches.length);
 const rows=matches.slice(b.offset,b.offset+b.limit).map(({row,label,host})=>{
  if(nodes){
   const {id,name,tenant,cluster,kind,model,count,local,runtime,drain,sim,seen,util}=row;
   return {id,name,tenant,cluster,kind,model,count,local,runtime,drain,sim,seen,util,host:row.host,online:online(row),allocated:allocated.get(id)||0};
  }
  const {secret,diagnostic,params,...item}=row;
  return {...item,host,resourceState:label,available:label==='running'};
 });
 return {...b,rows,stats};
}

const fields=['amount','requests','input','output'];
const sums=fields.map(f=>'sum('+f+') AS '+f).join(',');
const dimensions='tenant,user,job,model,task,routeId,time';
const values=['user','job','model','task','routeId'].map(k=>"coalesce(json_extract(content,'$."+k+"'),'')").join(',');
const metrics=fields.map(k=>"coalesce(json_extract(content,'$."+k+"'),0)").join(',');
const projection='tenant,'+values+',time/3600000*3600000,'+metrics;
const merge=fields.map(f=>f+'='+f+'+excluded.'+f).join(',');
function filters(u,p){
 const tenant=tenantScope(u,p),args=[],conditions=[];
 const add=(expr,v)=>{conditions.push(expr);args.push(v)};
 if(tenant)add('tenant=?',tenant);
 if(u.role==='user')add('user=?',u.id);
 const base=conditions.length?' WHERE '+conditions.join(' AND '):'',baseArgs=[...args];
 if(p.get('job'))add('job=?',p.get('job'));
 for(const key of ['from','to']){
  const day=p.get(key);
  if(!day)continue;
  const time=Date.parse(day+'T00:00:00+08:00');
  check(/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(time)&&new Date(time+8*hour).toISOString().slice(0,10)===day,'日期无效');
  add(key==='from'?'time>=?':'time<?',time+(key==='to'?24*hour:0));
 }
 check(!p.get('from')||!p.get('to')||p.get('from')<=p.get('to'),'结束日期不能早于开始日期');
 const where=conditions.length?' WHERE '+conditions.join(' AND '):'';
 return {where,base,args,baseArgs,detail:where.replace(/\b(user|job)=/g,"json_extract(content,'$.$1')=")};
}

export function billingStore(db){
 // Detail and rollups commit in the same SQLite statement. Rebuild on upgrade once.
 db.exec(`CREATE INDEX IF NOT EXISTS ledger_time ON ledger(time);
 CREATE INDEX IF NOT EXISTS ledger_caller ON ledger(tenant,json_extract(content,'$.user'),time);
 CREATE INDEX IF NOT EXISTS ledger_job ON ledger(tenant,json_extract(content,'$.job'),time);`);
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='usage_hour'").get()){
  db.exec(`BEGIN IMMEDIATE;
  CREATE TABLE usage_hour(tenant TEXT,user TEXT,job TEXT,model TEXT,task TEXT,routeId TEXT,time INTEGER,amount INTEGER,requests INTEGER,input INTEGER,output INTEGER,lines INTEGER,PRIMARY KEY(${dimensions})) WITHOUT ROWID;
  CREATE INDEX usage_hour_time ON usage_hour(time);
  INSERT INTO usage_hour SELECT ${projection},1 FROM ledger WHERE 1 ON CONFLICT DO UPDATE SET ${merge},lines=lines+1;
  CREATE TRIGGER ledger_rollup AFTER INSERT ON ledger BEGIN
    INSERT INTO usage_hour SELECT ${projection},1 FROM (SELECT NEW.tenant tenant,NEW.content content,NEW.time time) WHERE 1
      ON CONFLICT DO UPDATE SET ${merge},lines=lines+1;
  END;
  COMMIT;`);
 }
 function summary(u,recent=false){
  if(!['admin','user','operator'].includes(u.role))return [];
  const {where,args}=filters(u,new URLSearchParams());
  const begin=(Math.floor(Date.now()/hour)-23)*hour;
  const recentWhere=recent?(where?' AND ':' WHERE ')+'time>=?':'';
  if(recent)args.push(begin);
  return db.prepare(`SELECT tenant,job,model,routeId,CASE WHEN time>=? THEN time ELSE 0 END bucket,${sums}
    FROM usage_hour${where}${recentWhere} GROUP BY tenant,job,model,routeId,bucket`).all(begin,...args)
    .map(({bucket,...r})=>({...r,time:bucket,user:u.id}));
 }
 function latency(u){
  if(!['admin','operator'].includes(u.role))return [];
  const {detail,args}=filters(u,new URLSearchParams());
  const samples=db.prepare(`SELECT tenant,json_extract(content,'$.routeId') route,json_extract(content,'$.ttft') ms
    FROM ledger${detail}${detail?' AND':' WHERE'} time>=? AND json_type(content,'$.ttft') IN ('real','integer') ORDER BY ms`);
  const groups=new Map();
  for(const r of samples.iterate(...args,(Math.floor(Date.now()/hour)-23)*hour)){
   if(!r.route)continue;
   for(const key of ['*',r.tenant,r.route]){
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r.ms);
   }
  }
  return [...groups].map(([id,a])=>({id,count:a.length,values:[.5,.95,.99].map(p=>a[Math.ceil(a.length*p)-1])}));
 }
 function page(u,p){
  const {args,where,base,baseArgs,detail}=filters(u,p);
  const models=db.prepare('SELECT job,model FROM usage_hour'+base+' GROUP BY job,model ORDER BY model').all(...baseArgs).map(r=>[r.job,r.model]);
  const {n,start,end}=db.prepare('SELECT sum(lines) n,min(time) start,max(time) end FROM usage_hour'+where).get(...args);
  const b=bounds(p,n||0);
  const bucket=end-start>31*24*hour?"strftime('%Y-%m',time/1000,'unixepoch','+8 hours')":Math.floor((start+8*hour)/(24*hour))===Math.floor((end+8*hour)/(24*hour))?'time':'(time+28800000)/86400000';
  const chart=db.prepare(`SELECT tenant,job,model,task,min(time) time,${sums},${bucket} bucket FROM usage_hour${where} GROUP BY tenant,job,model,task,bucket ORDER BY time`).all(...args);
  const rows=db.prepare('SELECT content FROM ledger'+detail+' ORDER BY time DESC,rowid DESC LIMIT ? OFFSET ?').all(...args,b.limit,b.offset).map(r=>JSON.parse(r.content));
  return {...b,rows,models,chart};
 }
 // Keep a stable boundary without holding a read transaction across network waits.
 function exportRows(u,p){
  if(!['admin','user','operator'].includes(u.role)||u.role!=='admin'&&p.get('tenant')&&p.get('tenant')!==u.tenant)
   return {count:0,batches:[]};
  const {args,detail}=filters(u,p);
  const {count,last}=db.prepare('SELECT count(*) count,max(rowid) last FROM ledger'+detail).get(...args);
  function* batches(){
   if(!count)return;
   let time=Number.MAX_SAFE_INTEGER,cursor=last;
   const read=db.prepare('SELECT time,rowid,content FROM ledger'+detail+(detail?' AND ':' WHERE ')+
    'rowid<=? AND (time,rowid)<(?,?) ORDER BY time DESC,rowid DESC LIMIT 256');
   for(;;){
    const rows=read.all(...args,last,time,cursor);
    if(!rows.length)return;
    yield rows.map(r=>JSON.parse(r.content));
    time=rows.at(-1).time;cursor=rows.at(-1).rowid;
    if(rows.length<256)return;
   }
  }
  return {count,batches:batches()};
 }
 return {summary,latency,page,exportRows};
}
