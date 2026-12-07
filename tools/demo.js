// Harmless local viewer fixture; never sends WhatsApp messages.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {Store} from '../src/store.js';
import {startServer} from '../src/server.js';
const dir=mkdtempSync(join(tmpdir(),'project-safe-demo-'));
const store=new Store(dir),pdf=await PDFDocument.create();
const page=pdf.addPage(),font=await pdf.embedFont(StandardFonts.Helvetica);
page.drawText('PROJECT SAFE',{x:55,y:760,size:27,font,color:rgb(0,.4,.3)});
page.drawText('Harmless print test - no personal information',{x:55,y:710,size:17,font});
page.drawText('Check the print dialog, then cancel it.',{x:55,y:670,size:14,font});
const file=store.putFile('demo',Buffer.from(await pdf.save()));
const job=store.prepare('demo','9876543210',file,{copies:1,mode:'b',size:'A4',pages:1});store.activate(job.id);
const server=startServer(store,5000);
console.log(`DEMO_URL=http://127.0.0.1:5000/view/${job.id}#${job.secret}`);
// After 90 seconds, demonstrate customer cancellation.
const cancellation=setTimeout(()=>{store.finish(job.id,'cancelled');console.log('Demo cancelled: viewer will clear at its next status check.');},90_000);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearTimeout(cancellation);server.close(()=>{store.close();rmSync(dir,{recursive:true,force:true});process.exit(0);});});
