import {version} from './version.mjs';
import {check,num,hash} from './data.mjs';
import {repoIdentity,repoManifest} from './repository.mjs';

const base='https://modelscope.cn';
const encodePath=p=>p.split('/').map(encodeURIComponent).join('/');
const trusted=url=>url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&
 (/^(?:[\w-]+\.)*modelscope\.(cn|ai)$/i.test(url.hostname)||/^(?:[\w-]+\.)+oss-[\w-]+\.aliyuncs\.com$/i.test(url.hostname));
function message(status){
 return status===401||status===403?'ModelScope拒绝访问，请核对模型授权和管理端UNIGPU_MODELSCOPE_TOKEN':
  status===404?'ModelScope找不到该模型、版本或文件':status===429?'ModelScope请求过于频繁，请稍后重试':'ModelScope请求失败，HTTP '+status;
}
export function scopeClient(env,limit,request=fetch){
 const token=String(env.UNIGPU_MODELSCOPE_TOKEN||env.MODELSCOPE_API_TOKEN||env.MODELSCOPE_API_KEY||'').trim();
 async function get(url,signal,binary=false,start=0){
  for(let n=0;n<=5;n++){
   check(trusted(url),'已拒绝未授权的ModelScope重定向',502);
   const headers={'user-agent':'UniGPU-Hub/'+version,'accept-encoding':'identity',accept:binary?'*/*':'application/json'};
   if(start)headers.range=`bytes=${start}-`;
   if(token&&[base,'https://www.modelscope.cn'].includes(url.origin))headers.authorization='Bearer '+token;
   let r;
   try{r=await request(url,{signal,headers,redirect:'manual'})}
   catch{check(false,'无法连接ModelScope，请检查管理端网络、域名解析和访问权限',502)}
   if(r.status===200||start&&r.status===206)return r;
   await r.body?.cancel();
   if([301,302,303,307,308].includes(r.status)&&r.headers.get('location')){
    url=new URL(r.headers.get('location'),url);continue;
   }
   check(false,message(r.status),502);
  }
  check(false,'ModelScope重定向次数过多',502);
 }
 async function json(path,params){
  const url=new URL(path,base);url.search=new URLSearchParams(params);
  const r=await get(url,AbortSignal.timeout(25000));
  const chunks=[];let size=0;
  for await(const c of r.body){
   size+=c.length;check(size<=16*1024*1024,'ModelScope元数据过大，请缩小查询范围',502);chunks.push(c);
  }
  let out;
  try{out=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{check(false,'ModelScope没有返回有效的JSON，请检查网络和访问令牌',502)}
  check(out&&out.Success!==false&&out.success!==false&&(out.Data||out.data),message(Number(out?.Code||out?.code||502)),502);
  return out.Data||out.data;
 }
 async function catalog(b){
  const search=String(b.search||'').trim(),page=num(b.page||1,1,10000);
  check(search.length<=120,'搜索词过长');
  const params={page_number:page,page_size:8,sort:b.sort==='last_modified'?'last_modified':'downloads'};
  if(search)params.search=search;
  const data=await json('/openapi/v1/models',params);
  const items=data.models||data.Models;
  check(Array.isArray(items),'无法识别ModelScope列表，仍可按完整模型ID同步',502);
  const models=[];
  for(const item of items){
   const model=item.id||item.model_id||item.Path;
   if(typeof model!=='string'||!/^[\w][\w.-]*\/[\w][\w.-]*$/.test(model))continue;
   const tags=[item.tasks,item.task,item.model_type].flat().filter(x=>typeof x==='string').map(x=>x.slice(0,48)).slice(0,3);
   const text=(model+' '+tags.join(' ')).toLowerCase();
   const task=/rerank|re-rank|text-ranking/.test(text)?'rerank':/embedding|feature-extraction|sentence-similarity/.test(text)?'embedding':/text-to-image/.test(text)?'image':/text-to-video/.test(text)?'video':'chat';
   models.push({model,task,tags,downloads:Number.isFinite(+item.downloads)?+item.downloads:null,
    license:typeof item.license==='string'?item.license.slice(0,70):''});
  }
  check(!items.length||models.length,'无法识别ModelScope模型ID，请通过完整ID导入',502);
  return {models,total:Number(data.total_count??data.TotalCount)||models.length,page};
 }
 async function preview(b){
  const ref=repoIdentity(b);
  const data=await json('/api/v1/models/'+encodePath(ref.model)+'/repo/files',{Recursive:'true',Revision:ref.revision});
  const files=data.Files||data.files;
  check(Array.isArray(files),'没有取得ModelScope文件清单',502);
  const entries=files.filter(f=>!['tree','dir','directory'].includes(String(f.Type||f.type).toLowerCase())).map(f=>{
   const sha=String(f.Sha256||f.SHA256||f.sha256||'').replace(/^sha256:/i,'');
   return {path:f.Path||f.path,size:f.Size??f.size,sha256:sha||undefined};
  });
  const spec=repoManifest(entries,limit);
  return {...ref,...spec,fingerprint:hash(JSON.stringify([ref,spec.files]))};
 }
 async function file(r,f,signal,start=0){
  const url=new URL('/models/'+encodePath(r.model)+'/resolve/'+encodeURIComponent(r.revision)+'/'+encodePath(f.path),base);
  const res=await get(url,signal,true,start);
  const offset=res.status===206?start:0;
  if(offset&&res.headers.get('content-range')!=='bytes '+start+'-'+(f.size-1)+'/'+f.size){
   await res.body?.cancel();check(false,'ModelScope返回的续传区间不匹配',502);
  }
  if(/text\/html/i.test(res.headers.get('content-type')||'')||res.headers.has('content-length')&&Number(res.headers.get('content-length'))!==f.size-offset){
   await res.body?.cancel();check(false,'文件内容或长度与清单不符，请检查版本与权限',502);
  }
  return start?{body:res.body,offset}:res.body;
 }
 return {catalog,preview,file};
}
