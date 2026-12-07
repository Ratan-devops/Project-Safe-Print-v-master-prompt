import makeWASocket,{useMultiFileAuthState,downloadContentFromMessage,normalizeMessageContent,jidNormalizedUser,DisconnectReason} from '@whiskeysockets/baileys';
import { resolve } from 'node:path';
import { resetAuth } from './auth.js';
import { MenuPolls } from './polls.js';
import { sendMenu,sendLink,replyId } from './buttons.js';
import { shopTransport,viewerChecker } from './access.js';
import { MAX_BYTES } from './pdf.js';
import { IngressGuard } from './ingress.js';
import { Outbox } from './outbox.js';

export class BotClient {
  constructor({role,root,login,baseUrl,onInput,onReady=()=>{},makeSocket=makeWASocket,loadAuth=useMultiFileAuthState,clearAuth=resetAuth,once=()=>true,isServiceNumber=()=>false,clock=Date.now}){
    Object.assign(this,{role,root,login,onInput,onReady,makeSocket,loadAuth,clearAuth});
    this.directory=resolve(root,role==='shop'?'auth-shop':'auth');this.generation=0;this.writes=Promise.resolve();this.routes=new Map();this.polls=new MenuPolls();this.stopped=false;this.paused=false;this.connecting=false;this.busy=false;
    this.login.buttonFormat='view-once-v2';
    this.chatMenuModes=new Map();
    this.login.diagnostics={received:0,own:0,replies:0,nativeSubmitted:0,nativeFailed:0,buttonReplies:0,issue:'none'};
    this.guard=new IngressGuard({clock,once});this.isServiceNumber=isServiceNumber;
    this.menuMode=['native','compatible'].includes(process.env.MENU_MODE)?process.env.MENU_MODE:'auto';this.login.menuMode=this.menuMode;this.staleReplies=new Map();this.outbox=new Outbox(clock);
    const self=this,check=viewerChecker(baseUrl),route=jid=>this.routes.get(jid)||jid;
    this.wire={get user(){return self.socket?.user;},get menuMode(){return self.menuMode;},menuModeFor:jid=>this.chatMenuModes.get([...this.routes].find(([,route])=>route===jid)?.[0]||jid)||this.menuMode,polls:this.polls,
      sendMessage:async(jid,content,options)=>{const result=await this.requireSocket().sendMessage(jid,content,options);this.guard.remember(result?.key);this.outbox.record(result?.key,result?.message,this.aliases(jid));this.login.diagnostics.replies++;return result;},
      relayMessage:async(jid,message,options)=>{
        this.guard.remember({id:options.messageId});this.outbox.record({id:options.messageId,remoteJid:jid},message,this.aliases(jid));
        try{const result=await this.requireSocket().relayMessage(jid,message,options);this.login.diagnostics.replies++;this.login.diagnostics.nativeSubmitted++;return result;}
        catch(error){this.login.diagnostics.nativeFailed++;this.login.diagnostics.issue='A native button send failed.';throw error;}
      }};
    this.transport={text:(jid,text)=>this.wire.sendMessage(route(jid),{text}),menu:(jid,text,options)=>sendMenu(this.wire,route(jid),text,options),
      link:(jid,...args)=>shopTransport(this.wire,check,sendLink)(route(jid),...args),image:(jid,image,caption)=>this.wire.sendMessage(route(jid),{image,caption})};
  }
  get number(){const id=this.socket?.user?.id||this.auth?.state.creds.me?.id;const value=id?jidNormalizedUser(id).split('@')[0]:null;return /^\d+$/.test(value||'')?value:null;}
  get ready(){return !this.paused&&!this.stopped&&this.login.state==='connected';}
  requireSocket(){if(!this.ready)throw new Error(`${this.role} bot is not connected`);return this.socket;}
  aliases(jid){return [...this.routes].filter(([identity,route])=>identity===jid||route===jid).flat();}
  async verifyPhone(number){const result=await withTimeout(this.requireSocket().onWhatsApp(number),8000);return result?.some(contact=>contact.exists===true)||false;}
  async start(){this.auth=await this.loadAuth(this.directory);return this.connect();}
  async connect(){
    if(this.stopped||this.paused||this.connecting)return;
    this.connecting=true;const generation=this.generation;
    try{
      const socket=this.makeSocket({auth:this.auth.state,syncFullHistory:false,markOnlineOnConnect:false,getMessage:async key=>this.outbox.get(key)});this.socket=socket;
      const current=()=>!this.stopped&&!this.paused&&this.socket===socket&&this.generation===generation;
      socket.ev.on('creds.update',()=>{this.writes=this.writes.catch(()=>{}).then(()=>current()?this.auth.saveCreds():undefined);this.writes.catch(()=>{this.login.diagnostics.issue='Could not save this bot login.';});});
      socket.ev.on('connection.update',update=>{
        if(!current())return;
        if(update.qr){this.login.qr=update.qr;this.login.state='waiting';console.log(`${this.role} bot: login QR ready on /qr`);}
        if(update.connection==='open'){this.guard.connected();this.connecting=false;this.login.qr=null;this.login.state='connected';this.login.diagnostics.issue='none';console.log(`${this.role} bot connected.`);this.onReady(this);}
        if(update.connection==='close'){
          this.connecting=false;this.login.qr=null;
          const code=update.lastDisconnect?.error?.output?.statusCode,blocked=String(update.lastDisconnect?.error?.message||'').includes('EACCES');
          this.login.state=blocked?'network-blocked':'waiting';this.login.diagnostics.issue=blocked?'This environment blocked WhatsApp access.':`WhatsApp disconnected${Number.isInteger(code)?` (${code})`:''}.`;
          clearTimeout(this.retry);
          if(code===DisconnectReason.connectionReplaced){this.paused=true;this.login.state='paused';this.login.diagnostics.issue='Another instance replaced this connection. Stop duplicate bot processes.';return;}
          if(code===DisconnectReason.loggedOut){void this.manage('regenerate',true).catch(()=>{});return;}
          this.retry=setTimeout(()=>void this.connect(),5000);
        }
      });
      socket.ev.on('messages.upsert',({messages,type})=>{if(!current()||type!=='notify')return;for(const message of messages)void this.incoming(message,socket,current);});
    }catch(error){this.connecting=false;this.login.diagnostics.issue='Could not create the WhatsApp connection.';if(!this.stopped&&!this.paused)this.retry=setTimeout(()=>void this.connect(),5000);}
  }
  async incoming(message,socket,current){
    const d=this.login.diagnostics,key=message.key||{};
    if(key.fromMe){d.own++;return;}
    if(!key.remoteJid||!message.message||!/@(?:s\.whatsapp\.net|lid)$/.test(key.remoteJid))return;
    if(!this.guard.accept(message,this.role)){d.ignored=(d.ignored||0)+1;return;}
    const content=normalizeMessageContent(message.message)||{};
    if(content.protocolMessage||content.senderKeyDistributionMessage||content.reactionMessage)return;
    d.received++;
    try{
      const jid=key.remoteJid;let text=content.conversation||content.extendedTextMessage?.text||'';
      let pn=key.remoteJidAlt?.endsWith('@s.whatsapp.net')?key.remoteJidAlt:null;
      if(jid.endsWith('@s.whatsapp.net'))pn=jid;
      if(!pn)pn=await socket.signalRepository?.lidMapping?.getPNForLID(jid);
      if(!current())return;
      if(!pn){d.issue='Unable to resolve the sender’s phone identity.';await this.transport.text(jid,'Unable to verify your WhatsApp identity. Please try again shortly.');return;}
      const identity=jidNormalizedUser(pn);this.routes.set(identity,jid);
      if(this.isServiceNumber(identity.split('@')[0]))return;
      if(/^\/(text|buttons)$/i.test(text.trim())){this.chatMenuModes.set(identity,text.trim().toLowerCase()==='/text'?'text':'auto');text='Hi';}
      if(/^\/?ping$/i.test(text.trim())){await this.transport.text(jid,`Project Safe ${this.role} bot is online. Send Hi to open the menu.`);return;}
      const pollAction=this.polls.action({...message,message:content},identity);
      if(pollAction===''){
        d.ignored=(d.ignored||0)+1;d.issue='An old or invalid menu response was ignored. Send a fresh Hi.';
        if(content.pollUpdateMessage?.pollCreationMessageKey?.fromMe&&Date.now()-(this.staleReplies.get(identity)||0)>60_000){this.staleReplies.set(identity,Date.now());await this.transport.text(identity,'That menu has expired. Send Hi for a fresh menu.');}
        return;
      }
      const media=content.imageMessage||content.documentMessage;
      if(replyId(content))d.buttonReplies++;
      const input={id:key.id,action:pollAction||replyId(content),text,senderPhone:identity.split('@')[0],unsupported:!text&&!replyId(content)&&!media&&!pollAction,fileName:media?.fileName||'',mimeType:media?.mimetype||''};
      if(media)input.media=async()=>{
        if(Number(media.fileLength)>MAX_BYTES)throw new Error('Maximum file size is 16 MB.');
        const stream=await downloadContentFromMessage(media,content.imageMessage?'image':'document');let size=0;const chunks=[];
        for await(const chunk of stream){size+=chunk.length;if(size>MAX_BYTES)throw new Error('Maximum file size is 16 MB.');chunks.push(chunk);}return Buffer.concat(chunks);
      };
      await this.onInput(identity,input);
    }catch(error){d.issue='A message or reply failed. Check the bot connection and try again.';console.error(`${this.role} bot message failed: ${error.name}`);}
  }
  async manage(action,revoked=false){
    if(!['logout','regenerate','reconnect'].includes(action))throw new Error('Invalid login action');
    if(this.busy)throw new Error('A login action is already running');
    this.busy=true;const wasConnected=this.ready,old=this.socket;
    this.paused=true;this.connecting=false;this.generation++;clearTimeout(this.retry);this.login.qr=null;
    this.guard.reset();
    try{
      if(action==='reconnect'){
        old?.end(new Error('Reconnect requested'));this.paused=false;this.login.state='waiting';await this.connect();return {state:this.login.state};
      }
      if(!revoked&&this.auth?.state.creds.registered){
        if(!wasConnected)throw new Error('Reconnect this bot or unlink it on your phone before resetting its login.');
        await withTimeout(old.logout('Project Safe login management'),8000);
      }
      old?.end(new Error('Login change'));
      await this.writes.catch(()=>{});await this.clearAuth(this.root,this.role);
      this.auth=await this.loadAuth(this.directory);this.polls.clear();this.outbox.clear();this.routes.clear();this.chatMenuModes.clear();
      this.login.state=action==='logout'?'paused':'waiting';this.login.diagnostics.issue='none';
      if(action==='regenerate'&&!this.stopped){this.paused=false;await this.connect();}
      return {state:this.login.state};
    }catch(error){old?.end(new Error('Login management failed'));this.login.state='paused';this.login.diagnostics.issue=error.message;throw error;}
    finally{this.busy=false;}
  }
  stop(){this.stopped=true;this.paused=true;this.generation++;clearTimeout(this.retry);this.socket?.end(new Error('Stopping'));this.polls.clear();this.outbox.clear();this.routes.clear();this.chatMenuModes.clear();}
  cleanup(sessions){this.polls.cleanup();this.outbox.cleanup();for(const identity of this.routes.keys())if(!sessions.has(identity)){this.routes.delete(identity);this.staleReplies.delete(identity);this.chatMenuModes.delete(identity);}}
}
async function withTimeout(promise,ms){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Could not confirm logout. Unlink this bot in WhatsApp Linked devices, then retry.')),ms);})]);}finally{clearTimeout(timer);}}
