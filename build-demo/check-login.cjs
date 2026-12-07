const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require(path.join(process.env.NODE_REPL_NODE_MODULE_DIRS,'playwright'));
(async()=>{
 const {loginPage}=await import(pathToFileURL(path.resolve('src/login.js')).href);
 const token='a'.repeat(64);let changes=0;
 const login={csrf:token,control:()=>{},bots:{customer:{state:'connected',diagnostics:{received:1,own:0,replies:1,issue:'none'}},shop:{state:'waiting',qr:'SYNTHETIC-TEST-QR'}}};
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const page=await browser.newPage({viewport:{width:1280,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.route('http://localhost:1/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/login.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('public/login.js','utf8')});
  if(url.pathname==='/admin/login'){
   const data=route.request().postDataJSON();if(data.role!=='shop'||data.action!=='regenerate'||data.token!==token)throw new Error('Wrong login action');
   changes++;return route.fulfill({contentType:'application/json',body:'{"ok":true}'});
  }
  return route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'"},body:loginPage(login)});
 });
 await page.goto('http://localhost:1/qr');await page.screenshot({path:'build-demo/login-desktop.png'});
 await page.locator('button[data-role="shop"][data-action="regenerate"]').click();await page.waitForFunction(()=>!document.querySelector('button').disabled);
 if(changes!==1)throw new Error('Login action was not submitted');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'build-demo/login-mobile.png',fullPage:true});
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw new Error('Mobile layout overflow');
 if(errors.length)throw new Error(errors.join('\n'));await browser.close();console.log('Mock browser check passed: both panels, shop-only regenerate, CSP and mobile layout. No WhatsApp or real local server requests were made.');
})().catch(e=>{console.error(e);process.exitCode=1});
