const fs=require('fs'),path=require('path'),{PDFDocument,StandardFonts,rgb}=require('../node_modules/pdf-lib');
const {chromium}=require(path.join(process.env.NODE_REPL_NODE_MODULE_DIRS,'playwright'));
let browser;
(async()=>{
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
 for(let i=1;i<=3;i++){const page=doc.addPage();page.drawText('PROJECT SAFE',{x:60,y:760,size:28,font,color:rgb(0,.4,.3)});page.drawText('Harmless print sample - page '+i,{x:60,y:710,size:18,font});page.drawText('No personal documents are used in this browser check.',{x:60,y:660,size:14,font});}
 const bytes=Buffer.from(await doc.save()),id='a'.repeat(32),sessions=new Set(),errors=[];let state='active',documentRequests=0;
 browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const page=await browser.newPage({viewport:{width:1280,height:1000}});await page.addInitScript(()=>{window.__prints=0;window.print=()=>window.__prints++;});page.on('pageerror',error=>errors.push(error.message));
 const files={'/viewer.js':['public/viewer.js','text/javascript'],'/style.css':['public/style.css','text/css'],'/pdf.mjs':['node_modules/pdfjs-dist/build/pdf.mjs','text/javascript'],'/pdf.worker.mjs':['node_modules/pdfjs-dist/build/pdf.worker.mjs','text/javascript']};
 await page.route('http://localhost:59999/**',async route=>{
  const req=route.request(),url=new URL(req.url()),json=body=>route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
  if(url.pathname.startsWith('/view/'))return route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:"},body:fs.readFileSync('public/index.html','utf8')});
  if(url.pathname==='/api/claim'){if(state!=='active')return route.fulfill({status:410,contentType:'application/json',body:'{"error":"Order cancelled"}'});const body=req.postDataJSON();sessions.add(body.session);return json({token:'47',settings:{pages:3,copies:2,mode:'b',size:'A4'},expires:Date.now()+900000});}
  if(url.pathname==='/api/status')return state==='active'?json({alive:true}):route.fulfill({status:410,contentType:'application/json',body:'{"error":"Order cancelled"}'});
  if(url.pathname===`/api/document/${id}`){
   documentRequests++;if(!sessions.has(req.headers()['x-print-session'])||state!=='active')return route.fulfill({status:410,body:''});
   const range=req.headers().range?.match(/bytes=(\d+)-(\d+)/);let buffer=bytes,status=200,headers={'Accept-Ranges':'bytes','Cache-Control':'no-store'};
   if(range){const start=+range[1],end=Math.min(+range[2],bytes.length-1);buffer=bytes.subarray(start,end+1);status=206;headers['Content-Range']=`bytes ${start}-${end}/${bytes.length}`;}
   headers['Content-Length']=String(buffer.length);return route.fulfill({status,contentType:'application/pdf',headers,body:buffer});
  }
  let file=files[url.pathname];if(url.pathname.startsWith('/pdf-fonts/'))file=['node_modules/pdfjs-dist/standard_fonts/'+path.basename(url.pathname),'application/octet-stream'];
  if(file)return route.fulfill({contentType:file[1],body:fs.readFileSync(file[0])});
  return route.fulfill({status:404,body:''});
 });
 const started=Date.now();await page.goto(`http://localhost:59999/view/${id}#synthetic-secret`);
 await page.waitForFunction(()=>document.querySelectorAll('#pages canvas').length===3&&!document.querySelector('#print').disabled,{timeout:20000});
 if(await page.evaluate(()=>window.__prints)!==1)throw new Error('Automatic print was not attempted once');
 await page.screenshot({path:'build-demo/viewer-redesign-desktop.png'});
 const initialReadyMs=Date.now()-started;
 await page.reload();await page.waitForFunction(()=>!document.querySelector('#print').disabled);
 if(await page.evaluate(()=>window.__prints)!==0||sessions.size!==1)throw new Error('Refresh consumed a new session or reopened print');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'build-demo/viewer-redesign-mobile.png'});
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw new Error('Mobile viewer overflow');
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));await page.waitForFunction(()=>document.body.classList.contains('locked'));
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.waitForFunction(()=>!document.body.classList.contains('locked'));
 state='cancelled';await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForFunction(()=>document.body.classList.contains('ended'));
 if(await page.locator('#pages canvas').count())throw new Error('Revoked document is still present');
 await page.screenshot({path:'build-demo/viewer-redesign-ended.png'});
 if(errors.length)throw new Error(errors.join('\n'));
 console.log(JSON.stringify({result:'passed',initialReadyMs,documentRequests,sessions:sessions.size,checks:['real PDF.js rendering','automatic print once','refresh','mobile','offline hiding','revocation'],network:'all requests intercepted with synthetic data; no WhatsApp or real local server requests'}));
 await browser.close();
})().catch(async error=>{console.error(error);await browser?.close();process.exitCode=1});
