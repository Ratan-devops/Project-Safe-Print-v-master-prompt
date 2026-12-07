import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash,createHmac,createCipheriv,randomBytes } from 'node:crypto';
import { proto } from '@whiskeysockets/baileys';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { MenuPolls } from '../src/polls.js';
import { BotClient } from '../src/client.js';
import { Store,MINUTE } from '../src/store.js';
import { Flow } from '../src/flow.js';
import { ShopFlow } from '../src/shop-flow.js';
import { shopChatLink,shopQr } from '../src/qr.js';
import { validAdminAction,isLocalAdmin,validAdminToken } from '../src/admin.js';
import { loginPage } from '../src/login.js';

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'safe-dual-')),store=new Store(dir),customer=[],shop=[];
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  const tx=out=>({menu:async(jid,text,options)=>out.push({jid,text,options}),text:async(jid,text)=>out.push({jid,text}),link:async(jid,text,url)=>out.push({jid,text,url}),image:async(jid,image,caption)=>out.push({jid,image,caption})});
  let sequence=0,ready=true;const jid='919876543210@s.whatsapp.net',shopTx=tx(shop);
  const flow=new Flow(store,tx(customer),'https://example.test',{shopTransport:shopTx,canSubmit:()=>ready});
  const send=input=>flow.handle(jid,{id:String(++sequence),...input});
  const tap=action=>send({action:customer.at(-1).options.find(o=>o.id.endsWith('|'+action)).id});
  return {store,flow,jid,customer,shop,shopTx,send,tap,setReady:value=>ready=value};
}
async function quick(f){await f.send({text:'Hi'});await f.tap('start');await f.send({text:'9876543211'});await f.tap('shop-yes');await f.tap('defaults');}
async function pdf(){const doc=await PDFDocument.create();doc.addPage();return Buffer.from(await doc.save());}

