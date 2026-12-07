import { createRequire } from 'node:module';
import sharp from 'sharp';
import { phone } from './store.js';
const require=createRequire(import.meta.url),QRCode=require('qrcode-terminal/vendor/QRCode'),levels=require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

export function qrSvg(text){
  const qr=new QRCode(-1,levels.M);qr.addData(text);qr.make();
  const count=qr.getModuleCount();let cells='';
  for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))cells+=`<rect x="${x+4}" y="${y+4}" width="1" height="1"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${count+8} ${count+8}" width="720" height="720"><rect width="100%" height="100%" fill="white"/><g fill="black">${cells}</g></svg>`;
}
export function shopChatLink(customerBot,shopNumber){return `https://wa.me/${phone(customerBot)}?text=${encodeURIComponent(`SHOP ${phone(shopNumber)}`)}`;}
export async function shopQr(customerBot,shopNumber){const url=shopChatLink(customerBot,shopNumber);return {url,image:await sharp(Buffer.from(qrSvg(url))).png().toBuffer()};}
