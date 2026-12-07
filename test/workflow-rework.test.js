import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { Readable } from 'node:stream';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { sendMenu,sendLink } from '../src/buttons.js';
import { IngressGuard } from '../src/ingress.js';
import { Store } from '../src/store.js';
import { Flow } from '../src/flow.js';
import { ShopFlow } from '../src/shop-flow.js';
import { startServer } from '../src/server.js';
import { fileKind } from '../src/file-kind.js';
import { staticAsset,byteRange } from '../src/assets.js';

function fixture(t,verifyShop=async()=>true){
  const dir=mkdtempSync(join(tmpdir(),'safe-rework-')),store=new Store(dir),customer=[],shop=[];
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  const tx=out=>({menu:async(jid,text,options)=>out.push({jid,text,options}),text:async(jid,text)=>out.push({jid,text}),link:async(jid,text,url,label,options)=>{out.push({jid,text,url,options});return {key:{id:'order-notice',remoteJid:jid,fromMe:true},message:{conversation:text+'\n'+url}};}});
  const shopTx=tx(shop),flow=new Flow(store,tx(customer),'https://example.test',{shopTransport:shopTx,verifyShop}),jid='919876543210@s.whatsapp.net';let sequence=0;
  const send=input=>flow.handle(jid,{id:String(++sequence),...input});
  const tap=action=>send({action:customer.at(-1).options.find(o=>o.id.endsWith('|'+action)).id});
  return {store,flow,jid,customer,shop,shopTx,send,tap};
}
async function pdf(){const doc=await PDFDocument.create();doc.addPage();return Buffer.from(await doc.save());}
async function begin(f){await f.send({text:'Hi'});await f.tap('start');await f.send({text:'9876543211'});}

test('shop home uses three buttons and paging reaches orders after the first ten',async t=>{
  const f=fixture(t),shops=new ShopFlow(f.store,f.shopTx,'https://example.test',()=> '919876543219'),jid='919876543211@s.whatsapp.net';let sequence=0;
  const send=input=>shops.handle(jid,{id:'queue'+(++sequence),senderPhone:'919876543211',...input});
  const tap=action=>send({action:f.shop.at(-1).options.find(o=>o.id.endsWith('|'+action)).id});
  for(let i=0;i<12;i++){const owner='owner'+i,file=f.store.putFile(owner,Buffer.from('private')),job=f.store.prepare(owner,'9876543211',file,{copies:1,mode:'b',size:'A4',pages:1});f.store.activate(job.id);}
  await send({text:'Hi'});assert.equal(f.shop.at(-1).options.length,3);await tap('orders');assert.equal(f.shop.at(-1).options.filter(o=>o.id.includes('|token:')).length,8);
  await tap('orders:1');assert.equal(f.shop.at(-1).options.filter(o=>o.id.includes('|token:')).length,4);
  const token=f.shop.at(-1).options.find(o=>o.id.includes('|token:')).id.split('|').at(-1);await tap(token);assert.match(f.shop.at(-1).url,/\/view\//);
});

test('changing photo file type deletes the previous encrypted draft and restarts cleanly',async t=>{
  const f=fixture(t);await begin(f);await f.tap('shop-yes');await f.tap('customize');await f.tap('photos');
  const bytes=await sharp({create:{width:40,height:60,channels:3,background:'white'}}).png().toBuffer();
  await f.send({media:async()=>bytes});const old=f.flow.sessions.get(f.jid).files[0];assert.ok(old);
  await f.send({media:async()=>Buffer.from('office'),fileName:'slides.pptx'});await f.tap('filetypes');await f.tap('pdf');
  assert.throws(()=>f.store.readFile(old));assert.equal(f.flow.sessions.get(f.jid).files.length,0);
  await f.send({media:pdf});assert.equal(f.flow.sessions.get(f.jid).pages,1);assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,1);
});

