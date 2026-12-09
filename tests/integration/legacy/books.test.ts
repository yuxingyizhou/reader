import {beforeAll,beforeEach,afterAll,describe,it,expect} from 'vitest';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {DatabaseHarness,CLIENT_A,CLIENT_B,PUBLIC_ROOM} from './db-harness';
const migration='legacy/supabase/migrations/202609290002_books_notes.sql';
const optionalNotesMigration='legacy/supabase/migrations/202609290003_optional_reading_notes.sql';
const anonymousMigration='legacy/supabase/migrations/202609290004_unique_anonymous_identities.sql';
const writingMigration='legacy/supabase/migrations/202609290005_one_lines_and_discussion_excerpts.sql';
const reusableQuotaMigration='legacy/supabase/migrations/202609290006_reusable_discussion_quota.sql';
const paginationMigration='legacy/supabase/migrations/202609290007_five_record_pages.sql';
describe('real books, private journals, amber and anonymous discussion',()=>{
 const h=new DatabaseHarness();
 beforeAll(async()=>{await h.start();if(existsSync(migration))await h.db.exec(readFileSync(migration,'utf8'));await h.db.exec(readFileSync(optionalNotesMigration,'utf8'));await h.db.exec(readFileSync(anonymousMigration,'utf8'));if(existsSync(writingMigration))await h.db.exec(readFileSync(writingMigration,'utf8'));if(existsSync(reusableQuotaMigration))await h.db.exec(readFileSync(reusableQuotaMigration,'utf8'));if(existsSync(paginationMigration))await h.db.exec(readFileSync(paginationMigration,'utf8'));});
 beforeAll(async()=>{for(const f of readdirSync('legacy/supabase/migrations').sort().filter(f=>f.startsWith('20261011')))await h.db.exec(readFileSync(`legacy/supabase/migrations/${f}`,'utf8'));});
 beforeEach(async()=>{if(existsSync(migration))await h.db.exec('truncate public.books cascade');await h.reset();if(existsSync(writingMigration))await h.db.exec(readFileSync(writingMigration,'utf8'));if(existsSync(reusableQuotaMigration))await h.db.exec(readFileSync(reusableQuotaMigration,'utf8'));if(existsSync(paginationMigration))await h.db.exec(readFileSync(paginationMigration,'utf8'));});
 afterAll(()=>h.db.close());
 async function reader(n=1){const u=await h.user(n);await h.rpc(u,'bootstrap_profile');return u;}
 async function book(u:string,title='活着',author='余华'){return h.rpc(u,'add_book',[title,author]);}
 async function seat(u:string,b:any){return h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,b.id]);}
 async function credit(u:string,v:any,seconds:number){await h.db.query(`insert into public.reading_segments(visit_id,user_id,epoch,seq,part,started_at,ended_at,reading_day,seconds) select $1,$2,$3,n,0,clock_timestamp()-interval '20 seconds',clock_timestamp(),current_date,least(20,$4-(n-1)*20) from generate_series(1,ceil($4/20.0)::integer) n`,[v.id,u,v.epoch,seconds]);}
 it('normalizes book identity, validates input and uses a bounded catalog',async()=>{const u=await reader();const b=await book(u,' 活着 ','余华');expect(await book(u)).toEqual(b);expect((await h.rpc(u,'catalog_books',['活']))[0]).toEqual(b);await expect(book(u,'','作者')).rejects.toThrow('INVALID_BOOK');await expect(book(u,'书','')).rejects.toThrow('INVALID_BOOK');});
 it('requires a real book and keeps its identity on resume and takeover',async()=>{const u=await reader(),b=await book(u),c=await book(u,'许三观卖血记');await expect(h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,null])).rejects.toThrow('BOOK_REQUIRED');const s=await seat(u,b);expect(s.book).toEqual(b);expect((await h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,null])).book).toEqual(b);await expect(seat(u,c)).rejects.toThrow('BOOK_MISMATCH');expect((await h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_B,b.id,null,true])).book).toEqual(b);});
 it('requires a book after expiry and assigns it to replacement and switched visits',async()=>{const u=await reader(),b=await book(u),c=await book(u,'另一部书');let s=await seat(u,b);await h.db.query(`update public.reading_visits set lease_until=clock_timestamp()-interval '1 second' where id=$1`,[s.visit.id]);await expect(h.rpc(u,'join_book_session',[PUBLIC_ROOM,CLIENT_A,null])).rejects.toThrow('BOOK_REQUIRED');const replacement=await seat(u,c);expect(replacement.visit.id).not.toBe(s.visit.id);expect(replacement.book).toEqual(c);const room=await h.rpc(u,'create_room',['新书房','public']);s=await h.rpc(u,'join_book_session',[room.id,CLIENT_B,null,null,true]);expect(s.visit.id).not.toBe(replacement.visit.id);expect(s.book).toEqual(c);});
 it('finishes with one private note, handles retry and rejects another reader',async()=>{const u=await reader(),other=await reader(2),b=await book(u),s=await seat(u,b);await h.age(s.visit.id,10);const args=[s.visit.id,s.visit.epoch,1,'这次注意到了人物的坚持。'];const result=await h.rpc(u,'finish_book_session',args);expect(result.visit).toBeNull();expect(await h.rpc(u,'finish_book_session',args)).toEqual(result);expect((await h.rpc(u,'my_reading_history'))[0].note).toBe(args[3]);expect(await h.rpc(other,'my_reading_history')).toEqual([]);await expect(h.rpc(other,'save_reading_note',[s.visit.id,'不是我的记录'])).rejects.toThrow('FORBIDDEN');await expect(h.rpc(u,'finish_book_session',[...args.slice(0,3),'改写的重试'])).rejects.toThrow('SEQ_CONFLICT');});
 it.each(['', '  ', '\n\t ', null])('ends without a note (%s), retains time and releases the seat',async body=>{
  const u=await reader(),other=await reader(2),b=await book(u),s=await seat(u,b);await h.age(s.visit.id,10);
  const args=[s.visit.id,s.visit.epoch,1,body],result=await h.rpc(u,'finish_book_session',args);
  expect(result.visit).toBeNull();expect(result.visitSeconds).toBeGreaterThanOrEqual(10);
  expect(await h.rpc(u,'finish_book_session',args)).toEqual(result);
  const history=await h.rpc(u,'my_reading_history');expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({id:s.visit.id,book:b,note:null,seconds:result.visitSeconds});
  expect((await h.rpc(u,'room_snapshot',[PUBLIC_ROOM])).seats).toHaveLength(0);
  expect((await h.db.query<{count:number}>('select count(*)::int as count from public.reading_notes')).rows[0].count).toBe(0);
  expect(await h.rpc(other,'my_reading_history')).toEqual([]);
 });
 it('rejects an oversized optional note without ending, then allows a blank finish',async()=>{
  const u=await reader(),s=await seat(u,await book(u));
  await expect(h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,'字'.repeat(51)])).rejects.toThrow('NOTE_TOO_LONG');
  expect((await h.rpc(u,'room_snapshot',[PUBLIC_ROOM])).visit.id).toBe(s.visit.id);
  expect((await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,''])).visit).toBeNull();
 });
 it('allows a later private note and does not erase it when replaying a blank finish',async()=>{
  const u=await reader(),other=await reader(2),s=await seat(u,await book(u)),args=[s.visit.id,s.visit.epoch,1,''];
  const result=await h.rpc(u,'finish_book_session',args);
  await h.rpc(u,'save_reading_note',[s.visit.id,'后来想到的感受']);
  await expect(h.rpc(other,'save_reading_note',[s.visit.id,'别人的内容'])).rejects.toThrow('FORBIDDEN');
  expect(await h.rpc(u,'finish_book_session',args)).toEqual(result);
  await expect(h.rpc(u,'finish_book_session',[...args.slice(0,3),'改变结束重试'])).rejects.toThrow('SEQ_CONFLICT');
  const history=await h.rpc(u,'my_reading_history');expect(history).toHaveLength(1);expect(history[0].note).toBe('后来想到的感受');
 });
 it('filters a finished private room receipt after invite revocation',async()=>{const owner=await reader(),guest=await reader(2),b=await book(guest);const room=await h.rpc(owner,'create_room',['晚读','invite']),invite=await h.rpc(owner,'rotate_invite',[room.id]);const joined=await h.rpc(guest,'join_book_session',[room.id,CLIENT_A,b.id,invite]);const args=[joined.visit.id,joined.visit.epoch,1,'私人笔记'];await h.rpc(guest,'finish_book_session',args);await h.rpc(owner,'revoke_invite',[room.id]);const retry=await h.rpc(guest,'finish_book_session',args);expect(retry.room.name).toBe('');expect(retry.seats).toEqual([]);expect((await h.rpc(guest,'my_reading_history'))[0].note).toBe('私人笔记');});
 it('paginates private reading records in five-item pages with book filtering and stable ties',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u),c=await book(u,'第二本书');
  for(let i=0;i<11;i++){const s=await seat(u,i<7?b:c);await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,'第'+i+'句话']);}
  // Equal timestamps still use ID as a deterministic ordering tie breaker.
  await h.db.query("update public.reading_visits set started_at='2026-09-29T00:00:00Z' where user_id=$1",[u]);
  const pages=[];for(let page=1;page<=3;page++)pages.push(await h.rpc(u,'my_reading_history_page',[null,page]));
  expect(pages.map(p=>p.items.length)).toEqual([5,5,1]);expect(pages[0]).toMatchObject({total:11,page:1,pages:3,pageSize:5});
  expect(new Set(pages.flatMap(p=>p.items.map((e:any)=>e.id))).size).toBe(11);
  expect(await h.rpc(u,'my_reading_history_page',[null,1])).toEqual(pages[0]);
  const filtered=await h.rpc(u,'my_reading_history_page',[b.id,2]);expect(filtered).toMatchObject({total:7,page:2,pages:2});expect(filtered.items).toHaveLength(2);expect(filtered.items.every((e:any)=>e.book.id===b.id)).toBe(true);
  expect((await h.rpc(u,'my_reading_history_page',[null,999])).page).toBe(3);
  expect(await h.rpc(other,'my_reading_history_page',[b.id,1])).toMatchObject({items:[],total:0,page:1,pages:1});
  await expect(h.rpc(u,'my_reading_history_page',[null,0])).rejects.toThrow('INVALID_INPUT');
  await expect(h.rpc(u,'my_reading_history_page',[null,null])).rejects.toThrow('INVALID_INPUT');
 });
 it('shows five private one-lines per page and clamps a deleted last page without deleting history',async()=>{
  const u=await reader(),b=await book(u);for(let i=0;i<6;i++){const s=await seat(u,b);await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,'第'+i+'句话']);}
  const first=await h.rpc(u,'my_reading_one_lines_page',[1]),last=await h.rpc(u,'my_reading_one_lines_page',[2]);expect(first.items).toHaveLength(5);expect(last.items).toHaveLength(1);expect(last.pages).toBe(2);
  await h.rpc(u,'delete_reading_note',[last.items[0].id]);const updated=await h.rpc(u,'my_reading_one_lines_page',[2]);expect(updated).toMatchObject({page:1,pages:1,total:5});expect(updated.items).toHaveLength(5);
  expect((await h.rpc(u,'my_reading_history_page',[null,2])).items).toHaveLength(1);
  await expect(h.rpc(u,'my_reading_one_lines_page',[0])).rejects.toThrow('INVALID_INPUT');
  await h.db.exec(readFileSync(paginationMigration,'utf8'));expect(await h.rpc(u,'my_reading_one_lines_page',[1])).toEqual(updated);
 });
 it('limits new private one-lines to 50 Unicode characters and lists them only to their owner',async()=>{
  const u=await reader(),other=await reader(2),s=await seat(u,await book(u)),body='🌿'.repeat(50);
  await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,body]);
  expect((await h.rpc(u,'my_reading_one_lines'))[0]).toMatchObject({id:s.visit.id,note:body});
  expect(await h.rpc(other,'my_reading_one_lines')).toEqual([]);
  await expect(h.rpc(u,'save_reading_note',[s.visit.id,'🌿'.repeat(51)])).rejects.toThrow('NOTE_TOO_LONG');
  await expect(h.rpc(u,'save_reading_note',[s.visit.id,' \n\t '])).rejects.toThrow('NOTE_REQUIRED');
  await expect(h.rpc(u,'my_reading_one_lines',[-1])).rejects.toThrow('INVALID_INPUT');
 });
 it('deletes only the owner note, retains time and amber, and cannot resurrect it by finish retry',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u),s=await seat(u,b);await credit(u,s.visit,18000);
  const args=[s.visit.id,s.visit.epoch,1,'可以删除的一句话'];const ended=await h.rpc(u,'finish_book_session',args);
  await expect(h.rpc(other,'delete_reading_note',[s.visit.id])).rejects.toThrow('FORBIDDEN');
  const before=(await h.rpc(u,'my_reading_history'))[0],amber=(await h.rpc(u,'my_book_shelf'))[0].amberCreatedAt;
  await h.rpc(u,'delete_reading_note',[s.visit.id]);await h.rpc(u,'delete_reading_note',[s.visit.id]);
  expect(await h.rpc(u,'finish_book_session',args)).toEqual(ended);
  expect((await h.rpc(u,'my_reading_history'))[0]).toEqual({...before,note:null});
  expect(await h.rpc(u,'my_reading_one_lines')).toEqual([]);
  expect((await h.rpc(u,'my_book_shelf'))[0].amberCreatedAt).toBe(amber);
  await h.rpc(u,'save_reading_note',[s.visit.id,'删除后重新写']);expect((await h.rpc(u,'my_reading_one_lines'))[0].note).toBe('删除后重新写');
 });
 it('uses an authored excerpt independently of the 6000 character discussion and validates exact retries',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u),request='30000000-0000-4000-8000-000000000003';
  const args=[b.id,'字'.repeat(6000),'summary',request,'这是作者写的简介'];
  const post=await h.rpc(u,'publish_summary',args);expect(post).toMatchObject({excerpt:args[4],body:args[1]});
  expect(await h.rpc(u,'publish_summary',args)).toEqual(post);
  await expect(h.rpc(u,'publish_summary',[...args.slice(0,4),'不同简介'])).rejects.toThrow('SEQ_CONFLICT');
  await expect(h.rpc(u,'publish_summary',[b.id,'字'.repeat(6001),'summary',null,'简介'])).rejects.toThrow('INVALID_INPUT');
  await expect(h.rpc(u,'publish_summary',[b.id,'正文','summary',null,'字'.repeat(201)])).rejects.toThrow('INVALID_EXCERPT');
  await expect(h.rpc(u,'publish_summary',[b.id,'正文','summary',null,' \n\t '])).rejects.toThrow('INVALID_EXCERPT');
  await expect(h.rpc(other,'edit_summary',[post.id,'越权',false,'越权简介'])).rejects.toThrow('FORBIDDEN');
  const updated=await h.rpc(u,'edit_summary',[post.id,'修改后的正文',false,'修改后的简介']);expect(updated).toMatchObject({excerpt:'修改后的简介',body:'修改后的正文'});
  expect((await h.rpc(other,'discussion_list',[b.id])).posts[0].excerpt).toBe('修改后的简介');
  expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(1);
  await h.rpc(u,'edit_summary',[post.id,'修改后的正文',true,'修改后的简介']);expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(0);
 });
 it('preserves legacy long private notes and backfills discussion excerpts on migration replay',async()=>{
  const u=await reader(),b=await book(u),s=await seat(u,b);
  // Simulate existing data written before the fifty-character rule.
  await h.db.exec('drop function public.publish_summary(uuid,text,text,uuid,text);drop function public.edit_summary(uuid,text,boolean,text);');
  await h.db.exec(readFileSync(optionalNotesMigration,'utf8'));
  await h.db.exec(readFileSync(migration,'utf8'));await h.db.exec(readFileSync(optionalNotesMigration,'utf8'));await h.db.exec(readFileSync(anonymousMigration,'utf8'));
  const args=[s.visit.id,s.visit.epoch,1,'旧'.repeat(100)],ended=await h.rpc(u,'finish_book_session',args);
  const post=await h.rpc(u,'publish_summary',[b.id,'原始旧正文','summary']);
  await h.db.exec(readFileSync(writingMigration,'utf8'));await h.db.exec(readFileSync(writingMigration,'utf8'));
  expect((await h.rpc(u,'my_reading_one_lines'))[0].note).toBe(args[3]);
  expect(await h.rpc(u,'finish_book_session',args)).toEqual(ended);
  expect((await h.rpc(u,'discussion_list',[b.id])).posts[0]).toMatchObject({id:post.id,excerpt:'原始旧正文'});
  await h.rpc(u,'delete_reading_note',[s.visit.id]);expect((await h.rpc(u,'my_reading_history'))[0].note).toBeNull();
 });
 it('deduplicates a discussion publish retry without consuming another slot',async()=>{const u=await reader(),b=await book(u),request='30000000-0000-4000-8000-000000000001';const args=[b.id,'第一次理解','summary',request];const post=await h.rpc(u,'publish_summary',args);expect(await h.rpc(u,'publish_summary',args)).toEqual(post);expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(1);await expect(h.rpc(u,'publish_summary',[b.id,'不同的正文','summary',request])).rejects.toThrow('SEQ_CONFLICT');});
 it('keeps abnormal ended visits as pending notes that can be filled and edited',async()=>{const u=await reader(),s=await seat(u,await book(u));await h.db.query(`update public.reading_visits set lease_until=clock_timestamp()-interval '1 second' where id=$1`,[s.visit.id]);await h.rpc(u,'list_open_rooms');const history=await h.rpc(u,'my_reading_history');expect(history[0].note).toBeNull();await h.rpc(u,'save_reading_note',[s.visit.id,'断开后补写']);await h.rpc(u,'save_reading_note',[s.visit.id,'修改后的体会']);expect(await h.rpc(u,'my_reading_history')).toHaveLength(1);expect((await h.rpc(u,'my_reading_history'))[0].note).toBe('修改后的体会');});
 it('unlocks one amber at exactly five hours per book, excluding other books',async()=>{const u=await reader(),b=await book(u),c=await book(u,'另一部作品');const s=await seat(u,b);await credit(u,s.visit,17999);let shelf=await h.rpc(u,'my_book_shelf');expect(shelf[0].amberCreatedAt).toBeNull();await h.db.query(`insert into public.reading_segments values ($1,$2,$3,1000,0,clock_timestamp()-interval '1 second',clock_timestamp(),current_date,1)`,[s.visit.id,u,s.visit.epoch]);shelf=await h.rpc(u,'my_book_shelf');expect(shelf[0].seconds).toBe(18000);expect(shelf[0].amberCreatedAt).toBeTruthy();expect((await h.rpc(u,'my_book_shelf'))[0].amberCreatedAt).toBe(shelf[0].amberCreatedAt);await h.rpc(u,'finish_book_session',[s.visit.id,s.visit.epoch,1,'满五小时的感受']);const next=await seat(u,c);await credit(u,next.visit,20);const other=(await h.rpc(u,'my_book_shelf')).find((x:any)=>x.book.id===c.id);expect(other.amberCreatedAt).toBeNull();});
 it('allocates three summaries and only one later reflection with private anonymous output',async()=>{const u=await reader(),b=await book(u),other=await reader(2);await expect(h.rpc(u,'publish_summary',[b.id,'后来的想法','reflection'])).rejects.toThrow('REFLECTION_NOT_READY');for(let i=0;i<3;i++)await h.rpc(u,'publish_summary',[b.id,'总结'+i,'summary']);await expect(h.rpc(u,'publish_summary',[b.id,'第四篇','summary'])).rejects.toThrow('SUMMARY_LIMIT');await h.rpc(u,'publish_summary',[b.id,'后来又想到了一点','reflection']);await expect(h.rpc(u,'publish_summary',[b.id,'第五篇','reflection'])).rejects.toThrow('SUMMARY_LIMIT');const list=await h.rpc(other,'discussion_list',[b.id]);expect(list.posts).toHaveLength(4);expect(list.usage).toEqual({summaries:0,reflection:false});expect(list.posts.every((p:any)=>!p.mine&&p.alias.startsWith('匿名读者'))).toBe(true);expect(JSON.stringify(list)).not.toContain(u);expect(list.posts[0].userId).toBeUndefined();});
 it('releases withdrawn quota while isolating its private draft and other books/users',async()=>{const u=await reader(),other=await reader(2),b=await book(u),c=await book(u,'第二本书');const p=await h.rpc(u,'publish_summary',[b.id,'第一篇','summary']);await expect(h.rpc(other,'edit_summary',[p.id,'越权',false])).rejects.toThrow('FORBIDDEN');await h.rpc(u,'edit_summary',[p.id,'编辑',false]);await h.rpc(u,'edit_summary',[p.id,'编辑',true]);expect((await h.rpc(other,'discussion_list',[b.id])).posts).toEqual([]);expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(0);expect((await h.rpc(u,'discussion_list',[b.id])).posts[0].withdrawn).toBe(true);await h.rpc(u,'publish_summary',[c.id,'别的书','summary']);await h.rpc(other,'publish_summary',[b.id,'别的读者','summary']);});
 it('reuses a middle withdrawn summary slot and never republishes it by request retry',async()=>{
  const u=await reader(),b=await book(u),posts=[];for(let i=0;i<3;i++)posts.push(await h.rpc(u,'publish_summary',[b.id,'总结'+i,'summary',`30000000-0000-4000-8000-00000000000${i+1}`]));
  await h.rpc(u,'edit_summary',[posts[1].id,'总结1',true]);expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(2);
  const replacement=await h.rpc(u,'publish_summary',[b.id,'替换中间名额','summary']);expect(replacement.id).not.toBe(posts[1].id);
  const retry=await h.rpc(u,'publish_summary',[b.id,'总结1','summary','30000000-0000-4000-8000-000000000002']);expect(retry.withdrawn).toBe(true);
  expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(3);
  await expect(h.rpc(u,'edit_summary',[posts[1].id,'总结1',false])).rejects.toThrow('SUMMARY_LIMIT');
  await h.rpc(u,'edit_summary',[posts[1].id,'撤下后修改',true]);expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(3);
 });
 it('deletes owned public or already withdrawn posts and retains request tombstones without text',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u),request='30000000-0000-4000-8000-000000000009';
  const post=await h.rpc(u,'publish_summary',[b.id,'删除的原正文','summary',request,'删除的原简介']);
  await expect(h.rpc(other,'delete_summary',[post.id])).rejects.toThrow('FORBIDDEN');
  await h.rpc(u,'delete_summary',[post.id]);await h.rpc(u,'delete_summary',[post.id]);
  expect((await h.rpc(u,'discussion_list',[b.id])).posts).toEqual([]);expect((await h.rpc(other,'discussion_list',[b.id])).posts).toEqual([]);
  expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(0);
  await expect(h.rpc(u,'publish_summary',[b.id,'删除的原正文','summary',request,'删除的原简介'])).rejects.toThrow('POST_DELETED');
  await expect(h.rpc(u,'edit_summary',[post.id,'尝试恢复',false])).rejects.toThrow('POST_DELETED');
  const row=(await h.db.query<{body:string;excerpt:string;deleted:boolean}>('select body,excerpt,deleted from reading_private.discussion_posts where id=$1',[post.id])).rows[0];expect(row.deleted).toBe(true);expect(row.body).not.toContain('原正文');expect(row.excerpt).not.toContain('原简介');
  const next=await h.rpc(u,'publish_summary',[b.id,'新总结','summary']);await h.rpc(u,'edit_summary',[next.id,'新总结',true]);await h.rpc(u,'delete_summary',[next.id]);expect((await h.rpc(u,'discussion_list',[b.id])).posts).toEqual([]);
 });
 it('releases reflection quota on withdrawal or deletion and checks restoration against active capacity',async()=>{
  const u=await reader(),b=await book(u),summaries=[];for(let i=0;i<3;i++)summaries.push(await h.rpc(u,'publish_summary',[b.id,'总结'+i,'summary']));
  const reflection=await h.rpc(u,'publish_summary',[b.id,'第一次后续','reflection']);await h.rpc(u,'edit_summary',[reflection.id,'第一次后续',true]);expect((await h.rpc(u,'discussion_list',[b.id])).usage.reflection).toBe(false);
  const next=await h.rpc(u,'publish_summary',[b.id,'重新写后续','reflection']);await expect(h.rpc(u,'edit_summary',[reflection.id,'第一次后续',false])).rejects.toThrow('SUMMARY_LIMIT');
  await h.rpc(u,'delete_summary',[next.id]);expect((await h.rpc(u,'discussion_list',[b.id])).usage.reflection).toBe(false);
  await h.rpc(u,'edit_summary',[summaries[0].id,'总结0',true]);await expect(h.rpc(u,'edit_summary',[reflection.id,'第一次后续',false])).rejects.toThrow('REFLECTION_NOT_READY');
  await h.rpc(u,'edit_summary',[summaries[0].id,'总结0',false]);await h.rpc(u,'edit_summary',[reflection.id,'第一次后续',false]);expect((await h.rpc(u,'discussion_list',[b.id])).usage.reflection).toBe(true);
 });
 it('applies reusable quota to legacy withdrawn posts and safely replays after slot reuse',async()=>{
  const u=await reader(),b=await book(u),post=await h.rpc(u,'publish_summary',[b.id,'旧撤下正文','summary']);await h.rpc(u,'edit_summary',[post.id,'旧撤下正文',true]);
  await h.db.exec(readFileSync(reusableQuotaMigration,'utf8'));expect((await h.rpc(u,'discussion_list',[b.id])).usage.summaries).toBe(0);
  await h.rpc(u,'publish_summary',[b.id,'复用旧名额','summary']);await h.db.exec(readFileSync(reusableQuotaMigration,'utf8'));
  const list=await h.rpc(u,'discussion_list',[b.id]);expect(list.posts).toHaveLength(2);expect(list.usage.summaries).toBe(1);
 });
 it('assigns a stable random anonymous identity for each user and book, independently of username',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u),c=await book(u,'第二本书');
  const first=(await h.rpc(u,'discussion_list',[b.id])).identity;
  expect(first).toBeDefined();expect(first.id).toMatch(/^[0-9a-f-]{36}$/);expect(first.id).not.toBe(u);
  expect(first.alias).toMatch(/^匿名读者 .+·[0-9a-f]{8}$/);
  expect((await h.rpc(u,'discussion_list',[b.id])).identity).toEqual(first);
  const another=(await h.rpc(other,'discussion_list',[b.id])).identity,different=(await h.rpc(u,'discussion_list',[c.id])).identity;
  expect(new Set([first.id,another.id,different.id]).size).toBe(3);expect(new Set([first.alias,another.alias,different.alias]).size).toBe(3);
  const profile=await h.rpc(u,'update_profile',[' 自定义用户名 ','bear']);expect(profile.nickname).toBe('自定义用户名');
  const post=await h.rpc(u,'publish_summary',[b.id,'我的体会','summary']);expect(post).toMatchObject({anonymousId:first.id,alias:first.alias});
  expect(await h.rpc(u,'edit_summary',[post.id,'修改体会',false])).toMatchObject({anonymousId:first.id,alias:first.alias});
  const publicList=await h.rpc(other,'discussion_list',[b.id]);expect(publicList.posts[0]).toMatchObject({anonymousId:first.id,alias:first.alias,mine:false});
  expect(JSON.stringify(publicList)).not.toContain('自定义用户名');expect(JSON.stringify(publicList)).not.toContain(u);
  await expect(h.as(other,'select * from reading_private.discussion_aliases')).rejects.toThrow('permission denied');
 });
 it('enforces unique anonymous IDs and names in the database',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u),c=await book(u,'第二本书');
  const first=(await h.rpc(u,'discussion_list',[b.id])).identity;
  await expect(h.db.query('insert into reading_private.discussion_aliases(user_id,book_id,anonymous_id,alias) values($1,$2,$3,$4)',[other,c.id,first.id,'另一个随机名'])).rejects.toThrow('discussion_anonymous_id_unique');
  await expect(h.db.query('insert into reading_private.discussion_aliases(user_id,book_id,alias) values($1,$2,$3)',[other,c.id,first.alias])).rejects.toThrow('discussion_alias_name_unique');
 });
 it('repairs legacy duplicate names while preserving IDs, posts and subsequent replay stability',async()=>{
  const u=await reader(),other=await reader(2),b=await book(u);
  const first=await h.rpc(u,'publish_summary',[b.id,'原来的第一篇','summary']),second=await h.rpc(other,'publish_summary',[b.id,'原来的第二篇','summary']);
  await h.db.exec('drop index reading_private.discussion_alias_name_unique');
  await h.db.query("update reading_private.discussion_aliases set alias='匿名读者 旧重复名' where book_id=$1",[b.id]);
  await h.db.exec(readFileSync(anonymousMigration,'utf8'));
  const list=await h.rpc(u,'discussion_list',[b.id]);expect(list.posts).toHaveLength(2);
  expect(new Set(list.posts.map((p:any)=>p.alias)).size).toBe(2);
  expect(new Set(list.posts.map((p:any)=>p.anonymousId))).toEqual(new Set([first.anonymousId,second.anonymousId]));
  expect(list.usage.summaries).toBe(1);
  await h.db.exec(readFileSync(anonymousMigration,'utf8'));expect(await h.rpc(u,'discussion_list',[b.id])).toEqual(list);
 });
 it('denies direct private discussion access and keeps old records unassigned',async()=>{const u=await reader(),s=await h.rpc(u,'join_session',[PUBLIC_ROOM,CLIENT_A]);await h.command(u,s.visit,'leave');expect((await h.rpc(u,'my_reading_history'))[0].book).toBeNull();expect(await h.rpc(u,'my_book_shelf')).toEqual([]);await expect(h.as(u,'select * from reading_private.discussion_posts')).rejects.toThrow('permission denied');});
 it('rejects simultaneous fifth slot allocation',async()=>{const u=await reader(),b=await book(u);for(let i=0;i<3;i++)await h.rpc(u,'publish_summary',[b.id,'总结'+i,'summary']);const outcomes=await Promise.allSettled([h.rpc(u,'publish_summary',[b.id,'一次后续','reflection']),h.rpc(u,'publish_summary',[b.id,'重复后续','reflection'])]);expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);});
 it('replays additive migrations without losing notes or blank finish receipts',async()=>{
  const u=await reader(),b=await book(u),s=await seat(u,b),args=[s.visit.id,s.visit.epoch,1,''];
  const result=await h.rpc(u,'finish_book_session',args);await h.rpc(u,'save_reading_note',[s.visit.id,'保留的笔记']);
  await h.rpc(u,'publish_summary',[b.id,'保留下来','summary']);
  await h.db.exec(readFileSync(migration,'utf8'));await h.db.exec(readFileSync(optionalNotesMigration,'utf8'));await h.db.exec(readFileSync(optionalNotesMigration,'utf8'));
  await h.db.exec(readFileSync(anonymousMigration,'utf8'));await h.db.exec(readFileSync(anonymousMigration,'utf8'));
  await h.db.exec(readFileSync(writingMigration,'utf8'));await h.db.exec(readFileSync(writingMigration,'utf8'));
  await h.db.exec(readFileSync(reusableQuotaMigration,'utf8'));await h.db.exec(readFileSync(reusableQuotaMigration,'utf8'));
  expect(await h.rpc(u,'finish_book_session',args)).toEqual(result);
  expect((await h.rpc(u,'my_reading_history'))[0].note).toBe('保留的笔记');
  expect((await h.rpc(u,'discussion_list',[b.id])).posts).toHaveLength(1);expect(await h.rpc(u,'books_service_ready')).toBe(true);
 });
});
