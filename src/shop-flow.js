import { randomBytes } from 'node:crypto';
import { textMenuAction } from './buttons.js';
import { shopQr } from './qr.js';

export class ShopFlow {
  constructor(store,transport,baseUrl,customerNumber){this.store=store;this.tx=transport;this.baseUrl=baseUrl.replace(/\/$/,'');this.customerNumber=customerNumber;this.sessions=new Map();this.locks=new Map();}
  handle(jid,input){const task=(this.locks.get(jid)||Promise.resolve()).catch(()=>{}).then(()=>this.process(jid,input));this.locks.set(jid,task);return task.finally(()=>{if(this.locks.get(jid)===task)this.locks.delete(jid);});}
  async process(jid,input){
    if(!this.store.once(`shop:${jid}:${input.id}`))return;
    let s=this.sessions.get(jid);if(!s){s={};this.sessions.set(jid,s);}s.touched=this.store.clock();
    const menu=(text,options)=>{s.nonce=randomBytes(6).toString('hex');s.actions=new Map(options);return this.tx.menu(jid,text,options.map(([action,label])=>({id:`${s.nonce}|${action}`,label})));};
    const home=()=>{s.state='home';return menu('🖨️ Project Safe · Shopkeeper\nFind a print token or create a QR for your counter. Send Help for guidance.',[['find','Find token'],['orders','Active orders'],['qr','Generate shop QR']]);};
    try{
      const text=input.text?.trim()||'';
      let action=textMenuAction(text,s.actions);
      if(input.action){const [nonce,...parts]=input.action.split('|');action=parts.join('|');if(nonce!==s.nonce||!s.actions?.has(action))return this.tx.text(jid,'This menu has expired. Use the latest menu.');}
      if(/^(home|cancel|stop|exit)$/i.test(text))return home();
      const ft=text.match(/^(?:ft|find)\s*(\d{2,3})$/i);
      const token=ft?.[1]||(s.state==='token'&&/^\d{2,3}$/.test(text)?text:null);
      if(!input.senderPhone)return this.tx.text(jid,'Unable to verify your shop number. Try again after reconnecting.');
      if(token||action.startsWith('token:')){
        const job=this.store.find(input.senderPhone,token||action.slice(6));
        if(!job)return menu('No active order found for this token at your shop. It may have expired or been terminated.',[['find','Try another token'],['home','Home']]);
        const settings=JSON.parse(job.settings);
        return this.tx.link(jid,`*Token ${job.token} found*\n${settings.pages} pages · ${settings.copies} copies · ${settings.mode==='b'?'B/W':'Colour'} · ${settings.size}\nExpires ${new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'}).format(job.expires)} IST`,`${this.baseUrl}/view/${job.id}#${this.store.linkSecret(job.id)}`,'Open & Print',{quoted:this.store.notice(job.id)||undefined});
      }
      if(action==='home')return home();
      if(action==='find'){s.state='token';return menu('Enter the 2–3 digit collection token, or send FT 47 (using your customer’s token).',[['orders','Choose active order'],['home','Cancel']]);}
      if(action==='orders'||action.startsWith('orders:')){
        const jobs=this.store.shopActive(input.senderPhone);s.state='orders';
        const requested=action==='orders'?0:Number(action.slice(7)),last=Math.max(0,Math.ceil(jobs.length/8)-1),page=Math.max(0,Math.min(Number.isInteger(requested)?requested:0,last));
        const options=jobs.slice(page*8,page*8+8).map(j=>[`token:${j.token}`,`Token ${j.token}`]);
        if(page>0)options.push([`orders:${page-1}`,'Previous']);if(page<last)options.push([`orders:${page+1}`,'Next']);options.push(['home','Home']);
        return menu(jobs.length?`Select an active print order. Page ${page+1} of ${last+1}.`:'No active print orders at your shop.',options);
      }
      if(action==='qr'||/^qr$/i.test(text)){
        const customer=this.customerNumber();
        if(!customer)return menu('The customer bot must be linked before we can create your shop QR.',[['qr','Try again'],['home','Home']]);
        const qr=await shopQr(customer,input.senderPhone);
        await this.tx.image(jid,qr.image,`Your shop QR\nShop: +${input.senderPhone}\nCustomers scan it, then tap Send in WhatsApp to open the print settings.\n${qr.url}`);
        return menu('Place this QR at your counter. It remains valid while the customer bot number stays the same.',[['qr','Generate again'],['home','Home']]);
      }
      if(action==='help'||/^help$/i.test(text))return menu('FT 47 finds token 47 at your shop only. Links expire after 15 minutes or when the customer ends the order. Opening and printing do not prove the paper printed successfully. Shop QR opens the customer bot with your number prefilled.',[['home','Home']]);
      return home();
    }catch(error){return menu(error.code==='VIEWER_UNAVAILABLE'?'The viewer is temporarily unavailable. Your token and expiry have not changed.':'We could not complete that action. Please try again.',[['home','Home']]);}
  }
  cleanup(){for(const [jid,s]of this.sessions)if(s.touched+20*60_000<=this.store.clock())this.sessions.delete(jid);}
}
