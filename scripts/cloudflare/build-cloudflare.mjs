import {spawnSync} from 'node:child_process';
import {readCloudflareConfig} from './read-cloudflare-config.mjs';
import {verifyConfig} from './verify-cloudflare-config.mjs';
verifyConfig(readCloudflareConfig());
const r=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build'],{stdio:'inherit'});process.exit(r.status??1);
