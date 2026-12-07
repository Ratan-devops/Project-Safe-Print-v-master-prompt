import { proto } from '@whiskeysockets/baileys';
export function encodeNotice(notice){
  if(!notice?.key?.id||!notice.message)return null;
  return Buffer.from(JSON.stringify({key:notice.key,message:Buffer.from(proto.Message.encode(notice.message).finish()).toString('base64')}));
}
export function decodeNotice(bytes){if(!bytes)return null;const value=JSON.parse(bytes.toString());return {key:value.key,message:proto.Message.decode(Buffer.from(value.message,'base64'))};}
