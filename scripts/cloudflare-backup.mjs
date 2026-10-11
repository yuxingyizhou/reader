import {spawnSync} from 'node:child_process';
import {mkdir,chmod,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {verifyConfig} from './verify-cloudflare-config.mjs';
import {readCloudflareConfig} from './read-cloudflare-config.mjs';
const local=process.argv.includes('--local'),args=process.argv.slice(2).filter(v=>v!=='--local');if(args.some((v,i)=>i%2===0&&v!=='--config'))throw Error('Only --local and --config are supported. Local export uses the default .wrangler/state beside that config.');
const config=args.includes('--config')?args[args.indexOf('--config')+1]:'wrangler.jsonc';if(!local)verifyConfig(readCloudflareConfig(config),{remote:true});
await mkdir('backups',{recursive:true});const stamp=new Date().toISOString().replace(/[:.]/g,'-'),file=resolve('backups',`reader-${local?'local':'remote'}-${stamp}.sql`);
const r=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','export','DB',local?'--local':'--remote','--output',file,...args],{stdio:'inherit'});if(r.status)process.exit(r.status??1);await chmod(file,0o600);await writeFile(file+'.json',JSON.stringify({schemaVersion:6,createdAt:new Date().toISOString(),includesAuthentication:true,local},null,2),{mode:0o600});console.log(`Backup saved: ${file}. It includes password hashes and sessions; keep it private.`);
