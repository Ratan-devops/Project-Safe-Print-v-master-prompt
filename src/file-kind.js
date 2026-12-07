const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
export function fileKind(bytes,{fileName='',mimeType=''}={}){
  if(bytes.subarray(0,1024).includes(Buffer.from('%PDF-')))return 'pdf';
  if(bytes.subarray(0,8).equals(PNG)||(bytes[0]===255&&bytes[1]===216&&bytes[2]===255))return 'image';
  if(bytes.length>=4&&bytes[0]===80&&bytes[1]===75){
    // Read ZIP directory names without extracting or trusting a filename extension.
    const start=Math.max(0,bytes.length-65557);let end=-1;
    for(let at=bytes.length-22;at>=start;at--)if(bytes.readUInt32LE(at)===0x06054b50){end=at;break;}
    if(end>=0){
      const count=bytes.readUInt16LE(end+10),offset=bytes.readUInt32LE(end+16);let at=offset;const names=[];
      if(count<=3000)for(let n=0;n<count;n++){
        if(at+46>bytes.length||bytes.readUInt32LE(at)!==0x02014b50)break;
        const length=bytes.readUInt16LE(at+28),extra=bytes.readUInt16LE(at+30),comment=bytes.readUInt16LE(at+32);
        if(at+46+length+extra+comment>bytes.length)break;
        names.push(bytes.subarray(at+46,at+46+length).toString());at+=46+length+extra+comment;
      }
      if(names.includes('[Content_Types].xml')&&names.includes('ppt/presentation.xml'))return 'powerpoint';
      if(names.includes('[Content_Types].xml')&&names.includes('word/document.xml'))return 'word';
    }
  }
  const name=fileName.toLowerCase(),mime=mimeType.toLowerCase();
  if(/\.pptx?$/.test(name)||/presentation|powerpoint/.test(mime))return 'powerpoint';
  if(/\.docx?$/.test(name)||/word/.test(mime))return 'word';
  return 'other';
}
