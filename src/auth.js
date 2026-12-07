import { readdir, unlink, lstat } from 'node:fs/promises';
import { resolve, join } from 'node:path';

// Baileys' multi-file auth state consists of JSON files directly inside auth/.
// Never recursively remove a directory or touch documents in data/.
export async function resetAuth(projectRoot, role = 'customer') {
  if(!['customer','shop'].includes(role))throw new Error('Invalid bot role');
  const root = resolve(projectRoot);
  const directory = resolve(root, role==='shop'?'auth-shop':'auth');
  let entries;
  try {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('auth/ must be a regular folder inside this project.');
    entries = await readdir(directory, { withFileTypes: true });
  }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  // Refuse unexpected contents instead of silently keeping part of an old session.
  if (entries.some(entry => !entry.isFile() || !entry.name.endsWith('.json'))) {
    throw new Error('Unexpected contents in auth/. Stop the bot and check this folder before relinking.');
  }
  for (const entry of entries) await unlink(join(directory, entry.name));
}
