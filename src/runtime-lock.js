import { mkdirSync,writeFileSync,readFileSync,unlinkSync,lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
export function acquireRuntimeLock(directory){
  mkdirSync(directory,{recursive:true});const path=resolve(directory,'engine.lock'),token=randomBytes(16).toString('hex');
  for(let attempt=0;attempt<2;attempt++){
    try{writeFileSync(path,JSON.stringify({pid:process.pid,token}),{flag:'wx',mode:0o600});
      return ()=>{try{if(JSON.parse(readFileSync(path,'utf8')).token===token)unlinkSync(path);}catch{}};
    }catch(error){
      if(error.code!=='EEXIST')throw error;
      if(!lstatSync(path).isFile()||lstatSync(path).isSymbolicLink())throw new Error('Invalid project runtime lock.');
      let old;try{old=JSON.parse(readFileSync(path,'utf8'));}catch{throw new Error('Unreadable project runtime lock. Check the old bot terminal.');}
      if(!Number.isInteger(old.pid)||old.pid<1)throw new Error('Invalid project runtime lock.');
      let alive=true;try{process.kill(old.pid,0);}catch(check){if(check.code==='ESRCH')alive=false;}
      if(alive)throw new Error('Project Safe is already running. Stop the existing server before starting another copy.');
      if(attempt===0&&JSON.parse(readFileSync(path,'utf8')).token===old.token)unlinkSync(path);
    }
  }
  throw new Error('Another server started while acquiring the project lock.');
}
