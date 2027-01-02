import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';

const data=process.env.UNIGPU_DATA,entry=fileURLToPath(new URL('../server.mjs',import.meta.url));
if(!data||!existsSync(join(data,'live.sqlite')))throw Error('请先用启动器初始化独立管理端，再指定UNIGPU_DATA');
const env={...process.env,UNIGPU_MODE:'live',UNIGPU_HA:'1',UNIGPU_DATA:resolve(data)};
let stopping=false;
const children=new Set(),timers=new Set();
function stop(){
 if(stopping)return;
 stopping=true;
 for(const timer of timers)clearTimeout(timer);
 for(const child of children)if(child.connected)child.send('shutdown',()=>{});
}
function run(slot,failures=0){
 if(stopping)return;
 const started=Date.now(),child=fork(entry,[],{env,windowsHide:true,stdio:['ignore','inherit','inherit','ipc']});
 children.add(child);
 child.on('error',e=>console.error('管理进程错误',slot,e.message));
 child.once('exit',()=>{
  children.delete(child);
  if(stopping)return;
  const retries=Date.now()-started>30000?1:failures+1;
  if(retries>5){
   console.error('管理进程连续启动失败，请检查配置和数据目录',slot);
   process.exitCode=1;stop();return;
  }
  const timer=setTimeout(()=>{timers.delete(timer);run(slot,retries)},Math.min(10000,1000*2**(retries-1)));
  timers.add(timer);
 });
}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
run(1);run(2);
