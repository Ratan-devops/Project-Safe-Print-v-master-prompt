import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PDFDocument} from 'pdf-lib';
import sharp from 'sharp';
import {Store,MINUTE} from '../src/store.js';
import {Flow} from '../src/flow.js';
import {ShopFlow} from '../src/shop-flow.js';
import {checkPdf,imagesToPdf} from '../src/pdf.js';
import {startServer} from '../src/server.js';

async function fixture(t){const dir=mkdtempSync(join(tmpdir(),'safe-flow-'));let now=Date.now();const store=new Store(dir,()=>now),out=[];
  const tx={menu:async(jid,text,options)=>out.push({jid,text,options}),text:async(jid,text)=>out.push({jid,text}),link:async(jid,text,url,label)=>out.push({jid,text,url,label})};
  const flow=new Flow(store,tx,'https://example.test');let sequence=0;const jid='919876543210@s.whatsapp.net';
  const send=input=>flow.handle(jid,{id:String(++sequence),...input});
  const tap=action=>{const option=out.at(-1).options.find(o=>o.id.endsWith(`|${action}`));assert.ok(option,`missing ${action}`);return send({action:option.id});};
  const doc=await PDFDocument.create();doc.addPage();const pdf=Buffer.from(await doc.save());
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  return {store,flow,tx,out,send,tap,pdf,jid,advance:ms=>now+=ms};
}
async function review(f){await f.send({text:'Hi'});await f.tap('start');await f.send({text:'9876543211'});await f.tap('shop-yes');await f.tap('customize');await f.tap('pdf');await f.send({media:async()=>f.pdf});}
test('PDF upload → clickable review → dispatch → FT same link → customer deletion',async t=>{
  const f=await fixture(t);await review(f);await f.tap('send');const link=f.out.find(x=>x.url);assert.ok(link.url.startsWith('https://example.test/view/'));
  assert.equal(f.store.quota(f.store.customer(f.jid)),1);
  const job=f.store.active(f.store.customer(f.jid))[0];
  const shop=new ShopFlow(f.store,f.tx,'https://example.test',()=> '919876543219');
  await shop.handle('919876543211@s.whatsapp.net',{id:'ft',text:`FT ${job.token}`,senderPhone:'919876543211'});
  assert.equal(f.out.findLast(x=>x.url).url,link.url);
  // Restore customer's latest active controls from their earlier reply, not the shop's response.
  const customerMenu=f.out.findLast(x=>x.jid===f.jid&&x.options);
  await f.send({action:customerMenu.options.find(o=>o.id.endsWith('|delete')).id});await f.tap('delete-confirm');
  assert.equal(f.store.status(job.id).state,'cancelled');
});
test('duplicate concurrent send actions dispatch once',async t=>{const f=await fixture(t);await review(f);const action=f.out.at(-1).options.find(o=>o.id.endsWith('|send')).id;await Promise.all([f.send({action}),f.send({action})]);assert.equal(f.out.filter(x=>x.url).length,1);assert.equal(f.store.quota(f.store.customer(f.jid)),1);});

test('text fallback advances the current menu without treating shop digits as choices',async t=>{
  const f=await fixture(t);await f.send({text:'Hi'});await f.send({text:'#1'});
  assert.equal(f.flow.sessions.get(f.jid).state,'shop');
  await f.send({text:'9876543211'});assert.equal(f.flow.sessions.get(f.jid).state,'confirm');
  await f.send({text:'Continue'});assert.equal(f.flow.sessions.get(f.jid).state,'order-mode');
  await f.send({text:'Customize'});assert.equal(f.flow.sessions.get(f.jid).state,'type');
  await f.send({text:'PDF'});assert.equal(f.flow.sessions.get(f.jid).state,'pdf');
});

test('customers proceed independently during another customer slow upload',async t=>{
  const f=await fixture(t);await f.send({text:'Hi'});await f.tap('start');await f.send({text:'9876543211'});await f.tap('shop-yes');await f.tap('customize');await f.tap('pdf');
  let release,entered;const waiting=new Promise(r=>release=r),started=new Promise(r=>entered=r);
  const uploading=f.send({media:async()=>{entered();await waiting;return f.pdf;}});
  await started;
  const other='919876543212@s.whatsapp.net';
  try {
    await f.flow.handle(other,{id:'other-hi',text:'Hi'});
    const home=f.out.findLast(x=>x.jid===other);
    await f.flow.handle(other,{id:'other-start',action:home.options.find(x=>x.id.endsWith('|start')).id});
    assert.equal(f.flow.sessions.get(other).state,'shop');
    assert.equal(f.flow.sessions.get(f.jid).state,'pdf');
    assert.notEqual(f.flow.sessions.get(other),f.flow.sessions.get(f.jid));
  } finally {release();await uploading;}
  assert.equal(f.flow.sessions.get(f.jid).state,'review');
  assert.equal(f.flow.sessions.get(other).state,'shop');
});

