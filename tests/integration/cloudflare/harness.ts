import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';

export async function createHarness(options:{wereadEnabled?:boolean;musicEnabled?:boolean;readerEnabled?:boolean;isbnAppcode?:string;seriesOrigins?:string;seriesRedirectOrigins?:string;outbound?:(request:Request)=>Promise<Response>}={}){
 const bundled=await build({
  entryPoints:[resolve('tests/integration/cloudflare/worker.ts')],bundle:true,write:false,format:'esm',
  platform:'neutral',mainFields:['module','main'],external:['cloudflare:workers'],target:'es2022'
 });
 const mf=new Miniflare(convertV4MiniflareOptions({
  name:'test-worker',modules:true,script:bundled.outputFiles[0].text,
  compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'test-db'},
  ...(options.readerEnabled?{r2Buckets:{READER_FILES:'test-reader-files'}}:{}),
  durableObjects:{
   AUTH_RUNTIME:{className:'AuthRuntime',useSQLite:true},
   READING_COORDINATOR:{className:'ReadingCoordinator',useSQLite:true}
  },
  ...(options.outbound?{outboundService:options.outbound as any}:{}),
  bindings:{
   ADMIN_BOOTSTRAP_SECRET:'test-bootstrap-secret',APP_ORIGIN:'http://localhost',
   AUTH_SECRET:'test-only-not-a-production-secret-012345678901',
   WEREAD_IMPORT_ENABLED:options.wereadEnabled&&!options.musicEnabled?'true':'false',
   ...(options.isbnAppcode?{ISBN_JISU_APPCODE:options.isbnAppcode}:{}),
   ...(options.seriesOrigins?{SERIES_OPENLIST_ORIGINS:options.seriesOrigins,SERIES_MEDIA_REDIRECT_ORIGINS:options.seriesRedirectOrigins||''}:{}),
   ...(options.musicEnabled?{
    MUSIC_ENABLED:'true',MUSIC_CREDENTIAL_KEY:btoa('a'.repeat(32)),NETEASE_API_BASE:'https://music-api.yuxingyizhou.top'
   }:{})
  }
 }));
 const db=await mf.getD1Database('DB');
 const directory=resolve('cloudflare/migrations');
 const migrate=async()=>{
  // 与 Wrangler 一样按文件记录迁移。执行失败时不记录已应用状态。
  await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations (name TEXT PRIMARY KEY)').run();
  for(const file of (await readdir(directory)).filter(name=>name.endsWith('.sql')).sort()){
   if(await db.prepare('SELECT 1 FROM d1_migrations WHERE name=?').bind(file).first())continue;
   const sql=(await readFile(resolve(directory,file),'utf8')).replace(/^\s*--.*$/gm,'');
   const triggers:string[]=[];
   const normalized=sql.replace(/CREATE TRIGGER[\s\S]*?END;/gi,trigger=>'TRIGGER_'+(triggers.push(trigger)-1)+';');
   const statements=normalized.split(';').map(part=>part.trim()).filter(Boolean).map(part=>
    db.prepare(part.startsWith('TRIGGER_')?triggers[Number(part.slice(8))]:part));
   await db.batch([...statements,db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').bind(file)]);
  }
 };
 try{await migrate();}catch(error){await mf.dispose();throw error;}
 return {
  evict:(name:string,className='ReadingCoordinator')=>mf.unsafeEvictDurableObject('test-worker',className,{name,webSockets:'hibernate'}),
  db:db as unknown as D1Database,migrate,fetch:mf.dispatchFetch.bind(mf),mf,dispose:()=>mf.dispose()
 };
}
