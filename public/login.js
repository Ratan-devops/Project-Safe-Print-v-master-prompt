let busy=false;
document.addEventListener('click',async event=>{
  const button=event.target.closest('button[data-action]');if(!button||busy)return;
  const {role,action}=button.dataset;
  if(action!=='reconnect'&&!confirm(`${action==='logout'?'Log out':'Disconnect and request a fresh login QR for'} the ${role} bot? The other bot will stay as it is.`))return;
  busy=true;for(const item of document.querySelectorAll('button'))item.disabled=true;
  const notice=document.querySelector('#notice');notice.textContent='Updating this bot login…';
  try{
    const response=await fetch('/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,action,token:document.querySelector('main').dataset.token})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to update login.');location.reload();
  }catch(error){notice.textContent=error.message;busy=false;for(const item of document.querySelectorAll('button'))item.disabled=false;}
});
setInterval(()=>{if(!busy)location.reload();},8000);
