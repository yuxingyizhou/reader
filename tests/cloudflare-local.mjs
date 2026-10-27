import {spawn,spawnSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {readCloudflareConfig} from '../scripts/read-cloudflare-config.mjs';
export async function startLocalCloudflare(){
 const root=resolve(`artifacts/cf-browser-${Date.now()}`);await mkdir(root,{recursive:true});const config=readCloudflareConfig();config.name='reader-isolated-browser';config.main=resolve(config.main);config.assets.directory=resolve('out');config.d1_databases[0].migrations_dir=resolve('cloudflare/migrations');config.vars={...config.vars,APP_ORIGIN:'http://localhost:3121',AUTH_SECRET:'isolated-browser-not-production-secret-012345678901',ADMIN_BOOTSTRAP_SECRET:'isolated-browser-bootstrap'};delete config.$schema;
 const file=resolve(root,'wrangler.json');await writeFile(file,JSON.stringify(config));const bin=resolve('node_modules/wrangler/bin/wrangler.js'),persist=resolve(root,'.wrangler/state');
 // Keep Wrangler's writable logs and service registry inside this isolated run.
 const env={...process.env,XDG_CONFIG_HOME:resolve(root,'config'),WRANGLER_LOG_PATH:resolve(root,'logs'),WRANGLER_REGISTRY_PATH:resolve(root,'registry'),WRANGLER_SEND_METRICS:'false'};
 const migration=spawnSync(process.execPath,[bin,'d1','migrations','apply','DB','--local','--config',file,'--persist-to',persist],{encoding:'utf8',env:{...env,CI:'true'}});await writeFile(resolve(root,'migrations.log'),migration.stdout+ migration.stderr);if(migration.status)throw Error('Isolated migrations failed.');
 const child=spawn(process.execPath,[bin,'dev','--config',file,'--port','3121','--persist-to',persist],{stdio:['ignore','pipe','pipe'],env:{...env,BROWSER:'none'}});let logs='';child.stdout.on('data',d=>logs+=String(d));child.stderr.on('data',d=>logs+=String(d));
 const stop=async()=>{if(child.exitCode===null)await new Promise(done=>{const timer=setTimeout(done,3000);child.once('exit',()=>{clearTimeout(timer);done();});child.kill();});await writeFile(resolve(root,'worker.log'),logs);};
 for(let n=0;n<100;n++){try{const r=await fetch('http://localhost:3121/api/readyz',{signal:AbortSignal.timeout(1000)});if(r.ok&&/Ready on http:\/\/(?:127\.0\.0\.1|localhost):3121/.test(logs))return {base:'http://localhost:3121',root,config:file,persist,stop};}catch{}await new Promise(r=>setTimeout(r,200));}
 await stop();throw Error('Isolated Worker failed to start.');
}
