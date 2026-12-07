import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv, createHmac, createHash, timingSafeEqual, randomInt,hkdfSync } from 'node:crypto';
import { encodeNotice,decodeNotice } from './notices.js';

export const MINUTE = 60_000;
const SEALED=Buffer.from('PSG2');
const fileContext=file=>`file:${file.id}:${file.owner}`;
const jobContext=(job,type)=>`${type}:${job.id}:${job.customer}:${job.shop}:${job.file}`;
export const digest = value => createHash('sha256').update(value).digest('hex');
export const dayIndia = now => new Date(now + 330 * MINUTE).toISOString().slice(0, 10);
export function phone(value) {
  const p = String(value).replace(/[\s()+-]/g, '');
  if (/^[6-9]\d{9}$/.test(p)) return `91${p}`;
  if (/^91[6-9]\d{9}$/.test(p)) return p;
  throw new Error('Enter a valid 10-digit Indian mobile number.');
}
export function printCode(value) {
  const text = String(value).toLowerCase().replace(/\s+/g, '').replace(/black(&|and)?white|b&w|bw/g, 'b').replace(/colour|color/g, 'c');
  const match = text.match(/^(\d{1,2})([bc])$/) || text.match(/^([bc])(\d{1,2})$/);
  if (!match) return null;
  const copies = Number(/\d/.test(match[1]) ? match[1] : match[2]);
  const mode = /\d/.test(match[1]) ? match[2] : match[1];
  return copies >= 1 && copies <= 10 ? { copies, mode } : null;
}

