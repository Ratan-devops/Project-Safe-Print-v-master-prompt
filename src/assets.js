import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { brotliCompressSync,gzipSync,constants } from 'node:zlib';
const cache=new Map();
const files={'/login.js':['public/login.js','text/javascript'],'/viewer.js':['public/viewer.js','text/javascript'],'/style.css':['public/style.css','text/css'],'/pdf.mjs':['node_modules/pdfjs-dist/build/pdf.mjs','text/javascript'],'/pdf.worker.mjs':['node_modules/pdfjs-dist/build/pdf.worker.mjs','text/javascript']};
export async function staticAsset(root,path,encoding=''){
  let file=files[path];
  if(!file&&/^\/pdf-fonts\/[A-Za-z0-9_.-]+\.(?:pfb|ttf)$/.test(path))file=[`node_modules/pdfjs-dist/standard_fonts/${path.split('/').pop()}`,'application/octet-stream'];
  if(!file&&/^\/pdf-cmaps\/[A-Za-z0-9_.-]+\.bcmap$/.test(path))file=[`node_modules/pdfjs-dist/cmaps/${path.split('/').pop()}`,'application/octet-stream'];
  if(!file)return null;
  const key=resolve(root,file[0]);
  if(!cache.has(key))cache.set(key,readFile(key).then(raw=>({raw,gzip:gzipSync(raw),br:brotliCompressSync(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:4}}),etag:'"'+createHash('sha256').update(raw).digest('hex').slice(0,24)+'"'})).catch(error=>{cache.delete(key);throw error;}));
  const choices=String(encoding).split(',').map(value=>value.trim().match(/^(br|gzip)(?:;\s*q=([01](?:\.\d+)?))?$/)).filter(Boolean).map(value=>({name:value[1],quality:value[2]===undefined?1:Number(value[2])})).filter(value=>value.quality>0).sort((a,b)=>b.quality-a.quality);
  const data=await cache.get(key),format=choices[0]?.name||'raw';
  return {body:data[format],headers:{'Content-Type':file[1],'Cache-Control':'public, max-age=86400','Vary':'Accept-Encoding','ETag':data.etag,...(format==='raw'?{}:{'Content-Encoding':format})}};
}
export function byteRange(value,length){
  if(!value)return null;
  const found=value.match(/^bytes=(\d*)-(\d*)$/);
  if(!found||(!found[1]&&!found[2]))throw new Error('Invalid byte range');
  let start=found[1]?Number(found[1]):Math.max(0,length-Number(found[2]));
  const end=found[1]?(found[2]?Math.min(Number(found[2]),length-1):length-1):length-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=length||end<start)throw new Error('Invalid byte range');
  return {start,end};
}
