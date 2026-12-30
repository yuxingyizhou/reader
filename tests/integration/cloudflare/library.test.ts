import {beforeAll,afterAll,it,expect} from 'vitest';
import {createHarness} from './harness';
import {executeShelf} from '../../../src/server/cloudflare/shelf/shelf';
import {libraryRead,libraryMutate} from '../../../src/server/cloudflare/library/service';
let h:Awaited<ReturnType<typeof createHarness>>;
const actor={userId:'library-owner',sessionId:'session',isAnonymous:false,role:'user' as const};
beforeAll(async()=>{h=await createHarness();});afterAll(async()=>h?.dispose());
it('computes whole-library stats, nullable completion dates, strict revisions and ownership',async()=>{
 for(let i=0;i<31;i++)await executeShelf(h.db,actor,{method:'add_shelf_entry',args:{p_metadata:{title:`书 ${i}`,author:'同一作者'},p_status:'read'}},1000);
 const overview=await libraryRead(h.db,actor,'overview',{}) as any;expect(overview.books).toHaveLength(31);expect(overview.stats.missingCompletedDate).toBe(31);
 const id=overview.books[0].id;
 await libraryMutate(h.db,actor,'details',id,{expectedRevision:0,rating:5,pages:200,completedDate:'2024-02-29',tags:['历史']},2000);
 await expect(libraryMutate(h.db,actor,'details',id,{expectedRevision:0,pages:12},2000)).rejects.toThrow('REVISION_CONFLICT');
 await expect(libraryMutate(h.db,{...actor,userId:'other'},'details',id,{expectedRevision:1,pages:12},2000)).rejects.toThrow('FORBIDDEN');
 await expect(libraryMutate(h.db,actor,'details',id,{expectedRevision:1,completedDate:'2023-02-29'},2000)).rejects.toThrow('INVALID_INPUT');
 const next=await libraryRead(h.db,actor,'overview',{}) as any;expect(next.stats.knownReadPages).toBe(200);expect(next.stats.byYear).toEqual([{year:2024,count:1,pages:200}]);
});
it('persists content separately, validates URLs, deduplicates receipts, and conflicts on concurrent edits',async()=>{
 const data={requestId:'add-article',kind:'article',title:'文章',sourceUrl:'https://example.com/article?q=1',status:'want'};
 const a=await libraryMutate(h.db,actor,'content.create','',data,3000) as any;
 expect(await libraryMutate(h.db,actor,'content.create','',data,3000)).toEqual(a);
 await expect(libraryMutate(h.db,actor,'content.create','',{...data,title:'不同'},3000)).rejects.toThrow('SEQ_CONFLICT');
 await expect(libraryMutate(h.db,actor,'content.create','',{...data,requestId:'invalid',sourceUrl:'javascript:alert(1)'},3000)).rejects.toThrow('INVALID_INPUT');
 const updated=await libraryMutate(h.db,actor,'content.update',a.id,{expectedRevision:1,status:'read'},4000) as any;expect(updated.status).toBe('read');
 await libraryMutate(h.db,actor,'content.delete',a.id,{expectedRevision:2},5000);
 expect((await libraryRead(h.db,actor,'content',{kind:'article'}) as any).total).toBe(0);
 expect(await h.db.prepare('SELECT COUNT(*) n FROM books').first('n')).toBe(0);
});
it('publishes only explicit fields, revokes and drops snapshots after source deletion',async()=>{
 const overview=await libraryRead(h.db,actor,'overview',{}) as any,id=overview.books[0].id;
 const config={entryIds:[id],contentIds:[],fields:['rating','status']};
 const preview=await libraryRead(h.db,actor,'publication.preview',config) as any;
 expect(preview.books[0].title).toBeTruthy();expect(JSON.stringify(preview)).not.toMatch(/sourceUrl|bookId|object_key|userId|session|status|completedDate/);
 const pub=await libraryMutate(h.db,actor,'publication.publish','',{...config,expectedRevision:0,confirmed:true},6000) as any;expect(pub.slug).toBeTruthy();
 await libraryMutate(h.db,actor,'publication.revoke','',{expectedRevision:pub.revision},7000);
 expect(await h.db.prepare('SELECT enabled FROM library_publications WHERE owner_id=?').bind(actor.userId).first('enabled')).toBe(0);
});
it('rolls back a library write losing an account reservation version race',async()=>{
 const {reserveChange}=await import('../../../src/server/cloudflare/auth/account-control');let release!:()=>void,reached!:()=>void;
 const gate=new Promise<void>(r=>release=r),captured=new Promise<void>(r=>reached=r);
 const db={prepare:h.db.prepare.bind(h.db),batch:async(statements:D1PreparedStatement[])=>{reached();await gate;return h.db.batch(statements);}} as D1Database;
 const pending=libraryMutate(db,actor,'content.create','',{requestId:'race-content',kind:'article',title:'late'},8000).then(()=>null,e=>e);
 await captured;await reserveChange(h.db,actor,8000);release();expect((await pending)?.message).toBe('VERSION_CONFLICT');
 expect(await h.db.prepare("SELECT COUNT(*) n FROM library_content_items WHERE title='late'").first('n')).toBe(0);
});
it('guards authenticated writes inside the transaction after session revocation',async()=>{
 await expect(libraryMutate(h.db,actor,'content.create','',{requestId:'revoked-content',kind:'article',title:'revoked'},9000,true)).rejects.toThrow();
 expect(await h.db.prepare("SELECT COUNT(*) n FROM library_content_items WHERE title='revoked'").first('n')).toBe(0);
});
it('deduplicates content by owner, kind, normalized URL and title even for another request ID',async()=>{
 const input={requestId:'duplicate-a',kind:'newsletter',title:'通讯',sourceUrl:'https://EXAMPLE.com/news?q=1'};
 const first=await libraryMutate(h.db,actor,'content.create','',input,10000) as any;
 const again=await libraryMutate(h.db,actor,'content.create','',{...input,requestId:'duplicate-b',sourceUrl:'https://example.com/news?q=1'},10001) as any;
 expect(again.id).toBe(first.id);
 const foreign=await libraryMutate(h.db,{...actor,userId:'other'},'content.create','',{...input,requestId:'duplicate-c'},10002) as any;expect(foreign.id).not.toBe(first.id);
});
it('preserves omitted details, clears explicit null and cleans publication on permanent source deletion',async()=>{
 const b=(await libraryRead(h.db,actor,'overview',{}) as any).books[0];
 const old=await libraryRead(h.db,actor,'details',{id:b.id}) as any;
 const patch=await libraryMutate(h.db,actor,'details',b.id,{expectedRevision:old.revision,pages:null},11000) as any;expect(patch.rating).toBe(5);expect(patch.pages).toBeNull();
 const selection={entryIds:[b.id],contentIds:[],fields:['rating'],confirmed:true};const existing=await libraryRead(h.db,actor,'publication',{}) as any;
 await libraryMutate(h.db,actor,'publication.publish','',{...selection,expectedRevision:existing?.revision||0},12000);
 await h.db.prepare('DELETE FROM shelf_entries WHERE id=?').bind(b.id).run();
 expect(await h.db.prepare('SELECT entry_id FROM library_entry_details WHERE entry_id=?').bind(b.id).first()).toBeNull();
 expect(await h.db.prepare('SELECT owner_id FROM library_publications WHERE owner_id=?').bind(actor.userId).first()).toBeNull();
});
it('saves imported book metadata and details in the same idempotent batch, preserving absent values',async()=>{
 // Clearing an existing category records an owner-scoped organizer lock.
 await h.db.prepare("INSERT OR IGNORE INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,0,0)").bind(actor.userId,'Library','library@example.com').run();
 const {normalizeCandidate}=await import('../../../src/lib/bookshelf/normalize');const candidate={...normalizeCandidate({title:'扩展导入书',author:'作者',externalId:'detail-import'},'file',0),libraryDetails:{rating:4,category:'文学',pages:320,completedDate:'2025-01-01',tags:['文学']}};
 const args={p_request_id:'details-import',p_rows:[{candidate,choice:{rowId:candidate.rowId,action:'new',targetId:null,status:'read'}}]};
 const result=await executeShelf(h.db,actor,{method:'import_shelf_batch',args},15000) as any,id=result.items[0].id;
 expect((await libraryRead(h.db,actor,'details',{id}) as any).pages).toBe(320);
 await executeShelf(h.db,actor,{method:'import_shelf_batch',args},15001);
 const updated={...candidate,libraryDetails:{pages:null}};
 await executeShelf(h.db,actor,{method:'import_shelf_batch',args:{p_request_id:'details-update',p_rows:[{candidate:updated,choice:{rowId:candidate.rowId,action:'update',targetId:id,status:'read'}}]}},15002);
 const details=await libraryRead(h.db,actor,'details',{id}) as any;expect(details.pages).toBeNull();expect(details.rating).toBe(4);expect(details.tags).toEqual(['文学']);
 expect(details.category).toBe('文学');
 const clear={...candidate,libraryDetails:{category:null}};
 await executeShelf(h.db,actor,{method:'import_shelf_batch',args:{p_request_id:'details-clear',p_rows:[{candidate:clear,choice:{rowId:candidate.rowId,action:'update',targetId:id,status:'read'}}]}},15003);
 expect(await libraryRead(h.db,actor,'details',{id})).toMatchObject({category:null,rating:4,tags:['文学']});
 const invalid={...candidate,externalId:'invalid-details-import',libraryDetails:{completedDate:'2023-02-29'}};
 await expect(executeShelf(h.db,actor,{method:'import_shelf_batch',args:{p_request_id:'details-invalid',p_rows:[{candidate:invalid,choice:{rowId:invalid.rowId,action:'new',targetId:null,status:'want'}}]}},15003)).rejects.toThrow('INVALID_INPUT');
 expect(await h.db.prepare("SELECT COUNT(*) n FROM shelf_sources WHERE external_id='invalid-details-import'").first('n')).toBe(0);
});