export class Store {
  constructor(directory, clock = Date.now) {
    mkdirSync(directory, { recursive: true });
    this.clock = clock;
    const keyPath = resolve(directory, 'master.key');
    if (!existsSync(keyPath)) {
      if(existsSync(resolve(directory,'safe.sqlite')))throw new Error('Encryption key is missing. Restore the matching master.key before starting.');
      writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
    }
    this.key = readFileSync(keyPath);
    if (this.key.length !== 32) throw new Error('Invalid encryption key');
    this.cipherKey=Buffer.from(hkdfSync('sha256',this.key,Buffer.from('Project Safe'),Buffer.from('encrypted storage v2'),32));
    this.db = new DatabaseSync(resolve(directory, 'safe.sqlite'));
    this.db.exec(`PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS profiles (customer TEXT PRIMARY KEY, preferences TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS quotas (customer TEXT, day TEXT, total INTEGER NOT NULL, PRIMARY KEY(customer, day));
      CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload BLOB NOT NULL, deadline INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, customer TEXT NOT NULL, shop TEXT NOT NULL, token TEXT NOT NULL,
        secret TEXT NOT NULL, link BLOB, file TEXT, settings TEXT NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL, opens INTEGER DEFAULT 0);
      CREATE UNIQUE INDEX IF NOT EXISTS active_token ON jobs(shop,token) WHERE state IN ('sending','active');
      CREATE TABLE IF NOT EXISTS views (job TEXT, session TEXT, PRIMARY KEY(job,session));
      CREATE TABLE IF NOT EXISTS seen (id TEXT PRIMARY KEY, deadline INTEGER NOT NULL);`);
    if(!this.db.prepare('PRAGMA table_info(jobs)').all().some(column=>column.name==='notice'))this.db.exec('ALTER TABLE jobs ADD COLUMN notice BLOB');
    // Verify the key before recovery or cleanup can alter existing orders.
    try{this.migrateEncryption();}catch(error){this.db.close();throw new Error('Encrypted storage failed verification. Keep the database and matching master.key together.');}
    // A process crash during dispatch is ambiguous: do not resend, expose documents or reset quotas.
    for (const job of this.db.prepare("SELECT * FROM jobs WHERE state='sending'").all()) this.finish(job.id, 'failed');
    this.cleanup();
  }
  customer(jid) { return createHmac('sha256', this.key).update(jid).digest('hex'); }
  seal(bytes,context='generic') {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.cipherKey, iv);
    cipher.setAAD(Buffer.from(context));
    return Buffer.concat([SEALED,iv, this.encrypt(cipher, bytes)]);
  }
  encrypt(cipher, bytes) { const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]); return Buffer.concat([cipher.getAuthTag(), ciphertext]); }
  unseal(bytes,context='generic',legacy=false) {
    let b=Buffer.from(bytes);const modern=b.subarray(0,4).equals(SEALED);
    if(!modern&&!legacy)throw new Error('Invalid encrypted record');
    if(modern)b=b.subarray(4);
    if(b.length<28)throw new Error('Invalid encrypted record');
    const decipher = createDecipheriv('aes-256-gcm', modern?this.cipherKey:this.key, b.subarray(0,12));
    if(modern)decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(b.subarray(12,28));
    return Buffer.concat([decipher.update(b.subarray(28)), decipher.final()]);
  }
  migrateEncryption(){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      for(const file of this.db.prepare('SELECT * FROM files').iterate()){
        const modern=Buffer.from(file.payload).subarray(0,4).equals(SEALED),bytes=this.unseal(file.payload,fileContext(file),!modern);
        if(!modern)this.db.prepare('UPDATE files SET payload=? WHERE id=?').run(this.seal(bytes,fileContext(file)),file.id);
      }
      for(const job of this.db.prepare("SELECT * FROM jobs WHERE state IN ('active','sending')").iterate())for(const column of ['link','notice'])if(job[column]){
        const modern=Buffer.from(job[column]).subarray(0,4).equals(SEALED),bytes=this.unseal(job[column],jobContext(job,column),!modern);
        if(!modern)this.db.prepare(`UPDATE jobs SET ${column}=? WHERE id=?`).run(this.seal(bytes,jobContext(job,column)),job.id);
      }
      this.db.exec('COMMIT');
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  once(id) {
    this.db.prepare('DELETE FROM seen WHERE deadline<=?').run(this.clock());
    return this.db.prepare('INSERT OR IGNORE INTO seen VALUES (?,?)').run(digest(id), this.clock()+24*60*MINUTE).changes === 1;
  }
  prefs(customer, update) {
    const current = JSON.parse(this.db.prepare('SELECT preferences FROM profiles WHERE customer=?').get(customer)?.preferences || '{"language":"en","mode":"b","size":"A4"}');
    if (update) {
      Object.assign(current, update);
      if (!['en','hi','mr'].includes(current.language) || !['b','c'].includes(current.mode) || !['A4','A3','Legal'].includes(current.size)) throw new Error('Invalid settings');
      this.db.prepare('INSERT OR REPLACE INTO profiles VALUES (?,?)').run(customer, JSON.stringify(current));
    }
    return current;
  }
  putFile(owner, bytes) {
    const id = randomBytes(16).toString('hex');
    this.db.prepare('INSERT INTO files VALUES (?,?,?,?)').run(id, owner, this.seal(bytes,fileContext({id,owner})), this.clock()+5*MINUTE);
    return id;
  }
  touch(owner) { this.db.prepare('UPDATE files SET deadline=? WHERE owner=? AND id NOT IN (SELECT file FROM jobs WHERE file IS NOT NULL)').run(this.clock()+5*MINUTE, owner); }
  removeFile(id) { this.db.prepare('DELETE FROM files WHERE id=?').run(id); }
  readFile(id,owner) {
    const file = this.db.prepare('SELECT * FROM files WHERE id=?').get(id);
    if (!file || file.deadline<=this.clock()) throw new Error('Document expired. Please upload again.');
    if(owner&&file.owner!==owner)throw new Error('Document access ended');
    return this.unseal(file.payload,fileContext(file));
  }
  quota(customer) { return this.db.prepare('SELECT total FROM quotas WHERE customer=? AND day=?').get(customer, dayIndia(this.clock()))?.total || 0; }
  prepare(customer, shop, file, settings) {
    shop=phone(shop);
    this.cleanup();
    const pending=this.db.prepare("SELECT count(*) n FROM jobs WHERE customer=? AND state='sending'").get(customer).n;
    if (this.quota(customer)+pending>=5) throw new Error('Daily limit reached. Try again after midnight India time.');
    const stored = this.db.prepare('SELECT * FROM files WHERE id=? AND owner=?').get(file,customer);
    if (!stored || stored.deadline<=this.clock()) throw new Error('Document expired. Please upload again.');
    if(this.db.prepare("SELECT 1 FROM jobs WHERE file=? AND state IN ('active','sending')").get(file))throw new Error('This document already belongs to an active order.');
    if (!Number.isInteger(settings.copies) || settings.copies<1 || settings.copies>10 || !['b','c'].includes(settings.mode) || !['A4','A3','Legal'].includes(settings.size)) throw new Error('Invalid print settings');
    const id = randomBytes(16).toString('hex'), secret = randomBytes(32).toString('base64url');
    const start = randomInt(990); let token;
    for (let i=0; i<990; i++) { const candidate=String(10+(start+i)%990); if (!this.db.prepare("SELECT 1 FROM jobs WHERE shop=? AND token=? AND state IN ('active','sending')").get(shop,candidate)) { token=candidate; break; } }
    if (!token) throw new Error('Shop queue is full. Please try later.');
    this.db.prepare('INSERT INTO jobs(id,customer,shop,token,secret,link,file,settings,expires,state) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,customer,phone(shop),token,digest(secret),this.seal(Buffer.from(secret),jobContext({id,customer,shop,file},'link')),file,JSON.stringify(settings),this.clock()+15*MINUTE,'sending');
    this.db.prepare('UPDATE files SET deadline=? WHERE id=?').run(this.clock()+15*MINUTE,file);
    return { id, secret, token, settings };
  }
  activate(id) {
    const j=this.db.prepare("SELECT * FROM jobs WHERE id=? AND state='sending'").get(id);
    if (!j) throw new Error('Order is no longer available');
    const expires=this.clock()+15*MINUTE;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if(this.quota(j.customer)>=5)throw new Error('Daily limit reached.');
      this.db.prepare("UPDATE jobs SET state='active',expires=? WHERE id=?").run(expires,id);
      this.db.prepare('UPDATE files SET deadline=? WHERE id=?').run(expires,j.file);
      this.db.prepare('INSERT INTO quotas VALUES (?,?,1) ON CONFLICT(customer,day) DO UPDATE SET total=total+1').run(j.customer,dayIndia(this.clock()));
      this.db.exec('COMMIT');
    } catch(e) {this.db.exec('ROLLBACK'); throw e;}
  }
  finish(id, state, owner) {
    const j=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (!j || (owner && j.customer!==owner)) throw new Error('Order not found');
    if (!['active','sending'].includes(j.state)) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.removeFile(j.file);
      this.db.prepare('UPDATE jobs SET state=?,file=NULL,link=NULL,notice=NULL WHERE id=?').run(state,id);
      this.db.prepare('DELETE FROM views WHERE job=?').run(id);
      this.db.exec('COMMIT');
    } catch(e) {this.db.exec('ROLLBACK'); throw e;}
  }
  status(id) {
    let j=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (j && ['active','sending'].includes(j.state) && j.expires<=this.clock()) {this.finish(id,'expired'); j=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);}
    return j;
  }
  claim(id, secret, session) {
    if(typeof id!=='string'||! /^[a-f0-9]{32}$/.test(id)||typeof secret!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(secret))throw new Error('Invalid link');
    if(typeof session!=='string'||! /^[a-f0-9]{64}$/.test(session))throw new Error('Invalid viewer session');
    const j=this.status(id);
    if (!j || !secret || !timingSafeEqual(Buffer.from(j.secret),Buffer.from(digest(secret)))) throw new Error('Invalid link');
    if (j.state!=='active') throw new Error(`Order ${j.state}`);
    this.unseal(j.link,jobContext(j,'link'));
    if (!/^[a-f0-9]{64}$/.test(session)) throw new Error('Invalid viewer session');
    if (!this.db.prepare('SELECT 1 FROM views WHERE job=? AND session=?').get(id,digest(session))) {
      if (j.opens>=2) throw new Error('This link has reached its two-opening limit');
      this.db.prepare('INSERT INTO views VALUES (?,?)').run(id,digest(session));
      this.db.prepare('UPDATE jobs SET opens=opens+1 WHERE id=?').run(id);
    }
    return { settings:JSON.parse(j.settings), token:j.token, expires:j.expires };
  }
  viewer(id, session) {
    if(typeof id!=='string'||! /^[a-f0-9]{32}$/.test(id)||typeof session!=='string'||! /^[a-f0-9]{64}$/.test(session))throw new Error('Viewer access ended');
    if (!this.db.prepare('SELECT 1 FROM views WHERE job=? AND session=?').get(id,digest(session||''))) throw new Error('Viewer access ended');
    const j=this.status(id);
    if (!j || j.state!=='active') throw new Error(`Order ${j?.state||'unavailable'}`);
    this.unseal(j.link,jobContext(j,'link'));
    return j;
  }
  active(customer) {this.cleanup(); return this.db.prepare("SELECT id,token,shop,expires FROM jobs WHERE customer=? AND state='active'").all(customer);}
  find(shop, token) {this.cleanup(); return this.db.prepare("SELECT id,token,expires,settings FROM jobs WHERE shop=? AND token=? AND state='active'").get(phone(shop),token);}
  shopActive(shop) {this.cleanup();return this.db.prepare("SELECT id,token,expires FROM jobs WHERE shop=? AND state='active' ORDER BY expires").all(phone(shop));}
  linkSecret(id) {const j=this.status(id);if(!j||j.state!=='active')throw new Error('Order unavailable');return this.unseal(j.link,jobContext(j,'link')).toString();}
  rememberNotice(id,message){const bytes=encodeNotice(message),job=this.status(id);if(bytes&&bytes.length<65536&&job?.state==='active')this.db.prepare("UPDATE jobs SET notice=? WHERE id=? AND state='active'").run(this.seal(bytes,jobContext(job,'notice')),id);}
  notice(id){const job=this.status(id);return job?.state==='active'&&job.notice?decodeNotice(this.unseal(job.notice,jobContext(job,'notice'))):null;}
  cleanup() {
    const now=this.clock();
    for (const j of this.db.prepare("SELECT id FROM jobs WHERE state IN ('active','sending') AND expires<=?").all(now)) this.finish(j.id,'expired');
    this.db.prepare('DELETE FROM files WHERE deadline<=? AND id NOT IN (SELECT file FROM jobs WHERE file IS NOT NULL)').run(now);
    this.db.prepare("DELETE FROM jobs WHERE state NOT IN ('active','sending') AND expires<?").run(now-60*MINUTE);
    this.db.prepare('DELETE FROM quotas WHERE day<?').run(dayIndia(now));
    this.db.prepare('DELETE FROM seen WHERE deadline<=?').run(now);
  }
  close() {this.db.close();}
}
