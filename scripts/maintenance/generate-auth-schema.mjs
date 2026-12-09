import {getMigrations} from 'better-auth/db/migration';
import {DatabaseSync} from 'node:sqlite';
import {build} from 'esbuild';
import {writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
await mkdir('artifacts',{recursive:true});
await build({entryPoints:['src/server/cloudflare/auth/auth-options.ts'],outfile:'artifacts/auth-options.mjs',bundle:true,packages:'external',platform:'node',format:'esm'});
const {authOptions}=await import(pathToFileURL(`${process.cwd()}/artifacts/auth-options.mjs`).href);
const db=new DatabaseSync(':memory:');
try{
 const plan=await getMigrations(authOptions(db,'http://localhost','schema-generation-only-01234567890123456789'));
 const sql=(await plan.compileMigrations()).replace(/create table /gi,'create table if not exists ').replace(/create unique index /gi,'create unique index if not exists ').replace(/create index /gi,'create index if not exists ');
 await mkdir('cloudflare/migrations',{recursive:true});
 await writeFile('cloudflare/migrations/0001_auth.sql',`-- Generated from better-auth@1.7.7 authOptions; regenerate on configuration changes.\n${sql}\n`);
 console.log('Generated auth schema from shared options; no remote database modified.');
}finally{db.close();}
