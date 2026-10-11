// Historical PostgreSQL backup. Use cloudflare-backup.mjs for the rebuilt D1 backend.
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
if(!process.env.PGHOST||!process.env.PGPASSWORD){console.error('设置PGHOST、PGPORT、PGUSER、PGDATABASE、PGPASSWORD。凭证不要写在命令参数或源码中。');process.exit(1);}
await mkdir('backups',{recursive:true});const output=resolve('backups',`business-${new Date().toISOString().replace(/[:.]/g,'-')}.dump`);
const child=spawn('pg_dump',['--no-owner','--schema=public','--schema=reading_private','--format=custom','--file',output],{env:{...process.env,PGSSLMODE:'require'},stdio:['ignore','inherit','inherit']});child.on('error',()=>{console.error('无法启动pg_dump；请在管理电脑准备PostgreSQL客户端。');process.exitCode=1;});child.on('exit',code=>{if(code)process.exitCode=code;else console.log(`业务备份完成：${output}。此文件包含public与reading_private业务数据，不包含完整Supabase Auth身份，跨项目恢复需另外验证。`);});
