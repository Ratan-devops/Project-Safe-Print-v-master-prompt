import { timingSafeEqual } from 'node:crypto';

export function isLocalAdmin(req,port){
  const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const direct=[`127.0.0.1:${port}`,`localhost:${port}`].includes(req.headers.host);
  return local&&direct&&!req.headers['x-forwarded-for']&&!req.headers.forwarded;
}
export function validAdminToken(req,port,csrf,body){
  if(!isLocalAdmin(req,port)||req.headers.origin!==`http://${req.headers.host}`)return false;
  if(!req.headers['content-type']?.startsWith('application/json'))return false;
  if(typeof csrf!=='string'||csrf.length<32||typeof body?.token!=='string')return false;
  const expected=Buffer.from(csrf),actual=Buffer.from(body.token);
  return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
export function validAdminAction(req,port,csrf,body){return validAdminToken(req,port,csrf,body)&&['customer','shop'].includes(body.role)&&['logout','regenerate','reconnect'].includes(body.action);}
