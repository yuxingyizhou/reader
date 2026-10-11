import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,statSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const repo='yuxingyizhou/reader',branch=process.env.UPLOAD_BRANCH||'cloudflare-rebuild',expected=process.env.EXPECTED_MAIN_HEAD;
if(branch!=='cloudflare-rebuild'||!expected)throw Error('Explicit EXPECTED_MAIN_HEAD and cloudflare-rebuild branch required.');
function api(path,input){return JSON.parse(execFileSync('gh',['api',`repos/${repo}/${path}`,...(input?['--method','POST','--input','-']:[])],{input:input?JSON.stringify(input):undefined,encoding:'utf8',maxBuffer:20*1024*1024}));}
const main=api('git/ref/heads/main').object.sha;if(main!==expected)throw Error('Main changed; review the latest changes before uploading.');
let existing=null;try{existing=api(`git/ref/heads/${branch}`).object.sha;}catch{}
if(existing&&existing!==process.env.EXPECTED_BRANCH_HEAD)throw Error('Branch already exists; inspect and supply EXPECTED_BRANCH_HEAD.');
const base=api(`git/commits/${existing||main}`),remote=api(`git/trees/${base.tree.sha}?recursive=1`);if(remote.truncated)throw Error('Remote tree truncated.');
const roots=['src','public','scripts','tests','docs','cloudflare'];const files=[];
function walk(dir){for(const entry of readdirSync(dir)){const path=join(dir,entry);if(statSync(path).isDirectory())walk(path);else files.push(path.replaceAll('\\','/'));}}
roots.forEach(walk);files.push('package.json','package-lock.json','next.config.ts','tsconfig.json','next-env.d.ts','vitest.config.ts','wrangler.jsonc','README.md','AGENTS.md','.gitignore','.env.example','.dev.vars.example');
const retired=['open-next.config.ts','vercel.json','src/lib/supabase.ts','src/app/auth/callback/route.ts','src/app/api/healthz/route.ts','src/app/api/readyz/route.ts','src/app/api/bookshelf/config/route.ts','src/app/api/bookshelf/weread/preview/route.ts'];
const tree=[],localHashes=new Map();let changed=0;for(const path of files){if(/(^|\/)(node_modules|artifacts|backups|\.planning|\.wrangler|out|\.env.local|\.dev.vars)$/.test(path))throw Error('Excluded file in upload');const content=readFileSync(path),sha=createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');localHashes.set(path,sha);if(remote.tree.some(v=>v.path===path&&v.sha===sha))continue;const blob=api('git/blobs',{content:content.toString('base64'),encoding:'base64'});if(blob.sha!==sha)throw Error(`Blob hash mismatch: ${path}`);tree.push({path,mode:'100644',type:'blob',sha:blob.sha});changed++;}
for(const path of retired)if(remote.tree.some(v=>v.path===path))tree.push({path,mode:'100644',type:'blob',sha:null});
const result=api('git/trees',{base_tree:base.tree.sha,tree}),commit=api('git/commits',{message:process.env.UPLOAD_COMMIT_MESSAGE||'Rebuild reading app on Cloudflare D1 and SQLite Durable Objects',tree:result.sha,parents:[existing||main]});
if(api('git/ref/heads/main').object.sha!==main)throw Error('Main changed during upload; branch ref was not updated.');
if(existing){if(api(`git/ref/heads/${branch}`).object.sha!==existing)throw Error('Branch changed during upload.');JSON.parse(execFileSync('gh',['api',`repos/${repo}/git/refs/heads/${branch}`,'--method','PATCH','--input','-'],{input:JSON.stringify({sha:commit.sha,force:false}),encoding:'utf8'}));}else api('git/refs',{ref:`refs/heads/${branch}`,sha:commit.sha});
const check=api(`git/trees/${result.sha}?recursive=1`);if(check.truncated||[...localHashes].some(([path,sha])=>!check.tree.some(v=>v.path===path&&v.sha===sha))||retired.some(path=>check.tree.some(v=>v.path===path)))throw Error('Uploaded tree verification failed.');if(api(`git/ref/heads/${branch}`).object.sha!==commit.sha||api('git/ref/heads/main').object.sha!==main)throw Error('Uploaded ref verification failed.');
mkdirSync('artifacts',{recursive:true});writeFileSync('artifacts/cloudflare-upload.json',JSON.stringify({main,branch,commit:commit.sha,changed,deleted:tree.filter(v=>v.sha===null).map(v=>v.path),url:`https://github.com/${repo}/tree/${branch}`},null,2));console.log(`Uploaded ${changed} files to https://github.com/${repo}/tree/${branch}; main is unchanged.`);