test('quick PDF submits through the shop bot and gives the customer only a token',async t=>{
  const f=fixture(t);await quick(f);await f.send({media:pdf});
  assert.equal(f.shop.filter(x=>x.url).length,1);assert.equal(f.customer.filter(x=>x.url).length,0);
  assert.equal(f.store.quota(f.store.customer(f.jid)),1);
  assert.ok(f.customer.at(-1).options.some(o=>o.label==='Terminate'));
  assert.ok(f.customer.at(-1).options.some(o=>o.id.endsWith('|received')));
  assert.equal(f.flow.sessions.get(f.jid).state,'active');
});
test('quick photos wait for Done, combine all pages and remove source image rows',async t=>{
  const f=fixture(t);await quick(f);
  const bytes=await sharp({create:{width:40,height:60,channels:3,background:'white'}}).png().toBuffer();
  await f.send({media:async()=>bytes});await f.send({media:async()=>bytes});assert.equal(f.shop.length,0);
  await f.tap('done');assert.equal(f.shop.filter(x=>x.url).length,1,f.customer.at(-1).text);
  assert.equal(f.store.db.prepare('SELECT count(*) n FROM files').get().n,1);
  assert.equal(JSON.parse(f.store.status(f.store.active(f.store.customer(f.jid))[0].id).settings).pages,2);
});
test('offline shop bot keeps a ready draft and consumes no quota',async t=>{
  const f=fixture(t);f.setReady(false);await quick(f);await f.send({media:pdf});
  assert.equal(f.store.quota(f.store.customer(f.jid)),0);assert.equal(f.shop.length,0);
  assert.equal(f.flow.sessions.get(f.jid).state,'review');
  f.setReady(true);await f.tap('send');assert.equal(f.store.quota(f.store.customer(f.jid)),1);
});
test('shop QR prefills the customer chat and opens print settings directly',async t=>{
  const f=fixture(t);assert.equal(shopChatLink('9876543219','9876543211'),'https://wa.me/919876543219?text=SHOP%20919876543211');
  const qr=await shopQr('9876543219','9876543211');assert.equal((await sharp(qr.image).metadata()).format,'png');
  await f.send({text:new URL(qr.url).searchParams.get('text')});
  assert.equal(f.flow.sessions.get(f.jid).state,'order-mode');
  assert.match(f.customer.at(-1).text,/Shop: \+919876543211/);
  assert.deepEqual(f.customer.at(-1).options.map(o=>o.id.split('|').at(-1)),['defaults','customize','cancel']);
  await f.tap('defaults');await f.send({media:pdf});
  assert.equal(f.shop.find(x=>x.url).jid,'919876543211@s.whatsapp.net');
});
test('FT runs on the shop bot, reuses the link and rejects another shop',async t=>{
  const f=fixture(t);await quick(f);await f.send({media:pdf});const link=f.shop.find(x=>x.url),job=f.store.active(f.store.customer(f.jid))[0];
  const shop=new ShopFlow(f.store,f.shopTx,'https://example.test',()=> '919876543219');
  await shop.handle('919876543211@s.whatsapp.net',{id:'ft1',senderPhone:'919876543211',text:`FT ${job.token}`});
  assert.equal(f.shop.findLast(x=>x.url).url,link.url);
  const before=f.shop.filter(x=>x.url).length;
  await shop.handle('919876543212@s.whatsapp.net',{id:'ft2',senderPhone:'919876543212',text:`FT ${job.token}`});
  assert.equal(f.shop.filter(x=>x.url).length,before);
  await f.send({text:`FT ${job.token}`});assert.match(f.customer.at(-1).text,/shopkeeper bot/);
});
test('local login controls reject public tunnels, cross-origin requests, forged tokens and roles',()=>{
  const token='a'.repeat(64),req={socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:5001',origin:'http://localhost:5001','content-type':'application/json'}};
  const body={role:'shop',action:'logout',token};assert.equal(validAdminAction(req,5001,token,body),true);
  assert.equal(validAdminToken(req,5001,token,{token}),true);
  assert.equal(validAdminToken({...req,headers:{...req.headers,origin:'https://evil.example'}},5001,token,{token}),false);
  assert.equal(validAdminAction({...req,headers:{...req.headers,origin:'https://other.example'}},5001,token,body),false);
  assert.equal(validAdminAction(req,5001,token,{...body,token:'b'.repeat(64)}),false);
  assert.equal(validAdminAction(req,5001,token,{...body,role:'all'}),false);
  assert.equal(isLocalAdmin({...req,headers:{...req.headers,'x-forwarded-for':'127.0.0.1'}},5001),false);
  assert.equal(isLocalAdmin({...req,headers:{...req.headers,host:'example.trycloudflare.com'}},5001),false);
});
test('both login panels have independent controls without revealing QR pairing text',()=>{
  const page=loginPage({csrf:'c'.repeat(64),control:()=>{},bots:{customer:{state:'waiting',qr:'private-qr'},shop:{state:'paused'}}});
  assert.match(page,/Customer bot/);assert.match(page,/Shopkeeper bot/);
  assert.match(page,/data-role="customer" data-action="regenerate"/);assert.match(page,/data-role="shop" data-action="logout"/);
  assert.equal(page.includes('private-qr'),false);
});

function encryptedVote(secret,id,creator,voter,value){
  const key0=createHmac('sha256',Buffer.alloc(32)).update(secret).digest();
  const sign=Buffer.concat([Buffer.from(id),Buffer.from(creator),Buffer.from(voter),Buffer.from('Poll Vote'),Buffer.from([1])]);
  const key=createHmac('sha256',key0).update(sign).digest(),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(`${id}\0${voter}`));
  const plain=proto.Message.PollVoteMessage.encode({selectedOptions:[createHash('sha256').update(value).digest()]}).finish();
  return {encIv:iv,encPayload:Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()])};
}
test('authenticated poll taps resolve to menu actions; foreign, forged and expired votes fail',()=>{
  let now=0;const polls=new MenuPolls(()=>now),secret=randomBytes(32),jid='919876543210@s.whatsapp.net',creator='919876543219@s.whatsapp.net';
  polls.record({key:{id:'poll1'},message:{}},jid,secret,[{id:'nonce|start',value:'1. Print'}],[creator]);
  const vote=encryptedVote(secret,'poll1',creator,jid,'1. Print');
  const incoming={key:{remoteJid:jid},message:{pollUpdateMessage:{pollCreationMessageKey:{id:'poll1'},vote}}};
  assert.equal(polls.action(incoming,jid),'nonce|start');
  assert.equal(polls.action({...incoming,key:{remoteJid:'919876543211@s.whatsapp.net'}},'919876543211@s.whatsapp.net'),'');
  const broken={...incoming,message:{pollUpdateMessage:{...incoming.message.pollUpdateMessage,vote:{...vote,encPayload:Buffer.alloc(vote.encPayload.length)}}}};
  assert.equal(polls.action(broken,jid),'');now=21*MINUTE;assert.equal(polls.action(incoming,jid),'');
});
test('regenerating the shop login affects only shop credentials and preserves customer events',async t=>{
  const sockets=[],cleared=[],saved=[];
  const create=()=>{const socket={ev:new EventEmitter(),user:{id:'919876543219@s.whatsapp.net'},end:()=>{},logout:async()=>{},sendMessage:async()=>({key:{id:'sent'}})};sockets.push(socket);return socket;};
  const make=role=>new BotClient({role,root:tmpdir(),login:{state:'waiting'},baseUrl:'https://example.test',onInput:async()=>{},makeSocket:create,
    loadAuth:async directory=>({state:{creds:{registered:false}},saveCreds:async()=>saved.push(directory)}),clearAuth:async(root,role)=>cleared.push(role)});
  const customer=make('customer'),shop=make('shop');t.after(()=>{customer.stop();shop.stop();});
  await customer.start();await shop.start();const customerSocket=sockets[0],oldShop=sockets[1];
  customerSocket.ev.emit('connection.update',{connection:'open'});oldShop.ev.emit('connection.update',{connection:'open'});
  await shop.manage('regenerate');assert.deepEqual(cleared,['shop']);assert.equal(customer.ready,true);
  oldShop.ev.emit('connection.update',{connection:'open'});assert.equal(shop.ready,false);
  oldShop.ev.emit('creds.update',{});await shop.writes;assert.equal(saved.length,0);
  const newShop=sockets[2];newShop.ev.emit('connection.update',{qr:'fresh'});assert.equal(shop.login.qr,'fresh');
  await shop.manage('logout');assert.equal(shop.login.state,'paused');assert.equal(customer.ready,true);
});

