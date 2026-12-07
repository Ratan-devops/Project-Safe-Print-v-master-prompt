const id=location.pathname.split('/').pop(),secret=location.hash.slice(1),key=`safe:${id}`;
const notice=document.querySelector('#notice'),pages=document.querySelector('#pages'),printButton=document.querySelector('#print'),retry=document.querySelector('#retry');
let session=sessionStorage.getItem(key);
if(!session){session=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');sessionStorage.setItem(key,session);}
let ended=false,ready=false,expires=0,pdf=null,task=null,inFlight=null,watchdog,statusTimer,loaded=0,total=0;
function updateTimer(){if(ended){document.querySelector('#timer').textContent='Access ended';return;}const remaining=Math.max(0,expires-Date.now());if(expires&&!remaining){end('Order expired');return;}document.querySelector('#timer').textContent=expires?`${Math.floor(remaining/60000)}:${String(Math.floor(remaining/1000)%60).padStart(2,'0')} remaining`:'Checking access';}
function show(title,text){notice.hidden=false;document.querySelector('#notice-title').textContent=title;document.querySelector('#notice-text').textContent=text;}
async function api(action,extra={}){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
  try{
    const response=await fetch(`/api/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({id,session,...extra}),signal:controller.signal});
    if(!response.ok){let result;try{result=await response.json();}catch{}const error=new Error(result?.error||'Document access ended');error.ended=true;throw error;}
    return response.json();
  }finally{clearTimeout(timeout);}
}
function end(message){
  if(ended)return;ended=true;ready=false;clearTimeout(watchdog);clearInterval(statusTimer);document.body.className='ended';pages.replaceChildren();task?.destroy()?.catch(()=>{});pdf=null;printButton.disabled=true;
  const text=/cancelled/.test(message)?['Order terminated','The customer ended this order. The print link is no longer available.']:/completed/.test(message)?['Print received','The customer completed this order. Document access has ended.']:/expired/.test(message)?['Print link expired','Ask the customer to start a new order.']:/two-opening/.test(message)?['Opening limit reached','This link has already been used in two viewer sessions.']:['Unable to open this order',message];
  show(...text);document.querySelector('.instructions h1').textContent='Order ended';document.querySelector('.instructions small').textContent='This document is no longer available.';document.querySelector('.footnote').textContent='If another print is needed, ask the customer to create a new order.';updateTimer();
}
function lock(){if(ended)return;document.body.classList.add('locked');printButton.disabled=true;show('Connection interrupted','The document is hidden while we reconnect.');}
async function check(){
  if(ended)return false;if(inFlight)return inFlight;
  inFlight=(async()=>{try{
    await api('status');if(ended)return false;document.body.classList.remove('locked');notice.hidden=ready;printButton.disabled=!ready;clearTimeout(watchdog);watchdog=setTimeout(lock,38_000);return true;
  }catch(error){if(error.ended)end(error.message);else lock();return false;}finally{inFlight=null;}})();return inFlight;
}
async function print(){if(!ready||ended)return;if(await check())window.print();}
printButton.addEventListener('click',print);retry.addEventListener('click',()=>location.reload());
window.addEventListener('offline',lock);window.addEventListener('online',check);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&expires)void check();});
document.addEventListener('contextmenu',event=>event.preventDefault());
document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&['s','p'].includes(event.key.toLowerCase())){event.preventDefault();if(event.key.toLowerCase()==='p')void print();}});
try{
  const meta=await api('claim',{secret});expires=meta.expires;updateTimer();document.querySelector('.instructions h1').textContent='Print order';
  document.querySelector('#details').hidden=false;document.querySelector('#token').textContent=meta.token;
  document.querySelector('#settings').textContent=`${meta.settings.copies} ${meta.settings.copies===1?'copy':'copies'} · ${meta.settings.mode==='b'?'Black & White':'Colour'} · ${meta.settings.size}`;
  const printStyle=document.createElement('style');printStyle.textContent=`@page { size: ${meta.settings.size==='Legal'?'legal':meta.settings.size}; margin: 0; }`;document.head.append(printStyle);
  statusTimer=setInterval(check,30_000);watchdog=setTimeout(lock,38_000);
  show('Loading your document','Preparing a preview. You can print as soon as all pages are ready.');
  const pdfjs=await import('/pdf.mjs?v=6.2.108');pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs?v=6.2.108';
  task=pdfjs.getDocument({url:`/api/document/${id}`,httpHeaders:{'X-Print-Session':session},rangeChunkSize:262144,disableAutoFetch:true,disableStream:true,isEvalSupported:false,enableXfa:false,useWasm:false,standardFontDataUrl:'/pdf-fonts/',cMapUrl:'/pdf-cmaps/',cMapPacked:true});
  task.onProgress=progress=>{if(ended||loaded)return;const kb=Math.round(progress.loaded/1024);document.querySelector('#progress').textContent=progress.total?`${Math.round(progress.loaded/progress.total*100)}% received`:`${kb} KB received`;};
  pdf=await task.promise;if(ended)throw new Error('Document access ended');total=pdf.numPages;
  for(let index=1;index<=total;index++){
    if(ended)break;
    const page=await pdf.getPage(index),viewport=page.getViewport({scale:1.5}),canvas=document.createElement('canvas');
    canvas.width=viewport.width;canvas.height=viewport.height;canvas.setAttribute('aria-label',`Page ${index} of ${total}`);pages.append(canvas);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    if(ended){pages.replaceChildren();break;}
    loaded=index;document.querySelector('#progress').textContent=`${loaded} of ${total} pages ready`;
    show('Preparing print pages',`${loaded} of ${total} ready. Your first page is visible below.`);
    if(Date.now()>=expires){end('Order expired');break;}
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(!ended){ready=true;document.querySelector('.instructions h1').textContent='Ready to print';printButton.textContent='Print now';if(await check()){
    const prompted=`${key}:prompted`;if(!sessionStorage.getItem(prompted)){sessionStorage.setItem(prompted,'1');window.print();}
  }}
}catch(error){if(!ended){end(/failed to fetch|network|fetch|timeout|abort/i.test(error.message)?'The document could not finish loading. Check your connection and try again.':error.message);retry.hidden=true===error.ended;}}
setInterval(updateTimer,1000);
