import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { loginPage } from './login.js';
import { isLocalAdmin,validAdminAction,validAdminToken } from './admin.js';
import { staticAsset,byteRange } from './assets.js';
import { acquireRuntimeLock } from './runtime-lock.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function startServer(store,port=Number(process.env.PORT||5000),host=process.env.HOST||'127.0.0.1',login=null) {
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store, private, max-age=0');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    try {
      const path=new URL(req.url,'http://localhost').pathname;
      if(req.method==='POST'&&path==='/admin/stop'&&login?.stop){
        const port=server.address().port;
        if(!isLocalAdmin(req,port)){res.writeHead(403);return res.end();}
        let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>1024){res.writeHead(413);return res.end();}}
        let body;try{body=JSON.parse(raw);}catch{res.writeHead(400);return res.end();}
        if(!validAdminToken(req,port,login.csrf,body)){res.writeHead(403);return res.end();}
        res.setHeader('Content-Type','application/json');res.end('{"ok":true}');setImmediate(login.stop);return;
      }
      if(req.method==='POST'&&path==='/admin/login'&&login?.control){
        const port=server.address().port;
        if(!isLocalAdmin(req,port)){res.writeHead(403);return res.end('Local login control only.');}
        let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>1024){res.writeHead(413);return res.end();}}
        let body;try{body=JSON.parse(raw);}catch{res.writeHead(400);return res.end();}
        if(!validAdminAction(req,port,login.csrf,body)){res.writeHead(403);return res.end('Invalid login action. Reload the login page.');}
        try{const result=await login.control(body.role,body.action);res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({ok:true,...result}));}
        catch(error){res.writeHead(409,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:error.message}));}
      }
      if(req.method==='GET') {
        const documentPath=path.match(/^\/api\/document\/([a-f0-9]{32})$/);
        if(documentPath){
          const job=store.viewer(documentPath[1],req.headers['x-print-session']);
          const bytes=store.readFile(job.file,job.customer);let range;
          res.setHeader('Content-Type','application/pdf');res.setHeader('Accept-Ranges','bytes');
          try{range=byteRange(req.headers.range,bytes.length);}catch{res.writeHead(416,{'Content-Range':`bytes */${bytes.length}`});return res.end();}
          if(range){res.writeHead(206,{'Content-Range':`bytes ${range.start}-${range.end}/${bytes.length}`,'Content-Length':range.end-range.start+1});return res.end(bytes.subarray(range.start,range.end+1));}
          res.setHeader('Content-Length',bytes.length);return res.end(bytes);
        }
        if(path==='/qr'&&login){
          if(!isLocalAdmin(req,server.address().port)){res.writeHead(403);return res.end('Login is available only on this computer.');}
          res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(loginPage(login));
        }
        const assets={ '/login.js':['public/login.js','text/javascript'], '/viewer.js':['public/viewer.js','text/javascript'], '/style.css':['public/style.css','text/css'], '/pdf.mjs':['node_modules/pdfjs-dist/build/pdf.mjs','text/javascript'], '/pdf.worker.mjs':['node_modules/pdfjs-dist/build/pdf.worker.mjs','text/javascript'] };
        if(path==='/health') {res.setHeader('Content-Type','application/json');return res.end('{"ok":true}');}
        if(/^\/view\/[a-f0-9]{32}$/.test(path)) {res.setHeader('Content-Type','text/html; charset=utf-8'); return res.end(await readFile(resolve(root,'public/index.html')));}
        const asset=await staticAsset(root,path,req.headers['accept-encoding']||'');
        if(asset){for(const [key,value]of Object.entries(asset.headers))res.setHeader(key,value);if(req.headers['if-none-match']===asset.headers.ETag){res.writeHead(304);return res.end();}res.setHeader('Content-Length',asset.body.length);return res.end(asset.body);}
      }
      if(req.method==='POST' && /^\/api\/(claim|status|document)$/.test(path)) {
        // JSON-only requests, no CORS and no cookie authentication.
        if(!req.headers['content-type']?.startsWith('application/json')) {res.writeHead(415);return res.end();}
        let raw='';for await(const chunk of req) {raw+=chunk;if(raw.length>4096) {res.writeHead(413);return res.end();}}
        const body=JSON.parse(raw);
        if(!body||typeof body.id!=='string'||! /^[a-f0-9]{32}$/.test(body.id)||typeof body.session!=='string'||! /^[a-f0-9]{64}$/.test(body.session)) throw new Error('Invalid request');
        if(path==='/api/claim') {const result=store.claim(body.id,body.secret,body.session);res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(result));}
        const j=store.viewer(body.id,body.session);
        if(path==='/api/status') {res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({alive:true,expires:j.expires}));}
        res.setHeader('Content-Type','application/pdf');return res.end(store.readFile(j.file,j.customer));
      }
      res.writeHead(404);res.end('Page not found');
    } catch(e) {
      const known=/Order |access ended|Invalid link|two-opening|expired|Invalid request|session/i.test(e.message);
      res.writeHead(known?410:400,{'Content-Type':'application/json'});
      res.end(JSON.stringify({alive:false,error:known?e.message:'Unable to open document'}));
    }
  });
  const cleanup=setInterval(()=>store.cleanup(),10_000);cleanup.unref();
  server.headersTimeout=10_000;server.requestTimeout=15_000;server.keepAliveTimeout=5000;server.maxHeadersCount=64;
  server.on('close',()=>clearInterval(cleanup));
  server.listen(port,host,()=>console.log(`Project Safe viewer: http://${host}:${server.address().port}`));
  return server;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const release=acquireRuntimeLock(resolve(root,'data'));process.once('exit',release);
  const store=new Store(resolve(root,'data')),server=startServer(store);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>{store.close();process.exit(0);}));
}
