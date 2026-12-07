import { createHash } from 'node:crypto';
import { decryptPollVote, jidNormalizedUser } from '@whiskeysockets/baileys';

// Store only our own short-lived menu polls. User-created polls remain unsupported.
export class MenuPolls {
  constructor(clock=Date.now){this.clock=clock;this.items=new Map();}
  record(message,jid,secret,options,creators){
    if(!message?.key?.id)return;
    this.cleanup();
    this.items.set(message.key.id,{message,jid:jidNormalizedUser(jid),secret,options,creators,expires:this.clock()+20*60_000});
  }
  getMessage(key){this.cleanup();return this.items.get(key.id)?.message.message;}
  action(message,identity){
    const update=message.message?.pollUpdateMessage;
    if(!update)return null;
    this.cleanup();const poll=this.items.get(update.pollCreationMessageKey?.id);
    if(!poll)return '';
    const voters=[message.key.remoteJid,message.key.remoteJidAlt,identity].filter(Boolean).map(jidNormalizedUser);
    if(!voters.includes(poll.jid)||message.key.fromMe)return '';
    for(const creator of poll.creators)for(const voter of new Set(voters)){
      let vote;
      try{vote=decryptPollVote(update.vote,{pollCreatorJid:creator,pollMsgId:poll.message.key.id,pollEncKey:poll.secret,voterJid:voter});}catch{continue;}
      if(vote.selectedOptions?.length!==1)return '';
      return poll.options.find(option=>createHash('sha256').update(option.value).digest().equals(Buffer.from(vote.selectedOptions[0])))?.id||'';
    }
    return '';
  }
  cleanup(){for(const [key,poll]of this.items)if(poll.expires<=this.clock())this.items.delete(key);}
  clear(){this.items.clear();}
}