test('a successful native menu is exactly one bubble, with its actual body and no duplicate poll',async()=>{
  let plain=0,native=0,body;
  const socket={menuMode:'native',user:{id:'919876543219@s.whatsapp.net'},sendMessage:async()=>{plain++;},relayMessage:async(jid,message)=>{native++;body=message.viewOnceMessage.message.interactiveMessage.body.text;}};
  await sendMenu(socket,'919876543210@s.whatsapp.net','Welcome',[{id:'go',label:'Print'}]);
  assert.equal(native,1);assert.equal(plain,0);assert.equal(body,'Welcome');
});
test('login replay, duplicate IDs and outgoing echoes are ignored before a response is generated',()=>{
  let now=1_000_000;const seen=new Set(),guard=new IngressGuard({clock:()=>now,once:id=>{if(seen.has(id))return false;seen.add(id);return true;}});guard.connected();
  const m=(id,seconds=1000)=>({key:{id,remoteJid:'customer'},messageTimestamp:seconds});
  for(let i=0;i<100;i++)assert.equal(guard.accept(m('old'+i,900),'customer'),false);
  assert.equal(guard.accept(m('fresh'),'customer'),true);assert.equal(guard.accept(m('fresh'),'customer'),false);
  guard.remember({id:'outgoing'});assert.equal(guard.accept(m('outgoing'),'customer'),false);
  now+=5000;assert.equal(guard.accept(m('new',1005),'customer'),true);
});
test('typed and QR shop numbers are verified, with blocked and failed checks kept out of quick print',async t=>{
  const checks=[],f=fixture(t,async number=>{checks.push(number);return false;});await begin(f);
  assert.deepEqual(checks,['919876543211']);assert.equal(f.flow.sessions.get(f.jid).shopVerified,false);
  assert.ok(!f.customer.at(-1).options.some(o=>o.id.endsWith('|shop-yes')));
  await f.send({text:'SHOP 919876543212'});assert.equal(checks.at(-1),'919876543212');
  f.flow.verifyShop=async()=>{throw new Error('offline');};await f.send({text:'SHOP 919876543213'});
  assert.ok(f.customer.at(-1).options.some(o=>o.id.endsWith('|verify-shop')));assert.equal(f.store.quota(f.store.customer(f.jid)),0);
  f.flow.verifyShop=async number=>{checks.push(number);return true;};
  await f.send({text:'Try again'});
  assert.equal(checks.at(-1),'919876543213');
  assert.equal(f.flow.sessions.get(f.jid).state,'order-mode');
});
test('file choices are PDF, Photos and Other files; a PPTX gets PowerPoint guidance rather than an image error',async t=>{
  const f=fixture(t);await begin(f);await f.tap('shop-yes');await f.tap('customize');
  assert.deepEqual(f.customer.at(-1).options.map(o=>o.id.split('|').at(-1)),['pdf','photos','other']);
  await f.tap('other');await f.send({media:async()=>Buffer.from('example'),fileName:'slides.pptx',mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
  assert.match(f.customer.at(-1).text,/PowerPoint file received/);assert.equal(f.shop.length,0);
  assert.equal(fileKind(Buffer.from('example'),{fileName:'report.docx'}),'word');
});
test('FT quotes the original encrypted order notification and does not send a second menu',async t=>{
  const f=fixture(t);await begin(f);await f.tap('shop-yes');await f.tap('defaults');await f.send({media:pdf});
  const job=f.store.active(f.store.customer(f.jid))[0],before=f.shop.length;
  const shops=new ShopFlow(f.store,f.shopTx,'https://example.test',()=> '919876543219');
  await shops.handle('919876543211@s.whatsapp.net',{id:'lookup',senderPhone:'919876543211',text:`FT ${job.token}`});
  assert.equal(f.shop.length,before+1);assert.equal(f.shop.at(-1).options.quoted.key.id,'order-notice');
  assert.equal(f.shop.at(-1).url,f.shop[0].url);
  const saved=f.store.db.prepare('SELECT notice FROM jobs WHERE id=?').get(job.id).notice;
  assert.equal(Buffer.from(saved).includes(Buffer.from('order-notice')),false);
  f.store.finish(job.id,'cancelled');assert.equal(f.store.notice(job.id),null);
});
test('the native link reply contains WhatsApp quote context for the original order',async()=>{
  let sent;const jid='919876543210@s.whatsapp.net',sock={menuMode:'native',user:{id:'919876543219@s.whatsapp.net'},relayMessage:async(jid,message)=>{sent=message;}};
  await sendLink(sock,jid,'Token 47 found','https://example.test/view/a#b','Open & Print',{quoted:{key:{id:'original47',remoteJid:jid,fromMe:true},message:{conversation:'Print token 47'}}});
  const context=sent.viewOnceMessage.message.interactiveMessage.contextInfo;assert.equal(context.stanzaId,'original47');assert.equal(context.quotedMessage.conversation,'Print token 47');
});
test('viewer libraries are compressed while document responses remain protected and uncached',async t=>{
  const f=fixture(t),bytes=await pdf(),file=f.store.putFile('owner',bytes),job=f.store.prepare('owner','9876543211',file,{copies:1,mode:'b',size:'A4',pages:1});f.store.activate(job.id);
  const session='a'.repeat(64);f.store.claim(job.id,job.secret,session);
  const server=startServer(f.store,0);await new Promise(done=>server.once('listening',done));t.after(()=>new Promise(done=>server.close(done)));
  const invoke=(url,headers={})=>new Promise(resolve=>{
    const response={status:200,headers:{},setHeader(key,value){this.headers[key.toLowerCase()]=value;},writeHead(status,headers={}){this.status=status;for(const [key,value]of Object.entries(headers))this.setHeader(key,value);},end(body){resolve({status:this.status,headers:this.headers,body:Buffer.from(body||'')});}};
    const request=Readable.from([]);Object.assign(request,{method:'GET',url,headers,socket:{remoteAddress:'127.0.0.1'}});server.emit('request',request,response);
  });
  const path=`/api/document/${job.id}`;
  assert.equal((await invoke(path)).status,410);
  const part=await invoke(path,{'x-print-session':session,range:'bytes=0-99'});assert.equal(part.status,206);assert.equal(part.body.length,100);assert.deepEqual(part.body,bytes.subarray(0,100));assert.match(part.headers['cache-control'],/no-store/);
  assert.equal((await invoke(path,{'x-print-session':session,range:'bytes=999999-'})).status,416);
  f.store.finish(job.id,'completed');assert.equal((await invoke(path,{'x-print-session':session})).status,410);
  const asset=await staticAsset(resolve('.'),'/pdf.worker.mjs','br');const raw=await readFile('node_modules/pdfjs-dist/build/pdf.worker.mjs');
  assert.equal(asset.headers['Content-Encoding'],'br');assert.ok(asset.body.length<raw.length/2);assert.match(asset.headers['Cache-Control'],/public/);
  assert.equal((await staticAsset(resolve('.'),'/pdf.worker.mjs','br;q=0, gzip')).headers['Content-Encoding'],'gzip');
  assert.deepEqual(byteRange('bytes=-10',100),{start:90,end:99});assert.throws(()=>byteRange('bytes=100-110',100));
});
