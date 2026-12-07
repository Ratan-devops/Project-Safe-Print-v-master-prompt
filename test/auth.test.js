import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetAuth } from '../src/auth.js';

test('relink removes login JSON files and preserves documents and preferences', async t => {
  const root=await mkdtemp(join(tmpdir(),'safe-relink-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'auth'));await mkdir(join(root,'data'));
  await writeFile(join(root,'auth','creds.json'),'revoked login');
  await writeFile(join(root,'auth','session-test.json'),'old session');
  await writeFile(join(root,'data','safe.sqlite'),'documents and preferences');
  await resetAuth(root);
  assert.deepEqual(await readdir(join(root,'auth')),[]);
  assert.equal(await readFile(join(root,'data','safe.sqlite'),'utf8'),'documents and preferences');
});
test('relink supports a first run without auth and refuses unexpected auth contents', async t => {
  const root=await mkdtemp(join(tmpdir(),'safe-relink-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await resetAuth(root);await mkdir(join(root,'auth'));
  await writeFile(join(root,'auth','creds.json'),'keep until verified');
  await mkdir(join(root,'auth','unexpected'));
  await assert.rejects(resetAuth(root),/Unexpected contents/);
  assert.equal(await readFile(join(root,'auth','creds.json'),'utf8'),'keep until verified');
});
