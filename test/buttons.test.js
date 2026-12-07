import test from 'node:test';
import assert from 'node:assert/strict';
import {sendMenu,sendLink,replyId,textMenuAction} from '../src/buttons.js';
import {loginPage} from '../src/login.js';
import {proto,normalizeMessageContent} from '@whiskeysockets/baileys';
test('button module builds native menus and reads selected action',async()=>{
  let relayed;
  const sock={menuMode:'native',user:{id:'919876543210@s.whatsapp.net'},sendMessage:async()=>({key:{id:'plain'}}),relayMessage:async(jid,message,options)=>{relayed={jid,message,options};}};
  await sendMenu(sock,'919876543211@s.whatsapp.net','Welcome',[{id:'print',label:'Print'}]);
  assert.equal(relayed.message.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons[0].name,'quick_reply');
  assert.equal(replyId({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:'{"id":"print"}'}}}),'print');
});
test('login page renders local QR without exposing raw pairing string in text',()=>{const page=loginPage({state:'waiting',qr:'test-pairing-data'});assert.match(page,/<svg/);assert.equal(page.includes('test-pairing-data'),false);assert.match(loginPage({state:'network-blocked'}),/connection blocked/);});

test('tappable poll choices remain available when native transport fails',async()=>{
  const sent=[];const sock={menuMode:'native',sendMessage:async(jid,message)=>{sent.push(message);return {key:{id:'fallback'}};}};
  const options=[{id:'nonce|start',label:'Print'},{id:'nonce|settings',label:'Settings'}];
  const result=await sendMenu(sock,'test@s.whatsapp.net','Welcome',options);
  assert.deepEqual(sent.at(-1).poll.values,['1. Print','2. Settings']);
  assert.equal(sent.at(-1).poll.selectableCount,1);
  assert.equal(result.key.id,'fallback');
  const actions=new Map([['start','Print'],['settings','Settings']]);
  assert.equal(textMenuAction('#1',actions),'start');
  assert.equal(textMenuAction('print',actions),'start');
  assert.equal(textMenuAction('settings',actions),'settings');
  assert.equal(textMenuAction('#3',actions),'');
  assert.equal(textMenuAction('1',actions),'');
  assert.equal(textMenuAction('send',actions),'');
});

test('login diagnostics explain self-account testing without exposing private values',()=>{
  const page=loginPage({state:'connected',diagnostics:{received:3,own:2,replies:4,issue:'<unsafe>'}});
  assert.match(page,/different WhatsApp account/);assert.match(page,/Incoming messages: 3/);
  assert.match(page,/Replies submitted: 4/);assert.match(page,/&lt;unsafe&gt;/);
});

test('automatic mode falls back to a tappable poll when the native card fails',async()=>{
  const sent=[];const sock={menuMode:'auto',user:{id:'919876543219@s.whatsapp.net'},sendMessage:async(jid,message)=>{sent.push(message);return {key:{id:'visible'}};},relayMessage:async()=>{throw new Error('Native transport rejected');}};
  const result=await sendMenu(sock,'919876543210@s.whatsapp.net','Welcome',[{id:'go',label:'Print'}]);
  assert.equal(result.key.id,'visible');assert.equal(sent.length,1);assert.equal(sent[0].poll.name,'Welcome');assert.deepEqual(sent[0].poll.values,['1. Print']);
});

test('a stalled native card times out and sends one compatible menu',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const sent=[];
  const sock={menuMode:'auto',user:{id:'919876543219@s.whatsapp.net'},sendMessage:async(jid,message)=>{sent.push(message);return {key:{id:'visible'}};},relayMessage:()=>new Promise(()=>{})};
  const response=sendMenu(sock,'919876543210@s.whatsapp.net','Welcome',[{id:'go',label:'Print'}]);
  await new Promise(setImmediate);assert.equal(sent.length,0);
  t.mock.timers.tick(4001);assert.equal((await response).key.id,'visible');assert.equal(sent.length,1);assert.deepEqual(sent[0].poll.values,['1. Print']);
});

test('automatic link combines its full order body and URL button in a single quoted notice',async()=>{
  const plain=[],cards=[],jid='919876543210@s.whatsapp.net',url='https://example.test/view/job#secret';
  const visible={key:{id:'visible-order',remoteJid:jid},message:{conversation:'Order link'}};
  const sock={menuMode:'auto',user:{id:'919876543219@s.whatsapp.net'},sendMessage:async(jid,message)=>{plain.push(message);return visible;},relayMessage:async(jid,message)=>cards.push(message)};
  const result=await sendLink(sock,jid,'Token 47',url,'Open & Print');assert.equal(result.message,cards[0]);assert.equal(plain.length,0);assert.equal(cards.length,1);
  const interactive=cards[0].viewOnceMessage.message.interactiveMessage,button=interactive.nativeFlowMessage.buttons[0];assert.equal(interactive.body.text,'Token 47\n\n'+url);assert.equal(button.name,'cta_url');assert.equal(JSON.parse(button.buttonParamsJson).url,url);
});

