import { generateWAMessageFromContent, generateMessageIDV2, normalizeMessageContent, proto } from '@whiskeysockets/baileys';
import { randomBytes } from 'node:crypto';

// Experimental native-flow transport. Real phone rendering must be verified before deployment.
// Use reviewed protocol structures directly; no third-party helper gets access to auth state.
export async function sendMenu(sock,jid,text,options) {
  if(!options.length||options.length>12)throw new Error('Menus need 1–12 choices');
  const mode=sock.menuModeFor?.(jid)||sock.menuMode;
  if(mode==='text')return sock.sendMessage(jid,{text:numberedMenu(text,options)});
  const buttons=options.length<=3?options.map(o=>({name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:o.label,id:o.id})})):
    [{name:'single_select',buttonParamsJson:JSON.stringify({title:'☰',sections:[{title:'Project Safe',rows:options.map(o=>({id:o.id,title:o.label}))}]})}];
  const automatic=!['native','compatible'].includes(mode);
  // The receiving phone now displays this format. Put the complete body and
  // its controls in one card; fallback messages are sent only on failure.
  if(mode==='native'||(automatic&&options.length<=3)){
    try { return await withDeadline(sendNative(sock,jid,text,buttons),4000); }
    catch {
      console.warn('Native menu unavailable; trying compatible tappable choices.');
    }
  }
  let bodySent=false;
  try {
    const secret=randomBytes(32),values=options.map((o,i)=>`${i+1}. ${o.label}`);
    if(!bodySent&&text.length>240){await sock.sendMessage(jid,{text});bodySent=true;}
    const name=bodySent?'Project Safe · Choose one option':text.replace(/\*/g,'');
    const poll=await sock.sendMessage(jid,{poll:{name,values,selectableCount:1,messageSecret:secret}});
    sock.polls?.record(poll,jid,secret,options.map((o,i)=>({...o,value:values[i]})),[sock.user?.id,sock.user?.lid].filter(Boolean).map(id=>id.replace(/:\d+@/,'@')));
    return poll;
  }catch{
    console.warn('Clickable menu transport failed; a text fallback is available.');
    return sock.sendMessage(jid,{text:(bodySent?'':text+'\n\n')+options.map((o,i)=>`#${i+1}  ${o.label}`).join('\n')+'\nMenus are temporarily unavailable. Reply # and the option number to continue.'});
  }
}
function numberedMenu(text,options){return `${text}\n\n${options.map((option,i)=>`#${i+1}  ${option.label}`).join('\n')}\n\nTap a choice if it appears, or reply # and the option number.`;}
async function withDeadline(promise,ms){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Menu transport timed out')),ms);})]);}finally{clearTimeout(timer);}}
export function textMenuAction(text,actions) {
  if(!actions)return '';
  const value=String(text||'').trim(), numbered=value.match(/^#\s*([1-9]\d?)$/);
  if(numbered)return [...actions.keys()][Number(numbered[1])-1]||'';
  const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,'');
  const aliases={print:'start',done:'done',send:'send',received:'received'};
  const exact=[...actions].find(([action,label])=>normalize(label)===normalize(value)||action===value.toLowerCase()||action===aliases[value.toLowerCase()]);
  return exact?.[0]||'';
}
export async function sendLink(sock,jid,text,url,label,options={}) {
  const mode=sock.menuModeFor?.(jid)||sock.menuMode;
  const buttons=[{name:'cta_url',buttonParamsJson:JSON.stringify({display_text:label,url,merchant_url:url})}];
  if(!['text','compatible'].includes(mode)){
    try{return await withDeadline(sendNative(sock,jid,`${text}\n\n${url}`,buttons,options),4000);}
    catch{console.warn('URL button unavailable; sending the document link.');}
  }
  return sock.sendMessage(jid,{text:`${text}\n\n${url}`,linkPreview:null},options);
}
async function sendNative(sock,jid,text,buttons,options={}) {
  const content=proto.Message.fromObject({
    messageContextInfo:{deviceListMetadata:{},deviceListMetadataVersion:2},
    interactiveMessage:{body:{text},footer:{text:'Project Safe'},nativeFlowMessage:{buttons}}
  });
  const userJid=sock.user.id;
  // Preserve quote context, then use the user's view-once native-flow reference.
  // This is a protocol envelope; it does not make the print document view-once.
  const generated=generateWAMessageFromContent(jid,content,{userJid,messageId:generateMessageIDV2(userJid),...options});
  generated.message=proto.Message.fromObject({viewOnceMessage:{message:generated.message}});
  await sock.relayMessage(jid,generated.message,{messageId:generated.key.id,additionalNodes:[{tag:'biz',attrs:{},content:[{tag:'interactive',attrs:{type:'native_flow',v:'1'},content:[{tag:'native_flow',attrs:{name:'mixed',v:'9'}}]}]}]});
  return generated;
}
export function replyId(message) {
  try {
    const content=normalizeMessageContent(message)||{};
    const id=content.buttonsResponseMessage?.selectedButtonId || content.listResponseMessage?.singleSelectReply?.selectedRowId || content.templateButtonReplyMessage?.selectedId || JSON.parse(content.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson||'{}').id;
    return typeof id==='string'?id:'';
  }catch{return '';}
}
