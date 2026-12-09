import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {readdirSync,readFileSync} from 'node:fs';
import {DatabaseHarness,PUBLIC_ROOM,CLIENT_A} from './db-harness';
const h=new DatabaseHarness();
beforeAll(async()=>{await h.start();for(const f of readdirSync('legacy/supabase/migrations').sort().slice(1))await h.db.exec(readFileSync(`legacy/supabase/migrations/${f}`,'utf8'));});
beforeEach(async()=>{await h.db.exec('truncate public.books cascade');await h.reset();});
afterAll(()=>h.db.close());
async function user(n=1,anonymous=true){const u=await h.user(n,anonymous);await h.rpc(u,'bootstrap_profile');return u;}
const metadata=(title='私人书',author='作者')=>({title,author,isbn:null,coverUrl:null,intro:null,sourceUrl:null});
const row=(id:string,title='导入书',action='new',targetId:string|null=null)=>({candidate:{...metadata(title),rowId:id,provider:'file',externalId:id,status:'want',externalReadAt:null,externalProgress:50,sourcePrivate:false},choice:{rowId:id,action,status:'want',targetId}});
it('distributed preview limit only accepts formal accounts, readiness does not consume it',async()=>{
 const u=await user(1,false),g=await user(2,true);await expect(h.rpc(g,'claim_weread_preview')).rejects.toThrow('FORMAL_ACCOUNT_REQUIRED');
 for(let i=0;i<8;i++)expect(await h.rpc(null,'bookshelf_service_ready')).toBe(true);
 for(let i=0;i<3;i++)await h.rpc(u,'claim_weread_preview');await expect(h.rpc(u,'claim_weread_preview')).rejects.toThrow('RATE_LIMITED');
});
it('batches are atomic, receipts immutable, source repeats skip and metadata updates preserve status',async()=>{
 const u=await user(),v=await user(2),request='30000000-0000-4000-8000-000000000001',rows=[row('a')];
 const ack=await h.rpc(u,'import_shelf_batch',[request,rows]);expect(ack.added).toBe(1);const entry=ack.items[0];
 await h.rpc(u,'update_shelf_entry',[entry.id,metadata('导入书'),'read']);await h.rpc(u,'hide_shelf_entry',[entry.id]);
 expect(await h.rpc(u,'import_shelf_batch',[request,rows])).toEqual(ack);expect((await h.rpc(u,'my_personal_shelf')).total).toBe(0);
 await expect(h.rpc(u,'import_shelf_batch',[request,[row('b')]])).rejects.toThrow('SEQ_CONFLICT');
 await h.rpc(u,'restore_shelf_entry',[entry.id]);
 const update=row('c','新资料','update',entry.id);expect((await h.rpc(u,'import_shelf_batch',[crypto.randomUUID(),[update]])).updated).toBe(1);
 expect((await h.rpc(u,'my_personal_shelf')).items[0].status).toBe('read');
 expect((await h.rpc(u,'import_shelf_batch',[crypto.randomUUID(),rows])).skipped).toBe(1);
 await expect(h.rpc(v,'import_shelf_batch',[crypto.randomUUID(),[row('d','非法','link',entry.id)]])).rejects.toThrow('FORBIDDEN');
 await expect(h.rpc(u,'import_shelf_batch',[crypto.randomUUID(),[row('e'),{...row('f'),candidate:{...row('f').candidate,author:''}}]])).rejects.toThrow('INVALID_INPUT');
 expect((await h.rpc(u,'my_personal_shelf')).total).toBe(1);
 await expect(h.rpc(u,'import_shelf_batch',[crypto.randomUUID(),Array.from({length:51},(_,i)=>row(String(i)))])).rejects.toThrow('TOO_MANY_ITEMS');
 expect(await h.rpc(u,'catalog_books')).toEqual([]);
});
it('matches source identity and proposes multiple editions without auto-merging',async()=>{
 const u=await user();for(const isbn of ['9780141187761','9780140449136'])await h.rpc(u,'add_shelf_entry',[{...metadata(),isbn},'want']);
 const matches=await h.rpc(u,'preview_shelf_import',[ [{...row('a').candidate,...metadata()}] ]);
 expect(matches[0].duplicateId).toBeNull();expect(matches[0].candidates).toHaveLength(2);
});
it('explicit source update refreshes progress/date without changing status and old receipt does not regress it',async()=>{
 const u=await user(),initial=row('wx1');initial.candidate.provider='weread';initial.candidate.externalProgress=10;initial.candidate.externalReadAt='2020-01-01T00:00:00Z' as any;
 const request=crypto.randomUUID(),ack=await h.rpc(u,'import_shelf_batch',[request,[initial]]),id=ack.items[0].id;
 await h.rpc(u,'update_shelf_entry',[id,metadata('导入书'),'read']);await h.rpc(u,'hide_shelf_entry',[id]);
 const next=row('wx1','导入书','update',id);next.candidate.provider='weread';next.candidate.externalProgress=99;next.candidate.externalReadAt='2026-10-11T00:00:00Z' as any;
 await h.rpc(u,'import_shelf_batch',[crypto.randomUUID(),[next]]);
 expect((await h.rpc(u,'my_removed_shelf')).items[0]).toMatchObject({externalProgress:99,status:'read',hidden:true});
 await h.rpc(u,'import_shelf_batch',[request,[initial]]);const item=(await h.rpc(u,'my_removed_shelf')).items[0];expect(item.externalProgress).toBe(99);expect(new Date(item.lastReadAt).toISOString()).toBe('2026-10-11T00:00:00.000Z');
});
it('keeps unregistered metadata private, denies other owners, hides/restores without changing ID',async()=>{
 const u=await user(),v=await user(2),s=await h.rpc(u,'add_shelf_entry',[metadata(),'want']);
 expect((await h.rpc(u,'my_personal_shelf')).items[0].id).toBe(s.id);
 expect((await h.rpc(v,'my_personal_shelf')).items).toEqual([]);
 expect(await h.rpc(u,'catalog_books')).toEqual([]);
 await expect(h.rpc(v,'update_shelf_entry',[s.id,metadata(),'read'])).rejects.toThrow('FORBIDDEN');
 await expect(h.as(u,'select * from reading_private.shelf_entries')).rejects.toThrow();
 await h.rpc(u,'hide_shelf_entry',[s.id]);expect((await h.rpc(u,'my_personal_shelf')).total).toBe(0);
 expect((await h.rpc(u,'my_removed_shelf')).items[0]).toMatchObject({id:s.id,hidden:true});expect((await h.rpc(v,'my_removed_shelf')).items).toEqual([]);
 expect((await h.rpc(u,'restore_shelf_entry',[s.id])).id).toBe(s.id);
 const b=await h.rpc(u,'register_shelf_book',[s.id]);expect((await h.rpc(u,'catalog_books'))[0]).toEqual(b);
 expect((await h.rpc(u,'my_personal_shelf')).items[0].bookId).toBe(b.id);
});
it('paginates 24+1 with stable sorting and independent state counts',async()=>{
 const u=await user();for(let i=0;i<25;i++)await h.rpc(u,'add_shelf_entry',[metadata(`书 ${i}`),i===0?'read':'want']);
 const a=await h.rpc(u,'my_personal_shelf',['','all','title',1]),b=await h.rpc(u,'my_personal_shelf',['','all','title',2]);
 expect(a.items).toHaveLength(24);expect(b.items).toHaveLength(1);expect(a.counts).toEqual({all:25,want:24,reading:0,read:1});
 expect(await h.rpc(u,'my_personal_shelf',['','all','title',1])).toEqual(a);
 expect((await h.rpc(u,'my_personal_shelf',['','all','title',999])).page).toBe(2);
 expect((await h.rpc(u,'my_personal_shelf',['书 0','all','added',1])).counts.all).toBe(25);
});
it('old clients join creates a linked entry once and never resets status or hidden state',async()=>{
 const u=await user(),b=await h.rpc(u,'add_book',['旧书','旧作者']);
 const s=await h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,b.id]);
 const entry=(await h.rpc(u,'my_personal_shelf')).items[0];expect(entry.bookId).toBe(b.id);
 await h.rpc(u,'update_shelf_entry',[entry.id,metadata('旧书','旧作者'),'read']);await h.rpc(u,'hide_shelf_entry',[entry.id]);
 await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,'']);
 await h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,b.id]);expect((await h.rpc(u,'my_personal_shelf')).total).toBe(0);
 expect((await h.rpc(u,'restore_shelf_entry',[entry.id])).status).toBe('read');
});
it('migration replay backfills legacy books once and preserves actual ledger, amber and edition links',async()=>{
 const u=await user(),b=await h.rpc(u,'add_book',['旧版','作者']),s=await h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,b.id]);
 await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,'记录仍在']);
 await h.db.query(`insert into public.reading_segments(visit_id,user_id,epoch,seq,part,started_at,ended_at,reading_day,seconds) select $1,$2,$3,n,0,clock_timestamp()-interval '20 seconds',clock_timestamp(),current_date,20 from generate_series(1000,1899) n`,[s.visit.id,u,s.visit.epoch]);
 const previous=await h.rpc(u,'my_book_shelf');await h.db.query('delete from reading_private.shelf_entries where user_id=$1',[u]);
 const sql=readFileSync('legacy/supabase/migrations/202610110008_personal_bookshelf.sql','utf8');await h.db.exec(sql);const entry=(await h.rpc(u,'my_personal_shelf')).items[0];expect(entry).toMatchObject({bookId:b.id,seconds:previous[0].seconds,amberCreatedAt:previous[0].amberCreatedAt});await h.rpc(u,'hide_shelf_entry',[entry.id]);await h.db.exec(sql);expect((await h.rpc(u,'my_personal_shelf')).total).toBe(0);expect(await h.rpc(u,'my_book_shelf')).toEqual(previous);
 const edition=await h.rpc(u,'add_shelf_entry',[{...metadata('旧版'),isbn:'9780141187761'},'read']);expect((await h.rpc(u,'register_shelf_book',[edition.id])).id).toBe(b.id);expect((await h.rpc(u,'restore_shelf_entry',[entry.id])).id).toBe(entry.id);
 expect((await h.rpc(u,'my_personal_shelf')).items).toHaveLength(2);expect((await h.rpc(u,'my_reading_history'))[0].note).toBe('记录仍在');
});
