import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { mkdir, access, writeFile, rename, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 5001);
let tunnel, bot, stopping = false;
function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  bot?.kill(signal);
  tunnel?.kill();
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop());

async function checkPort(value) {
  await new Promise((done, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port: value });
    socket.setTimeout(1500);
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error(`Port ${value} is already in use. Stop the old Project Safe terminal with Ctrl+C, then run this command again.`));
    });
    socket.once('error', error => {
      socket.destroy();
      if (error.code === 'ECONNREFUSED') done();
      else reject(new Error(`Cannot check local port ${value} (${error.code}). Run this command in your own PowerShell window.`));
    });
    socket.once('timeout', () => { socket.destroy(); reject(new Error(`Local port ${value} did not respond. Check the old bot before relinking.`)); });
  });
}

async function binary() {
  const target = join(root, 'tools', 'cloudflared.exe');
  try { await access(target); return target; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  console.log('Downloading the free Cloudflare tunnel tool (first run only)...');
  const temporary = `${target}.download`;
  try {
    const response = await fetch('https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe', { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`Download failed (${response.status})`);
    await writeFile(temporary, new Uint8Array(await response.arrayBuffer()), { flag: 'wx' });
    await rename(temporary, target);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw new Error(`Could not download cloudflared. Check your internet connection. ${error.message}`);
  }
  return target;
}

async function publicAddress(executable) {
  return new Promise((done, reject) => {
    tunnel = spawn(executable, ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', `http://127.0.0.1:${port}`], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let recent = '', settled = false;
    const timer = setTimeout(() => fail(new Error('The public tunnel did not return an address. Check your internet connection and try again.')), 60_000);
    function fail(error) { if (!settled) { settled = true; clearTimeout(timer); reject(error); } }
    function output(chunk) {
      recent = (recent + chunk.toString()).slice(-16000);
      const found = recent.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (found && !settled) { settled = true; clearTimeout(timer); done(found[0]); }
    }
    tunnel.stdout.on('data', output);
    tunnel.stderr.on('data', output);
    tunnel.once('error', fail);
    tunnel.once('exit', () => {
      if (!settled) fail(new Error('The public tunnel stopped before an address was ready.'));
      else if (!stopping) { console.error('The public tunnel stopped. Restart the WhatsApp command to restore shop links.'); stop(); }
    });
  });
}

try {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be between 1024 and 65535.');
  for (const value of new Set([5000, 5001, port])) await checkPort(value);
  if (stopping) process.exit(0);
  const executable = await binary();
  console.log('Creating a free temporary HTTPS address...');
  const address = await publicAddress(executable);
  if (stopping) process.exit(0);
  await mkdir(join(root, 'data'), { recursive: true });
  if(process.argv.includes('--relink')){
    console.log('The customer login will be reset after the bot acquires the project lock.');
  }else console.log('Starting with the saved WhatsApp login. A QR appears if relinking is needed.');
  console.log(`Public viewer: ${address}`);
  console.log(`WhatsApp login and bot status: http://localhost:${port}/qr`);
  console.log('Link the existing number in Customer bot and the second number in Shopkeeper bot.');
  console.log('Stop: press Ctrl+C here, or run npm.cmd run stop in another terminal.');
  console.log('WhatsApp > Linked devices > Link a device. Keep this terminal open.');
  bot = spawn(process.execPath, ['src/bot.js'], { cwd: root, windowsHide: true, stdio: 'inherit', env: { ...process.env, PORT: String(port), PUBLIC_BASE_URL: address,SAFE_RELINK_CUSTOMER:process.argv.includes('--relink')?'1':'0' } });
  bot.once('error', error => { console.error(error.message); process.exitCode = 1; stop(); });
  bot.once('exit', code => { if (!stopping && code) process.exitCode = code; stop(); });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  stop();
}
