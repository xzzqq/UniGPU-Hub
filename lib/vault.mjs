import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {check} from './data.mjs';
import {cloudBase} from './external.mjs';

export function externalVault(dir,memory,env,catalog){
 let root;
 function master(create){
  if(root)return root;
  if(env.UNIGPU_MASTER_KEY){
    check(/^[a-f0-9]{64}$/i.test(env.UNIGPU_MASTER_KEY),'UNIGPU_MASTER_KEY应为64个十六进制字符',500);
    return root=Buffer.from(env.UNIGPU_MASTER_KEY,'hex');
  }
  if(memory)return root=randomBytes(32);
  const file=join(dir,'external.key');
  let buf;
  try{buf=readFileSync(file)}catch(e){
    check(create&&e.code==='ENOENT','请检查或恢复数据目录中的external.key',503);
    buf=randomBytes(32);
    writeFileSync(file,buf,{flag:'wx',mode:0o600});
  }
  check(buf.length===32,'外部模型凭据主密钥异常',503);
  return root=buf;
 }
 const aad=j=>Buffer.from(JSON.stringify([j.id,j.tenant,j.provider,j.baseURL]));
 function seal(j,key){
   const iv=randomBytes(12);
   const cipher=createCipheriv('aes-256-gcm',master(true),iv);
   cipher.setAAD(aad(j));
   return Buffer.concat([iv,cipher.update(key,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
 }
 function access(j){
   const base=cloudBase(catalog,j.provider,j.base,j.workspace);
   check(base===j.baseURL,'外部地址已更改，请重新配置模型',409);
   try{
     const raw=Buffer.from(j.credential,'base64');
     const decipher=createDecipheriv('aes-256-gcm',master(false),raw.subarray(0,12));
     decipher.setAAD(aad(j));
     decipher.setAuthTag(raw.subarray(-16));
     const secret=Buffer.concat([decipher.update(raw.subarray(12,-16)),decipher.final()]).toString('utf8');
     return {url:new URL(base+'/chat/completions'),secret};
   }catch{check(false,'无法读取外部凭据，请检查主密钥或重新填写API Key',503)}
 }
 return {seal,access};
}
