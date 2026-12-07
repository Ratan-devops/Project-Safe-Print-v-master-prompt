import { readFile } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
try{
  const runtime=JSON.parse(await readFile(resolve(root,'data','bot-runtime.json'),'utf8'));
  if(!Number.isInteger(runtime.port)||runtime.port<1024||runtime.port>65535||!/^[a-f0-9]{64}$/.test(runtime.token||''))throw new Error('Invalid bot runtime record.');
  const origin=`http://127.0.0.1:${runtime.port}`;
  const response=await fetch(`${origin}/admin/stop`,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({token:runtime.token}),signal:AbortSignal.timeout(8000)});
  if(!response.ok||(await response.json()).ok!==true)throw new Error('The running server did not accept the stop request.');
  console.log('Stop requested. Project Safe bots and their launcher tunnel are closing.');
}catch(error){console.error(error.code==='ENOENT'?'No running Project Safe bot was recorded. If an older terminal is open, stop it with Ctrl+C.':`Could not stop the bot automatically. Press Ctrl+C in its original terminal. ${error.message}`);process.exitCode=1;}
