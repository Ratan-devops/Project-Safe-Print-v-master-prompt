export class IngressGuard {
  constructor({clock=Date.now,once=()=>true}={}){this.clock=clock;this.once=once;this.liveSince=0;this.sent=new Map();}
  connected(){if(!this.liveSince)this.liveSince=this.clock();}
  reset(){this.liveSince=0;this.sent.clear();}
  remember(key){if(key?.id)this.sent.set(key.id,this.clock()+20*60_000);}
  accept(message,role){
    for(const [id,deadline]of this.sent)if(deadline<=this.clock())this.sent.delete(id);
    const key=message.key||{};
    if(!key.id||key.fromMe||this.sent.has(key.id))return false;
    const raw=message.messageTimestamp;
    const timestamp=Number(raw?.toNumber?raw.toNumber():raw);
    const ms=timestamp>1e12?timestamp:timestamp*1000;
    if(raw!=null&&Number.isFinite(ms)&&this.liveSince&&ms<this.liveSince-2000)return false;
    return this.once(`ingress:${role}:${key.remoteJid}:${key.id}`);
  }
}
