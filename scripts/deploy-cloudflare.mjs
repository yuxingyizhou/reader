import {spawnSync} from 'node:child_process';
import {readCloudflareConfig} from './read-cloudflare-config.mjs';
import {verifyConfig} from './verify-cloudflare-config.mjs';
import {verifyReaderStorage} from './verify-reader-storage.mjs';
const config=readCloudflareConfig();verifyConfig(config,{remote:true});
const bin='node_modules/wrangler/bin/wrangler.js';
const secrets=spawnSync(process.execPath,[bin,'secret','list'],{encoding:'utf8'});if(secrets.status)throw Error('Unable to list remote Worker secret names.');
const names=JSON.parse(secrets.stdout).map(s=>s.name);if(!names.includes('AUTH_SECRET'))throw Error('Set the remote AUTH_SECRET before deploying. Its value is not needed locally.');
verifyReaderStorage(config,args=>spawnSync(process.execPath,[bin,...args],{encoding:'utf8',env:{...process.env,CI:'true'}}));
// Apply additive migrations before publishing code that requires the new schema.
const migration=spawnSync(process.execPath,[bin,'d1','migrations','apply','DB','--remote'],{stdio:'inherit',env:{...process.env,CI:'true'}});if(migration.status)process.exit(migration.status??1);
const r=spawnSync(process.execPath,[bin,'deploy'],{stdio:'inherit'});process.exit(r.status??1);