test('Cancel removes draft and typed terminate returns Home before submission',async t=>{
  const f=await fixture(t);await review(f);
  const terminate=f.out.at(-1).options.find(x=>x.id.endsWith('|cancel'));
  assert.equal(terminate.label,'Cancel');
  await f.tap('cancel');
  assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,0);
  await f.tap('start');await f.send({text:'terminate'});
  assert.equal(f.flow.sessions.get(f.jid).state,'home');
});
test('typed /cancel deletes the draft and invalidates its send button',async t=>{
  const f=await fixture(t);await review(f);
  const sendAction=f.out.at(-1).options.find(o=>o.id.endsWith('|send')).id;
  await f.send({text:'  /CANCEL  '});
  assert.match(f.out.at(-1).text,/Print draft cancelled/);
  assert.equal(f.flow.sessions.get(f.jid).state,'home');
  assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,0);
  await f.send({action:sendAction});
  assert.equal(f.out.filter(x=>x.url).length,0);
  assert.equal(f.store.quota(f.store.customer(f.jid)),0);
});
test('typed /stop revokes the selected active order and preserves other orders',async t=>{
  const f=await fixture(t);await review(f);await f.tap('send');
  const owner=f.store.customer(f.jid);
  const [selected]=f.store.active(owner);
  const otherFile=f.store.putFile(owner,f.pdf);
  const other=f.store.prepare(owner,'9876543211',otherFile,{copies:1,mode:'b',size:'A4',pages:1});
  f.store.activate(other.id);
  const viewerSession='a'.repeat(64);
  f.store.claim(selected.id,f.store.linkSecret(selected.id),viewerSession);
  await f.send({text:'/stop'});
  assert.equal(f.flow.sessions.get(f.jid).state,'home');
  assert.equal(f.store.status(selected.id).state,'cancelled');
  assert.throws(()=>f.store.viewer(selected.id,viewerSession));
  assert.equal(f.store.status(other.id).state,'active');
  assert.equal(f.store.quota(owner),2);
});
test('send failure deletes document and consumes no daily allowance',async t=>{const f=await fixture(t);await review(f);f.tx.link=async()=>{throw new Error('offline');};await f.tap('send');assert.equal(f.store.quota(f.store.customer(f.jid)),0);assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,0);});
test('draft interaction extends timeout; abandonment removes bytes',async t=>{const f=await fixture(t);await review(f);f.advance(4*MINUTE);await f.tap('copies');f.advance(4*MINUTE);f.flow.cleanup();assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,1);f.advance(MINUTE);f.flow.cleanup();assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,0);});
test('image conversion orders pages and refuses renamed unsupported files',async()=>{const a=await sharp({create:{width:40,height:80,channels:3,background:'red'}}).png().toBuffer();const b=await sharp({create:{width:80,height:40,channels:3,background:'blue'}}).jpeg().toBuffer();const result=await imagesToPdf([a,b]);assert.equal((await checkPdf(result.bytes)).pages,2);await assert.rejects(imagesToPdf([Buffer.from('<svg/>')]));await assert.rejects(checkPdf(Buffer.from('fake PDF')));});
test('HTTP viewer enforces secret, opening limit, immediate revocation and no-store',async t=>{
  const f=await fixture(t);const id=f.store.putFile('customer',f.pdf),job=f.store.prepare('customer','9876543210',id,{copies:1,mode:'b',size:'A4',pages:1});f.store.activate(job.id);
  const server=startServer(f.store,0);await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=(path,body)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:job.id,...body})});
  const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
  assert.equal((await fetch(base+`/view/${job.id}`)).status,200);assert.equal(f.store.status(job.id).opens,0);
  assert.equal((await post('/api/claim',{secret:'bad',session:a})).status,410);
  assert.equal((await post('/api/claim',{secret:job.secret,session:a})).status,200);
  const pdf=await post('/api/document',{session:a});assert.equal(pdf.status,200);assert.match(pdf.headers.get('cache-control'),/no-store/);assert.equal((await pdf.arrayBuffer()).byteLength,f.pdf.length);
  assert.equal((await post('/api/claim',{secret:job.secret,session:b})).status,200);
  assert.equal((await post('/api/claim',{secret:job.secret,session:c})).status,410);
  f.store.finish(job.id,'completed');assert.equal((await post('/api/document',{session:a})).status,410);
});
