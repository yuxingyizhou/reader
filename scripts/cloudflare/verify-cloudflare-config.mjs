import {readCloudflareConfig} from './read-cloudflare-config.mjs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
export function verifyConfig(c,{remote=false}={}){
 const d=c.d1_databases?.find(d=>d.binding==='DB');if(!d||d.database_name!=='reader-rebuild'||d.migrations_dir!=='cloudflare/migrations')throw Error('Use the new reader-rebuild D1 database.');
 if(remote&&(!/^[0-9a-f-]{36}$/i.test(d.database_id)||/^0+-0+-0+-0+-0+$/.test(d.database_id)))throw Error('Replace the placeholder database_id with the new D1 ID before remote deployment.');
 const u=new URL(c.vars.APP_ORIGIN);if(u.origin!==c.vars.APP_ORIGIN||remote&&u.protocol!=='https:')throw Error('APP_ORIGIN must be the exact HTTPS website origin for remote deployment.');
 if(c.main!=='src/server/cloudflare/worker.ts'||c.assets.directory!=='out'||JSON.stringify(c.assets.run_worker_first)!=='["/api/*"]')throw Error('Static assets and native Worker configuration required.');
 if(['AUTH_SECRET','ADMIN_BOOTSTRAP_SECRET','RESEND_API_KEY','MUSIC_CREDENTIAL_KEY','NETEASE_ACCESS_CLIENT_SECRET'].some(k=>c.vars[k]))throw Error('Store credentials as Worker secrets, not configuration vars.');
 if(c.durable_objects.bindings.length!==2||c.migrations.some(m=>m.new_classes))throw Error('Use only the two SQLite Durable Objects.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){verifyConfig(readCloudflareConfig(),{remote:process.argv.includes('--remote')});console.log('Cloudflare configuration verified.');}
