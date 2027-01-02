import {pathToFileURL} from 'node:url';

// Use a pre-provisioned, initialized, single-pod block volume per controller.
// The generator intentionally never reads credentials or puts them in the output.
export function manifest(image,claim,secret){
 if(!image||!/^[-a-zA-Z0-9._:/]+(@sha256:[a-f0-9]{64})?$/.test(image))throw Error('请提供已构建的管理端镜像');
 for(const value of [claim,secret])if(!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(value||''))throw Error('请指定现有的独立卷声明和密钥名称');
 const name='unigpu-controller',labels={app:name};
 const pod={automountServiceAccountToken:false,terminationGracePeriodSeconds:210,
  securityContext:{runAsNonRoot:true,runAsUser:1000,runAsGroup:1000,seccompProfile:{type:'RuntimeDefault'}},
  containers:[{name,image,ports:[{name:'http',containerPort:8787}],
   securityContext:{readOnlyRootFilesystem:true,allowPrivilegeEscalation:false,capabilities:{drop:['ALL']}},
   envFrom:[{secretRef:{name:secret}}],
   env:Object.entries({UNIGPU_MODE:'live',UNIGPU_HA:'1',UNIGPU_DATA:'/data',UNIGPU_HOST:'0.0.0.0',PORT:'8787',UNIGPU_SECURE_COOKIE:'1'}).map(([name,value])=>({name,value})),
   startupProbe:{httpGet:{path:'/ready',port:'http'},periodSeconds:5,failureThreshold:180},
   readinessProbe:{httpGet:{path:'/ready',port:'http'},periodSeconds:5,timeoutSeconds:3},
   livenessProbe:{httpGet:{path:'/health',port:'http'},periodSeconds:15,timeoutSeconds:5,failureThreshold:6},
   volumeMounts:[{name:'data',mountPath:'/data'},{name:'tmp',mountPath:'/tmp'}]}],
  volumes:[{name:'data',persistentVolumeClaim:{claimName:claim}},{name:'tmp',emptyDir:{}}]};
 return {apiVersion:'v1',kind:'List',items:[
  {apiVersion:'apps/v1',kind:'Deployment',metadata:{name},spec:{replicas:1,strategy:{type:'Recreate'},selector:{matchLabels:labels},template:{metadata:{labels},spec:pod}}},
  {apiVersion:'v1',kind:'Service',metadata:{name},spec:{type:'ClusterIP',selector:labels,ports:[{name:'http',port:8787,targetPort:'http'}]}}
 ]};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(manifest(...process.argv.slice(2)),null,2));
