import { randomBytes } from 'node:crypto';
import { phone, printCode, MINUTE } from './store.js';
import { imagesToPdf, checkPdf, normalizeImage, MAX_BYTES, MAX_PHOTO_BYTES } from './pdf.js';
import { messages } from './messages.js';
import { textMenuAction } from './buttons.js';
import { fileKind } from './file-kind.js';

export class Flow {
  constructor(store,transport,baseUrl,options={}){
    this.store=store;this.tx=transport;this.baseUrl=baseUrl.replace(/\/$/,'');
    this.shopTx=options.shopTransport||transport;this.canSubmit=options.canSubmit||(()=>true);
    this.isBotNumber=options.isBotNumber||(()=>false);this.sessions=new Map();this.locks=new Map();
    this.verifyShop=options.verifyShop|| (async()=>true);
  }
  handle(jid,input){
    const next=(this.locks.get(jid)||Promise.resolve()).catch(()=>{}).then(()=>this.process(jid,input));
    this.locks.set(jid,next);return next.finally(()=>{if(this.locks.get(jid)===next)this.locks.delete(jid);});
  }
  reset(jid){const old=this.sessions.get(jid);for(const file of old?.files||[])this.store.removeFile(file);if(old?.file)this.store.removeFile(old.file);this.sessions.delete(jid);}
  async process(jid,input){
    if(!this.store.once(`customer:${jid}:${input.id}`))return;
    const owner=this.store.customer(jid),prefs=this.store.prefs(owner),t=messages(prefs.language);
    let s=this.sessions.get(jid);
    if(s&&!['active','sending'].includes(s.state)&&s.touched+5*MINUTE<=this.store.clock()){this.reset(jid);s=null;await this.tx.text(jid,t.expired);}
    if(!s){s={state:'home',files:[],settings:{...prefs,copies:1}};this.sessions.set(jid,s);}
    s.touched=this.store.clock();this.store.touch(owner);
    const menu=(text,options)=>{s.nonce=randomBytes(6).toString('hex');s.actions=new Map(options);return this.tx.menu(jid,text,options.map(([action,label])=>({id:`${s.nonce}|${action}`,label})));};
    const home=(notice='')=>{s.state='home';return menu(notice?`${notice}\n\n${t.welcome}`:t.welcome,[['start',t.print],['settings',t.settings],['faq',t.faq]]);};
    const cancel=notice=>{
      this.reset(jid);
      s={state:'home',touched:this.store.clock(),files:[],settings:{...prefs,copies:1}};
      this.sessions.set(jid,s);
      return home(notice);
    };
    const shopPrompt=`${t.shop}\n\n${t.cancelTip}`;
    const clearDraft=()=>{for(const file of s.files)this.store.removeFile(file);if(s.file)this.store.removeFile(s.file);s.files=[];s.file=null;s.imageBytes=0;s.pages=0;};
    const pickFile=()=>{s.state='type';return menu(t.file,[['pdf','📄 PDF'],['photos','🖼️ '+t.photos],['other',t.otherFiles]]);};
    const checkShop=async()=>{
      s.shopVerified=false;
      try{
        if(!await this.verifyShop(s.shop)){s.state='shop';return menu(t.noWhatsApp,[['shop-change',t.change],['cancel',t.cancel]]);}
      }catch{s.state='verify';return menu(t.shopCheckFailed,[['verify-shop',t.retry],['shop-change',t.change],['cancel',t.cancel]]);}
      s.shopVerified=true;
      if(s.shopFromQr)return orderMode();
      s.state='confirm';
      return menu(`${t.confirm}\n\n+${s.shop}\n${t.shopFound}`,[['shop-yes',t.yes],['shop-change',t.change],['cancel',t.cancel]]);
    };
    const selectShop=(number,fromQr)=>{
      const shop=phone(number);
      if(this.isBotNumber(shop))return this.tx.text(jid,t.realShop);
      s.shop=shop;s.shopFromQr=fromQr;
      return checkShop();
    };
    const orderMode=()=>{s.state='order-mode';return menu(`${t.quickQuestion}\n\nShop: +${s.shop}\n${t.copies}: ${s.settings.copies} · ${s.settings.mode==='b'?t.bw:t.colour} · ${s.settings.size}\n\n${t.cancelTip}`,[['defaults',t.useDefaults],['customize',t.customize],['cancel',t.cancel]]);};
    const review=(notice='')=>{s.state='review';return menu(`${notice?notice+'\n\n':''}${t.review}\n\nShop: +${s.shop}\nPages: ${s.pages} · ${t.copies}: ${s.settings.copies}\n${s.settings.mode==='b'?t.bw:t.colour} · ${s.settings.size}`,[['send',t.send],['copies',t.copies],['mode',t.mode],['size',t.size],['cancel',t.cancel]]);};
    const settings=()=>{s.state='settings';return menu(`${t.settings}\n\n${t.language}: ${{en:'English',hi:'हिन्दी',mr:'मराठी'}[prefs.language]}\n${t.mode}: ${prefs.mode==='b'?t.bw:t.colour}\n${t.size}: ${prefs.size}`,[['language',t.language],['mode',t.mode],['size',t.size],['orders',t.active],['home',t.home]]);};
    const active=job=>{s.state='active';s.job=job.id;return menu(`*Token ${job.token}*\n${t.until}: ${this.time(job.expires)}`,[['received',t.received],['delete',t.terminate],['orders',t.active]]);};
    const submit=async()=>{
      if(!this.canSubmit())return review(t.shopOffline);
      const job=this.store.prepare(owner,s.shop,s.file,{...s.settings,pages:s.pages});
      s.state='sending';s.actions=new Map();
      try{
        const notice=await this.shopTx.link(`${s.shop}@s.whatsapp.net`,`*Print token ${job.token}*\n${s.pages} pages · ${s.settings.copies} copies · ${s.settings.mode==='b'?'B/W':'Colour'} · ${s.settings.size}\n\nOpen within 15 minutes.\nFind this order again: *FT ${job.token}*`,`${this.baseUrl}/view/${job.id}#${job.secret}`,'Open & Print');
        this.store.activate(job.id);s.job=job.id;s.file=null;s.state='active';
        try{this.store.rememberNotice(job.id,notice);}catch{console.warn('Order sent, but its quoted-message reference could not be saved.');}
      }catch(error){this.store.finish(job.id,'failed');s.file=null;s.state='home';return menu(error.code==='VIEWER_UNAVAILABLE'?t.viewerUnavailable:t.failed,[['start',t.print],['home',t.home]]);}
      return menu(`*Token ${job.token}*\n\n${t.sent}\n\n${t.until}: ${this.time(this.store.status(job.id).expires)}`,[['received',t.received],['delete',t.terminate],['home',t.home]]);
    };
    try{
      const text=input.text?.trim()||'';
      if(/^\/(cancel|stop)$/i.test(text)){
        if(s.state==='active'&&s.job&&this.store.status(s.job)?.state==='active'){
          this.store.finish(s.job,'cancelled',owner);
          return cancel(t.ended);
        }
        const hasDraft=!['home','active','orders','settings'].includes(s.state);
        return cancel(hasDraft?t.draftCancelled:'');
      }
      if(/^(hi|hello|menu|help)$/i.test(text)){
        if(s.file||s.files.length)return menu('You have an unfinished order. Continue it, or cancel the draft.',[['resume','Continue order'],['cancel',t.cancel]]);
        if(s.state==='active'&&s.job){const job=this.store.active(owner).find(job=>job.id===s.job);if(job)return active(job);}
        return home();
      }
      if(/^(?:ft|find)\s*\d{2,3}$/i.test(text))return this.tx.text(jid,t.shopBotOnly);
      let action=textMenuAction(text,s.actions);
      if(input.action){const [nonce,...parts]=input.action.split('|');action=parts.join('|');if(nonce!==s.nonce||!s.actions?.has(action))return this.tx.text(jid,t.stale);}
      if(/^terminate$/i.test(text))action=s.state==='active'&&s.job?'delete':'cancel';
      if(/^(cancel|stop|exit|home)$/i.test(text))action='cancel';
      if(action==='home'||action==='cancel')return cancel();
      const scanned=text.match(/^SHOP\s+([+\d\s()-]+)$/i);
      if(scanned){
        if(s.file||s.files.length)return this.tx.text(jid,t.finishDraft);
        if(this.store.quota(owner)>=5)return menu(t.limit,[['orders',t.active],['home',t.home]]);
        return await selectShop(scanned[1],true);
      }
      if(action==='start'){
        if(this.store.quota(owner)>=5)return menu(t.limit,[['orders',t.active],['home',t.home]]);
        this.reset(jid);this.sessions.set(jid,s={state:'shop',touched:this.store.clock(),files:[],settings:{...prefs,copies:1}});
        return menu(shopPrompt,[['cancel',t.cancel]]);
      }
      if(action==='settings')return settings();
      if(action==='resume')return s.file?review():menu(t.images,[['done',t.done],['cancel',t.cancel]]);
      if(action==='faq')return menu(t.privacy,[['home',t.home]]);
      if(action==='orders'){
        const jobs=this.store.active(owner);s.state='orders';s.job=null;
        return menu(jobs.length?t.choose:t.none,[...jobs.map(job=>[`job:${job.id}`,`${job.token} · ${job.shop}`]),['home',t.home]]);
      }
      if(action.startsWith('job:')){const job=this.store.active(owner).find(job=>job.id===action.slice(4));return job?active(job):menu(t.none,[['orders',t.active],['home',t.home]]);}
      if(action==='delete')return menu(t.delConfirm,[['delete-confirm',t.terminate],['keep',t.keep]]);
      if(action==='keep'){const job=this.store.active(owner).find(job=>job.id===s.job);return job?active(job):home();}
      if(action==='received'||action==='delete-confirm'){
        if(s.job)this.store.finish(s.job,action==='received'?'completed':'cancelled',owner);
        s.state='home';return menu(t.ended,[['start',t.print],['home',t.home]]);
      }
      if(action==='language')return menu(t.language,[['lang:en','English'],['lang:hi','हिन्दी'],['lang:mr','मराठी']]);
      if(action.startsWith('lang:')){this.store.prefs(owner,{language:action.slice(5)});return this.processHome(jid);}
      if(action==='mode')return menu(t.mode,[['mode:b',t.bw],['mode:c',t.colour],['back',t.back]]);
      if(action==='size')return menu(t.size,[['size:A4','A4'],['size:A3','A3'],['size:Legal','Legal']]);
      if(action==='copies')return menu(t.copies,Array.from({length:10},(_,i)=>[`copies:${i+1}`,String(i+1)]));
      if(action.startsWith('mode:')||action.startsWith('size:')||action.startsWith('copies:')){
        const [key,value]=action.split(':');s.settings[key]=key==='copies'?Number(value):value;
        if(s.state==='review')return review();this.store.prefs(owner,{[key]:value});return this.processHome(jid);
      }
      if(action==='back')return s.state==='review'?review():settings();
      if(action==='verify-shop')return await checkShop();
      if(action==='shop-change'){s.state='shop';return menu(shopPrompt,[['cancel',t.cancel]]);}
      if(s.state==='shop'&&text)return await selectShop(text,false);
      if(action==='shop-yes')return s.shopVerified?orderMode():await checkShop();
      if(action==='filetypes')return pickFile();
      if(action==='other'){clearDraft();s.state='other';return menu(t.otherUpload,[['pdf',t.sendPdf],['filetypes',t.back]]);}
      if(action==='customize'){s.quick=false;return pickFile();}
      if(action==='defaults'){if(!s.shopVerified)return await checkShop();s.quick=true;s.state='auto-file';return menu(t.quickUpload,[['cancel',t.cancel]]);}
      if(action==='pdf'||action==='photos'){clearDraft();s.quick=false;s.state=action;return menu(action==='pdf'?t.upload:t.images,action==='pdf'?[['cancel',t.cancel]]:[['done',t.done],['cancel',t.cancel]]);}
      if(input.media){
        if(!['pdf','photos','auto-file','other'].includes(s.state))return this.tx.text(jid,t.startFirst);
        const bytes=await input.media();if(bytes.length>MAX_BYTES)throw new Error('Maximum file size is 16 MB.');
        const kind=fileKind(bytes,input),pdf=kind==='pdf';
        if(kind==='powerpoint'||kind==='word')return menu(kind==='powerpoint'?t.powerpoint:t.wordHelp,[['pdf',t.sendPdf],['filetypes',t.back]]);
        if(kind==='other')return menu(t.otherHelp,[['pdf',t.sendPdf],['filetypes',t.back]]);
        if(s.state==='other')s.state=pdf?'pdf':'photos';
        if(pdf){
          if(s.state==='photos'&&s.files.length)throw new Error('Finish or cancel your current photo set before uploading a PDF.');
          const result=await checkPdf(bytes);if(s.file)this.store.removeFile(s.file);s.file=this.store.putFile(owner,result.bytes);s.pages=result.pages;
          return s.quick?await submit():review();
        }
        if(s.files.length>=20)throw new Error('Maximum 20 photos per order.');
        const normalized=await normalizeImage(bytes);
        if((s.imageBytes||0)+normalized.length>MAX_PHOTO_BYTES)throw new Error('This photo set is too large. Tap Done or send fewer photos.');
        s.imageBytes=(s.imageBytes||0)+normalized.length;s.files.push(this.store.putFile(owner,normalized));s.state='photos';
        return menu(`✓ ${s.files.length} ${t.photos}\n${s.quick?t.quickPhotos:t.images}`,[['done',t.done],['cancel',t.cancel]]);
      }
      if(action==='done'&&s.state==='photos'){
        const result=await imagesToPdf(s.files.map(file=>this.store.readFile(file,owner)),s.settings.size,{normalized:true});
        s.file=this.store.putFile(owner,result.bytes);s.pages=result.pages;
        for(const file of s.files)this.store.removeFile(file);s.files=[];s.imageBytes=0;return s.quick?await submit():review();
      }
      if(s.state==='review'&&text){const parsed=printCode(text);if(parsed){Object.assign(s.settings,parsed);return review();}}
      if(action==='send'&&s.state==='review')return await submit();
      if(input.unsupported)return menu(input.word?t.word:t.unsupported,[['home',t.home],['cancel',t.cancel]]);
      if(s.state==='home')return home();return this.tx.text(jid,t.choose);
    }catch(error){return this.tx.text(jid,error.message.startsWith('Enter a valid')?t.shop:error.message);}
  }
  async processHome(jid){const s=this.sessions.get(jid),t=messages(this.store.prefs(this.store.customer(jid)).language);s.state='home';s.nonce=randomBytes(6).toString('hex');const options=[['start',t.print],['settings',t.settings],['faq',t.faq]];s.actions=new Map(options);return this.tx.menu(jid,t.welcome,options.map(([action,label])=>({id:`${s.nonce}|${action}`,label})));}
  time(ms){return new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'}).format(ms)+' IST';}
  cleanup(){for(const [jid,s]of this.sessions)if(s.state!=='sending'&&s.touched+(s.state==='active'?20:5)*MINUTE<=this.store.clock())this.reset(jid);this.store.cleanup();}
}