test('rejected optional URL button does not duplicate or lose the quoted FT link',async()=>{
  const plain=[],quoted={key:{id:'original',remoteJid:'919876543210@s.whatsapp.net',fromMe:true},message:{conversation:'Token 47'}};
  const sock={menuMode:'auto',user:{id:'919876543219@s.whatsapp.net'},sendMessage:async(jid,message,options)=>{plain.push({message,options});return {key:{id:'visible-ft'}};},relayMessage:async()=>{throw new Error('URL cards rejected');}};
  const result=await sendLink(sock,'919876543210@s.whatsapp.net','Token found','https://example.test/view/job#secret','Open & Print',{quoted});
  assert.equal(result.key.id,'visible-ft');assert.equal(plain.length,1);assert.equal(plain[0].options.quoted,quoted);
});

test('the reference view-once envelope preserves device metadata, action IDs and quoted URL context through encoding',async()=>{
  const packets=[],jid='919876543210@s.whatsapp.net',sock={menuMode:'native',user:{id:'919876543219@s.whatsapp.net'},relayMessage:async(jid,message,options)=>packets.push({message,options})};
  await sendMenu(sock,jid,'Welcome',[{id:'nonce|start',label:'Print'},{id:'nonce|settings',label:'Settings'},{id:'nonce|faq',label:'FAQ'}]);
  const quoted={key:{id:'original-order',remoteJid:jid,fromMe:true},message:{conversation:'Token 47'}};
  await sendLink(sock,jid,'Token 47 found','https://example.test/view/job#secret','Open & Print',{quoted});
  for(const {message,options} of packets){
    const decoded=proto.Message.decode(proto.Message.encode(message).finish());assert.ok(decoded.viewOnceMessage?.message.interactiveMessage);assert.equal(decoded.documentWithCaptionMessage==null,true);
    assert.equal(decoded.viewOnceMessage.message.messageContextInfo.deviceListMetadataVersion,2);assert.ok(decoded.viewOnceMessage.message.messageContextInfo.deviceListMetadata);
    assert.deepEqual(options.additionalNodes.map(n=>n.tag),['biz']);assert.ok(options.messageId);
    assert.equal(options.additionalNodes[0].content[0].content[0].attrs.name,'mixed');
    assert.equal(options.additionalNodes[0].content[0].content[0].attrs.v,'9');
  }
  assert.equal(normalizeMessageContent(packets[0].message).interactiveMessage.nativeFlowMessage.buttons.length,3);
  assert.deepEqual(normalizeMessageContent(packets[0].message).interactiveMessage.nativeFlowMessage.buttons.map(b=>JSON.parse(b.buttonParamsJson).id),['nonce|start','nonce|settings','nonce|faq']);
  const context=normalizeMessageContent(packets[1].message).interactiveMessage.contextInfo;assert.equal(context.stanzaId,'original-order');assert.equal(context.quotedMessage.conversation,'Token 47');
});

test('malformed and non-string responses are ignored while wrapped replies work',()=>{
  const response=paramsJson=>({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson}}});
  for(const value of ['{','null','{"id":42}','{"id":{}}','{}'])assert.equal(replyId(response(value)),'');
  assert.equal(replyId({ephemeralMessage:{message:{viewOnceMessage:{message:response('{"id":"nonce|settings"}')}}}}),'nonce|settings');
});

test('native-only URL rejection falls back once to the quoted clickable link',async()=>{
  const sent=[],quoted={key:{id:'order',remoteJid:'test@s.whatsapp.net',fromMe:true},message:{conversation:'Token 47'}};let attempts=0;
  const sock={menuMode:'native',user:{id:'919876543219@s.whatsapp.net'},relayMessage:async()=>{attempts++;throw new Error('Rejected');},sendMessage:async(jid,message,options)=>{sent.push({message,options});return {key:{id:'link'}};}};
  assert.equal((await sendLink(sock,'test@s.whatsapp.net','Token found','https://example.test/view/job#secret','Open & Print',{quoted})).key.id,'link');
  assert.equal(attempts,1);assert.equal(sent.length,1);assert.match(sent[0].message.text,/https:\/\/example.test\/view\/job#secret/);assert.equal(sent[0].options.quoted,quoted);
});

test('failed native and poll sends produce one numbered fallback menu',async()=>{
  const sent=[],sock={menuMode:'auto',user:{id:'919876543219@s.whatsapp.net'},relayMessage:async()=>{throw new Error('Rejected');},sendMessage:async(jid,message)=>{sent.push(message);if(message.poll)throw new Error('Poll rejected');return {key:{id:'numbered'}};}};
  assert.equal((await sendMenu(sock,'test@s.whatsapp.net','Welcome',[{id:'nonce|settings',label:'Settings'}])).key.id,'numbered');
  assert.equal(sent.length,2);assert.ok(sent[0].poll);assert.match(sent[1].text,/#1  Settings/);
});
