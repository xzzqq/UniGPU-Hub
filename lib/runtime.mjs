import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
const run=promisify(execFile);
const inspectCode=`import importlib.util, json, sys, shutil
from importlib.metadata import version
import torch
n = int(sys.argv[1])
result = dict(version=version("vllm"), cuda=torch.version.cuda,
              count=torch.cuda.device_count() if n else 0,
              native=False, flashinfer=importlib.util.find_spec("flashinfer") is not None)
stage = "vllm executable"
try:
    if not shutil.which("vllm"):
        raise RuntimeError("vllm executable not found")
    stage = "tiktoken"
    import tiktoken
    stage = "Qwen4 tokenizer"
    result["native"] = importlib.util.find_spec("vllm.tokenizers.qwen4") is not None
    if n:
        stage = "CUDA devices"
        if result["count"] != n:
            raise RuntimeError("CUDA device count mismatch")
        for i in range(n):
            torch.ones(1,device="cuda:"+str(i)).sum().item()
        stage = "FlashInfer"
        import flashinfer
        if n > 1:
            stage = "NCCL support"
            if not torch.distributed.is_nccl_available():
                raise RuntimeError("NCCL unavailable")
    if sys.argv[2]=="yes":
        stage = "Qwen4 tokenizer: /model"
        from vllm.tokenizers.qwen4 import Qwen4Tokenizer
        tokenizer=Qwen4Tokenizer.from_pretrained("/model")
        if not tokenizer.encode("Hello"):
            raise ValueError("tokenizer failed")
except Exception as exc:
    result["error"] = type(exc).__name__ + " in " + stage
print(json.dumps(result))`;

export function diagnose(raw){
 const messages=[
  [/cuda out of memory|cuda_error_out_of_memory|no available memory for the cache|kv cache.*(?:larger|insufficient)/i,'显存不足，降低上下文和并发，核对其他进程占用'],
  [/out of memory|oomkilled|cannot allocate memory|exit code 137/i,'主机或容器内存不足，检查内存限制、页锁定和系统OOM记录'],
  [/shared memory|\/dev\/shm|bus error/i,'共享内存不足，增大共享内存并检查容器内存上限'],
  [/no space left/i,'磁盘空间不足，检查Docker目录和模型数据盘'],
  [/tokeniz|trust.remote.code|tiktoken/i,'分词器不兼容，检查模型文件和vLLM原生Qwen4支持'],
  [/flashinfer|no kernel image|unsupported gpu|qsa.*error/i,'算子不兼容，核对GPU架构、FlashInfer和镜像内核缓存'],
  [/nccl/i,'检查NCCL通信、共享内存和GPU可见性'],
  [/driver|cuda|nvidia-container|device driver/i,'检查NVIDIA驱动、镜像CUDA版本和容器运行时'],
  [/unrecognized argument|unknown option|invalid choice/i,'引擎不支持启动参数，核对选定版本的serve帮助'],
  [/architectures?|model type/i,'模型架构不受支持，检查模型配置和推理引擎版本'],
  [/unauthorized|denied|manifest unknown|pull access/i,'检查镜像仓库授权、网络和版本标签']
 ];
 return messages.find(([pattern])=>pattern.test(raw))?.[1]||'请检查容器退出状态及最近的启动日志';
}
export function redact(input,secret){
 let text=String(input||'');
 if(secret)text=text.replaceAll(secret,'***');
 return text.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/).filter(line=>
  !/prompt(?:s)?\s*[:=]|request body|received request|messages['"]?\s*[:=]|api[_-]?key|authorization|bearer |token\s*[:=]|password|secret|cookie|https?:\/\/\S+\?/i.test(line)
 ).map(line=>line.replace(/\b(?:ug-|sk-|hf_)[\w-]{6,}/gi,'***').slice(0,400)).slice(-50).join('\n').slice(-6000);
}
export function safeProbe(p){
 if(!p)return null;
 const field=x=>String(x??'').replace(/[^\w.+-]/g,'').slice(0,60);
 return {version:field(p.version),cuda:field(p.cuda),native:p.native===true,flashinfer:p.flashinfer===true,
  count:Number.isInteger(p.count)?p.count:0,error:String(p.error||'').slice(0,180)};
}
// The agent creates private files with mode 0600. Bind mounts retain the
// host UID even in a container with DAC_OVERRIDE removed.
export function modelUserArgs(){
 return process.platform==='linux'?
  ['--user',process.getuid()+':'+process.getgid(),'-e','HOME=/tmp','-e','XDG_CACHE_HOME=/tmp/.cache','-e','HF_HOME=/tmp/.cache/huggingface']:[];
}
// Probe only an approved immutable image. A repository is mounted read-only
// only during deployment, after the agent has verified the full manifest.
export async function probeImage(image,slots=[],root){
 if(!/^sha256:[a-f0-9]{64}$/.test(image))throw Error('缺少固定镜像ID');
 const name='ugh-check-'+randomUUID();
 const args=['run','--name',name,'--rm','--pull=never','--network=none','--cap-drop=ALL',
  '--security-opt=no-new-privileges','--pids-limit','256','--memory','8g','--cpus','2',
  '-e','HF_HUB_OFFLINE=1','-e','TRANSFORMERS_OFFLINE=1'];
 if(slots.length)args.push('--gpus','"device='+slots.join(',')+'"');
 if(root)args.push(...modelUserArgs(),'--mount','type=bind,source='+root+',target=/model,readonly');
 try{
  const {stdout}=await run('docker',[...args,'--entrypoint','python3',image,'-c',inspectCode,String(slots.length),root?'yes':'no'],{timeout:150000,maxBuffer:1024*1024,windowsHide:true});
  return safeProbe(JSON.parse(stdout.trim().split('\n').at(-1)));
 }catch(e){
  if(e.killed)await run('docker',['rm','-f',name],{timeout:10000}).catch(()=>{});
  return safeProbe({error:e.killed?'引擎自检超时':diagnose(e.stderr)});
 }
}
export async function tailLogs(name,secret){
 try{
  const {stdout,stderr}=await run('docker',['logs','--timestamps','--tail','60',name],{timeout:4500,maxBuffer:512*1024,windowsHide:true});
  return redact([stdout,stderr].join('\n').split('\n').sort().join('\n'),secret);
 }catch{return ''}
}
