import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,unlink,stat,open} from 'node:fs/promises';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {check,hash,same,id} from './data.mjs';

export function archivePath(dir,key){
 check(/^[a-f0-9]{16}$/.test(key),'无效的归档编号');
 return join(dir,'engines',key+'.tar');
}
export async function storeArchive(stream,path,expected){
 let bytes=0;
 const h=createHash('sha256');
 const meter=new Transform({transform(chunk,_,done){
  bytes+=chunk.length;
  if(bytes>expected)return done(Object.assign(Error('归档超过所声明的长度'),{status:413}));
  h.update(chunk);done(null,chunk);
 }});
 const out=await open(path,'wx',0o600);
 try{
  await pipeline(stream,meter,out.createWriteStream());
  check(bytes===expected,'归档不完整，请重新上传');
  return {digest:'sha256:'+h.digest('hex'),bytes};
 }catch(err){
  await out.close().catch(()=>{});await unlink(path).catch(()=>{});
  throw err;
 }
}
// Inspect only the Docker manifest. Never extract archives on the controller.
async function verifyManifest(path,bytes,image){
 const tar=await open(path,'r');
 const message='需要docker save导出的单镜像、单标签、未压缩.tar归档';
 try{
  let offset=0,found=false;
  const header=Buffer.alloc(512);
  for(let i=0;offset+512<=bytes;i++){
   check(i<50000&& (await tar.read(header,0,512,offset)).bytesRead===512,message);
   if(header.every(byte=>byte===0))break;
   const name=header.toString('utf8',0,100).split('\0')[0].replace(/^\.\//,'');
   const size=header[124]===128?Number(header.readBigUInt64BE(128)):parseInt(header.toString('ascii',124,136).trim(),8);
   check(Number.isSafeInteger(size)&&size>=0&&offset+512+size<=bytes,message);
   const checksum=parseInt(header.toString('ascii',148,156).trim(),8);
   check(header.reduce((sum,v,i)=>sum+(i>=148&&i<156?32:v),0)===checksum,message);
   if(name==='manifest.json'){
    check(!found&&(header[156]===0||header[156]===48)&&size>0&&size<=4194304,message);
    const data=Buffer.alloc(size);
    check((await tar.read(data,0,size,offset+512)).bytesRead===size,message);
    let entries;
    try{entries=JSON.parse(data.toString('utf8'))}catch{check(false,message)}
    check(Array.isArray(entries)&&entries.length===1&&Array.isArray(entries[0]?.Layers)&&Array.isArray(entries[0].RepoTags)&&entries[0].RepoTags.length===1,message);
    check(entries[0].RepoTags[0]===image,'填写的镜像名称和标签与归档中的RepoTags不一致');
    found=true;
   }
   offset+=512+Math.ceil(size/512)*512;
  }
  check(found,message);
 }finally{await tar.close()}
}
export async function importArchive(req,dir,maxBytes,image,commit){
 check(req.headers['content-type']==='application/octet-stream','请上传Docker镜像归档',415);
 const bytes=Number(req.headers['content-length']);
 check(Number.isSafeInteger(bytes)&&bytes>=1024&&bytes%512===0,'请上传完整的docker save未压缩.tar文件');
 check(bytes<=maxBytes,'镜像超出管理端文件大小限制',413);
 const key=id(),path=archivePath(dir,key);
 await mkdir(join(dir,'engines'),{recursive:true,mode:0o700});
 const archive=await storeArchive(req,path,bytes);
 try{await verifyManifest(path,bytes,image);return commit({key,...archive})}
 catch(err){await unlink(path).catch(()=>{});throw err}
}
export async function sendArchive(s,dir,params,secret,res){
 const n=s.nodes.find(n=>n.id===params.get('node'));
 check(n&&!n.local&&!n.sim&&secret&&same(hash(secret),n.auth),'节点凭据错误',401);
 const e=s.engines?.find(e=>e.id===params.get('id')&&e.node===n.id&&e.tenant===n.tenant&&e.attempt===params.get('attempt'));
 check(e&&e.status==='pending'&&e.source==='upload','归档不存在或任务已结束',404);
 const path=archivePath(dir,e.id);
 check((await stat(path).catch(()=>null))?.size===e.bytes,'镜像归档丢失或损坏',410);
 res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':e.bytes});
 await pipeline(createReadStream(path),res);
}
export async function discardArchive(dir,key){
 try{await unlink(archivePath(dir,key))}catch(e){if(e.code!=='ENOENT')console.error('清理引擎归档失败',key,e.code)}
}
