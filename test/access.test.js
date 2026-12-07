import test from 'node:test';
import assert from 'node:assert/strict';
import {publicViewerUrl,viewerChecker,shopTransport} from '../src/access.js';
test('public viewer rejects localhost, credentials and private-style addresses',()=>{
  for(const url of ['http://127.0.0.1:5001','https://localhost','https://127.0.0.1','https://[::1]','https://printer.local','https://user:pass@print.example.org','https://print.example.org/view/a'])assert.equal(publicViewerUrl(url),null);
  assert.equal(publicViewerUrl('https://test-print.trycloudflare.com/'),'https://test-print.trycloudflare.com');
});
test('public viewer health failure stops dispatch before sending a message',async()=>{
  let sent=0;const transport=shopTransport({sendMessage:async()=>sent++},viewerChecker('https://test-print.trycloudflare.com',async()=>({ok:false})),async()=>{});
  await assert.rejects(transport('shop','order','url','Open'),{code:'VIEWER_UNAVAILABLE'});assert.equal(sent,0);
});
test('standard shop link remains sent if optional button fails',async()=>{
  const messages=[];const transport=shopTransport({sendMessage:async(jid,content)=>messages.push(content)},viewerChecker('https://test-print.trycloudflare.com',async()=>({ok:true,json:async()=>({ok:true})})),async()=>{throw new Error('button failed');});
  await transport('shop','Order','https://test-print.trycloudflare.com/view/id#secret','Open');
  assert.equal(messages.length,1);assert.match(messages[0].text,/#secret/);
});
