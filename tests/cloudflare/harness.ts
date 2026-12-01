import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
export async function createHarness(options:{wereadEnabled?:boolean;musicEnabled?:boolean;readerEnabled?:boolean;isbnAppcode?:string;outbound?:(request:Request)=>Promise<Response>}={}){
 const bundled=await build({entryPoints:[resolve('tests/cloudflare/worker.ts')],bundle:true,write:false,format:'esm',platform:'neutral',mainFields:['module','main'],external:['cloudflare:workers'],target:'es2022'});
 const mf=new Miniflare(convertV4MiniflareOptions({name:'test-worker',modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'test-db'},...(options.readerEnabled?{r2Buckets:{READER_FILES:'test-reader-files'}}:{}),durableObjects:{AUTH_RUNTIME:{className:'AuthRuntime',useSQLite:true},READING_COORDINATOR:{className:'ReadingCoordinator',useSQLite:true}},...(options.outbound?{outboundService:options.outbound as any}:{}),bindings:{...(options.isbnAppcode?{ISBN_JISU_APPCODE:options.isbnAppcode}:{}),ADMIN_BOOTSTRAP_SECRET:'test-bootstrap-secret',APP_ORIGIN:'http://localhost',AUTH_SECRET:'test-only-not-a-production-secret-012345678901',WEREAD_IMPORT_ENABLED:options.wereadEnabled?'true':'false'}}));
 if(options.musicEnabled)await mf.setOptions(convertV4MiniflareOptions({name:'test-worker',modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],d1Databases:{DB:'test-db'},...(options.readerEnabled?{r2Buckets:{READER_FILES:'test-reader-files'}}:{}),durableObjects:{AUTH_RUNTIME:{className:'AuthRuntime',useSQLite:true},READING_COORDINATOR:{className:'ReadingCoordinator',useSQLite:true}},...(options.outbound?{outboundService:options.outbound as any}:{}),bindings:{...(options.isbnAppcode?{ISBN_JISU_APPCODE:options.isbnAppcode}:{}),ADMIN_BOOTSTRAP_SECRET:'test-bootstrap-secret',APP_ORIGIN:'http://localhost',AUTH_SECRET:'test-only-not-a-production-secret-012345678901',WEREAD_IMPORT_ENABLED:'false',MUSIC_ENABLED:'true',MUSIC_CREDENTIAL_KEY:btoa('a'.repeat(32)),NETEASE_API_BASE:'https://music-api.yuxingyizhou.top'}}));
 const db=await mf.getD1Database('DB');
 const migrate=async()=>{
  for(const file of (await readdir(resolve('cloudflare/migrations'))).filter(x=>x.endsWith('.sql')).sort()){
   const sql=(await readFile(resolve('cloudflare/migrations',file),'utf8')).replace(/^\s*--.*$/gm,'');
   const triggers:string[]=[];
   const normalized=sql.replace(/CREATE TRIGGER[\s\S]*?END;/gi,s=>{triggers.push(s);return `TRIGGER_${triggers.length-1};`;});
   for(const part of normalized.split(';').map(x=>x.trim()).filter(Boolean)){
    const statement=part.startsWith('TRIGGER_')?triggers[Number(part.slice(8))]:part;
    await db.prepare(statement).run();
   }
  }
 };
 await migrate();
 return {evict:(name:string,className='ReadingCoordinator')=>mf.unsafeEvictDurableObject('test-worker',className,{name,webSockets:'hibernate'}),db:db as unknown as D1Database,migrate,fetch:mf.dispatchFetch.bind(mf),mf,dispose:()=>mf.dispose()};
}
