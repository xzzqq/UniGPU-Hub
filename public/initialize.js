'use strict';
const form=document.getElementById('init');
const submit=form.querySelector('button');
const message=document.getElementById('error');
const key=new URLSearchParams(location.hash.slice(1)).get('setup');
if(key){
 form.elements.key.value=key;
 document.getElementById('access').hidden=true;
 history.replaceState(null,'','/');
}
document.getElementById('show').onchange=e=>{
 for(const el of form.querySelectorAll('#accounts input'))el.type=e.target.checked?'text':'password';
};
form.onsubmit=async e=>{
 e.preventDefault();
 submit.disabled=true;message.textContent='';
 try{
  const body=Object.fromEntries(new FormData(form));body.local=form.elements.local.checked;
  const r=await fetch('/api/initialize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await r.json();
  if(!r.ok){
    if(r.status===403)document.getElementById('access').hidden=false;
    throw Error(data.error);
  }
  form.reset();
  location.replace('/');
 }catch(e){message.textContent=e.message;submit.disabled=false}
};
