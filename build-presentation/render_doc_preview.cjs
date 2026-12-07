const fs=require('fs'),path=require('path');
const {chromium}=require(path.join(process.env.NODE_REPL_NODE_MODULE_DIRS,'playwright'));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const page=await browser.newPage({viewport:{width:794,height:1123},deviceScaleFactor:1});
 await page.goto(require('url').pathToFileURL(path.resolve('build-presentation/speech-pages.html')).href);
 const papers=page.locator('.paper');const count=await papers.count();
 const overflows=await papers.evaluateAll(es=>es.map((e,i)=>({page:i+1,height:e.scrollHeight,limit:e.clientHeight})).filter(e=>e.height>e.limit));
 for(let i=0;i<count;i++)await papers.nth(i).screenshot({path:`build-presentation/qa/speech-${String(i+1).padStart(2,'0')}.png`});
 console.log(JSON.stringify({previewPages:count,overflows}));
 await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1});
