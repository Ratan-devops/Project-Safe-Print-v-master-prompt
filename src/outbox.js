import { jidNormalizedUser } from '@whiskeysockets/baileys';
export class Outbox {
  constructor(clock=Date.now){this.clock=clock;this.items=new Map();}
  record(key,message,aliases=[]){
    if(!key?.id||!message)return;this.cleanup();
    if(this.items.size>=2048)this.items.delete(this.items.keys().next().value);
    this.items.set(key.id,{message,chats:new Set([key.remoteJid,...aliases].filter(Boolean).map(jidNormalizedUser)),until:this.clock()+20*60_000});
  }
  get(key){this.cleanup();const item=this.items.get(key?.id);if(!item||!key.remoteJid||!item.chats.has(jidNormalizedUser(key.remoteJid)))return undefined;return item.message;}
  cleanup(){for(const [id,item]of this.items)if(item.until<=this.clock())this.items.delete(id);}
  clear(){this.items.clear();}
}
