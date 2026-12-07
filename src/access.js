import { isIP } from 'node:net';

export function publicViewerUrl(value) {
  try {
    const url=new URL(value);
    const host=url.hostname.toLowerCase();
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||isIP(host)||host.startsWith('[')||!host.includes('.')||host==='localhost'||/\.(localhost|local|internal|test|example|invalid)$/.test(host))return null;
    return url.origin;
  }catch{return null;}
}
export function viewerChecker(base,fetcher=fetch) {
  let verifiedAt=0;
  return async()=>{
    const origin=publicViewerUrl(base);
    if(!origin){const error=new Error('A public HTTPS viewer is required');error.code='VIEWER_UNAVAILABLE';throw error;}
    if(Date.now()-verifiedAt<2000)return;
    try{
      const response=await fetcher(`${origin}/health`,{signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store'});
      if(!response.ok||(await response.json()).ok!==true)throw new Error('Health check failed');
      verifiedAt=Date.now();
    }catch{const error=new Error('The public viewer is unreachable');error.code='VIEWER_UNAVAILABLE';throw error;}
  };
}

export function shopTransport(sock,check,sendLink) {
  return async(jid,text,url,label,options={})=>{
    await check();
    try{return await sendLink(sock,jid,text,url,label,options);}
    catch{return sock.sendMessage(jid,{text:`${text}\n\n${url}`,linkPreview:null},options);}
  };
}
