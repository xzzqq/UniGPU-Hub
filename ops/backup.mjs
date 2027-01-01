import {DatabaseSync,backup} from 'node:sqlite';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync,mkdtempSync,chmodSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export async function snapshot(source,destination){
 const db=new DatabaseSync(source,{readOnly:true});
 try{
   mkdirSync(destination,{recursive:true,mode:0o700});
   const folder=mkdtempSync(join(destination,'unigpu-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'));
   const output=join(folder,'live.sqlite');
   await backup(db,output);
   chmodSync(output,0o600);
   const check=new DatabaseSync(output,{readOnly:true});
   try{
     if(check.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('备份完整性检查未通过');
     if(!check.prepare('SELECT 1 FROM control WHERE id=1').get())throw Error('缺少控制面记录');
   }finally{check.close()}
   return output;
 }finally{db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!process.argv[2])throw Error('使用 node ops/backup.mjs 备份目标目录');
 process.umask(0o077);
 const dir=process.env.UNIGPU_DATA||process.env.AAOS_DATA||fileURLToPath(new URL('../data/',import.meta.url));
 console.log(await snapshot(join(dir,'live.sqlite'),resolve(process.argv[2])));
}
