import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
import {makeReaderZip,readerEntries} from '../../helpers/reader-fixtures.mjs';
let h:Awaited<ReturnType<typeof createHarness>>,admin='',alice='',bob='',bookId='',uploaded='',hash='',fileBytes:Uint8Array;
const capture=(r:{headers:{getSetCookie:()=>string[]}})=>r.headers.getSetCookie().map(c=>c.split(';')[0]).filter(c=>c.startsWith('better-auth.session_token=')).at(-1)||'';
const call=(path:string,input?:unknown,cookie=admin,origin='http://localhost')=>h.fetch('http://localhost'+path,{method:input===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});
beforeAll(async()=>{h=await createHarness({readerEnabled:true,outbound:async request=>new URL(request.url).hostname==='www.wikidata.org'?Response.json({search:[]}):new Response(null,{status:404})});expect((await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email:'admin@example.com',name:'Admin',password:'Admin-password-123'})})).status).toBe(201);admin=capture(await call('/api/auth/sign-in/email',{email:'admin@example.com',password:'Admin-password-123'},''));for(const name of ['alice','bob']){expect((await call('/api/admin/users',{email:name+'@example.com',name,password:'Reader-password-123'})).status).toBe(201);const cookie=capture(await call('/api/auth/sign-in/email',{email:name+'@example.com',password:'Reader-password-123'},''));if(name==='alice')alice=cookie;else bob=cookie;}const response=await call('/api/rpc',{method:'add_book',args:{p_title:'共享测试书',p_author:'本地作者'}},alice);expect(response.status).toBe(200);bookId=(await response.json() as any).data.id;fileBytes=new Uint8Array(await(await makeReaderZip(readerEntries())).arrayBuffer());hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',fileBytes as Uint8Array<ArrayBuffer>))].map(n=>n.toString(16).padStart(2,'0')).join('');});
afterAll(async()=>h?.dispose());
const reserve=(cookie=alice,extra={})=>call('/api/reader/uploads',{bookId,filename:'中文样书.epub',bytes:fileBytes.length,sha256:hash,...extra},cookie);
it.each(['image','cover-page'])('reads and saves the EPUB %s cover and private description for the attached shelf edition',async mode=>{
 const rpc=async(method:string,args:unknown)=>(await (await call('/api/rpc',{method,args},alice)).json() as any).data;
 const target=await rpc('prepare_private_epub',{p_status:'want',p_metadata:{title:'元数据样书',author:'确认作者',isbn:mode==='cover-page'?'9787208172036':null}});
 const cover=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
 const entries:Record<string,string|Uint8Array>=readerEntries({'EPUB/images/cover.png':cover});
 entries['EPUB/package.opf']=String(entries['EPUB/package.opf'])
  .replace('</metadata>','<dc:creator>文件作者</dc:creator><dc:description><![CDATA[<p>书内简介。</p>]]></dc:description><dc:identifier>urn:isbn:9787208172036</dc:identifier></metadata>')
  .replace('<manifest>','<manifest><item id="cover" href="images/cover.png" media-type="image/png" properties="cover-image"/>');
 if(mode==='cover-page'){
  entries['EPUB/package.opf']=String(entries['EPUB/package.opf'])
   .replace('<dc:identifier>urn:isbn:9787208172036','<dc:identifier>urn:isbn:9780306406157</dc:identifier><dc:identifier>urn:isbn:9787208172036')
   .replace('href="images/cover.png" media-type="image/png" properties="cover-image"','href="cover.xhtml" media-type="application/xhtml+xml"')
   .replace('</manifest>','</manifest><guide><reference type="cover" href="cover.xhtml"/></guide>');
  entries['EPUB/cover.xhtml']='<html xmlns="http://www.w3.org/1999/xhtml"><body><img src="images/cover.png" alt=""/></body></html>';
 }
 const bytes=new Uint8Array(await (await makeReaderZip(entries)).arrayBuffer());
 const sha256=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
 const reserved=await reserve(alice,{bookId:target.book.id,sha256,bytes:bytes.length});
 expect(reserved.status).toBe(201);
 const id=(await reserved.json() as any).id;
 const uploaded=await h.fetch('http://localhost/api/reader/uploads/'+id+'/body?entry='+encodeURIComponent(target.entryId),{method:'PUT',headers:{origin:'http://localhost',cookie:alice,'content-type':'application/epub+zip'},body:bytes});
 expect(uploaded.status).toBe(200);
 const shelf=await rpc('get_personal_shelf_entry',{p_entry_id:target.entryId});
 expect(shelf).toMatchObject({title:'元数据样书',author:'确认作者',isbn:'9787208172036',epubIntro:'书内简介。',intro:'书内简介。',introSource:'epub'});
 expect(shelf.localCoverUrl).toMatch(/^\/api\/book-covers\//);
 expect((await call(shelf.localCoverUrl,undefined,bob)).status).toBe(404);
 const repair='/api/reader/uploads/'+id+'/cover';
 expect((await call(repair,{},bob)).status).toBe(404);
 expect(await (await call(repair,{},alice)).json()).toEqual({result:'existing'});
 await h.db.prepare("UPDATE book_covers SET state='queued',object_key=NULL WHERE entry_id=?").bind(target.entryId).run();
 expect(await (await call(repair,{},alice)).json()).toEqual({result:'saved'});
 const image=await call(shelf.localCoverUrl,undefined,alice);
 expect(image.headers.get('content-type')).toBe('image/png');
 expect(new Uint8Array(await image.arrayBuffer())).toEqual(cover);
 const config={entryIds:[target.entryId],contentIds:[],fields:[],includeProfile:false};
 const preview=await call('/api/library/publications/preview',config,alice);
 expect(preview.status).toBe(200);
 expect(await preview.json()).toMatchObject({books:[{title:'元数据样书',intro:null}]});
 const organizer=await call('/api/library/organizer/generate',{entryId:target.entryId},alice);
 expect(await organizer.json()).toMatchObject({current:{intro:'书内简介。',introSource:'epub'},intro:null,introReason:'already_filled'});
 const changeIntro=(intro:string|null)=>rpc('update_shelf_entry',{p_entry_id:target.entryId,p_status:shelf.status,p_metadata:{title:shelf.title,author:shelf.author,isbn:shelf.isbn,intro}});
 expect(await changeIntro('手填版本')).toMatchObject({intro:'手填版本',epubIntro:'书内简介。'});
 await changeIntro(null);
 expect((await rpc('get_personal_shelf_entry',{p_entry_id:target.entryId})).intro).toBeFalsy();
 expect(await changeIntro(shelf.epubIntro)).toMatchObject({intro:'书内简介。',introSource:'epub'});
 expect(await (await call('/api/library/publications/preview',config,alice)).json()).toMatchObject({books:[{intro:null}]});
 const existingPublication=await h.db.prepare('SELECT revision FROM library_publications WHERE enabled=1').first<number>('revision');
 const publication=await call('/api/library/publications',{...config,expectedRevision:existingPublication??0,confirmed:true},alice);
 expect(publication.status).toBe(200);
 const {slug}=await publication.json() as {slug:string};
 expect((await call('/api/public/library/'+slug+'/covers/0',undefined,'')).status).toBe(404);
 expect((await call('/api/reader/uploads/'+id+'/delete',{confirmation:'中文样书.epub'},alice)).status).toBe(200);
});
it('denies guests, validates origin and metadata, and reserves an owner-bound file',async()=>{expect((await call('/api/reader/uploads',undefined,'')).status).toBe(401);expect((await call('/api/reader/uploads',{bookId,filename:'x.epub',bytes:12,sha256:hash},alice,'https://evil.invalid')).status).toBe(403);expect((await reserve(alice,{bytes:30*1024*1024+1})).status).toBe(413);const r=await reserve();expect(r.status).toBe(201);uploaded=(await r.json() as any).id;expect(uploaded).toMatch(/^[a-f0-9-]{36}$/);});
it('streams a checked EPUB and limits list and content to its owner',async()=>{const denied=await h.fetch('http://localhost/api/reader/uploads/'+uploaded+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:bob,'content-type':'application/epub+zip'},body:fileBytes});expect(denied.status).toBe(403);const r=await h.fetch('http://localhost/api/reader/uploads/'+uploaded+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:alice,'content-type':'application/epub+zip','content-length':String(fileBytes.length)},body:fileBytes});expect(r.status,await r.clone().text()).toBe(200);const privateList=await call('/api/reader/uploads?bookId='+bookId,undefined,bob);expect((await privateList.json() as any).items).toHaveLength(0);expect((await call('/api/reader/uploads/'+uploaded+'/content',undefined,bob)).status).toBe(404);const list=await call('/api/reader/uploads?bookId='+bookId,undefined,alice);expect(list.status).toBe(200);const data=await list.json() as any;expect(data.items).toHaveLength(1);expect(data.items[0]).toMatchObject({mine:true,canDelete:true,bytes:fileBytes.length,sha256:hash});expect(JSON.stringify(data)).not.toMatch(/alice@example|owner_id|object_key|cookie/i);const body=await call('/api/reader/uploads/'+uploaded+'/content',undefined,alice);expect(body.status).toBe(200);expect(body.headers.get('cache-control')).toBe('private, no-store');expect(new Uint8Array(await body.arrayBuffer())).toEqual(fileBytes);});
it('enforces filename confirmation and owner/admin deletion on the server',async()=>{expect((await call('/api/reader/uploads/'+uploaded+'/delete',{confirmation:'中文样书.epub'},bob)).status).toBe(403);expect((await call('/api/reader/uploads/'+uploaded+'/delete',{confirmation:'wrong'},alice)).status).toBe(400);expect((await call('/api/reader/uploads/'+uploaded+'/delete',{confirmation:'中文样书.epub'},alice)).status).toBe(200);expect((await call('/api/reader/uploads/'+uploaded+'/content',undefined,bob)).status).toBe(404);expect((await call('/api/reader/uploads?bookId='+bookId,undefined,bob).then(r=>r.json()) as any).items).toEqual([]);});
it('keeps wrong hashes/malformed files unpublished and cleans their objects',async()=>{const r=await reserve(alice,{sha256:'0'.repeat(64)}),id=(await r.json() as any).id;const body=await h.fetch('http://localhost/api/reader/uploads/'+id+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:alice,'content-type':'application/epub+zip','content-length':String(fileBytes.length)},body:fileBytes});expect(body.status).toBe(400);const entries=(await call('/api/reader/uploads',undefined,bob).then(r=>r.json()) as any).items;expect(entries).toHaveLength(0);});
it('rejects declared-length mismatches, encrypted archives and invalid directories',async()=>{
 for(const mode of ['short','long','encrypted','missing']){
  const entries:Record<string,string>=readerEntries();if(mode==='encrypted')entries['META-INF/encryption.xml']='<encryption/>';if(mode==='missing')delete entries['META-INF/container.xml'];
  const bytes=new Uint8Array(await(await makeReaderZip(entries)).arrayBuffer()),sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
  const r=await reserve(alice,{bytes:bytes.length+(mode==='short'?1:mode==='long'?-1:0),sha256}),id=(await r.json() as any).id;
  expect((await h.fetch('http://localhost/api/reader/uploads/'+id+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:alice},body:bytes})).status).toBe(400);
  expect(await h.db.prepare('SELECT id FROM reader_uploads WHERE id=?').bind(id).first()).toBeNull();
 }
});
it('expires reservations and prevents re-upload or late publish after owner/admin removal',async()=>{
 const id=(await reserve().then(r=>r.json()) as any).id;
 await h.db.prepare('UPDATE reader_uploads SET expires_at=0 WHERE id=?').bind(id).run();
 expect((await h.fetch('http://localhost/api/reader/uploads/'+id+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:alice},body:fileBytes})).status).toBe(409);
 expect((await call('/api/reader/uploads/'+id+'/delete',{confirmation:'中文样书.epub'},admin)).status).toBe(200);
 expect((await h.fetch('http://localhost/api/reader/uploads/'+id+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:alice},body:fileBytes})).status).toBe(404);
});
it('serializes quota reservations and counts cleanup bytes until objects are removed',async()=>{
 const limit=5*1024**3,size=30*1024**2;
 await h.db.prepare('INSERT INTO reader_file_cleanup(object_key,bytes,created_at) VALUES(?,?,?)').bind('quota-fixture',limit-size,Date.now()).run();
 const responses=await Promise.all([reserve(alice,{bytes:size}),reserve(bob,{bytes:size})]);expect(responses.map(r=>r.status).sort()).toEqual([201,409]);
 const winner=responses.find(r=>r.status===201)!,id=(await winner.json() as any).id;
 await h.db.prepare('DELETE FROM reader_uploads WHERE id=?').bind(id).run();await h.db.prepare("DELETE FROM reader_file_cleanup WHERE object_key='quota-fixture'").run();
});
it('paginates twelve versions and lets administrators remove any file',async()=>{
 const owner=await h.db.prepare('SELECT id FROM user WHERE email=?').bind('alice@example.com').first<{id:string}>();
 const ids:string[]=[];for(let i=0;i<13;i++){const id=crypto.randomUUID();ids.push(id);await h.db.prepare("INSERT INTO reader_uploads(id,book_id,owner_id,object_key,filename,bytes,sha256,status,created_at,expires_at) VALUES(?,?,?,?,?,?,?,'ready',?,?)").bind(id,bookId,owner!.id,'test/'+id,'x.epub',32,hash,Date.now()+i,Date.now()+900000).run();}
 const first=await call('/api/reader/uploads?management=1',undefined,admin).then(r=>r.json()) as any;expect(first).toMatchObject({total:13,pages:2,pageSize:12});expect(first.items).toHaveLength(12);expect(first.items.every((item:any)=>item.canDelete&&!item.mine)).toBe(true);
 expect((await call('/api/reader/uploads?page=2',undefined,alice).then(r=>r.json()) as any).items).toHaveLength(1);
 for(const id of ids)expect((await call('/api/reader/uploads/'+id+'/delete',{confirmation:'x.epub'},admin)).status).toBe(200);
});
it('does not acknowledge a new cleanup request with an older object deletion',async()=>{
 const key='race/'+crypto.randomUUID();await h.db.prepare('INSERT INTO reader_file_cleanup(object_key,bytes,created_at) VALUES(?,?,?)').bind(key,4,Date.now()).run();
 expect((await call('/__test/reader-drain-race',{id:crypto.randomUUID(),key})).status).toBe(200);
 expect(await h.db.prepare('SELECT object_key FROM reader_file_cleanup WHERE object_key=?').bind(key).first()).not.toBeNull();
 const bucket=await h.mf.getR2Bucket('READER_FILES');expect(await bucket.get(key)).not.toBeNull();
 await call('/__test/reader-drain',{});expect(await bucket.get(key)).toBeNull();expect(await h.db.prepare('SELECT object_key FROM reader_file_cleanup WHERE object_key=?').bind(key).first()).toBeNull();
});
it('holds an uploading tombstone and its quota until the writer settles',async()=>{
 const id=(await reserve().then(r=>r.json()) as any).id;await h.db.prepare("UPDATE reader_uploads SET status='uploading' WHERE id=?").bind(id).run();
 const row=await h.db.prepare('SELECT object_key FROM reader_uploads WHERE id=?').bind(id).first<{object_key:string}>(),bucket=await h.mf.getR2Bucket('READER_FILES');await bucket.put(row!.object_key,'late');
 expect((await call('/api/reader/uploads/'+id+'/delete',{confirmation:'中文样书.epub'},admin)).status).toBe(200);
 expect(await bucket.get(row!.object_key)).not.toBeNull();const tombstone=await h.db.prepare('SELECT bytes,available_at FROM reader_file_cleanup WHERE object_key=?').bind(row!.object_key).first<{bytes:number;available_at:number}>();expect(tombstone!.bytes).toBe(fileBytes.length);expect(tombstone!.available_at).toBeGreaterThan(Date.now());
 // Emulate expiry after a crashed writer; only this isolated test changes the deadline.
 await h.db.prepare('UPDATE reader_file_cleanup SET available_at=0 WHERE object_key=?').bind(row!.object_key).run();await call('/__test/reader-drain',{});expect(await bucket.get(row!.object_key)).toBeNull();
});
it('enqueues uploaded objects when an administrator deletes the public book',async()=>{
 const book=(await call('/api/rpc',{method:'add_book',args:{p_title:'管理员文件清理回归',p_author:'本地测试'}},alice).then(r=>r.json()) as any).data;
 const id=(await reserve(alice,{bookId:book.id}).then(r=>r.json()) as any).id;expect((await h.fetch('http://localhost/api/reader/uploads/'+id+'/body',{method:'PUT',headers:{origin:'http://localhost',cookie:alice},body:fileBytes})).status).toBe(200);
 const row=await h.db.prepare('SELECT object_key FROM reader_uploads WHERE id=?').bind(id).first<{object_key:string}>();
 expect((await call('/api/admin/books/'+book.id+'/delete',{confirmation:book.title})).status).toBe(200);expect((await call('/api/reader/uploads/'+id+'/content',undefined,bob)).status).toBe(404);
 expect(await h.db.prepare('SELECT object_key FROM reader_file_cleanup WHERE object_key=?').bind(row!.object_key).first()).not.toBeNull();await call('/__test/reader-drain',{});expect(await(await h.mf.getR2Bucket('READER_FILES')).get(row!.object_key)).toBeNull();
});
