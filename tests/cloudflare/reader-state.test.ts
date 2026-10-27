import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
let h:Awaited<ReturnType<typeof createHarness>>,admin='',alice='',bob='',bookId='';
const hash='a'.repeat(64),deviceId=crypto.randomUUID();
const capture=(r:{headers:{getSetCookie:()=>string[]}})=>r.headers.getSetCookie().map(c=>c.split(';')[0]).filter(c=>c.startsWith('better-auth.session_token=')).at(-1)||'';
const call=(path:string,input?:unknown,cookie=alice,origin='http://localhost')=>h.fetch('http://localhost'+path,{method:input===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});
const point=(progress=.7)=>({cfi:'epubcfi(/6/2!/4/2/1:0)',sectionHref:'chapter.xhtml',sectionLabel:'第一章',progress});
const annotation=()=>({cfi:'epubcfi(/6/2!/4/2/1:0,/1:0,/1:4)',sectionHref:'chapter.xhtml',sectionIndex:0,quote:'安静阅读',prefix:'',suffix:'',mark:'highlight',color:'yellow',note:'自己的想法'});
const sync=(operations:unknown[],cookie=alice,scope={bookId,hash})=>call('/api/reader/sync',{scope,operations},cookie);
const state=(cookie=alice,suffix='')=>call(`/api/reader/state?bookId=${bookId}&hash=${hash}${suffix}`,undefined,cookie);
const operation=(kind='progress',value:unknown=point(),baseRevision=0,id?:string)=>({opId:crypto.randomUUID(),deviceId,kind,value,baseRevision,...(id?{id}:{})});
beforeAll(async()=>{
 h=await createHarness();
 expect((await h.fetch('http://localhost/api/admin/bootstrap',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json','x-bootstrap-secret':'test-bootstrap-secret'},body:JSON.stringify({email:'admin@example.com',name:'Admin',password:'Admin-password-123'})})).status).toBe(201);
 admin=capture(await call('/api/auth/sign-in/email',{email:'admin@example.com',password:'Admin-password-123'},''));
 for(const name of ['alice','bob']){expect((await call('/api/admin/users',{email:name+'@example.com',name,password:'Reader-password-123'},admin)).status).toBe(201);const cookie=capture(await call('/api/auth/sign-in/email',{email:name+'@example.com',password:'Reader-password-123'},''));if(name==='alice')alice=cookie;else bob=cookie;}
 bookId=(await(await call('/api/rpc',{method:'add_book',args:{p_title:'阅读同步样书',p_author:'自制作者'}})).json() as any).data.id;
});
afterAll(async()=>h?.dispose());
it('supports private progress without R2 and rejects unauthenticated or cross-origin writes',async()=>{
 expect((await state('')).status).toBe(401);
 expect((await call('/api/reader/sync',{scope:{bookId,hash},operations:[operation()]},alice,'https://evil.invalid')).status).toBe(403);
 const r=await sync([operation()]);expect(r.status,await r.clone().text()).toBe(200);
 expect((await r.json() as any).results[0]).toMatchObject({status:'applied',record:{revision:1,value:{progress:.7}}});
 for(const cookie of [bob,admin])expect((await(await state(cookie)).json() as any).progress.value).toBeNull();
 expect((await state()).headers.get('cache-control')).toBe('private, no-store');
});
it('deduplicates exact operations, rejects reuse and preserves revision conflicts including rereading',async()=>{
 const op=operation('progress',point(.3),1),first=await(await sync([op])).json() as any;
 expect(first.results[0]).toMatchObject({status:'applied',record:{revision:2,value:{progress:.3}}});
 expect((await(await sync([op])).json() as any).results[0]).toEqual(first.results[0]);
 expect((await(await sync([{...op,value:point(.9)}])).json() as any).results[0]).toMatchObject({status:'rejected',code:'READER_OP_REUSED'});
 expect((await(await sync([operation('progress',point(.8),1)])).json() as any).results[0]).toMatchObject({status:'conflict',current:{revision:2,value:{progress:.3}}});
});
it('keeps private annotations and deletion tombstones without resurrecting old edits',async()=>{
 const id=crypto.randomUUID(),create=operation('annotation',annotation(),0,id);
 expect((await(await sync([create])).json() as any).results[0].status).toBe('applied');
 expect((await(await state()).json() as any).annotations).toHaveLength(1);
 expect((await(await state(bob)).json() as any).annotations).toHaveLength(0);
 expect((await(await sync([operation('annotation',null,1,id)])).json() as any).results[0]).toMatchObject({status:'applied',record:{deleted:true,value:null,revision:2}});
 expect((await(await sync([operation('annotation',annotation(),1,id)])).json() as any).results[0].status).toBe('conflict');
 const row=(await(await state()).json() as any).annotations[0];expect(row.value).toBeNull();expect(JSON.stringify(row)).not.toContain('自己的想法');
});
it('validates complete batches and exact bounds before writing',async()=>{
 expect((await sync(Array.from({length:21},()=>operation()))).status).toBe(400);
 expect((await call('/api/reader/sync',{scope:{bookId,hash,userId:'other'},operations:[operation()]})).status).toBe(400);
 for(const value of [{...annotation(),note:'x'.repeat(10001)},{...annotation(),quote:'x'.repeat(4001)},{...annotation(),prefix:'x'.repeat(121)},{...annotation(),color:'red'}])expect((await sync([operation('annotation',value,0,crypto.randomUUID())])).status).toBe(400);
 expect((await call('/api/reader/sync',{scope:{bookId,hash},operations:[],padding:'x'.repeat(128*1024)})).status).toBe(413);
 const r=await sync([operation('bookmark',{cfi:point().cfi,sectionHref:'chapter.xhtml',sectionLabel:'第一章',excerpt:'书签'},0,crypto.randomUUID()),operation('progress',point(.9),0)]);
 expect((await r.json() as any).results.map((v:any)=>v.status)).toEqual(['applied','conflict']);
});
it('does not turn annotation-only state into recent reading and rejects stale pagination',async()=>{
 const otherHash='b'.repeat(64);
 expect((await sync([operation('annotation',annotation(),0,crypto.randomUUID())],alice,{bookId,hash:otherHash})).status).toBe(200);
 const recent=await(await call('/api/reader/recent')).json() as any;expect(recent.items.map((v:any)=>v.scope.hash)).toEqual([hash]);
 const rows=[];for(let i=0;i<101;i++)rows.push(operation('annotation',annotation(),0,crypto.randomUUID()));
 for(let i=0;i<rows.length;i+=20)expect((await sync(rows.slice(i,i+20))).status).toBe(200);
 const page=await(await state()).json() as any;expect(page.annotations).toHaveLength(100);expect(page.nextCursor).toBeTruthy();
 await sync([operation('annotation',annotation(),0,crypto.randomUUID())]);
 const stale=await state(alice,'&cursor='+encodeURIComponent(page.nextCursor));expect(stale.status).toBe(409);expect((await stale.json() as any).error.code).toBe('READER_STATE_CHANGED');
});
it('returns recent cover metadata only from the reader own visible shelf',async()=>{
 const rpc=async(method:string,args:unknown,cookie=alice)=>{const r=await call('/api/rpc',{method,args},cookie);expect(r.status,await r.clone().text()).toBe(200);return(await r.json() as any).data;};
 const metadata={title:'阅读同步样书',author:'自制作者',isbn:null,coverUrl:null,intro:null,sourceUrl:null};
 const own=await rpc('add_shelf_entry',{p_metadata:{...metadata,openLibraryCoverId:15152634},p_status:'reading'});const linked=await rpc('register_shelf_book',{p_entry_id:own.id});expect(linked.id).toBe(bookId);
 const foreign=await rpc('add_shelf_entry',{p_metadata:{...metadata,openLibraryCoverId:999999},p_status:'reading'},bob);await rpc('register_shelf_book',{p_entry_id:foreign.id},bob);
 await sync([operation()],alice,{bookId,hash:'c'.repeat(64)});
 const recent=await(await call('/api/reader/recent')).json() as any;expect(recent.items.find((item:any)=>item.scope.bookId===bookId)?.cover).toEqual({coverUrl:null,openLibraryCoverId:15152634,localCoverUrl:`/api/book-covers/entries/${own.id}?v=1`});expect(JSON.stringify(recent)).not.toContain('999999');
 await rpc('hide_shelf_entry',{p_entry_id:own.id});const hidden=await(await call('/api/reader/recent')).json() as any;expect(hidden.items.find((item:any)=>item.scope.bookId===bookId)?.cover).toBeNull();
});

it('enforces active annotation and bookmark quotas and cleans account-owned data',async()=>{
 const user=await h.db.prepare("SELECT id FROM user WHERE email='bob@example.com'").first<{id:string}>();
 for(const [table,limit,value] of [['reader_annotations',1000,annotation()],['reader_bookmarks',100,{cfi:point().cfi,sectionHref:'chapter.xhtml',sectionLabel:'第一章',excerpt:'书签'}]] as const){
  await h.db.prepare(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<?) INSERT INTO ${table}(user_id,book_id,hash,id,value_json,revision,created_at,updated_at,deleted) SELECT ?,?,?,printf('%08x-0000-4000-8000-000000000000',x),?,1,1,1,0 FROM n`).bind(limit,user!.id,bookId,hash,JSON.stringify(value)).run();
  const kind=table==='reader_annotations'?'annotation':'bookmark';
  expect((await(await sync([operation(kind,value,0,crypto.randomUUID())],bob)).json() as any).results[0]).toMatchObject({status:'rejected',code:'READER_LIMIT'});
  expect((await(await sync([operation(kind,null,1,'00000001-0000-4000-8000-000000000000'),operation(kind,value,0,crypto.randomUUID())],bob)).json() as any).results.map((r:any)=>r.status)).toEqual(['applied','applied']);
 }
 expect((await call('/api/admin/users/'+user!.id+'/delete',{confirmation:'bob@example.com'},admin)).status).toBe(200);
 for(const table of ['reader_progress','reader_annotations','reader_bookmarks','reader_sync_receipts'])expect(await h.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE user_id=?`).bind(user!.id).first('n')).toBe(0);
 expect((await sync([operation()],bob)).status).toBe(401);
});
it('checks an unchanged state version without retransmitting private annotations',async()=>{
 const full=await(await state()).json() as any;
 const light=await state(alice,'&knownVersion='+full.stateVersion);expect(light.status).toBe(200);const data=await light.json() as any;expect(data.unchanged).toBe(true);expect(data.annotations).toHaveLength(0);expect(data.bookmarks).toHaveLength(0);expect(data.progress).toEqual(full.progress);expect((await state(alice,'&knownVersion=bad')).status).toBe(400);
});
it('deletes all reader data with the public book and forbids offline resurrection',async()=>{
 expect((await call(`/api/admin/books/${bookId}/delete`,{confirmation:'阅读同步样书'},admin)).status).toBe(200);
 for(const table of ['reader_progress','reader_annotations','reader_bookmarks','reader_sync_receipts'])expect(await h.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE book_id=?`).bind(bookId).first('n')).toBe(0);
 expect((await sync([operation()])).status).toBe(404);
});

