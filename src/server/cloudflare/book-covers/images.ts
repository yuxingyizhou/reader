import {read,statement} from '../db';
import {fail} from '../errors';

export async function coverStates(db:D1Database,owner:string,ids:string[],embedded:boolean){
 const rows=await read<{entry_id:string;state:string;attempts:number}>(db,statement(
  `SELECT c.entry_id,c.state,c.attempts FROM book_covers c JOIN shelf_entries e ON e.id=c.entry_id
   WHERE e.user_id=? AND e.hidden=0 AND (c.epub_embedded=0 OR ?=1)
   AND e.id IN (${ids.map(()=>'?').join(',')})`,owner,Number(embedded),...ids));
 const states=new Map(rows.map(r=>[r.entry_id,r.state==='ready'?'ready':
  r.state==='queued'||r.state==='saving'?'pending':r.state==='failed'?(r.attempts<3?'retrying':'failed'):'missing']));
 return ids.map(id=>states.get(id)||'missing');
}

type Asset={object_key:string|null;mime:string|null;generation:number};
type Bucket=R2Bucket & {thumbnail?:(key:string,options:R2GetOptions)=>Promise<R2Object|R2ObjectBody|null>};
export async function serveCover(bucket:Bucket,request:Request,current:()=>Promise<Asset|null>){
 const row=await current();
 if(!row?.object_key?.startsWith('covers/')||!row.mime||!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(row.mime))fail('NOT_FOUND',404);
 const validator=request.headers.get('if-none-match');
 const options=validator?{onlyIf:new Headers({'if-none-match':validator})}:{};
 const small=new URL(request.url).searchParams.get('size')==='M';
 const thumb=small&&bucket.thumbnail?await bucket.thumbnail(row.object_key,options):null;
 const object=thumb||await bucket.get(row.object_key,options);
 const fresh=await current();
 if(!object||fresh?.object_key!==row.object_key||fresh.generation!==row.generation||fresh.mime!==row.mime)fail('NOT_FOUND',404);
 const headers={'content-type':thumb?'image/webp':row.mime,'cache-control':'private, no-cache',
  etag:object.httpEtag,vary:'Cookie','x-content-type-options':'nosniff',
  'content-security-policy':"default-src 'none'; sandbox",'cross-origin-resource-policy':'same-origin'};
 return 'body' in object?new Response((object as R2ObjectBody).body,{headers}):new Response(null,{status:304,headers});
}
