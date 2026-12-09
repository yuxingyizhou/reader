import type {Env} from '../env';
import {authRuntime} from '../auth/auth';
import {body,assertOrigin} from '../security';
import {fail,json} from '../errors';
import {one,read} from '../db';
import {localCoverUrl} from '../../../lib/bookshelf/cover-image';
import {saveCover,deleteCover,retryCover,queueCoverBackfill,processCoverJobs,drainCoverCleanup,coverStats,type CoverRow} from './store';

export async function routeBookCovers(request:Request,env:Env){
 const actor=await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}));if(!actor)fail('UNAUTHENTICATED',401);
 const url=new URL(request.url),admin=url.pathname.startsWith('/api/admin/');
 if(admin&&(actor.role!=='admin'||actor.isAnonymous))fail('FORBIDDEN',403);
 if(!env.READER_FILES)fail('READER_STORAGE_UNCONFIGURED',503);
 if(!admin){
  if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);
  const match=url.pathname.match(/^\/api\/book-covers\/entries\/([^/]+)$/);if(!match)fail('NOT_FOUND',404);
  let id:string;try{id=decodeURIComponent(match[1]);}catch{fail('INVALID_INPUT');}if(id.length>300)fail('INVALID_INPUT');
  const readCover=()=>one<Pick<CoverRow,'generation'|'state'|'object_key'|'mime'>>(env.DB,
   `SELECT c.generation,c.state,c.object_key,c.mime FROM book_covers c JOIN shelf_entries e ON e.id=c.entry_id
    WHERE e.id=? AND (e.user_id=? OR ?='admin')`,[id,actor.userId,actor.role]);
  let row=await readCover();
  if(!row)fail('NOT_FOUND',404);
  if(row.state!=='ready'){
   const state=await saveCover(env,id);
   if(state!=='ready'&&state!=='saving')fail('NOT_FOUND',404);
   row=await readCover();
  }
  // 并发加载时复用首个下载任务，等待图片写入 R2。
  for(let retries=0;row?.state==='saving'&&retries<8&&!request.signal.aborted;retries++){
   await new Promise(resolve=>setTimeout(resolve,500));
   row=await readCover();
  }
  if(row?.state!=='ready'||!row.object_key)fail('NOT_FOUND',404);
  const validator=request.headers.get('if-none-match');
  const object=await env.READER_FILES.get(row.object_key,validator?{onlyIf:new Headers({'if-none-match':validator})}:{});
  const fresh=await readCover();
  if(!object||fresh?.state!=='ready'||fresh.generation!==row.generation)fail('NOT_FOUND',404);
  // 只有鉴权和封面版本检查均通过，浏览器才能复用之前收到的图片。
  const headers={'content-type':row.mime||'application/octet-stream','cache-control':'private, no-cache',
   etag:object.httpEtag,vary:'Cookie','x-content-type-options':'nosniff',
   'content-security-policy':"default-src 'none'; sandbox",'cross-origin-resource-policy':'same-origin'};
  return 'body' in object?new Response(object.body,{headers}):new Response(null,{status:304,headers});
 }
 if(url.pathname==='/api/admin/covers'&&request.method==='GET'){
  const query=(url.searchParams.get('q')||'').trim().toLowerCase(),requested=Number(url.searchParams.get('page')||1);
  if(query.length>120||!Number.isInteger(requested)||requested<1||requested>100000)fail('INVALID_INPUT');
  const from="FROM book_covers c JOIN shelf_entries e ON e.id=c.entry_id LEFT JOIN profiles p ON p.id=e.user_id WHERE instr(lower(json_extract(e.metadata,'$.title')||' '||json_extract(e.metadata,'$.author')),?)>0";
  const total=(await one<{n:number}>(env.DB,'SELECT COUNT(*) n '+from,[query]))!.n,pages=Math.max(1,Math.ceil(total/20)),page=Math.min(requested,pages);
  const rows=await read<CoverRow&{title:string;author:string;owner:string|null}>(env.DB,{sql:"SELECT c.*,json_extract(e.metadata,'$.title') title,json_extract(e.metadata,'$.author') author,p.nickname owner "+from+' ORDER BY title,author,e.id LIMIT 20 OFFSET ?',params:[query,(page-1)*20]});
  return json({items:rows.map(r=>({id:r.entry_id,title:r.title,author:r.author,owner:r.owner||'读者',state:r.state,errorCode:r.last_error,bytes:r.bytes,savedAt:r.saved_at,imageUrl:r.state==='ready'?localCoverUrl(r.entry_id,r.state,r.generation):null})),total,page,pages,stats:await coverStats(env)});
 }
 if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);assertOrigin(request,env);
 const input=await body<{action?:unknown;confirmation?:unknown}>(request,2048);
 if(url.pathname==='/api/admin/covers'){
  if(input.action==='queue')await queueCoverBackfill(env);
  else if(input.action==='process')await processCoverJobs(env,1);
  else fail('INVALID_INPUT');
  return json({stats:await coverStats(env)});
 }
 const match=url.pathname.match(/^\/api\/admin\/covers\/([^/]+)$/);if(!match)fail('NOT_FOUND',404);
 let id:string;try{id=decodeURIComponent(match[1]);}catch{fail('INVALID_INPUT');}if(id.length>300)fail('INVALID_INPUT');
 const entry=await one<{title:string}>(env.DB,"SELECT json_extract(metadata,'$.title') title FROM shelf_entries WHERE id=?",[id]);if(!entry)fail('NOT_FOUND',404);
 if(input.action==='delete'){if(input.confirmation!==entry.title)fail('INVALID_INPUT');await deleteCover(env,id);await drainCoverCleanup(env,5);}
 else if(input.action==='retry')await retryCover(env,id);else fail('INVALID_INPUT');
 return json({stats:await coverStats(env)});
}
