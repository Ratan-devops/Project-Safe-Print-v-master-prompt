const fs=require('fs'),path=require('path');
const {chromium}=require(path.join(process.env.NODE_REPL_NODE_MODULE_DIRS,'playwright'));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
 await page.goto(require('url').pathToFileURL(path.resolve('build-presentation/slides.html')).href);
 await page.evaluate(()=>document.fonts.ready);
 const overflows=await page.locator('.tx').evaluateAll(es=>es.filter(e=>e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2).map(e=>({slide:e.closest('section').id,text:e.textContent,height:e.clientHeight,actual:e.scrollHeight})));
 for(let i=1;i<=18;i++)await page.locator('#slide'+i).screenshot({path:`build-presentation/qa/slide-${String(i).padStart(2,'0')}.png`});
 fs.writeFileSync('build-presentation/qa/overflow.json',JSON.stringify(overflows,null,2));
 console.log(JSON.stringify({slides:18,overflows},null,2));
 await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1});
