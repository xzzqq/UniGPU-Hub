'use strict';
(async()=>{
 const [,route,key]=location.pathname.split('/');
 const endpoint='/api/apps/'+key+'/'+(route==='apps'?'web':'embed');
 const $=s=>document.querySelector(s),form=$('form'),input=$('textarea'),send=$('[type=submit]'),agree=$('input'),area=$('section');
 let history=[];
 function add(type,txt){
  const el=document.createElement('div');
  el.className=type;el.textContent=txt;area.appendChild(el);area.scrollTop=area.scrollHeight;
  return el;
 }
 try{
  const res=await fetch(endpoint);
  if(!res.ok)throw Error();
  const a=await res.json();
  document.title=$('strong').textContent=a.name;
  const clear=()=>{history=[];area.replaceChildren();agree.checked=false;input.value='';add('welcome',a.opening||'欢迎使用'+a.name);input.focus()};
  $('small').textContent=(a.demo?'演示回复':'按实际模型用量计费')+' · v'+a.version;
  form.hidden=false;$('label').hidden=!a.remote;agree.required=a.remote;
  $('#clear').onclick=clear;clear();
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();form.requestSubmit()}};
  form.onsubmit=async e=>{
   e.preventDefault();
   const q=input.value.trim();if(!q||send.disabled)return;
   send.disabled=input.disabled=$('#clear').disabled=true;
   add('user',q);input.value='';
   const msg=add('answer','正在生成…');
   try{
    const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:a.version,q,history,confirmed:agree.checked})});
    const data=await r.json();
    if(!r.ok)throw Error(data.error);
    msg.textContent=data.content;
    history.push({role:'user',content:q},{role:'assistant',content:data.content.slice(0,32000)});
    history=history.slice(-20);
   }catch(err){msg.textContent=err.message;input.value=q}
   finally{agree.checked=false;send.disabled=input.disabled=$('#clear').disabled=false;input.focus();area.scrollTop=area.scrollHeight}
  };
 }catch{$('#denied').hidden=false;$('#clear').hidden=true}
})();
