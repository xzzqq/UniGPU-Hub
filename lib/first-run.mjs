import {check, same, str, password, roles} from './data.mjs';
import {mutate, event} from './control.mjs';

// Used only by the interactive launcher, only for a previously empty live database.
export function initialize(s, input, key) {
  check(s.initializing && key && same(input.key,key),'初始化码无效，请使用本次启动窗口中的地址。',403);
  const accounts=['admin','security','audit'];
  const pass=accounts.map(role=>{
    const p=str(input[role],128);
    check(p===input[role] && p.length>=12,roles[role]+'密码需为12至128位，首尾不能有空格');
    return p;
  });
  check(new Set(pass).size===3,'三个管理员必须使用不同的密码');
  check(typeof input.local==='boolean','请选择是否接入本机');
  const name=str(input.tenant,60);
  const admin=s.users.find(u=>u.role==='admin');
  for(const [i,role] of accounts.entries())s.users.find(u=>u.role===role).pw=password(pass[i]);
  const {id:tenant}=mutate(s,admin,{action:'tenant',name,quota:8},{demo:false});
  if(input.local){
    const {id}=mutate(s,admin,{action:'node',name:'local-01',kind:'工作站',tenant},{demo:false});
    const n=s.nodes.find(n=>n.id===id);
    delete n.auth;
    n.local=true;
  }
  delete s.initializing;
  event(s,admin,'初始化管理端',name);
}
