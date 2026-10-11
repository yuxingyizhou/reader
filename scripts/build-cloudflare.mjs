import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {verifyConfig} from './verify-cloudflare-config.mjs';
verifyConfig(JSON.parse(readFileSync('wrangler.jsonc','utf8')));
const r=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build'],{stdio:'inherit'});process.exit(r.status??1);