test('a compatible welcome and an authenticated tap reach the Print flow without native messages',async t=>{
  const f=fixture(t),sent=[],creator='919876543219@s.whatsapp.net';let sequence=0,flow;
  const socket={user:{id:creator},ev:new EventEmitter(),end:()=>{},sendMessage:async(jid,content)=>{const key={id:'sent'+(++sequence),remoteJid:jid,fromMe:true};sent.push({key,content});return {key,message:content.poll?{pollCreationMessageV3:{name:content.poll.name,options:content.poll.values.map(optionName=>({optionName}))},messageContextInfo:{messageSecret:content.poll.messageSecret}}:{conversation:content.text}};},relayMessage:async()=>{throw new Error('Native transport must not be used');}};
  const client=new BotClient({role:'customer',root:tmpdir(),login:{state:'waiting'},baseUrl:'https://example.test',makeSocket:()=>socket,loadAuth:async()=>({state:{creds:{}},saveCreds:async()=>{}}),clock:()=>1_000_000,onInput:(...args)=>flow.handle(...args)});
  client.menuMode='compatible';flow=new Flow(f.store,client.transport,'https://example.test');t.after(()=>client.stop());
  await client.start();socket.ev.emit('connection.update',{connection:'open'});
  await client.incoming({key:{id:'hi1',remoteJid:f.jid},messageTimestamp:1000,message:{conversation:'Hi'}},socket,()=>true);
  assert.equal(sent.length,1);assert.match(sent[0].content.poll.name,/Welcome to Project Safe/);
  const poll=sent[0],value=poll.content.poll.values[0],vote=encryptedVote(poll.content.poll.messageSecret,poll.key.id,creator,f.jid,value);
  await client.incoming({key:{id:'tap1',remoteJid:f.jid},messageTimestamp:1000,message:{pollUpdateMessage:{pollCreationMessageKey:{id:poll.key.id,fromMe:true},vote}}},socket,()=>true);
  assert.equal(flow.sessions.get(f.jid).state,'shop');assert.equal(sent.length,2);assert.match(sent[1].content.poll.name,/Choose your print shop/);
});

test('default welcome combines its full text, three buttons and scoped retries in one card',async t=>{
  const f=fixture(t),sent=[],plain=[];let config,flow;
  const socket={user:{id:'919876543219@s.whatsapp.net'},ev:new EventEmitter(),end:()=>{},relayMessage:async(jid,message,options)=>sent.push({jid,message,options}),sendMessage:async(jid,message)=>{plain.push(message);return {key:{id:'plain'+plain.length,remoteJid:jid},message:{conversation:message.text}};}};
  const client=new BotClient({role:'customer',root:tmpdir(),login:{state:'waiting'},baseUrl:'https://example.test',makeSocket:options=>{config=options;return socket;},loadAuth:async()=>({state:{creds:{}},saveCreds:async()=>{}}),clock:()=>1_000_000,onInput:(...args)=>flow.handle(...args)});
  client.menuMode='auto';flow=new Flow(f.store,client.transport,'https://example.test');t.after(()=>client.stop());
  await client.start();socket.ev.emit('connection.update',{connection:'open'});
  const incoming=(id,message)=>client.incoming({key:{id,remoteJid:f.jid},messageTimestamp:1000,message},socket,()=>true);
  await incoming('native-hi',{conversation:'Hi'});assert.equal(sent.length,1);assert.equal(plain.length,0);assert.match(sent[0].message.viewOnceMessage.message.interactiveMessage.body.text,/Welcome/);
  const first=sent[0],buttons=first.message.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons;
  assert.equal(buttons.length,3);assert.deepEqual(await config.getMessage({id:first.options.messageId,remoteJid:f.jid}),first.message);
  assert.equal(await config.getMessage({id:first.options.messageId,remoteJid:'919876543211@s.whatsapp.net'}),undefined);
  await incoming('native-tap',{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:JSON.parse(buttons[0].buttonParamsJson).id})}}});
  assert.equal(flow.sessions.get(f.jid).state,'shop');assert.equal(sent.length,2);
  assert.equal(client.login.diagnostics.nativeSubmitted,2);assert.equal(client.login.diagnostics.buttonReplies,1);assert.equal(client.login.buttonFormat,'view-once-v2');
  client.stop();assert.equal(await config.getMessage({id:first.options.messageId,remoteJid:f.jid}),undefined);
});

