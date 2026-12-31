import type {Env} from '../env';
import {authRuntime,coordinator} from '../auth/auth';
import {body,assertOrigin} from '../security';
import {fail,json} from '../errors';
import {one,read} from '../db';
import {registered,listReaderFiles,type UploadRow} from './reader-file-state';
import {importStoredEpubMetadata} from './reader-epub-import';
export async function verifyStoredEpub(bucket:R2Bucket,row:UploadRow){
 const prefix=await bucket.get(row.object_key,{range:{offset:0,length:1024}}),tail=await bucket.get(row.object_key,{range:{offset:Math.max(0,row.bytes-65557),length:Math.min(row.bytes,65557)}});if(!prefix||!tail)fail('INVALID_EPUB');const head=new Uint8Array(await prefix.arrayBuffer()),end=new Uint8Array(await tail.arrayBuffer()),hv=new DataView(head.buffer),ev=new DataView(end.buffer),text=new TextDecoder('utf-8',{fatal:true});if(head.length<50||hv.getUint32(0,true)!==0x04034b50)fail('INVALID_EPUB');const nameLen=hv.getUint16(26,true),extra=hv.getUint16(28,true),start=30+nameLen+extra;if(text.decode(head.slice(30,30+nameLen))!=='mimetype'||hv.getUint16(8,true)!==0||text.decode(head.slice(start,start+20))!=='application/epub+zip')fail('INVALID_EPUB');
 let footer=-1;for(let i=end.length-22;i>=0;i--)if(ev.getUint32(i,true)===0x06054b50&&i+22+ev.getUint16(i+20,true)===end.length){footer=i;break;}if(footer<0)fail('INVALID_EPUB');const count=ev.getUint16(footer+10,true),length=ev.getUint32(footer+12,true),offset=ev.getUint32(footer+16,true);if(count>10000||length>2*1024*1024||offset+length>row.bytes-22||ev.getUint16(footer+4,true)!==0||ev.getUint16(footer+6,true)!==0)fail('INVALID_EPUB');const directory=await bucket.get(row.object_key,{range:{offset,length}});if(!directory)fail('INVALID_EPUB');const bytes=new Uint8Array(await directory.arrayBuffer()),view=new DataView(bytes.buffer),names=new Set<string>();let at=0,total=0;
 for(let n=0;n<count;n++){if(at+46>bytes.length||view.getUint32(at,true)!==0x02014b50)fail('INVALID_EPUB');if(view.getUint16(at+8,true)&1)fail('DRM_UNSUPPORTED');const method=view.getUint16(at+10,true);if(method!==0&&method!==8)fail('INVALID_EPUB');total+=view.getUint32(at+24,true);if(total>150*1024*1024)fail('PAYLOAD_TOO_LARGE',413);const size=view.getUint16(at+28,true),extraSize=view.getUint16(at+30,true),comment=view.getUint16(at+32,true);if(at+46+size+extraSize+comment>bytes.length)fail('INVALID_EPUB');let name:string;try{name=decodeURIComponent(text.decode(bytes.slice(at+46,at+46+size)));}catch{fail('INVALID_EPUB');}if(!name||/[\\\x00-\x1f]|%25/i.test(name)||name.startsWith('/')||name.split('/').includes('..')||name.includes(':')||names.has(name))fail('INVALID_EPUB');names.add(name);at+=46+size+extraSize+comment;}
 if(at!==bytes.length||!names.has('META-INF/container.xml')||![...names].some(name=>name.endsWith('.opf'))||names.has('META-INF/encryption.xml'))fail('INVALID_EPUB');
}
export async function drainReaderFiles(env:Env,limit=20){if(!env.READER_FILES)return;const jobs=await read<{object_key:string;generation:number}>(env.DB,{sql:'SELECT object_key,generation FROM reader_file_cleanup WHERE available_at<=? ORDER BY created_at LIMIT ?',params:[Date.now(),limit]});for(const job of jobs){try{await env.READER_FILES.delete(job.object_key);await env.DB.prepare('DELETE FROM reader_file_cleanup WHERE object_key=? AND generation=?').bind(job.object_key,job.generation).run();}catch{/* Retain the outbox row for the scheduled retry. */}}}
export async function sweepReaderFiles(env:Env){if(!env.READER_FILES)return;await coordinator(env).readerFileSweep();await drainReaderFiles(env,50);}
export async function routeReaderFiles(request:Request,env:Env){
 const actor=registered(await authRuntime(env).resolveActor(new Request(request.url,{headers:request.headers}))),url=new URL(request.url),match=/^\/api\/reader\/uploads(?:\/([a-f0-9-]{36})\/(body|content|delete|cover))?$/.exec(url.pathname);if(!match)fail('NOT_FOUND',404);if(request.method!=='GET')assertOrigin(request,env);if(!env.READER_FILES)fail('READER_STORAGE_UNCONFIGURED',503);
 const [_,id,action]=match,authRequest=new Request(request.url,{headers:request.headers});
 const entryId=url.searchParams.get('entry');
 if(entryId!==null&&(!entryId||entryId.length>300))fail('INVALID_INPUT');
 const importMetadata=async(uploadId:string)=>{
  try{await importStoredEpubMetadata(env,actor.userId,uploadId,entryId);}
  catch{/* Metadata extraction must not undo a successfully uploaded EPUB. */}
 };
 if(!id){
  if(request.method==='GET')return json(await listReaderFiles(env.DB,actor,url.searchParams.get('bookId'),Number(url.searchParams.get('page')||1),url.searchParams.get('hash'),url.searchParams.get('management')==='1'));
  if(request.method==='POST'){
   const reservation=await coordinator(env).readerFileAction(authRequest,'reserve',await body(request)) as {id:string;existing?:boolean};
   if(reservation.existing)await importMetadata(reservation.id);
   return json(reservation,201);
  }
  fail('METHOD_NOT_ALLOWED',405);
 }
 if(action==='cover'){
  if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);
  const owned=await one<{id:string}>(env.DB,"SELECT id FROM reader_uploads WHERE id=? AND owner_id=? AND status='ready'",[id,actor.userId]);
  if(!owned)fail('NOT_FOUND',404);
  const result=await importStoredEpubMetadata(env,actor.userId,id,entryId,true);
  return json({result:result??'unmatched'});
 }
 if(action==='delete'){if(request.method!=='POST')fail('METHOD_NOT_ALLOWED',405);const input=await body<{confirmation:string}>(request);const result=await coordinator(env).readerFileAction(authRequest,'delete',{id,confirmation:input.confirmation});await drainReaderFiles(env,2);return json(result);}
 if(action==='content'){if(request.method!=='GET')fail('METHOD_NOT_ALLOWED',405);const row=await one<UploadRow>(env.DB,"SELECT * FROM reader_uploads WHERE id=? AND owner_id=? AND status='ready'",[id,actor.userId]);if(!row)fail('NOT_FOUND',404);const object=await env.READER_FILES.get(row.object_key);if(!object)fail('NOT_FOUND',404);return new Response(object.body,{headers:{'content-type':row.filename.toLowerCase().endsWith('.pdf')?'application/pdf':row.filename.toLowerCase().endsWith('.mobi')?'application/x-mobipocket-ebook':'application/epub+zip','content-length':String(row.bytes),'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(row.filename),'cache-control':'private, no-store','x-content-type-options':'nosniff'}});}
 if(action!=='body'||request.method!=='PUT')fail('METHOD_NOT_ALLOWED',405);const row=await coordinator(env).readerFileAction(authRequest,'claim',{id}) as UploadRow;
 let result:{ok:true;id?:string;existing?:boolean};
 try{if(!request.body)fail('INVALID_INPUT');const fixed=new FixedLengthStream(row.bytes),copy=request.body.pipeTo(fixed.writable,{signal:AbortSignal.timeout(180000)}),store=env.READER_FILES.put(row.object_key,fixed.readable,{sha256:row.sha256,httpMetadata:{contentType:'application/epub+zip'},onlyIf:{etagDoesNotMatch:'*'}});const results=await Promise.allSettled([copy,store]);if(results.some(result=>result.status==='rejected')||results[1].status!=='fulfilled'||!results[1].value)fail('INVALID_EPUB');await verifyStoredEpub(env.READER_FILES,row);result=await coordinator(env).readerFileAction(authRequest,'finish',{id}) as typeof result;}
 catch{await coordinator(env).readerFileFailure(row.id,row.object_key,row.bytes);await drainReaderFiles(env,2);fail('INVALID_EPUB');}
 await importMetadata(result.id??row.id);
 return json(result);
}
