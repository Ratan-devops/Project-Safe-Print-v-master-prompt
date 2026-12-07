import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store,MINUTE,phone,printCode,dayIndia} from '../src/store.js';
const settings={copies:1,mode:'b',size:'A4',pages:1};
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'safe-test-'));let now=Date.UTC(2026,10,11,12);const s=new Store(dir,()=>now);t.after(()=>{s.close();rmSync(dir,{recursive:true,force:true});});return {s,dir,advance:ms=>now+=ms};}
function create(s,customer='customer',shop='9876543210'){const f=s.putFile(customer,Buffer.from('sensitive-document'));const j=s.prepare(customer,shop,f,settings);s.activate(j.id);return j;}
test('phone normalization and typo-tolerant print codes',()=>{assert.equal(phone('+91 98765 43210'),'919876543210');assert.throws(()=>phone('123'));for(const v of ['2c','c2','2 C','2 colour'])assert.deepEqual(printCode(v),{copies:2,mode:'c'});assert.equal(printCode('lb'),null);assert.equal(printCode('11b'),null);});
test('India midnight changes quota date',()=>{assert.equal(dayIndia(Date.UTC(2026,10,11,18,29)),'2026-11-11');assert.equal(dayIndia(Date.UTC(2026,10,11,18,30)),'2026-11-12');});
test('AES authenticates ciphertext and no plaintext in database',t=>{const {s,dir}=fixture(t);const packed=s.seal(Buffer.from('secret'));assert.equal(s.unseal(packed).toString(),'secret');packed[29]^=1;assert.throws(()=>s.unseal(packed));s.putFile('c',Buffer.from('sensitive-document'));assert.equal(readFileSync(join(dir,'safe.sqlite')).includes(Buffer.from('sensitive-document')),false);});
test('two viewer sessions, refresh allowed, third denied',t=>{const {s}=fixture(t),j=create(s);s.claim(j.id,j.secret,'a'.repeat(64));s.claim(j.id,j.secret,'a'.repeat(64));s.claim(j.id,j.secret,'b'.repeat(64));assert.throws(()=>s.claim(j.id,j.secret,'c'.repeat(64)),/two-opening/);assert.throws(()=>s.claim(j.id,'wrong','a'.repeat(64)));});
test('termination deletes bytes and blocks existing viewer',t=>{const {s}=fixture(t),j=create(s);s.claim(j.id,j.secret,'a'.repeat(64));assert.throws(()=>s.finish(j.id,'cancelled','wrong'));s.finish(j.id,'cancelled','customer');assert.equal(s.db.prepare('SELECT count(*) n FROM files').get().n,0);assert.throws(()=>s.viewer(j.id,'a'.repeat(64)));assert.throws(()=>s.claim(j.id,j.secret,'a'.repeat(64)),/cancelled/);});
test('expiry enforced on read without scheduler',t=>{const {s,advance}=fixture(t),j=create(s);s.claim(j.id,j.secret,'a'.repeat(64));advance(15*MINUTE);assert.throws(()=>s.viewer(j.id,'a'.repeat(64)),/expired/);assert.equal(s.status(j.id).state,'expired');});
test('draft cleanup and activity extension',t=>{const {s,advance}=fixture(t);const f=s.putFile('c',Buffer.from('x'));advance(4*MINUTE);s.touch('c');advance(4*MINUTE);s.cleanup();assert.equal(s.readFile(f).toString(),'x');advance(MINUTE);s.cleanup();assert.throws(()=>s.readFile(f));});
test('daily quota: failed dispatch free, deletion no refund, next day reset',t=>{const {s,advance}=fixture(t);const f=s.putFile('customer',Buffer.from('x')),failed=s.prepare('customer','9876543210',f,settings);s.finish(failed.id,'failed');assert.equal(s.quota('customer'),0);for(let i=0;i<5;i++){const j=create(s);s.finish(j.id,'completed');}assert.equal(s.quota('customer'),5);assert.throws(()=>create(s),/Daily limit/);advance(24*60*MINUTE);assert.equal(s.quota('customer'),0);});
test('shop-scoped lookup never returns another shop order',t=>{const {s}=fixture(t),j=create(s);assert.equal(s.find('9876543210',j.token).id,j.id);assert.equal(s.find('9876543211',j.token),undefined);assert.equal(s.linkSecret(j.id),j.secret);});
test('duplicate inbound ID is rejected',t=>{const {s}=fixture(t);assert.equal(s.once('a'),true);assert.equal(s.once('a'),false);});