test('desktop text mode stays usable without native cards and can switch back to buttons',async t=>{
  const f=fixture(t),plain=[];let flow,native=0;
  const socket={user:{id:'919876543219@s.whatsapp.net'},ev:new EventEmitter(),end:()=>{},relayMessage:async()=>{native++;},sendMessage:async(jid,message)=>{assert.equal(typeof message.text,'string');plain.push(message.text);return {key:{id:'plain'+plain.length,remoteJid:jid},message:{conversation:message.text}};}};
  const client=new BotClient({role:'customer',root:tmpdir(),login:{state:'waiting'},baseUrl:'https://example.test',makeSocket:()=>socket,loadAuth:async()=>({state:{creds:{}},saveCreds:async()=>{}}),clock:()=>1_000_000,onInput:(...args)=>flow.handle(...args)});
  client.menuMode='auto';flow=new Flow(f.store,client.transport,'https://example.test');t.after(()=>client.stop());await client.start();socket.ev.emit('connection.update',{connection:'open'});
  const incoming=(id,text)=>client.incoming({key:{id,remoteJid:f.jid},messageTimestamp:1000,message:{conversation:text}},socket,()=>true);
  await incoming('hi-text','/text');assert.equal(plain.length,1);assert.match(plain[0],/Welcome/);assert.match(plain[0],/#1.*Print/);assert.equal(native,0);
  await incoming('print-text','#1');assert.equal(flow.sessions.get(f.jid).state,'shop');assert.equal(plain.length,2);assert.match(plain[1],/Choose your print shop/);
  await incoming('print-text','#1');assert.equal(plain.length,2);assert.equal(native,0);await incoming('buttons-back','/buttons');assert.equal(native,1);assert.equal(plain.length,2);
});

test('wrapped Settings and FAQ taps reach their flows; stale taps and own echoes cannot change the session',async t=>{
  const f=fixture(t),cards=[],plain=[];let sequence=0,flow;
  const socket={user:{id:'919876543219@s.whatsapp.net'},ev:new EventEmitter(),end:()=>{},relayMessage:async(jid,message)=>cards.push(message),sendMessage:async(jid,message)=>{plain.push(message);return {key:{id:'sent'+(++sequence),remoteJid:jid},message:{conversation:message.text}};}};
  const client=new BotClient({role:'customer',root:tmpdir(),login:{state:'waiting'},baseUrl:'https://example.test',makeSocket:()=>socket,loadAuth:async()=>({state:{creds:{}},saveCreds:async()=>{}}),clock:()=>1_000_000,onInput:(...args)=>flow.handle(...args)});
  client.menuMode='auto';flow=new Flow(f.store,client.transport,'https://example.test');t.after(()=>client.stop());await client.start();socket.ev.emit('connection.update',{connection:'open'});
  const incoming=(id,message,fromMe=false)=>client.incoming({key:{id,remoteJid:f.jid,fromMe},messageTimestamp:1000,message},socket,()=>true);
  const button=action=>JSON.parse(cards.at(-1).viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons.find(b=>JSON.parse(b.buttonParamsJson).id.endsWith('|'+action)).buttonParamsJson).id;
  const reply=id=>({ephemeralMessage:{message:{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id})}}}}});
  await incoming('home-settings',{conversation:'Hi'});assert.equal(plain.length,0);const settingsId=button('settings'),oldFaqId=button('faq');
  await incoming('tap-settings',reply(settingsId));assert.equal(flow.sessions.get(f.jid).state,'settings');
  assert.match(plain.at(-1).text||plain.at(-1).poll.name,/Language/);
  const before=cards.length;await incoming('stale-faq',reply(oldFaqId));assert.equal(cards.length,before);assert.equal(flow.sessions.get(f.jid).state,'settings');assert.match(plain.at(-1).text,/latest menu/i);
  await incoming('home-faq',{conversation:'Hi'});const faqId=button('faq');
  await incoming('own-faq',reply(faqId),true);assert.equal(flow.sessions.get(f.jid).state,'home');
  await incoming('tap-faq',reply(faqId));assert.match(cards.at(-1).viewOnceMessage.message.interactiveMessage.body.text,/WhatsApp number/i);assert.equal(flow.sessions.get(f.jid).actions.has('home'),true);
});
