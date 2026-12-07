import { PDFDocument,PDFName } from 'pdf-lib';
import sharp from 'sharp';
export const MAX_BYTES=16*1024*1024;
export const MAX_PHOTO_BYTES=32*1024*1024;
export const SIZES={A4:[595.28,841.89],A3:[841.89,1190.55],Legal:[612,1008]};
let working=false;const waiting=[];
async function bounded(work){
  if(working){if(waiting.length>=16)throw new Error('Image processing is busy. Please try again shortly.');await new Promise(resolve=>waiting.push(resolve));}
  working=true;try{return await work();}finally{const next=waiting.shift();if(next)next();else working=false;}
}
export async function normalizeImage(bytes){return bounded(async()=>{
  if(bytes.length>MAX_BYTES)throw new Error('Each photo must be under 16 MB.');
  const jpeg=bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(!jpeg&&!png)throw new Error('Please send a JPEG or PNG photo.');
  return sharp(bytes,{limitInputPixels:30_000_000,animated:false}).rotate().resize({width:2400,height:3400,fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
});}
export async function checkPdf(bytes) {
  if (bytes.length>MAX_BYTES) throw new Error('Maximum document size is 16 MB.');
  if (!bytes.subarray(0,1024).includes(Buffer.from('%PDF-'))) throw new Error('Please send a valid PDF or photo.');
  const pdf=await PDFDocument.load(bytes);
  const pages=pdf.getPageCount();
  if (!pages || pages>200) throw new Error('Please use a PDF containing 1–200 pages.');
  // Preserve existing filled form appearances as page content before removing
  // interactive widgets. Never silently turn a filled form into blank fields.
  try{pdf.getForm().flatten({updateFieldAppearances:false});}
  catch{throw new Error('Please flatten this PDF form using Print to PDF, then upload it again.');}
  // Rebuild pages to omit document-level scripts and embedded attachments.
  const clean=await PDFDocument.create();
  for(const page of await clean.copyPages(pdf,pdf.getPageIndices())){
    page.node.delete(PDFName.of('Annots'));page.node.delete(PDFName.of('AA'));clean.addPage(page);
  }
  const output=Buffer.from(await clean.save());
  if(output.length>MAX_BYTES) throw new Error('Processed PDF exceeds 16 MB.');
  return {bytes:output,pages};
}
export async function imagesToPdf(images,size='A4',options={}) {
  if (!images.length || images.length>20) throw new Error('Send between 1 and 20 photos.');
  const pdf=await PDFDocument.create();
  if(!SIZES[size])throw new Error('Invalid paper size');
  for(const bytes of images) {
    if(bytes.length>MAX_BYTES) throw new Error('Each photo must be under 16 MB.');
    const normalized=options.normalized?bytes:await normalizeImage(bytes);
    // pdf-lib's JPEG parser reads the entire underlying ArrayBuffer. Pooled
    // decrypted Buffers need their own zero-offset bytes before embedding.
    const image=await pdf.embedJpg(Uint8Array.from(normalized)), [w,h]=SIZES[size];
    const scale=Math.min((w-24)/image.width,(h-24)/image.height);
    const page=pdf.addPage([w,h]);
    page.drawImage(image,{x:(w-image.width*scale)/2,y:(h-image.height*scale)/2,width:image.width*scale,height:image.height*scale});
  }
  const bytes=Buffer.from(await pdf.save());
  if(bytes.length>MAX_BYTES) throw new Error('Combined PDF exceeds 16 MB. Send fewer photos.');
  return {bytes,pages:images.length};
}
