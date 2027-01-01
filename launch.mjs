import {version} from './lib/version.mjs';
import {createServer} from './server.mjs';
import {runEmbedded,localInfo,runAgent} from './agent.mjs';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {accessSync,constants,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

const args=process.argv.slice(2);
const has=option=>args.includes(option);
const mode=has('--demo')?'demo':'live';
const host=mode==='demo'?'127.0.0.1':process.env.UNIGPU_HOST||'127.0.0.1';
const dir=resolve(process.env.UNIGPU_DATA||fileURLToPath(new URL('./data/',import.meta.url)));
const port=Number(process.env.PORT||8787);

async function main(){
 if(args.some(x=>!['--demo','--docker','--check','--agent','--no-open','--help'].includes(x))||
    ['--demo','--docker','--check','--agent'].filter(has).length>1)throw Error('参数无效，请使用 --help 查看用法。');
 if(has('--help')){
   console.log('UniGPU-Hub '+version+'\nstart.cmd 或 bash start.sh [--demo | --docker | --check | --agent] [--no-open]\n默认启动真实管理端并只读采集已登记的本机。--docker 允许在本机执行容器任务。');
   return;
 }
 if(has('--agent'))return runAgent();
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT 需要是1到65535的整数。');
 mkdirSync(dir,{recursive:true,mode:0o700});
 accessSync(dir,constants.W_OK);
 if(has('--check')){
   const db=new DatabaseSync(':memory:');
   console.log('Node.js',process.version,' / SQLite',db.prepare('select sqlite_version() as v').get().v);
   db.close();
   console.log('数据目录可写',dir);
   const n=await localInfo(true);
   console.log(n.platform,'\nCPU',n.processor,' /',n.cpu,'逻辑核\n内存',n.totalMiB,'MiB\n加速卡',n.count?n.model+' × '+n.count:'未检测到受支持的显卡');
   console.log('本地Docker',n.runtime?'可用':'未检测到本地引擎，或当前上下文未获准执行');
   console.log('驱动',n.driver||'未检测到','NVIDIA运行时',n.toolkit?'已注册':'未检测到，请执行镜像自检');
   console.log('管理端运行条件已满足。检查未创建容器。');
   return;
 }
 const server=createServer({...process.env,UNIGPU_HOST:host,UNIGPU_MODE:mode,UNIGPU_DATA:dir},{
   setup:true,sample:(submit,signal,localPath,modelRoot)=>runEmbedded(submit,signal,has('--docker'),localPath,modelRoot)
 });
 const close=()=>{
   server.close();
   setTimeout(()=>server.closeAllConnections(),10000).unref();
 };
 process.once('SIGTERM',close);
 process.once('SIGINT',close);
 server.once('error',err=>{
   console.error(err.code==='EADDRINUSE'?'端口 '+port+' 已占用，请检查原窗口或设置 PORT。':err.message);
   server.close();process.exitCode=1;
 });
 server.listen(port,host,()=>{
   const key=server.setupKey();
   const url='http://'+(host.includes(':')?'['+host+']':host)+':'+port+'/'+(key?'#setup='+key:'');
   console.log('\nUniGPU-Hub '+version+'  |  '+(mode==='demo'?'演示模式':has('--docker')?'真实管理端 · 允许本机Docker调度':'真实管理端 · 本机只读采集'));
   console.log('数据库',resolve(dir,mode+'.sqlite'));
   if(key)console.log('首次配置链接仅限本次启动使用，请勿转发。请在本机或通过SSH隧道打开。');
   if(process.env.UNIGPU_PRIVATE_SETUP==='1'){
     const file=resolve(dir,'setup.url');
     rmSync(file,{force:true});
     if(key){
       writeFileSync(file,url+'\n',{mode:0o600,flag:'wx'});
       const timer=setInterval(()=>{if(!server.setupKey()){rmSync(file,{force:true});clearInterval(timer)}},1500);
       timer.unref();
     }
   }else console.log(url+'\n保持此窗口运行，按 Ctrl+C 停止服务。');
   if(process.platform==='win32'&&!has('--no-open')&&host==='127.0.0.1'){
     execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},err=>{
       if(err)console.log('请手动打开上方地址。');
     });
   }
 });
}
main().catch(e=>{console.error('启动失败',e.message);process.exitCode=1});
