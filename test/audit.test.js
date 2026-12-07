import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,unlinkSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCipheriv,randomBytes} from 'node:crypto';
import {Store} from '../src/store.js';
import {Outbox} from '../src/outbox.js';
import {acquireRuntimeLock} from '../src/runtime-lock.js';
import {sendMenu} from '../src/buttons.js';
import {PDFDocument,PDFName} from 'pdf-lib';
import {checkPdf,normalizeImage,imagesToPdf} from '../src/pdf.js';
import sharp from 'sharp';
import {startServer} from '../src/server.js';
const settings={copies:1,mode:'b',size:'A4',pages:1};
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'safe-audit-'));let store=new Store(dir);t.after(()=>{try{store.close();}catch{}rmSync(dir,{recursive:true,force:true});});return {dir,get store(){return store;},reopen(){store.close();store=new Store(dir);return store;}};}
function job(store,owner='alice'){const file=store.putFile(owner,Buffer.from('private document')),j=store.prepare(owner,'9876543211',file,settings);store.activate(j.id);return {...j,file};}
function legacySeal(key,bytes){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);}

test('default three-choice menus combine the body and buttons in one native card',async()=>{
  const sent=[],relayed=[],sock={menuMode:'auto',user:{id:'919876543210@s.whatsapp.net'},relayMessage:async(jid,message)=>relayed.push(message),sendMessage:async(jid,message)=>{sent.push(message);return {key:{id:'poll'}};}};
  await sendMenu(sock,'919876543211@s.whatsapp.net','Welcome',['Print','Settings','FAQ'].map((label,i)=>({id:String(i),label})));
  const inner=relayed[0].viewOnceMessage.message;assert.equal(relayed[0].documentWithCaptionMessage==null,true);assert.equal(inner.interactiveMessage.body.text,'Welcome');assert.equal(inner.interactiveMessage.nativeFlowMessage.buttons.length,3);assert.equal(sent.length,0);
  await sendMenu(sock,'919876543211@s.whatsapp.net','Copies',Array.from({length:10},(_,i)=>({id:String(i),label:String(i+1)})));
  assert.equal(relayed.length,1);assert.equal(sent.length,1);assert.equal(sent[0].poll.values.length,10);assert.equal(sent[0].poll.name,'Copies');
});
test('retry messages are available only to their chat aliases and expire',()=>{
  let now=0;const cache=new Outbox(()=>now),message={conversation:'private token'};
  cache.record({id:'one',remoteJid:'123@s.whatsapp.net'},message,['456@lid']);
  assert.equal(cache.get({id:'one',remoteJid:'123:8@s.whatsapp.net'}),message);assert.equal(cache.get({id:'one',remoteJid:'456@lid'}),message);
  assert.equal(cache.get({id:'one',remoteJid:'999@s.whatsapp.net'}),undefined);assert.equal(cache.get({id:'one'}),undefined);
  now=20*60_000;assert.equal(cache.get({id:'one',remoteJid:'123@s.whatsapp.net'}),undefined);
});
test('encrypted files reject ciphertext swaps, changed owners, foreign readers and truncated bytes',t=>{
  const {store:s}=fixture(t),a=s.putFile('alice',Buffer.from('alpha')),b=s.putFile('bob',Buffer.from('bravo'));
  assert.throws(()=>s.readFile(a,'bob'),/access ended/);
  const payload=s.db.prepare('SELECT payload FROM files WHERE id=?').get(a).payload;
  s.db.prepare('UPDATE files SET payload=? WHERE id=?').run(payload,b);assert.throws(()=>s.readFile(b,'bob'));
  s.db.prepare('UPDATE files SET owner=? WHERE id=?').run('bob',a);assert.throws(()=>s.readFile(a,'bob'));
  assert.throws(()=>s.unseal(Buffer.from('PSG2')));
});
test('changed order destinations and file pointers cannot release a document',t=>{
  const {store:s}=fixture(t),j=job(s),session='a'.repeat(64);s.claim(j.id,j.secret,session);
  const other=s.putFile('alice',Buffer.from('another file'));
  s.db.prepare('UPDATE jobs SET file=? WHERE id=?').run(other,j.id);assert.throws(()=>s.viewer(j.id,session));assert.throws(()=>s.claim(j.id,j.secret,'b'.repeat(64)));
  s.db.prepare('UPDATE jobs SET file=?,shop=? WHERE id=?').run(j.file,'919876543212',j.id);assert.throws(()=>s.linkSecret(j.id));
});
test('legacy files, links and quoted notices migrate together and survive reopening',t=>{
  const f=fixture(t),s=f.store,j=job(s);s.rememberNotice(j.id,{key:{id:'original',remoteJid:'919876543211@s.whatsapp.net',fromMe:true},message:{conversation:'order'}});
  const file=s.db.prepare('SELECT * FROM files WHERE id=?').get(j.file),saved=s.db.prepare('SELECT * FROM jobs WHERE id=?').get(j.id);
  const decoded=s.unseal(saved.notice,`notice:${saved.id}:${saved.customer}:${saved.shop}:${saved.file}`);
  s.db.prepare('UPDATE files SET payload=? WHERE id=?').run(legacySeal(s.key,s.readFile(j.file)),j.file);
  s.db.prepare('UPDATE jobs SET link=?,notice=? WHERE id=?').run(legacySeal(s.key,Buffer.from(j.secret)),legacySeal(s.key,decoded),j.id);
  const reopened=f.reopen();assert.equal(reopened.readFile(j.file).toString(),'private document');assert.equal(reopened.linkSecret(j.id),j.secret);assert.equal(reopened.notice(j.id).key.id,'original');
  assert.equal(Buffer.from(reopened.db.prepare('SELECT payload FROM files WHERE id=?').get(j.file).payload).subarray(0,4).toString(),'PSG2');assert.equal(file.owner,'alice');
  assert.equal(f.reopen().linkSecret(j.id),j.secret);
});
test('missing encryption key never gets replaced and a wrong key fails verification',t=>{
  const f=fixture(t),s=f.store;job(s);const path=join(f.dir,'master.key'),key=readFileSync(path);s.close();unlinkSync(path);
  assert.throws(()=>new Store(f.dir),/key is missing/);assert.equal(existsSync(path),false);
  writeFileSync(path,randomBytes(32));assert.throws(()=>new Store(f.dir),/failed verification/);writeFileSync(path,key);
});
test('pending orders reserve daily allowance and failed dispatch releases a reservation',t=>{
  const {store:s}=fixture(t),pending=[];
  for(let i=0;i<5;i++)pending.push(s.prepare('alice','9876543211',s.putFile('alice',Buffer.from('file')),settings));
  assert.throws(()=>s.prepare('alice','9876543211',s.putFile('alice',Buffer.from('extra')),settings),/Daily limit/);
  s.finish(pending[0].id,'failed');const replacement=s.prepare('alice','9876543211',s.putFile('alice',Buffer.from('replacement')),settings);
  for(const j of [...pending.slice(1),replacement])s.activate(j.id);assert.equal(s.quota('alice'),5);
});
test('one document cannot be assigned to two active orders',t=>{const {store:s}=fixture(t),j=job(s);assert.throws(()=>s.prepare('alice','9876543212',j.file,settings),/already belongs/);assert.equal(s.readFile(j.file).toString(),'private document');});
test('runtime lock prevents duplicate workers and recovers a verified dead process',t=>{
  const dir=mkdtempSync(join(tmpdir(),'safe-lock-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const release=acquireRuntimeLock(dir);
  assert.throws(()=>acquireRuntimeLock(dir),/already running/);release();const again=acquireRuntimeLock(dir);again();
  writeFileSync(join(dir,'engine.lock'),JSON.stringify({pid:2147483647,token:'stale'}));const recovered=acquireRuntimeLock(dir);recovered();assert.equal(existsSync(join(dir,'engine.lock')),false);
});
test('PDF rebuilding removes page actions, annotations and document JavaScript',async()=>{
  const pdf=await PDFDocument.create(),page=pdf.addPage();pdf.addJavaScript('attack','app.alert("untrusted")');
  page.node.set(PDFName.of('AA'),pdf.context.obj({O:{S:'JavaScript',JS:'attack'}}));page.node.set(PDFName.of('Annots'),pdf.context.obj([{Type:'Annot',Subtype:'Link',Rect:[0,0,100,100],A:{S:'URI',URI:'https://untrusted.example'}}]));
  const clean=await PDFDocument.load((await checkPdf(Buffer.from(await pdf.save()))).bytes);
  assert.equal(clean.getPages()[0].node.has(PDFName.of('AA')),false);assert.equal(clean.getPages()[0].node.has(PDFName.of('Annots')),false);assert.equal(clean.catalog.has(PDFName.of('Names')),false);
});
test('filled PDF form appearances survive removal of interactive widgets',async()=>{
  const pdf=await PDFDocument.create(),page=pdf.addPage(),form=pdf.getForm(),field=form.createTextField('customer-reference');field.setText('SAFE47');field.addToPage(page,{x:20,y:20,width:160,height:30});
  const clean=await PDFDocument.load((await checkPdf(Buffer.from(await pdf.save()))).bytes);
  assert.equal(clean.getForm().getFields().length,0);assert.equal(clean.getPages()[0].node.has(PDFName.of('Annots')),false);assert.ok(clean.getPages()[0].node.Resources().lookup(PDFName.of('XObject')).keys().length>0);
});
test('normalized decrypted pooled JPEG buffers convert without SOI errors',async()=>{
  const original=await sharp({create:{width:40,height:60,channels:3,background:'white'}}).png().toBuffer(),jpeg=await normalizeImage(original),pooled=Buffer.concat([jpeg]);
  const result=await imagesToPdf([pooled,pooled],'A4',{normalized:true});assert.equal((await checkPdf(result.bytes)).pages,2);await assert.rejects(normalizeImage(Buffer.from('<svg/>')));
});
test('HTTP rejects malformed secrets, huge bodies, foreign sessions and private paths',async t=>{
  const {store:s}=fixture(t),j=job(s),server=startServer(s,0);await new Promise(done=>server.once('listening',done));t.after(()=>new Promise(done=>server.close(done)));const base=`http://127.0.0.1:${server.address().port}`;
  const post=body=>fetch(base+'/api/claim',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),valid={id:j.id,secret:j.secret,session:'a'.repeat(64)};
  for(const secret of [{x:1},['secret'],null,'x'.repeat(1000)])assert.equal((await post({...valid,secret})).status,410);
  assert.equal((await post({...valid,padding:'x'.repeat(5000)})).status,413);assert.equal((await post(null)).status,410);
  assert.equal((await post(valid)).status,200);assert.equal((await fetch(base+`/api/document/${j.id}`,{headers:{'X-Print-Session':'b'.repeat(64)}})).status,410);
  for(const path of ['/data/master.key','/auth/creds.json','/api/../data/safe.sqlite','/public/../../data/master.key'])assert.equal((await fetch(base+path)).status,404);
  const document=await fetch(base+`/api/document/${j.id}`,{headers:{'X-Print-Session':valid.session}});assert.equal(document.status,200);assert.match(document.headers.get('cache-control'),/no-store/);assert.equal(await document.text(),'private document');
});
